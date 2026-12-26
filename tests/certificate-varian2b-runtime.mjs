import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const port = 5221
const debugPort = 9381
const baseUrl = `http://127.0.0.1:${port}`
const shotDir = process.env.CERT_VARIAN2B_SHOT_DIR || path.join(os.tmpdir(), 'portfolio-cert-varian2b-shots')
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(os.tmpdir(), 'portfolio-cert-varian2b-'))
const children = []
const wait = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(cond, msg) {
  if (!cond) throw new Error(`Certificate Varian 2B failure: ${msg}`)
}

function launch(cmd, args, opts = {}) {
  const child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...opts })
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

async function waitForHttp(url, timeoutMs = 20_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try { if ((await fetch(url)).ok) return } catch { /* starting */ }
    await wait(120)
  }
  throw new Error(`Timed out waiting for ${url}`)
}

process.on('exit', stopChildren)
process.on('SIGINT', () => { stopChildren(); process.exit(130) })

let socket
try {
  await mkdir(shotDir, { recursive: true })
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: projectRoot,
    env: { ...process.env, VITE_SUPABASE_URL: ' ', VITE_SUPABASE_PUBLISHABLE_KEY: ' ' }
  })
  await waitForHttp(baseUrl)

  launch(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profilePath}`,
    '--window-size=1440,900',
    `${baseUrl}/#/`
  ])

  let page
  const started = Date.now()
  while (!page && Date.now() - started < 15_000) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()
      page = targets.find((t) => t.type === 'page' && t.url.includes(`127.0.0.1:${port}`))
    } catch { /* retry */ }
    if (!page) await wait(120)
  }
  assert(page?.webSocketDebuggerUrl, 'Browser page target not found.')

  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })

  let seq = 0
  const pending = new Map()
  const runtimeErrors = []
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(String(data))
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
      return
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      runtimeErrors.push(msg.params?.exceptionDetails?.text || 'Runtime exception')
    }
  })

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed')
    }
    return res.result?.value
  }
  const waitFor = async (expr, timeoutMs = 15_000) => {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      if (await evaluate(expr)) return
      await wait(80)
    }
    throw new Error(`Timed out waiting for: ${expr}`)
  }
  const saveShot = async (filename) => {
    const res = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    const outPath = path.join(shotDir, filename)
    await writeFile(outPath, Buffer.from(res.data, 'base64'))
    return outPath
  }

  await send('Runtime.enable')
  await waitFor(`Boolean(document.querySelector('[data-certificate-id="cert-a"]'))`)

  // 1. Codec & defaults unit checks inside Vite runtime
  const codecAudit = await evaluate(`(async()=>{
    const mod = await import('/src/data/default/certificates.ts');
    const legacy = mod.decodeCertificateDescription('jojoojo');
    const corrupt = mod.decodeCertificateDescription('__CERT_DESC_V1__:{bad');
    const encodedLong = mod.encodeCertificateDescription('A'.repeat(120), 'B'.repeat(300));
    const decodedLong = mod.decodeCertificateDescription(encodedLong);
    const plain = mod.encodeCertificateDescription('Only summary', '');
    const certADecoded = mod.decodeCertificateDescription(mod.defaultCertificates.cards[0].description);
    const certBDecoded = mod.decodeCertificateDescription(mod.defaultCertificates.cards[1].description);
    return {
      legacySummary: legacy.summary,
      legacyDetail: legacy.detail,
      corruptDetail: corrupt.detail,
      summaryLen: decodedLong.summary.length,
      detailLen: decodedLong.detail.length,
      plainEncoded: plain,
      certASummaryLen: certADecoded.summary.length,
      certADetailLen: certADecoded.detail.length,
      certAHasLorem: /lorem ipsum/i.test(certADecoded.summary) && /lorem ipsum/i.test(certADecoded.detail),
      certAHint: mod.defaultCertificates.cards[0].detailImages[0].placeholder.hint,
      certBDetailCount: mod.defaultCertificates.cards[1].detailImages.length,
      certBHasLorem: /lorem ipsum/i.test(certBDecoded.detail)
    };
  })()`)
  assert(
    codecAudit.legacySummary === 'jojoojo'
    && codecAudit.legacyDetail === ''
    && codecAudit.corruptDetail === ''
    && codecAudit.summaryLen === 80
    && codecAudit.detailLen === 210
    && codecAudit.plainEncoded === 'Only summary'
    && codecAudit.certASummaryLen <= 80
    && codecAudit.certADetailLen <= 210
    && codecAudit.certAHasLorem
    && codecAudit.certAHint.includes('420') && codecAudit.certAHint.includes('297')
    && codecAudit.certBDetailCount === 2
    && codecAudit.certBHasLorem,
    `Codec/default audit failed: ${JSON.stringify(codecAudit)}`
  )

  // 2. Guest Desktop Varian 2B: 3-slide cert-a, 2-slide cert-b, 1-slide & 0-slide adaptive hiding, 210-char flow
  await evaluate(`document.querySelector('#certificate')?.scrollIntoView({block:'center'})`)
  await wait(300)
  await evaluate(`document.querySelector('[data-certificate-id="cert-a"] .card-header').click()`)
  await waitFor(`Boolean(document.querySelector('[data-certificate-id="cert-a"].is-expanded .cert-download-btn'))`)
  await wait(450)
  await evaluate(`document.querySelector('[data-certificate-id="cert-a"] .cert-download-btn')?.scrollIntoView({block:'center'})`)
  await wait(120)

  const certAAudit = await evaluate(`(()=>{
    const card = document.querySelector('[data-certificate-id="cert-a"]');
    const slide = card.querySelector('.slide-container');
    const thumb = card.querySelector('.card-thumbnail');
    const thumbSub = card.querySelector('.placeholder-sublabel')?.textContent?.trim() || '';
    const dotsWrap = card.querySelector('.dots-inside');
    const dots = card.querySelectorAll('.dots-inside .slide-dot');
    const tabs = card.querySelectorAll('.mini-strip .mini-page');
    const placeholder = card.querySelector('.cert-placeholder')?.innerText || '';
    const detail = card.querySelector('.detail-text');
    const btn = card.querySelector('.cert-download-btn');
    const body = card.querySelector('.card-body');
    const sr = slide.getBoundingClientRect();
    const dr = detail.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    const dotsStyle = getComputedStyle(dotsWrap);
    return {
      dotCount: dots.length,
      dotsBg: dotsStyle.backgroundColor,
      dotsGap: dotsStyle.gap,
      tabCount: tabs.length,
      tabLabels: [...tabs].map(t => t.textContent.trim()),
      thumbCssW: getComputedStyle(thumb).width,
      thumbCssH: getComputedStyle(thumb).height,
      thumbSub,
      hasDimHint: placeholder.includes('420') && placeholder.includes('297') && /foto sertifikat/i.test(placeholder),
      slideCssW: getComputedStyle(slide).width,
      slideCssH: getComputedStyle(slide).height,
      slideWidth: Math.round(sr.width),
      slideHeight: Math.round(sr.height),
      detailLen: detail.textContent.trim().length,
      btnText: btn.textContent.trim(),
      btnNoShadow: getComputedStyle(btn).boxShadow === 'none',
      btnBelowDetail: Math.round(br.top - dr.bottom),
      dotsInsideSlide: slide.contains(dotsWrap),
      noClip: body.scrollHeight <= body.clientHeight + 2
    };
  })()`)
  assert(
    certAAudit.dotCount === 3
    && certAAudit.dotsBg === 'rgba(0, 0, 0, 0)'
    && certAAudit.dotsGap === '4px'
    && Math.round(parseFloat(certAAudit.thumbCssW)) === 92
    && Math.round(parseFloat(certAAudit.thumbCssH)) === 92
    && certAAudit.thumbSub === '92 × 92 px'
    && certAAudit.tabCount === 3
    && certAAudit.tabLabels.join(',') === 'Hal 1,Hal 2,Hal 3'
    && certAAudit.hasDimHint
    && Math.round(parseFloat(certAAudit.slideCssW)) === 420
    && Math.round(parseFloat(certAAudit.slideCssH)) === 297
    && certAAudit.slideWidth >= 400 && certAAudit.slideWidth <= 425
    && certAAudit.btnText === 'Download'
    && certAAudit.btnNoShadow
    && certAAudit.btnBelowDetail >= 4 && certAAudit.btnBelowDetail <= 24
    && certAAudit.dotsInsideSlide
    && certAAudit.noClip,
    `cert-a Varian 2B layout failed: ${JSON.stringify(certAAudit)}`
  )
  await saveShot('varian2b-desktop-3slides.png')

  // Click Hal 2 -> slide syncs dot + tab active index 1
  await evaluate(`document.querySelectorAll('[data-certificate-id="cert-a"] .mini-page')[1].click()`)
  await wait(120)
  const slide2Sync = await evaluate(`({
    dotActive: document.querySelectorAll('[data-certificate-id="cert-a"] .slide-dot')[1]?.classList.contains('is-active'),
    tabActive: document.querySelectorAll('[data-certificate-id="cert-a"] .mini-page')[1]?.classList.contains('is-active')
  })`)
  assert(slide2Sync.dotActive && slide2Sync.tabActive, `Mini page click did not sync active dot/tab: ${JSON.stringify(slide2Sync)}`)

  // Expand cert-b (2 images -> 2 tabs, 2 dots, no Hal 3)
  await evaluate(`document.querySelector('[data-certificate-id="cert-b"] .card-header').click()`)
  await waitFor(`Boolean(document.querySelector('[data-certificate-id="cert-b"].is-expanded .mini-page'))`)
  await wait(450)
  const certBAudit = await evaluate(`({
    dotCount: document.querySelectorAll('[data-certificate-id="cert-b"] .slide-dot').length,
    tabCount: document.querySelectorAll('[data-certificate-id="cert-b"] .mini-page').length
  })`)
  assert(certBAudit.dotCount === 2 && certBAudit.tabCount === 2, `2-image cert-b mismatch: ${JSON.stringify(certBAudit)}`)

  // Test 1-image & 210-char detail via Pinia store
  await evaluate(`(async()=>{
    const mod = await import('/src/data/default/certificates.ts');
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const store = pinia._s.get('certificates');
    const card210 = mod.encodeCertificateDescription(
      'Ringkasan 80 char '.padEnd(80, 'x').slice(0, 80),
      ('Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. ').repeat(2).slice(0, 210)
    );
    const clone = mod.cloneCertificateCard(mod.defaultCertificates.cards[1]);
    clone.description = card210;
    clone.detailImages = [clone.detailImages[0]];
    store.databaseCertificates = [clone];
    store.showAll = false;
  })()`)
  await waitFor(`document.querySelector('[data-certificate-id="cert-b"].is-expanded .detail-text')?.textContent?.length >= 200`)
  await wait(450)
  const singleImg210Audit = await evaluate(`(()=>{
    const card = document.querySelector('[data-certificate-id="cert-b"]');
    const detail = card.querySelector('.detail-text');
    const btn = card.querySelector('.cert-download-btn');
    const dr = detail.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    return {
      hasDots: Boolean(card.querySelector('.dots-inside')),
      hasMiniStrip: Boolean(card.querySelector('.mini-strip')),
      detailLen: detail.textContent.trim().length,
      gapBelowDetail: Math.round(br.top - dr.bottom)
    };
  })()`)
  assert(
    !singleImg210Audit.hasDots
    && !singleImg210Audit.hasMiniStrip
    && singleImg210Audit.detailLen === 210
    && singleImg210Audit.gapBelowDetail >= 4,
    `1-image/210-char behavior failed: ${JSON.stringify(singleImg210Audit)}`
  )
  await saveShot('varian2b-desktop-1slide-210chars.png')

  // Test 0-image adaptive placeholder fallback (clean placeholder, no dots, no tabs)
  await evaluate(`(async()=>{
    const mod = await import('/src/data/default/certificates.ts');
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const store = pinia._s.get('certificates');
    const clone = mod.cloneCertificateCard(mod.defaultCertificates.cards[1]);
    clone.detailImages = [];
    store.databaseCertificates = [clone];
  })()`)
  await wait(150)
  const zeroImgAudit = await evaluate(`(()=>{
    const card = document.querySelector('[data-certificate-id="cert-b"]');
    const placeholder = card.querySelector('.cert-placeholder')?.innerText || '';
    return {
      slideCount: card.querySelectorAll('.slide-item').length,
      hasPlaceholderDim: placeholder.includes('420') && placeholder.includes('297'),
      hasDots: Boolean(card.querySelector('.dots-inside')),
      hasMiniStrip: Boolean(card.querySelector('.mini-strip'))
    };
  })()`)
  assert(
    zeroImgAudit.slideCount === 1
    && zeroImgAudit.hasPlaceholderDim
    && !zeroImgAudit.hasDots
    && !zeroImgAudit.hasMiniStrip,
    `0-image fallback audit failed: ${JSON.stringify(zeroImgAudit)}`
  )

  // Reset store cleanly before Editor test
  await evaluate(`(async()=>{
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const store = pinia._s.get('certificates');
    store.databaseCertificates = [];
  })()`)

  // 3. Editor controls & shared description + download accent dot sync
  await evaluate(`(async()=>{
    const auth = (await import('/src/stores/auth.ts')).useAuthStore();
    auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false, errorMessage: '' });
    await (await import('/src/router/index.ts')).default.push('/admin/edit');
  })()`)
  await waitFor(`Boolean(document.querySelector('[data-editor-mode="true"] [data-certificate-id="cert-a"]') && document.querySelector('#section-select'))`, 20_000)
  await wait(400)

  // Real canvas click flow: click chevron on cert-a in Editor preview, then click Download pill directly on canvas!
  const canvasClickAudit = await evaluate(`(async()=>{
    const card = document.querySelector('[data-editor-mode="true"] [data-certificate-id="cert-a"]');
    card.querySelector('.action-btn').click();
    await new Promise(r => setTimeout(r, 300));
    const dlBtn = card.querySelector('.cert-download-btn');
    dlBtn.click();
    await new Promise(r => setTimeout(r, 250));
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const editor = pinia._s.get('editor');
    return {
      selected: editor.selectedObjectId,
      activeAccordion: editor.activeAccordion,
      downloadStatus: document.querySelector('[data-editor-mode="true"] .certificate-status')?.textContent || ''
    };
  })()`)
  assert(
    canvasClickAudit.selected === 'certificate-download-btn'
    && canvasClickAudit.activeAccordion === 'button'
    && canvasClickAudit.downloadStatus === '',
    `Canvas click on Download button failed: ${JSON.stringify(canvasClickAudit)}`
  )

  // Select certificate-download-btn via real Inspector selector -> verify auto-expand + controls
  const dlInspectorAudit = await evaluate(`(async()=>{
    const tick = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sectionSel = document.querySelector('#section-select');
    sectionSel.value = 'Certificate';
    sectionSel.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    const entSel = document.querySelector('#entity-select');
    entSel.value = 'certificate-download-btn';
    entSel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 350));
    const keys = [...document.querySelectorAll('[data-property-key]')].map(el => el.dataset.propertyKey);
    const switcher = [...document.querySelectorAll('[data-cert-style-target]')].map(el => el.dataset.certStyleTarget);
    const cardExpanded = document.querySelector('[data-editor-mode="true"] [data-certificate-id="cert-a"]')?.classList.contains('is-expanded');
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const editor = pinia._s.get('editor');
    return { keys, switcher, cardExpanded, activeAccordion: editor.activeAccordion, selected: editor.selectedObjectId };
  })()`)
  assert(
    dlInspectorAudit.selected === 'certificate-download-btn'
    && dlInspectorAudit.activeAccordion === 'button'
    && dlInspectorAudit.cardExpanded
    && dlInspectorAudit.switcher.includes('certificate-download-btn')
    && dlInspectorAudit.keys.includes('effects.background')
    && dlInspectorAudit.keys.includes('font.color')
    && dlInspectorAudit.keys.includes('font.family')
    && dlInspectorAudit.keys.includes('font.size')
    && dlInspectorAudit.keys.includes('runtime.fontWeight')
    && dlInspectorAudit.keys.includes('font.style')
    && !dlInspectorAudit.keys.includes('effects.shadow')
    && !dlInspectorAudit.keys.includes('font.shadow')
    && !dlInspectorAudit.keys.includes('position.x')
    && !dlInspectorAudit.keys.includes('position.y')
    && !dlInspectorAudit.keys.includes('font.positionX'),
    `certificate-download-btn inspector audit failed: ${JSON.stringify(dlInspectorAudit)}`
  )

  // Modify certificate-download-btn + certificate-card-description via REAL Inspector controls
  const editorSyncAudit = await evaluate(`(async()=>{
    const tick = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const setColor = async (scope, key, val) => {
      const f = scope.querySelector('[data-property-key="' + key + '"]');
      f.querySelector('.color-summary').click(); await tick();
      const hex = f.querySelector('.color-popover .picker-head label input');
      hex.value = val; hex.dispatchEvent(new Event('change', { bubbles: true })); await tick();
      f.querySelector('.color-summary').click(); await tick();
    };
    const setInput = async (scope, key, val) => {
      const inp = scope.querySelector('[data-property-key="' + key + '"] input[type="number"], [data-property-key="' + key + '"] input[type="text"]');
      inp.value = String(val);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      await tick();
    };
    const setSelect = async (scope, key, val) => {
      const sel = scope.querySelector('[data-property-key="' + key + '"] select');
      sel.value = val; sel.dispatchEvent(new Event('change', { bubbles: true })); await tick();
    };

    const btnPanel = document.querySelector('[data-property-category="button"]');
    await setColor(btnPanel, 'effects.background', '#1E5B63');
    await setInput(btnPanel, 'font.size', 15);
    await setSelect(btnPanel, 'runtime.fontWeight', '800');

    document.querySelector('[data-cert-style-target="certificate-card-description"]')?.click();
    await new Promise(r => setTimeout(r, 150));
    const fontPanel = document.querySelector('[data-property-category="font"]');
    await setInput(fontPanel, 'font.size', 16);
    await setColor(fontPanel, 'font.color', '#1D3557');

    await new Promise(r => setTimeout(r, 350));
    const card = document.querySelector('[data-editor-mode="true"] [data-certificate-id="cert-a"]');
    const btn = card.querySelector('.cert-download-btn');
    const activeDot = card.querySelector('.dots-inside .slide-dot.is-active');
    const upperDesc = card.querySelector('.info-description');
    const lowerDesc = card.querySelector('.detail-text');
    btn.click();
    await new Promise(r => setTimeout(r, 80));
    return {
      btnBg: getComputedStyle(btn).backgroundColor,
      btnSize: getComputedStyle(btn).fontSize,
      btnWeight: getComputedStyle(btn).fontWeight,
      btnShadow: getComputedStyle(btn).boxShadow,
      activeDotBg: getComputedStyle(activeDot).backgroundColor,
      upperColor: getComputedStyle(upperDesc).color,
      upperSize: getComputedStyle(upperDesc).fontSize,
      lowerColor: getComputedStyle(lowerDesc).color,
      lowerSize: getComputedStyle(lowerDesc).fontSize,
      statusText: document.querySelector('[data-editor-mode="true"] .certificate-status')?.textContent || ''
    };
  })()`)
  assert(
    editorSyncAudit.btnBg === 'rgb(30, 91, 99)'
    && editorSyncAudit.activeDotBg === 'rgb(30, 91, 99)'
    && editorSyncAudit.btnSize === '15px'
    && editorSyncAudit.btnWeight === '800'
    && editorSyncAudit.btnShadow === 'none'
    && editorSyncAudit.upperColor === 'rgb(29, 53, 87)'
    && editorSyncAudit.lowerColor === 'rgb(29, 53, 87)'
    && editorSyncAudit.upperSize === '16px'
    && editorSyncAudit.lowerSize === '16px'
    && editorSyncAudit.statusText === '',
    `Editor sync audit failed: ${JSON.stringify(editorSyncAudit)}`
  )

  // Save screenshot of customized Editor state, verify Undo resets Download + active dot in sync, then restore customized values before Publish
  await evaluate(`document.querySelector('[data-editor-mode="true"] [data-certificate-id="cert-a"]')?.scrollIntoView({block:'center'})`)
  await wait(150)
  await saveShot('varian2b-editor-download-sync.png')

  const undoSyncAudit = await evaluate(`(async()=>{
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const editor = pinia._s.get('editor');
    const sec = document.querySelector('[data-editor-mode="true"] #certificate');
    const beforeHistory = editor.commandHistory.map(c => c.propertyPath);
    while (editor.commandHistory.length > 0) editor.undo();
    await new Promise(r => setTimeout(r, 350));
    const card = document.querySelector('[data-editor-mode="true"] [data-certificate-id="cert-a"]');
    const btn = card.querySelector('.cert-download-btn');
    const dot = card.querySelector('.dots-inside .slide-dot.is-active');
    const undone = {
      beforeHistory,
      accentProp: sec?.style.getPropertyValue('--cert-download-accent'),
      btnSnapshotBg: editor.draftSnapshot?.buttons?.['certificate-download-btn']?.backgroundColor,
      btnBg: getComputedStyle(btn).backgroundColor,
      dotBg: getComputedStyle(dot).backgroundColor
    };
    while (editor.redoHistory.length > 0) editor.redo();
    await new Promise(r => setTimeout(r, 350));
    return undone;
  })()`)
  assert(
    undoSyncAudit.btnBg === 'rgb(141, 54, 58)' && undoSyncAudit.dotBg === 'rgb(141, 54, 58)',
    `Undo did not resync Download button & active dot: ${JSON.stringify(undoSyncAudit)}`
  )

  // Publish & verify in Guest Mobile (390x844) too
  await evaluate(`(async()=>{
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const editor = pinia._s.get('editor');
    const repos = await import('/src/repositories/editorRevisionRepository.ts');
    const model = await import('/src/editor/editorSnapshot.ts');
    await repos.editorPublishRepository.seedPublished(model.deserializeEditorSnapshot(model.serializeEditorSnapshot(editor.draftSnapshot)), 2);
    const pr = await import('/src/runtime/publishedRuntime.ts');
    await pr.initializePublishedRuntime({ force: true });
    await (await import('/src/router/index.ts')).default.push({ name: 'home' });
  })()`)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await waitFor(`Boolean(document.querySelector('[data-certificate-id="cert-a"] .card-header'))`)
  await wait(300)
  await evaluate(`document.querySelector('#certificate')?.scrollIntoView({block:'center'})`)
  await evaluate(`document.querySelector('[data-certificate-id="cert-a"] .card-header').click()`)
  await waitFor(`Boolean(document.querySelector('[data-certificate-id="cert-a"].is-expanded .cert-download-btn'))`)
  await wait(450)
  await evaluate(`document.querySelector('[data-certificate-id="cert-a"] .cert-download-btn')?.scrollIntoView({block:'center'})`)
  await wait(120)

  const mobileAudit = await evaluate(`(()=>{
    const card = document.querySelector('[data-certificate-id="cert-a"]');
    const btn = card.querySelector('.cert-download-btn');
    const dot = card.querySelector('.dots-inside .slide-dot.is-active');
    const lowerDesc = card.querySelector('.detail-text');
    const sr = card.querySelector('.slide-container').getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      stackedBelowFrame: br.top > sr.bottom,
      btnBg: getComputedStyle(btn).backgroundColor,
      activeDotBg: getComputedStyle(dot).backgroundColor,
      lowerColor: getComputedStyle(lowerDesc).color,
      lowerSize: getComputedStyle(lowerDesc).fontSize
    };
  })()`)
  assert(
    !mobileAudit.overflowX
    && mobileAudit.stackedBelowFrame
    && mobileAudit.btnBg === 'rgb(30, 91, 99)'
    && mobileAudit.activeDotBg === 'rgb(30, 91, 99)'
    && mobileAudit.lowerColor === 'rgb(29, 53, 87)'
    && mobileAudit.lowerSize === '16px',
    `Guest mobile & publish sync audit failed: ${JSON.stringify(mobileAudit)}`
  )
  await saveShot('varian2b-mobile-390.png')

  // 4. Admin Certificates: Real CRUD List Decode + Edit Modal + Submit Encode Round-Trip
  await send('Emulation.clearDeviceMetricsOverride')
  await evaluate(`(async()=>{
    const { supabaseClient } = await import('/src/lib/supabaseClient.ts');
    const rev = await import('/src/repositories/editorRevisionRepository.ts');
    const certMod = await import('/src/data/default/certificates.ts');
    rev.editorDraftRepository.listDrafts = async () => [];
    const nowIso = '2026-12-26T10:00:00.000Z';
    const mediaRow = { id: 'doc-1', storage_bucket: 'portfolio-media', storage_path: 'draft/library/documents/cert-1.webp', mime_type: 'image/webp', file_size: 2048, width: 420, height: 297, alt_text: 'Cert 1', source_url: '/social-preview.webp', created_at: nowIso };
    globalThis.__certRows = [
      {
        id: 'cert-enc-1',
        title: 'Encoded V1',
        date: '2026-11',
        description: certMod.encodeCertificateDescription('Ringkasan V1 Singkat', 'Detail V1 Lengkap'),
        order_index: 0,
        created_at: nowIso,
        updated_at: nowIso
      },
      {
        id: 'cert-legacy-120',
        title: 'Legacy 120',
        date: '2025-10',
        description: 'L'.repeat(120),
        order_index: 1,
        created_at: nowIso,
        updated_at: nowIso
      }
    ];
    globalThis.__certImgRows = [
      { id: 'cimg-1', certificate_id: 'cert-enc-1', role: 'thumbnail', order_index: 0, media_asset_id: 'doc-1', created_at: nowIso, updated_at: nowIso },
      { id: 'cimg-2', certificate_id: 'cert-legacy-120', role: 'thumbnail', order_index: 0, media_asset_id: 'doc-1', created_at: nowIso, updated_at: nowIso }
    ];
    globalThis.__lastCertUpdate = null;

    const origFrom = supabaseClient.from.bind(supabaseClient);
    supabaseClient.from = (table) => {
      if (table === 'certificates') {
        const q = {
          select: () => q,
          order: () => Promise.resolve({ data: globalThis.__certRows.map((r) => ({ ...r })), error: null }),
          update: (payload) => {
            globalThis.__lastCertUpdate = payload;
            return {
              eq: (_col, id) => ({
                select: () => ({
                  single: () => {
                    const idx = globalThis.__certRows.findIndex((r) => r.id === id);
                    if (idx !== -1) globalThis.__certRows[idx] = { ...globalThis.__certRows[idx], ...payload };
                    return Promise.resolve({ data: globalThis.__certRows[idx], error: null });
                  }
                })
              })
            };
          }
        };
        return q;
      }
      if (table === 'certificate_images') {
        const q = {
          select: () => q,
          in: () => q,
          order: () => Promise.resolve({ data: globalThis.__certImgRows, error: null })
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

    await (await import('/src/router/index.ts')).default.push('/admin/certificates');
  })()`)
  await waitFor(`document.querySelectorAll('.cert-item').length === 2`).catch(async (err) => {
    const diag = await evaluate(`({ hash: location.hash, text: document.body?.innerText?.slice(0, 400), errors: [] })`).catch(() => ({}))
    throw new Error(`${err.message} | diag=${JSON.stringify(diag)} | runtimeErrors=${JSON.stringify(runtimeErrors)}`)
  })
  await wait(150)

  const listDecodeAudit = await evaluate(`({
    firstSummary: document.querySelectorAll('.cert-item .cert-desc')[0]?.textContent?.trim(),
    hasPrefixLeaked: document.body.innerText.includes('__CERT_DESC_V1__:')
  })`)
  assert(
    listDecodeAudit.firstSummary === 'Ringkasan V1 Singkat' && !listDecodeAudit.hasPrefixLeaked,
    `AdminCertificates list leaked encoded prefix or mis-decoded: ${JSON.stringify(listDecodeAudit)}`
  )

  // Verify legacy 120-char certificate opens WITHOUT silent slice in Edit modal
  await evaluate(`document.querySelectorAll('.cert-item .edit-btn')[1].click()`)
  await waitFor(`Boolean(document.querySelector('#cert-detail-desc-input'))`)
  const legacyPrefillLen = await evaluate(`document.querySelector('#cert-desc-input').value.length`)
  assert(legacyPrefillLen === 120, `Legacy >80 summary was silently sliced on edit open: ${legacyPrefillLen}`)
  await evaluate(`document.querySelector('.modal-close-btn').click()`)
  await waitFor(`!document.querySelector('#cert-detail-desc-input')`)

  // Open Encoded V1 card -> inspect form fields, update to 80 summary + 210 detail -> submit & verify DB payload
  await evaluate(`document.querySelectorAll('.cert-item .edit-btn')[0].click()`)
  await waitFor(`Boolean(document.querySelector('#cert-detail-desc-input'))`)
  const modalAudit = await evaluate(`(()=>{
    const s = document.querySelector('#cert-desc-input');
    const d = document.querySelector('#cert-detail-desc-input');
    return {
      summaryMax: s.maxLength,
      detailMax: d.maxLength,
      prefillSummary: s.value,
      prefillDetail: d.value,
      summaryBg: getComputedStyle(s).backgroundColor,
      detailBg: getComputedStyle(d).backgroundColor,
      summaryPlaceholderHasLorem: /lorem ipsum/i.test(s.placeholder),
      detailPlaceholderHasLorem: /lorem ipsum/i.test(d.placeholder)
    };
  })()`)
  assert(
    modalAudit.summaryMax === 80
    && modalAudit.detailMax === 210
    && modalAudit.prefillSummary === 'Ringkasan V1 Singkat'
    && modalAudit.prefillDetail === 'Detail V1 Lengkap'
    && modalAudit.summaryBg === 'rgb(255, 255, 255)'
    && modalAudit.detailBg === 'rgb(255, 255, 255)'
    && modalAudit.summaryPlaceholderHasLorem
    && modalAudit.detailPlaceholderHasLorem,
    `AdminCertificates modal audit failed: ${JSON.stringify(modalAudit)}`
  )
  await saveShot('varian2b-admin-modal.png')

  // Fill exact 80 + 210 chars and submit -> verify atomic DB payload round-trip
  const submitAudit = await evaluate(`(async()=>{
    const certMod = await import('/src/data/default/certificates.ts');
    const s = document.querySelector('#cert-desc-input');
    const d = document.querySelector('#cert-detail-desc-input');
    const sum80 = 'Ringkasan 80 '.padEnd(80, 's').slice(0, 80);
    const det210 = 'Detail 210 '.padEnd(210, 'd').slice(0, 210);
    s.value = sum80;
    s.dispatchEvent(new Event('input', { bubbles: true }));
    d.value = det210;
    d.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 60));
    document.querySelector('.cert-form-modal button[type="submit"]').click();
    await new Promise(r => setTimeout(r, 300));
    const decoded = certMod.decodeCertificateDescription(globalThis.__lastCertUpdate?.description);
    return {
      payloadPrefix: String(globalThis.__lastCertUpdate?.description || '').startsWith('__CERT_DESC_V1__:'),
      savedSummaryLen: decoded.summary.length,
      savedDetailLen: decoded.detail.length,
      listSummaryAfterSave: document.querySelectorAll('.cert-item .cert-desc')[0]?.textContent?.trim()
    };
  })()`)
  assert(
    submitAudit.payloadPrefix
    && submitAudit.savedSummaryLen === 80
    && submitAudit.savedDetailLen === 210
    && submitAudit.listSummaryAfterSave.length === 80,
    `AdminCertificates submit payload/UI round-trip failed: ${JSON.stringify(submitAudit)}`
  )

  assert(runtimeErrors.length === 0, `Runtime errors detected: ${runtimeErrors.join('; ')}`)
  console.log(JSON.stringify({ ok: true, codecAudit, certAAudit, singleImg210Audit, zeroImgAudit, canvasClickAudit, dlInspectorAudit, editorSyncAudit, mobileAudit, listDecodeAudit, modalAudit, submitAudit }))
} finally {
  try { socket?.close() } catch { /* ignore */ }
  stopChildren()
  await wait(300)
  await rm(profilePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }).catch(() => { })
}
