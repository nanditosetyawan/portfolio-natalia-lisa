import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5203'
const cdpPort = 9363
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Users\\VivoBook\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chromium/Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-zindex-'))
const shotDir = process.env.ZINDEX_SHOT_DIR || path.join(tmpdir(), 'portfolio-zindex-shots')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Layer z-index failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5203', '--strictPort'], {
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
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5203'))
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
      await wait(60)
    }
    throw new Error(`Timed out waiting for: ${expression}`)
  }

  async function settle(ms = 90) {
    await evaluate('new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    if (ms) await wait(ms)
  }

  async function selectEntity(entityId) {
    const ok = await evaluate(`(async()=>{
      const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const settle=async()=>{await tick();await new Promise(r=>setTimeout(r,60));await tick()};
      const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
      const obj=editor.objects.find(c=>c.id===${JSON.stringify(entityId)});
      if(!obj) return false;
      const section=document.querySelector('#section-select');
      if(section.value!==obj.section){
        section.value=obj.section;
        section.dispatchEvent(new Event('change',{bubbles:true}));
        await settle();
      }
      const entity=document.querySelector('#entity-select');
      entity.value=obj.id;
      entity.dispatchEvent(new Event('change',{bubbles:true}));
      await settle();
      return editor.selectedObjectId===${JSON.stringify(entityId)};
    })()`)
    assert(ok, `Could not select entity ${entityId}`)
  }

  async function clickLayerButton(category, key) {
    const selector = `[data-property-category="${category}"] [data-property-key="${key}"] button`
    const clicked = await evaluate(`(async()=>{
      const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const btn=document.querySelector(${JSON.stringify(selector)});
      if(!btn || btn.disabled) return false;
      btn.click();
      await tick();
      return true;
    })()`)
    assert(clicked, `Layer button ${category}/${key} missing or disabled`)
    await settle(110)
  }

  async function hitTestOverlap(selectorA, selectorB) {
    return evaluate(`(async()=>{
      const a=document.querySelector(${JSON.stringify(selectorA)});
      const b=document.querySelector(${JSON.stringify(selectorB)});
      if(!a || !b) return { error: 'missing', hasA: Boolean(a), hasB: Boolean(b) };
      a.scrollIntoView({block:'center',inline:'center'});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const ra=a.getBoundingClientRect();
      const rb=b.getBoundingClientRect();
      const left=Math.max(ra.left, rb.left);
      const right=Math.min(ra.right, rb.right);
      const top=Math.max(ra.top, rb.top);
      const bottom=Math.min(ra.bottom, rb.bottom);
      if(right<=left+2 || bottom<=top+2) return { error: 'no-overlap', ra, rb };
      const x=Math.round((left+right)/2);
      const y=Math.round((top+bottom)/2);
      const stack=document.elementsFromPoint(x, y).filter(el => el === a || a.contains(el) || el === b || b.contains(el));
      const topEl=stack[0] ?? null;
      const winner = !topEl ? 'none' : (topEl === a || a.contains(topEl) ? 'A' : (topEl === b || b.contains(topEl) ? 'B' : 'other'));
      return {
        winner,
        zA: getComputedStyle(a).zIndex,
        zB: getComputedStyle(b).zIndex,
        posA: getComputedStyle(a).position,
        posB: getComputedStyle(b).position
      };
    })()`)
  }

  async function saveShot(fileName) {
    const res = await send('Page.captureScreenshot', { format: 'png' })
    const outPath = path.join(shotDir, fileName)
    await writeFile(outPath, Buffer.from(res.data, 'base64'))
    return outPath
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Log.enable')
  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia)`)
  await evaluate(`(async()=>{const auth=(await import('/src/stores/auth.ts')).useAuthStore();auth.$patch({isAdmin:true,isInitialized:true,isLoading:false});await (await import('/src/router/index.ts')).default.push('/admin/edit');return true})()`)
  await waitFor(`Boolean(document.querySelector('.edit-page [data-editor-object-id="about"]'))`)
  await settle(250)

  // 1. Verify Bring Front / Send Back appear in TYPOGRAPHY for Text, in MEDIA for Image, and NOT on Button/Background
  await selectEntity('about')
  const textControls = await evaluate(`({
    inFont: Boolean(document.querySelector('[data-property-category="font"] [data-property-key="layer.bringFront"] button') && document.querySelector('[data-property-category="font"] [data-property-key="layer.sendBack"] button')),
    sameRow: document.querySelector('[data-property-key="layer.bringFront"]')?.closest('.property-row') === document.querySelector('[data-property-key="layer.sendBack"]')?.closest('.property-row')
  })`)
  assert(textControls.inFont && textControls.sameRow, `Text missing Bring Front / Send Back in TYPOGRAPHY: ${JSON.stringify(textControls)}`)

  await selectEntity('about-frame-main')
  const imageControls = await evaluate(`({
    inMedia: Boolean(document.querySelector('[data-property-category="media"] [data-property-key="layer.bringFront"] button') && document.querySelector('[data-property-category="media"] [data-property-key="layer.sendBack"] button')),
    sameRow: document.querySelector('[data-property-key="layer.bringFront"]')?.closest('.property-row') === document.querySelector('[data-property-key="layer.sendBack"]')?.closest('.property-row')
  })`)
  assert(imageControls.inMedia && imageControls.sameRow, `Image missing Bring Front / Send Back in MEDIA: ${JSON.stringify(imageControls)}`)

  await selectEntity('about-cta-learn-more')
  await settle(250)
  const buttonHasLayer = await evaluate(`Boolean(document.querySelector('[data-property-key="layer.bringFront"], [data-property-key="layer.sendBack"]'))`)
  assert(!buttonHasLayer, 'Button unexpectedly exposed layer.bringFront/sendBack')

  await selectEntity('about-section-bg')
  await settle(250)
  const bgHasLayer = await evaluate(`Boolean(document.querySelector('[data-property-key="layer.bringFront"], [data-property-key="layer.sendBack"]'))`)
  assert(!bgHasLayer, 'Background unexpectedly exposed layer.bringFront/sendBack')

  // 2. Insert dynamic image in About and position it overlapping the About title ("Lisa Natalia")
  await selectEntity('about-foreground-portrait')
  await evaluate(`document.querySelector('[data-property-key="media.choose"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-card-id="media-profile-primary"]'))`)
  await evaluate(`document.querySelector('.asset-picker [data-asset-card-id="media-profile-primary"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}))`)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.filter(item=>item.type==='image').length === 1`)
  const dynId = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.find(item=>item.type==='image').instanceId`)
  await waitFor(`(()=>{const img=document.querySelector('[data-snapshot-instance-id='+${JSON.stringify(dynId)}+']');return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0})()`)

  // Position dynamic image directly over About title in section coordinates
  await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const sec=document.querySelector('[data-editor-section-id="about"]').getBoundingClientRect();
    const title=document.querySelector('[data-editor-object-id="about"]').getBoundingClientRect();
    const scale = sec.width / 1440;
    const x = Math.round((title.left - sec.left) / scale);
    const y = Math.round((title.top - sec.top) / scale);
    editor.setProperties(${JSON.stringify(dynId)}, [
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.x', nextValue: x },
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.y', nextValue: y },
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.width', nextValue: '340px' },
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.height', nextValue: '240px' }
    ], { objectIds: [${JSON.stringify(dynId)}] }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return true;
  })()`)
  await settle(150)

  const dynSel = `[data-snapshot-instance-id="${dynId}"]`
  const titleSel = '[data-entity-id="about"]'

  const initialTextVsDyn = await hitTestOverlap(titleSel, dynSel)
  assert(initialTextVsDyn.winner === 'B', `Dynamic image should initially appear in front of About text: ${JSON.stringify(initialTextVsDyn)}`)

  // Bring About text in front of dynamic image using TYPOGRAPHY -> Bring Front
  await selectEntity('about')
  await clickLayerButton('font', 'layer.bringFront')
  const textFrontHit = await hitTestOverlap(titleSel, dynSel)
  assert(textFrontHit.winner === 'A', `TYPOGRAPHY Bring Front failed to move text in front of image: ${JSON.stringify(textFrontHit)}`)

  // Send About text behind dynamic image using TYPOGRAPHY -> Send Back
  await clickLayerButton('font', 'layer.sendBack')
  const textBackHit = await hitTestOverlap(titleSel, dynSel)
  assert(textBackHit.winner === 'B', `TYPOGRAPHY Send Back failed to move text behind image: ${JSON.stringify(textBackHit)}`)

  // Send dynamic image behind text using MEDIA -> Send Back
  await selectEntity(dynId)
  await clickLayerButton('media', 'layer.sendBack')
  const dynBackHit = await hitTestOverlap(titleSel, dynSel)
  assert(dynBackHit.winner === 'A', `MEDIA Send Back failed to move dynamic image behind text: ${JSON.stringify(dynBackHit)}`)

  // Bring dynamic image back in front using MEDIA -> Bring Front, then bring Text back in front for Guest check
  await clickLayerButton('media', 'layer.bringFront')
  const dynFrontHit = await hitTestOverlap(titleSel, dynSel)
  assert(dynFrontHit.winner === 'B', `MEDIA Bring Front failed to move dynamic image in front of text: ${JSON.stringify(dynFrontHit)}`)

  await selectEntity('about')
  await clickLayerButton('font', 'layer.bringFront')
  const finalTextFrontHit = await hitTestOverlap(titleSel, dynSel)
  assert(finalTextFrontHit.winner === 'A', `Final TYPOGRAPHY Bring Front failed: ${JSON.stringify(finalTextFrontHit)}`)

  // 3. Frame (z=2..4) vs Back-2 (z=1) vs Cutout Portrait (z=5) in About!
  // Isolate the exact 3/4-layer pure-frame step counts from About's default v3 background decorations
  await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const cmds=await import('/src/editor/editorInstanceCommands.ts');
    const aboutDecorIds=editor.draftSnapshot.instances.filter(i=>i.type==='decoration'&&i.sectionId==='about').map(i=>i.instanceId);
    if(aboutDecorIds.length){
      editor.setProperties('about',cmds.deleteEditorInstancesChanges(editor.draftSnapshot,aboutDecorIds),{objectIds:aboutDecorIds},'DELETE_INSTANCE');
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    }
    return aboutDecorIds.length;
  })()`)
  await settle(150)
  const frameSel = '[data-photo-area-id="about-frame-main"]'
  const back2Sel = '[data-photo-area-id="about-frame-back-2"]'
  const portraitSel = '[data-media-usage-id="about-foreground-portrait"]'
  const initialFrameVsPortrait = await hitTestOverlap(frameSel, portraitSel)
  assert(initialFrameVsPortrait.winner === 'B', `Portrait should initially be in front of about-frame-main: ${JSON.stringify(initialFrameVsPortrait)}`)

  await selectEntity('about-frame-main')
  // Step 1 Bring Front: passes Portrait (5 -> 6) in 1 step
  await clickLayerButton('media', 'layer.bringFront')
  const frameFrontHit = await hitTestOverlap(frameSel, portraitSel)
  assert(frameFrontHit.winner === 'A', `MEDIA Bring Front failed to move about-frame-main in front of portrait: ${JSON.stringify(frameFrontHit)}`)

  // Step 1 Send Back: behind Portrait (5 -> 4) while still selected, AND STAYS IN FRONT OF Back 2 (1)!
  await clickLayerButton('media', 'layer.sendBack')
  const frameBackWhileSelected = await hitTestOverlap(frameSel, portraitSel)
  const frameStillOverBack2 = await hitTestOverlap(frameSel, back2Sel)
  assert(frameBackWhileSelected.winner === 'B' && frameStillOverBack2.winner === 'A', `MEDIA Send Back 1-step failed: ${JSON.stringify({ frameBackWhileSelected, frameStillOverBack2 })}`)

  // Put about-frame-main back in front for Guest verification
  await clickLayerButton('media', 'layer.bringFront')
  const finalFrameFront = await hitTestOverlap(frameSel, portraitSel)
  assert(finalFrameFront.winner === 'A', `Final about-frame-main Bring Front failed: ${JSON.stringify(finalFrameFront)}`)

  // 3b. Exact user scenario: 3-layer stack (dynamic image FLOP over Portrait over Main frame) step-by-step!
  await selectEntity('about-foreground-portrait')
  await evaluate(`document.querySelector('[data-property-key="media.choose"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker'))`)
  await evaluate(`document.querySelector('[data-asset-card-id="media-profile-primary"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}))`)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.filter(item=>item.type==='image').length===2`)
  await settle(200)
  const flopId = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.filter(item=>item.type==='image')[1].instanceId`)
  const flopSel = `[data-snapshot-instance-id="${flopId}"]`
  await waitFor(`(()=>{const img=document.querySelector(${JSON.stringify(flopSel)});return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0})()`)

  // Reset Main frame to 4, Portrait to 8, FLOP to 9 and place FLOP over both Portrait and Main frame
  await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const sec=document.querySelector('[data-editor-section-id="about"]').getBoundingClientRect();
    const portrait=document.querySelector('[data-media-usage-id="about-foreground-portrait"]').getBoundingClientRect();
    const frameRect=document.querySelector('[data-photo-area-id="about-frame-main"]').getBoundingClientRect();
    const scale = sec.width / 1440;
    const x = Math.round((Math.max(frameRect.left, portrait.left) - sec.left) / scale) - 20;
    const y = Math.round((Math.max(frameRect.top, portrait.top) - sec.top) / scale) - 10;
    editor.setProperties(${JSON.stringify(flopId)}, [
      { propertyPath: 'layout.about-frame-main.zIndex', nextValue: 4 },
      { propertyPath: 'layout.about-foreground-portrait.zIndex', nextValue: 8 },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.x', nextValue: x },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.y', nextValue: y },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.width', nextValue: '160px' },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.height', nextValue: '180px' },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.zIndex', nextValue: 9 }
    ], { objectIds: ['about-frame-main', 'about-foreground-portrait', ${JSON.stringify(flopId)}] }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return true;
  })()`)
  await settle(200)

  await selectEntity(flopId)
  // Step 1 Send Back: FLOP moves behind Portrait (8) and STAYS IN FRONT OF Main frame (4)!
  await clickLayerButton('media', 'layer.sendBack')
  const flopStep1VsPortrait = await hitTestOverlap(flopSel, portraitSel)
  const flopStep1VsFrame = await hitTestOverlap(flopSel, frameSel)
  assert(flopStep1VsPortrait.winner === 'B' && flopStep1VsFrame.winner === 'A', `3-layer Send Back #1 jumped to bottom instead of middle: ${JSON.stringify({ flopStep1VsPortrait, flopStep1VsFrame })}`)
  const middleShot = await saveShot('zindex-3layer-middle.png')

  // Step 2 Send Back: FLOP moves behind Main frame (4) -> 3, STILL in front of Back 2 (1)!
  await clickLayerButton('media', 'layer.sendBack')
  const flopStep2VsFrame = await hitTestOverlap(flopSel, frameSel)
  const flopStep2VsBack2 = await hitTestOverlap(flopSel, back2Sel)
  assert(flopStep2VsFrame.winner === 'B' && flopStep2VsBack2.winner === 'A', `4-layer Send Back #2 failed to land between Main frame and Back 2: ${JSON.stringify({ flopStep2VsFrame, flopStep2VsBack2 })}`)

  // Step 3 Send Back: FLOP moves behind Back 2 (1) -> 0 (true bottom!)
  await clickLayerButton('media', 'layer.sendBack')
  const flopStep3VsBack2 = await hitTestOverlap(flopSel, back2Sel)
  assert(flopStep3VsBack2.winner === 'B', `4-layer Send Back #3 failed to move behind Back 2: ${JSON.stringify(flopStep3VsBack2)}`)

  // Step 4 Send Back (at true bottom): no-op (does not keep decrementing!)
  const zAtBottomBefore = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.layout[${JSON.stringify(flopId)}].zIndex`)
  await clickLayerButton('media', 'layer.sendBack')
  const zAtBottomAfter = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.layout[${JSON.stringify(flopId)}].zIndex`)
  assert(zAtBottomBefore === zAtBottomAfter, `Send Back at bottom should be a no-op: ${zAtBottomBefore} -> ${zAtBottomAfter}`)

  // Step 1 Bring Front: FLOP steps in front of Back 2 (1 -> 2), still behind Main frame (4)!
  await clickLayerButton('media', 'layer.bringFront')
  const flopUp1VsBack2 = await hitTestOverlap(flopSel, back2Sel)
  const flopUp1VsFrame = await hitTestOverlap(flopSel, frameSel)
  assert(flopUp1VsBack2.winner === 'A' && flopUp1VsFrame.winner === 'B', `4-layer Bring Front #1 should pass Back 2 only: ${JSON.stringify({ flopUp1VsBack2, flopUp1VsFrame })}`)

  // Step 2 Bring Front: FLOP steps in front of Main frame (4 -> 5), still behind Portrait (8)!
  await clickLayerButton('media', 'layer.bringFront')
  const flopUp2VsFrame = await hitTestOverlap(flopSel, frameSel)
  const flopUp2VsPortrait = await hitTestOverlap(flopSel, portraitSel)
  assert(flopUp2VsFrame.winner === 'A' && flopUp2VsPortrait.winner === 'B', `4-layer Bring Front #2 should land between Main frame and Portrait: ${JSON.stringify({ flopUp2VsFrame, flopUp2VsPortrait })}`)

  // Step 3 Bring Front: FLOP steps back to top (in front of Portrait)!
  await clickLayerButton('media', 'layer.bringFront')
  const flopUp3VsPortrait = await hitTestOverlap(flopSel, portraitSel)
  assert(flopUp3VsPortrait.winner === 'A', `4-layer Bring Front #3 should return to top: ${JSON.stringify(flopUp3VsPortrait)}`)

  // 3c. Consecutive integer stack (1, 2, 3) step-by-step without ties!
  await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    editor.setProperties(${JSON.stringify(flopId)}, [
      { propertyPath: 'layout.about-frame-main.zIndex', nextValue: 1 },
      { propertyPath: 'layout.about-foreground-portrait.zIndex', nextValue: 2 },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.zIndex', nextValue: 3 }
    ], { objectIds: ['about-frame-main', 'about-foreground-portrait', ${JSON.stringify(flopId)}] }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return true;
  })()`)
  await settle(150)
  await selectEntity(flopId)
  await clickLayerButton('media', 'layer.sendBack')
  const tightStep = await evaluate(`(()=>{const l=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.layout;return{frame:l['about-frame-main']?.zIndex,flop:l[${JSON.stringify(flopId)}]?.zIndex,portrait:l['about-foreground-portrait']?.zIndex}})()`)
  assert(tightStep.frame < tightStep.flop && tightStep.flop < tightStep.portrait, `Consecutive 1/2/3 Send Back failed to separate strictly: ${JSON.stringify(tightStep)}`)

  // 3d. Equal Z-Index drag collision error handling (z=3 dragged onto stationary z=3 wins!)
  // Place dynId (earlier in DOM, z=3) to the left of flopId (later in DOM, z=3), then pointer-drag dynId onto flopId!
  await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    editor.setProperties(${JSON.stringify(dynId)}, [
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.x', nextValue: 120 },
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.y', nextValue: 520 },
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.width', nextValue: '220px' },
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.height', nextValue: '180px' },
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.zIndex', nextValue: 3 },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.x', nextValue: 400 },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.y', nextValue: 520 },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.width', nextValue: '220px' },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.height', nextValue: '180px' },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.zIndex', nextValue: 3 }
    ], { objectIds: [${JSON.stringify(dynId)}, ${JSON.stringify(flopId)}] }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return true;
  })()`)
  await settle(200)
  await selectEntity(dynId)
  const dragCoords = await evaluate(`(()=>{
    const a=document.querySelector(${JSON.stringify(dynSel)}).getBoundingClientRect();
    const b=document.querySelector(${JSON.stringify(flopSel)}).getBoundingClientRect();
    return { ax: Math.round(a.left + a.width / 2), ay: Math.round(a.top + a.height / 2), bx: Math.round(b.left + b.width / 2), by: Math.round(b.top + b.height / 2) };
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragCoords.ax, y: dragCoords.ay, button: 'left', buttons: 1, clickCount: 1 })
  await settle(50)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round((dragCoords.ax + dragCoords.bx) / 2), y: dragCoords.ay, button: 'left', buttons: 1 })
  await settle(50)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragCoords.bx, y: dragCoords.by, button: 'left', buttons: 1 })
  await settle(80)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragCoords.bx, y: dragCoords.by, button: 'left', buttons: 0, clickCount: 1 })
  await settle(200)
  const equalZDragResult = await evaluate(`(()=>{const l=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.layout;return{draggedZ:l[${JSON.stringify(dynId)}]?.zIndex,stationaryZ:l[${JSON.stringify(flopId)}]?.zIndex}})()`)
  const equalZDragHit = await hitTestOverlap(dynSel, flopSel)
  assert(
    equalZDragResult.draggedZ > equalZDragResult.stationaryZ && equalZDragHit.winner === 'A',
    `Equal z=3 drag onto stationary z=3 did not place dragged item on top: ${JSON.stringify({ equalZDragResult, equalZDragHit })}`
  )

  // Verify single Undo reverts both position and equal-Z bump atomically
  await evaluate(`document.querySelector('.tbar-undo').click()`)
  await settle(180)
  const afterUndoEqualZ = await evaluate(`(()=>{const l=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.layout;return{draggedZ:l[${JSON.stringify(dynId)}]?.zIndex,draggedX:l[${JSON.stringify(dynId)}]?.x}})()`)
  assert(afterUndoEqualZ.draggedZ === 3 && Number.parseFloat(String(afterUndoEqualZ.draggedX)) === 120, `Undo did not revert equal-Z drag atomically: ${JSON.stringify(afterUndoEqualZ)}`)

  // 3e. Boundary cap error handling (z=10000 tie must decrement stationary to 9999 and stay valid!)
  await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    editor.setProperties(${JSON.stringify(dynId)}, [
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.zIndex', nextValue: 10000 },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.zIndex', nextValue: 10000 }
    ], { objectIds: [${JSON.stringify(dynId)}, ${JSON.stringify(flopId)}] }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return true;
  })()`)
  await settle(150)
  await selectEntity(dynId)
  const dragCoords2 = await evaluate(`(()=>{
    const a=document.querySelector(${JSON.stringify(dynSel)}).getBoundingClientRect();
    const b=document.querySelector(${JSON.stringify(flopSel)}).getBoundingClientRect();
    return { ax: Math.round(a.left + a.width / 2), ay: Math.round(a.top + a.height / 2), bx: Math.round(b.left + b.width / 2), by: Math.round(b.top + b.height / 2) };
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragCoords2.ax, y: dragCoords2.ay, button: 'left', buttons: 1, clickCount: 1 })
  await settle(50)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round((dragCoords2.ax + dragCoords2.bx) / 2), y: dragCoords2.ay, button: 'left', buttons: 1 })
  await settle(50)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragCoords2.bx, y: dragCoords2.by, button: 'left', buttons: 1 })
  await settle(80)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragCoords2.bx, y: dragCoords2.by, button: 'left', buttons: 0, clickCount: 1 })
  await settle(200)
  const maxBoundaryCheck = await evaluate(`(async()=>{
    const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const { validateEditorSnapshot } = await import('/src/editor/editorSnapshot.ts');
    return {
      draggedX: ed.draftSnapshot.layout[${JSON.stringify(dynId)}]?.x,
      draggedZ: ed.draftSnapshot.layout[${JSON.stringify(dynId)}]?.zIndex,
      stationaryZ: ed.draftSnapshot.layout[${JSON.stringify(flopId)}]?.zIndex,
      valid: validateEditorSnapshot(ed.draftSnapshot).valid
    };
  })()`)
  assert(
    maxBoundaryCheck.draggedZ === 10000 && maxBoundaryCheck.stationaryZ === 9999 && maxBoundaryCheck.valid,
    `Boundary z=10000 collision error handling failed: ${JSON.stringify(maxBoundaryCheck)}`
  )

  // Restore clean final scene (Text over dynId, Main frame over Portrait) for Guest verification
  await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const sec=document.querySelector('[data-editor-section-id="about"]').getBoundingClientRect();
    const title=document.querySelector('[data-editor-object-id="about"]').getBoundingClientRect();
    const scale = sec.width / 1440;
    editor.setProperties(${JSON.stringify(dynId)}, [
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.x', nextValue: Math.round((title.left - sec.left) / scale) },
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.y', nextValue: Math.round((title.top - sec.top) / scale) },
      { propertyPath: 'layout.' + ${JSON.stringify(dynId)} + '.zIndex', nextValue: 6 },
      { propertyPath: 'layout.about.zIndex', nextValue: 7 },
      { propertyPath: 'layout.' + ${JSON.stringify(flopId)} + '.zIndex', nextValue: 5 },
      { propertyPath: 'layout.about-foreground-portrait.zIndex', nextValue: 8 },
      { propertyPath: 'layout.about-frame-main.zIndex', nextValue: 9 }
    ], { objectIds: ['about', 'about-frame-main', 'about-foreground-portrait', ${JSON.stringify(dynId)}, ${JSON.stringify(flopId)}] }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return true;
  })()`)
  await settle(150)

  const editorShot = await saveShot('zindex-about-verified.png')

  // 4. Portfolio Hero text vs Profile portrait (verifies .profile-image-wrapper z-index propagation!)
  const heroSel = '.portfolio-title[data-entity-id="portfolio-hero"]'
  const profileSel = '.profile-image[data-media-usage-id="portfolio-profile-media"]'
  await selectEntity('portfolio-hero')
  await clickLayerButton('font', 'layer.bringFront')
  const heroFrontHit = await hitTestOverlap(heroSel, profileSel)
  assert(heroFrontHit.winner === 'A', `Portfolio hero Bring Front failed to pass .profile-image-wrapper: ${JSON.stringify(heroFrontHit)}`)

  await selectEntity('portfolio-profile-media')
  await clickLayerButton('media', 'layer.bringFront')
  const profileFrontHit = await hitTestOverlap(heroSel, profileSel)
  assert(profileFrontHit.winner === 'B', `Portfolio profile Bring Front failed: ${JSON.stringify(profileFrontHit)}`)

  // 4b. Undo on profile z-index MUST restore .profile-image-wrapper inline zIndex without reload, and restoreRegisteredSnapshotProperties MUST restore .exp-sticky-viewport bg
  const domRestoreAudit = await evaluate(`(async()=>{
    const tick = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const wrapper = document.querySelector('.profile-image-wrapper');
    const beforeUndoZ = wrapper?.style.zIndex ?? '';
    editor.undo();
    await tick();
    const afterUndoZ = wrapper?.style.zIndex ?? '';
    const afterUndoDataset = wrapper?.dataset.snapshotZOriginal;
    editor.redo();
    await tick();
    const afterRedoZ = wrapper?.style.zIndex ?? '';
    const { restoreRegisteredSnapshotProperties, applyRegisteredSnapshotProperties } = await import('/src/editor/propertyRuntime.ts');
    const stage = document.querySelector('.preview-stage');
    const sticky = stage?.querySelector('.exp-sticky-viewport');
    const prevBg = editor.draftSnapshot.backgrounds['experience-section-bg']?.color;
    editor.setProperty('experience-section-bg', 'backgrounds.experience-section-bg.color', '#123456', 'SET_PROPERTY');
    await tick();
    const stickyAppliedBg = sticky?.style.backgroundColor ?? '';
    restoreRegisteredSnapshotProperties(stage);
    const stickyRestoredBg = sticky?.style.backgroundColor ?? '';
    const stickyRestoredDataset = sticky?.dataset.snapshotBgOriginal;
    editor.undo();
    applyRegisteredSnapshotProperties(stage, editor.draftSnapshot);
    await tick();
    return { beforeUndoZ, afterUndoZ, afterUndoDataset, afterRedoZ, stickyAppliedBg, stickyRestoredBg, stickyRestoredDataset, prevBg };
  })()`)
  assert(
    domRestoreAudit.beforeUndoZ !== domRestoreAudit.afterUndoZ
      && domRestoreAudit.afterUndoDataset === undefined
      && domRestoreAudit.afterRedoZ === domRestoreAudit.beforeUndoZ
      && domRestoreAudit.stickyAppliedBg === 'rgb(18, 52, 86)'
      && domRestoreAudit.stickyRestoredBg === ''
      && domRestoreAudit.stickyRestoredDataset === undefined,
    `Wrapper zIndex / sticky bg DOM restore failed: ${JSON.stringify(domRestoreAudit)}`
  )

  // 5. Save Draft -> Publish -> Guest runtime verification
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)
  const beforePub = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').publishedRevisionNumber`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-modal'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`(()=>{const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');return !ed.isPublishing && ed.publishedRevisionNumber===${(beforePub ?? 0) + 1} && !document.querySelector('.publish-modal')})()`, 30000)

  await evaluate(`(async()=>{await (await import('/src/router/index.ts')).default.push({name:'home'});return true})()`)
  await waitFor(`Boolean(document.querySelector('.guest-home [data-snapshot-instance-id='+${JSON.stringify(dynId)}+']'))`)
  await settle(200)

  const guestTextVsDyn = await hitTestOverlap(titleSel, dynSel)
  const guestFrameVsPortrait = await hitTestOverlap(frameSel, portraitSel)
  assert(
    guestTextVsDyn.winner === 'A' && guestFrameVsPortrait.winner === 'A',
    `Guest Published site did not preserve Z-Index layering: ${JSON.stringify({ guestTextVsDyn, guestFrameVsPortrait })}`
  )
  assert(runtimeErrors.length === 0, `Runtime errors detected: ${JSON.stringify(runtimeErrors)}`)

  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'layer-zindex-runtime',
    textControls,
    imageControls,
    aboutTextVsDyn: { initial: initialTextVsDyn.winner, textFront: textFrontHit.winner, textBack: textBackHit.winner, dynBack: dynBackHit.winner, dynFront: dynFrontHit.winner, final: finalTextFrontHit.winner },
    aboutFrameVsPortrait: { initial: initialFrameVsPortrait.winner, front: frameFrontHit.winner, backWhileSelected: frameBackWhileSelected.winner, stillOverBack2: frameStillOverBack2.winner, final: finalFrameFront.winner },
    multiLayerStep: { step1VsPortrait: flopStep1VsPortrait.winner, step1VsFrame: flopStep1VsFrame.winner, step2VsFrame: flopStep2VsFrame.winner, step2VsBack2: flopStep2VsBack2.winner, step3VsBack2: flopStep3VsBack2.winner, bottomNoop: zAtBottomBefore === zAtBottomAfter, up1VsBack2: flopUp1VsBack2.winner, up2VsFrame: flopUp2VsFrame.winner, up2VsPortrait: flopUp2VsPortrait.winner, up3VsPortrait: flopUp3VsPortrait.winner },
    tightStep,
    equalZDragResult,
    maxBoundaryCheck,
    portfolioHeroVsProfile: { heroFront: heroFrontHit.winner, profileFront: profileFrontHit.winner },
    guest: { guestTextVsDyn, guestFrameVsPortrait },
    middleShot,
    editorShot
  }, null, 2))
} finally {
  socket?.close()
  stopChildren()
  await wait(250)
  await rm(profilePath, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(() => {})
}
