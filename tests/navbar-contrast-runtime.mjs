import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5205'
const cdpPort = 9365
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Users\\VivoBook\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chromium/Chrome/Edge executable found; set CHROME_PATH.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-nav-contrast-'))
const shotDir = process.env.NAV_CONTRAST_SHOT_DIR || path.join(projectRoot, 'scratch', 'navbar-contrast-shots')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Navbar contrast E2E failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5205', '--strictPort'], {
    cwd: projectRoot,
    env: { ...process.env, VITE_SUPABASE_URL: ' ', VITE_SUPABASE_PUBLISHABLE_KEY: ' ' }
  })
  await waitForHttp(baseUrl)

  launch(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profilePath}`,
    '--window-size=1440,900', baseUrl
  ])

  let page
  const started = Date.now()
  while (!page && Date.now() - started < 15000) {
    const targets = await waitForJson(`http://127.0.0.1:${cdpPort}/json`)
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5205'))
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

  async function settle(ms = 140) {
    await evaluate('new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    if (ms) await wait(ms)
  }

  async function screenshot(name) {
    const res = await send('Page.captureScreenshot', { format: 'png' })
    const outPath = path.join(shotDir, `${name}.png`)
    await writeFile(outPath, Buffer.from(res.data, 'base64'))
    return outPath
  }

  async function enterEditor() {
    await waitFor(`Boolean(document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$pinia)`)
    await evaluate(`(async()=>{const auth=(await import('/src/stores/auth.ts')).useAuthStore();auth.$patch({isAdmin:true,isInitialized:true,isLoading:false});await (await import('/src/router/index.ts')).default.push('/admin/edit');return true})()`)
    await waitFor(`Boolean(document.querySelector('.edit-page [data-entity-id="portfolio-section-bg"]'))`)
    await settle(300)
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
    await settle(140)
  }

  async function measureNavbarContrast() {
    return evaluate(`(async () => {
      const { parseCssColor, alphaBlend, contrastRatio, WHITE_RGBA } = await import('/src/utils/navContrast.ts');
      const nav = document.querySelector('.guest-navbar');
      const inner = nav.querySelector('.navbar-inner');
      const isScrolled = nav.classList.contains('is-scrolled');
      const probeY = (() => {
        const r = inner.getBoundingClientRect();
        return r.height > 0 ? Math.min(84, Math.max(16, r.top + r.height * 0.5)) : 36;
      })();
      const sections = [...document.querySelectorAll('.guest-home [data-editor-section-id][data-entity-id$="-section-bg"]')];
      let bgEl = sections[0];
      if (window.scrollY > 18 && !nav.closest('.editor-preview-runtime')) {
        if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
          bgEl = sections[sections.length - 1];
        } else {
          bgEl = sections.find((el) => {
            const r = el.getBoundingClientRect();
            return r.top <= probeY && r.bottom > probeY;
          }) || bgEl;
        }
      }
      let bgRgb = WHITE_RGBA;
      const chain = [];
      let cur = bgEl;
      while (cur) {
        chain.push(getComputedStyle(cur).backgroundColor);
        cur = cur.parentElement;
      }
      for (let i = chain.length - 1; i >= 0; i--) {
        const p = parseCssColor(chain[i]);
        if (p && p.a > 0) bgRgb = alphaBlend(p, bgRgb);
      }
      const glassRaw = parseCssColor(getComputedStyle(inner).backgroundColor);
      const surfaceRgb = isScrolled && glassRaw && glassRaw.a > 0.02 ? alphaBlend(glassRaw, bgRgb) : bgRgb;
      const nodes = [
        { id: 'navigation-brand', el: nav.querySelector('[data-entity-id="navigation-brand"]') },
        ...[...nav.querySelectorAll('.nav-link')].map((el) => ({ id: el.dataset.entityId, el }))
      ];
      const items = nodes.map(({ id, el }) => {
        const fg = parseCssColor(getComputedStyle(el).color);
        return {
          id,
          computedColor: getComputedStyle(el).color,
          inlineColor: el.style.color || '',
          adapt: el.dataset.navAdapt || null,
          contrast: fg ? Number(contrastRatio(fg, surfaceRgb).toFixed(2)) : 0
        };
      });
      const burger = nav.querySelector('.mobile-burger-btn');
      const burgerStyle = burger ? getComputedStyle(burger) : null;
      const burgerVisible = Boolean(burger && burgerStyle.display !== 'none');
      const burgerBefore = burger ? getComputedStyle(burger, '::before') : null;
      const burgerBgParsed = burgerVisible && burger.classList.contains('is-scrolled') && burgerBefore
        ? parseCssColor(burgerBefore.backgroundColor)
        : null;
      const burgerSurface = burgerBgParsed && burgerBgParsed.a > 0.02 ? alphaBlend(burgerBgParsed, bgRgb) : bgRgb;
      const burgerFg = burgerVisible ? parseCssColor(burgerStyle.color) : null;
      const pill = nav.querySelector('.active-pill');
      const activeLink = nav.querySelector('.nav-link.is-active');
      const innerRect = inner.getBoundingClientRect();
      const pillRect = pill?.getBoundingClientRect();
      const activeRect = activeLink?.getBoundingClientRect();
      const pillAlignment = pill && activeLink && pillRect.width > 0 && activeRect.width > 0 ? {
        centerDelta: Number(Math.abs((pillRect.left + pillRect.width / 2) - (activeRect.left + activeRect.width / 2)).toFixed(2)),
        widthDelta: Number(Math.abs(pillRect.width - activeRect.width).toFixed(2)),
        innerWidth: Number(innerRect.width.toFixed(1)),
        innerLeft: Number(innerRect.left.toFixed(1)),
        innerRight: Number(innerRect.right.toFixed(1)),
        viewportWidth: document.documentElement.clientWidth
      } : null;
      return {
        isScrolled,
        isDarkBg: nav.classList.contains('is-dark-bg'),
        isDarkGlass: nav.classList.contains('is-dark-glass'),
        isLightGlass: nav.classList.contains('is-light-glass'),
        bgEntity: bgEl?.dataset?.entityId,
        glassBg: getComputedStyle(inner).backgroundColor,
        pillAlignment,
        viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
        items,
        burger: burgerVisible ? {
          adapt: burger.dataset.navAdapt || null,
          computedColor: burgerStyle.color,
          contrast: burgerFg ? Number(contrastRatio(burgerFg, burgerSurface).toFixed(2)) : 0
        } : null,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      };
    })()`)
  }

  await send('Runtime.enable')
  await send('Log.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

  // A. Enter Admin Edit, test live contrast adaptation + Undo restoration + Screenshot Scenario A
  await enterEditor()
  const initialEditorNav = await measureNavbarContrast()
  assert(initialEditorNav.items.every((i) => i.contrast >= 4.5), `Initial editor nav failed AA: ${JSON.stringify(initialEditorNav)}`)

  // 1) Change portfolio-section-bg to #FFFFFF -> top navbar text adapts to dark readable ink in live preview!
  await selectEntity('portfolio-section-bg')
  await setColor('runtime.backgroundColor', '#ffffff')
  await settle(340)
  const whiteHeroEditorNav = await measureNavbarContrast()
  assert(!whiteHeroEditorNav.isDarkBg, 'White Hero should flip isDarkBg to false')
  assert(whiteHeroEditorNav.items.every((i) => i.contrast >= 4.5), `White Hero editor nav failed AA: ${JSON.stringify(whiteHeroEditorNav)}`)

  // Undo Hero background change -> restores #8D363A dark Hero & cream ink!
  await evaluate(`(() => {
    document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').undo();
    return true;
  })()`)
  await settle(200)
  const undoneEditorNav = await measureNavbarContrast()
  assert(undoneEditorNav.isDarkBg, 'Undo should restore dark Hero polarity')

  // 2) Screenshot Scenario A: brand = #2d5a42 (dark green), navigation-main = #7b2329 (maroon)
  await selectEntity('navigation-brand')
  const brandInspectorAudit = await evaluate(`(async () => {
    const tick = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const advToggle = document.querySelector('[data-property-category="advanced"] .accordion-toggle');
    if (advToggle && advToggle.getAttribute('aria-expanded') !== 'true') {
      advToggle.click();
      await tick();
    }
    const keys = [...document.querySelectorAll('[data-property-key]')].map((el) => el.dataset.propertyKey);
    const categories = [...document.querySelectorAll('.property-group[data-property-category]')].map((el) => el.dataset.propertyCategory);
    const fontToggle = document.querySelector('[data-property-category="font"] .accordion-toggle');
    if (fontToggle && fontToggle.getAttribute('aria-expanded') !== 'true') {
      fontToggle.click();
      await tick();
    }
    const hasRotateHandle = Boolean(document.querySelector('[data-rotate-handle="true"]'));
    document.querySelector('.editor-preview-runtime').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 400, clientY: 120 }));
    await tick();
    const ctxButtons = [...document.querySelectorAll('.editor-context-menu button')];
    const bringFrontDisabled = ctxButtons.find((b) => b.textContent.includes('Bring Front'))?.disabled ?? false;
    const sendBackDisabled = ctxButtons.find((b) => b.textContent.includes('Send Back'))?.disabled ?? false;
    window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await tick();
    return { keys, categories, hasRotateHandle, bringFrontDisabled, sendBackDisabled };
  })()`)
  assert(brandInspectorAudit.bringFrontDisabled && brandInspectorAudit.sendBackDisabled, `Context menu Bring Front / Send Back must be disabled on navbar brand: ${JSON.stringify(brandInspectorAudit)}`)
  for (const forbidden of [
    'font.shadow', 'effects.shadow', 'runtime.textAlign', 'font.positionX', 'font.positionY', 'font.rotate',
    'position.x', 'position.y', 'position.width', 'position.height', 'position.rotation',
    'layer.bringFront', 'layer.sendBack', 'runtime.zIndex',
    'effects.blur', 'effects.opacity', 'layout.visibility', 'responsive.visibility'
  ]) {
    assert(!brandInspectorAudit.keys.includes(forbidden), `navigation-brand must not expose ${forbidden}: ${JSON.stringify(brandInspectorAudit.keys)}`)
  }
  for (const forbiddenCat of ['layout', 'animation', 'visibility']) {
    assert(!brandInspectorAudit.categories.includes(forbiddenCat), `navigation-brand must not show category ${forbiddenCat}: ${JSON.stringify(brandInspectorAudit.categories)}`)
  }
  for (const kept of ['font.family', 'font.size', 'font.spacing', 'font.color', 'runtime.fontWeight', 'font.style', 'effects.border', 'effects.radius']) {
    assert(brandInspectorAudit.keys.includes(kept), `navigation-brand lost expected property ${kept}`)
  }
  assert(!brandInspectorAudit.hasRotateHandle, 'navigation-brand must not show canvas rotate handle')
  await setColor('font.color', '#2d5a42')

  await selectEntity('navigation-main')
  const mainInspectorAudit = await evaluate(`(() => {
    const keys = [...document.querySelectorAll('[data-property-key]')].map((el) => el.dataset.propertyKey);
    const categories = [...document.querySelectorAll('.property-group[data-property-category]')].map((el) => el.dataset.propertyCategory);
    const hasRotateHandle = Boolean(document.querySelector('[data-rotate-handle="true"]'));
    return { keys, categories, hasRotateHandle };
  })()`)
  for (const forbidden of [
    'font.shadow', 'effects.shadow', 'runtime.textAlign', 'font.positionX', 'font.positionY', 'font.rotate',
    'position.x', 'position.y', 'position.width', 'position.height', 'position.rotation',
    'layer.bringFront', 'layer.sendBack', 'runtime.zIndex',
    'effects.blur', 'effects.opacity', 'layout.visibility', 'responsive.visibility'
  ]) {
    assert(!mainInspectorAudit.keys.includes(forbidden), `navigation-main must not expose ${forbidden}: ${JSON.stringify(mainInspectorAudit.keys)}`)
  }
  for (const forbiddenCat of ['layout', 'effects', 'animation', 'visibility']) {
    assert(!mainInspectorAudit.categories.includes(forbiddenCat), `navigation-main must not show category ${forbiddenCat}: ${JSON.stringify(mainInspectorAudit.categories)}`)
  }
  for (const kept of ['effects.background', 'font.color', 'font.family', 'font.size', 'font.spacing', 'runtime.fontWeight', 'font.style']) {
    assert(mainInspectorAudit.keys.includes(kept), `navigation-main lost expected property ${kept}`)
  }
  assert(!mainInspectorAudit.hasRotateHandle, 'navigation-main must not show canvas rotate handle')
  await setColor('font.color', '#7b2329')
  await settle(420)
  const mixedEditorNav = await measureNavbarContrast()
  assert(
    mixedEditorNav.items.find((i) => i.id === 'navigation-brand').computedColor === 'rgb(45, 90, 66)' &&
    mixedEditorNav.items.find((i) => i.id === 'navigation-main').computedColor === 'rgb(123, 35, 41)',
    `Unscrolled editor preview must preserve user custom colors verbatim: ${JSON.stringify(mixedEditorNav.items)}`
  )
  assert(
    await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').draftSnapshot.typography['navigation-brand'].color === '#2d5a42'`),
    'Snapshot color must stay intact while contrast auto-adapts on dark Hero'
  )

  // Save Draft -> Publish -> Navigate to Guest '/'
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)
  const beforePub = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').publishedRevisionNumber`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-modal'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`(()=>{const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');return !ed.isPublishing && ed.publishedRevisionNumber===${(beforePub ?? 0) + 1} && !document.querySelector('.publish-modal')})()`, 30000)

  await evaluate(`(async()=>{await (await import('/src/router/index.ts')).default.push({name:'home'});return true})()`)
  await waitFor(`Boolean(document.querySelector('.guest-home [data-entity-id="navigation-brand"]'))`)
  await settle(460)

  // Desktop 1440x900: Top Hero (unscrolled)
  const guestTop = await measureNavbarContrast()
  assert(guestTop.items.find((i) => i.id === 'navigation-brand').computedColor === 'rgb(45, 90, 66)', `Top Hero brand must use user custom color: ${JSON.stringify(guestTop)}`)
  assert(guestTop.items.find((i) => i.id === 'navigation-main').computedColor === 'rgb(123, 35, 41)', `Top Hero Main must use user custom color: ${JSON.stringify(guestTop)}`)
  assert(guestTop.items.filter((i) => !['navigation-brand', 'navigation-main'].includes(i.id)).every((i) => i.contrast >= 4.5), `Uncustomized top Hero links failed AA: ${JSON.stringify(guestTop)}`)
  await screenshot('01-desktop-top-hero')

  // Desktop 1440x900: Scrolled Pill keeps uniform bright translucent white glass + pure white font everywhere without changing color!
  await evaluate(`(() => { window.scrollTo(0, 180); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(500)
  const guestScrolledHero = await measureNavbarContrast()
  assert(guestScrolledHero.isScrolled && guestScrolledHero.isLightGlass && !guestScrolledHero.isDarkGlass, `Scrolled Hero pill must keep consistent bright frost: ${JSON.stringify(guestScrolledHero)}`)
  assert(guestScrolledHero.items.every((i) => i.computedColor === 'rgb(255, 255, 255)' && i.contrast >= 4.5), `All 5 scrolled Hero pill items must stay crisp white: ${JSON.stringify(guestScrolledHero.items)}`)
  await screenshot('02-desktop-scrolled-mixed-hero')

  // Mid-Hero over portrait/coat -> glass stays identical bright frost, fonts stay crisp white even when a bright foreground card passes behind navbar (ignores section elements)
  await evaluate(`(() => { window.scrollTo(0, 380); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(460)
  const heroBgMetrics = await evaluate(`(() => {
    const hero = document.querySelector('[data-entity-id="portfolio-section-bg"]');
    const el = document.createElement('div');
    el.id = '__fg-white-probe';
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;height:90px;background:#ffffff;z-index:10;pointer-events:none;';
    hero.appendChild(el);
    window.dispatchEvent(new Event('scroll'));
    const brand = document.querySelector('.guest-home .brand-text');
    const link = document.querySelector('.guest-home .nav-link');
    return {
      brandShadow: getComputedStyle(brand).textShadow,
      brandTiming: getComputedStyle(brand).transitionTimingFunction,
      linkTiming: getComputedStyle(link).transitionTimingFunction
    };
  })()`)
  await settle(160)
  const guestHeroMid = await measureNavbarContrast()
  await evaluate(`document.getElementById('__fg-white-probe')?.remove()`)
  assert(guestHeroMid.isLightGlass && !guestHeroMid.isDarkGlass && guestHeroMid.glassBg === guestScrolledHero.glassBg && guestHeroMid.items.every((i) => i.computedColor === 'rgb(255, 255, 255)'), `Scrolled Hero mid must stay white despite white foreground element: ${JSON.stringify(guestHeroMid)}`)
  assert(heroBgMetrics.brandTiming.startsWith('ease-in') && heroBgMetrics.linkTiming.startsWith('ease-in'), `Navbar color transition must use ease-in: ${JSON.stringify(heroBgMetrics)}`)
  await screenshot('02a-desktop-scrolled-coat-uniform')

  // Scroll into Light About section (#FFF0BE near-white) -> pill glass stays identical, font transitions smoothly to #343837 charcoal
  await evaluate(`(() => { document.getElementById('about')?.scrollIntoView({ behavior: 'instant' }); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(550)
  const guestAbout = await measureNavbarContrast()
  assert(guestAbout.isScrolled && guestAbout.isLightGlass && !guestAbout.isDarkGlass && guestAbout.glassBg === guestScrolledHero.glassBg && guestAbout.items.every((i) => i.computedColor === 'rgb(52, 56, 55)' && i.contrast >= 4.5), `Scrolled About pill must switch font to #343837 charcoal while keeping bright glass: ${JSON.stringify(guestAbout)}`)
  await screenshot('02b-desktop-scrolled-about-uniform')

  const glassRevealAudit = await evaluate(`(async () => {
    const nav = document.querySelector('.guest-navbar');
    const inner = nav.querySelector('.navbar-inner');
    const initialFilter = getComputedStyle(inner).backdropFilter;
    const initialBoxShadow = getComputedStyle(inner).boxShadow;
    const initialBorder = getComputedStyle(inner).borderTopColor;

    // Wait past scrollIntoView's flick cooldown (900ms), then trigger sustained downward scroll (> 2800ms)
    await new Promise(r => setTimeout(r, 980));
    let y = window.scrollY;
    for (let i = 0; i < 16; i++) {
      y += 24;
      window.scrollTo(0, y);
      window.dispatchEvent(new Event('scroll'));
      await new Promise(r => setTimeout(r, 220));
    }
    const hiddenOpacity = getComputedStyle(nav).opacity;
    const hiddenFilter = getComputedStyle(inner).backdropFilter;
    const isHidden = nav.classList.contains('is-hidden');

    // Immediately scroll up a bit and verify blur NEVER drops during frame-by-frame reveal
    window.scrollTo(0, y - 40);
    window.dispatchEvent(new Event('scroll'));
    await new Promise(r => setTimeout(r, 35));
    const earlyRevealFilter = getComputedStyle(inner).backdropFilter;
    const earlyRevealOpacity = getComputedStyle(nav).opacity;
    await new Promise(r => setTimeout(r, 220));
    const midRevealFilter = getComputedStyle(inner).backdropFilter;

    return {
      initialFilter,
      hasNoWhiteRing: initialBorder === 'rgba(0, 0, 0, 0)' && !initialBoxShadow.includes('inset'),
      isHidden,
      hiddenOpacity,
      hiddenFilter,
      earlyRevealOpacity,
      earlyRevealFilter,
      midRevealFilter
    };
  })()`)
  assert(
    glassRevealAudit.isHidden
    && glassRevealAudit.hiddenOpacity === '1'
    && glassRevealAudit.earlyRevealOpacity === '1'
    && glassRevealAudit.initialFilter.includes('blur(40px)')
    && glassRevealAudit.hiddenFilter.includes('blur(40px)')
    && glassRevealAudit.earlyRevealFilter.includes('blur(40px)')
    && glassRevealAudit.midRevealFilter.includes('blur(40px)')
    && glassRevealAudit.hasNoWhiteRing
    && heroBgMetrics.brandShadow.includes('0.2'),
    `Navbar glass/blur-on-reveal/20% shadow audit failed: ${JSON.stringify({ glassRevealAudit, heroBgMetrics })}`
  )

  // Scroll over Education heading inside #education to visually inspect frosted glass over dark maroon letters
  await evaluate(`(() => { const edu = document.getElementById('education'); if (edu) window.scrollTo(0, edu.offsetTop + 140); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(450)
  await screenshot('02c-desktop-scrolled-education-glass')

  // Scroll down onto dark Contact section (#7B2329) -> exact same bright frost + crisp white fonts!
  await evaluate(`(() => { document.getElementById('contact')?.scrollIntoView({ behavior: 'instant' }); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(500)
  const guestContact = await measureNavbarContrast()
  assert(guestContact.isScrolled && guestContact.isLightGlass && !guestContact.isDarkGlass && guestContact.glassBg === guestScrolledHero.glassBg && guestContact.items.every((i) => i.computedColor === 'rgb(255, 255, 255)' && i.contrast >= 4.5), `Contact scrolled pill changed or failed AA: ${JSON.stringify(guestContact)}`)
  await screenshot('03-desktop-scrolled-contact')

  // Scroll back to top (scrollY = 0) -> confirms custom user colors immediately return
  await evaluate(`(() => { window.scrollTo(0, 0); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(450)
  const restoredTop = await measureNavbarContrast()
  assert(
    !restoredTop.isScrolled &&
    restoredTop.items.find((i) => i.id === 'navigation-brand').computedColor === 'rgb(45, 90, 66)' &&
    restoredTop.items.find((i) => i.id === 'navigation-main').computedColor === 'rgb(123, 35, 41)',
    `Scrolling back to top must restore custom user colors: ${JSON.stringify(restoredTop)}`
  )
  await evaluate(`(() => { document.getElementById('contact')?.scrollIntoView({ behavior: 'instant' }); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(500)

  // Laptop 1280x800 check
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await settle(250)
  const laptop1280 = await measureNavbarContrast()
  assert(laptop1280.items.every((i) => i.contrast >= 4.5), `Laptop 1280x800 failed AA: ${JSON.stringify(laptop1280)}`)

  // Scenario B (3 white + 2 dark mixed inside SAME pill): verify Dark Frost + Brand/Main auto-adapted to light
  await enterEditor()
  await selectEntity('navigation-about')
  await setColor('font.color', '#ffffff')
  await selectEntity('navigation-activity')
  await setColor('font.color', '#ffffff')
  await selectEntity('navigation-contact')
  await setColor('font.color', '#ffffff')
  await settle(100)
  await evaluate(`document.querySelector('.tbar-save').click()`)
  await waitFor(`document.querySelector('.editor-save-status')?.textContent.trim()==='Saved'`)
  const beforePub2 = await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor').publishedRevisionNumber`)
  await evaluate(`document.querySelector('.tbar-publish').click()`)
  await waitFor(`Boolean(document.querySelector('.publish-modal'))`)
  await evaluate(`document.querySelector('.publish-confirm').click()`)
  await waitFor(`(()=>{const ed=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('editor');return !ed.isPublishing && ed.publishedRevisionNumber===${(beforePub2 ?? 0) + 1} && !document.querySelector('.publish-modal')})()`, 30000)

  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await evaluate(`(async()=>{await (await import('/src/router/index.ts')).default.push({name:'home'});return true})()`)
  await waitFor(`Boolean(document.querySelector('.guest-home [data-entity-id="navigation-about"]'))`)
  await settle(250)
  await evaluate(`(() => { document.getElementById('contact')?.scrollIntoView({ behavior: 'instant' }); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(850)
  const mixedDarkPill = await measureNavbarContrast()
  assert(mixedDarkPill.isLightGlass && mixedDarkPill.items.every((i) => i.computedColor === 'rgb(255, 255, 255)' && i.contrast >= 4.5), `Contact bright-frost pill failed white AA with mixed custom items: ${JSON.stringify(mixedDarkPill)}`)
  assert(
    mixedDarkPill.pillAlignment &&
    mixedDarkPill.pillAlignment.centerDelta <= 2 &&
    mixedDarkPill.pillAlignment.widthDelta <= 2 &&
    mixedDarkPill.pillAlignment.innerWidth <= 921,
    `Active pill or outer container did not settle symmetrically: ${JSON.stringify(mixedDarkPill.pillAlignment)}`
  )
  await screenshot('04-desktop-mixed-5-dark-glass')

  // Verify live hover-safety & mid-taupe button-hover contrast override via real CDP pointer hover
  const hoverPos = await evaluate(`(() => {
    const about = document.querySelector('.guest-home [data-entity-id="navigation-about"]');
    const r = about.getBoundingClientRect();
    about.classList.add('snapshot-runtime-hover-color', 'snapshot-runtime-button-hover');
    about.style.setProperty('--snapshot-runtime-hover-color', '#FFF0BE');
    about.style.setProperty('--snapshot-runtime-hover-bg', '#968076');
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`)
  await settle(150)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverPos.x, y: hoverPos.y })
  await settle(460)
  const hoverAudit = await evaluate(`(async () => {
    const { parseCssColor, contrastRatio } = await import('/src/utils/navContrast.ts');
    const about = document.querySelector('.guest-home [data-entity-id="navigation-about"]');
    const hoveredColor = getComputedStyle(about).color;
    const result = {
      hoverSafe: about.dataset.navHoverSafe || null,
      btnHoverAdapt: about.dataset.navBtnHoverAdapt || null,
      btnHoverInkVar: about.style.getPropertyValue('--navbar-btn-hover-ink').trim(),
      hoveredColor,
      contrastOnMidTaupe: Number(contrastRatio(parseCssColor(hoveredColor), parseCssColor('#968076')).toFixed(2))
    };
    about.classList.remove('snapshot-runtime-hover-color', 'snapshot-runtime-button-hover');
    about.style.removeProperty('--snapshot-runtime-hover-color');
    about.style.removeProperty('--snapshot-runtime-hover-bg');
    return result;
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 })
  assert(
    hoverAudit.hoverSafe === 'false' &&
    hoverAudit.btnHoverAdapt === 'dark' &&
    hoverAudit.btnHoverInkVar === '#1E1410' &&
    hoverAudit.contrastOnMidTaupe >= 4.5,
    `Mid-taupe button hover contrast failed AA: ${JSON.stringify(hoverAudit)}`
  )

  // Scenario C: Compact Mobile Mode (390x844, non-touch-desktop) -> Burger + Left Liquid Drawer
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: false
  })
  await evaluate(`(() => {
    window.dispatchEvent(new Event('resize'));
    window.scrollTo(0, 0);
    window.dispatchEvent(new Event('scroll'));
    return true;
  })()`)
  await settle(400)
  const mobileTop = await measureNavbarContrast()
  assert(mobileTop.burger && mobileTop.burger.computedColor === 'rgb(45, 90, 66)', `Mobile top burger must keep unscrolled custom color: ${JSON.stringify(mobileTop)}`)
  assert(mobileTop.items.find((i) => i.id === 'navigation-brand').computedColor === 'rgb(45, 90, 66)', `Mobile top brand must keep unscrolled custom color: ${JSON.stringify(mobileTop)}`)
  assert(mobileTop.scrollWidth <= mobileTop.innerWidth, `Mobile horizontal overflow: ${mobileTop.scrollWidth} > ${mobileTop.innerWidth}`)
  await screenshot('05-mobile-top')

  // Scroll down -> circular burger bubble stays Dark Frost + crisp white bars
  await evaluate(`(() => { window.scrollTo(0, 380); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(650)
  const mobileScrolled = await measureNavbarContrast()
  assert(mobileScrolled.isScrolled && mobileScrolled.burger && mobileScrolled.burger.computedColor === 'rgb(255, 255, 255)' && mobileScrolled.burger.contrast >= 4.5, `Mobile scrolled burger bubble failed white AA: ${JSON.stringify(mobileScrolled)}`)
  await screenshot('06-mobile-scrolled-burger')

  // Open Mobile Left Drawer & measure every drawer row against drawer panel glass
  await evaluate(`(() => { document.querySelector('.mobile-burger-btn')?.click(); return true; })()`)
  await waitFor(`Boolean(document.querySelector('#mobile-nav-drawer .mobile-drawer-panel'))`)
  await settle(400)
  const drawerAudit = await evaluate(`(async () => {
    const { parseCssColor, alphaBlend, contrastRatio, WHITE_RGBA, DRAWER_OVERLAY_SCRIM_RGBA } = await import('/src/utils/navContrast.ts');
    const drawer = document.querySelector('#mobile-nav-drawer');
    const panel = drawer.querySelector('.mobile-drawer-panel');
    const heroBg = parseCssColor(getComputedStyle(document.querySelector('[data-entity-id="portfolio-section-bg"]')).backgroundColor) || WHITE_RGBA;
    const panelBg = alphaBlend(parseCssColor(getComputedStyle(panel).backgroundColor), alphaBlend(DRAWER_OVERLAY_SCRIM_RGBA, heroBg));
    const els = [
      { id: 'drawer-brand', el: panel.querySelector('.mobile-drawer-brand') },
      ...[...panel.querySelectorAll('.mobile-drawer-link')].map((el) => ({ id: el.dataset.mobileNavKey, el }))
    ];
    return {
      isDarkGlass: drawer.classList.contains('is-dark-glass'),
      isLightGlass: drawer.classList.contains('is-light-glass'),
      items: els.map(({ id, el }) => {
        const fg = parseCssColor(getComputedStyle(el).color);
        return { id, color: getComputedStyle(el).color, contrast: fg ? Number(contrastRatio(fg, panelBg).toFixed(2)) : 0 };
      })
    };
  })()`)
  assert(drawerAudit.items.every((i) => i.contrast >= 4.5), `Mobile drawer item failed AA: ${JSON.stringify(drawerAudit)}`)
  await screenshot('07-mobile-drawer')

  // Close drawer cleanly by clicking backdrop outside drawer panel
  await evaluate(`(() => { document.querySelector('#mobile-nav-drawer')?.click(); return true; })()`)
  await settle(250)

  // Scenario D: Real Phone Touch-Desktop Mode (390x844 + touch: true) -> unified desktop-parity frosted pill
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    screenWidth: 390, screenHeight: 844
  })
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await evaluate(`(() => {
    window.dispatchEvent(new Event('resize'));
    return true;
  })()`)
  await waitFor(`Boolean(document.querySelector('.guest-home.is-touch-desktop-mode .guest-navbar'))`)
  await evaluate(`(() => { window.scrollTo(0, 380); window.dispatchEvent(new Event('scroll')); return true; })()`)
  await settle(750)
  const phoneTouchDesktop = await measureNavbarContrast()
  assert(phoneTouchDesktop.isScrolled && phoneTouchDesktop.isLightGlass && phoneTouchDesktop.items.every((i) => i.computedColor === 'rgb(255, 255, 255)'), `Phone Touch-Desktop scrolled pill did not keep uniform bright frost + white text: ${JSON.stringify(phoneTouchDesktop)}`)
  assert(phoneTouchDesktop.viewportMeta.includes('width=1440'), `Phone Touch-Desktop viewport meta did not sync to width=1440: ${JSON.stringify(phoneTouchDesktop.viewportMeta)}`)
  assert(
    phoneTouchDesktop.pillAlignment &&
    phoneTouchDesktop.pillAlignment.innerLeft >= 0 &&
    phoneTouchDesktop.pillAlignment.innerRight <= phoneTouchDesktop.pillAlignment.viewportWidth + 1 &&
    phoneTouchDesktop.pillAlignment.innerWidth <= 921,
    `Phone Touch-Desktop pill overflowed or mis-centered: ${JSON.stringify(phoneTouchDesktop.pillAlignment)}`
  )
  await screenshot('08-phone-touch-desktop-scrolled')

  assert(runtimeErrors.length === 0, `Runtime errors detected: ${JSON.stringify(runtimeErrors)}`)

  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'navbar-contrast-runtime',
    shotDir,
    guestScrolledHero: {
      isDarkGlass: guestScrolledHero.isDarkGlass,
      items: guestScrolledHero.items.map((i) => ({ id: i.id, contrast: i.contrast, adapt: i.adapt }))
    },
    guestAbout: {
      isLightGlass: guestAbout.isLightGlass,
      glassBg: guestAbout.glassBg,
      items: guestAbout.items.map((i) => ({ id: i.id, contrast: i.contrast, computedColor: i.computedColor }))
    },
    mixedDarkPill: {
      isDarkGlass: mixedDarkPill.isDarkGlass,
      items: mixedDarkPill.items.map((i) => ({ id: i.id, contrast: i.contrast, adapt: i.adapt }))
    },
    phoneTouchDesktop: {
      isScrolled: phoneTouchDesktop.isScrolled,
      items: phoneTouchDesktop.items.map((i) => ({ id: i.id, contrast: i.contrast, adapt: i.adapt }))
    },
    mobileScrolled,
    drawerAudit
  }, null, 2))
} finally {
  try { socket?.close() } catch { /* ignore */ }
  stopChildren()
  await rm(profilePath, { recursive: true, force: true }).catch(() => undefined)
}
