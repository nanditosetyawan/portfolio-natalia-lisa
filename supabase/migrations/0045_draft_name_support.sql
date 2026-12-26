-- 0045_draft_name_support.sql
-- Adds optional custom draft_name metadata to public.site_revisions and a
-- lock-versioned RPC to rename a Draft cleanly without altering save_editor_draft
-- or overwriting snapshot.content.portfolio.title (the Guest Hero heading).

alter table public.site_revisions
  add column if not exists draft_name text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.site_revisions'::regclass
      and conname = 'site_revisions_draft_name_check'
  ) then
    alter table public.site_revisions
      add constraint site_revisions_draft_name_check
      check (
        draft_name is null
        or (
          pg_catalog.btrim(draft_name) = draft_name
          and char_length(draft_name) between 1 and 80
        )
      );
  end if;
end;
$$;

create or replace function public.rename_editor_draft(
  p_draft_id uuid,
  p_draft_name text default null,
  p_expected_lock_version bigint default null
)
returns setof public.site_revisions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  normalized_name text;
  existing public.site_revisions;
begin
  if not (select private.is_admin()) then
    raise exception 'Admin access required';
  end if;

  if p_draft_name is not null and p_draft_name ~ '[[:cntrl:]]' then
    raise exception 'Draft name contains unsupported control characters.';
  end if;

  normalized_name := nullif(pg_catalog.btrim(coalesce(p_draft_name, '')), '');

  if normalized_name is not null and char_length(normalized_name) > 80 then
    raise exception 'Draft name must be 80 characters or fewer.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('site-revisions-publish-boundary', 0)
  );

  select revision.*
    into existing
  from public.site_revisions as revision
  where revision.id = p_draft_id
    and revision.status = 'draft'
    and revision.created_by = (select auth.uid())
  for update;

  if not found then
    raise exception 'Draft revision was not found.';
  end if;

  if p_expected_lock_version is not null
     and existing.lock_version <> p_expected_lock_version then
    raise exception 'The Draft changed since it was loaded. Reload the latest Draft.' using errcode = 'PT409';
  end if;

  update public.site_revisions
     set draft_name = normalized_name,
         lock_version = existing.lock_version + 1,
         updated_at = pg_catalog.now()
   where id = p_draft_id;

  return query
    select revision.*
    from public.site_revisions as revision
    where revision.id = p_draft_id;
end;
$$;

revoke execute on function public.rename_editor_draft(uuid, text, bigint) from public, anon;
grant execute on function public.rename_editor_draft(uuid, text, bigint) to authenticated;

notify pgrst, 'reload schema';
