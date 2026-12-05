import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5201'
const cdpPort = 9361
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Users\\VivoBook\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chromium/Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-ux-polish-'))
const shotDir = process.env.UX_POLISH_SHOT_DIR || path.join(tmpdir(), 'portfolio-ux-polish-shots')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Editor UX polish failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5201', '--strictPort'], {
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
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5201'))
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
      if (msg.error) req.reject(new Error(`${req.method}: ${msg.error.message}`))
      else req.resolve(msg.result)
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

  async function waitFor(expression, timeout = 15000) {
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

  async function dragPointer(start, end, steps = 8) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: start.x, y: start.y })
    await wait(20)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: start.x, y: start.y, button: 'left', clickCount: 1 })
    for (let i = 1; i <= steps; i++) {
      const x = Math.round(start.x + ((end.x - start.x) * i) / steps)
      const y = Math.round(start.y + ((end.y - start.y) * i) / steps)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 })
      await wait(16)
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: end.x, y: end.y, button: 'left', clickCount: 1 })
    await settle(120)
  }

  async function clickPoint(point) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await wait(20)
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await settle(120)
  }

  async function selectEntityInEditor(entityId) {
    const ok = await evaluate(`(async()=>{
      const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const settle=async()=>{await tick();await new Promise(r=>setTimeout(r,80));await tick()};
      const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
      const obj=editor.objects.find(c=>c.id===${JSON.stringify(entityId)});
      if(!obj) return false;
      const section=document.querySelector('#section-select');
      section.value=obj.section;
      section.dispatchEvent(new Event('change',{bubbles:true}));
      await settle();
      const entity=document.querySelector('#entity-select');
      entity.value=obj.id;
      entity.dispatchEvent(new Event('change',{bubbles:true}));
      await settle();
      return editor.selectedObjectId===${JSON.stringify(entityId)};
    })()`)
    assert(ok, `Could not select entity ${entityId}`)
  }

  async function saveShot(fileName) {
    const res = await send('Page.captureScreenshot', { format: 'png' })
    const outPath = path.join(shotDir, fileName)
    await writeFile(outPath, Buffer.from(res.data, 'base64'))
    return outPath
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__)`)
  await evaluate(`(async()=>{const auth=(await import('/src/stores/auth.ts')).useAuthStore();auth.$patch({isAdmin:true,isInitialized:true,isLoading:false});await (await import('/src/router/index.ts')).default.push('/admin/edit');return true})()`)
  await waitFor(`Boolean(document.querySelector('.edit-page [data-editor-object-id="about"]'))`)
  await settle(250)

  // 1. Direct click Text -> immediate inline typing + drag remains separate
  const aboutPoint = await evaluate(`(async()=>{
    const el=document.querySelector('[data-editor-object-id="about"]');
    el.scrollIntoView({block:'center',inline:'center'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const r=el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height * 0.5) };
  })()`)
  await clickPoint(aboutPoint)
  const immediateEdit = await evaluate(`(()=>{
    const el=document.querySelector('[data-editor-object-id="about"]');
    return { editable: el?.isContentEditable === true, focused: document.activeElement === el, selected: document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').selectedObjectId };
  })()`)
  assert(immediateEdit.editable && immediateEdit.focused && immediateEdit.selected === 'about', `Single-click Text did not immediately activate inline typing: ${JSON.stringify(immediateEdit)}`)
  await send('Input.insertText', { text: ' UX' })
  await settle(60)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await settle(120)
  const afterDirectType = await evaluate(`(()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return { domText: document.querySelector('[data-editor-object-id="about"]')?.textContent?.trim(), draftTitle: editor.draftSnapshot.content.about.title, editableAfterEnter: document.querySelector('[data-editor-object-id="about"]')?.isContentEditable };
  })()`)
  assert(afterDirectType.domText?.includes('UX') && afterDirectType.draftTitle?.includes('UX') && !afterDirectType.editableAfterEnter, `Direct inline typing did not commit cleanly: ${JSON.stringify(afterDirectType)}`)

  const dragStart = await evaluate(`(()=>{
    const r=document.querySelector('[data-editor-object-id="about"]').getBoundingClientRect();
    return { x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height * 0.5) };
  })()`)
  await dragPointer(dragStart, { x: dragStart.x + 28, y: dragStart.y + 12 })
  const afterTextDrag = await evaluate(`(()=>{
    const el=document.querySelector('[data-editor-object-id="about"]');
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return { rectX: el.getBoundingClientRect().left, x: editor.draftSnapshot.layout.about?.x ?? 0, editable: el.isContentEditable };
  })()`)
  assert(afterTextDrag.x > 10 && !afterTextDrag.editable, `Text drag failed or opened inline typing unexpectedly: ${JSON.stringify(afterTextDrag)}`)

  // 2. Variable weight progression 300..900 across ALL 4 shipped fonts (including 700 vs 800 vs 900)
  const weightInkAudit = await evaluate(`(async()=>{
    const families=['Inter','Georgia','Arial','Impact'];
    const weights=[300,400,500,600,700,800,900];
    const canvas=document.createElement('canvas');
    canvas.width=420;canvas.height=100;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const measure=(family,weight)=>{
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#000';
      ctx.font=weight+' 44px "'+family+'"';
      ctx.textBaseline='top';
      ctx.fillText('LEARN MORE HAMBURGEFONTS',10,18);
      const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      let ink=0;for(let i=3;i<data.length;i+=4)ink+=data[i];
      return ink;
    };
    const results={};
    for(const family of families){
      for(const w of weights) await document.fonts.load(w+' 44px "'+family+'"');
      results[family]=Object.fromEntries(weights.map(w=>[String(w),measure(family,w)]));
    }
    return results;
  })()`)
  for (const family of ['Inter', 'Georgia', 'Arial', 'Impact']) {
    const inks = weightInkAudit[family]
    const sequenceWeights = [300, 400, 500, 600, 700, 800, 900]
    for (let i = 1; i < sequenceWeights.length; i++) {
      const prev = sequenceWeights[i - 1]
      const curr = sequenceWeights[i]
      assert(inks[curr] > inks[prev], `${family} weight ${curr} (${inks[curr]}) not heavier than ${prev} (${inks[prev]}): ${JSON.stringify(inks)}`)
    }
  }

  // 3 & 4. Button removes Text alignment & Text shadow from panel and DOM even with legacy overrides
  await selectEntityInEditor('about-cta-learn-more')
  await evaluate(`(()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    editor.setProperties('about-cta-learn-more',[
      {propertyPath:'typography.about-cta-learn-more.textAlign',nextValue:'left'},
      {propertyPath:'typography.about-cta-learn-more.shadow',nextValue:'4px 4px 10px rgba(0,0,0,0.6)'}
    ],{interaction:'legacy-button-seed'},'SET_PROPERTY');
    return true;
  })()`)
  await settle(150)
  const buttonAudit = await evaluate(`(()=>{
    const keys=[...document.querySelectorAll('[data-property-key]')].map(n=>n.dataset.propertyKey);
    const cta=document.querySelector('[data-editor-object-id="about-cta-learn-more"]');
    const cs=getComputedStyle(cta);
    const handles=document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length;
    return { keys, textAlign: cs.textAlign, textShadow: cs.textShadow, handles };
  })()`)
  assert(!buttonAudit.keys.includes('runtime.textAlign') && !buttonAudit.keys.includes('font.shadow'), `Button still exposes removed controls: ${JSON.stringify(buttonAudit.keys)}`)
  assert(buttonAudit.textAlign === 'center' && buttonAudit.textShadow === 'none' && buttonAudit.handles === 0, `Button alignment/shadow/handles violation: ${JSON.stringify(buttonAudit)}`)

  // 5a. Certificate card & contact-detail-photo-main MUST NOT show resize handles
  await selectEntityInEditor('cert-a')
  const certHandles = await evaluate(`document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length`)
  assert(certHandles === 0, `Certificate card exposed resize handles: ${certHandles}`)
  await selectEntityInEditor('contact-detail-photo-main')
  const contactMainHandles = await evaluate(`document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length`)
  assert(contactMainHandles === 0, `contact-detail-photo-main exposed resize handles: ${contactMainHandles}`)

  // 5b. Frame 4-corner proportional resize (about-frame-main) + no Shadow/Outline/Hover Style on frames
  await selectEntityInEditor('about-frame-back-2')
  const frameBackAudit = await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    editor.setProperties('about-frame-back-2',[
      {propertyPath:'backgrounds.about-frame-back-2.boxShadow',nextValue:'12px 12px 10px rgba(0,0,0,0.4)'},
      {propertyPath:'media.styles.about-frame-back-2.outlineEnabled',nextValue:true},
      {propertyPath:'media.styles.about-frame-back-2.outlineWidth',nextValue:8},
      {propertyPath:'media.styles.about-frame-back-2.hoverEnabled',nextValue:true}
    ],{interaction:'legacy-frame-seed'},'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const keys=[...document.querySelectorAll('[data-property-key]')].map(n=>n.dataset.propertyKey);
    const frameEl=document.querySelector('[data-editor-object-id="about-frame-back-2"]');
    const imgEl=frameEl?.querySelector('img');
    return {
      keys,
      hasShadow: keys.includes('effects.shadow'),
      hasHover: keys.includes('media.hover'),
      hasOutline: keys.includes('media.outlineEnabled') || keys.includes('media.outlineWidth') || keys.includes('media.border'),
      hasHoverClass: Boolean(frameEl?.classList.contains('snapshot-runtime-media-hover')),
      frameFilter: frameEl ? getComputedStyle(frameEl).filter : '',
      imgFilter: imgEl ? getComputedStyle(imgEl).filter : ''
    };
  })()`)
  assert(
    !frameBackAudit.hasShadow && !frameBackAudit.hasHover && !frameBackAudit.hasOutline &&
      !frameBackAudit.hasHoverClass &&
      !/drop-shadow\(|url\(/i.test(frameBackAudit.frameFilter) &&
      !/drop-shadow\(|url\(/i.test(frameBackAudit.imgFilter),
    `Framed photo exposed or rendered Shadow/Outline/Hover Style: ${JSON.stringify(frameBackAudit)}`
  )
  const shotFrameInspector = await saveShot('ux-polish-frame-inspector.png')

  await selectEntityInEditor('about-frame-main')
  const frameBefore = await evaluate(`(async()=>{
    const el=document.querySelector('[data-editor-object-id="about-frame-main"]');
    el.scrollIntoView({block:'center',inline:'center'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const handles=[...document.querySelectorAll('.editor-resize-overlay .editor-resize-handle')].map(n=>n.dataset.resizeCorner);
    const se=document.querySelector('.editor-resize-overlay [data-resize-corner="se"]').getBoundingClientRect();
    const r=el.getBoundingClientRect();
    return { handles, width: r.width, height: r.height, sePoint: { x: Math.round(se.left + se.width / 2), y: Math.round(se.top + se.height / 2) } };
  })()`)
  assert(frameBefore.handles.length === 4 && ['nw', 'ne', 'sw', 'se'].every((c) => frameBefore.handles.includes(c)), `Frame missing 4 corner knobs: ${JSON.stringify(frameBefore)}`)
  const shotHandlesFrame = await saveShot('ux-polish-frame-handles.png')
  await dragPointer(frameBefore.sePoint, { x: frameBefore.sePoint.x + 60, y: frameBefore.sePoint.y + 45 })
  const frameAfter = await evaluate(`(()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const el=document.querySelector('[data-editor-object-id="about-frame-main"]');
    const r=el.getBoundingClientRect();
    return {
      width: r.width,
      height: r.height,
      layout: editor.draftSnapshot.layout['about-frame-main']
    };
  })()`)
  const frameRatioBefore = frameBefore.width / frameBefore.height
  const frameRatioAfter = frameAfter.width / frameAfter.height
  assert(frameAfter.width > frameBefore.width + 20 && frameAfter.height > frameBefore.height + 15 && Math.abs(frameRatioAfter - frameRatioBefore) < 0.04, `Frame corner resize was not proportional: ${JSON.stringify({ frameBefore, frameAfter, frameRatioBefore, frameRatioAfter })}`)

  // 5c. Cutout Image 4-corner proportional resize from NW corner + bottom-right anchor stability
  await selectEntityInEditor('about-foreground-portrait')
  const portraitBefore = await evaluate(`(async()=>{
    const el=document.querySelector('[data-editor-object-id="about-foreground-portrait"]');
    el.scrollIntoView({block:'center',inline:'center'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const handles=[...document.querySelectorAll('.editor-resize-overlay .editor-resize-handle')].map(n=>n.dataset.resizeCorner);
    const nw=document.querySelector('.editor-resize-overlay [data-resize-corner="nw"]').getBoundingClientRect();
    const r=el.getBoundingClientRect();
    const keys=[...document.querySelectorAll('[data-property-key]')].map(n=>n.dataset.propertyKey);
    return { handles, keys, width: r.width, height: r.height, right: r.right, bottom: r.bottom, nwPoint: { x: Math.round(nw.left + nw.width / 2), y: Math.round(nw.top + nw.height / 2) } };
  })()`)
  assert(
    portraitBefore.handles.length === 4 &&
      portraitBefore.keys.includes('media.outlineEnabled') &&
      !portraitBefore.keys.includes('effects.shadow') &&
      !portraitBefore.keys.includes('media.hover'),
    `Cutout image missing 4 corner knobs or wrong controls: ${JSON.stringify(portraitBefore)}`
  )
  await dragPointer(portraitBefore.nwPoint, { x: portraitBefore.nwPoint.x - 36, y: portraitBefore.nwPoint.y - 44 })
  const portraitAfter = await evaluate(`(()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const r=document.querySelector('[data-editor-object-id="about-foreground-portrait"]').getBoundingClientRect();
    const handlesAfterResize=document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length;
    return { selectedAfterResize: editor.selectedObjectId, handlesAfterResize, width: r.width, height: r.height, right: r.right, bottom: r.bottom, layout: editor.draftSnapshot.layout['about-foreground-portrait'] };
  })()`)
  const portRatioBefore = portraitBefore.width / portraitBefore.height
  const portRatioAfter = portraitAfter.width / portraitAfter.height
  assert(
    portraitAfter.selectedAfterResize === 'about-foreground-portrait' &&
      portraitAfter.handlesAfterResize === 4 &&
      portraitAfter.width > portraitBefore.width + 15 &&
      portraitAfter.height > portraitBefore.height + 20 &&
      Math.abs(portRatioAfter - portRatioBefore) < 0.04 &&
      Math.abs(portraitAfter.right - portraitBefore.right) < 3 &&
      Math.abs(portraitAfter.bottom - portraitBefore.bottom) < 3,
    `NW resize jumped, deselected, or broke aspect ratio: ${JSON.stringify({ portraitBefore, portraitAfter, portRatioBefore, portRatioAfter })}`
  )
  const shotHandlesImage = await saveShot('ux-polish-image-handles.png')

  // 6. Remove Selected Image on about-foreground-portrait -> clean removal (zero broken icons, zero leftover outline/data)
  await evaluate(`document.querySelector('[data-property-key="media.remove"] button').click()`)
  await waitFor(`!document.querySelector('img.about-foreground-portrait')`)
  await settle(150)
  const afterRemove = await evaluate(`(()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const brokenImgs=[...document.querySelectorAll('img')].filter(img=>img.complete && img.naturalWidth===0).map(img=>({alt:img.alt,src:img.currentSrc}));
    return {
      portraitImgCount: document.querySelectorAll('img.about-foreground-portrait').length,
      portraitTargetCount: document.querySelectorAll('[data-editor-object-id="about-foreground-portrait"]').length,
      selectedOutlines: document.querySelectorAll('.editor-preview-selected').length,
      resizeHandles: document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length,
      selectedObjectId: editor.selectedObjectId,
      brokenImgs,
      hasAssignment: editor.draftSnapshot.media.assignments.some(a=>a.entityId==='about-foreground-portrait'),
      layoutEntry: editor.draftSnapshot.layout['about-foreground-portrait'],
      styleEntry: editor.draftSnapshot.media.styles['about-foreground-portrait'],
      bgEntry: editor.draftSnapshot.backgrounds['about-foreground-portrait']
    };
  })()`)
  assert(
    afterRemove.portraitImgCount === 0 &&
      afterRemove.portraitTargetCount === 0 &&
      afterRemove.selectedOutlines === 0 &&
      afterRemove.resizeHandles === 0 &&
      !afterRemove.selectedObjectId &&
      afterRemove.brokenImgs.length === 0 &&
      !afterRemove.hasAssignment &&
      afterRemove.layoutEntry === undefined &&
      afterRemove.styleEntry === undefined &&
      afterRemove.bgEntry === undefined,
    `Remove Selected Image left stale DOM or snapshot state: ${JSON.stringify(afterRemove)}`
  )
  const shotAfterRemove = await saveShot('ux-polish-image-removed.png')

  // 7. Bounding & non-destructive legacy outline sanitization on Save Draft
  await selectEntityInEditor('portfolio-profile-media')
  const outlineClamp = await evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const toggle=document.querySelector('[data-property-key="media.outlineEnabled"] input[type="checkbox"]');
    if(!toggle.checked){toggle.click();await tick();}
    const thickness=document.querySelector('[data-property-key="media.outlineWidth"] input[type="number"]');
    thickness.value='';
    thickness.dispatchEvent(new Event('input',{bubbles:true}));
    await tick();
    const emptyMidTypeDom = thickness.value;
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const midTypeSnapVal = editor.draftSnapshot.media.styles['portfolio-profile-media']?.outlineWidth ?? 1;
    thickness.dispatchEvent(new Event('blur'));
    await tick();
    const restoredOnBlur = thickness.value;
    thickness.value='226.95';
    thickness.dispatchEvent(new Event('input',{bubbles:true}));
    await tick();
    return {
      emptyMidTypeDom,
      midTypeSnapVal,
      restoredOnBlur,
      minAttr: thickness.getAttribute('min'),
      maxAttr: thickness.getAttribute('max'),
      domVal: thickness.value,
      snapVal: editor.draftSnapshot.media.styles['portfolio-profile-media']?.outlineWidth ?? null
    };
  })()`)
  assert(
    outlineClamp.emptyMidTypeDom === '' && outlineClamp.midTypeSnapVal === 1 && Number(outlineClamp.restoredOnBlur) === 1
      && outlineClamp.minAttr === '0' && outlineClamp.maxAttr === '64' && Number(outlineClamp.domVal) === 64 && outlineClamp.snapVal === 64,
    `media.outlineWidth failed empty-edit/blur or max-64 clamping: ${JSON.stringify(outlineClamp)}`
  )

  const legacySaveBoundary = await evaluate(`(async()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const model=await import('/src/editor/editorSnapshot.ts');
    const badSnap=JSON.parse(JSON.stringify(editor.draftSnapshot));
    badSnap.media.styles['about-frame-main']={...badSnap.media.styles['about-frame-main'],objectFit:'contain',aspectRatioLocked:true,outlineEnabled:true,outlineWidth:226.95};
    const strictStillRejects=!model.validateEditorSnapshot(badSnap).valid;
    editor.setProperties('about-frame-main',[
      {propertyPath:'media.styles.about-frame-main.objectFit',nextValue:'contain'},
      {propertyPath:'media.styles.about-frame-main.aspectRatioLocked',nextValue:true},
      {propertyPath:'media.styles.about-frame-main.outlineEnabled',nextValue:true},
      {propertyPath:'media.styles.about-frame-main.outlineWidth',nextValue:226.95}
    ],{interaction:'legacy-invalid-outline-seed'},'SET_PROPERTY');
    return { strictStillRejects };
  })()`)
  assert(legacySaveBoundary.strictStillRejects, 'Trust boundary validateEditorSnapshot unexpectedly allowed outlineWidth > 64')

  // 8. Reload browser cleanly so real sessionStorage backup containing legacy 226.95 heals on initializeEditor, shows Unsaved Changes, preserves edits, and saves cleanly
  await wait(120)
  await evaluate(`window.__preReload = true`)
  await send('Page.reload', { ignoreCache: false })
  await waitFor(`!window.__preReload && Boolean(document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia)`)
  await evaluate(`(async()=>{const auth=(await import('/src/stores/auth.ts')).useAuthStore();auth.$patch({isAdmin:true,isInitialized:true,isLoading:false});await (await import('/src/router/index.ts')).default.push('/admin/edit');return true})()`)
  await waitFor(`Boolean(document.querySelector('.edit-page [data-editor-object-id="about"]'))`)
  await settle(200)
  const reloadHealState = await evaluate(`(()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return {
      statusText: document.querySelector('.editor-save-status')?.textContent?.trim() ?? '',
      frameStyle: JSON.parse(JSON.stringify(editor.draftSnapshot.media.styles['about-frame-main'] ?? null)),
      aboutText: editor.draftSnapshot.content.about.title
    };
  })()`)
  assert(
    reloadHealState.statusText === 'Unsaved Changes'
      && reloadHealState.aboutText?.includes('UX')
      && reloadHealState.frameStyle?.objectFit === 'contain'
      && reloadHealState.frameStyle?.aspectRatioLocked === true
      && reloadHealState.frameStyle?.outlineEnabled === false
      && reloadHealState.frameStyle?.outlineWidth === 1,
    `Reload healing from sessionStorage failed: ${JSON.stringify(reloadHealState)}`
  )
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)

  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'editor-ux-polish-runtime',
    afterDirectType,
    afterTextDrag,
    weightInkAudit,
    buttonAudit,
    certHandles,
    frameResize: { before: { w: frameBefore.width, h: frameBefore.height }, after: { w: frameAfter.width, h: frameAfter.height } },
    portraitResize: { before: { w: portraitBefore.width, h: portraitBefore.height }, after: { w: portraitAfter.width, h: portraitAfter.height } },
    afterRemove,
    screenshots: { shotFrameInspector, shotHandlesFrame, shotHandlesImage, shotAfterRemove }
  }, null, 2))
} finally {
  socket?.close()
  stopChildren()
  await wait(250)
  await rm(profilePath, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(() => {})
}
