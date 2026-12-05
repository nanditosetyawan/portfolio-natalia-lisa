import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5211'
const cdpPort = 9371
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-req208-'))
const shotDir = process.env.REQ208_SHOT_DIR || path.join(tmpdir(), 'portfolio-req208-shots')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Req208 failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5211', '--strictPort'], {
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
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5211'))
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
    await settle(90)
  }

  async function setSelect(propertyKey, value) {
    const ok = await evaluate(`(async()=>{
      const sel = document.querySelector('[data-property-key="${propertyKey}"] select');
      if (!sel) return false;
      sel.value = ${JSON.stringify(value)};
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    assert(ok, `Select missing for ${propertyKey}`)
    await settle(90)
  }

  async function clickSegment(propertyKey, labelText) {
    const ok = await evaluate(`(async()=>{
      const buttons = [...document.querySelectorAll('[data-property-key="${propertyKey}"] button')];
      const btn = buttons.find(b => b.textContent.trim().toLowerCase() === ${JSON.stringify(labelText.toLowerCase())});
      if (!btn) return false;
      btn.click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return true;
    })()`)
    assert(ok, `Segment ${labelText} missing for ${propertyKey}`)
    await settle(90)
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
    await settle(90)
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
  await waitFor(`Boolean(document.querySelector('.edit-page [data-editor-object-id="contact-detail-field-name"]'))`)
  await settle(250)

  // 1. Verify NO hover, NO shadow, NO rotate, NO position/handles on all 3 fields
  for (const fieldId of ['contact-detail-field-name', 'contact-detail-field-email', 'contact-detail-field-message']) {
    await selectEntity(fieldId)
    const audit = await evaluate(`(()=>{
      const keys = [...document.querySelectorAll('[data-property-key]')].map(n => n.dataset.propertyKey);
      return {
        keys,
        rotateHandles: document.querySelectorAll('.editor-resize-overlay [data-rotate-handle]').length,
        resizeHandles: document.querySelectorAll('.editor-resize-overlay .editor-resize-handle').length
      };
    })()`)
    assert(
      audit.keys.includes('font.family')
        && audit.keys.includes('font.size')
        && audit.keys.includes('font.color')
        && audit.keys.includes('field.backgroundColor')
        && audit.keys.includes('field.placeholderColor')
        && audit.keys.includes('field.placeholderSize')
        && audit.keys.includes('field.placeholderStyle')
        && !audit.keys.includes('font.hover')
        && !audit.keys.includes('font.shadow')
        && !audit.keys.includes('font.rotate')
        && !audit.keys.includes('effects.shadow')
        && !audit.keys.includes('font.positionX')
        && !audit.keys.includes('font.positionY')
        && audit.rotateHandles === 0
        && audit.resizeHandles === 0,
      `Field ${fieldId} control audit failed: ${JSON.stringify(audit)}`
    )
  }

  // 2. Customize all 3 fields completely independently!
  await selectEntity('contact-detail-field-name')
  await ensureCategoryOpen('font')
  await setSelect('font.family', "Georgia, 'Times New Roman', serif")
  await setNumberInput('font.size', 18)
  await setColor('font.color', '#1b4332')
  await setColor('field.backgroundColor', '#e8f5e9')
  await setColor('field.placeholderColor', '#2d6a4f')
  await setNumberInput('field.placeholderSize', 16)
  await clickSegment('field.placeholderStyle', 'Italic')

  await selectEntity('contact-detail-field-email')
  await ensureCategoryOpen('font')
  await setSelect('font.family', "'Impact', 'Arial Black', 'Franklin Gothic Heavy', sans-serif")
  await setNumberInput('font.size', 16)
  await setColor('font.color', '#1d3557')
  await setColor('field.backgroundColor', '#e8f1ff')
  await setColor('field.placeholderColor', '#457b9d')
  await setNumberInput('field.placeholderSize', 12)
  await clickSegment('field.placeholderStyle', 'Normal')

  await selectEntity('contact-detail-field-message')
  await ensureCategoryOpen('font')
  await setSelect('font.family', "'Arial', sans-serif")
  await setNumberInput('font.size', 20)
  await setColor('font.color', '#7b2329')
  await setColor('field.backgroundColor', '#fff3e6')
  await setColor('field.placeholderColor', '#9e2a2b')
  await setNumberInput('field.placeholderSize', 18)
  await clickSegment('field.placeholderStyle', 'Italic')

  await settle(250)

  const readFieldStyles = () => evaluate(`(()=>{
    const inspect = (entityId, inputSel) => {
      const group = document.querySelector('[data-entity-id="' + entityId + '"]');
      const label = group.querySelector('label');
      const input = group.querySelector(inputSel);
      const cg = getComputedStyle(group);
      const cl = getComputedStyle(label);
      const ci = getComputedStyle(input);
      const cp = getComputedStyle(input, '::placeholder');
      return {
        font: ci.fontFamily,
        size: ci.fontSize,
        color: ci.color,
        labelColor: cl.color,
        bg: ci.backgroundColor,
        phColor: cp.color,
        phSize: cp.fontSize,
        phStyle: cp.fontStyle
      };
    };
    return {
      name: inspect('contact-detail-field-name', '#name'),
      email: inspect('contact-detail-field-email', '#email'),
      message: inspect('contact-detail-field-message', '#message')
    };
  })()`)

  const editorStyles = await readFieldStyles()
  assert(
    editorStyles.name.font.includes('Georgia')
      && editorStyles.name.size === '18px'
      && editorStyles.name.color === 'rgb(27, 67, 50)'
      && editorStyles.name.labelColor === 'rgb(27, 67, 50)'
      && editorStyles.name.bg === 'rgb(232, 245, 233)'
      && editorStyles.name.phColor === 'rgb(45, 106, 79)'
      && editorStyles.name.phSize === '16px'
      && editorStyles.name.phStyle === 'italic',
    `Name field mismatch in editor: ${JSON.stringify(editorStyles.name)}`
  )
  assert(
    editorStyles.email.font.includes('Impact')
      && editorStyles.email.size === '16px'
      && editorStyles.email.color === 'rgb(29, 53, 87)'
      && editorStyles.email.labelColor === 'rgb(29, 53, 87)'
      && editorStyles.email.bg === 'rgb(232, 241, 255)'
      && editorStyles.email.phColor === 'rgb(69, 123, 157)'
      && editorStyles.email.phSize === '12px'
      && editorStyles.email.phStyle === 'normal',
    `Email field mismatch in editor: ${JSON.stringify(editorStyles.email)}`
  )
  assert(
    editorStyles.message.font.includes('Arial')
      && editorStyles.message.size === '20px'
      && editorStyles.message.color === 'rgb(123, 35, 41)'
      && editorStyles.message.labelColor === 'rgb(123, 35, 41)'
      && editorStyles.message.bg === 'rgb(255, 243, 230)'
      && editorStyles.message.phColor === 'rgb(158, 42, 43)'
      && editorStyles.message.phSize === '18px'
      && editorStyles.message.phStyle === 'italic',
    `Message field mismatch in editor: ${JSON.stringify(editorStyles.message)}`
  )

  await evaluate(`document.querySelector('.section-message').scrollIntoView({ block: 'center' })`)
  await settle(150)
  const shotEditor = await saveShot('req208-textme-editor.png')

  // Verify EditorSnapshot validates cleanly (zero DB schema errors)
  const snapValid = await evaluate(`(async()=>{
    const model = await import('/src/editor/editorSnapshot.ts');
    const editor = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return model.validateEditorSnapshot(editor.draftSnapshot);
  })()`)
  assert(snapValid.valid, `EditorSnapshot invalid: ${JSON.stringify(snapValid)}`)

  // 3. Save Draft -> Publish -> verify Guest /contact-detail renders all 3 fields independently!
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)
  const beforePub = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').publishedRevisionNumber`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-modal'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`(()=>{const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');return !ed.isPublishing && ed.publishedRevisionNumber===${(beforePub ?? 0) + 1} && !document.querySelector('.publish-modal')})()`, 30000)

  await evaluate(`(async()=>{ await (await import('/src/router/index.ts')).default.push({ name: 'contact-detail' }); return true })()`)
  await waitFor(`Boolean(document.querySelector('.section-message [data-entity-id="contact-detail-field-name"]'))`)
  await settle(250)

  const guestStyles = await readFieldStyles()
  assert(
    JSON.stringify(guestStyles) === JSON.stringify(editorStyles),
    `Guest Contact Detail styles diverged from Editor! editor=${JSON.stringify(editorStyles)} guest=${JSON.stringify(guestStyles)}`
  )

  await evaluate(`document.querySelector('.section-message').scrollIntoView({ block: 'center' })`)
  await settle(150)
  const shotGuest = await saveShot('req208-textme-guest.png')

  // Verify hardcoded factory reset snapshot keeps all 3 fields clean & unpolluted
  const defaultResetClean = await evaluate(`(async()=>{
    const { loadDefaultRuntimeTemplate } = await import('/src/runtime/defaultRuntimeSnapshot.ts');
    const s = loadDefaultRuntimeTemplate().snapshot;
    const ids = ['contact-detail-field-name', 'contact-detail-field-email', 'contact-detail-field-message'];
    return ids.every(id =>
      s.entities.some(e => e.entityId === id)
      && Object.keys(s.typography[id] ?? {}).length === 0
      && s.backgrounds[id]?.color === undefined
      && Object.keys(s.buttons[id] ?? {}).length === 0
    );
  })()`)
  assert(defaultResetClean, 'Default factory reset template is not clean for the 3 Text Me fields!')

  assert(runtimeErrors.length === 0, `Runtime errors encountered: ${JSON.stringify(runtimeErrors)}`)
  console.log(JSON.stringify({ ok: true, editorStyles, guestStyles, defaultResetClean, shots: { shotEditor, shotGuest } }, null, 2))
} finally {
  socket?.close()
  stopChildren()
  await rm(profilePath, { recursive: true, force: true }).catch(() => {})
}
