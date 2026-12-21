import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  root: process.cwd(),
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false },
  appType: 'custom'
})

try {
  const {
    evaluateIsTouchDevice,
    evaluateTouchDesktopMode,
    resolveBreakpointWidth,
    resolveGuestViewportUnits,
    syncGuestViewportMeta
  } = await server.ssrLoadModule('/src/composables/useTouchDesktopMode.ts')

  const originalWindow = globalThis.window
  const originalNavigator = globalThis.navigator
  const originalDocument = globalThis.document

  const setEnv = ({
    screenW,
    screenH,
    innerW,
    innerH = screenH,
    maxTouch,
    hoverNone,
    coarse,
    anyFine,
    omitMatchMedia = false,
    viewportContent = 'width=device-width, initial-scale=1.0, viewport-fit=cover',
    touchDesktopClass = false
  }) => {
    const media = {
      '(hover: none)': hoverNone,
      '(pointer: coarse)': coarse,
      '(hover: none) and (pointer: coarse)': hoverNone && coarse,
      '(hover: hover) and (pointer: fine)': !hoverNone && !coarse && anyFine,
      '(any-pointer: fine)': anyFine
    }
    const win = {
      screen: { width: screenW, height: screenH },
      innerWidth: innerW,
      innerHeight: innerH,
      addEventListener() {},
      removeEventListener() {}
    }
    if (!omitMatchMedia) {
      win.matchMedia = (q) => ({ matches: Boolean(media[q]), addEventListener() {}, removeEventListener() {} })
    }
    const classes = new Set(touchDesktopClass ? ['is-touch-desktop-mode'] : [])
    let currentViewport = viewportContent
    let setCalls = 0
    const metaEl = {
      getAttribute: (attr) => (attr === 'content' ? currentViewport : null),
      setAttribute: (attr, value) => {
        if (attr === 'content') {
          currentViewport = value
          setCalls += 1
        }
      }
    }
    Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'navigator', { value: { maxTouchPoints: maxTouch }, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'document', {
      value: {
        documentElement: {
          classList: {
            toggle(name, force) {
              if (force === undefined) {
                if (classes.has(name)) classes.delete(name)
                else classes.add(name)
                return classes.has(name)
              }
              if (force) classes.add(name)
              else classes.delete(name)
              return force
            },
            contains(name) {
              return classes.has(name)
            }
          }
        },
        querySelector(selector) {
          return selector === 'meta[name="viewport"]' ? metaEl : null
        }
      },
      configurable: true,
      writable: true
    })
    return {
      getViewportContent: () => currentViewport,
      getSetCalls: () => setCalls
    }
  }

  try {
    // 1. Guard matrix: laptops MUST stay false; phone desktop modes & touch tablets > 768 MUST be true
    const cases = [
      { label: 'MacBook Air 13 1440x900', screenW: 1440, screenH: 900, innerW: 1440, innerH: 810, maxTouch: 0, hoverNone: false, coarse: false, anyFine: true, expect: false, expectTouch: false },
      { label: 'MacBook Pro 14 1512x982', screenW: 1512, screenH: 982, innerW: 1512, innerH: 885, maxTouch: 0, hoverNone: false, coarse: false, anyFine: true, expect: false, expectTouch: false },
      { label: 'MacBook Air 13 Larger Text 1024x640', screenW: 1024, screenH: 640, innerW: 1024, innerH: 560, maxTouch: 0, hoverNone: false, coarse: false, anyFine: true, expect: false, expectTouch: false },
      { label: 'Laptop 1440x900', screenW: 1440, screenH: 900, innerW: 1440, innerH: 900, maxTouch: 0, hoverNone: false, coarse: false, anyFine: true, expect: false, expectTouch: false },
      { label: 'Laptop Touchscreen 1366x768', screenW: 1366, screenH: 768, innerW: 1366, innerH: 768, maxTouch: 10, hoverNone: false, coarse: false, anyFine: true, expect: false, expectTouch: false },
      { label: 'Laptop Touchscreen 1080p @200% DPI 960x540', screenW: 960, screenH: 540, innerW: 960, innerH: 460, maxTouch: 10, hoverNone: false, coarse: false, anyFine: true, expect: false, expectTouch: false },
      { label: 'Laptop Touchscreen 768p @175% DPI 781x439', screenW: 781, screenH: 439, innerW: 781, innerH: 380, maxTouch: 10, hoverNone: false, coarse: false, anyFine: true, expect: false, expectTouch: false },
      { label: 'Laptop Split-screen 960x1040', screenW: 1920, screenH: 1080, innerW: 960, innerH: 1040, maxTouch: 10, hoverNone: false, coarse: false, anyFine: true, expect: false, expectTouch: false },
      { label: 'Laptop small 1024x768', screenW: 1024, screenH: 768, innerW: 1024, innerH: 768, maxTouch: 0, hoverNone: false, coarse: false, anyFine: true, expect: false, expectTouch: false },
      { label: 'Phone Mobile Portrait 390x844', screenW: 390, screenH: 844, innerW: 390, innerH: 844, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: true, expectTouch: true },
      { label: 'Phone Mobile Landscape iPhone 15 844x390', screenW: 844, screenH: 390, innerW: 844, innerH: 390, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: true, expectTouch: true },
      { label: 'Phone Mobile Landscape Samsung A55 915x412', screenW: 915, screenH: 412, innerW: 915, innerH: 412, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: true, expectTouch: true },
      { label: 'Phone Mobile Landscape iPhone 16 Pro Max 956x440', screenW: 956, screenH: 440, innerW: 956, innerH: 440, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: true, expectTouch: true },
      { label: 'Phone Desktop Portrait 980x2178', screenW: 390, screenH: 844, innerW: 980, innerH: 2178, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: true, expectTouch: true },
      { label: 'Phone Desktop Landscape 980x450', screenW: 844, screenH: 390, innerW: 980, innerH: 450, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: true, expectTouch: true },
      { label: 'Phone Desktop + Bluetooth mouse 980x2178', screenW: 390, screenH: 844, innerW: 980, innerH: 2178, maxTouch: 5, hoverNone: false, coarse: true, anyFine: true, expect: true, expectTouch: true },
      { label: 'Phone Desktop after Safari expands innerW=1440 (no flip-flop)', screenW: 390, screenH: 844, innerW: 1440, innerH: 3115, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: true, expectTouch: true },
      { label: 'iPad exact 768px boundary', screenW: 768, screenH: 1024, innerW: 768, innerH: 1024, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: false, expectTouch: true },
      { label: 'iPad 820px portrait', screenW: 820, screenH: 1180, innerW: 820, innerH: 1180, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: true, expectTouch: true },
      { label: 'iPad Air Landscape 1180x820 (no 1440px overflow)', screenW: 1180, screenH: 820, innerW: 1180, innerH: 730, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: false, expectTouch: true },
      { label: 'iPad Pro 12.9 Landscape 1366x1024 (no 1440px overflow)', screenW: 1366, screenH: 1024, innerW: 1366, innerH: 930, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, expect: false, expectTouch: true },
      { label: 'No matchMedia fallback (phone hardware still works, zero crash)', screenW: 390, screenH: 844, innerW: 980, innerH: 2178, maxTouch: 5, hoverNone: false, coarse: false, anyFine: false, omitMatchMedia: true, expect: true, expectTouch: true }
    ]

    for (const c of cases) {
      setEnv(c)
      assert.equal(evaluateTouchDesktopMode(), c.expect, `Guard mismatch for ${c.label}`)
      assert.equal(evaluateIsTouchDevice(), c.expectTouch, `Touch device mismatch for ${c.label}`)
    }

    // 2. Viewport unit converter: untouched when inactive; scales vh/dvh/svh/lvh/vw to 1440x730 when active
    assert.equal(resolveGuestViewportUnits('100vh', false), '100vh')
    assert.equal(resolveGuestViewportUnits('clamp(320px, 36vw, 520px)', false), 'clamp(320px, 36vw, 520px)')
    assert.equal(resolveGuestViewportUnits('100vh', true), '730px')
    assert.equal(resolveGuestViewportUnits('100dvh', true), '730px')
    assert.equal(resolveGuestViewportUnits('100svh', true), '730px')
    assert.equal(resolveGuestViewportUnits('100lvh', true), '730px')
    assert.equal(resolveGuestViewportUnits('120vh', true), '876px')
    assert.equal(resolveGuestViewportUnits('-3vh', true), '-21.9px')
    assert.equal(resolveGuestViewportUnits('calc(100vh - 13.5rem)', true), 'calc(730px - 13.5rem)')
    assert.equal(resolveGuestViewportUnits('clamp(320px, 36vw, 520px)', true), 'clamp(320px, 518.4px, 520px)')

    // 3. provideTouchDesktopMode safety when window.matchMedia is absent (Vue component mount smoke)
    const { createSSRApp, defineComponent } = await import('vue')
    const { renderToString } = await import('vue/server-renderer')
    const { provideTouchDesktopMode } = await server.ssrLoadModule('/src/composables/useTouchDesktopMode.ts')
    setEnv({ screenW: 390, screenH: 844, innerW: 980, maxTouch: 5, hoverNone: false, coarse: false, anyFine: false, omitMatchMedia: true })
    const app = createSSRApp(defineComponent({
      setup() {
        const active = provideTouchDesktopMode(true)
        assert.equal(active.value, true)
        return () => 'ok'
      }
    }))
    await renderToString(app)

    // 4. syncGuestViewportMeta: phone switches Guest <-> Admin; laptops/touchscreen laptops/tablets never mutate viewport
    const phoneState = setEnv({ screenW: 390, screenH: 844, innerW: 390, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false })
    assert.equal(syncGuestViewportMeta(true), true)
    assert.equal(phoneState.getViewportContent(), 'width=1440, viewport-fit=cover')
    assert.equal(syncGuestViewportMeta(true), false)
    assert.equal(phoneState.getSetCalls(), 1)
    assert.equal(syncGuestViewportMeta(false), false)
    assert.equal(phoneState.getViewportContent(), 'width=device-width, initial-scale=1.0, viewport-fit=cover')
    assert.equal(phoneState.getSetCalls(), 2)

    const laptopState = setEnv({ screenW: 1440, screenH: 900, innerW: 1440, maxTouch: 0, hoverNone: false, coarse: false, anyFine: true })
    assert.equal(syncGuestViewportMeta(true), false)
    assert.equal(syncGuestViewportMeta(false), false)
    assert.equal(laptopState.getSetCalls(), 0)
    assert.equal(laptopState.getViewportContent(), 'width=device-width, initial-scale=1.0, viewport-fit=cover')

    const touchLaptopState = setEnv({ screenW: 960, screenH: 540, innerW: 960, maxTouch: 10, hoverNone: false, coarse: false, anyFine: true })
    assert.equal(syncGuestViewportMeta(true), false)
    assert.equal(touchLaptopState.getSetCalls(), 0)

    const tabletState = setEnv({ screenW: 820, screenH: 1180, innerW: 820, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false })
    assert.equal(syncGuestViewportMeta(true), false)
    assert.equal(tabletState.getSetCalls(), 0)

    // 5. resolveBreakpointWidth: enforces >=1440 floor ONLY when is-touch-desktop-mode is on <html>
    setEnv({ screenW: 390, screenH: 844, innerW: 390, maxTouch: 5, hoverNone: true, coarse: true, anyFine: false, touchDesktopClass: true })
    assert.equal(resolveBreakpointWidth({ clientWidth: 390 }), 1440)
    assert.equal(resolveBreakpointWidth({ clientWidth: 1600 }), 1600)
    assert.equal(resolveBreakpointWidth({ clientWidth: 0 }), 1440)

    setEnv({ screenW: 1440, screenH: 900, innerW: 1024, maxTouch: 0, hoverNone: false, coarse: false, anyFine: true, touchDesktopClass: false })
    assert.equal(resolveBreakpointWidth({ clientWidth: 390 }), 390)
    assert.equal(resolveBreakpointWidth({ clientWidth: 1024 }), 1024)
    assert.equal(resolveBreakpointWidth({ clientWidth: 0 }), 1024)

    console.log(JSON.stringify({ status: 'PASS', testedGuardCases: cases.length, testedUnitCases: 9, viewportMetaChecked: true, breakpointFloorChecked: true, matchMediaAbsentSafe: true }))
  } finally {
    Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'navigator', { value: originalNavigator, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'document', { value: originalDocument, configurable: true, writable: true })
  }
} finally {
  await server.close()
}
