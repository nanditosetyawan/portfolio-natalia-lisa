import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5216'
const cdpPort = 9376
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-font-library-'))
const shotDir = process.env.FONT_LIB_SHOT_DIR || path.join(tmpdir(), 'portfolio-font-library-shots')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Font library runtime failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5216', '--strictPort'], {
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
  const started = Date.now()
  while (!page && Date.now() - started < 15000) {
    const targets = await waitForJson(`http://127.0.0.1:${cdpPort}/json`)
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5216'))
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
    const msg = JSON.parse(String(data))
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
      return
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      runtimeErrors.push(msg.params?.exceptionDetails?.text || 'Runtime exception')
    }
  })

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text)
    return res.result?.value
  }
  const waitFor = async (expression, timeout = 15000) => {
    const start = Date.now()
    while (Date.now() - start < timeout) {
      if (await evaluate(expression)) return true
      await wait(60)
    }
    throw new Error(`Timed out waiting for: ${expression}`)
  }
  const saveShot = async (name) => {
    const res = await send('Page.captureScreenshot', { format: 'png' })
    const out = path.join(shotDir, name)
    await writeFile(out, Buffer.from(res.data, 'base64'))
    return out
  }
  const dragPointer = async (x0, y0, dx, dy) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1 })
    for (let i = 1; i <= 6; i += 1) {
      await send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(x0 + (dx * i) / 6),
        y: Math.round(y0 + (dy * i) / 6),
        button: 'left',
        buttons: 1
      })
      await wait(20)
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x0 + dx, y: y0 + dy, button: 'left', clickCount: 1 })
    await wait(80)
  }

  await send('Runtime.enable')
  await send('Page.enable')
  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__)`)
  await evaluate(`(async()=>{
    const auth = (await import('/src/stores/auth.ts')).useAuthStore();
    auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false });
    await (await import('/src/router/index.ts')).default.push('/admin/edit');
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('.edit-page [data-editor-object-id="portfolio-hero"]'))`)
  await wait(250)

  // 1. Select portfolio-hero and open the styled Font dropdown
  await evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const e=document.querySelector('[data-admin-entity-select]');
    e.value='portfolio-hero'; e.dispatchEvent(new Event('change',{bubbles:true})); await tick();
    const toggle=document.querySelector('[data-property-category="font"] .accordion-toggle');
    if (toggle && toggle.getAttribute('aria-expanded')==='false') { toggle.click(); await tick(); }
    document.querySelector('[data-property-key="font.family"] [data-font-dropdown-trigger]')?.click();
    await tick();
  })()`)
  await waitFor(`Boolean(document.querySelector('[data-font-dropdown-menu="true"]'))`)
  await wait(120)

  const dropdownAudit = await evaluate(`(()=>{
    const menu = document.querySelector('[data-font-dropdown-menu="true"]');
    const options = [...menu.querySelectorAll('[data-font-option]')].map(el => el.dataset.fontOption);
    const moreBtn = menu.querySelector('[data-font-library-trigger="true"]');
    const children = [...menu.children];
    return {
      options,
      hasMoreBtn: Boolean(moreBtn),
      moreText: moreBtn?.textContent?.trim(),
      moreIsLastSection: Boolean(children[children.length - 1]?.contains(moreBtn))
    };
  })()`)
  assert(
    JSON.stringify(dropdownAudit.options) === JSON.stringify(['Inter', 'Georgia', 'Impact', 'Arial'])
      && dropdownAudit.hasMoreBtn
      && dropdownAudit.moreIsLastSection,
    `Dropdown layout mismatch: ${JSON.stringify(dropdownAudit)}`
  )
  const shotDropdown = await saveShot('font-dropdown-open.png')

  // 2. Click "More Fonts" button at bottom of dropdown -> opens floating Font Library window
  await evaluate(`document.querySelector('[data-font-library-trigger="true"]').click()`)
  await waitFor(`Boolean(document.querySelector('[data-font-library-window="true"]'))`)
  await wait(250)

  // Wait for all 8 newly added font faces to load
  const loadedFonts = await evaluate(`(async()=>{
    await document.fonts.ready;
    const names = ['Bangers', 'Great Vibes', 'JetBrains Mono', 'Marck Script', 'Nanum Pen Script', 'Permanent Marker', 'Press Start 2P', 'Rancho'];
    const checks = {};
    for (const n of names) {
      try { await document.fonts.load('400 28px "' + n + '"'); } catch {}
      checks[n] = document.fonts.check('400 28px "' + n + '"');
    }
    // Also verify JetBrains Mono variable weights (300 vs 800) produce distinct ink
    const inkFor = (w) => {
      const c = document.createElement('canvas'); c.width = 360; c.height = 80;
      const ctx = c.getContext('2d');
      ctx.font = w + ' 40px "JetBrains Mono", monospace';
      ctx.fillStyle = '#000'; ctx.fillText('Aa 01', 4, 56);
      const d = ctx.getImageData(0, 0, 360, 80).data;
      let ink = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) ink += d[i];
      return ink;
    };
    return { checks, jb300: inkFor(300), jb800: inkFor(800) };
  })()`)
  assert(
    Object.values(loadedFonts.checks).every(Boolean) && loadedFonts.jb800 > loadedFonts.jb300,
    `New fonts did not load cleanly: ${JSON.stringify(loadedFonts)}`
  )

  const windowAudit = await evaluate(`(()=>{
    const layer = document.querySelector('.font-window-layer');
    const win = document.querySelector('[data-font-library-window="true"]');
    const header = win.querySelector('[data-font-window-drag="true"]');
    const cards = [...win.querySelectorAll('[data-font-card-id]')].map(c => c.dataset.fontCardId);
    const cancel = win.querySelector('[data-font-library-cancel="true"]');
    const add = win.querySelector('[data-font-library-add="true"]');
    const headerButtons = [...header.querySelectorAll('button')];
    const cr = cancel.getBoundingClientRect();
    const ar = add.getBoundingClientRect();
    const wr = win.getBoundingClientRect();
    return {
      layerPointerEvents: getComputedStyle(layer).pointerEvents,
      headerButtonCount: headerButtons.length,
      cardCount: cards.length,
      cards,
      cancelBg: getComputedStyle(cancel).backgroundColor,
      addDisabledInitially: add.disabled,
      cancelW: Math.round(cr.width),
      addW: Math.round(ar.width),
      actionsBottomRight: cr.right <= wr.right && ar.right <= wr.right && ar.left > cr.left && ar.bottom > wr.top + wr.height * 0.75,
      rect: { x: Math.round(wr.left), y: Math.round(wr.top), w: Math.round(wr.width), h: Math.round(wr.height) }
    };
  })()`)
  // Select a card briefly to verify rich full-card Cobalt highlight, zero category badges, and unclipped previews
  await evaluate(`document.querySelector('[data-font-card-id="permanent-marker"]').click()`)
  await wait(240)
  const visualPolishAudit = await evaluate(`(()=>{
    const win = document.querySelector('[data-font-library-window="true"]');
    const body = win.querySelector('[data-font-library-grid="true"]');
    const selected = win.querySelector('[data-font-card-id="permanent-marker"]');
    const previews = [...win.querySelectorAll('.font-card-preview')].map(box => {
      const span = box.querySelector('span');
      const br = box.getBoundingClientRect();
      const sr = span.getBoundingClientRect();
      return {
        clippedX: sr.left < br.left + 1 || sr.right > br.right - 1,
        clippedY: sr.top < br.top + 1 || sr.bottom > br.bottom - 1
      };
    });
    return {
      bodyBg: getComputedStyle(body).backgroundColor,
      footerBg: getComputedStyle(win.querySelector('.font-window-footer')).backgroundColor,
      categoryBadgeCount: win.querySelectorAll('.font-card-tag, .font-card-index, .font-card-spec').length,
      selectedPreviewBg: getComputedStyle(selected.querySelector('.font-card-preview')).backgroundColor,
      selectedMetaBg: getComputedStyle(selected.querySelector('.font-card-meta')).backgroundColor,
      enabledAddBg: getComputedStyle(win.querySelector('[data-font-library-add="true"]')).backgroundColor,
      anyPreviewClipped: previews.some(p => p.clippedX || p.clippedY)
    };
  })()`)
  assert(
    windowAudit.layerPointerEvents === 'none'
      && windowAudit.headerButtonCount === 0
      && windowAudit.cardCount === 8
      && windowAudit.cancelBg === 'rgb(217, 45, 54)'
      && visualPolishAudit.enabledAddBg === 'rgb(243, 201, 105)'
      && visualPolishAudit.enabledAddBg !== windowAudit.cancelBg
      && visualPolishAudit.bodyBg === 'rgb(246, 242, 228)'
      && visualPolishAudit.footerBg === 'rgba(124, 67, 64, 0.76)'
      && visualPolishAudit.categoryBadgeCount === 0
      && visualPolishAudit.selectedPreviewBg === 'rgb(255, 244, 212)'
      && visualPolishAudit.selectedMetaBg === 'rgb(110, 57, 55)'
      && !visualPolishAudit.anyPreviewClipped
      && Math.abs(windowAudit.cancelW - windowAudit.addW) <= 1
      && windowAudit.addDisabledInitially === true
      && windowAudit.actionsBottomRight,
    `Font Library window audit failed: ${JSON.stringify({ ...windowAudit, visualPolishAudit })}`
  )
  const shotWindowDefault = await saveShot('font-library-default.png')

  // 3. Drag the window via its title bar and verify it moves so canvas behind is visible
  const dragPt = await evaluate(`(()=>{
    const h = document.querySelector('[data-font-window-drag="true"]').getBoundingClientRect();
    return { x: Math.round(h.left + h.width * 0.4), y: Math.round(h.top + h.height * 0.5) };
  })()`)
  await dragPointer(dragPt.x, dragPt.y, 180, 55)
  const afterDrag = await evaluate(`(()=>{
    const r = document.querySelector('[data-font-library-window="true"]').getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  })()`)
  assert(afterDrag.x > windowAudit.rect.x + 120 && afterDrag.y > windowAudit.rect.y + 30, `Window drag failed: before=${JSON.stringify(windowAudit.rect)} after=${JSON.stringify(afterDrag)}`)

  // 4. Resize the window smaller via bottom-right handle and confirm dynamic grid reflows cleanly
  const resizePt = await evaluate(`(()=>{
    const h = document.querySelector('[data-font-window-resize="se"]').getBoundingClientRect();
    return { x: Math.round(h.left + h.width * 0.5), y: Math.round(h.top + h.height * 0.5) };
  })()`)
  await dragPointer(resizePt.x, resizePt.y, -300, -140)
  const afterResize = await evaluate(`(()=>{
    const win = document.querySelector('[data-font-library-window="true"]');
    const body = win.querySelector('[data-font-library-grid="true"]');
    const searchField = win.querySelector('.font-search-field');
    const countNote = win.querySelector('.font-count-note');
    const cancel = win.querySelector('[data-font-library-cancel="true"]');
    const add = win.querySelector('[data-font-library-add="true"]');
    const r = win.getBoundingClientRect();
    const br = body.getBoundingClientRect();
    const sr = searchField.getBoundingClientRect();
    const cntR = countNote.getBoundingClientRect();
    const canR = cancel.getBoundingClientRect();
    const addR = add.getBoundingClientRect();
    const cards = [...win.querySelectorAll('[data-font-card-id]')];
    const rowTops = new Set(cards.map(c => Math.round(c.getBoundingClientRect().top)));
    return {
      w: Math.round(r.width),
      h: Math.round(r.height),
      overflowX: body.scrollWidth > body.clientWidth + 1 || br.right > r.right + 1,
      rowCount: rowTops.size,
      searchInside: sr.right <= r.right - 8 && sr.left >= r.left,
      countInside: cntR.right <= r.right - 8 && cntR.left >= r.left,
      addInside: addR.right <= r.right - 8 && canR.left >= r.left + 8,
      cancelW: Math.round(canR.width),
      addW: Math.round(addR.width)
    };
  })()`)
  assert(
    afterResize.w < afterDrag.w - 200
      && afterResize.h < afterDrag.h - 80
      && !afterResize.overflowX
      && afterResize.rowCount >= 4
      && afterResize.searchInside
      && afterResize.countInside
      && afterResize.addInside
      && Math.abs(afterResize.cancelW - afterResize.addW) <= 1,
    `Window resize or dynamic grid reflow failed: before=${JSON.stringify(afterDrag)} after=${JSON.stringify(afterResize)}`
  )
  const shotWindowResized = await saveShot('font-library-resized.png')

  // 5. Search filter + honest empty state + reset
  await evaluate(`(async()=>{
    const inp = document.querySelector('[data-font-library-search="true"]');
    inp.value = 'zzzz-none'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 40));
  })()`)
  const emptyVisible = await evaluate(`Boolean(document.querySelector('.font-empty-state')) && document.querySelectorAll('[data-font-card-id]').length === 0`)
  assert(emptyVisible, 'Empty search state did not appear')
  await evaluate(`document.querySelector('.empty-reset-btn').click()`)
  await wait(50)
  assert((await evaluate(`document.querySelectorAll('[data-font-card-id]').length`)) === 8, 'Empty state reset failed')

  // 6. Select Great Vibes -> Cancel -> must NOT apply font
  await evaluate(`document.querySelector('[data-font-card-id="great-vibes"]').click()`)
  await wait(40)
  await evaluate(`document.querySelector('[data-font-library-cancel="true"]').click()`)
  await wait(80)
  const afterCancelFont = await evaluate(`getComputedStyle(document.querySelector('[data-editor-object-id="portfolio-hero"]')).fontFamily`)
  assert(!afterCancelFont.includes('Great Vibes'), `Cancel applied font unexpectedly: ${afterCancelFont}`)

  // 7. Reopen -> Select Permanent Marker -> Click Add -> applies in Editor & Guest after Publish
  await evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    document.querySelector('[data-property-key="font.family"] [data-font-dropdown-trigger]').click(); await tick();
    document.querySelector('[data-font-library-trigger="true"]').click(); await tick();
  })()`)
  await waitFor(`Boolean(document.querySelector('[data-font-library-window="true"]'))`)
  await evaluate(`document.querySelector('[data-font-card-id="permanent-marker"]').click()`)
  await wait(40)
  await evaluate(`document.querySelector('[data-font-library-add="true"]').click()`)
  await waitFor(`!document.querySelector('[data-font-library-window="true"]')`)
  await wait(120)

  const appliedEditor = await evaluate(`(async()=>{
    const model = await import('/src/editor/editorSnapshot.ts');
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return {
      triggerLabel: document.querySelector('[data-property-key="font.family"] .font-trigger-label')?.textContent?.trim(),
      computedFont: getComputedStyle(document.querySelector('[data-editor-object-id="portfolio-hero"]')).fontFamily,
      snapshotFont: editor.draftSnapshot.typography['portfolio-hero']?.fontFamily,
      valid: model.validateEditorSnapshot(editor.draftSnapshot).valid
    };
  })()`)
  assert(
    appliedEditor.triggerLabel === 'Permanent Marker'
      && appliedEditor.computedFont.includes('Permanent Marker')
      && appliedEditor.snapshotFont === "'Permanent Marker', cursive"
      && appliedEditor.valid,
    `Applying Permanent Marker failed: ${JSON.stringify(appliedEditor)}`
  )

  // Save Draft -> Publish -> verify Guest renders Permanent Marker
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)
  const beforePub = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').publishedRevisionNumber`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-modal'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`(()=>{const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');return !ed.isPublishing && ed.publishedRevisionNumber===${(beforePub ?? 0) + 1} && !document.querySelector('.publish-modal')})()`, 30000)

  await evaluate(`(async()=>{ await (await import('/src/router/index.ts')).default.push('/'); return true })()`)
  await waitFor(`Boolean(document.querySelector('.guest-home .portfolio-title'))`)
  await wait(200)
  const guestFont = await evaluate(`getComputedStyle(document.querySelector('.guest-home .portfolio-title')).fontFamily`)
  assert(guestFont.includes('Permanent Marker'), `Guest did not render Permanent Marker: ${guestFont}`)

  assert(runtimeErrors.length === 0, `Runtime errors: ${JSON.stringify(runtimeErrors)}`)
  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'font-library-window-runtime',
    dropdownAudit,
    loadedFonts,
    windowAudit,
    afterDrag,
    afterResize,
    appliedEditor,
    guestFont,
    shots: { shotDropdown, shotWindowDefault, shotWindowResized }
  }, null, 2))
} finally {
  try { socket?.close() } catch {}
  stopChildren()
  await wait(200)
  try { await rm(profilePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }) } catch {}
}
