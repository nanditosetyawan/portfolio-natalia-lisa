import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5209'
const cdpPort = 9369
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-cert-lock-zindex-'))
const shotDir = process.env.CERT_ZINDEX_SHOT_DIR || path.join(tmpdir(), 'portfolio-cert-zindex-shots')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Certificate lock & z-index failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5209', '--strictPort'], {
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
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5209'))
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

  async function dragBySelector(selector, dx, dy) {
    const pt = await evaluate(`(()=>{
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`)
    assert(Boolean(pt), `Drag target missing: ${selector}`)
    await settle(80)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', buttons: 1, clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x + Math.round(dx / 2), y: pt.y + Math.round(dy / 2), button: 'left', buttons: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x + dx, y: pt.y + dy, button: 'left', buttons: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x + dx, y: pt.y + dy, button: 'left', buttons: 0, clickCount: 1 })
    await settle(140)
  }

  async function clickLayerButton(category, key) {
    const clicked = await evaluate(`(async()=>{
      const header = document.querySelector('[data-property-category="${category}"] .category-header');
      if (header && header.getAttribute('aria-expanded') === 'false') header.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const btn = document.querySelector('[data-property-category="${category}"] [data-property-key="${key}"] button');
      if (!btn || btn.disabled) return false;
      btn.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    assert(clicked, `Layer button ${category}/${key} missing or disabled`)
    await settle(120)
  }

  async function hitTestOverlap(imgSelector, cardSelector) {
    return evaluate(`(async()=>{
      const img = document.querySelector(${JSON.stringify(imgSelector)});
      const card = document.querySelector(${JSON.stringify(cardSelector)});
      if (!img || !card) return { error: 'missing', hasImg: Boolean(img), hasCard: Boolean(card) };
      card.scrollIntoView({ block: 'center', inline: 'center' });
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const ri = img.getBoundingClientRect();
      const rc = card.getBoundingClientRect();
      const left = Math.max(ri.left, rc.left);
      const right = Math.min(ri.right, rc.right);
      const top = Math.max(ri.top, rc.top);
      const bottom = Math.min(ri.bottom, rc.bottom);
      if (right <= left + 2 || bottom <= top + 2) return { error: 'no-overlap', ri, rc };
      const x = Math.round((left + right) / 2);
      const y = Math.round((top + bottom) / 2);
      const stack = document.elementsFromPoint(x, y).filter((el) => el === img || el === card || card.contains(el));
      const topEl = stack[0] ?? null;
      const winner = !topEl ? 'none' : (topEl === img ? 'IMG' : 'CARD');
      return {
        winner,
        zImg: getComputedStyle(img).zIndex,
        zCard: getComputedStyle(card).zIndex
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
  await evaluate(`(async()=>{
    const auth = (await import('/src/stores/auth.ts')).useAuthStore();
    auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false });
    await (await import('/src/router/index.ts')).default.push('/admin/edit');
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('.edit-page [data-editor-object-id="cert-a"]'))`)
  await settle(250)

  // 1. Certificate cards MUST be position-locked (no drag, no arrow nudge, no X/Y, legacy layout ignored, content editable)
  await selectEntity('cert-a')
  const cardPolicy = await evaluate(`(()=>{
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const certA = editor.objects.find(o => o.id === 'cert-a');
    const keys = [...document.querySelectorAll('[data-property-key]')].map(n => n.dataset.propertyKey);
    return {
      hasPositionCap: Boolean(certA?.capabilities.includes('position')),
      hasPositionControl: keys.some(k => k.startsWith('position.') || k.startsWith('layer.')),
      resizeHandles: document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length,
      rotateHandles: document.querySelectorAll('.editor-resize-overlay [data-rotate-handle]').length
    };
  })()`)
  assert(
    !cardPolicy.hasPositionCap && !cardPolicy.hasPositionControl && cardPolicy.resizeHandles === 0 && cardPolicy.rotateHandles === 0,
    `cert-a still exposes drag/position/handles: ${JSON.stringify(cardPolicy)}`
  )

  // Seed legacy saved layout x/y onto cert-a to verify runtime ignores it and keeps cards aligned
  const alignmentAfterLegacySeed = await evaluate(`(async()=>{
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    editor.draftSnapshot.layout['cert-a'] = { ...(editor.draftSnapshot.layout['cert-a'] ?? {}), x: 180, y: 60 };
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const a = document.querySelector('[data-certificate-id="cert-a"]').getBoundingClientRect();
    const b = document.querySelector('[data-certificate-id="cert-b"]').getBoundingClientRect();
    return { aLeft: Math.round(a.left), bLeft: Math.round(b.left), diff: Math.abs(a.left - b.left) };
  })()`)
  assert(alignmentAfterLegacySeed.diff < 2, `cert-a drifted from cert-b alignment: ${JSON.stringify(alignmentAfterLegacySeed)}`)

  // Try mouse drag on cert-a AND on cert-a-title AND arrow key nudge
  const cardRelPos = () => evaluate(`(()=>{
    const sec = document.querySelector('[data-editor-section-id="certificate"]').getBoundingClientRect();
    const card = document.querySelector('[data-certificate-id="cert-a"]');
    const r = card.getBoundingClientRect();
    return { left: r.left - sec.left, top: r.top - sec.top, translate: getComputedStyle(card).translate };
  })()`)
  const beforeDrag = await cardRelPos()
  await dragBySelector('[data-certificate-id="cert-a"]', 140, 50)
  await dragBySelector('[data-entity-id="cert-a-title"]', -120, 40)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })
  await selectEntity('cert-a')
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 })
  await settle(250)
  const afterDrag = await cardRelPos()
  assert(
    Math.abs(afterDrag.left - beforeDrag.left) < 1 && Math.abs(afterDrag.top - beforeDrag.top) < 1 && afterDrag.translate === 'none',
    `cert-a moved on drag/nudge! before=${JSON.stringify(beforeDrag)} after=${JSON.stringify(afterDrag)}`
  )

  // Verify cert-a-title content editing STILL works
  await selectEntity('cert-a-title')
  const titleUpdated = await evaluate(`(async()=>{
    const header = document.querySelector('[data-property-category="content"] .category-header');
    if (header && header.getAttribute('aria-expanded') === 'false') header.click();
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const input = document.querySelector('[data-property-category="content"] input');
    if (!input) return false;
    input.value = 'SERTIF A LOCKED';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return document.querySelector('[data-entity-id="cert-a-title"]')?.textContent?.trim() === 'SERTIF A LOCKED';
  })()`)
  assert(titleUpdated, 'Editing cert-a-title text content stopped working')

  // 2. Insert dynamic image in Certificate section and verify layering IN FRONT OF and BEHIND cert-a
  async function insertCertDynamicImage() {
    await selectEntity('certificate-section-bg')
    await evaluate(`(async()=>{
      const header = document.querySelector('[data-property-category="media"] .category-header');
      if (header && header.getAttribute('aria-expanded') === 'false') header.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const btn = document.querySelector('[data-property-key="media.choose"] button');
      if (!btn) throw new Error('Choose from Media button missing on certificate-section-bg');
      btn.click();
    })()`)
    await waitFor(`Boolean(document.querySelector('.asset-picker [data-asset-card-id="media-profile-primary"]'))`)
    await evaluate(`document.querySelector('.asset-picker [data-asset-card-id="media-profile-primary"]').click()`)
    await settle(80)
    await evaluate(`document.querySelector('.asset-picker footer button.primary').click()`)
    await waitFor(`!document.querySelector('.asset-picker')`)
    await settle(150)
    return evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').selectedObjectId`)
  }

  const img1Id = await insertCertDynamicImage()
  assert(Boolean(img1Id), 'Failed to insert first dynamic image into Certificate')

  // Position img1 overlapping cert-a (slightly protruding top-left so both card and image are visually obvious)
  const img1StartZ = await evaluate(`(async()=>{
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const sec = document.querySelector('[data-editor-section-id="certificate"]').getBoundingClientRect();
    const card = document.querySelector('[data-certificate-id="cert-a"]').getBoundingClientRect();
    const scale = sec.width / document.querySelector('[data-editor-section-id="certificate"]').offsetWidth || 1;
    const x = Math.round((card.left - sec.left) / scale - 70);
    const y = Math.round((card.top - sec.top) / scale - 55);
    editor.setProperties(${JSON.stringify(img1Id)}, [
      { propertyPath: 'layout.${img1Id}.x', nextValue: x },
      { propertyPath: 'layout.${img1Id}.y', nextValue: y },
      { propertyPath: 'layout.${img1Id}.width', nextValue: 260 },
      { propertyPath: 'layout.${img1Id}.height', nextValue: 220 }
    ], { interaction: 'test-position' }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return Number(getComputedStyle(document.querySelector('[data-snapshot-instance-id="${img1Id}"]')).zIndex);
  })()`)
  assert(img1StartZ > 10, `img1 should spawn above cert-a (z=10), got z=${img1StartZ}`)

  const img1Sel = `[data-snapshot-instance-id="${img1Id}"]`
  const cardASel = `[data-certificate-id="cert-a"]`

  const frontHit = await hitTestOverlap(img1Sel, cardASel)
  assert(frontHit.winner === 'IMG', `Expected img1 IN FRONT of cert-a initially: ${JSON.stringify(frontHit)}`)
  const shotFront = await saveShot('cert-zindex-front.png')

  // Send Back once -> MUST move cleanly BEHIND cert-a (z=9 < 10, still above decor z=3)
  await selectEntity(img1Id)
  await clickLayerButton('media', 'layer.sendBack')
  const behindHit = await hitTestOverlap(img1Sel, cardASel)
  assert(
    behindHit.winner === 'CARD' && Number(behindHit.zImg) === 9 && Number(behindHit.zCard) === 10,
    `Expected img1 BEHIND cert-a at z=9 after 1 Send Back: ${JSON.stringify(behindHit)}`
  )
  const shotBehind = await saveShot('cert-zindex-behind.png')

  // Second Send Back MUST stay at z=9 (no phantom card children at z=0!)
  await selectEntity(img1Id)
  await clickLayerButton('media', 'layer.sendBack')
  const behindAgain = await hitTestOverlap(img1Sel, cardASel)
  assert(
    behindAgain.winner === 'CARD' && Number(behindAgain.zImg) === 9,
    `Second Send Back drifted below z=9 (phantom children?): ${JSON.stringify(behindAgain)}`
  )

  // Bring Front once -> MUST return cleanly IN FRONT of cert-a (z=11 > 10)
  await selectEntity(img1Id)
  await clickLayerButton('media', 'layer.bringFront')
  const backToFrontHit = await hitTestOverlap(img1Sel, cardASel)
  assert(
    backToFrontHit.winner === 'IMG' && Number(backToFrontHit.zImg) === 11 && Number(backToFrontHit.zCard) === 10,
    `Expected img1 IN FRONT of cert-a at z=11 after 1 Bring Front: ${JSON.stringify(backToFrontHit)}`
  )

  // 3. Two dynamic images + cert-a: step img2 behind img1 (still in front of card), then behind card!
  const img2Id = await insertCertDynamicImage()
  const img2Sel = `[data-snapshot-instance-id="${img2Id}"]`
  await evaluate(`(async()=>{
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const sec = document.querySelector('[data-editor-section-id="certificate"]').getBoundingClientRect();
    const card = document.querySelector('[data-certificate-id="cert-a"]').getBoundingClientRect();
    const scale = sec.width / document.querySelector('[data-editor-section-id="certificate"]').offsetWidth || 1;
    const x = Math.round((card.left - sec.left) / scale + 60);
    const y = Math.round((card.top - sec.top) / scale - 45);
    editor.setProperties(${JSON.stringify(img2Id)}, [
      { propertyPath: 'layout.${img2Id}.x', nextValue: x },
      { propertyPath: 'layout.${img2Id}.y', nextValue: y },
      { propertyPath: 'layout.${img2Id}.width', nextValue: 260 },
      { propertyPath: 'layout.${img2Id}.height', nextValue: 220 }
    ], { interaction: 'test-position-2' }, 'SET_PROPERTY');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  })()`)
  await selectEntity(img2Id)
  await clickLayerButton('media', 'layer.sendBack')
  const img2Between = await hitTestOverlap(img2Sel, cardASel)
  const img2VsImg1 = await hitTestOverlap(img2Sel, img1Sel)
  assert(
    img2Between.winner === 'IMG' && img2VsImg1.winner === 'CARD',
    `Expected img2 behind img1 yet STILL in front of cert-a: card=${JSON.stringify(img2Between)} img1=${JSON.stringify(img2VsImg1)}`
  )
  await selectEntity(img2Id)
  await clickLayerButton('media', 'layer.sendBack')
  const img2BehindCard = await hitTestOverlap(img2Sel, cardASel)
  const img1StillFront = await hitTestOverlap(img1Sel, cardASel)
  assert(
    img2BehindCard.winner === 'CARD' && img1StillFront.winner === 'IMG',
    `Expected img2 BEHIND cert-a while img1 stays IN FRONT: img2=${JSON.stringify(img2BehindCard)} img1=${JSON.stringify(img1StillFront)}`
  )

  // 4. Save Draft -> Publish -> verify Guest Home preserves card alignment & both image layers!
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)
  const beforePub = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').publishedRevisionNumber`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-modal'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`(()=>{const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');return !ed.isPublishing && ed.publishedRevisionNumber===${(beforePub ?? 0) + 1} && !document.querySelector('.publish-modal')})()`, 30000)
  await evaluate(`(async()=>{
    await (await import('/src/router/index.ts')).default.push({ name: 'home' });
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('#certificate [data-snapshot-instance-id="${img2Id}"]'))`)
  await settle(250)

  const guestAudit = await evaluate(`(async()=>{
    const cardA = document.querySelector('#certificate [data-certificate-id="cert-a"]');
    const cardB = document.querySelector('#certificate [data-certificate-id="cert-b"]');
    cardA.scrollIntoView({ block: 'center', inline: 'center' });
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const a = cardA.getBoundingClientRect();
    const b = cardB.getBoundingClientRect();
    return { alignDiff: Math.abs(a.left - b.left) };
  })()`)
  const guestImg1 = await hitTestOverlap(`#certificate ${img1Sel}`, `#certificate ${cardASel}`)
  const guestImg2 = await hitTestOverlap(`#certificate ${img2Sel}`, `#certificate ${cardASel}`)
  assert(
    guestAudit.alignDiff < 2 && guestImg1.winner === 'IMG' && guestImg2.winner === 'CARD',
    `Guest Home mismatch: align=${JSON.stringify(guestAudit)} img1=${JSON.stringify(guestImg1)} img2=${JSON.stringify(guestImg2)}`
  )
  const shotGuest = await saveShot('cert-zindex-guest.png')

  assert(runtimeErrors.length === 0, `Runtime errors encountered: ${JSON.stringify(runtimeErrors)}`)
  console.log(JSON.stringify({
    ok: true,
    cardPolicy,
    alignmentAfterLegacySeed,
    frontHit,
    behindHit,
    backToFrontHit,
    img2Between,
    img2BehindCard,
    img1StillFront,
    guestAudit,
    guestImg1,
    guestImg2,
    shots: { shotFront, shotBehind, shotGuest }
  }, null, 2))
} finally {
  socket?.close()
  stopChildren()
  await rm(profilePath, { recursive: true, force: true }).catch(() => {})
}
