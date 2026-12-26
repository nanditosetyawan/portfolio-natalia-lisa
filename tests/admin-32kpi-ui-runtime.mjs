import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5207'
const cdpPort = 9367
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Users\\VivoBook\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chromium/Chrome/Edge executable found.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-32kpi-'))
const shotDir = process.env.KPI_SHOT_DIR || path.join(projectRoot, 'scratch', 'kpi-qa')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`32-KPI E2E failure: ${message}`)
}

function launch(command, args, options = {}) {
  const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...options })
  children.push(child)
  return child
}

function stopChildren() {
  for (const child of children.reverse()) {
    if (!child.killed) child.kill()
    child.stdout?.destroy()
    child.stderr?.destroy()
  }
}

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

process.on('exit', stopChildren)
process.on('SIGINT', () => { stopChildren(); process.exit(130) })

let socket
try {
  await mkdir(shotDir, { recursive: true })
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5207', '--strictPort'], {
    cwd: projectRoot,
    env: { ...process.env, VITE_SUPABASE_URL: ' ', VITE_SUPABASE_PUBLISHABLE_KEY: ' ' }
  })
  await waitForHttp(baseUrl)

  launch(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profilePath}`,
    '--window-size=1440,900', baseUrl
  ])

  let page
  const started = Date.now()
  while (!page && Date.now() - started < 15000) {
    const targets = await waitForJson(`http://127.0.0.1:${cdpPort}/json`)
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5207'))
    if (!page) await wait(100)
  }
  if (!page) throw new Error('Browser target not found.')

  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })

  let sequence = 0
  const pending = new Map()
  const runtimeErrors = []
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data)
    if (msg.id && pending.has(msg.id)) {
      const req = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) req.reject(new Error(`${req.method}: ${msg.error.message}`))
      else req.resolve(msg.result)
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      runtimeErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      runtimeErrors.push(msg.params.entry.text)
    }
  })

  function send(method, params = {}) {
    const id = ++sequence
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, method })
      socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text)
    return res.result.value
  }

  async function waitFor(expression, timeout = 20000) {
    const t0 = Date.now()
    while (Date.now() - t0 < timeout) {
      if (await evaluate(`Boolean(${expression})`)) return true
      await wait(50)
    }
    throw new Error(`Timed out waiting for: ${expression}`)
  }

  async function settle(ms = 120) {
    await evaluate('new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    if (ms) await wait(ms)
  }

  async function screenshot(name) {
    const res = await send('Page.captureScreenshot', { format: 'png' })
    const outPath = path.join(shotDir, `${name}.png`)
    await writeFile(outPath, Buffer.from(res.data, 'base64'))
    return outPath
  }

  async function navigate(route, selector) {
    await evaluate(`(async()=>{const r=(await import('/src/router/index.ts')).default;await r.push(${JSON.stringify(route)});return true})()`)
    await waitFor(`location.hash.split('?')[0]===${JSON.stringify(`#${route}`)} && Boolean(document.querySelector(${JSON.stringify(selector)}))`)
    await settle(160)
  }

  await send('Runtime.enable')
  await send('Log.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__)`)

  // Seed admin auth, drafts, certificates, media assets, and messages cleanly
  await evaluate(`(async () => {
    const auth = (await import('/src/stores/auth.ts')).useAuthStore();
    auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false, errorMessage: '' });

    const { createDefaultSiteSnapshot } = await import('/src/data/default/site.ts');
    const { createEditorSnapshot } = await import('/src/editor/editorSnapshot.ts');
    const rev = await import('/src/repositories/editorRevisionRepository.ts');
    const { supabaseClient } = await import('/src/lib/supabaseClient.ts');
    const msgRepo = (await import('/src/repositories/messageRepository.ts')).messageRepository;

    const snap1 = createEditorSnapshot(createDefaultSiteSnapshot());
    const snap2 = createEditorSnapshot(createDefaultSiteSnapshot());
    const nowIso = '2026-11-25T07:30:00.000Z';
    const makeDraft = (id, num, title, snap) => ({
      revision: {
        id, revision_number: num, lock_version: 1, draft_name: null, status: 'draft', base_revision_number: 1,
        created_by: 'admin-1', created_at: nowIso, updated_at: nowIso, published_at: null,
        source_draft_revision_id: null, published_by: null, publish_note: null,
        publication_kind: null, rollback_source_revision_id: null,
        snapshot: { ...snap, content: { ...snap.content, navigation: { ...snap.content.navigation, brand: title } } }
      },
      mediaReferences: [],
      summary: { total: 1 }
    });
    globalThis.__kpiDrafts = [
      makeDraft('draft-rev-2', 2, 'PORTFOLIO', snap2),
      makeDraft('draft-rev-1', 1, 'heheheehe', snap1)
    ];
    rev.editorDraftRepository.listDrafts = async () => globalThis.__kpiDrafts;
    rev.editorDraftRepository.loadDraft = async (id) => globalThis.__kpiDrafts.find((d) => !id || d.revision.id === id) ?? null;
    rev.editorDraftRepository.countDrafts = async () => globalThis.__kpiDrafts.length;
    rev.editorDraftRepository.renameDraft = async ({ draftRevisionId, draftName }) => {
      const idx = globalThis.__kpiDrafts.findIndex((d) => d.revision.id === draftRevisionId);
      if (idx === -1) throw new Error('Draft not found');
      const cur = globalThis.__kpiDrafts[idx];
      const next = {
        ...cur,
        revision: {
          ...cur.revision,
          draft_name: draftName?.trim() || null,
          lock_version: Number(cur.revision.lock_version ?? 1) + 1,
          updated_at: new Date().toISOString()
        }
      };
      globalThis.__kpiDrafts[idx] = next;
      return next;
    };
    rev.editorDraftRepository.discardDraft = async (id) => {
      globalThis.__kpiDrafts = globalThis.__kpiDrafts.filter((d) => d.revision.id !== id);
    };
    rev.favoriteRepository.listFavorites = async () => [];
    rev.favoriteRepository.countFavorites = async () => 0;
    rev.editorPublishRepository.getHistory = async () => [];
    rev.editorPublishRepository.getPublishedRevision = async () => null;
    rev.guestPublishedRepository.loadPublishedSnapshot = async () => null;

    const mediaRow = {
      id: 'doc-asset-1',
      storage_bucket: 'portfolio-media',
      storage_path: 'draft/library/documents/cert-doc-1.webp',
      mime_type: 'image/webp',
      file_size: 24576,
      width: 1200,
      height: 850,
      alt_text: 'Sertifikat Kompetensi Utama',
      source_url: '/social-preview.webp',
      created_at: nowIso,
      updated_at: nowIso
    };
    const certRows = [{
      id: 'cert-1',
      title: 'hohooho',
      date: '2026-11',
      description: 'jojoojo',
      order_index: 0,
      created_at: nowIso,
      updated_at: nowIso
    }];
    const certImgRows = [
      { id: 'cimg-thumb', certificate_id: 'cert-1', role: 'thumbnail', order_index: 0, media_asset_id: 'doc-asset-1', created_at: nowIso, updated_at: nowIso },
      { id: 'cimg-det-1', certificate_id: 'cert-1', role: 'detail', order_index: 0, media_asset_id: 'doc-asset-1', created_at: nowIso, updated_at: nowIso }
    ];

    const origFrom = supabaseClient.from.bind(supabaseClient);
    supabaseClient.from = (table) => {
      if (table === 'certificates') {
        const q = {
          select: () => q,
          order: () => Promise.resolve({ data: certRows, error: null })
        };
        return q;
      }
      if (table === 'certificate_images') {
        const q = {
          select: () => q,
          in: () => q,
          order: () => Promise.resolve({ data: certImgRows, error: null })
        };
        return q;
      }
      if (table === 'media_assets') {
        const q = {
          select: () => q,
          in: () => Promise.resolve({ data: [mediaRow], error: null })
        };
        return q;
      }
      return origFrom(table);
    };

    const messages = [{
      id: 'msg-1',
      name: 'Budi Santoso',
      email: 'budi@example.com',
      message: 'Halo Bu Lisa, saya tertarik berkolaborasi.',
      created_at: nowIso,
      updated_at: nowIso,
      expires_at: null,
      is_saved: true,
      ip_hash: 'a'.repeat(64),
      user_agent: 'runtime',
      status: 'read',
      read_at: nowIso
    }];
    msgRepo.list = async () => messages.map((m) => ({ ...m }));
    msgRepo.markRead = async () => messages[0];
    msgRepo.setSaved = async (_id, saved) => {
      messages[0] = { ...messages[0], is_saved: saved };
      return messages[0];
    };
    return true;
  })()`)

  // 1. Sidebar (KPI-05..06) & Draft Library (KPI-07..11)
  await navigate('/admin/drafts', '.library-page')
  await waitFor(`document.querySelectorAll('.draft-library-card').length === 2`)
  await evaluate(`document.querySelector('.admin-header .hamburger-btn').click()`)
  await settle(260)
  const sidebarAudit = await evaluate(`(() => {
    const items = [...document.querySelectorAll('#admin-sidebar .nav-item')].map((el) => ({
      label: el.textContent.trim(),
      href: el.getAttribute('href')
    }));
    return {
      hasEditLink: items.some((i) => i.href?.includes('/admin/edit') || i.label.toLowerCase() === 'edit'),
      count: items.length,
      labels: items.map((i) => i.label)
    };
  })()`)
  assert(!sidebarAudit.hasEditLink, `Sidebar still renders Edit link: ${JSON.stringify(sidebarAudit)}`)
  assert(sidebarAudit.labels.includes('Drafts') && sidebarAudit.labels.includes('Manage Certifikat'), `Sidebar missing expected links: ${JSON.stringify(sidebarAudit)}`)
  await screenshot('kpi-01-sidebar-without-edit')
  await evaluate(`document.querySelector('.admin-sidebar .hamburger-btn')?.click()`)
  await settle(260)

  const draftsAudit = await evaluate(`(() => {
    const headerTitle = document.querySelector('.admin-header .page-title')?.textContent?.trim();
    const metaText = document.querySelector('.library-meta')?.textContent?.trim();
    const card = document.querySelector('.draft-library-card');
    const delBtn = card.querySelector('.draft-library-card__delete');
    const renameBtn = card.querySelector('.draft-library-card__rename');
    const footerRect = card.querySelector('footer').getBoundingClientRect();
    const delRect = delBtn.getBoundingClientRect();
    const renameRect = renameBtn.getBoundingClientRect();
    return {
      headerTitle,
      metaText,
      renameLabel: renameBtn.textContent.trim(),
      deleteText: delBtn.textContent.trim(),
      deleteAria: delBtn.getAttribute('aria-label'),
      deleteHasSvg: Boolean(delBtn.querySelector('svg')),
      deleteRightAligned: delRect.left > renameRect.right && Math.abs(footerRect.right - delRect.right) < 22
    };
  })()`)
  assert(draftsAudit.headerTitle === 'Draft Library', `Header changed unexpectedly: ${JSON.stringify(draftsAudit)}`)
  assert(draftsAudit.metaText === '2 / 10 drafts', `2/10 counter changed: ${JSON.stringify(draftsAudit)}`)
  assert(draftsAudit.renameLabel === 'Edit Nama', `Rename button label mismatch: ${JSON.stringify(draftsAudit)}`)
  assert(draftsAudit.deleteText === '' && draftsAudit.deleteHasSvg && draftsAudit.deleteAria === 'Delete draft' && draftsAudit.deleteRightAligned, `Draft delete icon button alignment/text failed: ${JSON.stringify(draftsAudit)}`)
  await screenshot('kpi-02-drafts-desktop')

  await evaluate(`document.querySelector('.draft-library-card__rename').click()`)
  await settle(120)
  await screenshot('kpi-02c-drafts-rename-active')
  const renameCheck = await evaluate(`(async () => {
    const card = document.querySelector('.draft-library-card');
    const surface = card.querySelector('.draft-library-card__surface');
    const input = card.querySelector('.draft-library-card__rename-input');
    const saveBtn = card.querySelector('.draft-library-card__rename-action.is-save');
    const nestedInteractive = Boolean(surface.querySelector('input, button'));
    input.value = 'Draft Satu Uji';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    saveBtn.click();
    await new Promise((r) => setTimeout(r, 150));
    return {
      nestedInteractive,
      stillOnDrafts: location.hash.includes('/admin/drafts'),
      updatedTitle: card.querySelector('.draft-library-card__copy strong')?.textContent?.trim()
    };
  })()`)
  assert(!renameCheck.nestedInteractive && renameCheck.stillOnDrafts && renameCheck.updatedTitle === 'Draft Satu Uji', `Inline draft rename check failed: ${JSON.stringify(renameCheck)}`)

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await settle(160)
  await screenshot('kpi-02b-drafts-mobile')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await settle(160)

  await evaluate(`document.querySelector('.draft-library-card__surface').click()`)
  await waitFor(`location.hash.includes('/admin/edit?draft=')`)
  const openedDraftCheck = await evaluate(`document.querySelector('.source-indicator')?.textContent?.trim()`)
  assert(openedDraftCheck?.includes('Draft Satu Uji'), `Card surface click did not open renamed draft in Editor: ${openedDraftCheck}`)

  // 2. Certificates Main + Expanded + Edit Modal + Redirect (KPI-12..21)
  await navigate('/admin/certificates', '.cert-item')
  await evaluate(`document.querySelector('.cert-item .expand-btn').click()`)
  await settle(350)
  const certMainAudit = await evaluate(`(() => {
    const card = document.querySelector('.cert-item');
    const updateBtn = document.querySelector('.update-btn');
    const certCount = document.querySelector('.cert-count')?.textContent?.replace(/\\s+/g, ' ').trim();
    const certBody = document.querySelector('.cert-body');
    const crudGroup = document.querySelector('.cert-crud-group');
    const divider = document.querySelector('.cert-actions-divider');
    const expandBtn = document.querySelector('.expand-btn');
    const crudRect = crudGroup.getBoundingClientRect();
    const expandRect = expandBtn.getBoundingClientRect();
    return {
      cardBg: getComputedStyle(card).backgroundColor,
      updateBtnBg: getComputedStyle(updateBtn).backgroundColor,
      certBodyBg: getComputedStyle(certBody).backgroundColor,
      certCount,
      hasDividerSeparation: Boolean(divider) && expandRect.left > crudRect.right
    };
  })()`)
  assert(certMainAudit.cardBg === 'rgb(255, 255, 255)', `Certificate card not pure white: ${JSON.stringify(certMainAudit)}`)
  assert(certMainAudit.updateBtnBg === 'rgb(141, 54, 58)', `Update button still wrong color: ${JSON.stringify(certMainAudit)}`)
  assert(certMainAudit.hasDividerSeparation, `Edit/Delete not separated cleanly from expand button: ${JSON.stringify(certMainAudit)}`)
  await screenshot('kpi-03-certificates-expanded')

  await evaluate(`document.querySelector('.cert-item .edit-btn').click()`)
  await waitFor(`Boolean(document.querySelector('.cert-form-modal'))`)
  await settle(180)
  const certModalAudit = await evaluate(`(() => {
    const backdrop = document.querySelector('.modal-backdrop');
    const modal = document.querySelector('.cert-form-modal');
    const detailCards = [...modal.querySelectorAll('.selected-file-item')];
    const hasFileUploadInsideDetail = Boolean(modal.querySelector('.detail-actions-row input[type="file"]'));
    const uploadRedirectBtn = modal.querySelector('[data-test="cert-upload-redirect-btn"]');
    const pickDetailBtn = modal.querySelector('[data-test="pick-detail-btn"]');
    const pickThumbBtn = modal.querySelector('[data-test="pick-thumb-btn"]');
    return {
      title: modal.querySelector('#cert-form-title')?.textContent?.trim(),
      headerBg: getComputedStyle(modal.querySelector('.modal-header')).backgroundColor,
      bodyBg: getComputedStyle(modal.querySelector('.cert-form-body')).backgroundColor,
      actionsBg: getComputedStyle(modal.querySelector('.modal-actions')).backgroundColor,
      hasNestedDateCards: Boolean(modal.querySelector('.date-range-section, .date-input-card, .date-preview-pill')),
      startInputBg: getComputedStyle(modal.querySelector('[data-test="cert-start-date"]')).backgroundColor,
      thumbCardBg: modal.querySelector('.selected-thumb-card') ? getComputedStyle(modal.querySelector('.selected-thumb-card')).backgroundColor : null,
      detailMetaBg: detailCards[0] ? getComputedStyle(detailCards[0].querySelector('.detail-frame-meta')).backgroundColor : null,
      backdropFilter: backdrop ? getComputedStyle(backdrop).backdropFilter : '',
      detailCount: detailCards.length,
      detailHasFrameMedia: detailCards.every((el) => Boolean(el.querySelector('.detail-frame-media .tiny-preview'))),
      hasFileUploadInsideDetail,
      hasPickDetailBtn: Boolean(pickDetailBtn),
      hasUploadRedirectBtn: Boolean(uploadRedirectBtn),
      hasPickThumbBtn: Boolean(pickThumbBtn),
      hasManageGalleryLink: Boolean(modal.textContent?.includes('Kelola Galeri Dokumen'))
    };
  })()`)
  assert(certModalAudit.detailCount === 1 && certModalAudit.detailHasFrameMedia, `Detail flat frame check failed: ${JSON.stringify(certModalAudit)}`)
  assert(!certModalAudit.hasNestedDateCards, `Nested date card-in-card still exists: ${JSON.stringify(certModalAudit)}`)
  assert(!certModalAudit.hasManageGalleryLink, `Kelola Galeri Dokumen button still exists: ${JSON.stringify(certModalAudit)}`)
  assert(
    certModalAudit.headerBg === 'rgb(255, 255, 255)'
    && certModalAudit.bodyBg === 'rgb(255, 255, 255)'
    && certModalAudit.actionsBg === 'rgb(255, 255, 255)'
    && certModalAudit.startInputBg === 'rgb(255, 255, 255)'
    && certModalAudit.detailMetaBg === 'rgb(255, 255, 255)',
    `Certificate modal colors not pure white: ${JSON.stringify(certModalAudit)}`
  )
  assert(certModalAudit.backdropFilter.includes('grayscale'), `Certificate modal backdrop not grayscale-neutralized: ${JSON.stringify(certModalAudit)}`)
  assert(!certModalAudit.hasFileUploadInsideDetail && certModalAudit.hasPickDetailBtn && certModalAudit.hasUploadRedirectBtn, `KPI-20 detail buttons check failed: ${JSON.stringify(certModalAudit)}`)
  await screenshot('kpi-04-certificate-edit-modal')

  await evaluate(`document.querySelector('[data-test="cert-upload-redirect-btn"]').scrollIntoView({ block: 'center' })`)
  await settle(140)
  await screenshot('kpi-04b-certificate-edit-modal-detail')

  // Open Galeri Dokumen picker from inside Certificate form and verify neutral blur backdrop
  await evaluate(`document.querySelector('[data-test="pick-thumb-btn"]').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker-layer.is-centered .asset-picker'))`)
  await settle(180)
  const pickerBackdropAudit = await evaluate(`(() => {
    const layer = document.querySelector('.asset-picker-layer.is-centered');
    const style = getComputedStyle(layer);
    return { bg: style.backgroundColor, filter: style.backdropFilter };
  })()`)
  assert(pickerBackdropAudit.filter.includes('grayscale'), `Picker centered backdrop not neutral grayscale: ${JSON.stringify(pickerBackdropAudit)}`)
  await screenshot('kpi-04c-document-picker-neutral-blur')
  await evaluate(`document.querySelector('.asset-picker .close-button').click()`)
  await waitFor(`!document.querySelector('.asset-picker-layer')`)
  await settle(120)

  // Click Upload button inside Certificate Edit Modal -> must route directly to /admin/media/documents!
  await evaluate(`document.querySelector('[data-test="cert-upload-redirect-btn"]').click()`)
  await waitFor(`location.hash.includes('#/admin/media/documents') && Boolean(document.querySelector('.media-library-page'))`)
  await settle(200)
  await screenshot('kpi-06-media-documents')

  // 3. Manage Media Trash label & 3-Tab Upload Flows (KPI-22..24)
  await navigate('/admin/media', '.admin-media-page')
  const cleanupBtnText = await evaluate(`document.querySelector('[data-storage-cleanup-trigger]')?.textContent?.trim()`)
  assert(cleanupBtnText === 'Clean Trash' && !cleanupBtnText.includes('Storage'), `Trash button text mismatch: ${cleanupBtnText}`)
  await screenshot('kpi-05-media-trash-btn')

  const sourceBlobRes = await evaluate(`(async () => {
    const mediaResults = {};
    const router = (await import('/src/router/index.ts')).default;
    const library = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library');
    const webpBlob = await (await fetch('/social-preview.webp')).blob();

    const checkTab = async (route, file) => {
      await router.push(route);
      for (let i = 0; i < 60 && !document.querySelector('[data-media-tab-upload]'); i++) await new Promise(r => setTimeout(r, 25));
      const before = library.assets.length;
      const btnText = document.querySelector('[data-media-tab-upload]')?.textContent?.trim();
      const input = document.querySelector('[data-media-tab-upload-input]');
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      for (let i = 0; i < 80 && (library.mutating || library.assets.length === before); i++) await new Promise(r => setTimeout(r, 30));
      await new Promise(r => setTimeout(r, 80));
      const countLabel = document.querySelector('.media-library-page .item-count')?.textContent?.trim();
      mediaResults[route] = { btnText, before, after: library.assets.length, countLabel };
    };

    await checkTab('/admin/media/images', new File([webpBlob], 'kpi-tab-image.webp', { type: 'image/webp' }));
    await checkTab('/admin/media/videos', new File([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], 'kpi-tab-video.mp4', { type: 'video/mp4' }));
    await checkTab('/admin/media/documents', new File([webpBlob], 'kpi-tab-doc.webp', { type: 'image/webp' }));
    return mediaResults;
  })()`)
  for (const [route, info] of Object.entries(sourceBlobRes)) {
    assert(info.btnText === 'Upload' && info.after > info.before, `Tab upload failed on ${route}: ${JSON.stringify(info)}`)
  }
  // Verify Manage Media Upload dropzone has compact top-right switch inside dropzone without 'WEBP', and equal card heights
  await navigate('/admin/media', '.admin-media-page')
  await evaluate(`document.querySelector('.media-card-upload').click()`)
  await waitFor(`Boolean(document.querySelector('.dropzone-card .upload-target-switch'))`)
  await settle(160)
  const mediaUploadUiAudit = await evaluate(`(() => {
    const drop = document.querySelector('.dropzone-card');
    const queue = document.querySelector('.queue-card');
    const sw = drop.querySelector('.upload-target-switch');
    const docBtn = sw.querySelector('[data-upload-target-document]');
    const dRect = drop.getBoundingClientRect();
    const qRect = queue.getBoundingClientRect();
    const sRect = sw.getBoundingClientRect();
    return {
      switchInsideDrop: drop.contains(sw),
      switchTopRight: sRect.top >= dRect.top && sRect.right <= dRect.right && sRect.left > dRect.left + dRect.width * 0.4,
      docLabel: docBtn?.textContent?.trim(),
      heightDelta: Math.abs(dRect.height - qRect.height)
    };
  })()`)
  assert(
    mediaUploadUiAudit.switchInsideDrop
    && mediaUploadUiAudit.switchTopRight
    && mediaUploadUiAudit.docLabel === 'Dokumen'
    && !mediaUploadUiAudit.docLabel.includes('WEBP')
    && mediaUploadUiAudit.heightDelta < 2,
    `Manage Media upload workspace layout failed: ${JSON.stringify(mediaUploadUiAudit)}`
  )
  await screenshot('kpi-05b-media-upload-workspace')

  await navigate('/admin/media/videos', '.media-library-page')
  await evaluate(`(async()=>{const f=await import('/src/composables/useProductFeedback.ts');f.productFeedback.clear();return true})()`)
  await settle(120)
  await screenshot('kpi-06b-media-videos')

  // 4. Favorites & Publish History Surgical Checks (KPI-25..28)
  await navigate('/admin/favorites', '.product-empty-state')
  const favAudit = await evaluate(`(() => {
    const state = document.querySelector('.product-empty-state');
    const btns = [...state.querySelectorAll('.product-empty-state__actions button')];
    const containerRect = state.querySelector('.product-empty-state__actions').getBoundingClientRect();
    const btnRect = btns[0].getBoundingClientRect();
    const centerDelta = Math.abs((btnRect.left + btnRect.width / 2) - (containerRect.left + containerRect.width / 2));
    return {
      text: state.innerText,
      btnCount: btns.length,
      btnText: btns[0]?.textContent?.trim(),
      centerDelta: Number(centerDelta.toFixed(1))
    };
  })()`)
  assert(!favAudit.text.includes('Mark a saved Draft') && favAudit.btnCount === 1 && favAudit.btnText === 'Browse Drafts' && favAudit.centerDelta < 2, `Favorite empty state failed: ${JSON.stringify(favAudit)}`)
  await screenshot('kpi-07-favorites-empty')

  await navigate('/admin/published', '.product-empty-state')
  const pubAudit = await evaluate(`(() => {
    const state = document.querySelector('.product-empty-state');
    const btns = [...state.querySelectorAll('.product-empty-state__actions button')];
    const containerRect = state.querySelector('.product-empty-state__actions').getBoundingClientRect();
    const btnRect = btns[0].getBoundingClientRect();
    const centerDelta = Math.abs((btnRect.left + btnRect.width / 2) - (containerRect.left + containerRect.width / 2));
    return {
      text: state.innerText,
      btnCount: btns.length,
      btnText: btns[0]?.textContent?.trim(),
      centerDelta: Number(centerDelta.toFixed(1))
    };
  })()`)
  assert(!pubAudit.text.includes('Save a Draft') && pubAudit.btnCount === 1 && pubAudit.btnText === 'Open Draft Library' && pubAudit.centerDelta < 2, `Publish empty state failed: ${JSON.stringify(pubAudit)}`)
  await screenshot('kpi-08-publish-empty')

  // 5. Messages Opened Header + Bottom Same-Line Timestamp + Save Button Clean Styling (KPI-29..30)
  await navigate('/admin/messages', '.message-row')
  await evaluate(`document.querySelector('.message-row').click()`)
  await waitFor(`Boolean(document.querySelector('.message-detail .detail-timestamp'))`)
  await settle(160)
  const msgAudit = await evaluate(`(() => {
    const detail = document.querySelector('.message-detail');
    const row = document.querySelector('.message-row');
    const listSaveBtn = row.querySelector('.message-save-btn');
    const listBottomSavedBadge = row.querySelector('.message-badge--saved');
    const saveBtn = detail.querySelector('.detail-save');
    const identity = detail.querySelector('.detail-sender-identity');
    const footnote = detail.querySelector('.detail-footnote');
    const ts = detail.querySelector('.detail-timestamp');
    const idRect = identity.getBoundingClientRect();
    const saveRect = saveBtn.getBoundingClientRect();
    const footRect = footnote.getBoundingClientRect();
    const tsRect = ts.getBoundingClientRect();
    const isSaved = saveBtn.classList.contains('detail-save--active');
    const detailSaveBg = getComputedStyle(saveBtn).backgroundColor;
    const listSaveBg = getComputedStyle(listSaveBtn).backgroundColor;
    return {
      isSaved,
      detailSaveBg,
      listSaveBg,
      hasListBottomSavedBadge: Boolean(listBottomSavedBadge),
      saveOnRight: saveRect.left > idRect.left && saveRect.right >= idRect.right,
      footnoteText: footnote.textContent.trim(),
      timestampText: ts.textContent.trim(),
      sameRow: Math.abs(footRect.top - tsRect.top) < 8 && tsRect.left > footRect.right
    };
  })()`)
  assert(
    msgAudit.saveOnRight
    && msgAudit.sameRow
    && /2026/.test(msgAudit.timestampText)
    && msgAudit.listSaveBg === 'rgba(0, 0, 0, 0)'
    && !msgAudit.hasListBottomSavedBadge
    && (msgAudit.isSaved ? msgAudit.detailSaveBg === 'rgb(249, 226, 229)' : msgAudit.detailSaveBg === 'rgba(0, 0, 0, 0)'),
    `Messages header/timestamp/save styling failed: ${JSON.stringify(msgAudit)}`
  )
  await screenshot('kpi-09-messages-detail')

  // Toggle to Unsaved state (and back) to verify both saved pill & unsaved transparent styling + zero pink bg on list heart
  const msgSaveToggleAudit = await evaluate(`(async () => {
    const saveBtn = document.querySelector('.detail-save');
    const listSaveBtn = document.querySelector('.message-row .message-save-btn');
    saveBtn.click();
    for (let i = 0; i < 60 && saveBtn.disabled; i++) await new Promise(r => setTimeout(r, 25));
    await new Promise(r => setTimeout(r, 260));
    const afterFirstClick = {
      isSaved: saveBtn.classList.contains('detail-save--active'),
      detailSaveBg: getComputedStyle(saveBtn).backgroundColor,
      listSaveBg: getComputedStyle(listSaveBtn).backgroundColor,
      hasBottomSavedBadge: Boolean(document.querySelector('.message-row .message-badge--saved'))
    };
    saveBtn.click();
    for (let i = 0; i < 60 && saveBtn.disabled; i++) await new Promise(r => setTimeout(r, 25));
    await new Promise(r => setTimeout(r, 260));
    const afterSecondClick = {
      isSaved: saveBtn.classList.contains('detail-save--active'),
      detailSaveBg: getComputedStyle(saveBtn).backgroundColor,
      listSaveBg: getComputedStyle(listSaveBtn).backgroundColor,
      hasBottomSavedBadge: Boolean(document.querySelector('.message-row .message-badge--saved'))
    };
    return { afterFirstClick, afterSecondClick };
  })()`)
  assert(
    !msgSaveToggleAudit.afterFirstClick.isSaved
    && msgSaveToggleAudit.afterFirstClick.detailSaveBg === 'rgba(0, 0, 0, 0)'
    && msgSaveToggleAudit.afterFirstClick.listSaveBg === 'rgba(0, 0, 0, 0)'
    && !msgSaveToggleAudit.afterFirstClick.hasBottomSavedBadge
    && msgSaveToggleAudit.afterSecondClick.isSaved
    && msgSaveToggleAudit.afterSecondClick.detailSaveBg === 'rgb(249, 226, 229)'
    && msgSaveToggleAudit.afterSecondClick.listSaveBg === 'rgba(0, 0, 0, 0)'
    && !msgSaveToggleAudit.afterSecondClick.hasBottomSavedBadge,
    `Messages save/unsave toggle audit failed: ${JSON.stringify(msgSaveToggleAudit)}`
  )
  await screenshot('kpi-09b-messages-saved-verified')

  assert(runtimeErrors.length === 0, `Runtime console errors encountered: ${JSON.stringify(runtimeErrors)}`)

  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'admin-32kpi-ui-runtime',
    shotDir,
    sidebarAudit,
    draftsAudit,
    certMainAudit,
    certModalAudit,
    cleanupBtnText,
    mediaTabUploads: sourceBlobRes,
    favAudit,
    pubAudit,
    msgAudit
  }, null, 2))
} finally {
  try { socket?.close() } catch { /* ignore */ }
  stopChildren()
  await rm(profilePath, { recursive: true, force: true }).catch(() => undefined)
}
