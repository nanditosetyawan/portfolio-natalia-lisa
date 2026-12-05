import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5204'
const cdpPort = 9364
const chromePath = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-edu-college-'))
const shotDir = process.env.EDU_SHOT_DIR || path.join(tmpdir(), 'portfolio-edu-college-shots')
const children = []
const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms))
const assert = (cond, msg) => {
  if (!cond) throw new Error(`Education/College/Media test failed: ${msg}`)
}

async function waitForHttp(url, timeout = 20_000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch { /* starting */ }
    await wait(100)
  }
  throw new Error(`Timed out waiting for ${url}`)
}

async function waitForJson(url, timeout = 20_000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try {
      const res = await fetch(url)
      if (res.ok) return await res.json()
    } catch { /* starting */ }
    await wait(100)
  }
  throw new Error(`Timed out waiting for ${url}`)
}

function launch(command, args, options = {}) {
  const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...options })
  children.push(child)
  return child
}

function stopChildren() {
  for (const child of children.reverse()) if (!child.killed) child.kill()
}
process.on('exit', stopChildren)
process.on('SIGINT', () => { stopChildren(); process.exit(130) })

let socket
try {
  await mkdir(shotDir, { recursive: true })
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5204', '--strictPort'], {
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
  while (!page && Date.now() - targetStarted < 15_000) {
    const targets = await waitForJson(`http://127.0.0.1:${cdpPort}/json`)
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5204'))
    if (!page) await wait(100)
  }
  if (!page) throw new Error('Browser target not found')

  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })

  let seq = 0
  const pending = new Map()
  const runtimeErrors = []
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data)
    if (msg.id && pending.has(msg.id)) {
      const req = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? req.reject(new Error(msg.error.message)) : req.resolve(msg.result)
    }
    if (msg.method === 'Runtime.exceptionThrown') runtimeErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') runtimeErrors.push(msg.params.entry.text)
  })

  const send = (method, params = {}) => {
    const id = ++seq
    socket.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
  }

  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text)
    return res.result.value
  }

  async function waitFor(expression, timeout = 20_000) {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (await evaluate(expression)) return
      await wait(80)
    }
    throw new Error(`Timed out waiting for: ${expression}`)
  }

  async function settle(ms = 140) {
    await evaluate(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`)
    await wait(ms)
  }

  async function setFileInput(selector, filePath) {
    const doc = await send('DOM.getDocument', { depth: -1 })
    const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector })
    assert(node.nodeId, `File input not found: ${selector}`)
    await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [filePath] })
  }

  async function selectEntity(entityId) {
    await evaluate(`(async()=>{
      const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
      const obj=editor.objects.find(o=>o.id===${JSON.stringify(entityId)});
      if(!obj) throw new Error('Entity not registered: ' + ${JSON.stringify(entityId)});
      editor.selectObject({entityId:obj.id,section:obj.section,kind:obj.kind,label:obj.label});
      const el=document.querySelector('[data-editor-object-id="'+CSS.escape(obj.id)+'"],[data-entity-id="'+CSS.escape(obj.id)+'"]');
      el?.scrollIntoView({block:'center'});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    await settle(160)
  }

  async function ensureCategoryOpen(categoryKey) {
    await evaluate(`(async()=>{
      const btn=document.querySelector('[data-property-category="'+${JSON.stringify(categoryKey)}+'"] .accordion-toggle');
      if(btn && btn.getAttribute('aria-expanded')!=='true') btn.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    await settle(260)
  }

  async function setNumberOrText(key, value) {
    await evaluate(`(()=>{
      const input=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"] input');
      if(!input) {
        const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
        const cats=[...document.querySelectorAll('[data-property-category]')].map(el=>el.dataset.propertyCategory+':'+el.querySelector('.accordion-toggle')?.getAttribute('aria-expanded'));
        const keys=[...document.querySelectorAll('[data-property-key]')].map(el=>el.dataset.propertyKey);
        throw new Error('Input not found: ' + ${JSON.stringify(key)} + ' selected=' + ed.selectedObjectId + ' caps=' + JSON.stringify(ed.selectedCapabilities) + ' cats=' + JSON.stringify(cats) + ' keys=' + JSON.stringify(keys));
      }
      input.value=${JSON.stringify(String(value))};
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      input.dispatchEvent(new Event('blur',{bubbles:true}));
      return true;
    })()`)
    await settle(120)
  }

  async function setSelect(key, value) {
    await evaluate(`(()=>{
      const select=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"] select');
      if(!select) throw new Error('Select not found: ' + ${JSON.stringify(key)});
      select.value=${JSON.stringify(String(value))};
      select.dispatchEvent(new Event('change',{bubbles:true}));
      return true;
    })()`)
    await settle(120)
  }

  async function clickSegment(key, labelText) {
    await evaluate(`(()=>{
      const btns=[...document.querySelectorAll('[data-property-key="'+${JSON.stringify(key)}+'"] button')];
      const btn=btns.find(b=>b.textContent.trim()===${JSON.stringify(labelText)});
      if(!btn) throw new Error('Segment button not found: ' + ${JSON.stringify(key)} + ' / ' + ${JSON.stringify(labelText)});
      btn.click();
      return true;
    })()`)
    await settle(120)
  }

  async function setColor(key, hex) {
    await evaluate(`(async()=>{
      const root=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"]');
      if(!root) throw new Error('Color control not found: ' + ${JSON.stringify(key)});
      const trigger=root.querySelector('.color-summary');
      if(trigger) trigger.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const input=root.querySelector('.color-popover .picker-head label input') || document.querySelector('.color-popover .picker-head label input');
      if(!input) throw new Error('Color input not found: ' + ${JSON.stringify(key)});
      input.value=${JSON.stringify(hex)};
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      if(trigger) trigger.click();
      return true;
    })()`)
    await settle(140)
  }

  async function setToggleColor(key, hex) {
    await evaluate(`(async()=>{
      const root=document.querySelector('[data-property-key="'+${JSON.stringify(key)}+'"]');
      if(!root) throw new Error('ToggleColor not found: ' + ${JSON.stringify(key)});
      const cb=root.querySelector('input[type="checkbox"]');
      if(cb && !cb.checked) cb.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const trigger=root.querySelector('.color-summary');
      if(trigger) trigger.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const input=root.querySelector('.color-popover .picker-head label input') || document.querySelector('.color-popover .picker-head label input') || root.querySelector('input[type="color"]');
      if(!input) throw new Error('ToggleColor input not found: ' + ${JSON.stringify(key)});
      input.value=${JSON.stringify(hex)};
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      if(trigger) trigger.click();
      return true;
    })()`)
    await settle(140)
  }

  async function saveShot(filename) {
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    const outPath = path.join(shotDir, filename)
    await writeFile(outPath, Buffer.from(shot.data, 'base64'))
    return outPath
  }

  await send('Runtime.enable')
  await send('Log.enable')
  await send('Page.enable')
  await send('DOM.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false })
  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__)`)
  await evaluate(`(async()=>{
    const auth=await import('/src/stores/auth.ts');
    const router=(await import('/src/router/index.ts')).default;
    auth.useAuthStore().$patch({isAdmin:true,isInitialized:true,isLoading:false});
    await router.push({name:'admin-edit',query:{draft:'new'}});
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('.edit-page')) && Boolean(document.querySelector('[data-entity-id="education-section"]')) && Boolean(document.querySelector('[data-entity-id="college-deco-badge"]'))`)
  await settle(250)

  // 1. Education title: Font family, Style (Italic), Weight, Alignment
  await selectEntity('education-section')
  await ensureCategoryOpen('font')
  await setSelect('font.family', "'Arial', sans-serif")
  await clickSegment('font.style', 'Italic')
  await setSelect('runtime.fontWeight', '900')
  await setSelect('runtime.textAlign', 'left')
  const eduTitleStyle = await evaluate(`(()=>{
    const h1=document.querySelector('h1.edu-title[data-entity-id="education-section"]');
    const cs=getComputedStyle(h1);
    const parentW=h1.parentElement.getBoundingClientRect().width;
    const w=h1.getBoundingClientRect().width;
    return { fontFamily: cs.fontFamily, fontStyle: cs.fontStyle, fontWeight: cs.fontWeight, textAlign: cs.textAlign, fullWidth: Math.abs(w - parentW) < 2 };
  })()`)
  assert(
    eduTitleStyle.fontFamily.toLowerCase().includes('arial')
      && eduTitleStyle.fontStyle === 'italic'
      && eduTitleStyle.fontWeight === '900'
      && eduTitleStyle.textAlign === 'left'
      && eduTitleStyle.fullWidth,
    `Education title typography/style/align failed: ${JSON.stringify(eduTitleStyle)}`
  )

  // 2. Education Scroll Down + Arrow package (strict minimal controls: size, color, style, position, hover)
  await selectEntity('education-scroll-cue')
  await ensureCategoryOpen('font')
  const scrollKeys = await evaluate(`(()=>{
    return [...document.querySelectorAll('.inspector-panel [data-property-key], .control-panel [data-property-key]')].map(el=>el.dataset.propertyKey);
  })()`)
  assert(
    scrollKeys.includes('font.size')
      && scrollKeys.includes('font.color')
      && scrollKeys.includes('font.style')
      && scrollKeys.includes('font.positionX')
      && scrollKeys.includes('font.positionY')
      && !scrollKeys.includes('font.shadow')
      && !scrollKeys.includes('font.rotate')
      && !scrollKeys.includes('font.spacing')
      && !scrollKeys.includes('runtime.textAlign'),
    `Scroll Down controls are missing or over-engineered: ${JSON.stringify(scrollKeys)}`
  )
  await setNumberOrText('font.size', 20)
  await setColor('font.color', '#1b4332')
  await clickSegment('font.style', 'Italic')
  await setNumberOrText('font.positionX', 35)
  await setNumberOrText('font.positionY', -24)
  await ensureCategoryOpen('interaction')
  await setToggleColor('font.hover', '#b85b69')
  const scrollCheck = await evaluate(`(()=>{
    const wrap=document.querySelector('[data-entity-id="education-scroll-cue"]');
    const text=wrap.querySelector('.scroll-text');
    const svg=wrap.querySelector('svg');
    return {
      wrapFontSize: getComputedStyle(wrap).fontSize,
      textFontSize: getComputedStyle(text).fontSize,
      textColor: getComputedStyle(text).color,
      textStyle: getComputedStyle(text).fontStyle,
      svgColor: getComputedStyle(svg).color,
      svgWidth: parseFloat(getComputedStyle(svg).width),
      translate: getComputedStyle(wrap).translate,
      hoverVar: wrap.style.getPropertyValue('--snapshot-runtime-hover-color').trim(),
      hoverClass: wrap.classList.contains('snapshot-runtime-hover-color')
    };
  })()`)
  assert(
    scrollCheck.wrapFontSize === '20px'
      && scrollCheck.textFontSize === '20px'
      && scrollCheck.textColor === 'rgb(27, 67, 50)'
      && scrollCheck.svgColor === 'rgb(27, 67, 50)'
      && scrollCheck.svgWidth >= 30
      && scrollCheck.textStyle === 'italic'
      && scrollCheck.translate === '35px -24px'
      && scrollCheck.hoverVar.toLowerCase() === '#b85b69'
      && scrollCheck.hoverClass,
    `Scroll Down package customization failed: ${JSON.stringify(scrollCheck)}`
  )

  // 3. Education Toga Icon (drag/X/Y, rotate, color, size, hover — all in clean ICON tab!)
  await selectEntity('education-toga-icon')
  await ensureCategoryOpen('icon')
  await setNumberOrText('font.size', 148)
  await setColor('font.color', '#264653')
  await setNumberOrText('font.positionX', -42)
  await setNumberOrText('font.positionY', 18)
  await setNumberOrText('font.rotate', 15)
  await setToggleColor('font.hover', '#e76f51')
  const togaCheck = await evaluate(`(()=>{
    const icon=document.querySelector('[data-entity-id="education-toga-icon"]');
    const svg=icon.querySelector('svg');
    const cs=getComputedStyle(icon);
    return {
      fontSize: cs.fontSize,
      svgWidth: parseFloat(getComputedStyle(svg).width),
      color: cs.color,
      translate: cs.translate,
      rotate: cs.rotate,
      hoverVar: icon.style.getPropertyValue('--snapshot-runtime-hover-color').trim(),
      hoverClass: icon.classList.contains('snapshot-runtime-hover-color')
    };
  })()`)
  assert(
    togaCheck.fontSize === '148px'
      && Math.abs(togaCheck.svgWidth - 148) < 2
      && togaCheck.color === 'rgb(38, 70, 83)'
      && togaCheck.translate === '-42px 18px'
      && togaCheck.rotate === '15deg'
      && togaCheck.hoverVar.toLowerCase() === '#e76f51'
      && togaCheck.hoverClass,
    `Education Toga icon customization failed: ${JSON.stringify(togaCheck)}`
  )

  // 4. Section Background Choose from Media + Library Picker '+' upload flow (NO Upload New Image in left panel!)
  await selectEntity('education-section-bg')
  await ensureCategoryOpen('media')
  const bgMediaControls = await evaluate(`({
    hasUploadInPanel: Boolean(document.querySelector('[data-property-key="media.upload"]')),
    hasChooseInPanel: Boolean(document.querySelector('[data-property-key="media.choose"] button')),
    chooseDisabled: Boolean(document.querySelector('[data-property-key="media.choose"] button')?.disabled)
  })`)
  assert(
    !bgMediaControls.hasUploadInPanel && bgMediaControls.hasChooseInPanel && !bgMediaControls.chooseDisabled,
    `Education Background should expose Choose from Media without Upload New Image: ${JSON.stringify(bgMediaControls)}`
  )

  const beforeLibCount = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length`)
  await evaluate(`document.querySelector('[data-property-key="media.choose"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-upload-card="true"]'))`)
  const uploadCardSlot = await evaluate(`(()=>{
    const card=document.querySelector('.asset-picker [data-asset-upload-card="true"]');
    const firstAsset=document.querySelector('.asset-picker [data-asset-card-id]');
    return {
      row: card?.getAttribute('aria-rowindex'),
      col: card?.getAttribute('aria-colindex'),
      cardLeft: card?.getBoundingClientRect().left,
      firstAssetLeft: firstAsset?.getBoundingClientRect().left
    };
  })()`)
  assert(uploadCardSlot.row === '1' && uploadCardSlot.col === '1' && uploadCardSlot.cardLeft < uploadCardSlot.firstAssetLeft, `Upload '+' card not in top-left slot: ${JSON.stringify(uploadCardSlot)}`)

  // Upload into Library ONLY — must NOT auto-insert into Editor until Add Image is clicked!
  const uploadFixture = path.join(projectRoot, 'public', 'social-preview.webp')
  await setFileInput('.asset-picker [data-asset-upload-card="true"] input[type="file"]', uploadFixture)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length === ${beforeLibCount + 1}`)
  await settle(200)
  const afterLibraryUpload = await evaluate(`(()=>{
    const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return {
      pickerStillOpen: Boolean(document.querySelector('.asset-picker')),
      editorInstances: ed.draftSnapshot.instances.length,
      addBtnDisabled: Boolean(document.querySelector('.asset-picker footer button.primary')?.disabled)
    };
  })()`)
  assert(
    afterLibraryUpload.pickerStillOpen && afterLibraryUpload.editorInstances === 0 && !afterLibraryUpload.addBtnDisabled,
    `Picker '+' upload should add to Library only and wait for Add Image: ${JSON.stringify(afterLibraryUpload)}`
  )
  const pickerShot = await saveShot('picker-upload-card-verified.png')

  // Now click Add Image -> inserts into Education section!
  await evaluate(`document.querySelector('.asset-picker footer button.primary').click()`)
  await waitFor(`!document.querySelector('.asset-picker') && document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.length === 1`)
  await settle(200)
  const eduDyn = await evaluate(`(()=>{
    const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const inst=ed.draftSnapshot.instances[0];
    const img=document.querySelector('[data-snapshot-instance-id="'+CSS.escape(inst.instanceId)+'"]');
    return {
      sectionId: inst.sectionId,
      domSection: img?.dataset.snapshotInstanceSection,
      hasUploadInImagePanel: Boolean(document.querySelector('[data-property-key="media.upload"]')),
      hasChooseInImagePanel: Boolean(document.querySelector('[data-property-key="media.choose"] button'))
    };
  })()`)
  assert(
    eduDyn.sectionId === 'education'
      && eduDyn.domSection === 'education'
      && !eduDyn.hasUploadInImagePanel
      && eduDyn.hasChooseInImagePanel,
    `Adding image to Education failed or Upload button still visible: ${JSON.stringify(eduDyn)}`
  )
  const eduShot = await saveShot('education-verified.png')

  // 5. College top-right COLLEGE badge (drag/X/Y, color, style, shadow, hover, rotate, size)
  const badgeCount = await evaluate(`document.querySelectorAll('.college-deco-text').length`)
  assert(badgeCount === 1, `Expected exactly 1 .college-deco-text (no duplicate in EducationGlobal), got ${badgeCount}`)

  await selectEntity('college-deco-badge')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#6b2d5c')
  await setNumberOrText('font.size', 84)
  await clickSegment('font.style', 'Italic')
  await setNumberOrText('font.positionX', -30)
  await setNumberOrText('font.positionY', 22)
  await setNumberOrText('font.rotate', -12)
  await evaluate(`(()=>{
    const root=document.querySelector('[data-property-key="font.shadow"]');
    const cb=root?.querySelector('input[type="checkbox"]');
    if(cb && !cb.checked) cb.click();
    return true;
  })()`)
  await settle(120)
  await ensureCategoryOpen('interaction')
  await setToggleColor('font.hover', '#d62828')
  const badgeCheck = await evaluate(`(()=>{
    const el=document.querySelector('[data-entity-id="college-deco-badge"]');
    const cs=getComputedStyle(el);
    const letterCs=getComputedStyle(el.querySelector('span'));
    const lineCs=getComputedStyle(el.querySelector('.deco-lines span'));
    return {
      color: cs.color,
      letterColor: letterCs.color,
      lineBg: lineCs.backgroundColor,
      fontSize: cs.fontSize,
      letterFontSize: letterCs.fontSize,
      fontStyle: letterCs.fontStyle,
      textShadow: cs.textShadow,
      translate: cs.translate,
      rotate: cs.rotate,
      hoverVar: el.style.getPropertyValue('--snapshot-runtime-hover-color').trim(),
      hoverClass: el.classList.contains('snapshot-runtime-hover-color')
    };
  })()`)
  assert(
    badgeCheck.color === 'rgb(107, 45, 92)'
      && badgeCheck.letterColor === 'rgb(107, 45, 92)'
      && badgeCheck.lineBg === 'rgb(107, 45, 92)'
      && badgeCheck.fontSize === '84px'
      && badgeCheck.letterFontSize === '84px'
      && badgeCheck.fontStyle === 'italic'
      && badgeCheck.textShadow !== 'none'
      && badgeCheck.translate === '-30px 22px'
      && badgeCheck.rotate === '-12deg'
      && badgeCheck.hoverVar.toLowerCase() === '#d62828'
      && badgeCheck.hoverClass,
    `College badge customization failed: ${JSON.stringify(badgeCheck)}`
  )

  // 6. College card 1-group drag + 4 independent sub-elements (label, school, period+calendar, description)
  await selectEntity('college-1-label')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#005f73')
  await setNumberOrText('font.size', 24)

  await selectEntity('college-1-school')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#9b2226')
  await clickSegment('font.style', 'Italic')

  await selectEntity('college-1-period')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#ca6702')
  await setNumberOrText('font.size', 22)

  await selectEntity('college-1-description')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#344e41')
  await setNumberOrText('font.size', 18)

  // Drag college-1-school -> must drag entire college-1 group container together!
  await selectEntity('college-1-school')
  const schoolPt = await evaluate(`(()=>{
    const r=document.querySelector('[data-entity-id="college-1-school"]').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: schoolPt.x, y: schoolPt.y, button: 'left', buttons: 1, clickCount: 1 })
  await settle(50)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: schoolPt.x + 30, y: schoolPt.y + 18, button: 'left', buttons: 1 })
  await settle(80)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: schoolPt.x + 30, y: schoolPt.y + 18, button: 'left', buttons: 0, clickCount: 1 })
  await settle(180)

  const collegeCheck = await evaluate(`(()=>{
    const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const lbl=getComputedStyle(document.querySelector('[data-entity-id="college-1-label"]'));
    const sch=getComputedStyle(document.querySelector('[data-entity-id="college-1-school"]'));
    const per=document.querySelector('[data-entity-id="college-1-period"]');
    const perCs=getComputedStyle(per);
    const perSvg=getComputedStyle(per.querySelector('svg'));
    const desc=getComputedStyle(document.querySelector('[data-entity-id="college-1-description"]'));
    const groupCs=getComputedStyle(document.querySelector('[data-entity-id="college-1"]'));
    return {
      label: { color: lbl.color, fontSize: lbl.fontSize },
      school: { color: sch.color, fontStyle: sch.fontStyle },
      period: { color: perCs.color, fontSize: perCs.fontSize, svgColor: perSvg.color, svgW: parseFloat(perSvg.width) },
      description: { color: desc.color, fontSize: desc.fontSize },
      groupTranslate: groupCs.translate,
      groupLayoutX: ed.draftSnapshot.layout['college-1']?.x,
      schoolOwnX: ed.draftSnapshot.layout['college-1-school']?.x ?? null
    };
  })()`)
  assert(
    collegeCheck.label.color === 'rgb(0, 95, 115)' && collegeCheck.label.fontSize === '24px'
      && collegeCheck.school.color === 'rgb(155, 34, 38)' && collegeCheck.school.fontStyle === 'italic'
      && collegeCheck.period.color === 'rgb(202, 103, 2)' && collegeCheck.period.svgColor === 'rgb(202, 103, 2)' && collegeCheck.period.fontSize === '22px' && collegeCheck.period.svgW >= 25
      && collegeCheck.description.color === 'rgb(52, 78, 65)' && collegeCheck.description.fontSize === '18px'
      && collegeCheck.groupTranslate !== 'none' && Number(collegeCheck.groupLayoutX) > 0 && collegeCheck.schoolOwnX === null,
    `College independent sub-elements or shared drag group failed: ${JSON.stringify(collegeCheck)}`
  )
  const collegeShot = await saveShot('college-verified.png')

  // 7. Save Draft -> Publish -> Guest Home persistence check
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)
  const beforePub = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').publishedRevisionNumber`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-modal'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`(()=>{const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');return !ed.isPublishing && ed.publishedRevisionNumber===${(beforePub ?? 0) + 1} && !document.querySelector('.publish-modal')})()`, 30_000)

  await evaluate(`(async()=>{await (await import('/src/router/index.ts')).default.push({name:'home'});return true})()`)
  await waitFor(`Boolean(document.querySelector('.guest-home [data-entity-id="college-deco-badge"]'))`)
  await settle(250)

  const guestCheck = await evaluate(`(()=>{
    const h1=getComputedStyle(document.querySelector('h1.edu-title[data-entity-id="education-section"]'));
    const toga=getComputedStyle(document.querySelector('[data-entity-id="education-toga-icon"]'));
    const scroll=getComputedStyle(document.querySelector('[data-entity-id="education-scroll-cue"]'));
    const badge=getComputedStyle(document.querySelector('[data-entity-id="college-deco-badge"]'));
    const lbl=getComputedStyle(document.querySelector('[data-entity-id="college-1-label"]'));
    const per=getComputedStyle(document.querySelector('[data-entity-id="college-1-period"]'));
    const grp=getComputedStyle(document.querySelector('[data-entity-id="college-1"]'));
    const eduImgs=document.querySelectorAll('[data-snapshot-instance-section="education"]').length;
    return {
      eduItalic: h1.fontStyle,
      togaRotate: toga.rotate,
      togaColor: toga.color,
      scrollSize: scroll.fontSize,
      badgeRotate: badge.rotate,
      badgeColor: badge.color,
      collegeLabelColor: lbl.color,
      collegePeriodSize: per.fontSize,
      collegeGroupTranslate: grp.translate,
      eduImgs
    };
  })()`)
  assert(
    guestCheck.eduItalic === 'italic'
      && guestCheck.togaRotate === '15deg'
      && guestCheck.togaColor === 'rgb(38, 70, 83)'
      && guestCheck.scrollSize === '20px'
      && guestCheck.badgeRotate === '-12deg'
      && guestCheck.badgeColor === 'rgb(107, 45, 92)'
      && guestCheck.collegeLabelColor === 'rgb(0, 95, 115)'
      && guestCheck.collegePeriodSize === '22px'
      && guestCheck.collegeGroupTranslate !== 'none'
      && guestCheck.eduImgs === 1,
    `Guest Home did not preserve Education/College/Media edits: ${JSON.stringify(guestCheck)}`
  )

  const seriousErrors = runtimeErrors.filter((e) => !/favicon|ERR_NAME_NOT_RESOLVED|Supabase configuration is unavailable/i.test(e))
  assert(seriousErrors.length === 0, `Runtime errors detected: ${JSON.stringify(seriousErrors)}`)

  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'education-college-media-flow-runtime',
    eduTitleStyle,
    scrollCheck,
    togaCheck,
    uploadCardSlot,
    afterLibraryUpload,
    eduDyn,
    badgeCheck,
    collegeCheck,
    guestCheck,
    shots: { pickerShot, eduShot, collegeShot }
  }, null, 2))
} finally {
  socket?.close()
  stopChildren()
  await wait(300)
  await rm(profilePath, { recursive: true, force: true }).catch(() => {})
}

