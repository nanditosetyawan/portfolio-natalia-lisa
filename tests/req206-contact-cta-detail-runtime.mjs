import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5210'
const cdpPort = 9370
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-req206-'))
const shotDir = process.env.REQ206_SHOT_DIR || path.join(tmpdir(), 'portfolio-req206-shots')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Req206 failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5210', '--strictPort'], {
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
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5210'))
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
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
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

  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed')
    }
    return res.result?.value
  }

  async function waitFor(expression, timeout = 15000) {
    const start = Date.now()
    while (Date.now() - start < timeout) {
      if (await evaluate(expression)) return true
      await wait(80)
    }
    throw new Error(`Timed out waiting for: ${expression}`)
  }

  async function settle(ms = 120) {
    await wait(ms)
    await evaluate(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`)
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
    assert(ok, `Failed to select entity ${entityId}`)
    await settle(100)
  }

  async function ensureCategoryOpen(category) {
    await evaluate(`(async()=>{
      const btn = document.querySelector('[data-property-category="${category}"] .accordion-toggle, [data-property-category="${category}"] .category-header');
      if (btn && btn.getAttribute('aria-expanded') === 'false') btn.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    })()`)
  }

  async function setNumberInput(propertyKey, value) {
    const ok = await evaluate(`(async()=>{
      const host = document.querySelector('[data-property-key="${propertyKey}"]');
      const input = host?.querySelector('input[type="number"], input[type="text"], input');
      if (!input) return false;
      input.focus();
      input.value = ${JSON.stringify(String(value))};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    assert(ok, `Input missing for ${propertyKey}`)
    await settle(100)
  }

  async function setColor(propertyKey, hex) {
    const ok = await evaluate(`(async()=>{
      const host = document.querySelector('[data-property-key="${propertyKey}"]');
      if (!host) return false;
      const trigger = host.querySelector('.color-trigger, button.color-summary');
      if (trigger) trigger.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const input = document.querySelector('.color-popover input[type="text"], [data-property-key="${propertyKey}"] input[type="text"], [data-property-key="${propertyKey}"] input[type="color"]');
      if (!input) return false;
      input.value = ${JSON.stringify(hex)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (trigger) trigger.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    assert(ok, `Color input missing for ${propertyKey}`)
    await settle(100)
  }

  async function clickButton(propertyKey) {
    const ok = await evaluate(`(async()=>{
      const btn = document.querySelector('[data-property-key="${propertyKey}"] button');
      if (!btn || btn.disabled) return false;
      btn.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    assert(ok, `Button missing/disabled for ${propertyKey}`)
    await settle(120)
  }

  async function hitTestOverlap(selectorA, selectorB) {
    return evaluate(`(async()=>{
      const a = document.querySelector(${JSON.stringify(selectorA)});
      const b = document.querySelector(${JSON.stringify(selectorB)});
      if (!a || !b) return { error: 'missing', hasA: Boolean(a), hasB: Boolean(b) };
      a.scrollIntoView({ block: 'center', inline: 'center' });
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const left = Math.max(ra.left, rb.left);
      const right = Math.min(ra.right, rb.right);
      const top = Math.max(ra.top, rb.top);
      const bottom = Math.min(ra.bottom, rb.bottom);
      if (right <= left + 2 || bottom <= top + 2) return { error: 'no-overlap', ra, rb };
      const x = Math.round((left + right) / 2);
      const y = Math.round((top + bottom) / 2);
      const stack = document.elementsFromPoint(x, y).filter((el) => el === a || a.contains(el) || el === b || b.contains(el));
      const topEl = stack[0] ?? null;
      const winner = !topEl ? 'none' : (topEl === a || a.contains(topEl) ? 'A' : 'B');
      return { winner, zA: getComputedStyle(a).zIndex, zB: getComputedStyle(b).zIndex };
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
  await evaluate(`(async()=>{
    const auth = (await import('/src/stores/auth.ts')).useAuthStore();
    auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false });
    await (await import('/src/router/index.ts')).default.push('/admin/edit');
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('.edit-page [data-editor-object-id="contact-cta"]'))`)
  await settle(250)

  // 1. CLICK HERE height resize MUST NOT shift LET'S WORK TOGETHER or person PNG
  await selectEntity('contact-cta')
  await ensureCategoryOpen('button')
  const contactBefore = await evaluate(`(()=>{
    const sec = document.querySelector('#contact').getBoundingClientRect();
    const title = document.querySelector('#contact .contact-title').getBoundingClientRect();
    const person = document.querySelector('#contact .contact-person-image').getBoundingClientRect();
    return {
      titleTop: title.top - sec.top,
      titleLeft: title.left - sec.left,
      personTop: person.top - sec.top,
      personLeft: person.left - sec.left,
      hasLayerControls: Boolean(
        document.querySelector('[data-property-category="button"] [data-property-key="layer.bringFront"] button')
        && document.querySelector('[data-property-category="button"] [data-property-key="layer.sendBack"] button')
      )
    };
  })()`)
  assert(contactBefore.hasLayerControls, `contact-cta missing Bring Front / Send Back in BUTTON panel: ${JSON.stringify(contactBefore)}`)

  await setNumberInput('position.width', 220)
  await setNumberInput('position.height', 253)
  await setColor('effects.background', '#f4a261')
  const contactAfterResize = await evaluate(`(()=>{
    const sec = document.querySelector('#contact').getBoundingClientRect();
    const title = document.querySelector('#contact .contact-title').getBoundingClientRect();
    const person = document.querySelector('#contact .contact-person-image').getBoundingClientRect();
    const cta = document.querySelector('#contact [data-entity-id="contact-cta"]');
    return {
      ctaHeight: getComputedStyle(cta).height,
      titleTopDelta: Math.abs((title.top - sec.top) - ${contactBefore.titleTop}),
      titleLeftDelta: Math.abs((title.left - sec.left) - ${contactBefore.titleLeft}),
      personTopDelta: Math.abs((person.top - sec.top) - ${contactBefore.personTop}),
      personLeftDelta: Math.abs((person.left - sec.left) - ${contactBefore.personLeft})
    };
  })()`)
  assert(
    contactAfterResize.ctaHeight === '253px'
      && contactAfterResize.titleTopDelta < 1
      && contactAfterResize.titleLeftDelta < 1
      && contactAfterResize.personTopDelta < 1
      && contactAfterResize.personLeftDelta < 1,
    `Changing CLICK HERE height shifted sibling elements! ${JSON.stringify(contactAfterResize)}`
  )

  // 2. CLICK HERE Z-index: overlap person image and test Send Back (behind) & Bring Front (in front)
  await evaluate(`(async()=>{
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const sec = document.querySelector('#contact').getBoundingClientRect();
    const cta = document.querySelector('#contact [data-entity-id="contact-cta"]').getBoundingClientRect();
    const person = document.querySelector('#contact .contact-person-image').getBoundingClientRect();
    const scale = sec.width / document.querySelector('#contact').offsetWidth || 1;
    const dx = Math.round((person.left + person.width * 0.25 - cta.left) / scale);
    const dy = Math.round((person.top + person.height * 0.35 - cta.top) / scale);
    editor.setProperties('contact-cta', [
      { propertyPath: 'layout.contact-cta.x', nextValue: dx },
      { propertyPath: 'layout.contact-cta.y', nextValue: dy }
    ], { interaction: 'test-overlap' }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  })()`)
  await settle(120)

  await clickButton('layer.bringFront')
  const ctaFrontHit = await hitTestOverlap('#contact [data-entity-id="contact-cta"]', '#contact .contact-person-image')
  assert(
    ctaFrontHit.winner === 'A' && Number(ctaFrontHit.zA) > Number(ctaFrontHit.zB),
    `Expected CLICK HERE in front of person image after Bring Front: ${JSON.stringify(ctaFrontHit)}`
  )
  const shotCtaFront = await saveShot('req206-contact-cta-front.png')

  await clickButton('layer.sendBack')
  const ctaBehindHit = await hitTestOverlap('#contact [data-entity-id="contact-cta"]', '#contact .contact-person-image')
  assert(
    ctaBehindHit.winner === 'B' && Number(ctaBehindHit.zA) < Number(ctaBehindHit.zB) && Number(ctaBehindHit.zA) >= 1,
    `Expected CLICK HERE behind person image after Send Back: ${JSON.stringify(ctaBehindHit)}`
  )
  const shotCtaBehind = await saveShot('req206-contact-cta-behind.png')

  await clickButton('layer.bringFront')
  const ctaFrontAgain = await hitTestOverlap('#contact [data-entity-id="contact-cta"]', '#contact .contact-person-image')
  assert(
    ctaFrontAgain.winner === 'A' && Number(ctaFrontAgain.zA) > Number(ctaFrontAgain.zB),
    `Expected CLICK HERE back in front after Bring Front: ${JSON.stringify(ctaFrontAgain)}`
  )

  // 3. Contact Detail: independent colors/sizes, free upward/rightward welcome-box growth, 1-package rotation
  await selectEntity('contact-detail-title')
  const welcomeBefore = await evaluate(`(()=>{
    const wb = document.querySelector('.welcome-box').getBoundingClientRect();
    const photo = document.querySelector('.contact2-photo-frame').getBoundingClientRect();
    return { w: wb.width, h: wb.height, photoX: photo.left, photoY: photo.top };
  })()`)

  await ensureCategoryOpen('font')
  await setColor('font.color', '#ffd166')
  await setNumberInput('font.size', 92)

  await selectEntity('contact-detail-subtitle')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#a8dadc')
  await setNumberInput('font.size', 36)

  await selectEntity('contact-detail-description')
  await ensureCategoryOpen('font')
  await setColor('font.color', '#fff3b0')
  await setNumberInput('font.size', 26)

  // Rotate whole welcome-box package via child title!
  await selectEntity('contact-detail-title')
  const rotateCheckBefore = await evaluate(`({
    hasRotateHandle: document.querySelectorAll('.editor-resize-overlay [data-rotate-handle]').length === 1,
    hasRotateInput: Boolean(document.querySelector('[data-property-key="font.rotate"] input'))
  })`)
  assert(rotateCheckBefore.hasRotateHandle && rotateCheckBefore.hasRotateInput, `Contact Detail title missing group rotate handle/input: ${JSON.stringify(rotateCheckBefore)}`)
  await setNumberInput('font.rotate', -8)

  const welcomeAfter = await evaluate(`(()=>{
    const wb = document.querySelector('.welcome-box');
    const t = document.querySelector('[data-entity-id="contact-detail-title"]');
    const s = document.querySelector('[data-entity-id="contact-detail-subtitle"]');
    const d = document.querySelector('[data-entity-id="contact-detail-description"]');
    const rWb = wb.getBoundingClientRect();
    return {
      w: rWb.width,
      h: rWb.height,
      wbRotate: getComputedStyle(wb).rotate,
      tRotate: getComputedStyle(t).rotate,
      tColor: getComputedStyle(t).color,
      tSize: getComputedStyle(t).fontSize,
      sColor: getComputedStyle(s).color,
      sSize: getComputedStyle(s).fontSize,
      dColor: getComputedStyle(d).color,
      dSize: getComputedStyle(d).fontSize,
      dOverflow: d.scrollWidth - d.clientWidth
    };
  })()`)
  assert(
    welcomeAfter.tColor === 'rgb(255, 209, 102)' && welcomeAfter.tSize === '92px'
      && welcomeAfter.sColor === 'rgb(168, 218, 220)' && welcomeAfter.sSize === '36px'
      && welcomeAfter.dColor === 'rgb(255, 243, 176)' && welcomeAfter.dSize === '26px'
      && welcomeAfter.w > welcomeBefore.w + 50 && welcomeAfter.h > welcomeBefore.h + 50
      && welcomeAfter.dOverflow <= 2
      && welcomeAfter.wbRotate === '-8deg' && welcomeAfter.tRotate === 'none',
    `Welcome group independent style / growth / package rotate failed: before=${JSON.stringify(welcomeBefore)} after=${JSON.stringify(welcomeAfter)}`
  )

  // Verify subtitle also shows synced -8 rotation
  await selectEntity('contact-detail-subtitle')
  const subtitleRotVal = await evaluate(`document.querySelector('[data-property-key="font.rotate"] input')?.value ?? ''`)
  assert(Number(subtitleRotVal) === -8, `Subtitle did not read shared group rotation -8: got ${subtitleRotVal}`)

  // 4. 3 Social Icons: ONLY color & size (shared across all 3), NO BUTTON panel!
  await selectEntity('contact-detail-wa')
  const waPanelCheck = await evaluate(`(()=>{
    const categories = [...document.querySelectorAll('.property-group[data-property-category]')].map(g => g.dataset.propertyCategory);
    const keys = [...document.querySelectorAll('[data-property-key]')].map(n => n.dataset.propertyKey);
    return { categories, keys };
  })()`)
  assert(
    !waPanelCheck.categories.includes('button')
      && waPanelCheck.keys.includes('social.color')
      && waPanelCheck.keys.includes('social.size')
      && !waPanelCheck.keys.includes('font.rotate')
      && !waPanelCheck.keys.includes('position.x'),
    `Unexpected controls on contact-detail-wa: ${JSON.stringify(waPanelCheck)}`
  )

  await ensureCategoryOpen('icon')
  await setColor('social.color', '#ffd166')
  await setNumberInput('social.size', 60)
  await settle(300)

  const iconsAfterWa = await evaluate(`[...document.querySelectorAll('.social-circle-btn')].map(el => ({
    id: el.dataset.entityId,
    bg: getComputedStyle(el).backgroundColor,
    w: el.offsetWidth,
    h: el.offsetHeight,
    imgW: Math.round(parseFloat(getComputedStyle(el.querySelector('img')).width))
  }))`)
  assert(
    iconsAfterWa.length === 3
      && iconsAfterWa.every((i) => i.bg === 'rgb(255, 209, 102)' && i.w === 60 && i.h === 60 && i.imgW >= 26 && i.imgW <= 29),
    `All 3 social icons did not update together from WA: ${JSON.stringify(iconsAfterWa)}`
  )

  // Switch to LinkedIn -> must show synced values, and changing updates all 3!
  await selectEntity('contact-detail-linkedin')
  await ensureCategoryOpen('icon')
  const linkedinInitialSize = await evaluate(`document.querySelector('[data-property-key="social.size"] input')?.value ?? ''`)
  assert(Number(linkedinInitialSize) === 60, `LinkedIn did not read shared size 60: ${linkedinInitialSize}`)
  await setColor('social.color', '#a8dadc')
  await setNumberInput('social.size', 54)
  await settle(300)
  // Also set href on WA & LinkedIn so Guest renders them visibly
  await evaluate(`(async()=>{
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    editor.setProperties('contact-detail-wa', [
      { propertyPath: 'content.contact.detail.socialLinks.whatsapp.href', nextValue: 'https://wa.me/6281234567890' },
      { propertyPath: 'content.contact.detail.socialLinks.linkedin.href', nextValue: 'https://linkedin.com/in/lisa-natalia' },
      { propertyPath: 'content.contact.detail.socialLinks.cv.href', nextValue: 'https://example.com/cv.pdf' }
    ], { interaction: 'test-links' }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  })()`)
  await settle(150)

  await evaluate(`document.querySelector('.section-contact2').scrollIntoView({ block: 'center' })`)
  await settle(150)
  const shotDetailEditor = await saveShot('req206-contact-detail-editor.png')

  // Verify snapshot validation passes (ZERO schema issues!)
  const snapValid = await evaluate(`(async()=>{
    const model = await import('/src/editor/editorSnapshot.ts');
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return model.validateEditorSnapshot(editor.draftSnapshot);
  })()`)
  assert(snapValid.valid, `EditorSnapshot validation failed: ${JSON.stringify(snapValid)}`)

  // 5. Save Draft -> Publish -> verify Guest Home (#/) AND Guest Contact Detail (#/contact-detail)
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)
  const beforePub = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').publishedRevisionNumber`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-modal'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`(()=>{const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');return !ed.isPublishing && ed.publishedRevisionNumber===${(beforePub ?? 0) + 1} && !document.querySelector('.publish-modal')})()`, 30000)

  // Guest Home check
  await evaluate(`(async()=>{ await (await import('/src/router/index.ts')).default.push({ name: 'home' }); return true })()`)
  await waitFor(`Boolean(document.querySelector('#contact [data-entity-id="contact-cta"]'))`)
  await settle(250)
  const guestCtaHit = await hitTestOverlap('#contact [data-entity-id="contact-cta"]', '#contact .contact-person-image')
  assert(guestCtaHit.winner === 'A', `Guest Home did not preserve CLICK HERE z-index in front: ${JSON.stringify(guestCtaHit)}`)

  // Guest Contact Detail check
  await evaluate(`(async()=>{ await (await import('/src/router/index.ts')).default.push({ name: 'contact-detail' }); return true })()`)
  await waitFor(`Boolean(document.querySelector('.section-contact2 .welcome-box'))`)
  await settle(250)
  const guestDetail = await evaluate(`(()=>{
    const wb = document.querySelector('.welcome-box');
    const t = document.querySelector('[data-entity-id="contact-detail-title"]');
    const s = document.querySelector('[data-entity-id="contact-detail-subtitle"]');
    const d = document.querySelector('[data-entity-id="contact-detail-description"]');
    const icons = [...document.querySelectorAll('.social-circle-btn')].map(el => ({
      bg: getComputedStyle(el).backgroundColor,
      w: el.offsetWidth,
      h: el.offsetHeight
    }));
    return {
      wbRotate: getComputedStyle(wb).rotate,
      tColor: getComputedStyle(t).color,
      tSize: getComputedStyle(t).fontSize,
      sColor: getComputedStyle(s).color,
      sSize: getComputedStyle(s).fontSize,
      dColor: getComputedStyle(d).color,
      dSize: getComputedStyle(d).fontSize,
      icons
    };
  })()`)
  assert(
    guestDetail.wbRotate === '-8deg'
      && guestDetail.tColor === 'rgb(255, 209, 102)' && guestDetail.tSize === '92px'
      && guestDetail.sColor === 'rgb(168, 218, 220)' && guestDetail.sSize === '36px'
      && guestDetail.dColor === 'rgb(255, 243, 176)' && guestDetail.dSize === '26px'
      && guestDetail.icons.length === 3
      && guestDetail.icons.every((i) => i.bg === 'rgb(168, 218, 220)' && i.w === 54 && i.h === 54),
    `Guest Contact Detail mismatch: ${JSON.stringify(guestDetail)}`
  )
  const shotDetailGuest = await saveShot('req206-contact-detail-guest.png')

  assert(runtimeErrors.length === 0, `Runtime errors encountered: ${JSON.stringify(runtimeErrors)}`)
  console.log(JSON.stringify({
    ok: true,
    contactAfterResize,
    ctaBehindHit,
    ctaFrontHit,
    welcomeAfter,
    iconsAfterWa,
    guestCtaHit,
    guestDetail,
    shots: { shotCtaBehind, shotCtaFront, shotDetailEditor, shotDetailGuest }
  }, null, 2))
} finally {
  socket?.close()
  stopChildren()
  await rm(profilePath, { recursive: true, force: true }).catch(() => {})
}
