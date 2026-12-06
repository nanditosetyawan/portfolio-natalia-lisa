import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5193'
const cdpPort = 9353
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Users\\VivoBook\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chromium/Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-font-weight-'))
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Font weight runtime failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5193', '--strictPort'], {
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
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5193'))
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

  const adapterUnit = await evaluate(`(async()=>{
    const reg = await import('/src/editor/propertyRegistry.ts');
    const pres = await import('/src/editor/inspectorPresentation.ts');
    const meta = reg.propertyRegistry.find(p => p.propertyKey === 'runtime.fontWeight');
    const view = pres.resolveInspectorPresentation(meta, 'Text');
    return {
      unsetResolved900: pres.formatInspectorValue(view, '', '900'),
      unsetResolvedBold: pres.formatInspectorValue(view, '', 'bold'),
      unsetResolvedNormal: pres.formatInspectorValue(view, '', 'normal'),
      explicit400Overrides900: pres.formatInspectorValue(view, 400, '900'),
      parsed700: pres.parseInspectorValue(view, '700')
    };
  })()`)
  assert(
    adapterUnit.unsetResolved900 === '900'
      && adapterUnit.unsetResolvedBold === '700'
      && adapterUnit.unsetResolvedNormal === '400'
      && adapterUnit.explicit400Overrides900 === '400'
      && adapterUnit.parsed700 === 700,
    `Adapter logic failed: ${JSON.stringify(adapterUnit)}`
  )

  await evaluate(`(async()=>{
    const auth = (await import('/src/stores/auth.ts')).useAuthStore();
    auth.$patch({ isAdmin: true, isInitialized: true, isLoading: false });
    await (await import('/src/router/index.ts')).default.push('/admin/edit');
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('.edit-page') && document.querySelector('[data-editor-object-id="portfolio-hero"]'))`)

  const fontProbe = await evaluate(`(async()=>{
    await document.fonts.ready;
    await document.fonts.load("300 32px 'Inter'");
    await document.fonts.load("italic 700 32px 'Inter'");
    const weights = [300, 400, 500, 600, 700, 800, 900];
    const inks = {};
    for (const w of weights) {
      const c = document.createElement('canvas');
      c.width = 420; c.height = 90;
      const ctx = c.getContext('2d');
      ctx.font = w + " 44px 'Inter', 'Arial Black', system-ui, sans-serif";
      ctx.fillStyle = '#000';
      ctx.fillText('PORTFOLIO', 4, 60);
      const data = ctx.getImageData(0, 0, 420, 90).data;
      let ink = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 20) ink += data[i];
      inks[w] = ink;
    }
    return {
      inter300: document.fonts.check("300 32px 'Inter'"),
      inter900: document.fonts.check("900 32px 'Inter'"),
      interItalic700: document.fonts.check("italic 700 32px 'Inter'"),
      inks
    };
  })()`)
  assert(fontProbe.inter300 && fontProbe.inter900 && fontProbe.interItalic700, `Inter variable fonts not loaded: ${JSON.stringify(fontProbe)}`)
  const inkList = [300, 400, 500, 600, 700, 800, 900].map((w) => fontProbe.inks[w])
  for (let i = 1; i < inkList.length; i += 1) {
    assert(inkList[i] > inkList[i - 1], `Inter weight progression stalled between step ${i - 1} and ${i}: ${JSON.stringify(fontProbe.inks)}`)
  }

  const readEntityInitialWeight = async (entityId) => evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const obj=editor.objects.find(o=>o.id===${JSON.stringify(entityId)});
    const sectionSel=document.querySelector('#section-select');
    if(sectionSel){sectionSel.value=obj.section;sectionSel.dispatchEvent(new Event('change',{bubbles:true}));await tick();}
    const entSel=document.querySelector('[data-admin-entity-select]');
    if(entSel){entSel.value=obj.id;entSel.dispatchEvent(new Event('change',{bubbles:true}));await tick();}
    if(editor.activeAccordion!=='font'){document.querySelector('[data-property-category="font"] .accordion-toggle')?.click();await tick();}
    const sel=document.querySelector('[data-property-key="runtime.fontWeight"] select');
    const domEl=document.querySelector('[data-editor-object-id="'+obj.id+'"]');
    return {selected:editor.selectedObjectId,dropdown:sel?.value??null,computed:domEl?getComputedStyle(domEl).fontWeight:null};
  })()`)

  const expectedInitial = {
    'portfolio-hero': '900',
    'about': '700',
    'about-cta-learn-more': '700',
    'certificate-section': '900',
    'contact': '900',
    'contact-cta': '900',
    'navigation-brand': '600'
  }
  const initialReads = {}
  for (const [id, expected] of Object.entries(expectedInitial)) {
    const read = await readEntityInitialWeight(id)
    initialReads[id] = read
    assert(read.selected === id && read.dropdown === expected, `Initial Weight mismatch for ${id}: expected ${expected}, got ${JSON.stringify(read)}`)
  }

  await readEntityInitialWeight('portfolio-hero')
  if (process.env.SAVE_WEIGHT_SHOTS) {
    const s900 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(path.join(process.env.SAVE_WEIGHT_SHOTS, 'weight-portfolio-900.png'), Buffer.from(s900.data, 'base64'))
  }

  const liveSwitch = await evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const target=document.querySelector('[data-editor-object-id="portfolio-hero"]');
    const sel=document.querySelector('[data-property-key="runtime.fontWeight"] select');
    const weights=[];
    for(const w of ['300','500','700','900','400']){
      sel.value=w;sel.dispatchEvent(new Event('change',{bubbles:true}));await tick();
      weights.push({picked:w,dropdown:sel.value,computed:getComputedStyle(target).fontWeight,snapshot:editor.draftSnapshot.typography['portfolio-hero']?.fontWeight});
    }
    return weights;
  })()`)
  for (const row of liveSwitch) {
    assert(row.dropdown === row.picked && row.computed === row.picked && String(row.snapshot) === row.picked, `Live weight update failed: ${JSON.stringify(row)}`)
  }

  if (process.env.SAVE_WEIGHT_SHOTS) {
    await evaluate(`(async()=>{
      const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const sel=document.querySelector('[data-property-key="runtime.fontWeight"] select');
      sel.value='300';sel.dispatchEvent(new Event('change',{bubbles:true}));await tick();
    })()`)
    const s300 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(path.join(process.env.SAVE_WEIGHT_SHOTS, 'weight-portfolio-300.png'), Buffer.from(s300.data, 'base64'))
    await evaluate(`(async()=>{
      const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const sel=document.querySelector('[data-property-key="runtime.fontWeight"] select');
      sel.value='400';sel.dispatchEvent(new Event('change',{bubbles:true}));await tick();
    })()`)
  }

  // Verify explicit Regular (400) persists when re-selecting away and back to portfolio-hero
  await readEntityInitialWeight('about')
  const reselectedHero = await readEntityInitialWeight('portfolio-hero')
  assert(reselectedHero.dropdown === '400' && reselectedHero.computed === '400', `Explicit 400 override was overwritten on re-select: ${JSON.stringify(reselectedHero)}`)

  // Verify all 4 shipped variable font families render 7 monotonic weights (normal + italic)
  const allFamilyProbe = await evaluate(`(async()=>{
    await document.fonts.ready;
    const families = [
      "'Inter', system-ui, sans-serif",
      "Georgia, 'Times New Roman', serif",
      "'Arial', sans-serif",
      "'Impact', 'Arial Black', 'Franklin Gothic Heavy', sans-serif"
    ];
    for (const f of ["'Inter'", "'Georgia'", "'Arial'", "'Impact'"]) {
      for (const st of ['normal', 'italic']) await document.fonts.load(st + ' 400 40px ' + f);
    }
    const out = {};
    for (const fam of families) {
      out[fam] = {};
      for (const st of ['normal', 'italic']) {
        out[fam][st] = [300, 400, 500, 600, 700, 800, 900].map((w) => {
          const c = document.createElement('canvas'); c.width = 420; c.height = 90;
          const ctx = c.getContext('2d');
          ctx.font = st + ' ' + w + ' 44px ' + fam;
          ctx.fillStyle = '#000';
          ctx.fillText('PORTFOLIO Ag', 4, 60);
          const d = ctx.getImageData(0, 0, 420, 90).data;
          let ink = 0;
          for (let i = 3; i < d.length; i += 4) if (d[i] > 20) ink += d[i];
          return ink;
        });
      }
    }
    return out;
  })()`)
  for (const [fam, styles] of Object.entries(allFamilyProbe)) {
    for (const [st, arr] of Object.entries(styles)) {
      for (let i = 1; i < arr.length; i += 1) {
        assert(arr[i] > arr[i - 1], `Variable font ${fam} (${st}) stalled at step ${i}: ${JSON.stringify(arr)}`)
      }
    }
  }

  // Verify Copy Style -> Paste Style preserves real computed weight (700) from untouched heading
  const copyPasteWeight = await evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const selectObj=async(id)=>{
      const obj=editor.objects.find(o=>o.id===id);
      const s=document.querySelector('#section-select'); s.value=obj.section; s.dispatchEvent(new Event('change',{bubbles:true})); await tick();
      const e=document.querySelector('[data-admin-entity-select]'); e.value=id; e.dispatchEvent(new Event('change',{bubbles:true})); await tick();
    };
    await selectObj('about');
    [...document.querySelectorAll('button')].find(b=>b.textContent?.trim()==='Copy Style')?.click();
    await tick();
    const copiedWeight = editor.styleClipboard?.entries?.find(e=>e.styleKey==='typography.fontWeight')?.value ?? null;
    await selectObj('about-paragraph-intro');
    [...document.querySelectorAll('button')].find(b=>b.textContent?.trim()==='Paste Style')?.click();
    await tick();
    const pastedWeight = getComputedStyle(document.querySelector('[data-editor-object-id="about-paragraph-intro"]')).fontWeight;
    editor.undo(); await tick();
    return { copiedWeight, pastedWeight };
  })()`)
  assert(
    copyPasteWeight.copiedWeight === 700 && copyPasteWeight.pastedWeight === '700',
    `Copy/Paste Style failed to preserve computed weight 700: ${JSON.stringify(copyPasteWeight)}`
  )

  // Verify ContactDetail submit button & Text Me field update weight immediately (no transition:all lag) + placeholder inherits
  const textMeInstant = await evaluate(`(async()=>{
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const editor=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');
    const selectObj=async(id)=>{
      const obj=editor.objects.find(o=>o.id===id);
      const s=document.querySelector('#section-select'); s.value=obj.section; s.dispatchEvent(new Event('change',{bubbles:true})); await tick();
      const e=document.querySelector('[data-admin-entity-select]'); e.value=id; e.dispatchEvent(new Event('change',{bubbles:true})); await tick();
      if (!document.querySelector('[data-property-key="runtime.fontWeight"] select')) {
        for (const cat of ['font', 'button']) {
          const t = document.querySelector('[data-property-category="' + cat + '"] .accordion-toggle');
          if (t && t.getAttribute('aria-expanded') === 'false') { t.click(); await tick(); }
        }
      }
    };
    await selectObj('contact-detail-submit-btn');
    const subSel = document.querySelector('[data-property-key="runtime.fontWeight"] select');
    subSel.value = '300'; subSel.dispatchEvent(new Event('change', { bubbles: true })); await tick();
    const submitImmediate = getComputedStyle(document.querySelector('[data-editor-object-id="contact-detail-submit-btn"]')).fontWeight;

    await selectObj('contact-detail-field-name');
    const fldSel = document.querySelector('[data-property-key="runtime.fontWeight"] select');
    fldSel.value = '900'; fldSel.dispatchEvent(new Event('change', { bubbles: true })); await tick();
    const grp = document.querySelector('[data-editor-object-id="contact-detail-field-name"]');
    const fieldImmediate = {
      label: getComputedStyle(grp.querySelector('label')).fontWeight,
      input: getComputedStyle(grp.querySelector('input')).fontWeight,
      placeholder: getComputedStyle(grp.querySelector('input'), '::placeholder').fontWeight
    };

    // Verify non-visual certificate-behavior no longer exposes dead Weight/Typography control
    await selectObj('certificate-behavior');
    const certBehaviorHasWeight = Boolean(document.querySelector('[data-property-key="runtime.fontWeight"]'));
    return { submitImmediate, fieldImmediate, certBehaviorHasWeight };
  })()`)
  assert(
    textMeInstant.submitImmediate === '300'
      && textMeInstant.fieldImmediate.label === '900'
      && textMeInstant.fieldImmediate.input === '900'
      && textMeInstant.fieldImmediate.placeholder === '900'
      && textMeInstant.certBehaviorHasWeight === false,
    `Text Me instant weight or certificate-behavior audit failed: ${JSON.stringify(textMeInstant)}`
  )

  // Verify dynamic per-font Weight options across ALL 12 fonts (zero dead options, zero helper text, 100% distinct DOM pixels)
  await readEntityInitialWeight('portfolio-hero')
  const perFontSpecs = [
    { label: 'Inter', value: "'Inter', system-ui, sans-serif", expected: ['300', '400', '500', '600', '700', '800', '900'] },
    { label: 'Georgia', value: "Georgia, 'Times New Roman', serif", expected: ['300', '400', '500', '600', '700', '800', '900'] },
    { label: 'Impact', value: "'Impact', 'Arial Black', 'Franklin Gothic Heavy', sans-serif", expected: ['300', '400', '500', '600', '700', '800', '900'] },
    { label: 'Arial', value: "'Arial', sans-serif", expected: ['300', '400', '500', '600', '700', '800', '900'] },
    { label: 'JetBrains Mono', value: "'JetBrains Mono', monospace", expected: ['300', '400', '500', '600', '700', '800'] },
    { label: 'Bangers', value: "'Bangers', cursive", expected: ['400', '700'] },
    { label: 'Great Vibes', value: "'Great Vibes', cursive", expected: ['400', '700'] },
    { label: 'Marck Script', value: "'Marck Script', cursive", expected: ['400', '700'] },
    { label: 'Nanum Pen Script', value: "'Nanum Pen Script', cursive", expected: ['400', '700'] },
    { label: 'Permanent Marker', value: "'Permanent Marker', cursive", expected: ['400', '700'] },
    { label: 'Press Start 2P', value: "'Press Start 2P', monospace", expected: ['400', '700'] },
    { label: 'Rancho', value: "'Rancho', cursive", expected: ['400', '700'] }
  ]
  const all12Audit = []
  for (const spec of perFontSpecs) {
    // Set weight to 900 first on Inter-like state when testing narrow-range fonts to confirm dropdown never turns blank
    const state = await evaluate(`(async()=>{
      const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const fontSel=document.querySelector('[data-property-key="font.family"] select');
      const matchedOpt=[...fontSel.options].find(o=>o.textContent?.trim()===${JSON.stringify(spec.label)});
      if (!matchedOpt) throw new Error('Font option not found: ' + ${JSON.stringify(spec.label)});
      fontSel.value=matchedOpt.value;
      fontSel.dispatchEvent(new Event('change',{bubbles:true}));
      await tick(); await document.fonts.ready;
      try { await document.fonts.load('400 48px "${spec.label}"'); } catch {}
      await tick();
      const target=document.querySelector('[data-editor-object-id="portfolio-hero"]');
      target.scrollIntoView({ behavior: 'instant', block: 'center' });
      await tick();
      const field=document.querySelector('[data-property-key="runtime.fontWeight"]');
      const wSel=field.querySelector('select');
      const opts=[...wSel.options].map(o=>({value:o.value,label:o.textContent?.trim()}));
      const helperNote=field.querySelector('small')?.textContent?.trim() || '';
      const r=target.getBoundingClientRect();
      return {
        font: ${JSON.stringify(spec.label)},
        computedFont: getComputedStyle(target).fontFamily,
        options: opts,
        selectedValue: wSel.value,
        hasHelperText: helperNote.length > 0,
        clip: { x: Math.max(0, Math.round(r.left)), y: Math.max(0, Math.round(r.top)), width: Math.min(520, Math.max(80, Math.round(r.width))), height: Math.min(200, Math.max(50, Math.round(r.height))), scale: 1 }
      };
    })()`)
    const optionValues = state.options.map((o) => o.value)
    assert(
      state.computedFont.toLowerCase().includes(spec.label.toLowerCase())
        && JSON.stringify(optionValues) === JSON.stringify(spec.expected)
        && optionValues.includes(state.selectedValue)
        && !state.hasHelperText,
      `Dynamic weight options failed for ${spec.label}: expected ${JSON.stringify(spec.expected)}, got ${JSON.stringify(state)}`
    )
    const frames = new Set()
    let prevFrame = null
    for (const w of optionValues) {
      const stepState = await evaluate(`(async()=>{
        const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const wSel=document.querySelector('[data-property-key="runtime.fontWeight"] select');
        wSel.value=${JSON.stringify(w)};
        wSel.dispatchEvent(new Event('change',{bubbles:true}));
        await tick(); await tick();
        const t=document.querySelector('[data-editor-object-id="portfolio-hero"]');
        const cs=getComputedStyle(t);
        return { picked: ${JSON.stringify(w)}, selVal: wSel.value, computedW: cs.fontWeight, computedF: cs.fontFamily, rect: t.getBoundingClientRect().toJSON() };
      })()`)
      const shot = await send('Page.captureScreenshot', { format: 'png', clip: state.clip })
      if (prevFrame !== null) {
        assert(shot.data !== prevFrame, `Displayed weight ${w} produced ZERO visual DOM change on ${spec.label} :: step=${JSON.stringify(stepState)} clip=${JSON.stringify(state.clip)}`)
      }
      prevFrame = shot.data
      frames.add(shot.data)
    }
    assert(frames.size === optionValues.length, `Expected ${optionValues.length} unique DOM renders on ${spec.label}, got ${frames.size}`)
    all12Audit.push({ font: spec.label, optionCount: optionValues.length, labels: state.options.map((o) => o.label), uniqueDomFrames: frames.size })
  }

  console.log(JSON.stringify({ status: 'PASS', scope: 'font-weight-runtime', fontProbe, initialReads, liveSwitch, reselectedHero, copyPasteWeight, textMeInstant, all12Audit }, null, 2))
} finally {
  try { socket?.close() } catch { /* best effort */ }
  stopChildren()
  await wait(200)
  try { await rm(profilePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }) } catch { /* lock cleanup */ }
}
