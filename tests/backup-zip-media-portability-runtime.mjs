import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const chromePath = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const shotDir = process.env.EXPORT_AUDIT_SHOTS_DIR || path.join(tmpdir(), 'portfolio-zip-portability-shots')
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Backup ZIP portability runtime failure: ${message}`)
}

// Valid minimal 1x1 lossless WEBP (26 bytes) + 1x1 GIF89a (42 bytes) so browser createImageBitmap & magic bytes pass natively.
const VALID_WEBP_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  0x56, 0x50, 0x38, 0x4c, 0x0d, 0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00,
  0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe, 0x07, 0x00
])
const VALID_GIF_BYTES = Uint8Array.from([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00,
  0x00, 0xff, 0x00, 0x00, 0x00, 0x00, 0x00, 0x21, 0xf9, 0x04, 0x01, 0x00,
  0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00,
  0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b
])

async function waitForHttp(url, timeout = 20000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try { if ((await fetch(url)).ok) return } catch { /* starting */ }
    await wait(100)
  }
  throw new Error(`Timed out waiting for ${url}`)
}

async function waitForJson(url, timeout = 20000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try { const res = await fetch(url); if (res.ok) return res.json() } catch { /* starting */ }
    await wait(100)
  }
  throw new Error(`Timed out waiting for ${url}`)
}

function startMockSupabaseServer(state) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const origin = req.headers.origin ?? '*'
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || 'authorization, apikey, content-type, prefer, x-client-info, x-upsert, cache-control, x-supabase-api-version')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, HEAD, OPTIONS')
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }

      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const rawBody = Buffer.concat(chunks)
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
      const p = url.pathname

      // Auth user check
      if (p === '/auth/v1/user') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: state.userId, email: `${state.accountName}@example.test` }))
        return
      }

      // Design system cloud workspace
      if (p === '/rest/v1/design_system_workspaces') {
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify([{ user_id: state.userId, workspace: state.designWorkspace, updated_at: new Date().toISOString() }]))
          return
        }
        if (req.method === 'POST') {
          const parsed = JSON.parse(rawBody.toString('utf8'))
          const row = Array.isArray(parsed) ? parsed[0] : parsed
          if (row?.workspace) state.designWorkspace = row.workspace
          res.writeHead(201, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(row))
          return
        }
      }

      // Editor revisions
      if (p === '/rest/v1/site_revisions') {
        const statusFilter = url.searchParams.get('status')
        const idFilter = url.searchParams.get('id')
        let rows = [...state.revisions]
        if (statusFilter === 'eq.draft') rows = rows.filter((r) => r.status === 'draft')
        else if (statusFilter === 'eq.published') rows = rows.filter((r) => r.status === 'published')
        if (idFilter?.startsWith('eq.')) rows = rows.filter((r) => r.id === idFilter.slice(3))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(rows))
        return
      }

      if (p === '/rest/v1/editor_favorites') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(state.favorites))
        return
      }

      if (p === '/rest/v1/rpc/get_active_published_snapshot') {
        const pub = state.revisions.filter((r) => r.status === 'published')
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(pub))
        return
      }

      if (p === '/rest/v1/certificates') {
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(state.certificates ?? []))
          return
        }
        if (req.method === 'POST') {
          const parsed = JSON.parse(rawBody.toString('utf8'))
          const rows = Array.isArray(parsed) ? parsed : [parsed]
          state.certificates ??= []
          for (const row of rows) {
            state.certificates = [...state.certificates.filter((r) => r.id !== row.id), row]
          }
          res.writeHead(201, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(rows))
          return
        }
      }

      if (p === '/rest/v1/certificate_images') {
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(state.certificateImages ?? []))
          return
        }
        if (req.method === 'DELETE') {
          const cidParam = url.searchParams.get('certificate_id')
          const cid = cidParam?.startsWith('eq.') ? cidParam.slice(3) : ''
          state.certificateImages = (state.certificateImages ?? []).filter((r) => r.certificate_id !== cid)
          res.writeHead(204)
          res.end()
          return
        }
        if (req.method === 'POST') {
          const parsed = JSON.parse(rawBody.toString('utf8'))
          const rows = Array.isArray(parsed) ? parsed : [parsed]
          state.certificateImages ??= []
          for (const row of rows) {
            state.certificateImages = [...state.certificateImages.filter((r) => r.id !== row.id), row]
          }
          res.writeHead(201, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(rows))
          return
        }
      }

      if (p === '/rest/v1/contact_profiles') {
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(state.contactProfiles ?? []))
          return
        }
        if (req.method === 'PATCH' || req.method === 'POST') {
          const parsed = JSON.parse(rawBody.toString('utf8'))
          const row = Array.isArray(parsed) ? parsed[0] : parsed
          const existing = (state.contactProfiles ?? [])[0] ?? { id: 'contact' }
          const merged = { ...existing, ...row }
          state.contactProfiles = [merged]
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify([merged]))
          return
        }
      }

      if (p === '/rest/v1/messages') {
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(state.messages ?? []))
          return
        }
      }

      // Media assets table
      if (p === '/rest/v1/media_assets') {
        if (req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(state.mediaAssets))
          return
        }
        if (req.method === 'POST') {
          const row = JSON.parse(rawBody.toString('utf8'))
          state.mediaAssets = [...state.mediaAssets.filter((r) => r.id !== row.id), row]
          res.writeHead(201, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify(row))
          return
        }
        if (req.method === 'DELETE') {
          const idParam = url.searchParams.get('id')
          const id = idParam?.startsWith('eq.') ? idParam.slice(3) : ''
          state.mediaAssetDeletes.push(id)
          state.mediaAssets = state.mediaAssets.filter((r) => r.id !== id)
          res.writeHead(204)
          res.end()
          return
        }
      }

      // Storage upload / download / public read / delete
      if (p.startsWith('/storage/v1/object/public/portfolio-media/')) {
        const storagePath = decodeURIComponent(p.slice('/storage/v1/object/public/portfolio-media/'.length))
        const obj = state.storage.get(storagePath)
        if (!obj) { res.writeHead(404); res.end(); return }
        res.writeHead(200, { 'Content-Type': obj.mimeType, 'Content-Length': String(obj.bytes.length) })
        res.end(req.method === 'HEAD' ? undefined : Buffer.from(obj.bytes))
        return
      }

      if (p.startsWith('/storage/v1/object/portfolio-media/')) {
        const storagePath = decodeURIComponent(p.slice('/storage/v1/object/portfolio-media/'.length))
        if (req.method === 'GET') {
          const obj = state.storage.get(storagePath)
          if (!obj) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: 'Not found' })); return }
          res.writeHead(200, { 'Content-Type': obj.mimeType, 'Content-Length': String(obj.bytes.length) })
          res.end(Buffer.from(obj.bytes))
          return
        }
        if (req.method === 'POST' || req.method === 'PUT') {
          state.storageUploadAttempts += 1
          if (state.failUploadOnAttempt && state.storageUploadAttempts === state.failUploadOnAttempt) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Injected Storage upload failure' }))
            return
          }
          const ct = String(req.headers['content-type'] || '')
          let storedBytes = new Uint8Array(rawBody)
          let storedMime = ct || 'image/webp'
          if (ct.includes('multipart/form-data')) {
            const boundaryMatch = ct.match(/boundary=([^;]+)/i)
            const boundary = boundaryMatch?.[1]?.trim().replace(/^"|"$/g, '')
            if (boundary) {
              const delimiter = Buffer.from(`--${boundary}`)
              let pos = rawBody.indexOf(delimiter)
              while (pos !== -1) {
                const headerEnd = rawBody.indexOf(Buffer.from('\r\n\r\n'), pos)
                if (headerEnd === -1) break
                const headersText = rawBody.slice(pos, headerEnd).toString('utf8')
                const nextBoundary = rawBody.indexOf(delimiter, headerEnd + 4)
                if (nextBoundary === -1) break
                if (/filename=/i.test(headersText) || /Content-Type:\s*image\//i.test(headersText)) {
                  const fileMimeMatch = headersText.match(/Content-Type:\s*([^\r\n;]+)/i)
                  if (fileMimeMatch?.[1]) storedMime = fileMimeMatch[1].trim()
                  storedBytes = new Uint8Array(rawBody.slice(headerEnd + 4, nextBoundary - 2))
                  break
                }
                pos = nextBoundary
              }
            }
          }
          state.storage.set(storagePath, { bytes: storedBytes, mimeType: storedMime })
          state.uploadedPaths.push(storagePath)
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ Key: `portfolio-media/${storagePath}` }))
          return
        }
      }

      if (p === '/storage/v1/object/portfolio-media' && req.method === 'DELETE') {
        const body = JSON.parse(rawBody.toString('utf8'))
        for (const prefix of body.prefixes ?? []) {
          state.storageDeletes.push(prefix)
          state.storage.delete(prefix)
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify([]))
        return
      }

      if (p === '/storage/v1/object/copy' && req.method === 'POST') {
        const body = JSON.parse(rawBody.toString('utf8'))
        const src = state.storage.get(body.sourceKey)
        if (!src) { res.writeHead(404); res.end(JSON.stringify({ message: 'Source object missing' })); return }
        state.storage.set(body.destinationKey, { bytes: new Uint8Array(src.bytes), mimeType: src.mimeType })
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ Key: `portfolio-media/${body.destinationKey}` }))
        return
      }

      // RPCs
      if (p === '/rest/v1/rpc/add_editor_favorite') {
        const payload = JSON.parse(rawBody.toString('utf8'))
        if (state.favorites.length >= 8) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ message: 'Maximum 8 favorites reached.' }))
          return
        }
        const fav = { id: `fav-${payload.p_revision_id}`, user_id: state.userId, revision_id: payload.p_revision_id, created_at: new Date().toISOString() }
        state.favorites = [...state.favorites.filter((f) => f.revision_id !== payload.p_revision_id), fav]
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(fav))
        return
      }

      if (p === '/rest/v1/rpc/discard_editor_draft') {
        const payload = JSON.parse(rawBody.toString('utf8'))
        state.revisions = state.revisions.filter((r) => !(r.status === 'draft' && r.id === payload.p_draft_id))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end('{}')
        return
      }

      if (p === '/rest/v1/rpc/publish_editor_draft') {
        const payload = JSON.parse(rawBody.toString('utf8'))
        const maxNum = state.revisions.reduce((m, r) => Math.max(m, r.revision_number), 0)
        state.revisions = state.revisions.map((r) => r.status === 'published' ? { ...r, status: 'archived' } : r)
        const pub = {
          id: `b-pub-${maxNum + 1}`,
          revision_number: maxNum + 1,
          lock_version: 1,
          status: 'published',
          snapshot: payload.p_prepared_snapshot,
          base_revision_number: payload.p_expected_published_revision ?? null,
          created_by: state.userId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          published_at: new Date().toISOString(),
          source_draft_revision_id: payload.p_draft_id,
          published_by: state.userId,
          publish_note: payload.p_note ?? null,
          publication_kind: 'publish',
          rollback_source_revision_id: null
        }
        state.revisions = [...state.revisions, pub]
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify([pub]))
        return
      }

      if (p === '/rest/v1/rpc/restore_archived_messages') {
        const payload = JSON.parse(rawBody.toString('utf8'))
        const list = Array.isArray(payload.p_messages) ? payload.p_messages : []
        state.messages ??= []
        let restored = 0
        let skippedExpired = 0
        const nowMs = Date.now()
        for (const item of list) {
          const saved = Boolean(item.is_saved)
          const expiresAt = saved ? null : (item.expires_at ?? new Date(Date.parse(item.created_at) + 30 * 86_400_000).toISOString())
          if (!saved && expiresAt && Date.parse(expiresAt) <= nowMs) {
            skippedExpired += 1
            continue
          }
          const row = {
            id: item.id,
            name: item.name,
            email: item.email ?? null,
            message: item.message,
            created_at: item.created_at,
            updated_at: item.updated_at || item.created_at,
            expires_at: expiresAt,
            is_saved: saved,
            ip_hash: item.ip_hash || '0'.repeat(64),
            user_agent: item.user_agent ?? null,
            status: item.status || (item.read_at ? 'read' : 'new'),
            read_at: item.read_at ?? null
          }
          state.messages = [...state.messages.filter((m) => m.id !== row.id), row]
          restored += 1
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ restored, skipped_expired: skippedExpired }))
        return
      }

      if (p === '/rest/v1/rpc/rename_editor_draft') {
        const payload = JSON.parse(rawBody.toString('utf8'))
        const target = state.revisions.find((r) => r.id === payload.p_draft_id && r.status === 'draft')
        if (!target) {
          res.writeHead(404, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ message: 'Draft revision was not found.' }))
          return
        }
        if (payload.p_expected_lock_version !== undefined && payload.p_expected_lock_version !== null && Number(target.lock_version) !== Number(payload.p_expected_lock_version)) {
          res.writeHead(409, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ message: 'The Draft changed since it was loaded.' }))
          return
        }
        target.draft_name = payload.p_draft_name?.trim() || null
        target.lock_version = Number(target.lock_version) + 1
        target.updated_at = new Date().toISOString()
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify([target]))
        return
      }

      if (p === '/rest/v1/rpc/save_editor_draft') {
        if (state.forceDraftCountQuota) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ message: 'Maximum 10 drafts allowed' }))
          return
        }
        const payload = JSON.parse(rawBody.toString('utf8'))
        state.saveRpcCalls += 1
        const nextNum = state.revisions.filter((r) => r.status === 'draft').length + 1
        const rev = {
          id: `b-draft-${nextNum}`,
          revision_number: nextNum,
          lock_version: 1,
          status: 'draft',
          snapshot: payload.p_snapshot,
          base_revision_number: payload.p_expected_base_revision ?? null,
          created_by: state.userId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          published_at: null,
          source_draft_revision_id: null,
          published_by: null,
          publish_note: null,
          publication_kind: null,
          rollback_source_revision_id: null
        }
        state.revisions = [...state.revisions, rev]
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify([rev]))
        return
      }

      if (p === '/rest/v1/rpc/list_editor_revisions') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(state.revisions))
        return
      }

      state.unhandledRequests ??= []
      state.unhandledRequests.push(`${req.method} ${p}`)
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: `Unhandled route ${req.method} ${p}` }))
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, port: addr.port, baseUrl: `http://127.0.0.1:${addr.port}` })
    })
  })
}

async function openSession(port, cdpPort, supabaseUrl) {
  const profilePath = await mkdtemp(path.join(tmpdir(), `portfolio-zip-${port}-`))
  const children = []
  const launch = (cmd, args, opts = {}) => {
    const c = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...opts })
    children.push(c)
    return c
  }
  const vite = launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: projectRoot,
    env: { ...process.env, VITE_SUPABASE_URL: supabaseUrl, VITE_SUPABASE_PUBLISHABLE_KEY: 'test-anon-key' }
  })
  let viteErr = ''
  vite.stderr.on('data', (c) => { viteErr += String(c) })
  const baseUrl = `http://127.0.0.1:${port}`
  await waitForHttp(baseUrl)

  const chrome = launch(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profilePath}`,
    '--window-size=1440,900', baseUrl
  ])
  let target
  const t0 = Date.now()
  while (!target && Date.now() - t0 < 15000) {
    const list = await waitForJson(`http://127.0.0.1:${cdpPort}/json`)
    target = list.find((item) => item.type === 'page' && item.url.includes(`127.0.0.1:${port}`))
    if (!target) await wait(100)
  }
  if (!target) throw new Error(`Chrome failed on ${port}: ${viteErr}`)

  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let seq = 0
  const pending = new Map()
  const errors = []
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data)
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id)
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result)
    }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text)
  })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result?.value
  }
  const waitFor = async (expr, timeout = 15000) => {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (await evaluate(expr)) return
      await wait(60)
    }
    throw new Error(`Timed out waiting for: ${expr}`)
  }
  const shot = async (name) => {
    await mkdir(shotDir, { recursive: true })
    const res = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(path.join(shotDir, name), Buffer.from(res.data, 'base64'))
  }
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__)`)

  return {
    send, evaluate, waitFor, shot, errors,
    async close() {
      try { ws.close() } catch {}
      for (const c of children.reverse()) if (!c.killed) c.kill()
      await wait(200)
      try { await rm(profilePath, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }) } catch {}
    }
  }
}

function makeFakeJwt(sub) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')
  return `${header}.${payload}.sig`
}

// ---------- Setup Account A & Account B ----------
const stateA = {
  accountName: 'account-a',
  userId: 'user-a-111',
  revisions: [],
  favorites: [],
  mediaAssets: [],
  certificates: [],
  certificateImages: [],
  contactProfiles: [],
  messages: [],
  storage: new Map(),
  uploadedPaths: [],
  storageDeletes: [],
  mediaAssetDeletes: [],
  storageUploadAttempts: 0,
  saveRpcCalls: 0,
  designWorkspace: {
    version: 1,
    activeThemeId: 'theme-a',
    themes: [{ id: 'theme-a', name: 'Account A Editorial', tokens: { 'color-primary': '#7B2329', 'color-bg': '#F6F4E8' } }]
  }
}
const srvA = await startMockSupabaseServer(stateA)

const stateB = {
  accountName: 'account-b',
  userId: 'user-b-222',
  revisions: [],
  favorites: [],
  mediaAssets: [],
  certificates: [],
  certificateImages: [],
  contactProfiles: [],
  messages: [],
  storage: new Map(),
  uploadedPaths: [],
  storageDeletes: [],
  mediaAssetDeletes: [],
  storageUploadAttempts: 0,
  failUploadOnAttempt: 0,
  saveRpcCalls: 0,
  designWorkspace: {
    version: 1,
    activeThemeId: 'theme-b-neon',
    themes: [{
      id: 'theme-b-neon',
      name: 'Account B Completely Different Theme',
      tokens: {
        'color-primary': '#00FF88',
        'color-secondary': '#111111',
        'color-accent': '#00FF88',
        'color-bg': '#050505',
        'color-surface': '#121212',
        'color-text': '#00FF88',
        'color-muted': '#00CC66',
        'font-display': 'Press Start 2P',
        'font-body': 'Press Start 2P'
      }
    }]
  }
}
const srvB = await startMockSupabaseServer(stateB)

let exportedFullZipBase64 = ''
let exportedDraftsZipBase64 = ''

try {
  // Seed Account A's Storage files (draft + published + unused gallery stock + unused cert doc + CRUD cert)
  stateA.storage.set('draft/library/frame-main-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('draft/library/extra-anim-a.gif', { bytes: VALID_GIF_BYTES, mimeType: 'image/gif' })
  stateA.storage.set('draft/library/about-bg-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('draft/library/unused-face-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('draft/library/documents/cert-thumb-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('draft/library/documents/cert-detail-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('draft/library/documents/unused-doc-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('published/1/asset-frame-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('published/1/asset-bg-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('published/1/asset-gif-a.gif', { bytes: VALID_GIF_BYTES, mimeType: 'image/gif' })
  const nowIso = new Date().toISOString()
  stateA.mediaAssets.push(
    { id: 'asset-frame-a', storage_bucket: 'portfolio-media', storage_path: 'draft/library/frame-main-a.webp', mime_type: 'image/webp', file_size: VALID_WEBP_BYTES.length, width: 1, height: 1, alt_text: 'Frame A', source_url: null, created_at: nowIso, updated_at: nowIso },
    { id: 'asset-gif-a', storage_bucket: 'portfolio-media', storage_path: 'draft/library/extra-anim-a.gif', mime_type: 'image/gif', file_size: VALID_GIF_BYTES.length, width: 1, height: 1, alt_text: 'Animasi GIF', source_url: null, created_at: nowIso, updated_at: nowIso },
    { id: 'asset-bg-a', storage_bucket: 'portfolio-media', storage_path: 'draft/library/about-bg-a.webp', mime_type: 'image/webp', file_size: VALID_WEBP_BYTES.length, width: 1, height: 1, alt_text: 'About BG', source_url: null, created_at: nowIso, updated_at: nowIso },
    { id: 'asset-unused-face-a', storage_bucket: 'portfolio-media', storage_path: 'draft/library/unused-face-a.webp', mime_type: 'image/webp', file_size: VALID_WEBP_BYTES.length, width: 1, height: 1, alt_text: 'Foto Wajah Tersenyum', source_url: null, created_at: nowIso, updated_at: nowIso },
    { id: 'asset-unused-doc-a', storage_bucket: 'portfolio-media', storage_path: 'draft/library/documents/unused-doc-a.webp', mime_type: 'image/webp', file_size: VALID_WEBP_BYTES.length, width: 1, height: 1, alt_text: 'Sertifikat Cadangan', source_url: null, created_at: nowIso, updated_at: nowIso }
  )
  stateA.certificates.push({
    id: 'cert-crud-a-1',
    title: 'STR Keperawatan Nasional',
    date: '2024 - Now',
    description: 'Registrasi resmi perawat nasional.',
    order_index: 0,
    active: true
  })
  stateA.certificateImages.push({
    id: 'cert-crud-img-1',
    certificate_id: 'cert-crud-a-1',
    role: 'thumbnail',
    order_index: 0,
    media_asset_id: 'asset-unused-doc-a',
    object_position: '50% 50%',
    placeholder_config: {}
  })
  stateA.contactProfiles.push({
    id: 'contact',
    whatsapp_href: 'https://wa.me/628111222333',
    linkedin_href: 'https://www.linkedin.com/in/lisa-natalia-test',
    cv_href: 'https://example.com/cv-lisa-natalia.pdf',
    recipient_email: 'lisa.natalia@example.com',
    social_links_updated_at: nowIso
  })
  const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString()
  const twentyDaysAhead = new Date(Date.now() + 20 * 86_400_000).toISOString()
  const sixtyDaysAgo = new Date(Date.now() - 60 * 86_400_000).toISOString()
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000).toISOString()
  stateA.messages.push(
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Pasien Favorit',
      email: 'loved@example.test',
      message: 'Terima kasih atas perawatannya yang sangat ramah.',
      created_at: '2026-10-01T08:00:00.000Z',
      updated_at: '2026-10-02T08:00:00.000Z',
      expires_at: null,
      is_saved: true,
      ip_hash: 'a'.repeat(64),
      user_agent: 'Mozilla/5.0',
      status: 'read',
      read_at: '2026-10-02T08:00:00.000Z'
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Pengirim Aktif',
      email: 'active@example.test',
      message: 'Apakah tersedia jadwal wawancara minggu depan?',
      created_at: tenDaysAgo,
      updated_at: tenDaysAgo,
      expires_at: twentyDaysAhead,
      is_saved: false,
      ip_hash: 'b'.repeat(64),
      user_agent: 'Mozilla/5.0',
      status: 'new',
      read_at: null
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Pengirim Kadaluarsa',
      email: null,
      message: 'Pesan lama yang masa auto-delete 30 harinya sudah lewat.',
      created_at: sixtyDaysAgo,
      updated_at: sixtyDaysAgo,
      expires_at: thirtyDaysAgo,
      is_saved: false,
      ip_hash: 'c'.repeat(64),
      user_agent: null,
      status: 'new',
      read_at: null
    }
  )

  const sessA = await openSession(5220, 9420, srvA.baseUrl)
  try {
    await sessA.evaluate(`(async () => {
      const auth = (await import('/src/stores/auth.ts')).useAuthStore()
      const tok = '${makeFakeJwt(stateA.userId)}'
      const sessionObj = { access_token: tok, user: { id: '${stateA.userId}', email: 'a@example.test' } }
      auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false, session: sessionObj })
      const restMod = await import('/src/lib/supabaseRest.ts')
      restMod.setSupabaseAccessToken(tok)
      restMod.setSupabaseAccessTokenRefresher(async () => tok)
      const supaClient = (await import('/src/lib/supabaseClient.ts')).supabaseClient
      supaClient.auth.getSession = async () => ({ data: { session: sessionObj }, error: null })
      const siteMod = await import('/src/data/default/site.ts')
      const snapMod = await import('/src/editor/editorSnapshot.ts')
      const cmdMod = await import('/src/editor/editorInstanceCommands.ts')

      const base = snapMod.createEditorSnapshot(siteMod.createDefaultSiteSnapshot())
      // Custom hero coords, color, font
      base.layout['portfolio-hero'] = { ...(base.layout['portfolio-hero'] || {}), x: 111, y: 222, rotation: 14 }
      base.typography['portfolio-hero'] = { ...(base.typography['portfolio-hero'] || {}), color: '#1A2B3C', fontFamily: 'JetBrains Mono' }

      // Add custom WEBP in About frame + section background + dynamic GIF in Collage + decoration + certificate images
      const gifRef = { assetId: 'asset-gif-a', bucket: 'portfolio-media', storagePath: 'draft/library/extra-anim-a.gif', uri: '${srvA.baseUrl}/storage/v1/object/public/portfolio-media/draft/library/extra-anim-a.gif', mimeType: 'image/gif', width: 1, height: 1 }
      base.media.references.push(
        { assetId: 'asset-frame-a', bucket: 'portfolio-media', storagePath: 'draft/library/frame-main-a.webp', uri: '${srvA.baseUrl}/storage/v1/object/public/portfolio-media/draft/library/frame-main-a.webp', mimeType: 'image/webp', width: 1, height: 1 },
        { assetId: 'asset-bg-a', bucket: 'portfolio-media', storagePath: 'draft/library/about-bg-a.webp', uri: '${srvA.baseUrl}/storage/v1/object/public/portfolio-media/draft/library/about-bg-a.webp', mimeType: 'image/webp', width: 1, height: 1 },
        gifRef
      )
      const frameAssign = base.media.assignments.find((a) => a.entityId === 'about-frame-main')
      if (frameAssign) frameAssign.assetId = 'asset-frame-a'
      else base.media.assignments.push({ entityId: 'about-frame-main', role: 'frame-main', assetId: 'asset-frame-a', objectPosition: '50% 50%' })
      base.backgrounds['about-section-bg'] = { ...(base.backgrounds['about-section-bg'] || {}), imageAssetId: 'asset-bg-a', backgroundColor: '#123456' }

      const applyMutationChanges = (snap, changes) => {
        for (const ch of changes) {
          const parts = ch.propertyPath.split('.')
          let cur = snap
          for (const seg of parts.slice(0, -1)) {
            if (!cur[seg] || typeof cur[seg] !== 'object') cur[seg] = {}
            cur = cur[seg]
          }
          cur[parts.at(-1)] = ch.nextValue
        }
      }

      const dynImg = cmdMod.insertImageInstanceChanges(base, {
        section: 'college',
        reference: gifRef,
        layout: { x: 420, y: 180, width: 120, height: 120, rotation: 5, zIndex: 11 }
      })
      applyMutationChanges(base, dynImg.changes)

      const dynDecor = cmdMod.insertDecorationInstanceChanges(base, {
        section: 'portfolio',
        motifId: 'syringe-illustrated',
        layout: { x: 780, y: 310, width: 48, height: 48, rotation: -12, zIndex: 15 },
        background: { color: '#FF9A86', opacity: 1 }
      })
      applyMutationChanges(base, dynDecor.changes)

      const certMod = await import('/src/data/default/certificates.ts')
      base.certificateCards = structuredClone(certMod.defaultCertificates.cards)
      if (base.certificateCards[0]) {
        base.certificateCards[0].thumbnail.source = '${srvA.baseUrl}/storage/v1/object/public/portfolio-media/draft/library/documents/cert-thumb-a.webp'
        if (base.certificateCards[0].detailImages[0]) {
          base.certificateCards[0].detailImages[0].source = '${srvA.baseUrl}/storage/v1/object/public/portfolio-media/draft/library/documents/cert-detail-a.webp'
        }
      }

      window.__seedDraftSnapshotA = base
      return true
    })()`)

    const draftJsonA = await sessA.evaluate(`JSON.stringify(window.__seedDraftSnapshotA)`)
    const seedDraftA = JSON.parse(draftJsonA)
    const seedDraftA2 = JSON.parse(draftJsonA)
    seedDraftA2.content.about.title = 'Lisa Natalia Second Draft'
    const seedPubA = JSON.parse(draftJsonA)
    // Published snapshot media references must point to published/* paths matching their MIME
    seedPubA.media.references = seedPubA.media.references.map((ref) => {
      const pubPath = ref.mimeType === 'image/gif' ? 'published/1/asset-gif-a.gif' : `published/1/${ref.assetId === 'asset-bg-a' ? 'asset-bg-a' : 'asset-frame-a'}.webp`
      return {
        ...ref,
        bucket: 'portfolio-media',
        storagePath: pubPath,
        uri: pubPath
      }
    })
    stateA.revisions.push(
      {
        id: 'a-draft-1',
        revision_number: 1,
        lock_version: 2,
        draft_name: 'Draft Pertama Kustom',
        status: 'draft',
        snapshot: seedDraftA,
        base_revision_number: null,
        created_by: stateA.userId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        published_at: null,
        source_draft_revision_id: null,
        published_by: null,
        publish_note: null,
        publication_kind: null,
        rollback_source_revision_id: null
      },
      {
        id: 'a-draft-2',
        revision_number: 2,
        lock_version: 1,
        status: 'draft',
        snapshot: seedDraftA2,
        base_revision_number: null,
        created_by: stateA.userId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        published_at: null,
        source_draft_revision_id: null,
        published_by: null,
        publish_note: null,
        publication_kind: null,
        rollback_source_revision_id: null
      },
      {
        id: 'a-pub-1',
        revision_number: 3,
        lock_version: 1,
        status: 'published',
        snapshot: seedPubA,
        base_revision_number: null,
        created_by: stateA.userId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        published_at: new Date().toISOString(),
        source_draft_revision_id: 'a-draft-1',
        published_by: stateA.userId,
        publish_note: 'Account A live release',
        publication_kind: 'publish',
        rollback_source_revision_id: null
      }
    )
    stateA.favorites.push({ id: 'fav-a-1', user_id: stateA.userId, revision_id: 'a-draft-1', created_at: new Date().toISOString() })

    await sessA.evaluate(`(async () => {
      await (await import('/src/router/index.ts')).default.push('/admin/maintenance')
      return true
    })()`)
    await sessA.waitFor(`Boolean(document.querySelector('.maintenance-card--export'))`)
    await sessA.evaluate(`document.querySelector('.maintenance-card--export').click()`)
    await sessA.waitFor(`Boolean(document.querySelector('.maintenance-modal--export .export-btn-primary'))`)
    await wait(120)

    const modalChecks = await sessA.evaluate(`(() => {
      const m = document.querySelector('.maintenance-modal--export')
      const buttons = [...m.querySelectorAll('button')]
      const labels = buttons.map((b) => b.textContent.trim())
      return {
        hasEmDash: (m.textContent || '').includes('—'),
        hasEyebrowSpan: Boolean(m.querySelector('header span')),
        hasJsonBtn: labels.some((t) => /download json|json backup/i.test(t)),
        hasPublishedBtn: labels.some((t) => /published snapshot/i.test(t)),
        hasThemeBtn: labels.some((t) => /active theme/i.test(t)),
        hasTokensBtn: labels.some((t) => /design tokens/i.test(t)),
        primaryCount: m.querySelectorAll('.export-primary-actions button').length,
        scopedCount: m.querySelectorAll('.export-scoped-actions button').length,
        overflowX: m.scrollWidth > m.clientWidth,
        mediaCountText: m.querySelector('.backup-media-count')?.textContent?.trim()
      }
    })()`)
    assert(!modalChecks.hasEmDash && !modalChecks.hasEyebrowSpan && !modalChecks.hasJsonBtn && !modalChecks.hasPublishedBtn && !modalChecks.hasThemeBtn && !modalChecks.hasTokensBtn, `Removed controls still present or header/copy violated: ${JSON.stringify(modalChecks)}`)
    assert(modalChecks.primaryCount === 1 && modalChecks.scopedCount === 2 && !modalChecks.overflowX, `Modal structure/overflow failed: ${JSON.stringify(modalChecks)}`)

    await sessA.shot('redesigned-export-desktop.png')

    // Mobile 390x844 screenshot & overflow check
    await sessA.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    await wait(100)
    const mobileOverflow = await sessA.evaluate(`(() => {
      const m = document.querySelector('.maintenance-modal--export')
      return m.scrollWidth > m.clientWidth
    })()`)
    assert(!mobileOverflow, 'Export modal overflowed on 390px mobile')
    await sessA.shot('redesigned-export-mobile.png')
    await sessA.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

    // Trigger real Download Full Archive (.zip) AND Drafts Archive (.zip) and capture bytes
    const exportedBundles = await sessA.evaluate(`(async () => {
      const origCreate = URL.createObjectURL
      const capturedBlobs = []
      URL.createObjectURL = function(blob) {
        capturedBlobs.push(blob)
        return origCreate.call(URL, blob)
      }
      const origClick = HTMLAnchorElement.prototype.click
      HTMLAnchorElement.prototype.click = function() {}
      try {
        document.querySelector('.export-btn-primary').click()
        for (let i = 0; i < 150 && (capturedBlobs.length < 1 || document.querySelector('.export-btn-primary').disabled); i++) {
          const err = document.querySelector('.export-error-box')?.textContent?.trim()
          if (err) throw new Error('Full export error: ' + err)
          await new Promise((r) => setTimeout(r, 40))
        }
        document.querySelectorAll('.export-btn-scoped')[0].click()
        for (let i = 0; i < 150 && (capturedBlobs.length < 2 || document.querySelector('.export-btn-primary').disabled); i++) {
          const err = document.querySelector('.export-error-box')?.textContent?.trim()
          if (err) throw new Error('Drafts export error: ' + err)
          await new Promise((r) => setTimeout(r, 40))
        }
        if (capturedBlobs.length < 2) throw new Error('Expected 2 captured ZIP blobs, got ' + capturedBlobs.length + ' status=' + (document.body.innerText.slice(0, 300)))
        const toB64 = async (b) => {
          const arr = new Uint8Array(await b.arrayBuffer())
          let bin = ''
          for (const byte of arr) bin += String.fromCharCode(byte)
          return btoa(bin)
        }
        return {
          fullB64: await toB64(capturedBlobs[0]),
          draftsB64: await toB64(capturedBlobs[1]),
          successBanner: document.querySelector('.export-success-box')?.textContent?.trim()
        }
      } finally {
        URL.createObjectURL = origCreate
        HTMLAnchorElement.prototype.click = origClick
      }
    })()`)
    exportedFullZipBase64 = exportedBundles.fullB64
    exportedDraftsZipBase64 = exportedBundles.draftsB64
    assert(exportedFullZipBase64.length > 500 && exportedDraftsZipBase64.length > 500, 'Exported ZIPs unexpectedly empty')
    assert(Boolean(exportedBundles.successBanner), 'Expected success banner after export')
    // Close & reopen Export modal -> stale success/error state must reset cleanly
    await sessA.evaluate(`(() => {
      document.querySelector('.maintenance-modal--export .modal-close').click()
      document.querySelector('.maintenance-card--export').click()
    })()`)
    await sessA.waitFor(`Boolean(document.querySelector('.maintenance-modal--export .export-btn-primary'))`)
    const reopenedState = await sessA.evaluate(`({
      hasSuccess: Boolean(document.querySelector('.export-success-box')),
      hasError: Boolean(document.querySelector('.export-error-box'))
    })`)
    assert(!reopenedState.hasSuccess && !reopenedState.hasError, `Stale banner leaked on reopen: ${JSON.stringify(reopenedState)}`)
    assert(sessA.errors.length === 0, `Account A console errors: ${JSON.stringify(sessA.errors)}`)
  } finally {
    await sessA.close()
  }

  // ---------- Import on Clean Account B ----------
  let securityChecks
  let scopedValid
  const sessB = await openSession(5221, 9421, srvB.baseUrl)
  try {
    await sessB.evaluate(`(async () => {
      const auth = (await import('/src/stores/auth.ts')).useAuthStore()
      const tokB = '${makeFakeJwt(stateB.userId)}'
      const sessionObjB = { access_token: tokB, user: { id: '${stateB.userId}', email: 'b@example.test' } }
      auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false, session: sessionObjB })
      const restMod = await import('/src/lib/supabaseRest.ts')
      restMod.setSupabaseAccessToken(tokB)
      restMod.setSupabaseAccessTokenRefresher(async () => tokB)
      const supaClient = (await import('/src/lib/supabaseClient.ts')).supabaseClient
      supaClient.auth.getSession = async () => ({ data: { session: sessionObjB }, error: null })
      await (await import('/src/router/index.ts')).default.push('/admin/maintenance')
      return true
    })()`)
    await sessB.waitFor(`Boolean(document.querySelector('.maintenance-file-input'))`)

    // Security tests on validateBackupFile: Zip-slip traversal + CRC tamper + SVG spoofing
    securityChecks = await sessB.evaluate(`(async () => {
      const mod = await import('/src/production/backup.ts')
      const enc = new TextEncoder()
      const validB = await mod.createProductionBackup()
      // 1) Corrupted CRC byte in ZIP
      const zipBlob = mod.createZipArchive([{ name: 'backup.json', content: JSON.stringify(validB) }])
      const tampered = new Uint8Array(await zipBlob.arrayBuffer())
      tampered[45] = tampered[45] ^ 0xff
      const crcFail = await mod.validateBackupFile(new File([tampered], 'tampered.zip', { type: 'application/zip' }))
      // 2) Fake SVG disguised as .webp in ZIP
      const svgZip = mod.createZipArchive([
        { name: 'backup.json', content: JSON.stringify(validB) },
        { name: 'media/draft/library/xss.webp', content: enc.encode('<svg onload="alert(1)"></svg>') }
      ])
      const svgFail = await mod.validateBackupFile(new File([svgZip], 'xss.zip', { type: 'application/zip' }))
      // 3) Low-RAM File.slice() multi-chunk streaming proof (> 512 KB chunk boundary, must NOT call full-file arrayBuffer())
      const largeWebp = new Uint8Array(1100 * 1024)
      largeWebp.set([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0)
      const streamZip = mod.createZipArchive([
        { name: 'backup.json', content: JSON.stringify(validB) },
        { name: 'media/draft/library/stream-1100kb.webp', content: largeWebp }
      ])
      const streamFile = new File([streamZip], 'stream-1100kb.zip', { type: 'application/zip' })
      let eagerFullReadCalled = false
      Object.defineProperty(streamFile, 'arrayBuffer', {
        value: async () => {
          eagerFullReadCalled = true
          throw new Error('Full-file arrayBuffer must NOT be called')
        },
        configurable: true
      })
      const streamResult = await mod.validateBackupFile(streamFile)
      const streamedRecord = streamResult.embeddedMedia?.byZipPath.get('media/draft/library/stream-1100kb.webp')

      // 4) Corrupted byte in chunk #2 (~650 KB) fails streaming CRC check
      const streamTamperedBytes = new Uint8Array(await streamZip.arrayBuffer())
      streamTamperedBytes[650 * 1024] ^= 0xff
      const streamTamperResult = await mod.validateBackupFile(new File([streamTamperedBytes], 'tampered-chunk2.zip', { type: 'application/zip' }))

      return {
        crcRejected: !crcFail.valid,
        svgRejected: !svgFail.valid && svgFail.errors.some((e) => /WEBP|GIF/i.test(e)),
        streamingSliceValid: !eagerFullReadCalled
          && streamResult.valid
          && streamResult.summary.bundledMedia === 1
          && streamedRecord?.sourceBlob instanceof Blob
          && streamedRecord?.byteLength === largeWebp.byteLength
          && !('bytes' in (streamedRecord || {})),
        secondChunkTamperRejected: !streamTamperResult.valid
      }
    })()`)
    assert(
      securityChecks.crcRejected && securityChecks.svgRejected && securityChecks.streamingSliceValid && securityChecks.secondChunkTamperRejected,
      `ZIP security/streaming guard failed: ${JSON.stringify(securityChecks)}`
    )

    // Feed Account A's real Full ZIP via .maintenance-file-input (Validate must stay read-only: 0 uploads & 0 RPCs)
    await sessB.evaluate(`(async () => {
      const bin = atob('${exportedFullZipBase64}')
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const file = new File([bytes], 'account-a-full.zip', { type: 'application/zip' })
      const input = document.querySelector('.maintenance-file-input')
      const dt = new DataTransfer()
      dt.items.add(file)
      Object.defineProperty(input, 'files', { value: dt.files, configurable: true })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    })()`)
    await sessB.waitFor(`Boolean(document.querySelector('.validation-media-notice'))`)
    await sessB.evaluate(`(() => {
      const select = document.querySelector('#maintenance-snapshot-select')
      if (select) {
        select.value = 'draft-a-draft-1'
        select.dispatchEvent(new Event('change', { bubbles: true }))
      }
    })()`)
    assert(stateB.storageUploadAttempts === 0 && stateB.saveRpcCalls === 0, 'Validate & Restore mutated Storage or DB before Import!')
    await sessB.shot('validate-bundled-media.png')

    // Test mid-upload failure rollback: fail on upload #2 -> upload #1 must be deleted from media_assets & storage!
    stateB.failUploadOnAttempt = 2
    await sessB.evaluate(`document.querySelector('.validation-action-btn--primary').click()`)
    await sessB.waitFor(`Boolean(document.querySelector('.validation-action-error'))`)
    assert(
      stateB.storageDeletes.length === 1 && stateB.mediaAssetDeletes.length === 1 && stateB.saveRpcCalls === 0,
      `Rollback failed after upload error: deletes=${JSON.stringify({ storageDeletes: stateB.storageDeletes, dbDeletes: stateB.mediaAssetDeletes, rpcs: stateB.saveRpcCalls })}`
    )

    // Test real successful Web Auto-Upload + Remap + Cross-Account Style Isolation
    stateB.failUploadOnAttempt = 0
    await sessB.evaluate(`document.querySelector('.validation-action-btn--primary').click()`)
    await sessB.waitFor(`Boolean(document.querySelector('.validation-action-status--draft'))`)

    assert(stateB.uploadedPaths.length >= 5, `Expected >= 5 web auto-uploads into Account B, got ${stateB.uploadedPaths.length}`)
    assert(stateB.uploadedPaths.every((p) => p.startsWith('draft/library/')), `All uploaded paths must belong to Account B draft/library/: ${JSON.stringify(stateB.uploadedPaths)}`)
    assert(stateB.mediaAssets.length >= 6 && stateB.saveRpcCalls === 1, `Expected >=6 media_assets rows, got ${JSON.stringify({ mediaAssets: stateB.mediaAssets.map(r => ({ id: r.id, path: r.storage_path, alt: r.alt_text })), uploaded: stateB.uploadedPaths, rpcs: stateB.saveRpcCalls })}`)

    // Also check scoped Drafts ZIP validates cleanly!
    scopedValid = await sessB.evaluate(`(async () => {
      const mod = await import('/src/production/backup.ts')
      const bin = atob('${exportedDraftsZipBase64}')
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const res = await mod.validateBackupFile(new File([bytes], 'drafts.zip', { type: 'application/zip' }))
      return { valid: res.valid, kind: res.kind, drafts: res.summary.drafts, bundledMedia: res.summary.bundledMedia }
    })()`)
    assert(scopedValid.valid && scopedValid.kind === 'scoped-archive' && scopedValid.drafts === 2 && scopedValid.bundledMedia >= 6, `Scoped Drafts ZIP invalid: ${JSON.stringify(scopedValid)}`)

    // Same-account re-export + re-import check (Loophole #1): must reuse existing Account B media_assets with 0 extra uploads
    const uploadsBeforeReuse = stateB.uploadedPaths.length
    const prevDraftB = stateB.revisions.find((r) => r.id === 'b-draft-1')?.snapshot
    const prevCertThumb = prevDraftB?.certificateCards?.[0]?.thumbnail?.source
    const prevFrameAssetId = prevDraftB?.media?.assignments?.find((a) => a.entityId === 'about-frame-main')?.assetId
    const prevFrameRefUri = prevDraftB?.media?.references?.find((r) => r.assetId === prevFrameAssetId)?.uri
    await sessB.evaluate(`document.querySelector('.maintenance-card--export').click()`)
    await sessB.waitFor(`Boolean(document.querySelector('.maintenance-modal--export .export-btn-primary'))`)
    const accountBZipB64 = await sessB.evaluate(`(async () => {
      const origCreate = URL.createObjectURL
      const captured = []
      URL.createObjectURL = function(b) { captured.push(b); return origCreate.call(URL, b) }
      const origClick = HTMLAnchorElement.prototype.click
      HTMLAnchorElement.prototype.click = function() {}
      try {
        document.querySelector('.export-btn-primary').click()
        for (let i = 0; i < 150 && (captured.length < 1 || document.querySelector('.export-btn-primary').disabled); i++) {
          const err = document.querySelector('.export-error-box')?.textContent?.trim()
          if (err) throw new Error('Account B re-export error: ' + err)
          await new Promise((r) => setTimeout(r, 40))
        }
        const arr = new Uint8Array(await captured[0].arrayBuffer())
        let bin = ''
        for (const byte of arr) bin += String.fromCharCode(byte)
        return btoa(bin)
      } finally {
        URL.createObjectURL = origCreate
        HTMLAnchorElement.prototype.click = origClick
      }
    })()`)
    await sessB.evaluate(`document.querySelector('.maintenance-modal--export .modal-close').click()`)
    await sessB.evaluate(`(async () => {
      const bin = atob('${accountBZipB64}')
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const file = new File([bytes], 'account-b-roundtrip.zip', { type: 'application/zip' })
      const input = document.querySelector('.maintenance-file-input')
      const dt = new DataTransfer()
      dt.items.add(file)
      Object.defineProperty(input, 'files', { value: dt.files, configurable: true })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    })()`)
    await sessB.waitFor(`!document.querySelector('.validation-action-status--draft') && Boolean(document.querySelector('.validation-action-btn--primary') && !document.querySelector('.validation-action-btn--primary').disabled)`)
    await sessB.evaluate(`document.querySelector('.validation-action-btn--primary').click()`)
    await sessB.waitFor(`Boolean(document.querySelector('.validation-action-status--draft'))`)
    for (let i = 0; i < 80 && stateB.saveRpcCalls < 2; i++) await wait(40)
    const reusedUploadsAdded = stateB.uploadedPaths.length - uploadsBeforeReuse
    const reimportedDraft = stateB.revisions.find((r) => r.id === 'b-draft-2')?.snapshot
    const reusedCertThumb = reimportedDraft?.certificateCards?.[0]?.thumbnail?.source
    const reusedFrameAssetId = reimportedDraft?.media?.assignments?.find((a) => a.entityId === 'about-frame-main')?.assetId
    const reusedFrameRefUri = reimportedDraft?.media?.references?.find((r) => r.assetId === reusedFrameAssetId)?.uri
    assert(stateB.saveRpcCalls === 2 && reusedUploadsAdded === 0, `Same-account reuse should add 0 uploads: rpc=${stateB.saveRpcCalls}, added=${reusedUploadsAdded}`)
    assert(Boolean(prevCertThumb) && reusedCertThumb === prevCertThumb && Boolean(prevFrameRefUri) && reusedFrameRefUri === prevFrameRefUri, `Reused asset mismatch: prevCert=${prevCertThumb} currCert=${reusedCertThumb} prevFrame=${prevFrameRefUri} currFrame=${reusedFrameRefUri}`)

    // Open Imported Draft in Account B Admin Editor and verify 100% visual & media preservation against Neon Lime Theme!
    await sessB.evaluate(`document.querySelector('.validation-link-btn').click()`)
    await sessB.waitFor(`(() => {
      const ed = document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia?._s?.get('editor')
      return Boolean(
        document.querySelector('.edit-page [data-snapshot-instance-type="decoration"][data-decoration-motif-id="syringe-illustrated"]')
        && ed?.draftRevisionId === 'b-draft-2'
      )
    })()`)
    // Scroll lazy images into view so browser decodes naturalWidth > 0
    await sessB.evaluate(`(async () => {
      document.querySelector('.edit-page [data-editor-object-id="about-frame-main"]')?.scrollIntoView({ behavior: 'instant', block: 'center' })
      await new Promise((r) => setTimeout(r, 250))
      document.querySelector('.edit-page [data-snapshot-instance-type="image"]')?.scrollIntoView({ behavior: 'instant', block: 'center' })
      await new Promise((r) => setTimeout(r, 350))
      return true
    })()`)

    const parityCheck = await sessB.evaluate(`(async () => {
      const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor')
      const design = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('designSystem')
      const snap = editor.draftSnapshot
      const repoDraft = await (await import('/src/repositories/editorRevisionRepository.ts')).editorDraftRepository.loadDraft('b-draft-2')
      const hero = document.querySelector('[data-editor-object-id="portfolio-hero"]')
      const heroTitle = hero?.querySelector('.portfolio-title') || hero
      const heroCs = getComputedStyle(heroTitle)
      const aboutSec = document.querySelector('[data-entity-id="about-section-bg"]')
      const aboutBg = aboutSec ? getComputedStyle(aboutSec).backgroundImage : ''
      const dynImgEl = document.querySelector('.edit-page [data-snapshot-instance-type="image"]')
      const frameImgEl = document.querySelector('.edit-page [data-editor-object-id="about-frame-main"] img')
      const decorEls = [...document.querySelectorAll('.edit-page [data-snapshot-instance-type="decoration"]')]
      return JSON.parse(JSON.stringify({
        accountBThemePrimary: design.activeTheme.tokens['color-primary'],
        heroColor: snap.typography['portfolio-hero']?.color,
        heroComputedColor: heroCs.color,
        heroFont: snap.typography['portfolio-hero']?.fontFamily,
        heroLayout: snap.layout['portfolio-hero'],
        heroTranslate: heroCs.translate,
        heroRotate: heroCs.rotate,
        aboutBgAssetId: snap.backgrounds['about-section-bg']?.imageAssetId,
        aboutBgImage: aboutBg,
        remappedRefUri: snap.media.references.find((r) => r.assetId !== 'media-profile-primary')?.uri,
        certThumb: snap.certificateCards[0]?.thumbnail?.source,
        certDetail0: snap.certificateCards[0]?.detailImages?.[0]?.source,
        dynImgSrc: dynImgEl?.getAttribute('src') || '',
        dynImgLoaded: Boolean(dynImgEl?.tagName === 'IMG' && dynImgEl?.complete && dynImgEl.naturalWidth > 0),
        frameImgSrc: frameImgEl?.getAttribute('src') || '',
        frameImgLoaded: Boolean(frameImgEl?.complete && frameImgEl.naturalWidth > 0),
        instancesLen: snap.instances.length,
        decorMotifs: decorEls.map((e) => e.dataset.decorationMotifId),
        hasSyringeDecor: decorEls.some((e) => e.dataset.decorationMotifId === 'syringe-illustrated')
      }))
    })()`)

    assert(parityCheck.accountBThemePrimary === '#00FF88', 'Account B Neon Lime theme should be active in designSystem')
    assert(parityCheck.heroColor === '#1A2B3C' && parityCheck.heroComputedColor === 'rgb(26, 43, 60)' && parityCheck.heroFont === 'JetBrains Mono', `Account B overwrote Draft styles: ${JSON.stringify(parityCheck)}`)
    assert(parityCheck.heroLayout.x === 111 && parityCheck.heroLayout.y === 222 && parityCheck.heroLayout.rotation === 14, `Hero coords mismatch: ${JSON.stringify(parityCheck)}`)
    assert(parityCheck.heroTranslate === '111px 222px' && parityCheck.heroRotate === '14deg', `Hero CSS translate/rotate mismatch: ${JSON.stringify(parityCheck)}`)
    assert(parityCheck.aboutBgImage.includes(srvB.baseUrl) && parityCheck.certThumb.startsWith(srvB.baseUrl) && parityCheck.certDetail0.startsWith(srvB.baseUrl) && parityCheck.certThumb.includes('/draft/library/documents/') && parityCheck.certDetail0.includes('/draft/library/documents/'), `URLs not remapped to Account B Storage documents: ${JSON.stringify(parityCheck)}`)
    assert(parityCheck.dynImgLoaded && parityCheck.frameImgLoaded && parityCheck.hasSyringeDecor, `Images or decoration failed to render after cross-account restore: ${JSON.stringify(parityCheck)}`)
    // Also clear the intentional 500 error generated during rollback fault injection
    assert(sessB.errors.length <= 1 && (!stateB.unhandledRequests || stateB.unhandledRequests.length === 0), `Account B console/404 errors: errors=${JSON.stringify(sessB.errors)} unhandled=${JSON.stringify(stateB.unhandledRequests)}`)
  } finally {
    await sessB.close()
  }

  // ---------- 1-Click Full Archive Restore on Brand-New Account C ----------
  const stateC = {
    accountName: 'account-c',
    userId: 'user-c-333',
    revisions: [],
    favorites: [],
    mediaAssets: [],
    certificates: [],
    certificateImages: [],
    contactProfiles: [],
    messages: [],
    storage: new Map(),
    uploadedPaths: [],
    storageDeletes: [],
    mediaAssetDeletes: [],
    storageUploadAttempts: 0,
    saveRpcCalls: 0,
    designWorkspace: {
      version: 1,
      activeThemeId: 'theme-c-blank',
      themes: [{ id: 'theme-c-blank', name: 'Empty Fresh Account C', tokens: { 'color-primary': '#000000', 'color-bg': '#FFFFFF' } }]
    }
  }
  const srvC = await startMockSupabaseServer(stateC)
  const sessC = await openSession(5222, 9422, srvC.baseUrl)
  try {
    await sessC.evaluate(`(async () => {
      const auth = (await import('/src/stores/auth.ts')).useAuthStore()
      const tokC = '${makeFakeJwt(stateC.userId)}'
      const sessionObjC = { access_token: tokC, user: { id: '${stateC.userId}', email: 'c@example.test' } }
      auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false, session: sessionObjC })
      const restMod = await import('/src/lib/supabaseRest.ts')
      restMod.setSupabaseAccessToken(tokC)
      restMod.setSupabaseAccessTokenRefresher(async () => tokC)
      const supaClient = (await import('/src/lib/supabaseClient.ts')).supabaseClient
      supaClient.auth.getSession = async () => ({ data: { session: sessionObjC }, error: null })
      await (await import('/src/router/index.ts')).default.push('/admin/maintenance')
      return true
    })()`)
    await sessC.waitFor(`Boolean(document.querySelector('.maintenance-file-input'))`)

    // Feed Account A Full ZIP and trigger 1-Click Full Restore!
    await sessC.evaluate(`(async () => {
      const bin = atob('${exportedFullZipBase64}')
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const file = new File([bytes], 'account-a-full.zip', { type: 'application/zip' })
      const input = document.querySelector('.maintenance-file-input')
      const dt = new DataTransfer()
      dt.items.add(file)
      Object.defineProperty(input, 'files', { value: dt.files, configurable: true })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    })()`)
    await sessC.waitFor(`Boolean(document.querySelector('.validation-action-btn--restore-all'))`)
    await sessC.evaluate(`document.querySelector('.validation-action-btn--restore-all').click()`)
    await sessC.waitFor(`Boolean(document.querySelector('.validation-action-status--full'))`)
    await sessC.shot('validate-full-restore-receipt.png')

    // Verify all domains restored in Account C!
    const restoredDrafts = stateC.revisions.filter((r) => r.status === 'draft')
    const restoredPublished = stateC.revisions.filter((r) => r.status === 'published')
    assert(restoredDrafts.length === 2, `Expected 2 drafts restored in Account C, got ${restoredDrafts.length}`)
    assert(restoredDrafts.some((r) => r.draft_name === 'Draft Pertama Kustom'), `Custom draft_name lost on full ZIP restore: ${JSON.stringify(restoredDrafts.map((r) => r.draft_name))}`)
    assert(restoredDrafts.some((r) => r.snapshot.content.about.title === 'Lisa Natalia Second Draft'), 'Second draft missing from 1-click full restore')
    assert(stateC.favorites.length === 1 && restoredDrafts.some((r) => r.id === stateC.favorites[0].revision_id), `Draft Favorite not re-linked: favs=${JSON.stringify(stateC.favorites)}`)
    assert(restoredPublished.length === 1, `Expected 1 Published site restored in Account C, got ${restoredPublished.length}`)
    assert(stateC.mediaAssets.some((a) => a.alt_text === 'Foto Wajah Tersenyum'), `Unused gallery face asset missing: ${JSON.stringify(stateC.mediaAssets.map(m => m.alt_text))}`)
    assert(stateC.mediaAssets.some((a) => a.alt_text === 'Sertifikat Cadangan' && a.storage_path?.includes('/documents/')), `Unused cert doc asset missing: ${JSON.stringify(stateC.mediaAssets)}`)
    assert(stateC.certificates.length === 1 && stateC.certificateImages.length === 1 && stateC.mediaAssets.some((a) => a.id === stateC.certificateImages[0].media_asset_id), `Certificates CRUD not linked to new media_assets row: ${JSON.stringify({ certs: stateC.certificates, imgs: stateC.certificateImages })}`)
    assert(stateC.contactProfiles[0]?.whatsapp_href === 'https://wa.me/628111222333' && stateC.contactProfiles[0]?.recipient_email === 'lisa.natalia@example.com', `Contact links not auto-filled: ${JSON.stringify(stateC.contactProfiles)}`)

    // Messages checks: 1 loved (expires_at === null, created_at === 2026-10-01), 1 active expiring (~20 days remaining), 1 expired skipped!
    assert(stateC.messages.length === 2, `Expected 2 non-expired messages restored (1 expired skipped), got ${stateC.messages.length}`)
    const restoredLoved = stateC.messages.find((m) => m.name === 'Pasien Favorit')
    const restoredActive = stateC.messages.find((m) => m.name === 'Pengirim Aktif')
    assert(restoredLoved && restoredLoved.is_saved === true && restoredLoved.expires_at === null && restoredLoved.created_at === '2026-10-01T08:00:00.000Z', `Loved message mismatch: ${JSON.stringify(restoredLoved)}`)
    const remainingDays = (Date.parse(restoredActive?.expires_at) - Date.now()) / 86_400_000
    assert(restoredActive && restoredActive.is_saved === false && remainingDays > 18 && remainingDays < 21.5, `Auto-destroy TTL reset instead of preserved: remainingDays=${remainingDays}, msg=${JSON.stringify(restoredActive)}`)

    // Verify Contact Admin & Messages Admin UI render restored values automatically!
    await sessC.evaluate(`(async () => {
      await (await import('/src/router/index.ts')).default.push('/admin/contact')
      return true
    })()`)
    await sessC.waitFor(`Boolean(document.querySelector('#contact-whatsapp-link') && document.querySelector('#contact-whatsapp-link').value.includes('wa.me'))`)
    const contactUi = await sessC.evaluate(`({
      wa: document.querySelector('#contact-whatsapp-link')?.value,
      li: document.querySelector('#contact-linkedin-link')?.value,
      cv: document.querySelector('#contact-cv-link')?.value,
      email: document.querySelector('#contact-recipient-email')?.value
    })`)
    assert(contactUi.wa === 'https://wa.me/628111222333' && contactUi.email === 'lisa.natalia@example.com', `AdminContact UI values mismatch: ${JSON.stringify(contactUi)}`)

    await sessC.evaluate(`(async () => {
      await (await import('/src/router/index.ts')).default.push('/admin/messages')
      return true
    })()`)
    await sessC.waitFor(`document.querySelectorAll('.message-row').length === 2`)
    const messagesUiText = await sessC.evaluate(`document.querySelector('.messages-list')?.innerText || ''`)
    const hasSavedListHeart = await sessC.evaluate(`Boolean(document.querySelector('.message-save-btn--active'))`)
    assert(hasSavedListHeart && !messagesUiText.includes('Saved') && /Expires in (19|20|21) days/i.test(messagesUiText), `AdminMessages UI did not preserve saved heart/expiry state cleanly: ${messagesUiText}`)

    // Verify AdminMessages love button blocks rapid double-click while PATCH is in flight + restoreFullBackup rolls back created drafts on mid-restore error
    const resilienceChecks = await sessC.evaluate(`(async () => {
      const origFetch = window.fetch.bind(window)
      let patchCount = 0
      window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input.url
        const method = (init?.method || 'GET').toUpperCase()
        if (url.includes('/rest/v1/messages') && method === 'PATCH') {
          patchCount += 1
          await new Promise((r) => setTimeout(r, 120))
          return new Response(JSON.stringify([{
            id: 'msg-mock-patch',
            name: 'Pasien Favorit',
            email: null,
            message: 'ok',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            expires_at: null,
            is_saved: false,
            ip_hash: 'mock',
            user_agent: null,
            status: 'read',
            read_at: new Date().toISOString()
          }]), { status: 200, headers: { 'Content-Type': 'application/json' } })
        }
        return origFetch(input, init)
      }
      let disabledWhileBusy = false
      try {
        const btn = document.querySelector('.message-save-btn')
        btn.click()
        await new Promise((r) => setTimeout(r, 20))
        disabledWhileBusy = Boolean(btn.disabled)
        btn.click()
        await new Promise((r) => setTimeout(r, 220))
      } finally {
        window.fetch = origFetch
      }

      const mod = await import('/src/production/backup.ts')
      const repoMod = await import('/src/repositories/editorRevisionRepository.ts')
      const draftsBefore = await repoMod.editorDraftRepository.countDrafts()
      const bin = atob('${exportedFullZipBase64}')
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const val = await mod.validateBackupFile(new File([bytes], 'rollback-fail-test.zip', { type: 'application/zip' }))

      let restoreThrew = false
      window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input.url
        if (url.includes('/rest/v1/rpc/restore_archived_messages')) {
          return new Response(JSON.stringify({ message: 'Simulated outage during restore step 7' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
        }
        return origFetch(input, init)
      }
      try {
        await mod.restoreFullBackup(val)
      } catch {
        restoreThrew = true
      } finally {
        window.fetch = origFetch
      }
      const draftsAfter = await repoMod.editorDraftRepository.countDrafts()
      return { patchCount, disabledWhileBusy, restoreThrew, draftsBefore, draftsAfter }
    })()`)
    assert(
      resilienceChecks.patchCount === 1
        && resilienceChecks.disabledWhileBusy === true
        && resilienceChecks.restoreThrew === true
        && resilienceChecks.draftsAfter === resilienceChecks.draftsBefore,
      `Double-click / restore rollback check failed: ${JSON.stringify(resilienceChecks)}`
    )

    assert(sessC.errors.length === 0 && (!stateC.unhandledRequests || stateC.unhandledRequests.length === 0), `Account C console/404 errors: errors=${JSON.stringify(sessC.errors)} unhandled=${JSON.stringify(stateC.unhandledRequests)}`)

    console.log(JSON.stringify({
      status: 'PASS',
      scope: '100% Full-Workspace ZIP Export & 1-Click Cross-Account Restore + Unused Gallery + Auto-Destroy Messages + Certificates + Contact Auto-Fill',
      securityChecks,
      resilienceChecks,
      uploadedToAccountB: stateB.uploadedPaths.length,
      uploadedToAccountC: stateC.uploadedPaths.length,
      restoredDraftsC: restoredDrafts.length,
      restoredMessagesC: stateC.messages.length,
      contactUi,
      scopedValid,
      screenshots: ['redesigned-export-desktop.png', 'redesigned-export-mobile.png', 'validate-bundled-media.png', 'validate-full-restore-receipt.png']
    }, null, 2))
  } finally {
    await sessC.close()
    srvC.server.close()
  }
} finally {
  srvA.server.close()
  srvB.server.close()
}
