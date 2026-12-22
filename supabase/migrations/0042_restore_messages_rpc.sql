-- 0042_restore_messages_rpc.sql
-- Admin-guarded RPC for restoring archived inbox messages (both loved/saved and
-- unloved expiring messages) while preserving original created_at, expires_at,
-- is_saved, status, and read_at so pg_cron auto-delete countdowns stay accurate.

create or replace function private.prepare_message_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  headers jsonb := coalesce(nullif(pg_catalog.current_setting('request.headers', true), ''), '{}')::jsonb;
  cf_ip text := nullif(pg_catalog.btrim(coalesce(headers ->> 'cf-connecting-ip', '')), '');
  xff_raw text := pg_catalog.btrim(coalesce(headers ->> 'x-forwarded-for', ''), ' ,');
  xff_last text := nullif(pg_catalog.btrim(pg_catalog.regexp_replace(xff_raw, '^.*,', '')), '');
  real_ip text := nullif(pg_catalog.btrim(coalesce(headers ->> 'x-real-ip', '')), '');
  client_ip text := coalesce(cf_ip, xff_last, real_ip, 'unknown');
  recent_ip_count integer;
  recent_global_count integer;
  unsaved_backlog_count integer;
begin
  if pg_catalog.current_setting('portfolio.restoring_messages', true) = 'on'
     and (select private.is_admin()) then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('portfolio.messages.insert', 0)
  );

  new.created_at := now();
  new.updated_at := new.created_at;
  new.is_saved := false;
  new.expires_at := new.created_at + interval '30 days';
  new.status := 'new';
  new.read_at := null;
  new.ip_hash := pg_catalog.encode(extensions.digest(client_ip, 'sha256'), 'hex');
  new.user_agent := pg_catalog.left(headers ->> 'user-agent', 1024);

  select pg_catalog.count(*)::integer into recent_ip_count
  from public.messages
  where ip_hash = new.ip_hash
    and created_at >= now() - interval '24 hours';

  if recent_ip_count >= 5 then
    raise sqlstate 'PT429' using
      message = 'You have reached today''s message limit. Please try again tomorrow.';
  end if;

  -- shortcut: fixed hourly/backlog safety caps assume low portfolio traffic;
  -- replace with Turnstile + Edge Function if genuine multi-IP traffic exceeds 30/hour.
  select pg_catalog.count(*)::integer into recent_global_count
  from public.messages
  where created_at >= now() - interval '1 hour';

  if recent_global_count >= 30 then
    raise sqlstate 'PT429' using
      message = 'Too many messages received right now. Please try again later.';
  end if;

  select pg_catalog.count(*)::integer into unsaved_backlog_count
  from public.messages
  where is_saved = false
    and expires_at is not null;

  if unsaved_backlog_count >= 500 then
    raise sqlstate 'PT429' using
      message = 'Message storage limit reached. Please try again later.';
  end if;

  return new;
end;
$$;

create or replace function private.enforce_message_insert_batch_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_catalog.current_setting('portfolio.restoring_messages', true) = 'on'
     and (select private.is_admin()) then
    return null;
  end if;

  if (select pg_catalog.count(*) from inserted) <= 1 then
    return null;
  end if;

  if exists (
    select 1
    from (select distinct ip_hash from inserted) as batch_ips
    join public.messages as m on m.ip_hash = batch_ips.ip_hash
    where m.created_at >= now() - interval '24 hours'
    group by m.ip_hash
    having pg_catalog.count(*) > 5
  ) then
    raise sqlstate 'PT429' using
      message = 'You have reached today''s message limit. Please try again tomorrow.';
  end if;

  if (
    select pg_catalog.count(*)
    from public.messages
    where created_at >= now() - interval '1 hour'
  ) > 30 then
    raise sqlstate 'PT429' using
      message = 'Too many messages received right now. Please try again later.';
  end if;

  if (
    select pg_catalog.count(*)
    from public.messages
    where is_saved = false
      and expires_at is not null
  ) > 500 then
    raise sqlstate 'PT429' using
      message = 'Message storage limit reached. Please try again later.';
  end if;

  return null;
end;
$$;

create or replace function private.prepare_message_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_catalog.current_setting('portfolio.restoring_messages', true) = 'on'
     and (select private.is_admin()) then
    return new;
  end if;

  if new.name is distinct from old.name
    or new.email is distinct from old.email
    or new.message is distinct from old.message
    or new.created_at is distinct from old.created_at
    or new.ip_hash is distinct from old.ip_hash
    or new.user_agent is distinct from old.user_agent
    or new.status is distinct from old.status then
    raise exception 'Message content and audit fields cannot be edited';
  end if;

  new.updated_at := now();
  new.expires_at := case when new.is_saved then null else new.updated_at + interval '30 days' end;
  return new;
end;
$$;

create or replace function private.restore_archived_messages_internal(p_messages jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_id uuid;
  v_name text;
  v_email text;
  v_message text;
  v_created_at timestamptz;
  v_updated_at timestamptz;
  v_expires_at timestamptz;
  v_is_saved boolean;
  v_read_at timestamptz;
  v_status text;
  v_ip_hash text;
  v_restored integer := 0;
  v_skipped_expired integer := 0;
begin
  if (select auth.uid()) is null or (select private.is_admin()) is not true then
    raise exception 'Admin access required';
  end if;

  if pg_catalog.jsonb_typeof(p_messages) is distinct from 'array' then
    raise exception 'Archived messages payload must be a JSON array.';
  end if;

  if pg_catalog.jsonb_array_length(p_messages) > 1000 then
    raise exception 'Cannot restore more than 1000 messages in a single request.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('portfolio.messages.restore', 0)
  );

  perform pg_catalog.set_config('portfolio.restoring_messages', 'on', true);

  for v_item in
    select value from pg_catalog.jsonb_array_elements(p_messages)
  loop
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'Each archived message entry must be an object.';
    end if;

    v_name := pg_catalog.btrim(coalesce(v_item ->> 'name', ''));
    if pg_catalog.char_length(v_name) < 1 or pg_catalog.char_length(v_name) > 160 then
      raise exception 'Archived message sender name must be between 1 and 160 characters.';
    end if;

    v_email := nullif(pg_catalog.btrim(coalesce(v_item ->> 'email', '')), '');
    if v_email is not null and pg_catalog.char_length(v_email) > 320 then
      raise exception 'Archived message email exceeds 320 characters.';
    end if;

    v_message := pg_catalog.btrim(coalesce(v_item ->> 'message', ''));
    if pg_catalog.char_length(v_message) < 1 or pg_catalog.char_length(v_message) > 5000 then
      raise exception 'Archived message body must be between 1 and 5000 characters.';
    end if;

    v_is_saved := coalesce(
      case when pg_catalog.jsonb_typeof(v_item -> 'is_saved') = 'boolean' then (v_item ->> 'is_saved')::boolean end,
      false
    );
    v_created_at := coalesce(nullif(pg_catalog.btrim(coalesce(v_item ->> 'created_at', '')), '')::timestamptz, now());
    v_updated_at := coalesce(nullif(pg_catalog.btrim(coalesce(v_item ->> 'updated_at', '')), '')::timestamptz, v_created_at);
    v_read_at := nullif(pg_catalog.btrim(coalesce(v_item ->> 'read_at', '')), '')::timestamptz;
    v_status := case
      when (v_item ->> 'status') in ('new', 'read') then v_item ->> 'status'
      when v_read_at is not null then 'read'
      else 'new'
    end;

    if v_is_saved then
      v_expires_at := null;
    else
      v_expires_at := coalesce(
        nullif(pg_catalog.btrim(coalesce(v_item ->> 'expires_at', '')), '')::timestamptz,
        v_created_at + interval '30 days'
      );
      if v_expires_at <= now() then
        v_skipped_expired := v_skipped_expired + 1;
        continue;
      end if;
    end if;

    v_id := case
      when coalesce(v_item ->> 'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (v_item ->> 'id')::uuid
      else pg_catalog.gen_random_uuid()
    end;

    v_ip_hash := case
      when coalesce(v_item ->> 'ip_hash', '') ~ '^[0-9a-f]{64}$'
        then v_item ->> 'ip_hash'
      else pg_catalog.encode(
        extensions.digest(v_id::text || v_name || v_created_at::text, 'sha256'),
        'hex'
      )
    end;

    insert into public.messages (
      id, name, email, message, created_at, updated_at, expires_at,
      is_saved, ip_hash, user_agent, status, read_at
    ) values (
      v_id,
      v_name,
      v_email,
      v_message,
      v_created_at,
      v_updated_at,
      v_expires_at,
      v_is_saved,
      v_ip_hash,
      pg_catalog.left(v_item ->> 'user_agent', 1024),
      v_status,
      v_read_at
    )
    on conflict (id) do update
      set is_saved = excluded.is_saved,
          expires_at = excluded.expires_at,
          updated_at = excluded.updated_at,
          status = excluded.status,
          read_at = excluded.read_at;

    v_restored := v_restored + 1;
  end loop;

  perform pg_catalog.set_config('portfolio.restoring_messages', 'off', true);

  return pg_catalog.jsonb_build_object(
    'restored', v_restored,
    'skipped_expired', v_skipped_expired
  );
end;
$$;

create or replace function public.restore_archived_messages(p_messages jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or (select private.is_admin()) is not true then
    raise exception 'Admin access required';
  end if;

  return private.restore_archived_messages_internal(p_messages);
end;
$$;

revoke all on function private.prepare_message_insert() from public, anon, authenticated, service_role;
revoke all on function private.enforce_message_insert_batch_limits() from public, anon, authenticated, service_role;
revoke all on function private.prepare_message_update() from public, anon, authenticated, service_role;
revoke execute on function private.restore_archived_messages_internal(jsonb) from public, anon;
grant execute on function private.restore_archived_messages_internal(jsonb) to authenticated;
revoke execute on function public.restore_archived_messages(jsonb) from public, anon;
grant execute on function public.restore_archived_messages(jsonb) to authenticated;

notify pgrst, 'reload schema';
