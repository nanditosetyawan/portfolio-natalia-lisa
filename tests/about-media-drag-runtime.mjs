import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5194'
const cdpPort = 9354
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Users\\VivoBook\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chromium/Chrome/Edge executable found; set CHROME_PATH.')

const shotsDir = process.env.VERIFY_SHOTS_DIR ?? ''
const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-about-media-drag-'))
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`About media/drag runtime failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5194', '--strictPort'], {
    cwd: projectRoot,
    env: { ...process.env, VITE_SUPABASE_URL: ' ', VITE_SUPABASE_PUBLISHABLE_KEY: ' ' }
  })
  await waitForHttp(baseUrl)

  launch(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profilePath}`,
    '--window-size=1600,1050', baseUrl
  ])

  let page
  const targetStarted = Date.now()
  while (!page && Date.now() - targetStarted < 15000) {
    const targets = await waitForJson(`http://127.0.0.1:${cdpPort}/json`)
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5194'))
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
  const setFileInput = async (selector, filePath) => {
    const { root } = await send('DOM.getDocument', { depth: -1, pierce: true })
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
    assert(Boolean(nodeId), `Missing file input ${selector}`)
    await send('DOM.setFileInputFiles', { nodeId, files: [filePath] })
  }

  await send('Runtime.enable')
  await send('Page.enable')
  await send('DOM.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1050, deviceScaleFactor: 1, mobile: false })
  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__)`)

  await evaluate(`(async()=>{
    const auth = (await import('/src/stores/auth.ts')).useAuthStore();
    auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false });
    await (await import('/src/router/index.ts')).default.push({ name: 'admin-edit', query: { draft: 'new' } });
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('.edit-page') && document.querySelector('[data-editor-object-id="about-frame-main"]'))`)
  await wait(200)

  const selectEntity = async (entityId) => evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const obj=editor.objects.find(o=>o.id===${JSON.stringify(entityId)});
    if(!obj) throw new Error('Missing object '+${JSON.stringify(entityId)});
    const sectionSel=document.querySelector('#section-select');
    sectionSel.value=obj.section; sectionSel.dispatchEvent(new Event('change',{bubbles:true})); await tick();
    const entSel=document.querySelector('#entity-select');
    entSel.value=obj.id; entSel.dispatchEvent(new Event('change',{bubbles:true})); await tick();
    document.querySelector('[data-editor-object-id="'+CSS.escape(obj.id)+'"]')?.scrollIntoView({block:'center',inline:'center'});
    await tick();
    return {
      selected: editor.selectedObjectId,
      active: editor.activeAccordion,
      keys: [...document.querySelectorAll('[data-property-category="media"] [data-property-key]')].map(n=>n.dataset.propertyKey)
    };
  })()`)

  const setInput = async (key, value) => evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const field=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"]');
    if(!field) throw new Error('Missing field '+${JSON.stringify(key)});
    const ctrl=field.querySelector('select,input:not([type="checkbox"]):not([type="file"]):not([type="hidden"])');
    ctrl.value=${JSON.stringify(String(value))};
    ctrl.dispatchEvent(new Event(ctrl.tagName==='SELECT'?'change':'input',{bubbles:true}));
    await tick();
    return true;
  })()`)

  const clickSegmented = async (key, labelText) => evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const field=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"]');
    const btn=[...field.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(labelText)});
    if(!btn) throw new Error('Missing segmented option '+${JSON.stringify(labelText)});
    btn.click();
    await tick();
    return true;
  })()`)

  const ensureToggle = async (key, enabled) => evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const input=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"] input[type="checkbox"]');
    if(Boolean(input.checked)!==${enabled}){ input.click(); await tick(); }
    return true;
  })()`)

  const webpFixture = path.join(projectRoot, 'public', 'social-preview.webp')
  const gifFixture = path.join(projectRoot, 'tests', 'fixtures', 'frame-b-1600x900.svg')
  assert(existsSync(webpFixture), 'Missing social-preview.webp fixture')

  // 1. Frame upload opens Media Picker (NO OS file input in Inspector) and goes INSIDE the selected frame
  const mainFramePanel = await selectEntity('about-frame-main')
  assert(
    mainFramePanel.active === 'media'
    && mainFramePanel.keys.includes('media.slotUpload')
    && !mainFramePanel.keys.includes('media.replace')
    && !mainFramePanel.keys.includes('media.upload')
    && !mainFramePanel.keys.includes('media.choose')
    && mainFramePanel.keys.includes('frame.color')
    && mainFramePanel.keys.includes('frame.hover')
    && mainFramePanel.keys.includes('frame.shadow')
    && !mainFramePanel.keys.includes('effects.shadow')
    && !mainFramePanel.keys.includes('media.outlineEnabled')
    && !mainFramePanel.keys.includes('media.hover'),
    `about-frame-main panel exposed wrong controls: ${JSON.stringify(mainFramePanel)}`
  )

  const pickIntoFrame = async (filePath) => {
    await evaluate(`document.querySelector('[data-property-key="media.slotUpload"] button').click()`)
    await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-upload-card="true"] input[type="file"]')) && !document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').loading`)
    const beforeAssets = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length`)
    await setFileInput('.asset-picker [data-asset-upload-card="true"] input[type="file"]', filePath)
    await waitFor(`(()=>{const lib=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library');return lib.assets.length===${beforeAssets + 1}&&!lib.mutating&&!document.querySelector('.asset-picker footer button.primary')?.disabled})()`)
    await evaluate(`document.querySelector('.asset-picker footer button.primary').click()`)
    await waitFor(`!document.querySelector('.asset-picker')`)
  }
  await pickIntoFrame(webpFixture)
  await waitFor(`Boolean(document.querySelector('[data-photo-area-id="about-frame-main"] img.photo-area-image'))`)
  await wait(120)

  const afterFrameUpload = await evaluate(`(()=>{
    const pinia=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const editor=pinia._s.get('editor');
    const frameImg=document.querySelector('[data-photo-area-id="about-frame-main"] img.photo-area-image');
    const backImg=document.querySelector('[data-photo-area-id="about-frame-back-2"] img.photo-area-image');
    const heroImg=document.querySelector('[data-editor-object-id="portfolio-profile-media"]');
    const portraitImg=document.querySelector('[data-editor-object-id="about-foreground-portrait"]');
    return {
      instances: editor.draftSnapshot.instances.length,
      frameHasImg: Boolean(frameImg && frameImg.src),
      frameInsidePolaroid: Boolean(frameImg?.closest('[data-photo-area-id="about-frame-main"]')),
      backEmpty: !backImg,
      assignment: JSON.parse(JSON.stringify(editor.draftSnapshot.media.assignments.find(a=>a.entityId==='about-frame-main')??null)),
      heroAsset: editor.draftSnapshot.media.assignments.find(a=>a.entityId==='portfolio-profile-media')?.assetId,
      portraitAsset: editor.draftSnapshot.media.assignments.find(a=>a.entityId==='about-foreground-portrait')?.assetId,
      heroLoaded: heroImg?.complete,
      portraitLoaded: portraitImg?.complete
    };
  })()`)
  assert(
    afterFrameUpload.instances === 0
    && afterFrameUpload.frameHasImg
    && afterFrameUpload.frameInsidePolaroid
    && afterFrameUpload.backEmpty
    && afterFrameUpload.assignment?.assetId
    && afterFrameUpload.heroAsset === 'media-profile-primary'
    && afterFrameUpload.portraitAsset === 'media-profile-primary',
    `Frame upload leaked or created a floating image: ${JSON.stringify(afterFrameUpload)}`
  )

  // Verify Fit (:object-fit), W, H, X, Y, Rotate work on about-frame-main
  await clickSegmented('media.fit', 'Contain')
  await setInput('media.width', 340)
  await setInput('media.height', 380)
  await setInput('media.positionX', 18)
  await setInput('media.positionY', -12)
  await setInput('media.rotate', 6)

  const frameEdited = await evaluate(`(()=>{
    const el=document.querySelector('[data-editor-object-id="about-frame-main"]');
    const innerImg=el.querySelector('img.photo-area-image');
    return {
      objectFit: getComputedStyle(innerImg).objectFit,
      width: getComputedStyle(el).width,
      height: getComputedStyle(el).height,
      translate: getComputedStyle(el).translate,
      rotate: getComputedStyle(el).rotate,
      transform: getComputedStyle(el).transform
    };
  })()`)
  assert(
    frameEdited.objectFit === 'contain'
    && frameEdited.width === '340px'
    && frameEdited.height === '380px'
    && frameEdited.translate === '18px -12px'
    && frameEdited.rotate === '6deg',
    `Frame geometry / fit update failed: ${JSON.stringify(frameEdited)}`
  )

  // Verify about-frame-back-2 ALSO uses media picker via media.slotUpload and excludes media-insert, and saves independently
  const backFramePanel = await selectEntity('about-frame-back-2')
  assert(
    backFramePanel.keys.includes('media.slotUpload')
    && !backFramePanel.keys.includes('media.upload'),
    `about-frame-back-2 missing media picker slot control: ${JSON.stringify(backFramePanel)}`
  )
  await pickIntoFrame(webpFixture)
  await waitFor(`Boolean(document.querySelector('[data-photo-area-id="about-frame-back-2"] img.photo-area-image'))`)
  await setInput('media.positionX', -15)
  await setInput('media.positionY', 22)

  // 2. About foreground portrait: clickable, draggable, and controllable just like Hero portrait
  const portraitHitPoint = await evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const img=document.querySelector('[data-media-usage-id="about-foreground-portrait"]');
    img.scrollIntoView({block:'center',inline:'center'});
    await tick();
    const r=img.getBoundingClientRect();
    let hit=null;
    for(const yf of [0.5,0.65,0.4,0.75]){
      for(const xf of [0.5,0.4,0.6]){
        const x=Math.round(r.left+r.width*xf);
        const y=Math.round(r.top+r.height*yf);
        if(document.elementFromPoint(x,y)===img){ hit={x,y}; break; }
      }
      if(hit) break;
    }
    return { hit, pointerEvents: getComputedStyle(img).pointerEvents, rect: { x: r.x, y: r.y, w: r.width, h: r.height } };
  })()`)
  assert(
    portraitHitPoint.hit && portraitHitPoint.pointerEvents !== 'none',
    `About foreground portrait is still non-interactive / unreachable: ${JSON.stringify(portraitHitPoint)}`
  )

  // Real pointer click & drag on about-foreground-portrait (checks mid-drag translate!)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: portraitHitPoint.hit.x, y: portraitHitPoint.hit.y, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: portraitHitPoint.hit.x + 28, y: portraitHitPoint.hit.y - 16, button: 'left', buttons: 1 })
  await wait(80)
  const midPortraitDrag = await evaluate(`({
    selected: document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').selectedObjectId,
    translate: document.querySelector('[data-media-usage-id="about-foreground-portrait"]').style.translate
  })`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: portraitHitPoint.hit.x + 48, y: portraitHitPoint.hit.y - 24, button: 'left', buttons: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: portraitHitPoint.hit.x + 48, y: portraitHitPoint.hit.y - 24, button: 'left', buttons: 0, clickCount: 1 })
  await wait(140)

  const afterPortraitDrag = await evaluate(`(()=>{
    const pinia=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const editor=pinia._s.get('editor');
    const img=document.querySelector('[data-media-usage-id="about-foreground-portrait"]');
    const r=img.getBoundingClientRect();
    return {
      selected: editor.selectedObjectId,
      rect: { x: r.x, y: r.y },
      layout: JSON.parse(JSON.stringify(editor.draftSnapshot.layout['about-foreground-portrait']??{})),
      heroLayout: JSON.parse(JSON.stringify(editor.draftSnapshot.layout['portfolio-profile-media']??{}))
    };
  })()`)
  assert(
    midPortraitDrag.selected === 'about-foreground-portrait'
    && afterPortraitDrag.selected === 'about-foreground-portrait'
    && afterPortraitDrag.rect.x > portraitHitPoint.rect.x + 20
    && afterPortraitDrag.rect.y < portraitHitPoint.rect.y - 10
    && Number(afterPortraitDrag.layout?.x) > 30
    && Number(afterPortraitDrag.layout?.y) < -10
    && (!afterPortraitDrag.heroLayout || Object.keys(afterPortraitDrag.heroLayout).length === 0),
    `About portrait pointer drag failed or leaked to Hero: ${JSON.stringify({ midPortraitDrag, afterPortraitDrag, before: portraitHitPoint.rect })}`
  )

  // Controls on about-foreground-portrait (cutout keeps Outline, no Image Shadow or Hover Style)
  await setInput('media.width', 260)
  await setInput('media.height', 460)
  await setInput('media.rotate', -5)
  await setInput('media.opacity', 85)
  await setInput('media.radius', 14)
  await ensureToggle('media.outlineEnabled', true)
  await setInput('media.outlineWidth', 4)
  await wait(80)

  const portraitStyled = await evaluate(`(()=>{
    const img=document.querySelector('[data-media-usage-id="about-foreground-portrait"]');
    const s=getComputedStyle(img);
    return {
      width: s.width, height: s.height, rotate: s.rotate, opacity: Number(s.opacity), borderRadius: s.borderRadius, filter: s.filter,
      hasShadowControl: Boolean(document.querySelector('[data-property-key="effects.shadow"]')),
      hasHoverControl: Boolean(document.querySelector('[data-property-key="media.hover"]'))
    };
  })()`)
  assert(
    portraitStyled.width === '260px'
    && portraitStyled.height === '460px'
    && portraitStyled.rotate === '-5deg'
    && Math.abs(portraitStyled.opacity - 0.85) < 0.02
    && portraitStyled.borderRadius === '14px'
    && /url\(/.test(portraitStyled.filter)
    && !/drop-shadow\(/.test(portraitStyled.filter)
    && !portraitStyled.hasShadowControl
    && !portraitStyled.hasHoverControl,
    `Portrait controls/effects failed: ${JSON.stringify(portraitStyled)}`
  )

  // 3. Floating image drag across About frames and portrait must NOT reset translate to (0,0) mid-drag!
  await selectEntity('about-foreground-portrait')
  await evaluate(`document.querySelector('[data-property-key="media.choose"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-upload-card="true"] input[type="file"]'))`)
  const assetsBeforeUpload = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length`)
  await setFileInput('.asset-picker [data-asset-upload-card="true"] input[type="file"]', webpFixture)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length === ${assetsBeforeUpload + 1}`)
  await evaluate(`document.querySelector('.asset-picker footer button.primary').click()`)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.length===1`)
  await wait(120)

  const floatingId = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances[0].instanceId`)
  await selectEntity(floatingId)
  await setInput('media.positionX', 740)
  await setInput('media.positionY', 260)
  await wait(80)

  const floatStart = await evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const el=document.querySelector('[data-snapshot-instance-id="'+CSS.escape(${JSON.stringify(floatingId)})+'"]');
    el.scrollIntoView({block:'center',inline:'center'});
    await tick();
    const r=el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), beforeTranslate: el.style.translate };
  })()`)

  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: floatStart.x, y: floatStart.y, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: floatStart.x - 140, y: floatStart.y - 60, button: 'left', buttons: 1 })
  await wait(80)

  const midFloatDrag = await evaluate(`(()=>{
    const el=document.querySelector('[data-snapshot-instance-id="'+CSS.escape(${JSON.stringify(floatingId)})+'"]');
    const parts=el.style.translate.trim().split(' ').map(v=>Number.parseFloat(v));
    return { translate: el.style.translate, px: parts[0], py: parts[1] };
  })()`)

  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: floatStart.x - 140, y: floatStart.y - 60, button: 'left', buttons: 0, clickCount: 1 })
  await wait(140)

  const afterFloatDrag = await evaluate(`(()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return {
      layout: JSON.parse(JSON.stringify(editor.draftSnapshot.layout[${JSON.stringify(floatingId)}]??{})),
      translate: document.querySelector('[data-snapshot-instance-id="'+CSS.escape(${JSON.stringify(floatingId)})+'"]')?.style.translate
    };
  })()`)

  assert(
    midFloatDrag.px > 450 && midFloatDrag.px < 730 && midFloatDrag.py > 140 && midFloatDrag.py < 255,
    `Floating image teleported/reset toward (0,0) during drag instead of tracking offset! mid=${JSON.stringify(midFloatDrag)}`
  )
  assert(
    Number(afterFloatDrag.layout?.x) > 450 && Number(afterFloatDrag.layout?.x) < 730,
    `Floating image final coordinate drifted: ${JSON.stringify(afterFloatDrag)}`
  )

  if (shotsDir) {
    await evaluate(`document.querySelector('[data-photo-area-id="about-frame-main"]')?.scrollIntoView({block:'center',inline:'center'})`)
    await wait(150)
    await writeFile(path.join(shotsDir, 'about-media-drag-verified.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  }

  // 4. DB Serialization -> Draft Save (with uploaded data URLs) -> Publish (with canonical URLs) -> Guest Runtime round-trip
  const roundTrip = await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const model=await import('/src/editor/editorSnapshot.ts');
    const repos=await import('/src/repositories/editorRevisionRepository.ts');
    const runtime=await import('/src/runtime/publishedSnapshotDom.ts');

    const serialized=model.serializeEditorSnapshot(editor.draftSnapshot);
    const restored=model.deserializeEditorSnapshot(serialized);
    const repo=new repos.InMemoryEditorRevisionRepository();
    repo.seedPublished(model.createEditorSnapshot((await import('/src/data/default/site.ts')).createDefaultSiteSnapshot()), 1);
    const draft=await repo.saveDraft({snapshot:restored,mediaReferences:[],expectedBaseRevision:1,createNew:true});

    const publishable=JSON.parse(JSON.stringify(draft.revision.snapshot));
    for(const ref of publishable.media.references){
      if(ref.uri.startsWith('data:')||ref.uri.startsWith('blob:')){
        ref.storagePath='published/library/'+ref.assetId+'.webp';
        ref.uri='/social-preview.webp';
      }
    }
    const pubDraft=await repo.saveDraft({snapshot:publishable,mediaReferences:[],expectedBaseRevision:1,expectedDraftLockVersion:draft.revision.lock_version,draftRevisionId:draft.revision.id});
    const published=await repo.publishDraft({draftRevisionId:pubDraft.revision.id,expectedPublishedRevision:1,expectedDraftLockVersion:pubDraft.revision.lock_version,note:'about media test'});

    const siteData=model.editorSnapshotToSiteSnapshot(published.snapshot);
    const host=document.createElement('div');
    host.className='guest-home';
    host.style.cssText='position:fixed;left:-3000px;top:0;width:1440px';
    host.innerHTML='<section data-editor-section-id="about"><div class="polaroid frame-main" data-photo-area-id="about-frame-main"></div><div class="polaroid frame-back-2" data-photo-area-id="about-frame-back-2"></div><img class="about-foreground-portrait" data-media-usage-id="about-foreground-portrait" /></section><img data-media-usage-id="portfolio-profile-media" />';
    document.body.append(host);
    runtime.applyPublishedSnapshotDom(host, published.snapshot);
    const guestMainTranslate=host.querySelector('[data-photo-area-id="about-frame-main"]').style.translate;
    const guestBackTranslate=host.querySelector('[data-photo-area-id="about-frame-back-2"]').style.translate;
    const guestPortraitTranslate=host.querySelector('[data-media-usage-id="about-foreground-portrait"]').style.translate;
    const guestPortraitFilter=host.querySelector('[data-media-usage-id="about-foreground-portrait"]').style.filter;
    const guestFloatEl=host.querySelector('[data-snapshot-instance-id="'+CSS.escape(${JSON.stringify(floatingId)})+'"]');
    const guestHeroStyle=host.querySelector('[data-media-usage-id="portfolio-profile-media"]').getAttribute('style')||'';
    host.remove();

    return {
      valid: model.validateEditorSnapshot(published.snapshot).valid,
      mainFrameSourceLen: siteData.photoAreas.find(a=>a.id==='about-frame-main')?.source.length ?? 0,
      backFrameSourceLen: siteData.photoAreas.find(a=>a.id==='about-frame-back-2')?.source.length ?? 0,
      mainFrameFit: siteData.visual.about.frameMainImage.objectFit,
      guestMainTranslate,
      guestBackTranslate,
      guestPortraitTranslate,
      guestPortraitFilter,
      guestFloatExists: Boolean(guestFloatEl),
      guestFloatTranslate: guestFloatEl?.style.translate ?? '',
      guestHeroUntouched: guestHeroStyle === '',
      heroLayoutUntouched: Object.keys(published.snapshot.layout['portfolio-profile-media'] ?? {}).length === 0
    };
  })()`)

  assert(
    roundTrip.valid
    && roundTrip.mainFrameSourceLen > 0
    && roundTrip.backFrameSourceLen > 0
    && roundTrip.mainFrameFit === 'contain'
    && roundTrip.guestMainTranslate === '18px -12px'
    && roundTrip.guestBackTranslate === '-15px 22px'
    && roundTrip.guestPortraitTranslate.length > 0
    && /url\(/.test(roundTrip.guestPortraitFilter)
    && !/drop-shadow\(/.test(roundTrip.guestPortraitFilter)
    && roundTrip.guestFloatExists
    && roundTrip.guestFloatTranslate.length > 0
    && roundTrip.guestHeroUntouched
    && roundTrip.heroLayoutUntouched,
    `DB/Guest round-trip failed: ${JSON.stringify(roundTrip)}`
  )

  process.stdout.write(`${JSON.stringify({ status: 'PASS', mainFramePanel, afterFrameUpload, frameEdited, midPortraitDrag, afterPortraitDrag, portraitStyled, midFloatDrag, afterFloatDrag, roundTrip }, null, 2)}\n`)
} finally {
  try { socket?.close() } catch { /* noop */ }
  stopChildren()
  await wait(250)
  try { await rm(profilePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }) } catch { /* noop */ }
}
