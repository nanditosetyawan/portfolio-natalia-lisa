import { inject, onBeforeUnmount, provide, readonly, ref, type InjectionKey, type Ref } from 'vue'

const TOUCH_DESKTOP_MODE_KEY: InjectionKey<Readonly<Ref<boolean>>> = Symbol('touch-desktop-mode')
const TOUCH_DEVICE_KEY: InjectionKey<Readonly<Ref<boolean>>> = Symbol('touch-device')
const HTML_CLASS = 'is-touch-desktop-mode'
const DEFAULT_VIEWPORT_META = 'width=device-width, initial-scale=1.0, viewport-fit=cover'
const GUEST_DESKTOP_VIEWPORT_META = 'width=1440, viewport-fit=cover'
const fallbackInactive = readonly(ref(false))
// Aligns touch desktop canvas proportions with the 1440x760 Admin desktop reference
const TOUCH_DESKTOP_VH_UNIT = 7.6
const TOUCH_DESKTOP_VW_UNIT = 14.4

let activeGuestProviders = 0

function matchesMedia(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query).matches
    : false
}

function classifyTouchHardware(): { isPhoneHardware: boolean; isTouchOnlyTablet: boolean } {
  const shortScreen = Math.min(window.screen.width || 0, window.screen.height || 0)
  const isPhoneHardware =
    shortScreen > 0 &&
    shortScreen <= 500 &&
    (navigator.maxTouchPoints || 0) > 0 &&
    !matchesMedia('(hover: hover) and (pointer: fine)')
  const isTouchOnlyTablet =
    shortScreen > 500 &&
    shortScreen < 1100 &&
    matchesMedia('(hover: none) and (pointer: coarse)') &&
    !matchesMedia('(any-pointer: fine)')
  return { isPhoneHardware, isTouchOnlyTablet }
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
 * Enables 1440px desktop rendering on all phone hardware (portrait & landscape,
 * whether browser "Desktop site" is OFF or ON) and portrait/narrow touch-only
 * tablets (>768px), while strictly excluding laptops, touchscreen laptops,
 * MacBooks, exact-768px boundaries, and wide tablet landscape viewports.
 */
export function evaluateTouchDesktopMode(): boolean {
  if (typeof window === 'undefined') return false
  const { isPhoneHardware, isTouchOnlyTablet } = classifyTouchHardware()
  const isPortraitOrNarrowTablet =
    isTouchOnlyTablet && (window.innerWidth <= 1100 || window.innerHeight > window.innerWidth)

  return isPhoneHardware || (isPortraitOrNarrowTablet && window.innerWidth > 768)
}

export function syncGuestViewportMeta(isGuestRoute: boolean): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (!classifyTouchHardware().isPhoneHardware) return false
  const meta = document.querySelector?.('meta[name="viewport"]')
  if (!meta) return false
  const prev = meta.getAttribute('content') ?? ''
  const next = isGuestRoute ? GUEST_DESKTOP_VIEWPORT_META : DEFAULT_VIEWPORT_META
  if (prev !== next) meta.setAttribute('content', next)
  return next === GUEST_DESKTOP_VIEWPORT_META && prev.includes('device-width')
}

export function resolveBreakpointWidth(element: HTMLElement): number {
  const width = element.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 0)
  if (typeof document !== 'undefined' && document.documentElement?.classList?.contains?.(HTML_CLASS)) {
    return Math.max(1440, width)
  }
  return width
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
    if (next) syncGuestViewportMeta(true)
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
 * Translates viewport-relative vh/vw units to the shared guest reference units
 * (--guest-vh-unit / --guest-vw-unit) on desktop stage-scaled viewports and to
 * fixed 1440x760 pixels in touch desktop mode. Real unscaled mobile falls back
 * cleanly to 1vh / 1vw.
 */
export function resolveGuestViewportUnits(value: string | undefined, active: boolean): string | undefined {
  if (!value) return value
  if (active) {
    return value
      .replace(/(-?\d+(?:\.\d+)?)[dls]?vh\b/gi, (_, n: string) => `${Number((Number(n) * TOUCH_DESKTOP_VH_UNIT).toFixed(3))}px`)
      .replace(/(-?\d+(?:\.\d+)?)vw\b/gi, (_, n: string) => `${Number((Number(n) * TOUCH_DESKTOP_VW_UNIT).toFixed(3))}px`)
  }
  return value
    .replace(/(-?\d+(?:\.\d+)?)[dls]?vh\b/gi, (_, n: string) => `calc(${n} * var(--guest-vh-unit, 1vh))`)
    .replace(/(-?\d+(?:\.\d+)?)vw\b/gi, (_, n: string) => `calc(${n} * var(--guest-vw-unit, 1vw))`)
}
