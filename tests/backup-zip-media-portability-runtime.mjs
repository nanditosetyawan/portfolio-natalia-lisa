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
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify([{ user_id: state.userId, workspace: state.designWorkspace, updated_at: new Date().toISOString() }]))
        return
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

      if (p === '/rest/v1/certificates' || p === '/rest/v1/certificate_images') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end('[]')
        return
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
          const mimeType = String(req.headers['content-type'] || 'image/webp')
          state.storage.set(storagePath, { bytes: new Uint8Array(rawBody), mimeType })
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

      // RPCs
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
  // Seed Account A's Storage files
  stateA.storage.set('draft/library/frame-main-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('draft/library/extra-anim-a.gif', { bytes: VALID_GIF_BYTES, mimeType: 'image/gif' })
  stateA.storage.set('draft/library/about-bg-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('draft/library/documents/cert-thumb-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })
  stateA.storage.set('draft/library/documents/cert-detail-a.webp', { bytes: VALID_WEBP_BYTES, mimeType: 'image/webp' })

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
    stateA.revisions.push({
      id: 'a-draft-1',
      revision_number: 1,
      lock_version: 2,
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
    })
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
    assert(sessA.errors.length === 0, `Account A console errors: ${JSON.stringify(sessA.errors)}`)
  } finally {
    await sessA.close()
  }

  // ---------- Import on Clean Account B ----------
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
    const securityChecks = await sessB.evaluate(`(async () => {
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
      return {
        crcRejected: !crcFail.valid,
        svgRejected: !svgFail.valid && svgFail.errors.some((e) => /WEBP|GIF/i.test(e))
      }
    })()`)
    assert(securityChecks.crcRejected && securityChecks.svgRejected, `ZIP security guard failed: ${JSON.stringify(securityChecks)}`)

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
    const scopedValid = await sessB.evaluate(`(async () => {
      const mod = await import('/src/production/backup.ts')
      const bin = atob('${exportedDraftsZipBase64}')
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const res = await mod.validateBackupFile(new File([bytes], 'drafts.zip', { type: 'application/zip' }))
      return { valid: res.valid, kind: res.kind, drafts: res.summary.drafts, bundledMedia: res.summary.bundledMedia }
    })()`)
    assert(scopedValid.valid && scopedValid.kind === 'scoped-archive' && scopedValid.drafts === 1 && scopedValid.bundledMedia >= 6, `Scoped Drafts ZIP invalid: ${JSON.stringify(scopedValid)}`)

    // Open Imported Draft in Account B Admin Editor and verify 100% visual & media preservation against Neon Lime Theme!
    await sessB.evaluate(`document.querySelector('.validation-link-btn').click()`)
    await sessB.waitFor(`(() => {
      const ed = document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia?._s?.get('editor')
      return Boolean(document.querySelector('.edit-page [data-editor-object-id="portfolio-hero"]') && ed?.draftRevisionId === 'b-draft-1')
    })()`)
    await wait(700)

    const parityCheck = await sessB.evaluate(`(() => {
      const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor')
      const design = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('designSystem')
      const snap = editor.draftSnapshot
      const hero = document.querySelector('[data-editor-object-id="portfolio-hero"]')
      const heroTitle = hero?.querySelector('.portfolio-title') || hero
      const heroCs = getComputedStyle(heroTitle)
      const aboutSec = document.querySelector('[data-entity-id="about-section-bg"]')
      const aboutBg = aboutSec ? getComputedStyle(aboutSec).backgroundImage : ''
      const dynImgEl = document.querySelector('.edit-page [data-snapshot-instance-type="image"] img')
      const frameImgEl = document.querySelector('.edit-page [data-editor-object-id="about-frame-main"] img')
      const decorEls = [...document.querySelectorAll('.edit-page [data-snapshot-instance-type="decoration"]')]
      return {
        errors: window.__unhandledErrors || [],
        saveStatus: document.querySelector('.editor-save-status')?.textContent?.trim(),
        editBanner: document.querySelector('.edit-page')?.textContent?.slice(0, 120),
        accountBThemePrimary: design.activeTheme.tokens['color-primary'],
        heroColor: snap.typography['portfolio-hero']?.color,
        heroComputedColor: heroCs.color,
        heroFont: snap.typography['portfolio-hero']?.fontFamily,
        heroLayout: snap.layout['portfolio-hero'],
        aboutBgAssetId: snap.backgrounds['about-section-bg']?.imageAssetId,
        aboutBgImage: aboutBg,
        remappedRefUri: snap.media.references.find((r) => r.assetId !== 'media-profile-primary')?.uri,
        certThumb: snap.certificateCards[0]?.thumbnail?.source,
        certDetail0: snap.certificateCards[0]?.detailImages?.[0]?.source,
        dynImgLoaded: Boolean(dynImgEl?.complete && dynImgEl.naturalWidth > 0),
        frameImgLoaded: Boolean(frameImgEl?.complete && frameImgEl.naturalWidth > 0),
        instancesLen: snap.instances.length,
        decorCountInDom: decorEls.length,
        decorMotifs: decorEls.map((e) => e.dataset.decorationMotif),
        hasSyringeDecor: decorEls.some((e) => e.dataset.decorationMotif === 'syringe-illustrated')
      }
    })()`)

    assert(parityCheck.accountBThemePrimary === '#00FF88', 'Account B Neon Lime theme should be active in designSystem')
    assert(parityCheck.heroColor === '#1A2B3C' && parityCheck.heroComputedColor === 'rgb(26, 43, 60)' && parityCheck.heroFont === 'JetBrains Mono', `Account B overwrote Draft styles: ${JSON.stringify(parityCheck)}`)
    assert(parityCheck.heroLayout.x === 111 && parityCheck.heroLayout.y === 222 && parityCheck.heroLayout.rotation === 14, `Hero coords mismatch: savedA=${JSON.stringify(stateA.revisions[0].snapshot.layout['portfolio-hero'])}, savedB=${JSON.stringify(stateB.revisions[0].snapshot.layout['portfolio-hero'])}, live=${JSON.stringify(parityCheck)}`)
    assert(parityCheck.aboutBgImage.includes(srvB.baseUrl) && parityCheck.certThumb.startsWith(srvB.baseUrl) && parityCheck.certDetail0.startsWith(srvB.baseUrl) && parityCheck.certThumb.includes('/draft/library/documents/') && parityCheck.certDetail0.includes('/draft/library/documents/'), `URLs not remapped to Account B Storage documents: ${JSON.stringify(parityCheck)}`)
    assert(parityCheck.dynImgLoaded && parityCheck.frameImgLoaded && parityCheck.hasSyringeDecor, `Images or decoration failed to render after cross-account restore: ${JSON.stringify(parityCheck)}`)
    assert(sessB.errors.length === 0, `Account B console errors: ${JSON.stringify(sessB.errors)}`)

    console.log(JSON.stringify({
      status: 'PASS',
      scope: '100% Portable ZIP Export & Cross-Account Web Auto-Upload Import Runtime',
      securityChecks,
      uploadedToAccountB: stateB.uploadedPaths.length,
      scopedValid,
      parityCheck,
      screenshots: ['redesigned-export-desktop.png', 'redesigned-export-mobile.png', 'validate-bundled-media.png']
    }, null, 2))
  } finally {
    await sessB.close()
  }
} finally {
  srvA.server.close()
  srvB.server.close()
}
