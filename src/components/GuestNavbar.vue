<script setup lang="ts">
/**
 * GuestNavbar.vue — Global Navbar (self-contained)
 *
 * Fitur:
 * - Top state: transparent, full-width, rectangular
 * - Scrolled state: Dynamic Island (centered pill, glass/translucent)
 * - Hide: setelah 1800ms continuous downward scroll (> 80px)
 * - Show: segera saat scroll ke atas atau upward
 * - Pause reset: 1200ms berhenti scroll → reset accumulator
 * - Active section detection via IntersectionObserver
 * - Active pill indicator (animated liquid pill, perfectly symmetric)
 * - Section-aware text color (dark bg → cream, light bg → dark)
 * - Lenis smooth scroll untuk anchor navigation
 * - Programmatic scroll suppression saat click navigation
 * - Smooth transition from top nav to dynamic island without layout jumps (accelerated outer shell + inner container morphing)
 */

import { onMounted, onUnmounted, ref, computed, nextTick, watch } from 'vue'
import Lenis from 'lenis'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useEducationCollegeMagnet } from '../composables/useEducationCollegeMagnet'
import { useExperienceStepSnap } from '../composables/useExperienceStepSnap'
import { useSiteStore } from '../stores/site'
import { useSnapshotDomReapply } from '../editor/propertyRuntime'
import { activeGuestEditorSnapshot } from '../runtime/publishedRuntime'
import { useInjectedTouchDesktopMode } from '../composables/useTouchDesktopMode'
import {
  alphaBlend,
  chooseGlassMode,
  contrastRatio,
  DRAWER_DARK_GLASS_RGBA,
  DRAWER_LIGHT_GLASS_RGBA,
  DRAWER_OVERLAY_SCRIM_RGBA,
  parseCssColor,
  pickSafeInkByPolarity,
  PILL_BRIGHT_FROST_RGBA,
  PILL_DARK_GLASS_RGBA,
  PILL_LIGHT_GLASS_RGBA,
  relativeLuminance,
  resolveCompositeSectionColor,
  resolveElementAdaptPolarity,
  resolveScrolledNavbarInk,
  rgbaToCss,
  SCROLLED_CHARCOAL_TEXT_HEX,
  SCROLLED_LIGHT_TEXT_HEX,
  WCAG_TEXT_MIN_CONTRAST,
  type NavAdaptPolarity,
  type NavGlassMode,
  type RgbaColor
} from '../utils/navContrast'

// ──────────────────────────────────────────
// SECTION DEFINITIONS — from DEFAULT content
// ──────────────────────────────────────────
const props = defineProps<{ editorPreview?: boolean }>()

const site = useSiteStore()
const isTouchDesktopMode = useInjectedTouchDesktopMode()
useSnapshotDomReapply()
const sections = computed(() => site.current.content.navigation.sections)
const vConfig = computed(() => site.current.visual.navbar)

// Brand name from DEFAULT content
const brandName = computed(() => site.current.content.navigation.brand)

// Navigation items from DEFAULT content
const navItemsData = computed(() => site.current.content.navigation.navItems)

// Type for nav items
interface NavItem {
  id: string
  key: string
  label: string
  targetSectionId: string
  offsetMode: 'fixed' | 'align-bottom'
  offset: number
}

// ──────────────────────────────────────────
// NAVBAR TYPOGRAPHY CSS VARIABLES — from DEFAULT visual config
// Color is state-driven (dark-bg / light-bg / scrolled) via CSS classes,
// but the color VALUES themselves are sourced from DEFAULT.
// ──────────────────────────────────────────
const navbarStyle = computed(() => ({
  '--navbar-brand-font-family': vConfig.value.brand.fontFamily,
  '--navbar-brand-font-size': vConfig.value.brand.fontSize,
  '--navbar-brand-font-weight': vConfig.value.brand.fontWeight,
  '--navbar-brand-letter-spacing': vConfig.value.brand.letterSpacing,
  '--navbar-brand-line-height': vConfig.value.brand.lineHeight,
  '--navbar-navlink-font-family': vConfig.value.navLink.fontFamily,
  '--navbar-navlink-font-size': vConfig.value.navLink.fontSize,
  '--navbar-navlink-font-weight': vConfig.value.navLink.fontWeight,
  '--navbar-navlink-letter-spacing': vConfig.value.navLink.letterSpacing,
  '--navbar-navlink-line-height': vConfig.value.navLink.lineHeight,
  '--navbar-navlink-scrolled-font-size': vConfig.value.navLink.scrolledFontSize,
  '--navbar-navlink-mobile-font-size': vConfig.value.navLink.mobileFontSize,
}))

// ──────────────────────────────────────────
// STATE
// ──────────────────────────────────────────
const PILL_ACTIVE_LIGHT_BG = 'rgba(24, 14, 12, 0.18)'
const PILL_ACTIVE_CHARCOAL_BG = 'rgba(255, 255, 255, 0.58)'
const PILL_ACTIVE_LIGHT_BORDER = 'transparent'
const PILL_ACTIVE_DARK_BG = 'rgba(255, 244, 224, 0.16)'
const PILL_ACTIVE_DARK_BORDER = 'rgba(255, 240, 190, 0.32)'
const DEFAULT_HERO_BG: RgbaColor = { r: 141, g: 54, b: 58, a: 1 }

const navRootRef = ref<HTMLElement | null>(null)
const innerRef = ref<HTMLElement | null>(null)

const isScrolled     = ref(false)
const isHidden       = ref(false)
const activeKey      = ref('main')
const isDarkSection  = ref(true)   // live backdrop polarity under navbar (dark -> light ink, light -> dark ink)
const pillReady      = ref(false)
const mobileMenuOpen = ref(false)
const brandTextRef   = ref<HTMLElement | null>(null)
const customBrandColor = ref('')

const liveSectionBgRgba = ref<RgbaColor>({ ...DEFAULT_HERO_BG })
const liveBgHasImageUrl = ref(false)
const scrolledIsNearWhite = ref(false)
const pillGlassMode = ref<NavGlassMode>('dark')
const burgerGlassMode = ref<NavGlassMode>('dark')
const drawerGlassMode = ref<NavGlassMode>('dark')
const safeDarkInkCss = ref(SCROLLED_CHARCOAL_TEXT_HEX)
const safeLightInkCss = ref(SCROLLED_LIGHT_TEXT_HEX)
const safeBurgerDarkInkCss = ref(SCROLLED_CHARCOAL_TEXT_HEX)
const safeBurgerLightInkCss = ref('#FFF0BE')
const brandAdapt = ref<NavAdaptPolarity | undefined>(undefined)
const brandHoverSafe = ref<'true' | 'false' | undefined>(undefined)
const burgerAdapt = ref<NavAdaptPolarity | undefined>(undefined)
const navItemAdapt = ref<Record<string, NavAdaptPolarity | undefined>>({})
const navItemHoverSafe = ref<Record<string, 'true' | 'false' | undefined>>({})
const navItemBtnHoverAdapt = ref<Record<string, NavAdaptPolarity | undefined>>({})
const navItemBtnHoverInk = ref<Record<string, string | undefined>>({})
const drawerStyleRevision = ref(0)

let styleMutationObserver: MutationObserver | null = null
let menuMutationObserver: MutationObserver | null = null
let contrastRafId = 0
let lastDrawerStyleSig = ''
let isUnmounted = false

function glassTintWithImageBoost(preset: RgbaColor, boostAlpha = liveBgHasImageUrl.value ? 0.04 : 0): RgbaColor {
  return boostAlpha > 0 ? { ...preset, a: Math.min(0.92, preset.a + boostAlpha) } : preset
}

const navbarSurfaceStyle = computed(() => {
  const pillGlassRgba = glassTintWithImageBoost(PILL_BRIGHT_FROST_RGBA)
  const burgerGlassRgba = glassTintWithImageBoost(
    isScrolled.value ? PILL_BRIGHT_FROST_RGBA : (burgerGlassMode.value === 'dark' ? PILL_DARK_GLASS_RGBA : PILL_LIGHT_GLASS_RGBA)
  )
  const defaultDesktopInk = !isScrolled.value
    ? (isDarkSection.value ? safeLightInkCss.value : safeDarkInkCss.value)
    : (scrolledIsNearWhite.value ? safeDarkInkCss.value : safeLightInkCss.value)
  const defaultBurgerInk = !isScrolled.value
    ? (isDarkSection.value ? safeBurgerLightInkCss.value : safeBurgerDarkInkCss.value)
    : (scrolledIsNearWhite.value ? safeBurgerDarkInkCss.value : safeBurgerLightInkCss.value)
  const scrolledShadow = scrolledIsNearWhite.value
    ? '0 1px 0 rgba(255, 255, 255, 0.35)'
    : '0 0 2px rgba(24, 14, 10, 0.20), 0 0 5px rgba(24, 14, 10, 0.20), 0 1px 3px rgba(24, 14, 10, 0.16)'
  const topImageShadow = liveBgHasImageUrl.value
    ? (isDarkSection.value ? '0 1px 10px rgba(0, 0, 0, 0.42)' : '0 1px 10px rgba(255, 255, 255, 0.55)')
    : '0 0 0 transparent'

  return {
    ...navbarStyle.value,
    '--navbar-default-text': defaultDesktopInk,
    '--navbar-safe-dark-ink': safeDarkInkCss.value,
    '--navbar-safe-light-ink': safeLightInkCss.value,
    '--navbar-text-shadow': isScrolled.value ? scrolledShadow : topImageShadow,
    '--navbar-glass-bg': isScrolled.value ? rgbaToCss(pillGlassRgba) : 'transparent',
    '--navbar-glass-sheen': isScrolled.value
      ? 'linear-gradient(170deg, rgba(255, 255, 255, 0.26) 0%, rgba(255, 255, 255, 0.06) 45%, rgba(255, 255, 255, 0.14) 100%)'
      : 'none',
    '--navbar-glass-border': 'transparent',
    '--navbar-glass-shadow': isScrolled.value
      ? '0 12px 32px rgba(24, 14, 10, 0.16), 0 2px 8px rgba(24, 14, 10, 0.08)'
      : 'none',
    '--navbar-pill-bg': isScrolled.value
      ? (scrolledIsNearWhite.value ? PILL_ACTIVE_CHARCOAL_BG : PILL_ACTIVE_LIGHT_BG)
      : (isDarkSection.value ? PILL_ACTIVE_DARK_BG : 'rgba(90, 62, 53, 0.12)'),
    '--navbar-pill-border': isScrolled.value ? PILL_ACTIVE_LIGHT_BORDER : (isDarkSection.value ? PILL_ACTIVE_DARK_BORDER : 'rgba(90, 62, 53, 0.20)'),
    '--navbar-pill-shadow': isScrolled.value && scrolledIsNearWhite.value
      ? '0 2px 10px rgba(52, 56, 55, 0.08)'
      : 'none',
    '--navbar-burger-default-text': defaultBurgerInk,
    '--navbar-burger-safe-dark-ink': safeBurgerDarkInkCss.value,
    '--navbar-burger-safe-light-ink': safeBurgerLightInkCss.value,
    '--navbar-burger-glass-bg': rgbaToCss(burgerGlassRgba),
    '--navbar-burger-glass-border': isScrolled.value || burgerGlassMode.value === 'light'
      ? 'rgba(255, 255, 255, 0.72)'
      : 'rgba(255, 255, 255, 0.42)',
    '--navbar-burger-glass-shadow': isScrolled.value
      ? '0 6px 20px rgba(32, 16, 12, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.85)'
      : (burgerGlassMode.value === 'dark'
          ? '0 6px 20px rgba(10, 5, 3, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.28)'
          : '0 6px 20px rgba(60, 40, 28, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.92)'),
    '--navbar-burger-residue-bg': isScrolled.value || burgerGlassMode.value === 'light'
      ? 'radial-gradient(ellipse at 30% 50%, rgba(255, 255, 255, 0.78), rgba(205, 185, 168, 0.34))'
      : 'radial-gradient(ellipse at 30% 50%, rgba(255, 245, 225, 0.45), rgba(255, 240, 200, 0.14))',
  }
})

const drawerSurfaceStyle = computed(() => {
  void drawerStyleRevision.value
  const drawerGlassRgba = glassTintWithImageBoost(
    drawerGlassMode.value === 'dark' ? DRAWER_DARK_GLASS_RGBA : DRAWER_LIGHT_GLASS_RGBA
  )
  const drawerBackdrop = alphaBlend(DRAWER_OVERLAY_SCRIM_RGBA, liveSectionBgRgba.value)
  const drawerSurfaceRgb = alphaBlend(drawerGlassRgba, drawerBackdrop)
  const safeDrawerInk = drawerGlassMode.value === 'dark'
    ? pickSafeInkByPolarity('light', drawerSurfaceRgb, [vConfig.value.colors.darkBgText, vConfig.value.colors.scrolledText, '#FFFFFF'])
    : pickSafeInkByPolarity('dark', drawerSurfaceRgb, [vConfig.value.colors.lightBgText, '#1E1410'])
  return {
    ...navbarStyle.value,
    '--navbar-drawer-bg': rgbaToCss(drawerGlassRgba),
    '--navbar-drawer-text': safeDrawerInk,
  }
})

// Lenis instance
let lenis: Lenis | null = null
let lenisFrameId = 0
const educationCollegeMagnet = useEducationCollegeMagnet()
const experienceStepSnap = useExperienceStepSnap()

// Scroll tracking — mirrors dom.ts reference pattern
let lastScrollY       = 0
let downScrollAccumMs = 0        // accumulated ms while continuously scrolling down
let lastDownScrollAt: number | null = null  // timestamp of last down-scroll tick
let pauseTimer: ReturnType<typeof setTimeout> | null = null
let flickTimer: ReturnType<typeof setTimeout> | null = null
let navClickTimer: ReturnType<typeof setTimeout> | null = null
let rafId             = 0
let suppressHide      = false
let navProgrammaticLockActive = false
let isFlicking        = false    // true when a single fast-flick is detected

function acquireNavProgrammaticLock(): void {
  if (navProgrammaticLockActive) return
  navProgrammaticLockActive = true
  educationCollegeMagnet.setProgrammaticNavigation(true)
  experienceStepSnap.setProgrammaticNavigation(true)
}

function releaseNavProgrammaticLock(): void {
  if (!navProgrammaticLockActive) return
  navProgrammaticLockActive = false
  educationCollegeMagnet.setProgrammaticNavigation(false)
  experienceStepSnap.setProgrammaticNavigation(false)
}

const SCROLL_TOP_THRESHOLD   = 18    // px from top
const HIDE_THRESH_SCROLL_MIN = 80    // min scroll depth before hide is possible
const HIDE_ACCUM_MS          = 2800  // accumulated down-scroll time to trigger hide (raised)
const PAUSE_RESET_MS         = 1200  // ms of pause → reset accumulator
const FLICK_VELOCITY_PX      = 80    // single-tick deltaY above this = user flick gesture
const FLICK_COOLDOWN_MS      = 900   // ms to wait after flick before resuming accumulation

// Active pill DOM refs
const menuRef = ref<HTMLElement | null>(null)
const pillRef = ref<HTMLElement | null>(null)

// ──────────────────────────────────────────
// SCROLL DIRECTION LOGIC (via rAF)
// ──────────────────────────────────────────
function tick() {
  if (mobileMenuOpen.value) return
  const currentY = window.scrollY
  const now      = Date.now()

  // TOP STATE — always visible, reset accumulator and resync section theme to top (#main)
  if (currentY <= SCROLL_TOP_THRESHOLD) {
    isScrolled.value    = false
    isHidden.value      = false
    downScrollAccumMs   = 0
    lastDownScrollAt    = null
    suppressHide        = false
    clearPauseTimer()
    syncActiveSectionFromViewport()
    syncNavbarContrast()
    lastScrollY = currentY
    return
  }

  // SCROLLED STATE
  if (!isScrolled.value) {
    isScrolled.value = true
    updatePill(activeKey.value)
  }
  syncNavbarContrast()

  const scrollingDown = currentY > lastScrollY
  const scrollingUp   = currentY < lastScrollY

  if (scrollingUp) {
    // Show immediately on upward scroll
    isHidden.value      = false
    downScrollAccumMs   = 0
    lastDownScrollAt    = null
    clearPauseTimer()
  } else if (scrollingDown && currentY > HIDE_THRESH_SCROLL_MIN) {
    if (!isHidden.value) {
      const deltaY = currentY - lastScrollY

      // FLICK GUARD: If single tick moves too far, it's a throw/flick gesture
      // Don't accumulate hide-time for flicks — reset cooldown timer
      if (deltaY >= FLICK_VELOCITY_PX) {
        isFlicking = true
        downScrollAccumMs = 0
        lastDownScrollAt  = null
        // Clear any existing flick cooldown and restart
        if (flickTimer) { clearTimeout(flickTimer); flickTimer = null }
        flickTimer = setTimeout(() => {
          isFlicking = false
          flickTimer = null
        }, FLICK_COOLDOWN_MS)
      }

      // Only accumulate hide-time during sustained slow scroll (not a flick)
      if (!isFlicking) {
        if (lastDownScrollAt !== null) {
          downScrollAccumMs += now - lastDownScrollAt
        }
        lastDownScrollAt = now

        // Schedule pause reset (restart on each non-flick down tick)
        startPauseTimer()

        if (downScrollAccumMs >= HIDE_ACCUM_MS && !suppressHide) {
          isHidden.value      = true
          downScrollAccumMs   = 0
          lastDownScrollAt    = null
        }
      } else {
        // During flick — still schedule pause reset so accumulator clears properly
        startPauseTimer()
      }
    }
  }

  lastScrollY = currentY

  if (
    isTouchDesktopMode.value &&
    !suppressHide &&
    currentY + window.innerHeight >= document.documentElement.scrollHeight - 48
  ) {
    syncActiveSectionFromViewport()
    syncNavbarContrast()
  }
}

function scheduleTick() {
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    tick()
  })
}

function clearPauseTimer() {
  if (pauseTimer) { clearTimeout(pauseTimer); pauseTimer = null }
}

function startPauseTimer() {
  clearPauseTimer()
  pauseTimer = setTimeout(() => {
    // 1200ms of no down-scroll → reset accumulator (pause mid-scroll)
    downScrollAccumMs = 0
    lastDownScrollAt  = null
  }, PAUSE_RESET_MS)
}

// ──────────────────────────────────────────
// ACTIVE PILL POSITION UPDATE
// ──────────────────────────────────────────
let pillFrameId = 0
let pillResizeObserver: ResizeObserver | null = null
let observedInnerEl: HTMLElement | null = null

function updatePill(key: string) {
  nextTick(() => {
    if (pillFrameId) cancelAnimationFrame(pillFrameId)
    pillFrameId = requestAnimationFrame(() => {
      pillFrameId = 0
      if (!menuRef.value || !pillRef.value) return
      const link = menuRef.value.querySelector(`[data-key="${key}"]`) as HTMLElement | null
      if (!link) return
      const menuRect  = menuRef.value.getBoundingClientRect()
      const linkRect  = link.getBoundingClientRect()
      if (linkRect.width <= 0) return
      const left = linkRect.left - menuRect.left
      pillRef.value.style.left  = `${left}px`
      pillRef.value.style.width = `${linkRect.width}px`
      pillReady.value = true
    })
  })
}

function handleLayoutTransitionEnd(event: TransitionEvent) {
  if (isUnmounted || !isScrolled.value) return
  if (event.target === pillRef.value) return
  if (
    event.target === innerRef.value ||
    event.target === menuRef.value ||
    (event.target as HTMLElement | null)?.classList?.contains('nav-link')
  ) {
    updatePill(activeKey.value)
  }
}

watch(isScrolled, (scrolled) => {
  if (scrolled) {
    updatePill(activeKey.value)
  }
})

// ──────────────────────────────────────────
// INTERSECTION OBSERVER — active section
// ──────────────────────────────────────────
let observer: IntersectionObserver | null = null

function syncActiveSectionFromViewport() {
  if (
    isTouchDesktopMode.value &&
    window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 48
  ) {
    const contactSec = sections.value.find(s => s.id === 'contact')
    if (contactSec) {
      const keyChanged = activeKey.value !== contactSec.menuKey
      activeKey.value = contactSec.menuKey
      if (keyChanged) updatePill(contactSec.menuKey)
      return
    }
  }
  const probeY = isTouchDesktopMode.value ? 140 : window.innerHeight * 0.4
  const matched = window.scrollY <= SCROLL_TOP_THRESHOLD
    ? sections.value[0]
    : sections.value.find((sec) => {
        const rect = document.getElementById(sec.id)?.getBoundingClientRect()
        return rect != null && rect.top <= probeY && rect.bottom > probeY
      })
  if (!matched) return
  const keyChanged = activeKey.value !== matched.menuKey
  activeKey.value = matched.menuKey
  if (keyChanged) updatePill(matched.menuKey)
}

function sampleElementCompositeBg(sampleEl: HTMLElement, targetEl?: HTMLElement): { rgb: RgbaColor; hasImageUrl: boolean } {
  const layers: string[] = []
  let cursor: HTMLElement | null = sampleEl
  while (cursor) {
    layers.push(getComputedStyle(cursor).backgroundColor)
    cursor = cursor.parentElement
  }
  const sampleBgImage = getComputedStyle(sampleEl).backgroundImage
  const targetBgImage = !targetEl || sampleEl === targetEl ? sampleBgImage : getComputedStyle(targetEl).backgroundImage
  const bgImage = sampleBgImage && sampleBgImage !== 'none' ? sampleBgImage : targetBgImage
  const resolved = resolveCompositeSectionColor(layers, bgImage)
  return { rgb: resolved.rgb, hasImageUrl: resolved.hasImageUrl }
}

function resolveSectionBackgroundSample(sectionEl: HTMLElement): { rgb: RgbaColor; hasImageUrl: boolean } {
  let sampleEl: HTMLElement = sectionEl
  if (sectionEl.dataset.entityId === 'experience-section-bg') {
    const sticky = sectionEl.querySelector<HTMLElement>('.exp-sticky-viewport')
    const stickyBg = sticky ? parseCssColor(getComputedStyle(sticky).backgroundColor) : null
    if (sticky && stickyBg && stickyBg.a > 0.02) sampleEl = sticky
  }
  return sampleElementCompositeBg(sampleEl, sectionEl)
}

function resolveSectionBgState(): { rgb: RgbaColor; hasImageUrl: boolean } {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return { rgb: { ...DEFAULT_HERO_BG }, hasImageUrl: false }
  }
  const scopeRoot = navRootRef.value?.closest('.guest-home') ?? document
  const sectionEls = [...scopeRoot.querySelectorAll<HTMLElement>('[data-editor-section-id][data-entity-id$="-section-bg"]')]
  if (!sectionEls.length) {
    return { rgb: { ...DEFAULT_HERO_BG }, hasImageUrl: false }
  }

  if (props.editorPreview || window.scrollY <= SCROLL_TOP_THRESHOLD) {
    const topEl = sectionEls.find((el) => el.dataset.entityId === 'portfolio-section-bg') ?? sectionEls[0]
    return resolveSectionBackgroundSample(topEl)
  }

  const innerRect = innerRef.value?.getBoundingClientRect()
  const bandTop = innerRect && innerRect.height > 0 ? Math.max(0, innerRect.top) : 14
  const bandBottom = innerRect && innerRect.height > 0 ? Math.max(bandTop + 1, innerRect.bottom) : 72

  const overlapping = sectionEls
    .map((el) => {
      const rect = el.getBoundingClientRect()
      const overlap = Math.min(bandBottom, rect.bottom) - Math.max(bandTop, rect.top)
      return { el, overlap }
    })
    .filter((entry) => entry.overlap > 0.5)

  if (overlapping.length === 1) {
    return resolveSectionBackgroundSample(overlapping[0].el)
  }

  if (overlapping.length > 1) {
    let totalWeight = 0
    let sumR = 0
    let sumG = 0
    let sumB = 0
    let anyImageUrl = false
    for (const { el, overlap } of overlapping) {
      const sample = resolveSectionBackgroundSample(el)
      totalWeight += overlap
      sumR += sample.rgb.r * overlap
      sumG += sample.rgb.g * overlap
      sumB += sample.rgb.b * overlap
      if (sample.hasImageUrl) anyImageUrl = true
    }
    if (totalWeight > 0) {
      return {
        rgb: { r: sumR / totalWeight, g: sumG / totalWeight, b: sumB / totalWeight, a: 1 },
        hasImageUrl: anyImageUrl
      }
    }
  }

  if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
    return resolveSectionBackgroundSample(sectionEls[sectionEls.length - 1])
  }

  return resolveSectionBackgroundSample(sectionEls[0])
}

function readLinkDomElement(itemId: string): HTMLElement | null {
  return menuRef.value?.querySelector<HTMLElement>(`[data-entity-id="${itemId}"]`) ?? null
}

function readInlineNavColor(el: HTMLElement | null): string {
  return el?.style.color?.trim() ?? ''
}

function evaluateHoverSafety(
  el: HTMLElement | null,
  baseSurfaceRgb: RgbaColor,
  itemFallbackBgRgb: RgbaColor
): 'true' | 'false' | undefined {
  if (!el || !el.classList.contains('snapshot-runtime-hover-color')) return undefined
  const hoverRaw = el.style.getPropertyValue('--snapshot-runtime-hover-color').trim()
  const hoverColor = parseCssColor(hoverRaw)
  if (!hoverColor) return undefined
  const hoverBgRaw = el.style.getPropertyValue('--snapshot-runtime-hover-bg').trim()
  const parsedHoverBg = parseCssColor(hoverBgRaw)
  const effectiveHoverBg = parsedHoverBg && parsedHoverBg.a > 0.02
    ? alphaBlend(parsedHoverBg, baseSurfaceRgb)
    : itemFallbackBgRgb
  return contrastRatio(hoverColor, effectiveHoverBg) >= WCAG_TEXT_MIN_CONTRAST ? 'true' : 'false'
}

function readDrawerStyleSignature(): string {
  const brand = brandTextRef.value
  const parts = [
    brand ? `${brand.style.color}|${brand.style.backgroundColor}|${brand.style.fontFamily}|${brand.style.fontWeight}|${brand.style.fontStyle}|${brand.style.letterSpacing}|${brand.style.textShadow}` : ''
  ]
  for (const item of navItemsData.value) {
    const el = readLinkDomElement(item.id)
    parts.push(el ? `${el.style.color}|${el.style.backgroundColor}|${el.style.fontFamily}|${el.style.fontWeight}|${el.style.fontStyle}|${el.style.letterSpacing}|${el.style.textShadow}` : '')
  }
  return parts.join(';')
}

function evaluateButtonHoverAdapt(
  el: HTMLElement | null,
  baseSurfaceRgb: RgbaColor,
  itemTextCandidate: string
): { adapt: NavAdaptPolarity; ink: string } | undefined {
  if (!el || !el.classList.contains('snapshot-runtime-button-hover')) return undefined
  if (
    el.classList.contains('snapshot-runtime-hover-color') &&
    evaluateHoverSafety(el, baseSurfaceRgb, baseSurfaceRgb) === 'true'
  ) {
    return undefined
  }
  const hoverBgRaw = el.style.getPropertyValue('--snapshot-runtime-hover-bg').trim()
  const parsedHoverBg = parseCssColor(hoverBgRaw)
  if (!parsedHoverBg || parsedHoverBg.a <= 0.02) return undefined
  const hoveredSurface = alphaBlend(parsedHoverBg, baseSurfaceRgb)
  const lightInk = pickSafeInkByPolarity('light', hoveredSurface, [vConfig.value.colors.scrolledText, vConfig.value.colors.darkBgText, '#FFFFFF'])
  const darkInk = pickSafeInkByPolarity('dark', hoveredSurface, [vConfig.value.colors.lightBgText, '#1E1410'])
  const adapt = resolveElementAdaptPolarity(
    itemTextCandidate,
    [hoveredSurface],
    parseCssColor(lightInk)!,
    parseCssColor(darkInk)!
  )
  if (!adapt) return undefined
  return { adapt, ink: adapt === 'light' ? lightInk : darkInk }
}

function syncNavbarContrast() {
  if (isUnmounted) return
  const { rgb: sectionRgb, hasImageUrl } = resolveSectionBgState()
  const boost = hasImageUrl ? 0.04 : 0
  const sectionIsDark = relativeLuminance(sectionRgb) < 0.36

  const brandEl = brandTextRef.value
  const brandColor = readInlineNavColor(brandEl)

  const linkEntries = navItemsData.value.map((item) => {
    const el = readLinkDomElement(item.id)
    const color = readInlineNavColor(el)
    const ownBg = el?.style.backgroundColor?.trim() ?? ''
    return { item, el, color, ownBg }
  })

  // Before scroll preserves user's custom colors verbatim; when scrolled, keep bright glass pill and switch font smoothly to #343837 only on near-white backgrounds.
  const scrolledInk = resolveScrolledNavbarInk(sectionRgb)
  const nextScrolledNearWhite = isScrolled.value && scrolledInk.isNearWhite
  const nextPillMode: NavGlassMode = isScrolled.value
    ? 'light'
    : (sectionIsDark ? 'dark' : 'light')
  const nextBurgerMode: NavGlassMode = nextPillMode

  const drawerBackdrop = alphaBlend(DRAWER_OVERLAY_SCRIM_RGBA, sectionRgb)
  const allDrawerProbeItems = [
    ...(brandColor ? [{ color: brandColor }] : []),
    ...linkEntries
      .filter((entry) => entry.color)
      .map((entry) => ({ color: entry.color, ownBgColor: entry.ownBg }))
  ]
  const nextDrawerMode = chooseGlassMode(allDrawerProbeItems, drawerBackdrop, {
    light: glassTintWithImageBoost(DRAWER_LIGHT_GLASS_RGBA, boost),
    dark: glassTintWithImageBoost(DRAWER_DARK_GLASS_RGBA, boost)
  })

  const activePillGlass = glassTintWithImageBoost(PILL_BRIGHT_FROST_RGBA, boost)
  const barSurface = isScrolled.value ? alphaBlend(activePillGlass, sectionRgb) : sectionRgb
  const barIsDark = relativeLuminance(barSurface) < 0.36

  const activeCapsuleColor = parseCssColor(
    isScrolled.value
      ? (scrolledInk.isNearWhite ? PILL_ACTIVE_CHARCOAL_BG : PILL_ACTIVE_LIGHT_BG)
      : (sectionIsDark ? PILL_ACTIVE_DARK_BG : 'rgba(90, 62, 53, 0.12)')
  )!
  const activeCapsuleSurface = alphaBlend(activeCapsuleColor, barSurface)

  const lightCandidates = isScrolled.value
    ? [SCROLLED_LIGHT_TEXT_HEX, vConfig.value.colors.scrolledText]
    : [vConfig.value.colors.darkBgText, SCROLLED_LIGHT_TEXT_HEX]
  const darkCandidates = [vConfig.value.colors.lightBgText, '#1E1410']
  const nextSafeLight = isScrolled.value ? SCROLLED_LIGHT_TEXT_HEX : pickSafeInkByPolarity('light', [barSurface, activeCapsuleSurface], lightCandidates)
  const nextSafeDark = isScrolled.value ? SCROLLED_CHARCOAL_TEXT_HEX : pickSafeInkByPolarity('dark', [barSurface, activeCapsuleSurface], darkCandidates)
  const safeLightRgb = parseCssColor(nextSafeLight)!
  const safeDarkRgb = parseCssColor(nextSafeDark)!
  const defaultBarInk = isScrolled.value ? scrolledInk.inkColor : (barIsDark ? nextSafeLight : nextSafeDark)

  const nextBrandAdapt: NavAdaptPolarity | undefined = isScrolled.value ? scrolledInk.adapt : undefined
  const nextBrandHover = evaluateHoverSafety(brandEl, barSurface, barSurface)

  const burgerSurface = isScrolled.value
    ? alphaBlend(glassTintWithImageBoost(PILL_BRIGHT_FROST_RGBA, boost), sectionRgb)
    : sectionRgb
  const nextBurgerSafeLight = isScrolled.value
    ? SCROLLED_LIGHT_TEXT_HEX
    : pickSafeInkByPolarity(
        'light',
        burgerSurface,
        [vConfig.value.colors.scrolledText, vConfig.value.colors.darkBgText, SCROLLED_LIGHT_TEXT_HEX]
      )
  const nextBurgerSafeDark = isScrolled.value
    ? SCROLLED_CHARCOAL_TEXT_HEX
    : pickSafeInkByPolarity(
        'dark',
        burgerSurface,
        [vConfig.value.colors.lightBgText, '#1E1410']
      )
  const nextBurgerAdapt: NavAdaptPolarity | undefined = isScrolled.value ? scrolledInk.adapt : undefined

  const nextNavAdapt: Record<string, NavAdaptPolarity | undefined> = {}
  const nextNavHover: Record<string, 'true' | 'false' | undefined> = {}
  const nextNavBtnHover: Record<string, NavAdaptPolarity | undefined> = {}
  const nextNavBtnHoverInk: Record<string, string | undefined> = {}
  for (const entry of linkEntries) {
    const parsedOwnBg = parseCssColor(entry.ownBg)
    const hasOwnBg = Boolean(parsedOwnBg && parsedOwnBg.a > 0.02)
    const itemBg = hasOwnBg ? alphaBlend(parsedOwnBg!, barSurface) : barSurface
    const surfaces = isScrolled.value && activeKey.value === entry.item.key && !hasOwnBg
      ? [itemBg, activeCapsuleSurface]
      : [itemBg]
    const adapt: NavAdaptPolarity | undefined = isScrolled.value
      ? (hasOwnBg
          ? (resolveElementAdaptPolarity(scrolledInk.inkColor, surfaces, safeLightRgb, safeDarkRgb) ?? scrolledInk.adapt)
          : scrolledInk.adapt)
      : undefined
    nextNavAdapt[entry.item.id] = adapt
    const hoverSafety = evaluateHoverSafety(entry.el, barSurface, itemBg)
    nextNavHover[entry.item.id] = hoverSafety
    const effectiveCandidate = entry.color || defaultBarInk
    const resolvedBaseText = adapt === 'light'
      ? nextSafeLight
      : adapt === 'dark'
        ? nextSafeDark
        : effectiveCandidate
    const hoverFallbackText = hoverSafety === 'false' && !adapt ? defaultBarInk : resolvedBaseText
    const btnHover = evaluateButtonHoverAdapt(entry.el, barSurface, hoverFallbackText)
    nextNavBtnHover[entry.item.id] = btnHover?.adapt
    nextNavBtnHoverInk[entry.item.id] = btnHover?.ink
  }

  // Only mutate reactive refs when values genuinely changed so useSnapshotDomReapply never churns.
  if (
    Math.abs(liveSectionBgRgba.value.r - sectionRgb.r) > 0.5 ||
    Math.abs(liveSectionBgRgba.value.g - sectionRgb.g) > 0.5 ||
    Math.abs(liveSectionBgRgba.value.b - sectionRgb.b) > 0.5 ||
    Math.abs(liveSectionBgRgba.value.a - sectionRgb.a) > 0.01
  ) {
    liveSectionBgRgba.value = sectionRgb
  }
  if (liveBgHasImageUrl.value !== hasImageUrl) liveBgHasImageUrl.value = hasImageUrl
  if (scrolledIsNearWhite.value !== nextScrolledNearWhite) scrolledIsNearWhite.value = nextScrolledNearWhite
  if (isDarkSection.value !== sectionIsDark) isDarkSection.value = sectionIsDark
  if (pillGlassMode.value !== nextPillMode) pillGlassMode.value = nextPillMode
  if (burgerGlassMode.value !== nextBurgerMode) burgerGlassMode.value = nextBurgerMode
  if (drawerGlassMode.value !== nextDrawerMode) drawerGlassMode.value = nextDrawerMode
  if (safeDarkInkCss.value !== nextSafeDark) safeDarkInkCss.value = nextSafeDark
  if (safeLightInkCss.value !== nextSafeLight) safeLightInkCss.value = nextSafeLight
  if (safeBurgerDarkInkCss.value !== nextBurgerSafeDark) safeBurgerDarkInkCss.value = nextBurgerSafeDark
  if (safeBurgerLightInkCss.value !== nextBurgerSafeLight) safeBurgerLightInkCss.value = nextBurgerSafeLight
  if (brandAdapt.value !== nextBrandAdapt) brandAdapt.value = nextBrandAdapt
  if (brandHoverSafe.value !== nextBrandHover) brandHoverSafe.value = nextBrandHover
  if (burgerAdapt.value !== nextBurgerAdapt) burgerAdapt.value = nextBurgerAdapt
  if (customBrandColor.value !== brandColor) customBrandColor.value = brandColor

  const syncRecord = <T>(target: { value: Record<string, T> }, next: Record<string, T>) => {
    const prevKeys = Object.keys(target.value)
    const nextKeys = Object.keys(next)
    if (prevKeys.length !== nextKeys.length || nextKeys.some((k) => target.value[k] !== next[k])) {
      target.value = next
    }
  }
  syncRecord(navItemAdapt, nextNavAdapt)
  syncRecord(navItemHoverSafe, nextNavHover)
  syncRecord(navItemBtnHoverAdapt, nextNavBtnHover)
  syncRecord(navItemBtnHoverInk, nextNavBtnHoverInk)

  const drawerSig = readDrawerStyleSignature()
  if (drawerSig !== lastDrawerStyleSig) {
    lastDrawerStyleSig = drawerSig
    drawerStyleRevision.value += 1
  }
}

function scheduleContrastSync() {
  if (isUnmounted || contrastRafId) return
  contrastRafId = requestAnimationFrame(() => {
    contrastRafId = 0
    syncNavbarContrast()
  })
}

function reattachStyleObservers() {
  if (isUnmounted) return
  styleMutationObserver?.disconnect()
  menuMutationObserver?.disconnect()
  if (typeof MutationObserver === 'undefined') return

  styleMutationObserver = new MutationObserver(() => {
    scheduleContrastSync()
  })
  if (brandTextRef.value) {
    styleMutationObserver.observe(brandTextRef.value, { attributes: true, attributeFilter: ['style'] })
  }
  const scopeRoot = navRootRef.value?.closest('.guest-home') ?? document
  for (const bgEl of scopeRoot.querySelectorAll<HTMLElement>('[data-editor-section-id][data-entity-id$="-section-bg"], [data-entity-id="experience-section-bg"] .exp-sticky-viewport')) {
    styleMutationObserver.observe(bgEl, { attributes: true, attributeFilter: ['style'] })
  }

  if (menuRef.value) {
    menuMutationObserver = new MutationObserver((mutations) => {
      if (mutations.some((m) => m.target !== pillRef.value)) {
        scheduleContrastSync()
      }
    })
    menuMutationObserver.observe(menuRef.value, {
      attributes: true,
      subtree: true,
      attributeFilter: ['style', 'class']
    })
  }
}

function initObserver() {
  observer?.disconnect()
  const options: IntersectionObserverInit = {
    rootMargin: isTouchDesktopMode.value ? '-120px 0px -75% 0px' : '-35% 0px -55% 0px',
    threshold: 0,
  }

  observer = new IntersectionObserver(() => {
    if (suppressHide) return // Don't fight click navigation
    syncActiveSectionFromViewport()
  }, options)

  sections.value.forEach(sec => {
    const el = document.getElementById(sec.id)
    if (el) observer!.observe(el)
  })
}

function isReducedMotion(): boolean {
  return typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// ──────────────────────────────────────────
// LENIS INITIALIZATION
// ──────────────────────────────────────────
function handleSyncScrollDelta(event: Event): void {
  const detail = (event as CustomEvent<{ delta?: number; handled?: boolean }>).detail
  const delta = detail?.delta
  if (typeof delta !== 'number' || !Number.isFinite(delta) || Math.abs(delta) < 0.5) return
  if (lenis) {
    lenis.scrollTo(window.scrollY + delta, { immediate: true, force: true })
    if (detail) detail.handled = true
  }
}

function initLenis() {
  const reduced = isReducedMotion()
  lenis = new Lenis({
    duration: reduced ? 0 : 1.2,
    easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: !reduced,
    virtualScroll: (data) => {
      if (educationCollegeMagnet.handleVirtualScroll(data) === false) return false
      return experienceStepSnap.handleVirtualScroll(data)
    },
  })
  educationCollegeMagnet.attachLenis(lenis)
  experienceStepSnap.attachLenis(lenis)
  lenis.on('scroll', ScrollTrigger.update)

  function lenisRaf(time: number) {
    if (!document.hidden) lenis?.raf(time)
    lenisFrameId = requestAnimationFrame(lenisRaf)
  }
  lenisFrameId = requestAnimationFrame(lenisRaf)
}

// ──────────────────────────────────────────
// CLICK NAVIGATION
// ──────────────────────────────────────────
function handleNavClick(event: Event, item: NavItem) {
  event.preventDefault()

  // Show navbar, suppress auto-hide during animation
  isHidden.value   = false
  downScrollAccumMs = 0
  lastDownScrollAt  = null
  suppressHide     = true
  acquireNavProgrammaticLock()

  // Update active nav item immediately on click; surface contrast stays driven by live viewport position
  const sec = sections.value.find(s => s.id === item.targetSectionId)
  if (sec) {
    activeKey.value = sec.menuKey
  } else {
    activeKey.value = item.key
  }
  updatePill(item.key)
  syncNavbarContrast()

  const reduced = isReducedMotion()

  // Lenis scroll
  const targetEl = document.getElementById(item.targetSectionId)
  if (targetEl && lenis) {
    // Sync Lenis limit after any CSS zoom/layout change, then pass viewport-derived Y
    lenis.resize()
    const rect = targetEl.getBoundingClientRect()
    const targetTop = rect.top + window.scrollY
    const targetHeight = rect.height || targetEl.offsetHeight
    const bottomDelta = targetHeight - window.innerHeight
    const offset = item.offsetMode === 'align-bottom'
      ? (isTouchDesktopMode.value ? Math.max(0, bottomDelta) : bottomDelta) + item.offset
      : item.offset
    lenis.scrollTo(Math.max(0, Math.round(targetTop + offset)), {
      duration: reduced ? 0 : 1.3,
      immediate: reduced,
    })
  } else {
    // Fallback (Lenis unavailable)
    targetEl?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' })
  }

  // Release suppress after scroll animation completes (~1300ms + buffer)
  if (navClickTimer) {
    clearTimeout(navClickTimer)
    navClickTimer = null
  }
  navClickTimer = setTimeout(() => {
    suppressHide      = false
    releaseNavProgrammaticLock()
    downScrollAccumMs = 0
    lastDownScrollAt  = null
    navClickTimer     = null
    syncActiveSectionFromViewport()
    syncNavbarContrast()
  }, reduced ? 50 : 1500)
}

// ──────────────────────────────────────────
// COMPUTED — CSS classes & colors
// ──────────────────────────────────────────
const navClass = computed(() => ({
  'is-scrolled':  isScrolled.value,
  'is-hidden':    isHidden.value,
  'is-dark-bg':   isDarkSection.value,
  'is-light-bg':  !isDarkSection.value,
  'is-dark-glass': isScrolled.value && pillGlassMode.value === 'dark',
  'is-light-glass': isScrolled.value && pillGlassMode.value === 'light',
  'is-touch-desktop-mode': isTouchDesktopMode.value,
  'is-mobile-menu-open': mobileMenuOpen.value,
}))

function readDesktopNavTypography(entityId: string) {
  return activeGuestEditorSnapshot.value?.typography?.[entityId] ?? null
}

function resolveDrawerSafeColor(
  candidateColor: string | undefined,
  ownBgColor?: string,
  isActive = false
): string | undefined {
  const glassRgba = glassTintWithImageBoost(
    drawerGlassMode.value === 'dark' ? DRAWER_DARK_GLASS_RGBA : DRAWER_LIGHT_GLASS_RGBA
  )
  const backdrop = alphaBlend(DRAWER_OVERLAY_SCRIM_RGBA, liveSectionBgRgba.value)
  const panelSurface = alphaBlend(glassRgba, backdrop)
  const parsedOwnBg = parseCssColor(ownBgColor)
  const hasOwnBg = Boolean(parsedOwnBg && parsedOwnBg.a > 0.02)
  const itemSurface = hasOwnBg
    ? alphaBlend(parsedOwnBg!, panelSurface)
    : panelSurface

  const activeFill: RgbaColor = drawerGlassMode.value === 'dark'
    ? { r: 255, g: 245, b: 224, a: 0.18 }
    : { r: 255, g: 255, b: 255, a: 0.84 }
  const surfaces = isActive && !hasOwnBg
    ? [itemSurface, alphaBlend(activeFill, panelSurface)]
    : [itemSurface]

  const lightSafe = pickSafeInkByPolarity('light', surfaces, [vConfig.value.colors.darkBgText, vConfig.value.colors.scrolledText, '#FFFFFF'])
  const darkSafe = pickSafeInkByPolarity('dark', surfaces, [vConfig.value.colors.lightBgText, '#1E1410'])
  const inheritedDrawerInk = drawerGlassMode.value === 'dark'
    ? pickSafeInkByPolarity('light', panelSurface, [vConfig.value.colors.darkBgText, vConfig.value.colors.scrolledText, '#FFFFFF'])
    : pickSafeInkByPolarity('dark', panelSurface, [vConfig.value.colors.lightBgText, '#1E1410'])

  const adapt = resolveElementAdaptPolarity(
    candidateColor ?? inheritedDrawerInk,
    surfaces,
    parseCssColor(lightSafe)!,
    parseCssColor(darkSafe)!
  )
  if (!adapt) return candidateColor
  return adapt === 'light' ? lightSafe : darkSafe
}

const drawerBrandStyle = computed(() => {
  void drawerStyleRevision.value
  const edited = readDesktopNavTypography('navigation-brand')
  const domStyle = brandTextRef.value?.style
  const rawColor = customBrandColor.value || edited?.color || undefined
  return {
    fontFamily: edited?.fontFamily || domStyle?.fontFamily || vConfig.value.brand.fontFamily,
    fontWeight: edited?.fontWeight ?? (domStyle?.fontWeight || vConfig.value.brand.fontWeight),
    fontStyle: edited?.fontStyle || domStyle?.fontStyle || undefined,
    letterSpacing: edited?.letterSpacing || domStyle?.letterSpacing || vConfig.value.brand.letterSpacing,
    color: resolveDrawerSafeColor(rawColor),
    textShadow: edited?.textShadow || domStyle?.textShadow || undefined,
  }
})

const drawerItemStyles = computed(() => {
  void drawerStyleRevision.value
  const map: Record<string, Record<string, string | number | undefined>> = {}
  for (const item of navItemsData.value) {
    const edited = readDesktopNavTypography(item.id)
    const domEl = readLinkDomElement(item.id)
    const domStyle = domEl?.style
    const rawColor = domStyle?.color?.trim() || edited?.color || undefined
    const rawBg = domStyle?.backgroundColor?.trim() || undefined
    map[item.id] = {
      fontFamily: edited?.fontFamily || domStyle?.fontFamily || vConfig.value.navLink.fontFamily,
      fontWeight: edited?.fontWeight ?? (domStyle?.fontWeight || vConfig.value.navLink.fontWeight),
      fontStyle: edited?.fontStyle || domStyle?.fontStyle || undefined,
      letterSpacing: edited?.letterSpacing || domStyle?.letterSpacing || vConfig.value.navLink.letterSpacing,
      lineHeight: vConfig.value.navLink.lineHeight,
      color: resolveDrawerSafeColor(rawColor, rawBg, activeKey.value === item.key),
      backgroundColor: rawBg || undefined,
      textShadow: edited?.textShadow || domStyle?.textShadow || undefined,
    }
  }
  return map
})

const burgerCustomColorStyle = computed(() => {
  const editedColor = customBrandColor.value || readDesktopNavTypography('navigation-brand')?.color
  return editedColor ? { color: editedColor } : undefined
})

function openMobileMenu() {
  if (props.editorPreview || isTouchDesktopMode.value) return
  mobileMenuOpen.value = true
  isHidden.value = false
  clearPauseTimer()
  lenis?.stop()
}

function closeMobileMenu() {
  if (!mobileMenuOpen.value) return
  mobileMenuOpen.value = false
  lenis?.start()
}

function handleMobileNavClick(event: Event, item: NavItem) {
  closeMobileMenu()
  handleNavClick(event, item)
}

function handleEscapeKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && mobileMenuOpen.value) closeMobileMenu()
}

watch(isTouchDesktopMode, (active) => {
  if (active && mobileMenuOpen.value) closeMobileMenu()
  if (!props.editorPreview && typeof window !== 'undefined') {
    initObserver()
    updatePill(activeKey.value)
  }
})

watch(activeGuestEditorSnapshot, () => {
  void nextTick(() => {
    if (isUnmounted) return
    reattachStyleObservers()
    scheduleContrastSync()
  })
})

watch(() => [
  ...sections.value.map((s) => s.id),
  ...navItemsData.value.map((i) => i.id),
  ...site.collegeEntries.map((c) => c.id),
  ...site.shsEntries.map((s) => s.id)
].join('|'), () => {
  void nextTick(() => {
    if (isUnmounted) return
    reattachStyleObservers()
    scheduleContrastSync()
  })
})

watch(() => site.current.visual, scheduleContrastSync, { deep: true })

// ──────────────────────────────────────────
// LIFECYCLE
// ──────────────────────────────────────────
function handleResize() {
  if (mobileMenuOpen.value && window.innerWidth > 767) closeMobileMenu()
  updatePill(activeKey.value)
  scheduleContrastSync()
  if (lenis) {
    void nextTick(() => {
      if (!isUnmounted) lenis?.resize()
    })
  }
}

onMounted(() => {
  reattachStyleObservers()
  syncNavbarContrast()
  void nextTick(() => {
    if (!isUnmounted) syncNavbarContrast()
  })
  // Re-measure active pill while .navbar-inner / .navbar-menu morph gap & padding
  if (typeof ResizeObserver !== 'undefined') {
    pillResizeObserver = new ResizeObserver(() => {
      if (!isUnmounted && isScrolled.value) {
        updatePill(activeKey.value)
        scheduleContrastSync()
      }
    })
    if (innerRef.value) pillResizeObserver.observe(innerRef.value)
    if (menuRef.value) pillResizeObserver.observe(menuRef.value)
  }
  observedInnerEl = innerRef.value
  observedInnerEl?.addEventListener('transitionend', handleLayoutTransitionEnd)
  if (props.editorPreview) {
    window.addEventListener('resize', handleResize, { passive: true })
    updatePill(activeKey.value)
    return
  }
  lastScrollY = window.scrollY
  initLenis()
  window.addEventListener('portfolio:sync-scroll-delta', handleSyncScrollDelta)
  window.addEventListener('scroll', scheduleTick, { passive: true })
  window.addEventListener('resize', handleResize, { passive: true })
  window.addEventListener('keydown', handleEscapeKey)
  scheduleTick()
  initObserver()
  // Initial pill position
  updatePill(activeKey.value)
  // On refresh/reload: always snap back to main (top of page)
  if (lenis) {
    lenis.scrollTo(0, { immediate: true })
  } else if (typeof window !== 'undefined') {
    window.scrollTo(0, 0)
  }
})

onUnmounted(() => {
  isUnmounted = true
  styleMutationObserver?.disconnect()
  menuMutationObserver?.disconnect()
  pillResizeObserver?.disconnect()
  observedInnerEl?.removeEventListener('transitionend', handleLayoutTransitionEnd)
  observedInnerEl = null
  cancelAnimationFrame(contrastRafId)
  cancelAnimationFrame(rafId)
  cancelAnimationFrame(pillFrameId)
  window.removeEventListener('portfolio:sync-scroll-delta', handleSyncScrollDelta)
  cancelAnimationFrame(lenisFrameId)
  window.removeEventListener('scroll', scheduleTick)
  window.removeEventListener('resize', handleResize)
  window.removeEventListener('keydown', handleEscapeKey)
  clearPauseTimer()
  if (flickTimer) {
    clearTimeout(flickTimer)
    flickTimer = null
  }
  if (navClickTimer) {
    clearTimeout(navClickTimer)
    navClickTimer = null
  }
  releaseNavProgrammaticLock()
  observer?.disconnect()
  educationCollegeMagnet.destroy()
  experienceStepSnap.destroy()
  if (mobileMenuOpen.value) lenis?.start()
  lenis?.destroy()
})
</script>

<template>
  <nav
    ref="navRootRef"
    class="guest-navbar"
    :class="navClass"
    :style="navbarSurfaceStyle"
    aria-label="Main navigation"
  >
    <div ref="innerRef" class="navbar-inner">
      <!-- Brand -->
      <div class="navbar-brand">
        <span
          ref="brandTextRef"
          class="brand-text"
          data-entity-id="navigation-brand"
          :data-nav-adapt="brandAdapt"
          :data-nav-hover-safe="brandHoverSafe"
          :style="{
          fontFamily: vConfig.brand.fontFamily,
          fontSize: vConfig.brand.fontSize,
          fontWeight: vConfig.brand.fontWeight,
          letterSpacing: vConfig.brand.letterSpacing,
          lineHeight: vConfig.brand.lineHeight,
        }">{{ brandName }}</span>
      </div>

      <!-- Mobile Burger Button (strictly hidden on desktop, MacBook, touch-desktop, and editor preview) -->
      <button
        v-if="!editorPreview"
        type="button"
        class="mobile-burger-btn"
        :class="{ 'is-scrolled': isScrolled }"
        :data-nav-adapt="burgerAdapt"
        :style="burgerCustomColorStyle"
        :aria-expanded="mobileMenuOpen"
        aria-controls="mobile-nav-drawer"
        aria-label="Open navigation menu"
        @click="openMobileMenu"
      >
        <span class="burger-bars" aria-hidden="true">
          <span></span>
          <span></span>
          <span></span>
        </span>
      </button>

       <!-- Nav links + active pill -->
       <div class="navbar-menu" ref="menuRef">
          <!-- Active pill (absolute, slides between items with liquid goop transition) -->
          <div class="active-pill" ref="pillRef" :class="{ 'is-visible': isScrolled && pillReady }" aria-hidden="true"></div>

          <a
            v-for="item in navItemsData"
            :key="item.id"
            :href="`#${item.targetSectionId}`"
            :data-key="item.key"
            :data-entity-id="item.id"
            :data-nav-adapt="navItemAdapt[item.id]"
            :data-nav-hover-safe="navItemHoverSafe[item.id]"
            :data-nav-btn-hover-adapt="navItemBtnHoverAdapt[item.id]"
            :id="`nav-${item.key}`"
            class="nav-link"
            :class="{ 'is-active': isScrolled && activeKey === item.key }"
            :style="{
              fontFamily: vConfig.navLink.fontFamily,
              fontSize: isScrolled ? vConfig.navLink.scrolledFontSize : vConfig.navLink.fontSize,
              fontWeight: vConfig.navLink.fontWeight,
              letterSpacing: vConfig.navLink.letterSpacing,
              lineHeight: vConfig.navLink.lineHeight,
              '--navbar-btn-hover-ink': navItemBtnHoverInk[item.id],
            }"
            @click="handleNavClick($event, item)"
          >
            <span class="nav-label">{{ item.label }}</span>
          </a>
        </div>
    </div>
  </nav>

  <!-- Native Mobile Liquid-Glass Left Sidebar Drawer (tap outside to close; strictly outside .guest-navbar contain boundary) -->
  <Transition name="mobile-drawer">
    <div
      v-if="!editorPreview && !isTouchDesktopMode && mobileMenuOpen"
      id="mobile-nav-drawer"
      class="mobile-drawer-overlay"
      :class="{
        'is-dark-bg': isDarkSection,
        'is-light-bg': !isDarkSection,
        'is-dark-glass': drawerGlassMode === 'dark',
        'is-light-glass': drawerGlassMode === 'light'
      }"
      role="dialog"
      aria-modal="true"
      aria-label="Mobile navigation"
      :style="drawerSurfaceStyle"
      @click.self="closeMobileMenu"
    >
      <aside class="mobile-drawer-panel">
        <div class="mobile-drawer-header">
          <span class="mobile-drawer-brand" :style="drawerBrandStyle">{{ brandName }}</span>
        </div>
        <nav class="mobile-drawer-links" aria-label="Mobile sections">
          <a
            v-for="item in navItemsData"
            :key="`mobile-${item.id}`"
            :href="`#${item.targetSectionId}`"
            :data-mobile-nav-key="item.key"
            class="mobile-drawer-link"
            :class="{ 'is-active': activeKey === item.key }"
            :data-has-custom-bg="drawerItemStyles[item.id]?.backgroundColor ? 'true' : undefined"
            :style="drawerItemStyles[item.id]"
            @click="handleMobileNavClick($event, item)"
          >
            <span class="mobile-drawer-link-label">{{ item.label }}</span>
          </a>
        </nav>
      </aside>
    </div>
  </Transition>
</template>

<style scoped>
/* ═══════════════════════════════════════════════════════
   TOP WRAPPER — Always 100% width, non-blocking click
   ═══════════════════════════════════════════════════════ */
.guest-navbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  width: 100%;
  min-width: 0;
  max-width: 100vw;
  box-sizing: border-box;
  contain: layout;
  z-index: 9999;
  background: transparent;
  pointer-events: none; /* Ignore click events outside inner bar */

  /* Keep opacity at 1 so Chromium never drops child backdrop-filter blur when sliding back in */
  opacity: 1;
  transform: translate3d(0, 0, 0);
  will-change: transform;
  transition: transform 0.56s cubic-bezier(0.16, 1, 0.3, 1);
}

.guest-navbar.is-touch-desktop-mode {
  min-width: 1440px;
  max-width: none;
}

/* ═══════════════════════════════════════════════════════
   INNER BAR — Morphing Container
   Transitions beautifully from full-width block to centered pill
   ═══════════════════════════════════════════════════════ */
.navbar-inner {
  pointer-events: none; /* Let transparent center pass clicks to Portfolio canvas items */
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  margin: 0 auto;
  padding: 1.25rem 2.5rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  background-color: transparent;
  background-image: none;
  backdrop-filter: blur(0px) saturate(1) brightness(1);
  border: 1.5px solid transparent;
  border-radius: 0;
  box-shadow: none;
  gap: 0;
  transform: translateZ(0);

  /* Synchronized glass tint + ink polarity transitions */
  transition:
    max-width        0.7s cubic-bezier(0.25, 1, 0.3, 1),
    margin-top       0.7s cubic-bezier(0.25, 1, 0.3, 1),
    padding          0.7s cubic-bezier(0.25, 1, 0.3, 1),
    background-color 0.38s cubic-bezier(0.22, 1, 0.36, 1),
    border-color     0.38s cubic-bezier(0.22, 1, 0.36, 1),
    border-radius    0.7s cubic-bezier(0.25, 1, 0.3, 1),
    box-shadow       0.38s cubic-bezier(0.22, 1, 0.36, 1),
    backdrop-filter  0.32s cubic-bezier(0.22, 1, 0.36, 1);
}

/* ═══════════════════════════════════════════════════════
   BRAND (typo from DEFAULT via inline style, contrast-aware color)
   ═══════════════════════════════════════════════════════ */
.navbar-brand {
  pointer-events: auto;
}

.brand-text {
  text-transform: uppercase;
  border: none;
  outline: none;
  background: none;
  color: var(--navbar-default-text);
  text-shadow: var(--navbar-text-shadow);
  transition:
    color       0.38s ease-in,
    text-shadow 0.38s ease-in;
}

/* ═══════════════════════════════════════════════════════
   NAV MENU + LINKS (typo from DEFAULT via inline style, contrast-aware color)
   ═══════════════════════════════════════════════════════ */
.navbar-menu {
  pointer-events: auto;
  position: relative;
  z-index: 2;
  display: flex;
  min-width: 0;
  align-items: stretch; /* Match children height exactly for vertical symmetry */
  gap: 1.75rem;          /* Wider spacing between menu items */
  transition: gap 0.35s ease;
}

.nav-link {
  position: relative;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.5rem 1.25rem; /* Wider link padding */
  text-decoration: none;
  white-space: nowrap;
  border-radius: 999px;
  color: var(--navbar-default-text);
  text-shadow: var(--navbar-text-shadow);
  opacity: 1;
  transition:
    color       0.38s ease-in,
    text-shadow 0.38s ease-in,
    opacity     0.25s ease;
}

.nav-link:hover,
.nav-link.is-active {
  opacity: 1;
}

/* Hover background capsule on links */
.nav-link::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background-color: currentColor;
  opacity: 0;
  z-index: -1;
  transform: scale(0.85);
  transition:
    transform 0.25s cubic-bezier(0.25, 1, 0.5, 1),
    opacity 0.25s ease;
}

.nav-link:hover::before {
  opacity: 0.06;
  transform: scale(1);
}

/* Highlight glow when active */
.guest-navbar .nav-link.is-active {
  text-shadow: var(--navbar-text-shadow), 0 0 10px color-mix(in srgb, currentColor 28%, transparent);
}

/* ═══════════════════════════════════════════════════════
   ACTIVE PILL — liquid stretching goop effect
   ═══════════════════════════════════════════════════════ */
.active-pill {
  position: absolute;
  top: 0;
  bottom: 0;
  height: auto; /* Dynamically stretch to parent's height */
  border-radius: 999px;
  pointer-events: none;
  z-index: 1;
  opacity: 0;
  visibility: hidden;

  /* Different timing functions creates the organic stretching liquid effect */
  transition:
    left  0.38s cubic-bezier(0.25, 1, 0.35, 1.25), /* slight overshoot stretching */
    width 0.32s cubic-bezier(0.25, 1, 0.35, 1.15),
    background-color 0.38s cubic-bezier(0.22, 1, 0.36, 1),
    border-color     0.38s cubic-bezier(0.22, 1, 0.36, 1),
    opacity          0.25s ease,
    visibility       0.25s ease;
}

.guest-navbar.is-scrolled .active-pill.is-visible {
  opacity: 1;
  visibility: visible;
}

.active-pill:not([style*="width"]) {
  opacity: 0 !important;
  visibility: hidden !important;
}

/* ═══════════════════════════════════════════════════════
   SMART AUTO-CONTRAST OVERRIDES (Preserve safe Admin style.color; adapt failing items)
   ═══════════════════════════════════════════════════════ */
.guest-navbar .mobile-burger-btn {
  color: var(--navbar-burger-default-text);
}

.guest-navbar .active-pill {
  background: var(--navbar-pill-bg);
  border: 1px solid var(--navbar-pill-border);
  box-shadow: var(--navbar-pill-shadow, none);
}

.guest-navbar.is-scrolled .active-pill {
  backdrop-filter: blur(12px) saturate(1.2);
}

.guest-navbar .brand-text[data-nav-adapt="dark"],
.guest-navbar .nav-link[data-nav-adapt="dark"] {
  color: var(--navbar-safe-dark-ink) !important;
}

.guest-navbar .brand-text[data-nav-adapt="light"],
.guest-navbar .nav-link[data-nav-adapt="light"] {
  color: var(--navbar-safe-light-ink) !important;
}

.guest-navbar .mobile-burger-btn[data-nav-adapt="dark"] {
  color: var(--navbar-burger-safe-dark-ink) !important;
}

.guest-navbar .mobile-burger-btn[data-nav-adapt="light"] {
  color: var(--navbar-burger-safe-light-ink) !important;
}

/* Guard custom hover color (Brand & Nav Links) and button hover background contrast */
.guest-navbar .brand-text.snapshot-runtime-hover-color[data-nav-hover-safe="true"]:hover,
.guest-navbar .nav-link.snapshot-runtime-hover-color[data-nav-hover-safe="true"]:hover {
  color: var(--snapshot-runtime-hover-color) !important;
}

.guest-navbar .brand-text.snapshot-runtime-hover-color[data-nav-hover-safe="false"]:not([data-nav-adapt="light"]):not([data-nav-adapt="dark"]):hover,
.guest-navbar .nav-link.snapshot-runtime-hover-color[data-nav-hover-safe="false"]:not([data-nav-adapt="light"]):not([data-nav-adapt="dark"]):not([data-nav-btn-hover-adapt="light"]):not([data-nav-btn-hover-adapt="dark"]):hover {
  color: var(--navbar-default-text) !important;
}

.guest-navbar .nav-link.snapshot-runtime-button-hover[data-nav-btn-hover-adapt="light"]:hover,
.guest-navbar .nav-link.snapshot-runtime-button-hover[data-nav-btn-hover-adapt="dark"]:hover {
  color: var(--navbar-btn-hover-ink) !important;
}

/* ═══════════════════════════════════════════════════════
   SCROLLED STATE — CONSISTENT BRIGHT FROSTED GLASS PILL
   ═══════════════════════════════════════════════════════ */
.guest-navbar.is-scrolled .navbar-inner {
  pointer-events: auto;
  margin-top: 0.875rem;
  max-width: min(920px, 92vw);
  padding: 0.85rem 2.25rem;
  border-radius: 999px;

  background-color: var(--navbar-glass-bg);
  background-image: var(--navbar-glass-sheen);
  backdrop-filter: blur(40px) saturate(1.4) brightness(1.03);
  border: 1.5px solid var(--navbar-glass-border);
  box-shadow: var(--navbar-glass-shadow);
}

.guest-navbar.is-touch-desktop-mode.is-scrolled .navbar-inner {
  max-width: 920px;
}

/* Spacing and text sizing inside Dynamic Island */
.guest-navbar.is-scrolled .navbar-menu {
  gap: 1.25rem;
}

.guest-navbar.is-scrolled .nav-link {
  font-size: var(--navbar-navlink-scrolled-font-size);
  padding: 0.45rem 1.1rem;
}

/* ═══════════════════════════════════════════════════════
   HIDDEN STATE
   ═══════════════════════════════════════════════════════ */
.guest-navbar.is-hidden {
  /* Slide completely above viewport while keeping opacity: 1 so backdrop blur stays intact on reveal */
  opacity: 1;
  pointer-events: none;
  transform: translate3d(0, calc(-100% - 2.75rem), 0);
}

/* ═══════════════════════════════════════════════════════
   MOBILE BURGER BUTTON & LIQUID-GLASS LEFT DRAWER (Hidden on desktop / touch-desktop)
   ═══════════════════════════════════════════════════════ */
.mobile-burger-btn {
  display: none;
}

@media (min-width: 768px) {
  .mobile-drawer-overlay {
    display: none;
  }
}

.mobile-drawer-overlay {
  position: fixed;
  inset: 0;
  z-index: 10050;
  display: flex;
  justify-content: flex-start;
  background: rgba(12, 8, 6, 0.34);
  /* Omit manual -webkit-backdrop-filter after backdrop-filter: Vite 8 LightningCSS drops standard backdrop-filter if -webkit comes after, and auto-prefixes both when only standard is written. */
  backdrop-filter: blur(6px);
  touch-action: none;
  overscroll-behavior: contain;
}

.mobile-drawer-panel {
  width: clamp(220px, 60vw, 310px);
  max-width: 82vw;
  height: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  touch-action: pan-y;
  overscroll-behavior: contain;
  padding:
    max(1.5rem, calc(env(safe-area-inset-top) + 0.75rem))
    1.25rem
    max(2rem, calc(env(safe-area-inset-bottom) + 1rem))
    max(1.25rem, env(safe-area-inset-left));
  backdrop-filter: blur(64px) saturate(1.9) brightness(1.06);
  overflow-y: auto;
  will-change: transform;
}

/* Adaptive liquid-glass drawer panel + smart contrast text */
.mobile-drawer-overlay.is-dark-glass .mobile-drawer-panel {
  background-color: var(--navbar-drawer-bg, rgba(26, 18, 16, 0.80));
  background-image: linear-gradient(155deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.02) 100%);
  border-right: 1.5px solid rgba(255, 255, 255, 0.30);
  box-shadow:
    16px 0 44px rgba(10, 5, 3, 0.36),
    inset -1px 0 0 rgba(255, 255, 255, 0.16);
  color: var(--navbar-drawer-text, #FFF0BE);
}

.mobile-drawer-overlay.is-light-glass .mobile-drawer-panel {
  background-color: var(--navbar-drawer-bg, rgba(255, 254, 250, 0.84));
  background-image: linear-gradient(155deg, rgba(255, 255, 255, 0.28) 0%, rgba(255, 252, 246, 0.08) 100%);
  border-right: 1.5px solid rgba(255, 255, 255, 0.84);
  box-shadow:
    16px 0 44px rgba(45, 28, 18, 0.16),
    inset -1px 0 0 rgba(255, 255, 255, 0.6);
  color: var(--navbar-drawer-text, #5A3E35);
}

.mobile-drawer-header {
  display: flex;
  align-items: center;
  padding: 0.25rem 0.35rem 1.2rem;
  margin-bottom: 1rem;
  border-bottom: 1px solid color-mix(in srgb, currentColor 18%, transparent);
}

.mobile-drawer-brand {
  text-transform: uppercase;
  font-size: 1rem;
  color: inherit;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mobile-drawer-links {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.mobile-drawer-link {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 50px;
  padding: 0.7rem 1.15rem 0.7rem 1.35rem;
  border-radius: 16px;
  border: 1px solid transparent;
  text-decoration: none;
  font-size: 1.02rem;
  color: inherit;
  opacity: 1;
  transition:
    background 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    border-color 0.26s ease,
    box-shadow 0.26s ease,
    opacity 0.22s ease,
    transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.mobile-drawer-link::before {
  content: '';
  position: absolute;
  left: 0.52rem;
  top: 50%;
  width: 3.5px;
  height: 0;
  border-radius: 999px;
  background: currentColor;
  opacity: 0;
  transform: translateY(-50%);
  transition: height 0.28s cubic-bezier(0.22, 1.2, 0.36, 1), opacity 0.22s ease;
}

.mobile-drawer-link.is-active {
  opacity: 1;
  transform: translateX(3px);
}

.mobile-drawer-link.is-active::before {
  height: 18px;
  opacity: 0.92;
}

.mobile-drawer-overlay.is-dark-glass .mobile-drawer-link.is-active {
  background: linear-gradient(
    135deg,
    rgba(255, 245, 224, 0.2) 0%,
    rgba(255, 240, 210, 0.08) 100%
  );
  border-color: rgba(255, 245, 224, 0.34);
  box-shadow:
    0 8px 22px rgba(0, 0, 0, 0.22),
    inset 0 1px 0 rgba(255, 255, 255, 0.34);
}

.mobile-drawer-overlay.is-light-glass .mobile-drawer-link.is-active {
  background: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.84) 0%,
    rgba(255, 252, 246, 0.54) 100%
  );
  border-color: rgba(90, 62, 53, 0.16);
  box-shadow:
    0 8px 20px rgba(73, 54, 47, 0.13),
    inset 0 1px 0 rgba(255, 255, 255, 0.96);
}

.mobile-drawer-overlay .mobile-drawer-link[data-has-custom-bg="true"].is-active {
  background-image: none;
}

.mobile-drawer-link:active {
  transform: scale(0.97);
}

.mobile-drawer-enter-active,
.mobile-drawer-leave-active {
  transition: opacity 0.28s ease;
}

.mobile-drawer-enter-active .mobile-drawer-panel,
.mobile-drawer-leave-active .mobile-drawer-panel {
  transition: transform 0.36s cubic-bezier(0.22, 1, 0.36, 1);
}

.mobile-drawer-enter-from,
.mobile-drawer-leave-to {
  opacity: 0;
}

.mobile-drawer-enter-from .mobile-drawer-panel,
.mobile-drawer-leave-to .mobile-drawer-panel {
  transform: translate3d(-100%, 0, 0);
}

/* Liquid-glass droplet morph: starts rounded-square, stretches like fluid while gliding left, settles into perfect circle */
@keyframes mobile-liquid-glide {
  0% {
    opacity: 0.55;
    border-radius: 10px;
    transform: translate3d(0, 0, 0) scaleX(1.04) scaleY(0.98);
  }
  28% {
    opacity: 1;
    border-radius: 16px 30px 30px 16px;
    transform: translate3d(8px, 0, 0) scaleX(1.42) scaleY(0.82);
  }
  58% {
    opacity: 1;
    border-radius: 26px 38px 38px 26px;
    transform: translate3d(4px, 0, 0) scaleX(1.18) scaleY(0.9);
  }
  80% {
    opacity: 1;
    border-radius: 9999px;
    transform: translate3d(-1.5px, 0, 0) scaleX(0.93) scaleY(1.07);
  }
  100% {
    opacity: 1;
    border-radius: 9999px;
    transform: translate3d(0, 0, 0) scaleX(1) scaleY(1);
  }
}

/* Soft trailing liquid wake/residue that lags behind the moving bubble and fuses seamlessly at the left */
@keyframes mobile-liquid-residue {
  0% {
    opacity: 0;
    border-radius: 10px;
    transform: translate3d(0, 0, 0) scale(0.85);
  }
  24% {
    opacity: 0.58;
    border-radius: 18px 30px 30px 18px;
    transform: translate3d(30px, 0, 0) scaleX(1.5) scaleY(0.68);
  }
  56% {
    opacity: 0.36;
    border-radius: 9999px;
    transform: translate3d(14px, 0, 0) scaleX(1.16) scaleY(0.8);
  }
  84% {
    opacity: 0.14;
    border-radius: 9999px;
    transform: translate3d(3px, 0, 0) scale(0.92);
  }
  100% {
    opacity: 0;
    border-radius: 9999px;
    transform: translate3d(0, 0, 0) scale(0.82);
  }
}

/* ═══════════════════════════════════════════════════════
   RESPONSIVE — Native Mobile ONLY (<= 767px, strictly off in touch-desktop & desktop)
   ═══════════════════════════════════════════════════════ */
@media (max-width: 767px) {
  .guest-navbar:not(.is-touch-desktop-mode) {
    overflow: visible;
    contain: none;
  }

  .guest-navbar:not(.is-touch-desktop-mode).is-mobile-menu-open {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
  }

  .guest-navbar:not(.is-touch-desktop-mode) .navbar-inner {
    position: relative;
    min-height: 60px;
    padding:
      max(0.85rem, env(safe-area-inset-top))
      max(1.25rem, env(safe-area-inset-right))
      0.85rem
      max(1.25rem, env(safe-area-inset-left));
    overflow: visible;
  }

  .guest-navbar:not(.is-touch-desktop-mode).is-scrolled .navbar-inner {
    margin-top: 0;
    max-width: 100%;
    padding:
      max(0.85rem, env(safe-area-inset-top))
      max(1.25rem, env(safe-area-inset-right))
      0.85rem
      max(1.25rem, env(safe-area-inset-left));
    background-color: transparent;
    background-image: none;
    border-color: transparent;
    border-radius: 0;
    box-shadow: none;
    backdrop-filter: none;
    pointer-events: none;
  }

  .guest-navbar:not(.is-touch-desktop-mode) .navbar-brand {
    max-width: calc(100% - 60px);
    transition: opacity 0.34s ease, transform 0.42s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .guest-navbar:not(.is-touch-desktop-mode) .brand-text {
    display: inline-block;
    font-size: clamp(0.88rem, 4.2vw, 1.08rem) !important;
    white-space: nowrap;
  }

  .guest-navbar:not(.is-touch-desktop-mode).is-scrolled .navbar-brand {
    opacity: 0;
    transform: translate3d(-18px, 0, 0);
    pointer-events: none;
  }

  .guest-navbar:not(.is-touch-desktop-mode) .navbar-menu {
    display: none;
  }

  /* 100% GPU-composited translate3d glide: anchored at LEFT, rests on RIGHT at scroll top */
  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn {
    --burger-travel: calc(100vw - 46px - max(1rem, env(safe-area-inset-left)) - max(1.1rem, env(safe-area-inset-right)));
    position: absolute;
    top: max(0.55rem, env(safe-area-inset-top));
    left: max(1rem, env(safe-area-inset-left));
    width: 46px;
    height: 46px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    pointer-events: auto;
    cursor: pointer;
    background: transparent;
    border: none;
    border-radius: 9999px;
    transform: translate3d(var(--burger-travel), 0, 0);
    will-change: transform;
    transition:
      transform 0.68s cubic-bezier(0.22, 1.06, 0.32, 1),
      color 0.38s ease-in;
  }

  /* Primary frosted liquid-glass bubble (square -> fluid stretch -> perfect circle) */
  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
    border-radius: 10px;
    opacity: 0;
    transform: scale(0.85);
    backdrop-filter: blur(56px) saturate(1.9) brightness(1.06);
    background-color: var(--navbar-burger-glass-bg);
    border: 1.5px solid var(--navbar-burger-glass-border);
    box-shadow: var(--navbar-burger-glass-shadow);
    pointer-events: none;
    will-change: transform, opacity, border-radius;
    transition:
      opacity 0.28s ease,
      transform 0.34s ease,
      border-radius 0.34s ease,
      background-color 0.38s cubic-bezier(0.22, 1, 0.36, 1),
      border-color 0.38s cubic-bezier(0.22, 1, 0.36, 1);
  }

  /* Trailing liquid residue wake */
  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn::after {
    content: '';
    position: absolute;
    inset: 4px;
    z-index: 0;
    border-radius: 10px;
    opacity: 0;
    background: var(--navbar-burger-residue-bg);
    filter: blur(6px);
    pointer-events: none;
    will-change: transform, opacity;
  }

  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn .burger-bars {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 5px;
    width: 22px;
  }

  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn .burger-bars span {
    display: block;
    width: 100%;
    height: 2.75px;
    border-radius: 2px;
    background: currentColor;
  }

  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn.is-scrolled {
    transform: translate3d(0, 0, 0);
  }

  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn.is-scrolled::before {
    opacity: 1;
    border-radius: 9999px;
    animation: mobile-liquid-glide 0.78s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn.is-scrolled::after {
    animation: mobile-liquid-residue 0.82s cubic-bezier(0.16, 1, 0.3, 1) both;
  }
}

@media (prefers-reduced-motion: reduce) {
  .guest-navbar,
  .navbar-inner,
  .brand-text,
  .nav-link,
  .active-pill,
  .mobile-drawer-overlay,
  .mobile-drawer-panel,
  .mobile-drawer-link {
    transition: none !important;
  }

  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn,
  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn::before,
  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn::after {
    transition: none;
    animation: none !important;
  }

  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn.is-scrolled::before {
    opacity: 1;
    border-radius: 9999px;
    transform: none;
  }
}
</style>
