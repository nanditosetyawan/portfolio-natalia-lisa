import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = 5206
const debugPort = 9366
const baseUrl = `http://127.0.0.1:${port}`
const shotDir = path.join(os.tmpdir(), 'portfolio-req203-shots')

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean)

const assert = (cond, msg) => {
  if (!cond) throw new Error(`Request #203 runtime failure: ${msg}`)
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

const profilePath = await mkdtemp(path.join(os.tmpdir(), 'portfolio-req203-'))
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
    '--window-size=1600,1000',
    `${baseUrl}/#/`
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
    await settle(200)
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

  // 1. Education SCROLL DOWN + Arrow rotate (both bottom handle AND left panel!)
  await selectEntity('education-scroll-cue')
  await ensureCategoryOpen('font')
  const scrollHandle = await evaluate(`(async()=>{
    const el=document.querySelector('[data-entity-id="education-scroll-cue"]');
    el.scrollIntoView({block:'center',inline:'center'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const h=document.querySelector('.editor-resize-overlay [data-rotate-handle="true"]');
    const r=h?.getBoundingClientRect();
    return {
      hasHandle: Boolean(h),
      hasPanelInput: Boolean(document.querySelector('[data-property-key="font.rotate"] input')),
      center: r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null
    };
  })()`)
  assert(scrollHandle.hasHandle && scrollHandle.hasPanelInput, `education-scroll-cue rotate missing: ${JSON.stringify(scrollHandle)}`)
  await dragPointer(scrollHandle.center.x, scrollHandle.center.y, scrollHandle.center.x - 55, scrollHandle.center.y - 25)
  const scrollDragCheck = await evaluate(`(()=>{
    const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return {
      snapRot: ed.draftSnapshot.layout['education-scroll-cue']?.rotation,
      panelVal: Number(document.querySelector('[data-property-key="font.rotate"] input')?.value),
      domRot: getComputedStyle(document.querySelector('[data-entity-id="education-scroll-cue"]')).rotate
    };
  })()`)
  assert(
    typeof scrollDragCheck.snapRot === 'number' && scrollDragCheck.snapRot !== 0 && scrollDragCheck.panelVal === scrollDragCheck.snapRot,
    `education-scroll-cue handle drag failed: ${JSON.stringify(scrollDragCheck)}`
  )
  await setInput('font.rotate', -14)

  // 2. College 1-paket text block rotate (via child selection college-1-school AND handle below whole block!)
  await selectEntity('college-1-school')
  await ensureCategoryOpen('font')
  const collegeRotateCheck = await evaluate(`(async()=>{
    const grp=document.querySelector('[data-entity-id="college-1"]');
    grp.scrollIntoView({block:'center',inline:'center'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const h=document.querySelector('.editor-resize-overlay [data-rotate-handle="true"]');
    const hr=h?.getBoundingClientRect();
    const gr=grp.getBoundingClientRect();
    return {
      hasHandle: Boolean(h),
      hasPanelInput: Boolean(document.querySelector('[data-property-key="font.rotate"] input')),
      belowWholeGroup: Boolean(hr && hr.top >= gr.bottom - 2),
      center: hr ? { x: Math.round(hr.left + hr.width / 2), y: Math.round(hr.top + hr.height / 2) } : null
    };
  })()`)
  assert(collegeRotateCheck.hasHandle && collegeRotateCheck.hasPanelInput && collegeRotateCheck.belowWholeGroup, `College 1-paket rotate handle/input invalid: ${JSON.stringify(collegeRotateCheck)}`)
  await setInput('font.rotate', -9)
  const collegeRotatedShot = await saveShot('college-group-rotated.png')

  // 3. SHS 1-paket text block rotate (via child selection shs-1-description)
  await selectEntity('shs-1-description')
  await ensureCategoryOpen('font')
  await setInput('font.rotate', 7)

  // 4. Experience 1, 2, 3 text blocks rotate independently (without touching their photo frames!)
  await selectEntity('klinik-1-description')
  await ensureCategoryOpen('font')
  await setInput('font.rotate', -6)

  await selectEntity('klinik-2-description')
  await ensureCategoryOpen('font')
  await setInput('font.rotate', 5)

  await selectEntity('klinik-3-description')
  await ensureCategoryOpen('font')
  await setInput('font.rotate', -4)

  const rotateAudit = await evaluate(`(()=>{
    const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return {
      scroll: getComputedStyle(document.querySelector('[data-entity-id="education-scroll-cue"]')).rotate,
      collegeGroup: getComputedStyle(document.querySelector('[data-entity-id="college-1"]')).rotate,
      shsGroup: getComputedStyle(document.querySelector('[data-entity-id="shs-1"]')).rotate,
      k1: getComputedStyle(document.querySelector('[data-entity-id="klinik-1"]')).rotate,
      k2: getComputedStyle(document.querySelector('[data-entity-id="klinik-2"]')).rotate,
      k3: getComputedStyle(document.querySelector('[data-entity-id="klinik-3"]')).rotate,
      f1: getComputedStyle(document.querySelector('[data-photo-area-id="experience-frame-klinik-1"]')).rotate,
      f2: getComputedStyle(document.querySelector('[data-photo-area-id="experience-frame-klinik-2"]')).rotate,
      childOwnRot: ed.draftSnapshot.layout['college-1-school']?.rotation ?? null
    };
  })()`)
  assert(
    rotateAudit.scroll === '-14deg'
    && rotateAudit.collegeGroup === '-9deg'
    && rotateAudit.shsGroup === '7deg'
    && rotateAudit.k1 === '-6deg'
    && rotateAudit.k2 === '5deg'
    && rotateAudit.k3 === '-4deg'
    && rotateAudit.f1 === 'none'
    && rotateAudit.f2 === 'none'
    && rotateAudit.childOwnRot === null,
    `Group text rotations did not apply cleanly or leaked: ${JSON.stringify(rotateAudit)}`
  )

  // 5. Media Library picker selected card highlight clarity check
  await selectEntity('experience-frame-klinik-1')
  await ensureCategoryOpen('media')
  await evaluate(`document.querySelector('[data-property-key="media.slotUpload"] button').click()`)
  await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-card-id]'))`)
  await evaluate(`document.querySelector('.asset-picker [data-asset-card-id]').click()`)
  await settle(160)
  const pickerHighlight = await evaluate(`(()=>{
    const card=document.querySelector('.asset-picker .asset-card.is-selected');
    const badge=card?.querySelector('.asset-selected-badge');
    const cs=card ? getComputedStyle(card) : null;
    return {
      borderWidth: cs?.borderTopWidth,
      borderColor: cs?.borderTopColor,
      bg: cs?.backgroundColor,
      boxShadow: cs?.boxShadow,
      badgeText: badge?.textContent?.trim() ?? ''
    };
  })()`)
  assert(
    pickerHighlight.borderWidth === '3px'
    && pickerHighlight.borderColor === 'rgb(158, 42, 59)'
    && pickerHighlight.badgeText === 'Selected',
    `Selected asset highlight not bold/clear enough: ${JSON.stringify(pickerHighlight)}`
  )
  const pickerShot = await saveShot('picker-selected-highlight.png')
  await evaluate(`document.querySelector('.asset-picker .close-button').click()`)
  await waitFor(`!document.querySelector('.asset-picker')`)

  // Save Draft -> Publish -> Navigate to Guest Home
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim() === 'Saved'`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-confirm'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`!document.querySelector('.publish-confirm')`)
  await settle(300)

  await evaluate(`location.hash = '#/'`)
  await waitFor(`Boolean(document.querySelector('.guest-home') && !document.querySelector('.edit-page'))`)
  await settle(350)

  // 6. Guest Verification: persisted rotations + Certificate single-open accordion + stable Camera POV + Download button inside photo box!
  const guestRotations = await evaluate(`({
    scroll: getComputedStyle(document.querySelector('[data-entity-id="education-scroll-cue"]')).rotate,
    college: getComputedStyle(document.querySelector('[data-entity-id="college-1"]')).rotate,
    shs: getComputedStyle(document.querySelector('[data-entity-id="shs-1"]')).rotate,
    k1: getComputedStyle(document.querySelector('[data-entity-id="klinik-1"]')).rotate,
    k2: getComputedStyle(document.querySelector('[data-entity-id="klinik-2"]')).rotate,
    k3: getComputedStyle(document.querySelector('[data-entity-id="klinik-3"]')).rotate
  })`)
  assert(
    guestRotations.scroll === '-14deg'
    && guestRotations.college === '-9deg'
    && guestRotations.shs === '7deg'
    && guestRotations.k1 === '-6deg'
    && guestRotations.k2 === '5deg'
    && guestRotations.k3 === '-4deg',
    `Guest rotations missing: ${JSON.stringify(guestRotations)}`
  )

  // Open Certificate A on Guest -> verify download button sits cleanly INSIDE .slide-container!
  await evaluate(`document.querySelector('#certificate')?.scrollIntoView({block:'start'})`)
  await settle(250)
  await evaluate(`document.querySelector('[data-certificate-id="cert-a"] .card-header').click()`)
  await waitFor(`Boolean(document.querySelector('[data-certificate-id="cert-a"].is-expanded .cert-download-btn'))`)
  await settle(520)

  const downloadPosAudit = await evaluate(`(()=>{
    const card=document.querySelector('[data-certificate-id="cert-a"]');
    const body=card.querySelector('.card-body');
    const slide=card.querySelector('.slide-container');
    const dots=card.querySelector('.dots-inside');
    const side=card.querySelector('.side');
    const btn=card.querySelector('.cert-download-btn');
    const sr=slide.getBoundingClientRect();
    const dr=dots.getBoundingClientRect();
    const br=btn.getBoundingClientRect();
    return {
      isDotsInsideSlide: slide.contains(dots),
      dotsInsideBottom: dr.bottom <= sr.bottom && dr.top > sr.top,
      isBtnInsideSide: Boolean(side && body && side.contains(btn)),
      btnBelowDetailOrTabs: br.left > sr.right,
      btnNoShadow: getComputedStyle(btn).boxShadow === 'none',
      expandedCount: document.querySelectorAll('.certificate-card.is-expanded').length
    };
  })()`)
  assert(
    downloadPosAudit.isDotsInsideSlide
    && downloadPosAudit.dotsInsideBottom
    && downloadPosAudit.isBtnInsideSide
    && downloadPosAudit.btnBelowDetailOrTabs
    && downloadPosAudit.btnNoShadow
    && downloadPosAudit.expandedCount === 1,
    `Varian 2B card body placement invalid: ${JSON.stringify(downloadPosAudit)}`
  )
  await evaluate(`document.querySelector('[data-certificate-id="cert-a"] .slide-container')?.scrollIntoView({block:'center'})`)
  await settle(200)
  const certDownloadShot = await saveShot('cert-download-inside.png')

  // Scroll so cert-b is in viewport (~420px from top) while cert-a is STILL open above it, settle, THEN measure beforeTop right at click!
  await evaluate(`(async()=>{
    const certB=document.querySelector('[data-certificate-id="cert-b"]');
    const delta = certB.getBoundingClientRect().top - 420;
    const detail = { delta, handled: false };
    window.dispatchEvent(new CustomEvent('portfolio:sync-scroll-delta', { detail }));
    if (!detail.handled) window.scrollBy(0, delta);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  })()`)
  await settle(200)
  const beforeSwitch = await evaluate(`(()=>{
    const certB=document.querySelector('[data-certificate-id="cert-b"]');
    return {
      beforeTop: Math.round(certB.getBoundingClientRect().top),
      beforeScrollY: Math.round(window.scrollY)
    };
  })()`)

  await evaluate(`document.querySelector('[data-certificate-id="cert-b"] .card-header').click()`)
  await settle(620)

  const afterSwitch = await evaluate(`(()=>{
    const certA=document.querySelector('[data-certificate-id="cert-a"]');
    const certB=document.querySelector('[data-certificate-id="cert-b"]');
    return {
      certAExpanded: certA.classList.contains('is-expanded'),
      certBExpanded: certB.classList.contains('is-expanded'),
      expandedCount: document.querySelectorAll('.certificate-card.is-expanded').length,
      afterTop: Math.round(certB.getBoundingClientRect().top),
      afterScrollY: Math.round(window.scrollY)
    };
  })()`)
  const cameraDriftPx = Math.abs(afterSwitch.afterTop - beforeSwitch.beforeTop)
  assert(
    !afterSwitch.certAExpanded
    && afterSwitch.certBExpanded
    && afterSwitch.expandedCount === 1
    && cameraDriftPx <= 8,
    `Single-open accordion or Camera POV stabilization failed! before=${JSON.stringify(beforeSwitch)} after=${JSON.stringify(afterSwitch)} drift=${cameraDriftPx}px`
  )

  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'req203-rotate-picker-cert-pov-runtime',
    scrollDragCheck,
    collegeRotateCheck,
    rotateAudit,
    pickerHighlight,
    guestRotations,
    downloadPosAudit,
    beforeSwitch,
    afterSwitch,
    cameraDriftPx,
    shots: { collegeRotatedShot, pickerShot, certDownloadShot }
  }, null, 2))
} finally {
  try { ws?.close() } catch {}
  try { chrome?.kill() } catch {}
  try { vite?.kill() } catch {}
  await wait(300)
  await rm(profilePath, { recursive: true, force: true }).catch(() => {})
}

