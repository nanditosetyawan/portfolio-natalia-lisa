import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = 5205
const debugPort = 9365
const baseUrl = `http://127.0.0.1:${port}`
const shotDir = path.join(os.tmpdir(), 'portfolio-req202-shots')

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean)

const assert = (cond, msg) => {
  if (!cond) throw new Error(`Request #202 runtime failure: ${msg}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const waitForHttp = async (url, timeoutMs = 20_000) => {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch { /* retry */ }
    await wait(200)
  }
  throw new Error(`Timed out waiting for ${url}`)
}

const chromePath = chromeCandidates.find((c) => existsSync(c))
assert(chromePath, 'No Chromium browser found. Set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(os.tmpdir(), 'portfolio-req202-'))
await mkdir(shotDir, { recursive: true })
const vite = spawn(process.execPath, [path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  cwd: projectRoot,
  env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_ENABLE_LOCAL_ADMIN_FALLBACK: 'true' },
  stdio: ['ignore', 'pipe', 'pipe']
})
let chrome
let ws

try {
  await waitForHttp(baseUrl)
  chrome = spawn(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profilePath}`,
    '--window-size=1440,900',
    `${baseUrl}/#/admin/edit`
  ], { stdio: ['ignore', 'pipe', 'pipe'] })
  await waitForHttp(`http://127.0.0.1:${debugPort}/json/list`)

  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  const page = targets.find((t) => t.type === 'page' && t.url.includes(`127.0.0.1:${port}`))
  assert(page?.webSocketDebuggerUrl, 'No page target found')

  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })

  let msgId = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const data = JSON.parse(event.data)
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id)
      pending.delete(data.id)
      if (data.error) reject(new Error(data.error.message))
      else resolve(data.result)
    }
  })

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++msgId
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text)
    return res.result?.value
  }
  const waitFor = async (expr, timeoutMs = 15_000) => {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      if (await evaluate(expr)) return
      await wait(60)
    }
    throw new Error(`Timed out waiting for: ${expr}`)
  }
  const settle = async (ms = 140) => {
    await evaluate(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`)
    await wait(ms)
  }
  const saveShot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    const out = path.join(shotDir, name)
    await writeFile(out, Buffer.from(data, 'base64'))
    return out
  }
  const setFileInput = async (selector, filePath) => {
    const { root } = await send('DOM.getDocument', { depth: -1, pierce: true })
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
    assert(nodeId, `Missing file input: ${selector}`)
    await send('DOM.setFileInputFiles', { nodeId, files: [filePath] })
  }

  await send('Page.enable')
  await send('DOM.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__)`)

  await evaluate(`(async()=>{
    const auth=await import('/src/stores/auth.ts');
    const router=(await import('/src/router/index.ts')).default;
    auth.useAuthStore().$patch({isAdmin:true,isInitialized:true,isLoading:false});
    await router.push({name:'admin-edit',query:{draft:'new'}});
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('.edit-page') && !document.querySelector('.editor-recovery') && document.querySelectorAll('[data-editor-object-id]').length > 25)`)
  await settle(220)

  const selectEntity = async (entityId) => {
    const ok = await evaluate(`(async()=>{
      const pinia=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
      const editor=pinia._s.get('editor');
      const obj=editor.objects.find(o=>o.id===${JSON.stringify(entityId)});
      if(!obj) throw new Error('Entity not registered: ' + ${JSON.stringify(entityId)});
      const section=document.querySelector('#section-select');
      if(section.value!==obj.section){
        section.value=obj.section;
        section.dispatchEvent(new Event('change',{bubbles:true}));
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      }
      const entity=document.querySelector('#entity-select');
      entity.value=obj.id;
      entity.dispatchEvent(new Event('change',{bubbles:true}));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return editor.selectedObjectId===${JSON.stringify(entityId)};
    })()`)
    assert(ok, `Could not select ${entityId}`)
    await settle(160)
  }

  const ensureCategoryOpen = async (cat) => {
    await evaluate(`(async()=>{
      const btn=document.querySelector('[data-property-category="'+${JSON.stringify(cat)}+'"] .accordion-toggle');
      if(btn && btn.getAttribute('aria-expanded')!=='true') btn.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    await settle(220)
  }

  const setInput = async (key, val) => {
    await evaluate(`(()=>{
      const input=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"] input');
      if(!input) throw new Error('Input not found: ' + ${JSON.stringify(key)});
      input.value=${JSON.stringify(String(val))};
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      return true;
    })()`)
    await settle(120)
  }

  const setSelect = async (key, val) => {
    await evaluate(`(()=>{
      const sel=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"] select');
      if(!sel) throw new Error('Select not found: ' + ${JSON.stringify(key)});
      sel.value=${JSON.stringify(String(val))};
      sel.dispatchEvent(new Event('change',{bubbles:true}));
      return true;
    })()`)
    await settle(120)
  }

  const clickSegment = async (key, labelText) => {
    await evaluate(`(()=>{
      const btns=[...document.querySelectorAll('[data-property-key="'+${JSON.stringify(key)}+'"] button')];
      const btn=btns.find(b=>b.textContent.trim()===${JSON.stringify(labelText)});
      if(!btn) throw new Error('Segment not found: ' + ${JSON.stringify(key)} + '/' + ${JSON.stringify(labelText)});
      btn.click();
      return true;
    })()`)
    await settle(120)
  }

  const setColor = async (key, hex) => {
    await evaluate(`(async()=>{
      const root=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"]');
      if(!root) throw new Error('Color field not found: ' + ${JSON.stringify(key)});
      const trigger=root.querySelector('.color-summary');
      trigger?.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const input=root.querySelector('.color-popover .picker-head label input') || document.querySelector('.color-popover .picker-head label input');
      if(!input) throw new Error('Color hex input not found: ' + ${JSON.stringify(key)});
      input.value=${JSON.stringify(hex)};
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      trigger?.click();
      return true;
    })()`)
    await settle(130)
  }

  const setToggleColor = async (key, hex) => {
    await evaluate(`(async()=>{
      const root=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"]');
      if(!root) throw new Error('Toggle-color field not found: ' + ${JSON.stringify(key)});
      const cb=root.querySelector('input[type="checkbox"]');
      if(cb && !cb.checked) { cb.click(); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); }
      const trigger=root.querySelector('.color-summary');
      trigger?.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const input=root.querySelector('.color-popover .picker-head label input') || document.querySelector('.color-popover .picker-head label input');
      if(!input) throw new Error('Toggle-color hex input not found: ' + ${JSON.stringify(key)});
      input.value=${JSON.stringify(hex)};
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      trigger?.click();
      return true;
    })()`)
    await settle(130)
  }

  const enableShadow = async (key) => {
    await evaluate(`(async()=>{
      const root=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"]');
      if(!root) throw new Error('Shadow control not found: ' + ${JSON.stringify(key)});
      const cb=root.querySelector('input[type="checkbox"]');
      if(cb && !cb.checked) cb.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    await settle(140)
  }

  const dragPointer = async (fromX, fromY, toX, toY, steps = 8) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fromX, y: fromY, button: 'left', buttons: 1, clickCount: 1 })
    for (let s = 1; s <= steps; s += 1) {
      const mx = Math.round(fromX + ((toX - fromX) * s) / steps)
      const my = Math.round(fromY + ((toY - fromY) * s) / steps)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mx, y: my, button: 'left', buttons: 1 })
      await wait(16)
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: toX, y: toY, button: 'left', buttons: 0, clickCount: 1 })
    await settle(180)
  }

  const webpFixture = path.join(projectRoot, 'public', 'social-preview.webp')
  assert(existsSync(webpFixture), 'Missing public/social-preview.webp')

  // 1. Bottom rotate handle on rotatable Text (portfolio-hero) + 2-way sync with left panel + Undo
  await selectEntity('portfolio-hero')
  await ensureCategoryOpen('font')
  const heroOverlay = await evaluate(`(async()=>{
    const el=document.querySelector('[data-editor-object-id="portfolio-hero"]');
    el.scrollIntoView({block:'center',inline:'center'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const handle=document.querySelector('.editor-resize-overlay [data-rotate-handle="true"]');
    const r=handle?.getBoundingClientRect();
    const box=el.getBoundingClientRect();
    return {
      hasRotate: Boolean(handle),
      resizeCount: document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length,
      handleCenter: r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null,
      belowBottom: Boolean(r && r.top >= box.bottom - 2)
    };
  })()`)
  assert(heroOverlay.hasRotate && heroOverlay.resizeCount === 0 && heroOverlay.belowBottom, `Hero rotate handle invalid: ${JSON.stringify(heroOverlay)}`)

  // Drag rotate handle to the left (rotates element clockwise -> positive angle)
  await dragPointer(heroOverlay.handleCenter.x, heroOverlay.handleCenter.y, heroOverlay.handleCenter.x - 95, heroOverlay.handleCenter.y - 30)
  const heroAfterHandleRotate = await evaluate(`(()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const panelVal=document.querySelector('[data-property-key="font.rotate"] input')?.value;
    const domRot=getComputedStyle(document.querySelector('[data-editor-object-id="portfolio-hero"]')).rotate;
    return { snapRot: editor.draftSnapshot.layout['portfolio-hero']?.rotation, panelVal: Number(panelVal), domRot };
  })()`)
  assert(
    typeof heroAfterHandleRotate.snapRot === 'number'
    && heroAfterHandleRotate.snapRot !== 0
    && heroAfterHandleRotate.panelVal === heroAfterHandleRotate.snapRot
    && heroAfterHandleRotate.domRot === `${heroAfterHandleRotate.snapRot}deg`,
    `Bottom rotate handle did not sync with left panel: ${JSON.stringify(heroAfterHandleRotate)}`
  )
  // Verify Undo reverts handle rotation cleanly, then set clean -8deg via left panel and verify overlay follows
  await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').undo()`)
  await settle(120)
  const heroAfterUndo = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.layout['portfolio-hero']?.rotation ?? 0`)
  assert(heroAfterUndo === 0, `Undo did not revert handle rotation: ${heroAfterUndo}`)
  await setInput('font.rotate', -8)
  const heroOverlaySynced = await evaluate(`document.querySelector('.editor-resize-overlay')?.style.transform ?? ''`)
  assert(heroOverlaySynced.includes('-8deg'), `Overlay did not sync with left panel Rotate: ${heroOverlaySynced}`)

  // 2. SHS section: shs-frame-back media picker (NO OS file input!) + frame color/hover/shadow/rotate + SHS badge + SHS 4 independent children
  await selectEntity('shs-frame-back')
  await ensureCategoryOpen('media')
  const shsFrameControls = await evaluate(`({
    hasFileInputInPanel: Boolean(document.querySelector('[data-property-category="media"] input[type="file"]')),
    hasSlotChooseBtn: Boolean(document.querySelector('[data-property-key="media.slotUpload"] button')),
    hasFrameColor: Boolean(document.querySelector('[data-property-key="frame.color"]')),
    hasFrameHover: Boolean(document.querySelector('[data-property-key="frame.hover"]')),
    hasFrameShadow: Boolean(document.querySelector('[data-property-key="frame.shadow"]')),
    hasRotateInput: Boolean(document.querySelector('[data-property-key="media.rotate"]')),
    hasRotateHandle: Boolean(document.querySelector('[data-rotate-handle="true"]')),
    resizeHandles: document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length
  })`)
  assert(
    !shsFrameControls.hasFileInputInPanel
    && shsFrameControls.hasSlotChooseBtn
    && shsFrameControls.hasFrameColor
    && shsFrameControls.hasFrameHover
    && shsFrameControls.hasFrameShadow
    && shsFrameControls.hasRotateInput
    && shsFrameControls.hasRotateHandle
    && shsFrameControls.resizeHandles === 4,
    `SHS photo frame controls incomplete: ${JSON.stringify(shsFrameControls)}`
  )

  // Open picker from SHS frame -> upload via '+' card -> verify Library-only -> pick built-in primary asset so Guest loads cleanly
  const libBefore = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length`)
  await evaluate(`document.querySelector('[data-property-key="media.slotUpload"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-upload-card="true"] input[type="file"]'))`)
  await setFileInput('.asset-picker [data-asset-upload-card="true"] input[type="file"]', webpFixture)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length === ${libBefore + 1}`)
  const shsFrameBeforeApply = await evaluate(`Boolean(document.querySelector('[data-photo-area-id="shs-frame-back"] img.photo-area-image'))`)
  assert(!shsFrameBeforeApply, 'Uploading inside picker must NOT auto-insert into frame before user clicks Use Image')
  await evaluate(`document.querySelector('.asset-picker [data-asset-card-id="media-profile-primary"]').click()`)
  await settle(80)
  await evaluate(`document.querySelector('.asset-picker footer button.primary').click()`)
  await waitFor(`!document.querySelector('.asset-picker') && Boolean(document.querySelector('[data-photo-area-id="shs-frame-back"] img.photo-area-image'))`)

  // Apply Frame color, Frame hover color, Frame shadow, and Rotate on shs-frame-back
  await setColor('frame.color', '#f4d35e')
  await setToggleColor('frame.hover', '#ee964b')
  await enableShadow('frame.shadow')
  await setInput('media.rotate', 9)

  const shsFrameStyled = await evaluate(`(()=>{
    const back=document.querySelector('[data-photo-area-id="shs-frame-back"]');
    const front=document.querySelector('[data-photo-area-id="shs-frame-front"]');
    const csBack=getComputedStyle(back);
    const csFront=getComputedStyle(front);
    return {
      backBg: csBack.backgroundColor,
      frontBg: csFront.backgroundColor,
      backHoverClass: back.classList.contains('snapshot-runtime-frame-hover'),
      backHoverVar: back.style.getPropertyValue('--snapshot-runtime-frame-hover-bg').trim(),
      backShadow: csBack.boxShadow,
      backRotate: csBack.rotate,
      frontHasImg: Boolean(front.querySelector('img.photo-area-image'))
    };
  })()`)
  assert(
    shsFrameStyled.backBg === 'rgb(244, 211, 94)'
    && shsFrameStyled.frontBg !== 'rgb(244, 211, 94)'
    && shsFrameStyled.backHoverClass
    && shsFrameStyled.backHoverVar.toLowerCase() === '#ee964b'
    && shsFrameStyled.backShadow !== 'none'
    && shsFrameStyled.backRotate === '9deg'
    && !shsFrameStyled.frontHasImg,
    `SHS frame styling or isolation failed: ${JSON.stringify(shsFrameStyled)}`
  )

  // SHS badge (single, no duplicate!) + full controls
  const shsBadgeCount = await evaluate(`document.querySelectorAll('.shs-deco-text').length`)
  assert(shsBadgeCount === 1, `Duplicate .shs-deco-text found: ${shsBadgeCount}`)
  await selectEntity('shs-deco-badge')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#2a9d8f')
  await setInput('font.size', 76)
  await clickSegment('font.style', 'Italic')
  await enableShadow('font.shadow')
  await setInput('font.positionX', 26)
  await setInput('font.positionY', -14)
  await setInput('font.rotate', 11)
  await ensureCategoryOpen('interaction')
  await setToggleColor('font.hover', '#e76f51')

  // SHS 4 independent children + 1 shared drag group (shs-1)
  await selectEntity('shs-1-label')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#264653')
  await setInput('font.size', 22)

  await selectEntity('shs-1-school')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#9b2226')
  await clickSegment('font.style', 'Italic')

  await selectEntity('shs-1-period')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#bb3e03')
  await setInput('font.size', 20)

  await selectEntity('shs-1-description')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#344e41')
  await setInput('font.size', 17)

  const shsRotateOnGroup = await evaluate(`({
    hasRotateOnChild: Boolean(document.querySelector('[data-rotate-handle="true"]')),
    hasRotateInput: Boolean(document.querySelector('[data-property-key="font.rotate"] input'))
  })`)
  assert(shsRotateOnGroup.hasRotateOnChild && shsRotateOnGroup.hasRotateInput, `SHS grouped child should expose group rotate handle & input: ${JSON.stringify(shsRotateOnGroup)}`)

  await selectEntity('shs-frame-back')
  await evaluate(`document.querySelector('#shs-section')?.scrollIntoView({block:'center'})`)
  await settle(160)
  const shsOverlayDebug = await evaluate(`(()=>{
    const stage=document.querySelector('.preview-stage');
    const frame=document.querySelector('[data-photo-area-id="shs-frame-back"]');
    const ov=document.querySelector('.editor-resize-overlay');
    return {
      stageTop: stage?.getBoundingClientRect().top,
      frameRect: frame?.getBoundingClientRect().toJSON(),
      ovRect: ov?.getBoundingClientRect().toJSON()
    };
  })()`)
  assert(
    Math.abs(shsOverlayDebug.ovRect.top - shsOverlayDebug.frameRect.top) <= 2
    && Math.abs(shsOverlayDebug.ovRect.left - shsOverlayDebug.frameRect.left) <= 2,
    `SHS frame resize/rotate overlay drifted from frame! ${JSON.stringify(shsOverlayDebug)}`
  )
  const shsShot = await saveShot('shs-frame-rotate-verified.png')

  // 3. Experience section:
  //    (a) Decoupled drag: dragging klinik-1 text MUST NOT move experience-frame-klinik-1, and vice versa!
  //    (b) Frame controls (color, hover, shadow, rotate) work independently on experience-frame-klinik-1 vs klinik-2!
  //    (c) Admin Edit renders natural stacked flow (overflow: visible, no sticky clipping/lag)
  const expModeAudit = await evaluate(`(()=>{
    const sec=document.querySelector('#experience');
    const vp=sec?.querySelector('.exp-sticky-viewport');
    const cards=[...sec.querySelectorAll('.exp-card')];
    return {
      isEditorPreview: sec?.classList.contains('is-editor-preview'),
      vpOverflow: vp ? getComputedStyle(vp).overflow : '',
      cardCount: cards.length,
      cardPositions: cards.map(c=>getComputedStyle(c).position)
    };
  })()`)
  assert(
    expModeAudit.isEditorPreview
    && expModeAudit.vpOverflow === 'visible'
    && expModeAudit.cardCount === 4
    && expModeAudit.cardPositions.every((p) => p === 'relative'),
    `Experience Admin Edit layout should be natural stacked flow without sticky clipping: ${JSON.stringify(expModeAudit)}`
  )

  const expDragBefore = await evaluate(`(async()=>{
    const txt=document.querySelector('[data-entity-id="klinik-1"]');
    const frame=document.querySelector('[data-photo-area-id="experience-frame-klinik-1"]');
    txt.scrollIntoView({block:'center',inline:'center'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const rt=txt.getBoundingClientRect();
    const rf=frame.getBoundingClientRect();
    return {
      txtRect: { x: rt.x, y: rt.y, cx: Math.round(rt.left + rt.width / 2), cy: Math.round(rt.top + rt.height / 2) },
      frameRect: { x: rf.x, y: rf.y, cx: Math.round(rf.left + rf.width / 2), cy: Math.round(rf.top + rf.height / 2) }
    };
  })()`)

  // Drag klinik-1 text block ONLY
  await dragPointer(expDragBefore.txtRect.cx, expDragBefore.txtRect.cy, expDragBefore.txtRect.cx + 42, expDragBefore.txtRect.cy + 28)
  const expAfterTextDrag = await evaluate(`(()=>{
    const txt=document.querySelector('[data-entity-id="klinik-1"]').getBoundingClientRect();
    const frame=document.querySelector('[data-photo-area-id="experience-frame-klinik-1"]').getBoundingClientRect();
    const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return {
      txtDx: txt.x - ${expDragBefore.txtRect.x},
      txtDy: txt.y - ${expDragBefore.txtRect.y},
      frameDx: frame.x - ${expDragBefore.frameRect.x},
      frameDy: frame.y - ${expDragBefore.frameRect.y},
      txtLayout: ed.draftSnapshot.layout['klinik-1'] ?? null,
      frameLayout: ed.draftSnapshot.layout['experience-frame-klinik-1'] ?? null
    };
  })()`)
  assert(
    expAfterTextDrag.txtDx > 20
    && expAfterTextDrag.txtDy > 10
    && Math.abs(expAfterTextDrag.frameDx) < 1
    && Math.abs(expAfterTextDrag.frameDy) < 1,
    `Dragging Experience text moved its photo frame! ${JSON.stringify(expAfterTextDrag)}`
  )

  // Drag experience-frame-klinik-1 ONLY -> text must stay still!
  await dragPointer(expDragBefore.frameRect.cx, expDragBefore.frameRect.cy, expDragBefore.frameRect.cx - 38, expDragBefore.frameRect.cy - 22)
  const expAfterFrameDrag = await evaluate(`(()=>{
    const txt=document.querySelector('[data-entity-id="klinik-1"]').getBoundingClientRect();
    const frame=document.querySelector('[data-photo-area-id="experience-frame-klinik-1"]').getBoundingClientRect();
    return {
      txtAfterFrameDx: txt.x - (${expDragBefore.txtRect.x} + ${expAfterTextDrag.txtDx}),
      frameDx: frame.x - ${expDragBefore.frameRect.x},
      frameDy: frame.y - ${expDragBefore.frameRect.y}
    };
  })()`)
  assert(
    Math.abs(expAfterFrameDrag.txtAfterFrameDx) < 1
    && expAfterFrameDrag.frameDx < -15
    && expAfterFrameDrag.frameDy < -10,
    `Dragging Experience frame moved text or failed to move frame! ${JSON.stringify(expAfterFrameDrag)}`
  )

  // Style experience-frame-klinik-1 (color, hover, shadow, rotate) and verify klinik-2 frame stays independent!
  await selectEntity('experience-frame-klinik-1')
  await ensureCategoryOpen('media')
  await setColor('frame.color', '#e9c46a')
  await setToggleColor('frame.hover', '#f4a261')
  await enableShadow('frame.shadow')
  await setInput('media.rotate', -10)

  // Also test independent Experience text styling on klinik-1-title
  await selectEntity('klinik-1-title')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#1d3557')
  await clickSegment('font.style', 'Italic')

  // Verify hovered color (#f4a261) while pointer is still over frame, then move pointer away and verify base color (#e9c46a)!
  const f1HoveredBg = await evaluate(`getComputedStyle(document.querySelector('[data-photo-area-id="experience-frame-klinik-1"]')).backgroundColor`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5, button: 'none', buttons: 0 })
  await settle(240)

  const expIsolation = await evaluate(`(()=>{
    const f1=getComputedStyle(document.querySelector('[data-photo-area-id="experience-frame-klinik-1"]'));
    const f2=getComputedStyle(document.querySelector('[data-photo-area-id="experience-frame-klinik-2"]'));
    const t1=getComputedStyle(document.querySelector('[data-entity-id="klinik-1-title"]'));
    const t2=getComputedStyle(document.querySelector('[data-entity-id="klinik-2-title"]'));
    return {
      f1HoveredBg: ${JSON.stringify(f1HoveredBg)},
      f1Bg: f1.backgroundColor, f2Bg: f2.backgroundColor, f1Rotate: f1.rotate,
      t1Color: t1.color, t1Style: t1.fontStyle, t2Color: t2.color, t2Style: t2.fontStyle
    };
  })()`)
  assert(
    expIsolation.f1HoveredBg === 'rgb(244, 162, 97)'
    && expIsolation.f1Bg === 'rgb(233, 196, 106)'
    && expIsolation.f2Bg !== 'rgb(233, 196, 106)'
    && expIsolation.f1Rotate === '-10deg'
    && expIsolation.t1Color === 'rgb(29, 53, 87)'
    && expIsolation.t1Style === 'italic'
    && expIsolation.t2Color !== 'rgb(29, 53, 87)'
    && expIsolation.t2Style !== 'italic',
    `Experience frame/text independence failed: ${JSON.stringify(expIsolation)}`
  )

  await selectEntity('experience-frame-klinik-1')
  await evaluate(`document.querySelector('[data-photo-area-id="experience-frame-klinik-1"]')?.scrollIntoView({block:'center'})`)
  await settle(160)
  const expShot = await saveShot('experience-decoupled-verified.png')

  // 4. Certificate section:
  //    (a) Thumbnail uses Media Picker (NO OS file input!)
  //    (b) Date, Title, Description of cert-a style independently without affecting cert-b!
  //    (c) cert-a card stays draggable-only (0 resize handles, 0 rotate handle)
  await selectEntity('cert-a-thumbnail')
  await ensureCategoryOpen('media')
  const certThumbControls = await evaluate(`({
    hasFileInputInPanel: Boolean(document.querySelector('[data-property-category="media"] input[type="file"]')),
    hasChooseBtn: Boolean(document.querySelector('[data-property-key="media.slotUpload"] button'))
  })`)
  assert(!certThumbControls.hasFileInputInPanel && certThumbControls.hasChooseBtn, `Certificate thumbnail still uses OS file input: ${JSON.stringify(certThumbControls)}`)
  await evaluate(`document.querySelector('[data-property-key="media.slotUpload"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-upload-card="true"]'))`)
  await evaluate(`document.querySelector('.asset-picker [data-asset-card-id="media-profile-primary"]').click()`)
  await settle(80)
  await evaluate(`document.querySelector('.asset-picker footer button.primary').click()`)
  await waitFor(`!document.querySelector('.asset-picker') && Boolean(document.querySelector('[data-photo-area-id="cert-a-thumbnail"] img.photo-area-image'))`)

  await selectEntity('cert-a-date')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#005f73')
  await setInput('font.size', 19)
  await clickSegment('font.style', 'Italic')

  await selectEntity('cert-a-title')
  await ensureCategoryOpen('font')
  await setSelect('font.family', "Georgia, 'Times New Roman', serif")
  await setInput('font.size', 28)
  await setColor('font.color', '#6b2d5c')
  await clickSegment('font.style', 'Italic')

  await selectEntity('cert-a-description')
  await ensureCategoryOpen('font')
  await setInput('font.size', 18)
  await setColor('font.color', '#2d6a4f')

  await selectEntity('cert-a')
  const certAudit = await evaluate(`(()=>{
    const aDate=getComputedStyle(document.querySelector('[data-entity-id="cert-a-date"]'));
    const bDate=getComputedStyle(document.querySelector('[data-entity-id="cert-b-date"]'));
    const aTitle=getComputedStyle(document.querySelector('[data-entity-id="cert-a-title"]'));
    const bTitle=getComputedStyle(document.querySelector('[data-entity-id="cert-b-title"]'));
    const aDesc=getComputedStyle(document.querySelector('[data-entity-id="cert-a-description"]'));
    const bDesc=getComputedStyle(document.querySelector('[data-entity-id="cert-b-description"]'));
    return {
      aDateColor: aDate.color, aDateSize: aDate.fontSize, aDateStyle: aDate.fontStyle, bDateColor: bDate.color,
      aTitleFont: aTitle.fontFamily, aTitleSize: aTitle.fontSize, aTitleColor: aTitle.color, aTitleStyle: aTitle.fontStyle, bTitleColor: bTitle.color,
      aDescSize: aDesc.fontSize, aDescColor: aDesc.color, bDescColor: bDesc.color,
      certCardResizeHandles: document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length,
      certCardRotateHandles: document.querySelectorAll('.editor-resize-overlay [data-rotate-handle]').length
    };
  })()`)
  assert(
    certAudit.aDateColor === 'rgb(0, 95, 115)'
    && certAudit.aDateSize === '19px'
    && certAudit.aDateStyle === 'italic'
    && certAudit.bDateColor !== 'rgb(0, 95, 115)'
    && certAudit.aTitleSize === '28px'
    && certAudit.aTitleColor === 'rgb(107, 45, 92)'
    && certAudit.aTitleStyle === 'italic'
    && certAudit.bTitleColor !== 'rgb(107, 45, 92)'
    && certAudit.aDescSize === '18px'
    && certAudit.aDescColor === 'rgb(45, 106, 79)'
    && certAudit.bDescColor !== 'rgb(45, 106, 79)'
    && certAudit.certCardResizeHandles === 0
    && certAudit.certCardRotateHandles === 0,
    `Certificate independent typography or card handle rules failed: ${JSON.stringify(certAudit)}`
  )

  await evaluate(`document.querySelector('#certificate')?.scrollIntoView({block:'center'})`)
  await settle(160)
  const certShot = await saveShot('certificate-independent-verified.png')

  // 5. Save Draft -> Publish -> Verify ALL edits persist cleanly on Guest Home + Experience Guest scroll smoothness
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim() === 'Saved'`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-confirm'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`!document.querySelector('.publish-confirm') && !document.querySelector('.tbar-publish')?.disabled || document.querySelector('.save-status')?.textContent?.includes('Published')`, 15_000).catch(() => {})
  await settle(300)

  await evaluate(`location.hash = '#/'`)
  await waitFor(`Boolean(document.querySelector('.guest-home') && !document.querySelector('.edit-page'))`)
  await settle(350)

  const guestAudit = await evaluate(`(async()=>{
    const hero=getComputedStyle(document.querySelector('h1[data-entity-id="portfolio-hero"]'));
    const shsBack=document.querySelector('[data-photo-area-id="shs-frame-back"]');
    const shsBackCs=getComputedStyle(shsBack);
    const shsBadge=getComputedStyle(document.querySelector('[data-entity-id="shs-deco-badge"]'));
    const shsSchool=getComputedStyle(document.querySelector('[data-entity-id="shs-1-school"]'));
    const expFrame1=document.querySelector('[data-photo-area-id="experience-frame-klinik-1"]');
    const expFrame1Cs=getComputedStyle(expFrame1);
    const expFrame2Cs=getComputedStyle(document.querySelector('[data-photo-area-id="experience-frame-klinik-2"]'));
    const expTitle1=getComputedStyle(document.querySelector('[data-entity-id="klinik-1-title"]'));
    const expText1=getComputedStyle(document.querySelector('[data-entity-id="klinik-1"]'));
    const certATitle=getComputedStyle(document.querySelector('[data-entity-id="cert-a-title"]'));
    const certBTitle=getComputedStyle(document.querySelector('[data-entity-id="cert-b-title"]'));
    const certADate=getComputedStyle(document.querySelector('[data-entity-id="cert-a-date"]'));

    // Test Guest Experience scroll updates cards via direct DOM translate3d cleanly
    const expSec=document.querySelector('#experience');
    const secTop=expSec.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, secTop + Math.round(window.innerHeight * 0.5));
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const card0Transform=expSec.querySelectorAll('.exp-card')[0]?.style.transform ?? '';
    const card1Transform=expSec.querySelectorAll('.exp-card')[1]?.style.transform ?? '';
    const stickyH=expSec.querySelector('.exp-sticky-viewport')?.getBoundingClientRect().height ?? 0;

    return {
      heroRotate: hero.rotate,
      shsBackBg: shsBackCs.backgroundColor,
      shsBackRotate: shsBackCs.rotate,
      shsBackHover: shsBack.classList.contains('snapshot-runtime-frame-hover'),
      shsBackShadow: shsBackCs.boxShadow,
      shsBadgeColor: shsBadge.color,
      shsBadgeRotate: shsBadge.rotate,
      shsSchoolColor: shsSchool.color,
      shsSchoolStyle: shsSchool.fontStyle,
      expFrame1Bg: expFrame1Cs.backgroundColor,
      expFrame2Bg: expFrame2Cs.backgroundColor,
      expFrame1Rotate: expFrame1Cs.rotate,
      expTitle1Color: expTitle1.color,
      expText1Translate: expText1.translate,
      certATitleSize: certATitle.fontSize,
      certATitleColor: certATitle.color,
      certBTitleColor: certBTitle.color,
      certADateColor: certADate.color,
      card0Transform,
      card1Transform,
      stickyMatchesViewport: Math.abs(stickyH - window.innerHeight) <= 2
    };
  })()`)

  assert(
    guestAudit.heroRotate === '-8deg'
    && guestAudit.shsBackBg === 'rgb(244, 211, 94)'
    && guestAudit.shsBackRotate === '9deg'
    && guestAudit.shsBackHover
    && guestAudit.shsBackShadow !== 'none'
    && guestAudit.shsBadgeColor === 'rgb(42, 157, 143)'
    && guestAudit.shsBadgeRotate === '11deg'
    && guestAudit.shsSchoolColor === 'rgb(155, 34, 38)'
    && guestAudit.shsSchoolStyle === 'italic'
    && guestAudit.expFrame1Bg === 'rgb(233, 196, 106)'
    && guestAudit.expFrame2Bg !== 'rgb(233, 196, 106)'
    && guestAudit.expFrame1Rotate === '-10deg'
    && guestAudit.expTitle1Color === 'rgb(29, 53, 87)'
    && guestAudit.expText1Translate !== 'none'
    && guestAudit.certATitleSize === '28px'
    && guestAudit.certATitleColor === 'rgb(107, 45, 92)'
    && guestAudit.certBTitleColor !== 'rgb(107, 45, 92)'
    && guestAudit.certADateColor === 'rgb(0, 95, 115)'
    && guestAudit.card0Transform.includes('translate3d')
    && guestAudit.card1Transform.includes('translate3d')
    && guestAudit.stickyMatchesViewport,
    `Guest Home verification failed: ${JSON.stringify(guestAudit)}`
  )

  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'frames-shs-exp-cert-rotate-runtime',
    heroAfterHandleRotate,
    shsOverlayDebug,
    shsFrameStyled,
    expModeAudit,
    expAfterTextDrag,
    expAfterFrameDrag,
    expIsolation,
    certAudit,
    guestAudit,
    shots: { shsShot, expShot, certShot }
  }, null, 2))
} finally {
  try { ws?.close() } catch {}
  try { chrome?.kill() } catch {}
  try { vite?.kill() } catch {}
  await wait(300)
  await rm(profilePath, { recursive: true, force: true }).catch(() => {})
}
