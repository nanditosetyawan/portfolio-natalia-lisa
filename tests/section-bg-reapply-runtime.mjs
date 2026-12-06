import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5202'
const cdpPort = 9362
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Users\\VivoBook\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chromium/Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-bg-reapply-'))
const shotDir = process.env.BG_REAPPLY_SHOT_DIR || path.join(tmpdir(), 'portfolio-bg-reapply-shots')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Section BG reapply failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5202', '--strictPort'], {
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
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5202'))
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

  async function enterEditor() {
    await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia)`)
    await evaluate(`(async()=>{const auth=(await import('/src/stores/auth.ts')).useAuthStore();auth.$patch({isAdmin:true,isInitialized:true,isLoading:false});await (await import('/src/router/index.ts')).default.push('/admin/edit');return true})()`)
    await waitFor(`Boolean(document.querySelector('.edit-page [data-entity-id="about-section-bg"]'))`)
    await settle(250)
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

  async function setColor(key, hex) {
    await evaluate(`(async()=>{
      const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const field=document.querySelector('[data-property-key=${JSON.stringify(key)}]');
      if(!field) throw new Error('Missing color field: ${key}');
      field.scrollIntoView({block:'center'});
      field.querySelector('.color-summary').click();
      await tick();
      const input=field.querySelector('.picker-head input:not([type="color"])');
      input.value=${JSON.stringify(hex)};
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await tick();
      field.querySelector('.color-summary').click();
      await tick();
      return true;
    })()`)
    await settle(90)
  }

  async function setFileInput(selector, filePath) {
    const { root } = await send('DOM.getDocument', { depth: -1, pierce: true })
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
    assert(Boolean(nodeId), `Missing file input: ${selector}`)
    await send('DOM.setFileInputFiles', { nodeId, files: [filePath] })
  }

  async function clickDomEntity(entityId) {
    const point = await evaluate(`(async()=>{
      const el=document.querySelector('[data-snapshot-instance-id='+${JSON.stringify(entityId)}+']') || document.querySelector('[data-editor-object-id='+${JSON.stringify(entityId)}+']') || document.querySelector('[data-entity-id='+${JSON.stringify(entityId)}+']');
      if(!el) return null;
      el.scrollIntoView({block:'center',inline:'center'});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const r=el.getBoundingClientRect();
      return { x: Math.round(r.left + Math.min(r.width * 0.5, 40)), y: Math.round(r.top + Math.min(r.height * 0.5, 40)) };
    })()`)
    assert(Boolean(point), `Could not locate DOM target for ${entityId}`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await wait(20)
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await settle(120)
  }

  async function saveShot(fileName) {
    const res = await send('Page.captureScreenshot', { format: 'png' })
    const outPath = path.join(shotDir, fileName)
    await writeFile(outPath, Buffer.from(res.data, 'base64'))
    return outPath
  }

  async function readPaintedBg(entityId) {
    return evaluate(`(()=>{
      const host=document.querySelector('[data-entity-id='+${JSON.stringify(entityId)}+']');
      if(!host) return null;
      const target=${JSON.stringify(entityId)}==='experience-section-bg' ? (host.querySelector('.exp-sticky-viewport') || host) : host;
      return getComputedStyle(target).backgroundColor;
    })()`)
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('DOM.enable')
  await send('Log.enable')
  await enterEditor()

  // 1. Test ALL 8 Home section backgrounds survive child object selection/deselection
  const homeSections = [
    { bgId: 'portfolio-section-bg', hex: '#1f3a4d', rgb: 'rgb(31, 58, 77)', childId: 'portfolio-hero' },
    { bgId: 'about-section-bg', hex: '#445522', rgb: 'rgb(68, 85, 34)', childId: 'about-frame-main' },
    { bgId: 'education-section-bg', hex: '#283655', rgb: 'rgb(40, 54, 85)', childId: 'education-section' },
    { bgId: 'college-section-bg', hex: '#3b2459', rgb: 'rgb(59, 36, 89)', childId: 'college-frame-front' },
    { bgId: 'shs-section-bg', hex: '#264d47', rgb: 'rgb(38, 77, 71)', childId: 'shs-frame-front' },
    { bgId: 'experience-section-bg', hex: '#592e2e', rgb: 'rgb(89, 46, 46)', childId: 'experience-frame-klinik-1' },
    { bgId: 'certificate-section-bg', hex: '#2d3e2d', rgb: 'rgb(45, 62, 45)', childId: 'certificate-card' },
    { bgId: 'contact-section-bg', hex: '#1e2b3c', rgb: 'rgb(30, 43, 60)', childId: 'contact' }
  ]

  const homeBgResults = {}
  for (const item of homeSections) {
    await selectEntity(item.bgId)
    await setColor('runtime.backgroundColor', item.hex)
    const immediateBg = await readPaintedBg(item.bgId)
    assert(immediateBg === item.rgb, `${item.bgId} did not apply ${item.rgb}; got ${immediateBg}`)

    // Switch selection to an element inside that exact section (previously wiped Vue :style back to default)
    await selectEntity(item.childId)
    const afterChildSelectBg = await readPaintedBg(item.bgId)
    assert(
      afterChildSelectBg === item.rgb,
      `${item.bgId} reverted after selecting ${item.childId}: expected ${item.rgb}, got ${afterChildSelectBg}`
    )
    homeBgResults[item.bgId] = afterChildSelectBg
  }

  // 2. Reproduce user's About + Main chronology: inline text edit, button fill, dynamic external image, clicking frame/image/portrait
  await clickDomEntity('about')
  await evaluate(`(()=>{const el=document.querySelector('[data-editor-object-id="about"]');if(el&&el.isContentEditable){el.textContent='JOKOWI';el.dispatchEvent(new Event('input',{bubbles:true}));el.blur()}return true})()`)
  await settle(100)

  await selectEntity('about-cta-learn-more')
  await setColor('effects.background', '#116644')
  await waitFor(`getComputedStyle(document.querySelector('[data-entity-id="about-cta-learn-more"]')).backgroundColor === 'rgb(17, 102, 68)'`)
  const ctaAfterColor = await evaluate(`getComputedStyle(document.querySelector('[data-entity-id="about-cta-learn-more"]')).backgroundColor`)
  assert(ctaAfterColor === 'rgb(17, 102, 68)', `about-cta-learn-more background did not apply: ${ctaAfterColor}`)

  const fixturePath = path.join(projectRoot, 'public', 'social-preview.webp')
  assert(existsSync(fixturePath), 'Missing public/social-preview.webp fixture')
  await selectEntity('about-foreground-portrait')
  await evaluate(`document.querySelector('[data-property-key="media.choose"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-upload-card="true"] input[type="file"]'))`)
  const assetsBeforeBgUpload = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length`)
  await setFileInput('.asset-picker [data-asset-upload-card="true"] input[type="file"]', fixturePath)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('media-library').assets.length === ${assetsBeforeBgUpload + 1}`)
  await evaluate(`document.querySelector('.asset-picker footer button.primary').click()`)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.length > 0`)
  const extraId = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances[0].instanceId`)
  await waitFor(`(()=>{const img=document.querySelector('[data-snapshot-instance-id='+${JSON.stringify(extraId)}+']');return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0})()`)

  // Click frame, dynamic extra image, and foreground portrait directly on canvas (triggers AboutSection & PhotoArea reactivity)
  await clickDomEntity('about-frame-main')
  await clickDomEntity(extraId)
  await clickDomEntity('about-foreground-portrait')

  const afterAboutInteractions = await evaluate(`(()=>{
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const extraEl=document.querySelector('[data-snapshot-instance-id='+${JSON.stringify(extraId)}+']');
    return {
      aboutBgDom: getComputedStyle(document.querySelector('[data-entity-id="about-section-bg"]')).backgroundColor,
      aboutBgSnap: editor.draftSnapshot.backgrounds['about-section-bg']?.color ?? null,
      portfolioBgDom: getComputedStyle(document.querySelector('[data-entity-id="portfolio-section-bg"]')).backgroundColor,
      ctaBgDom: getComputedStyle(document.querySelector('[data-entity-id="about-cta-learn-more"]')).backgroundColor,
      ctaBgSnap: editor.draftSnapshot.buttons['about-cta-learn-more']?.backgroundColor ?? null,
      aboutTextDom: document.querySelector('[data-editor-object-id="about"]')?.textContent?.trim(),
      extraLoaded: extraEl instanceof HTMLImageElement && extraEl.complete && extraEl.naturalWidth > 0,
      instanceCount: editor.draftSnapshot.instances.length
    };
  })()`)
  assert(
    afterAboutInteractions.aboutBgDom === 'rgb(68, 85, 34)'
    && afterAboutInteractions.aboutBgSnap === '#445522'
    && afterAboutInteractions.portfolioBgDom === 'rgb(31, 58, 77)'
    && afterAboutInteractions.ctaBgDom === 'rgb(17, 102, 68)'
    && afterAboutInteractions.ctaBgSnap === '#116644'
    && afterAboutInteractions.aboutTextDom === 'JOKOWI'
    && afterAboutInteractions.extraLoaded
    && afterAboutInteractions.instanceCount === 1,
    `About/Main state lost after canvas selection: ${JSON.stringify(afterAboutInteractions)}`
  )

  await evaluate(`document.querySelector('[data-entity-id="about-section-bg"]').scrollIntoView({block:'center'})`)
  await settle(120)
  const editorShot = await saveShot('section-bg-reapply-editor.png')

  // 3. Test Contact Detail sections & Submit button survive selecting child objects + form reactive input
  await selectEntity('contact-detail-section')
  await setColor('runtime.backgroundColor', '#223344')
  await selectEntity('contact-message-section')
  await setColor('runtime.backgroundColor', '#332244')
  await selectEntity('contact-detail-submit-btn')
  await setColor('effects.background', '#115577')
  await waitFor(`getComputedStyle(document.querySelector('[data-entity-id="contact-detail-submit-btn"]')).backgroundColor === 'rgb(17, 85, 119)'`)
  await selectEntity('contact-detail-photo-main')
  await evaluate(`(()=>{const nameInput=document.querySelector('#name');if(nameInput){nameInput.value='Reapply Test';nameInput.dispatchEvent(new Event('input',{bubbles:true}))}return true})()`)
  await settle(90)
  const contactDetailAudit = await evaluate(`(()=>{
    return {
      detailBg: getComputedStyle(document.querySelector('[data-entity-id="contact-detail-section"]')).backgroundColor,
      msgBg: getComputedStyle(document.querySelector('[data-entity-id="contact-message-section"]')).backgroundColor,
      submitBg: getComputedStyle(document.querySelector('[data-entity-id="contact-detail-submit-btn"]')).backgroundColor
    };
  })()`)
  assert(
    contactDetailAudit.detailBg === 'rgb(34, 51, 68)'
    && contactDetailAudit.msgBg === 'rgb(51, 34, 68)'
    && contactDetailAudit.submitBg === 'rgb(17, 85, 119)',
    `ContactDetail reverted after selection/input: ${JSON.stringify(contactDetailAudit)}`
  )

  // 4. Reload browser WITHOUT clicking Save Draft -> sessionStorage unsaved workspace must restore everything cleanly
  await wait(120)
  await evaluate(`window.__preReload = true`)
  await send('Page.reload', { ignoreCache: false })
  await waitFor(`!window.__preReload && Boolean(document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia)`)
  await enterEditor()
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.length === 1`)
  await waitFor(`(()=>{const img=document.querySelector('[data-snapshot-instance-id='+${JSON.stringify(extraId)}+']');return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0})()`)
  await waitFor(`getComputedStyle(document.querySelector('[data-entity-id="about-cta-learn-more"]')).backgroundColor === 'rgb(17, 102, 68)'`)
  const afterReload = await evaluate(`(()=>{
    return {
      aboutBg: getComputedStyle(document.querySelector('[data-entity-id="about-section-bg"]')).backgroundColor,
      portfolioBg: getComputedStyle(document.querySelector('[data-entity-id="portfolio-section-bg"]')).backgroundColor,
      certBg: getComputedStyle(document.querySelector('[data-entity-id="certificate-section-bg"]')).backgroundColor,
      ctaBg: getComputedStyle(document.querySelector('[data-entity-id="about-cta-learn-more"]')).backgroundColor,
      aboutText: document.querySelector('[data-editor-object-id="about"]')?.textContent?.trim(),
      extraLoaded: Boolean(document.querySelector('[data-snapshot-instance-id='+${JSON.stringify(extraId)}+']'))
    };
  })()`)
  assert(
    afterReload.aboutBg === 'rgb(68, 85, 34)'
    && afterReload.portfolioBg === 'rgb(31, 58, 77)'
    && afterReload.certBg === 'rgb(45, 62, 45)'
    && afterReload.ctaBg === 'rgb(17, 102, 68)'
    && afterReload.aboutText === 'JOKOWI'
    && afterReload.extraLoaded,
    `Unsaved workspace lost after browser reload: ${JSON.stringify(afterReload)}`
  )

  // Replace offline blob-backed upload with a persisted library dynamic image before offline Save/Publish so Guest loads it cleanly without Supabase Storage
  await selectEntity(extraId)
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true,cancelable:true}))`)
  await waitFor(`Boolean(document.querySelector('.product-confirmation'))`)
  await evaluate(`document.querySelector('.product-confirmation__confirm').click()`)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.length === 0`)
  await selectEntity('about-foreground-portrait')
  await evaluate(`document.querySelector('[data-property-key="media.choose"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-card-id="media-profile-primary"]'))`)
  await evaluate(`(()=>{document.querySelector('.asset-picker [data-asset-card-id="media-profile-primary"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true,cancelable:true}));return true})()`)
  await waitFor(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances.length === 1`)
  const publishedExtraId = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.instances[0].instanceId`)

  // Also customize navigation-brand font size so we verify GuestNavbar scroll re-render keeps custom typography
  await selectEntity('navigation-brand')
  await evaluate(`(()=>{const f=document.querySelector('[data-property-key="font.size"] input');if(f){f.value='32';f.dispatchEvent(new Event('input',{bubbles:true}));}return true})()`)
  await settle(90)

  // 5. Save Draft -> Publish -> verify Guest Published site including Guest Certificate expand (reactive re-render)
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)
  const beforePub = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').publishedRevisionNumber`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-modal'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`(()=>{const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');return !ed.isPublishing && ed.publishedRevisionNumber===${(beforePub ?? 0) + 1} && !document.querySelector('.publish-modal')})()`, 30000)

  await evaluate(`(async()=>{await (await import('/src/router/index.ts')).default.push({name:'home'});return true})()`)
  await waitFor(`Boolean(document.querySelector('.guest-home [data-entity-id="about-section-bg"]'))`)
  await waitFor(`(()=>{const img=document.querySelector('[data-snapshot-instance-id='+${JSON.stringify(publishedExtraId)}+']');return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0})()`)
  await settle(150)

  // Trigger CertificateSection & GuestNavbar reactive re-renders on Guest Published site
  await evaluate(`(()=>{window.scrollTo(0,950);window.dispatchEvent(new Event('scroll'));const btn=document.querySelector('[data-entity-id="certificate-section-bg"] .card-view-btn, [data-entity-id="certificate-section-bg"] .cert-card');if(btn) btn.click(); return true})()`)
  await settle(150)

  const guestAudit = await evaluate(`(()=>{
    const broken=[...document.querySelectorAll('img')].filter(img=>img.complete && img.naturalWidth===0).map(img=>img.alt||img.src);
    return {
      portfolioBg: getComputedStyle(document.querySelector('[data-entity-id="portfolio-section-bg"]')).backgroundColor,
      aboutBg: getComputedStyle(document.querySelector('[data-entity-id="about-section-bg"]')).backgroundColor,
      certBg: getComputedStyle(document.querySelector('[data-entity-id="certificate-section-bg"]')).backgroundColor,
      ctaBg: getComputedStyle(document.querySelector('[data-entity-id="about-cta-learn-more"]')).backgroundColor,
      navBrandSize: getComputedStyle(document.querySelector('[data-entity-id="navigation-brand"]')).fontSize,
      aboutText: document.querySelector('[data-entity-id="about"]')?.textContent?.trim(),
      extraLoaded: Boolean(document.querySelector('[data-snapshot-instance-id='+${JSON.stringify(publishedExtraId)}+']')),
      broken
    };
  })()`)
  assert(
    guestAudit.portfolioBg === 'rgb(31, 58, 77)'
    && guestAudit.aboutBg === 'rgb(68, 85, 34)'
    && guestAudit.certBg === 'rgb(45, 62, 45)'
    && guestAudit.ctaBg === 'rgb(17, 102, 68)'
    && guestAudit.navBrandSize === '32px'
    && guestAudit.aboutText === 'JOKOWI'
    && guestAudit.extraLoaded
    && guestAudit.broken.length === 0,
    `Guest Published site failed background/button/image/text persistence: ${JSON.stringify(guestAudit)}`
  )

  assert(runtimeErrors.length === 0, `Runtime errors detected: ${JSON.stringify(runtimeErrors)}`)

  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'section-bg-reapply-runtime',
    homeBgResults,
    afterAboutInteractions,
    contactDetailAudit,
    afterReload,
    guestAudit,
    editorShot
  }, null, 2))
} finally {
  socket?.close()
  stopChildren()
  await wait(250)
  await rm(profilePath, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(() => {})
}
