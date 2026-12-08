import { inject, onBeforeUnmount, provide, readonly, ref, type InjectionKey, type Ref } from 'vue'

const TOUCH_DESKTOP_MODE_KEY: InjectionKey<Readonly<Ref<boolean>>> = Symbol('touch-desktop-mode')
const TOUCH_DEVICE_KEY: InjectionKey<Readonly<Ref<boolean>>> = Symbol('touch-device')
const HTML_CLASS = 'is-touch-desktop-mode'
const fallbackInactive = readonly(ref(false))
// Matches typical 16:9 laptop browser viewport height (1536x864 @125% minus taskbar/chrome bar ≈ 730px)
const TOUCH_DESKTOP_VH_UNIT = 7.3
const TOUCH_DESKTOP_VW_UNIT = 14.4

let activeGuestProviders = 0

function matchesMedia(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query).matches
    : false
}

function classifyTouchHardware(): { isPhoneHardware: boolean; isTouchOnlyTablet: boolean; longScreen: number } {
  const shortScreen = Math.min(window.screen.width, window.screen.height)
  const longScreen = Math.max(window.screen.width, window.screen.height)
  const isPhoneHardware =
    shortScreen > 0 &&
    shortScreen <= 500 &&
    navigator.maxTouchPoints > 0 &&
    !matchesMedia('(hover: hover) and (pointer: fine)')
  const isTouchOnlyTablet =
    shortScreen > 500 &&
    shortScreen < 1100 &&
    matchesMedia('(hover: none) and (pointer: coarse)') &&
    !matchesMedia('(any-pointer: fine)')
  return { isPhoneHardware, isTouchOnlyTablet, longScreen }
}

/**
 * True on phones (portrait or landscape, including with Bluetooth mouse) and
 * touch-only tablets; strictly false on all real laptops/desktops (including
 * touchscreen laptops and split-screen desktop windows).
 */
export function evaluateIsTouchDevice(): boolean {
  if (typeof window === 'undefined') return false
  const { isPhoneHardware, isTouchOnlyTablet } = classifyTouchHardware()
  return isPhoneHardware || isTouchOnlyTablet
}

/**
 * Detects phones/tablets rendering a desktop viewport (e.g. Chrome/Samsung/Safari
 * "Desktop site" at 980-1024px) while strictly excluding real laptops/desktops
 * (including touchscreen laptops and split-screen desktop windows) and native
 * mobile viewports (portrait & landscape).
 */
export function evaluateTouchDesktopMode(): boolean {
  if (typeof window === 'undefined') return false
  const { isPhoneHardware, isTouchOnlyTablet, longScreen } = classifyTouchHardware()
  const isPhoneDesktopViewport =
    window.innerWidth > longScreen + 2 || window.innerHeight > longScreen + 2
  const isPortraitOrNarrowTablet =
    isTouchOnlyTablet && (window.innerWidth <= 1100 || window.innerHeight > window.innerWidth)

  return ((isPhoneHardware && isPhoneDesktopViewport) || isPortraitOrNarrowTablet) && window.innerWidth > 768
}

function syncHtmlClass(active: boolean): void {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle(HTML_CLASS, active)
}

export function provideTouchDesktopMode(enabled: boolean): Readonly<Ref<boolean>> {
  if (!enabled || typeof window === 'undefined') {
    provide(TOUCH_DESKTOP_MODE_KEY, fallbackInactive)
    provide(TOUCH_DEVICE_KEY, fallbackInactive)
    return fallbackInactive
  }

  const active = ref(evaluateTouchDesktopMode())
  const touchDevice = ref(evaluateIsTouchDevice())
  const readonlyActive = readonly(active)
  provide(TOUCH_DESKTOP_MODE_KEY, readonlyActive)
  provide(TOUCH_DEVICE_KEY, readonly(touchDevice))

  activeGuestProviders += 1
  syncHtmlClass(active.value)

  const sync = () => {
    const next = evaluateTouchDesktopMode()
    const nextTouch = evaluateIsTouchDevice()
    if (active.value !== next) active.value = next
    if (touchDevice.value !== nextTouch) touchDevice.value = nextTouch
    syncHtmlClass(next)
  }

  const queries = typeof window.matchMedia === 'function'
    ? [
      window.matchMedia('(hover: none)'),
      window.matchMedia('(pointer: coarse)'),
      window.matchMedia('(any-pointer: fine)')
    ]
    : []
  window.addEventListener('resize', sync, { passive: true })
  window.addEventListener('orientationchange', sync, { passive: true })
  for (const mq of queries) {
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', sync)
    else mq.addListener?.(sync)
  }

  onBeforeUnmount(() => {
    window.removeEventListener('resize', sync)
    window.removeEventListener('orientationchange', sync)
    for (const mq of queries) {
      if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', sync)
      else mq.removeListener?.(sync)
    }
    activeGuestProviders = Math.max(0, activeGuestProviders - 1)
    if (activeGuestProviders === 0) syncHtmlClass(false)
  })

  return readonlyActive
}

export function useInjectedTouchDesktopMode(): Readonly<Ref<boolean>> {
  return inject(TOUCH_DESKTOP_MODE_KEY, fallbackInactive)
}

export function useInjectedTouchDevice(): Readonly<Ref<boolean>> {
  return inject(TOUCH_DEVICE_KEY, fallbackInactive)
}

/**
 * Translates viewport-relative vh/vw units to the 1440x730 desktop canvas scale
 * ONLY when touch desktop mode is active. Real laptops/desktops receive the
 * original string unmodified.
 */
export function resolveGuestViewportUnits(value: string | undefined, active: boolean): string | undefined {
  if (!active || !value) return value
  return value
    .replace(/(-?\d+(?:\.\d+)?)[dls]?vh\b/gi, (_, n: string) => `${Number((Number(n) * TOUCH_DESKTOP_VH_UNIT).toFixed(3))}px`)
    .replace(/(-?\d+(?:\.\d+)?)vw\b/gi, (_, n: string) => `${Number((Number(n) * TOUCH_DESKTOP_VW_UNIT).toFixed(3))}px`)
}
