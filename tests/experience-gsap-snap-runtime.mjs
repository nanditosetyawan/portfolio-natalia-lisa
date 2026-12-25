import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const projectRoot = process.cwd()
const baseUrl = 'http://127.0.0.1:5216'
const cdpPort = 9376
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Users\\VivoBook\\AppData\\Local\\ms-playwright\\chromium-1234\\chrome-win64\\chrome.exe'
].find((candidate) => candidate && existsSync(candidate))
if (!chromePath) throw new Error('No Chromium/Chrome/Edge executable found.')

const profilePath = await mkdtemp(path.join(tmpdir(), 'portfolio-exp-gsap-'))
const shotDir = process.env.EXP_GSAP_SHOT_DIR || path.join(projectRoot, 'scratch', 'exp-gsap-qa')
const children = []
const wait = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms))

function assert(condition, message) {
  if (!condition) throw new Error(`Experience GSAP snap failure: ${message}`)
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
  launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5216', '--strictPort'], {
    cwd: projectRoot,
    env: { ...process.env, VITE_SUPABASE_URL: ' ', VITE_SUPABASE_PUBLISHABLE_KEY: ' ' }
  })
  await waitForHttp(baseUrl)

  launch(chromePath, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profilePath}`,
    '--window-size=1536,800', baseUrl
  ])

  let page
  const started = Date.now()
  while (!page && Date.now() - started < 15000) {
    const targets = await waitForJson(`http://127.0.0.1:${cdpPort}/json`)
    page = targets.find((t) => t.type === 'page' && t.url.includes('127.0.0.1:5216'))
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
      return
    }
    if (msg.method === 'Runtime.exceptionThrown') runtimeErrors.push(msg.params.exceptionDetails?.text || 'exception')
    if (msg.method === 'Log.entryAdded' && msg.params.entry?.level === 'error') runtimeErrors.push(msg.params.entry.text)
  })

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { method, reject, resolve })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text)
    return res.result?.value
  }
  const waitFor = async (predicate, timeout = 15000) => {
    const limit = Date.now() + timeout
    while (Date.now() < limit) {
      if (await evaluate(predicate)) return
      await wait(40)
    }
    throw new Error(`Timed out waiting for: ${predicate}`)
  }
  const screenshot = async (name) => {
    const res = await send('Page.captureScreenshot', { format: 'png' })
    const outPath = path.join(shotDir, `${name}.png`)
    await writeFile(outPath, Buffer.from(res.data, 'base64'))
    return outPath
  }
  const wheel = (deltaY) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 760, y: 400, deltaX: 0, deltaY })

  const readState = () => evaluate(`(() => {
    const exp = document.querySelector('#experience');
    const cert = document.querySelector('#certificate');
    const title = exp.querySelector('.experience-title');
    const vp = exp.querySelector('.exp-cards-viewport');
    const cards = [...exp.querySelectorAll('.exp-card')];
    const dot = exp.querySelector('.tl-active-dot');
    const navPill = document.querySelector('.guest-navbar .active-pill');
    const navActive = document.querySelector('.guest-navbar .nav-link.is-active');
    const expRect = exp.getBoundingClientRect();
    const titleRect = title.getBoundingClientRect();
    return {
      scrollY: Math.round(window.scrollY),
      vh: window.innerHeight,
      expTop: Math.round(expRect.top),
      expHeight: Math.round(expRect.height),
      relProgress: Number(((-expRect.top) / window.innerHeight).toFixed(3)),
      clipPath: vp ? getComputedStyle(vp).clipPath : '',
      titleBottom: Math.round(titleRect.bottom),
      dotTop: dot ? Math.round(dot.getBoundingClientRect().top) : null,
      certTop: cert ? Math.round(cert.getBoundingClientRect().top) : null,
      navActiveKey: navActive?.dataset?.key || null,
      navActiveColor: navActive ? getComputedStyle(navActive).color : '',
      navPillBg: navPill ? getComputedStyle(navPill).backgroundColor : '',
      cards: cards.map((c, idx) => ({
        idx,
        opacity: Number(getComputedStyle(c).opacity),
        transform: c.style.transform,
        textTop: Math.round(c.querySelector('.exp-text').getBoundingClientRect().top),
        frameTop: Math.round(c.querySelector('.exp-image-frame').getBoundingClientRect().top)
      }))
    };
  })()`)

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1536, height: 800, deviceScaleFactor: 1, mobile: false })

  await waitFor(`Boolean(document.querySelector('#experience .exp-card'))`)
  await wait(300)

  // Scroll via navbar 'Activity' click into Experience 1 (card 0)
  await evaluate(`document.querySelector('a[href="#experience"]').click()`)
  await wait(1600)
  const card0 = await readState()
  assert(Math.abs(card0.expTop) <= 2, `Navbar click did not land on Experience card 0: ${JSON.stringify(card0)}`)
  assert(card0.cards[0].opacity === 1 && card0.cards[1].opacity === 0, `Card 0 resting visibility invalid: ${JSON.stringify(card0.cards)}`)
  assert(card0.navActiveKey === 'activity' && card0.navActiveColor === 'rgb(52, 56, 55)' && card0.navPillBg === 'rgba(255, 255, 255, 0.58)', `Navbar white glass pill/charcoal text invalid: ${JSON.stringify(card0)}`)
  await screenshot('exp-01-settled')

  // Step 0 -> 1 via wheel down
  await wheel(70)
  await wait(1050)
  const card1 = await readState()
  assert(Math.abs(card1.relProgress - 1) < 0.03 && card1.cards[1].opacity >= 0.99 && card1.cards[0].opacity <= 0.01, `Step 0->1 failed to lock on card 1: ${JSON.stringify(card1)}`)
  assert(card1.dotTop !== card0.dotTop, `Timeline dot did not advance along rail: ${card0.dotTop} vs ${card1.dotTop}`)
  await screenshot('exp-02-settled')

  // Step 1 -> 2 via wheel down
  await wheel(70)
  await wait(1050)
  const card2 = await readState()
  assert(Math.abs(card2.relProgress - 2) < 0.03 && card2.cards[2].opacity >= 0.99 && card2.cards[1].opacity <= 0.01, `Step 1->2 failed to lock on card 2: ${JSON.stringify(card2)}`)
  await screenshot('exp-03-settled')

  // Mid-transition check (card 2 -> 3): verify card never crosses Experience title or navbar & opposing cards do not overlap!
  await wheel(70)
  await wait(340)
  const mid = await readState()
  assert(mid.clipPath.includes('inset('), `Cards viewport missing stage clip-path: ${mid.clipPath}`)
  assert(mid.cards[2].textTop > mid.titleBottom - 40, `Outgoing card climbed over title zone: ${JSON.stringify(mid)}`)
  assert(Math.min(mid.cards[2].opacity, mid.cards[3].opacity) <= 0.15, `Opposing cards overlapped visibly mid-transition: ${JSON.stringify(mid.cards)}`)
  await screenshot('exp-03b-mid-transition')
  await wait(800)
  const card3 = await readState()
  assert(Math.abs(card3.relProgress - 3) < 0.03 && card3.cards[3].opacity >= 0.99, `Step 2->3 failed to lock on card 3: ${JSON.stringify(card3)}`)
  await screenshot('exp-04-settled')

  // Step from last Experience card -> Certificate smoothly without hanging halfway
  await wheel(70)
  await wait(1050)
  const atCert = await readState()
  assert(Math.abs(atCert.certTop) <= 4, `Last Experience -> Certificate did not land cleanly: ${JSON.stringify(atCert)}`)
  await screenshot('exp-05-to-certificate')

  // Step back UP from Certificate -> lands cleanly on Last Experience card
  await wheel(-70)
  await wait(1050)
  const backToLast = await readState()
  assert(Math.abs(backToLast.relProgress - 3) < 0.03 && backToLast.cards[3].opacity >= 0.99, `Certificate -> Last Experience return failed: ${JSON.stringify(backToLast)}`)

  // Realistic 1-second touchpad inertia swipes UP: 3 -> 2 -> 1 -> 0 must advance strictly 1 card per swipe and NEVER double-trigger out of Experience!
  const swipeUpWithInertia = async () => {
    for (const d of [-70, -65, -50, -40, -30, -22, -16, -12, -8, -6, -5, -4, -3]) {
      await wheel(d)
      await wait(80)
    }
    await wait(550)
  }

  await swipeUpWithInertia()
  const backTo2 = await readState()
  assert(Math.abs(backTo2.relProgress - 2) < 0.03 && backTo2.cards[2].opacity >= 0.99, `Upward swipe 3->2 double-triggered: ${JSON.stringify(backTo2)}`)

  await swipeUpWithInertia()
  const backTo1 = await readState()
  assert(Math.abs(backTo1.relProgress - 1) < 0.03 && backTo1.cards[1].opacity >= 0.99, `Upward swipe 2->1 double-triggered: ${JSON.stringify(backTo1)}`)

  await swipeUpWithInertia()
  const backTo0 = await readState()
  assert(Math.abs(backTo0.relProgress) < 0.03 && backTo0.expTop === 0 && backTo0.cards[0].opacity >= 0.99, `Upward swipe 1->0 double-triggered out of Experience: ${JSON.stringify(backTo0)}`)
  await screenshot('exp-06-upward-back-to-card0')

  // Intentional fresh scroll UP from settled Card 0 -> exits smoothly to #shs-section
  await wheel(-80)
  await wait(950)
  const exitedToShs = await evaluate(`Math.round(document.querySelector('#shs-section').getBoundingClientRect().top)`)
  assert(Math.abs(exitedToShs) <= 4, `Intentional fresh scroll up from Card 0 did not reach #shs-section cleanly: shsTop=${exitedToShs}`)

  // Re-enter Experience & simulate manual scrollbar drag stopping mid-way (progress = 1.44) -> ScrollTrigger snap must settle cleanly onto 1 or 2!
  await evaluate(`document.querySelector('a[href="#experience"]').click()`)
  await wait(1600)
  await evaluate(`(() => { const exp = document.querySelector('#experience'); const top = exp.getBoundingClientRect().top + scrollY; window.scrollTo(0, top + Math.round(window.innerHeight * 1.44)); window.dispatchEvent(new Event('scroll')); })()`)
  await wait(1250)
  const snappedDrag = await readState()
  assert(Math.abs(snappedDrag.relProgress - Math.round(snappedDrag.relProgress)) < 0.03, `Scrollbar drag mid-way did not snap cleanly to an integer card: ${JSON.stringify(snappedDrag)}`)

  assert(runtimeErrors.length === 0, `Runtime errors detected: ${JSON.stringify(runtimeErrors)}`)

  console.log(JSON.stringify({
    status: 'PASS',
    scope: 'experience-gsap-snap-runtime',
    shotDir,
    stops: [card0.relProgress, card1.relProgress, card2.relProgress, card3.relProgress, atCert.certTop, backToLast.relProgress, backTo2.relProgress, backTo1.relProgress, backTo0.relProgress, exitedToShs, snappedDrag.relProgress],
    dots: [card0.dotTop, card1.dotTop, card2.dotTop, card3.dotTop],
    navWhiteGlass: { bg: card0.navPillBg, color: card0.navActiveColor }
  }, null, 2))
} finally {
  try { socket?.close() } catch { /* ignore */ }
  stopChildren()
  await rm(profilePath, { recursive: true, force: true }).catch(() => undefined)
}
