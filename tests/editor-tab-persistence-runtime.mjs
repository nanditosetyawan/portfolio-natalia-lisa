import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5195'
const cdpPort = 9355
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Users\\VivoBook\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chromium/Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-tab-persistence-'))
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Tab persistence runtime failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5195', '--strictPort'], {
    cwd: projectRoot,
    env: { ...process.env, VITE_SUPABASE_URL: ' ', VITE_SUPABASE_PUBLISHABLE_KEY: ' ' }
  })
  await waitForHttp(baseUrl)

  launch(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profilePath}`,
    '--window-size=1600,1000', baseUrl
  ])

  let page
  const targetStarted = Date.now()
  while (!page && Date.now() - targetStarted < 15000) {
    const targets = await waitForJson(`http://127.0.0.1:${cdpPort}/json`)
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5195'))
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
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data)
    if (msg.id && pending.has(msg.id)) {
      const req = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? req.reject(new Error(msg.error.message)) : req.resolve(msg.result)
    }
  })

  const send = (method, params = {}) => {
    const id = ++sequence
    socket.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
  }
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text)
    return res.result.value
  }
  const waitFor = async (expression, timeout = 15000) => {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (await evaluate(expression)) return
      await wait(60)
    }
    throw new Error(`Timed out: ${expression}`)
  }

  await send('Runtime.enable')
  await send('Page.enable')
  await send('DOM.enable')
  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia)`)

  const setFileInput = async (selector, filePath) => {
    const { root } = await send('DOM.getDocument', { depth: -1, pierce: true })
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
    assert(Boolean(nodeId), `Missing file input ${selector}`)
    await send('DOM.setFileInputFiles', { nodeId, files: [filePath] })
  }

  const enterEditor = async (targetPath = '/admin/edit') => {
    await evaluate(`(async()=>{
      const auth = (await import('/src/stores/auth.ts')).useAuthStore();
      auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false });
      await (await import('/src/router/index.ts')).default.push(${JSON.stringify(targetPath)});
      return true;
    })()`)
    await waitFor(`Boolean(document.querySelector('.edit-page') && document.querySelector('[data-editor-object-id="about-cta-learn-more"]') && document.querySelector('[data-editor-object-id="portfolio-hero"]'))`)
    await wait(120)
  }

  await enterEditor('/admin/edit')

  // 1. Make multi-section unsaved edits matching user workflow: Main/Hero title, About text, rotated button, uploaded dynamic image + moved portrait
  await evaluate(`(async()=>{
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const tick = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const selectObj = async (id) => {
      const obj = editor.objects.find(o => o.id === id);
      const sec = document.querySelector('#section-select');
      sec.value = obj.section; sec.dispatchEvent(new Event('change', { bubbles: true })); await tick();
      const ent = document.querySelector('#entity-select');
      ent.value = obj.id; ent.dispatchEvent(new Event('change', { bubbles: true })); await tick();
    };

    // Edit Main/Portfolio title
    await selectObj('portfolio-hero');
    const heroInput = document.querySelector('[data-property-category="content"] input');
    heroInput.value = 'MAIN EDITED'; heroInput.dispatchEvent(new Event('input', { bubbles: true })); await tick();

    // Edit About title
    await selectObj('about');
    const aboutInput = document.querySelector('[data-property-category="content"] input');
    aboutInput.value = 'JOKOWI'; aboutInput.dispatchEvent(new Event('input', { bubbles: true })); await tick();

    // Rotate & color About CTA button
    await selectObj('about-cta-learn-more');
    const rotInput = document.querySelector('[data-property-key="font.rotate"] input');
    rotInput.value = '-14'; rotInput.dispatchEvent(new Event('input', { bubbles: true })); await tick();

    // Drag/move About foreground portrait via Media X/Y inputs in Inspector UI
    await selectObj('about-foreground-portrait');
    const pxInput = document.querySelector('[data-property-key="media.positionX"] input');
    pxInput.value = '42'; pxInput.dispatchEvent(new Event('input', { bubbles: true })); await tick();
    const pyInput = document.querySelector('[data-property-key="media.positionY"] input');
    pyInput.value = '-18'; pyInput.dispatchEvent(new Event('input', { bubbles: true })); await tick();
    return true;
  })()`)

  const webpFixture = path.join(projectRoot, 'public', 'social-preview.webp')
  assert(existsSync(webpFixture), 'Missing social-preview.webp fixture')
  await evaluate(`document.querySelector('[data-property-key="media.choose"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-upload-card="true"] input[type="file"]'))`)
  const assetsBeforeTabUpload = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length`)
  await setFileInput('.asset-picker [data-asset-upload-card="true"] input[type="file"]', webpFixture)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length === ${assetsBeforeTabUpload + 1}`)
  await evaluate(`document.querySelector('.asset-picker footer button.primary').click()`)
  await waitFor(`(() => { const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor'); return editor.draftSnapshot.instances.filter(item => item.type === 'image').length > 0 && Boolean(document.querySelector('[data-snapshot-instance-type="image"]')); })()`)

  const uploadResult = await evaluate(`(() => {
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const inst = editor.draftSnapshot.instances.find(item => item.type === 'image');
    return {
      instanceId: inst?.instanceId ?? null,
      historyCount: editor.commandHistory.length,
      hasUnsaved: editor.hasUnsavedChanges
    };
  })()`)
  assert(uploadResult.instanceId && uploadResult.hasUnsaved && uploadResult.historyCount >= 4, `Initial setup failed: ${JSON.stringify(uploadResult)}`)

  // Give async FileReader fallback time to write offline preview into sessionStorage, then switch to a real second browser tab and back
  await wait(350)
  const originalTargetId = page.id
  const { targetId: secondTabId } = await send('Target.createTarget', { url: 'about:blank' })
  await send('Target.activateTarget', { targetId: secondTabId })
  await evaluate(`document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide'));`)
  await wait(400)
  await send('Target.activateTarget', { targetId: originalTargetId })
  await send('Target.closeTarget', { targetId: secondTabId })
  await wait(150)

  const readState = async () => evaluate(`(() => {
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const heroEl = document.querySelector('[data-editor-object-id="portfolio-hero"]');
    const aboutEl = document.querySelector('[data-editor-object-id="about"]');
    const ctaEl = document.querySelector('[data-editor-object-id="about-cta-learn-more"]');
    const imgEl = document.querySelector('[data-snapshot-instance-type="image"]');
    return {
      draftRevisionId: editor.draftRevisionId,
      portfolioTitle: editor.draftSnapshot.content.portfolio.title,
      heroDomText: heroEl?.textContent?.trim() ?? '',
      aboutTitle: editor.draftSnapshot.content.about.title,
      aboutDomText: aboutEl?.textContent?.trim() ?? '',
      ctaRotation: editor.draftSnapshot.layout['about-cta-learn-more']?.rotation ?? null,
      ctaRotateStyle: ctaEl?.style.rotate ?? '',
      portraitLayout: JSON.parse(JSON.stringify(editor.draftSnapshot.layout['about-foreground-portrait'] ?? null)),
      instanceCount: editor.draftSnapshot.instances.filter(item => item.type === 'image').length,
      instanceComplete: Boolean(imgEl && imgEl.complete && imgEl.naturalWidth > 0),
      historyCount: editor.commandHistory.length,
      hasUnsaved: editor.hasUnsavedChanges,
      storagePresent: Boolean(window.sessionStorage.getItem('portfolio:editor-unsaved-workspace:v1'))
    };
  })()`)

  const checkPreserved = (label, state) => {
    assert(
      state.portfolioTitle === 'MAIN EDITED'
        && state.heroDomText.includes('MAIN EDITED')
        && state.aboutTitle === 'JOKOWI'
        && state.aboutDomText.includes('JOKOWI')
        && (state.ctaRotation === -14 || state.ctaRotation === '-14deg')
        && state.ctaRotateStyle === '-14deg'
        && Number.parseFloat(String(state.portraitLayout?.x)) === 42
        && Number.parseFloat(String(state.portraitLayout?.y)) === -18
        && state.instanceCount === 1
        && state.instanceComplete
        && state.historyCount >= 4
        && state.hasUnsaved
        && state.storagePresent,
      `${label} lost unsaved changes: ${JSON.stringify(state)}`
    )
  }

  checkPreserved('After browser tab switch', await readState())

  // 2. Test Admin route switch away and back (Sidebar -> Dashboard -> Media Library -> Edit Content)
  await evaluate(`(async()=>{
    const router = (await import('/src/router/index.ts')).default;
    await router.push('/admin');
    await new Promise(r => requestAnimationFrame(r));
    await router.push('/admin/media');
    await new Promise(r => requestAnimationFrame(r));
    return true;
  })()`)
  await wait(120)
  await enterEditor('/admin/edit')
  checkPreserved('After Admin route switches', await readState())

  // 3. Test full Page Reload (simulating Chromium Memory Saver discarding background browser tab while away)
  await evaluate(`window.__preReload = true`)
  await send('Page.reload', { ignoreCache: false })
  await waitFor(`!window.__preReload && Boolean(document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia)`)
  await enterEditor('/admin/edit')
  await waitFor(`(() => { const img = document.querySelector('[data-snapshot-instance-type="image"]'); return Boolean(img && img.complete && img.naturalWidth > 0); })()`)
  checkPreserved('After tab-discard full page reload', await readState())

  // 4. Verify Undo & Redo STILL work after reload
  const afterUndo = await evaluate(`(async()=>{
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    editor.undo();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const instancesAfterUndo = editor.draftSnapshot.instances.filter(item => item.type === 'image').length;
    const canRedo = editor.canRedo;
    editor.redo();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { instancesAfterUndo, canRedo, instancesAfterRedo: editor.draftSnapshot.instances.filter(item => item.type === 'image').length };
  })()`)
  assert(afterUndo.instancesAfterUndo === 0 && afterUndo.canRedo && afterUndo.instancesAfterRedo === 1, `Undo/Redo after reload failed: ${JSON.stringify(afterUndo)}`)

  // 5. Verify Save Draft clears recovery storage cleanly
  await evaluate(`document.querySelector('[data-testid="admin-save-draft"], button[title*="Save"], .save-btn')?.click?.();`)
  const saveClicked = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Save Draft');
    btn?.click();
    return Boolean(btn);
  })()`)
  assert(saveClicked, 'Save Draft button was not found.')
  await waitFor(`(() => {
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return !editor.hasUnsavedChanges && !editor.isSavingDraft && !window.sessionStorage.getItem('portfolio:editor-unsaved-workspace:v1');
  })()`)

  // 6. Verify Discard Draft (from edited new workspace) clears persisted backup so reload stays clean
  await evaluate(`(async()=>{
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    editor.setProperty('about', 'content.about.title', 'TEMP UNSAVED EDIT');
    await new Promise(r => requestAnimationFrame(r));
    window.dispatchEvent(new Event('pagehide'));
    return true;
  })()`)
  await wait(320)
  assert(await evaluate(`Boolean(window.sessionStorage.getItem('portfolio:editor-unsaved-workspace:v1'))`), 'Expected temp unsaved workspace backup before discard.')

  await evaluate(`(() => {
    document.querySelector('.discard-draft-button')?.click();
  })()`)
  await waitFor(`(() => {
    const confirm = document.querySelector('.product-confirmation__confirm');
    if (confirm) { confirm.click(); return true; }
    return false;
  })()`)
  await waitFor(`(() => {
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return !editor.hasUnsavedChanges && editor.draftSnapshot.content.about.title !== 'TEMP UNSAVED EDIT' && !window.sessionStorage.getItem('portfolio:editor-unsaved-workspace:v1');
  })()`)

  await evaluate(`window.__preReload = true`)
  await send('Page.reload', { ignoreCache: false })
  await waitFor(`!window.__preReload && Boolean(document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia)`)
  await enterEditor('/admin/edit')
  const afterDiscardReload = await readState()
  assert(
    afterDiscardReload.aboutTitle !== 'TEMP UNSAVED EDIT'
      && afterDiscardReload.aboutTitle !== 'JOKOWI'
      && !afterDiscardReload.hasUnsaved
      && !afterDiscardReload.storagePresent,
    `Discarded changes unexpectedly returned after reload: ${JSON.stringify(afterDiscardReload)}`
  )

  console.log(JSON.stringify({ status: 'PASS', scope: 'editor-tab-persistence-runtime', afterUndo, afterDiscardReload }, null, 2))
} finally {
  try { socket?.close() } catch { /* best effort */ }
  stopChildren()
  await wait(200)
  try { await rm(profilePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }) } catch { /* lock cleanup */ }
}
