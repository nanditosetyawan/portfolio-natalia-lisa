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

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-button-panel-'))
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Button panel runtime failure: ${message}`)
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
    '--window-size=1600,1000', baseUrl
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

  await send('Runtime.enable')
  await send('Page.enable')
  await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__)`)

  await evaluate(`(async()=>{
    const auth = (await import('/src/stores/auth.ts')).useAuthStore();
    auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false });
    await (await import('/src/router/index.ts')).default.push('/admin/edit');
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('.edit-page') && document.querySelector('[data-editor-object-id="about-cta-learn-more"]'))`)

  const selectEntity = async (entityId) => evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const obj=editor.objects.find(o=>o.id===${JSON.stringify(entityId)});
    const sectionSel=document.querySelector('#section-select');
    if(sectionSel){sectionSel.value=obj.section;sectionSel.dispatchEvent(new Event('change',{bubbles:true}));await tick();}
    const entSel=document.querySelector('#entity-select');
    if(entSel){entSel.value=obj.id;entSel.dispatchEvent(new Event('change',{bubbles:true}));await tick();}
    const categories=[...document.querySelectorAll('.property-group[data-property-category]')].map(g=>g.dataset.propertyCategory);
    const activeToggle=document.querySelector('.property-group[data-property-category="'+editor.activeAccordion+'"] .accordion-toggle');
    return {
      selected:editor.selectedObjectId,
      type:editor.selectedObjectType,
      activeAccordion:editor.activeAccordion,
      categories,
      hasButtonPanel:categories.includes('button'),
      activeTitle:activeToggle?.querySelector('span')?.textContent?.trim()??null
    };
  })()`)

  // 1. Verify BUTTON panel NEVER appears when selecting non-buttons or social icon links
  for (const nonButtonId of ['portfolio-section-bg', 'portfolio-hero', 'portfolio-profile-media', 'about-frame-main', 'contact-detail-wa']) {
    const state = await selectEntity(nonButtonId)
    assert(!state.hasButtonPanel, `Non-button ${nonButtonId} unexpectedly showed BUTTON panel: ${JSON.stringify(state)}`)
  }

  // 2. Select About CTA (LEARN MORE ->) and verify BUTTON panel opens automatically
  const btnState = await selectEntity('about-cta-learn-more')
  assert(
    btnState.selected === 'about-cta-learn-more'
      && btnState.type === 'Button'
      && btnState.activeAccordion === 'button'
      && btnState.activeTitle === 'BUTTON'
      && btnState.hasButtonPanel
      && !btnState.categories.includes('font'),
    `Button selection did not open exclusive BUTTON panel: ${JSON.stringify(btnState)}`
  )

  const initialBtnInspect = await evaluate(`(()=>{
    const panel=document.querySelector('[data-property-category="button"]');
    const textVal=(key)=>panel.querySelector('[data-property-key="'+key+'"] .color-summary > span:last-child')?.textContent?.trim()??null;
    const selectVal=(key)=>panel.querySelector('[data-property-key="'+key+'"] select')?.value??null;
    const inputVal=(key)=>panel.querySelector('[data-property-key="'+key+'"] input')?.value??null;
    const labels=[...panel.querySelectorAll('.property-field > span:first-child')].map(n=>n.textContent.trim());
    return {
      labels,
      buttonColor:textVal('effects.background'),
      fontColor:textVal('font.color'),
      fontFamily:selectVal('font.family'),
      fontWeight:selectVal('runtime.fontWeight'),
      fontSize:inputVal('font.size'),
      buttonWidth:inputVal('position.width'),
      buttonHeight:inputVal('position.height'),
      hasShadow:Boolean(panel.querySelector('[data-property-key="effects.shadow"]')),
      hasButtonHover:Boolean(panel.querySelector('[data-property-key="button.hoverBackground"]')),
      hasFontHover:Boolean(panel.querySelector('[data-property-key="font.hover"]')),
      hasStyle:Boolean(panel.querySelector('[data-property-key="font.style"]'))
    };
  })()`)
  assert(initialBtnInspect.buttonColor === '#ff9a86', `Initial button color mismatch: ${initialBtnInspect.buttonColor}`)
  assert(initialBtnInspect.fontColor === '#ffffff', `Initial font color mismatch: ${initialBtnInspect.fontColor}`)
  assert(initialBtnInspect.fontFamily.includes('Inter'), `Initial font family mismatch: ${initialBtnInspect.fontFamily}`)
  assert(initialBtnInspect.fontWeight === '700', `Initial font weight mismatch: ${initialBtnInspect.fontWeight}`)
  assert(initialBtnInspect.hasShadow && initialBtnInspect.hasButtonHover && initialBtnInspect.hasFontHover && initialBtnInspect.hasStyle, `Missing required button controls: ${JSON.stringify(initialBtnInspect)}`)

  if (process.env.SAVE_BUTTON_SHOTS) {
    await evaluate(`document.querySelector('[data-editor-object-id="about-cta-learn-more"]')?.scrollIntoView({block:'center'})`)
    await wait(120)
    const shotInitial = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(path.join(process.env.SAVE_BUTTON_SHOTS, 'button-panel-initial.png'), Buffer.from(shotInitial.data, 'base64'))
  }

  // 3. Mutate Button color, Font color, Hover background, Font hover, Font style, Size, Button dimensions, Radius, Shadow
  const mutation = await evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const panel=document.querySelector('[data-property-category="button"]');
    const setColor=async(key,val)=>{
      const f=panel.querySelector('[data-property-key="'+key+'"]');
      const cb=f.querySelector('input[type="checkbox"]');
      if(cb && !cb.checked){cb.click();await tick();}
      f.querySelector('.color-summary').click();await tick();
      const hex=f.querySelector('.color-popover .picker-head label input');
      hex.value=val;hex.dispatchEvent(new Event('change',{bubbles:true}));await tick();
      f.querySelector('.color-summary').click();await tick();
    };
    const setInput=async(key,val)=>{
      const inp=panel.querySelector('[data-property-key="'+key+'"] input[type="number"], [data-property-key="'+key+'"] input[type="text"]');
      inp.value=String(val);inp.dispatchEvent(new Event('input',{bubbles:true}));inp.dispatchEvent(new Event('change',{bubbles:true}));await tick();
    };
    const setSelect=async(key,val)=>{
      const sel=panel.querySelector('[data-property-key="'+key+'"] select');
      sel.value=val;sel.dispatchEvent(new Event('change',{bubbles:true}));await tick();
    };

    await setColor('effects.background', '#1b4332');
    await setColor('font.color', '#fefae0');
    await setColor('button.hoverBackground', '#7b2329');
    await setColor('font.hover', '#ffd166');
    await setSelect('font.family', "Georgia, 'Times New Roman', serif");
    await setInput('font.size', 20);
    await setSelect('runtime.fontWeight', '600');
    panel.querySelectorAll('[data-property-key="font.style"] button')[1].click();await tick();
    await setInput('position.width', 260);
    await setInput('position.height', 60);
    await setInput('effects.radius', 14);
    const shadowToggle=panel.querySelector('[data-property-key="effects.shadow"] input[type="checkbox"]');
    if(!shadowToggle.checked){shadowToggle.click();await tick();}

    const el=document.querySelector('[data-editor-object-id="about-cta-learn-more"]');
    const cs=getComputedStyle(el);
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    return {
      computed:{
        bg:cs.backgroundColor,
        color:cs.color,
        font:cs.fontFamily,
        fontSize:cs.fontSize,
        weight:cs.fontWeight,
        style:cs.fontStyle,
        width:cs.width,
        height:cs.height,
        radius:cs.borderRadius,
        shadow:cs.boxShadow,
        hoverBgVar:el.style.getPropertyValue('--snapshot-runtime-hover-bg'),
        hoverBgClass:el.classList.contains('snapshot-runtime-button-hover'),
        hoverTextVar:el.style.getPropertyValue('--snapshot-runtime-hover-color')
      },
      otherContactCtaUntouched:{
        btn:editor.draftSnapshot.buttons['contact-cta']??null,
        typo:editor.draftSnapshot.typography['contact-cta']??null
      }
    };
  })()`)
  assert(
    mutation.computed.bg === 'rgb(27, 67, 50)'
      && mutation.computed.color === 'rgb(254, 250, 224)'
      && mutation.computed.font.includes('Georgia')
      && mutation.computed.fontSize === '20px'
      && mutation.computed.weight === '600'
      && mutation.computed.style === 'italic'
      && mutation.computed.width === '260px'
      && mutation.computed.height === '60px'
      && mutation.computed.radius === '14px'
      && mutation.computed.shadow !== 'none'
      && mutation.computed.hoverBgVar === '#7b2329'
      && mutation.computed.hoverBgClass
      && mutation.computed.hoverTextVar === '#ffd166',
    `Button mutations did not apply cleanly: ${JSON.stringify(mutation.computed)}`
  )
  assert(
    Object.keys(mutation.otherContactCtaUntouched.btn ?? {}).length === 0
      && Object.keys(mutation.otherContactCtaUntouched.typo ?? {}).length === 0,
    `Button edits leaked to other buttons in snapshot: ${JSON.stringify(mutation.otherContactCtaUntouched)}`
  )

  if (process.env.SAVE_BUTTON_SHOTS) {
    const shotEdited = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(path.join(process.env.SAVE_BUTTON_SHOTS, 'button-panel-edited.png'), Buffer.from(shotEdited.data, 'base64'))
  }

  // 4. Verify Snapshot DB round-trip & Guest hydration does NOT break or overwrite siblings
  const roundTrip = await evaluate(`(async()=>{
    const model=await import('/src/editor/editorSnapshot.ts');
    const repos=await import('/src/repositories/editorRevisionRepository.ts');
    const guest=await import('/src/runtime/publishedSnapshotDom.ts');
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const serialized=model.serializeEditorSnapshot(editor.draftSnapshot);
    const restored=model.deserializeEditorSnapshot(serialized);
    const repo=new repos.InMemoryEditorRevisionRepository();
    repo.seedPublished(model.createEditorSnapshot((await import('/src/data/default/site.ts')).createDefaultSiteSnapshot()), 1);
    const draft=await repo.saveDraft({snapshot:restored,mediaReferences:[],expectedBaseRevision:1,createNew:true});
    const pub=await repo.publishDraft({draftRevisionId:draft.revision.id,expectedPublishedRevision:1,expectedDraftLockVersion:draft.revision.lock_version,note:'button test'});
    const root=document.createElement('div');
    const a=document.createElement('a');a.dataset.entityId='about-cta-learn-more';
    const b=document.createElement('a');b.dataset.entityId='contact-cta';
    root.append(a,b);
    guest.applyPublishedSnapshotDom(root,pub.snapshot);
    return {
      valid:model.validateEditorSnapshot(restored).valid,
      publishedButtonBg:pub.snapshot.buttons['about-cta-learn-more']?.backgroundColor??null,
      publishedHoverBg:pub.snapshot.buttons['about-cta-learn-more']?.hoverBackgroundColor??null,
      guestAStyle:{
        bg:a.style.backgroundColor,
        color:a.style.color,
        hoverBg:a.style.getPropertyValue('--snapshot-runtime-hover-bg'),
        hasHoverClass:a.classList.contains('snapshot-runtime-button-hover'),
        shadow:a.style.boxShadow
      },
      guestBStyle:{bg:b.style.backgroundColor,color:b.style.color}
    };
  })()`)
  assert(
    roundTrip.valid
      && roundTrip.publishedButtonBg === '#1b4332'
      && roundTrip.publishedHoverBg === '#7b2329'
      && roundTrip.guestAStyle.hoverBg === '#7b2329'
      && roundTrip.guestAStyle.hasHoverClass
      && Boolean(roundTrip.guestAStyle.shadow)
      && roundTrip.guestBStyle.bg === ''
      && roundTrip.guestBStyle.color === '',
    `DB round-trip / Guest hydration failed or leaked: ${JSON.stringify(roundTrip)}`
  )

  console.log(JSON.stringify({ status: 'PASS', scope: 'button-panel-runtime', initialBtnInspect, mutation, roundTrip }, null, 2))
} finally {
  try { socket?.close() } catch { /* best effort */ }
  stopChildren()
  await wait(200)
  try { await rm(profilePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }) } catch { /* lock cleanup */ }
}

