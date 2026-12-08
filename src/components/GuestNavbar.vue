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
import { useEducationCollegeMagnet } from '../composables/useEducationCollegeMagnet'
import { useSiteStore } from '../stores/site'
import { useSnapshotDomReapply } from '../editor/propertyRuntime'
import { activeGuestEditorSnapshot } from '../runtime/publishedRuntime'
import { useInjectedTouchDesktopMode } from '../composables/useTouchDesktopMode'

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
  '--navbar-color-dark-bg': vConfig.value.colors.darkBgText,
  '--navbar-color-light-bg': vConfig.value.colors.lightBgText,
  '--navbar-color-scrolled': vConfig.value.colors.scrolledText,
}))

// ──────────────────────────────────────────
// STATE
// ──────────────────────────────────────────
const isScrolled     = ref(false)
const isHidden       = ref(false)
const activeKey      = ref('main')
const isDarkSection  = ref(true)   // default: Home is dark
const pillReady      = ref(false)
const mobileMenuOpen = ref(false)
const brandTextRef   = ref<HTMLElement | null>(null)
const customBrandColor = ref('')
let brandColorObserver: MutationObserver | null = null

// Lenis instance
let lenis: Lenis | null = null
let lenisFrameId = 0
const educationCollegeMagnet = useEducationCollegeMagnet()

// Scroll tracking — mirrors dom.ts reference pattern
let lastScrollY       = 0
let downScrollAccumMs = 0        // accumulated ms while continuously scrolling down
let lastDownScrollAt: number | null = null  // timestamp of last down-scroll tick
let pauseTimer: ReturnType<typeof setTimeout> | null = null
let flickTimer: ReturnType<typeof setTimeout> | null = null
let navClickTimer: ReturnType<typeof setTimeout> | null = null
let rafId             = 0
let suppressHide      = false
let isFlicking        = false    // true when a single fast-flick is detected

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
    lastScrollY = currentY
    return
  }

  // SCROLLED STATE
  if (!isScrolled.value) {
    isScrolled.value = true
    updatePill(activeKey.value)
  }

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
      isDarkSection.value = contactSec.darkBg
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
  isDarkSection.value = matched.darkBg
  if (keyChanged) updatePill(matched.menuKey)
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
    virtualScroll: educationCollegeMagnet.handleVirtualScroll,
  })
  educationCollegeMagnet.attachLenis(lenis)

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
  educationCollegeMagnet.setProgrammaticNavigation(true)

  // Update active state immediately on click
  const sec = sections.value.find(s => s.id === item.targetSectionId)
  if (sec) {
    activeKey.value     = sec.menuKey
    isDarkSection.value = sec.darkBg
  } else {
    activeKey.value = item.key
  }
  updatePill(item.key)

  const reduced = isReducedMotion()

  // Lenis scroll
  const targetEl = document.getElementById(item.targetSectionId)
  if (targetEl && lenis) {
    // Contact = last section → stop at the very bottom (element bottom = viewport bottom)
    const bottomDelta = targetEl.offsetHeight - window.innerHeight
    const offset = item.offsetMode === 'align-bottom'
      ? (isTouchDesktopMode.value ? Math.max(0, bottomDelta) : bottomDelta) + item.offset
      : item.offset
    lenis.scrollTo(targetEl, {
      duration: reduced ? 0 : 1.3,
      immediate: reduced,
      offset,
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
    educationCollegeMagnet.setProgrammaticNavigation(false)
    downScrollAccumMs = 0
    lastDownScrollAt  = null
    navClickTimer     = null
    syncActiveSectionFromViewport()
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
  'is-touch-desktop-mode': isTouchDesktopMode.value,
  'is-mobile-menu-open': mobileMenuOpen.value,
}))

function readDesktopNavTypography(entityId: string) {
  return activeGuestEditorSnapshot.value?.typography?.[entityId] ?? null
}

const drawerBrandStyle = computed(() => {
  const edited = readDesktopNavTypography('navigation-brand')
  const domStyle = brandTextRef.value?.style
  return {
    fontFamily: edited?.fontFamily || domStyle?.fontFamily || vConfig.value.brand.fontFamily,
    fontWeight: edited?.fontWeight ?? (domStyle?.fontWeight || vConfig.value.brand.fontWeight),
    fontStyle: edited?.fontStyle || domStyle?.fontStyle || undefined,
    letterSpacing: edited?.letterSpacing || domStyle?.letterSpacing || vConfig.value.brand.letterSpacing,
    color: customBrandColor.value || edited?.color || undefined,
    textShadow: edited?.textShadow || domStyle?.textShadow || undefined,
  }
})

function drawerItemStyle(itemId: string) {
  const edited = readDesktopNavTypography(itemId)
  const domStyle = menuRef.value?.querySelector<HTMLElement>(`[data-entity-id="${itemId}"]`)?.style
  return {
    fontFamily: edited?.fontFamily || domStyle?.fontFamily || vConfig.value.navLink.fontFamily,
    fontWeight: edited?.fontWeight ?? (domStyle?.fontWeight || vConfig.value.navLink.fontWeight),
    fontStyle: edited?.fontStyle || domStyle?.fontStyle || undefined,
    letterSpacing: edited?.letterSpacing || domStyle?.letterSpacing || vConfig.value.navLink.letterSpacing,
    lineHeight: vConfig.value.navLink.lineHeight,
    color: edited?.color || domStyle?.color || undefined,
    textShadow: edited?.textShadow || domStyle?.textShadow || undefined,
  }
}

const burgerCustomColorStyle = computed(() => {
  const editedColor = customBrandColor.value || readDesktopNavTypography('navigation-brand')?.color
  return editedColor ? { color: editedColor } : undefined
})

function syncCustomBrandColor() {
  customBrandColor.value = brandTextRef.value?.style.color || ''
}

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

// ──────────────────────────────────────────
// LIFECYCLE
// ──────────────────────────────────────────
function handleResize() {
  if (mobileMenuOpen.value && window.innerWidth > 767) closeMobileMenu()
  updatePill(activeKey.value)
}

onMounted(() => {
  syncCustomBrandColor()
  if (brandTextRef.value && typeof MutationObserver !== 'undefined') {
    brandColorObserver = new MutationObserver(syncCustomBrandColor)
    brandColorObserver.observe(brandTextRef.value, { attributes: true, attributeFilter: ['style'] })
  }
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
  brandColorObserver?.disconnect()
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
  observer?.disconnect()
  educationCollegeMagnet.destroy()
  if (mobileMenuOpen.value) lenis?.start()
  lenis?.destroy()
})
</script>

<template>
  <nav class="guest-navbar" :class="navClass" :style="navbarStyle" aria-label="Main navigation">
    <div class="navbar-inner">
      <!-- Brand -->
      <div class="navbar-brand">
        <span ref="brandTextRef" class="brand-text" data-entity-id="navigation-brand" :style="{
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
            :id="`nav-${item.key}`"
            class="nav-link"
            :class="{ 'is-active': isScrolled && activeKey === item.key }"
            :style="{
              fontFamily: vConfig.navLink.fontFamily,
              fontSize: isScrolled ? vConfig.navLink.scrolledFontSize : vConfig.navLink.fontSize,
              fontWeight: vConfig.navLink.fontWeight,
              letterSpacing: vConfig.navLink.letterSpacing,
              lineHeight: vConfig.navLink.lineHeight,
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
      :class="{ 'is-dark-bg': isDarkSection, 'is-light-bg': !isDarkSection }"
      role="dialog"
      aria-modal="true"
      aria-label="Mobile navigation"
      :style="navbarStyle"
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
            :style="drawerItemStyle(item.id)"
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
  contain: layout paint;
  z-index: 9999;
  background: transparent;
  pointer-events: none; /* Ignore click events outside inner bar */

  /* Transform transition only for GPU-accelerated show/hide */
  transition:
    transform 0.6s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.6s cubic-bezier(0.16, 1, 0.3, 1);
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
  background: transparent;
  border: none;
  border-radius: 0;
  box-shadow: none;
  gap: 0;

  /* Smooth layout morphing */
  transition:
    max-width       0.7s cubic-bezier(0.25, 1, 0.3, 1),
    margin-top      0.7s cubic-bezier(0.25, 1, 0.3, 1),
    padding         0.7s cubic-bezier(0.25, 1, 0.3, 1),
    background      0.7s cubic-bezier(0.25, 1, 0.3, 1),
    border-color    0.7s cubic-bezier(0.25, 1, 0.3, 1),
    border-radius   0.7s cubic-bezier(0.25, 1, 0.3, 1),
    box-shadow      0.7s cubic-bezier(0.25, 1, 0.3, 1),
    backdrop-filter 0.7s cubic-bezier(0.25, 1, 0.3, 1);
}

/* ═══════════════════════════════════════════════════════
   BRAND (typo from DEFAULT via inline style, color is state-driven)
   ═══════════════════════════════════════════════════════ */
.navbar-brand {
  pointer-events: auto;
}

.brand-text {
  text-transform: uppercase;
  border: none;
  outline: none;
  background: none;
  transition: color 0.35s ease;
}

/* ═══════════════════════════════════════════════════════
   NAV MENU + LINKS (typo from DEFAULT via inline style, color is state-driven)
   ═══════════════════════════════════════════════════════ */
.navbar-menu {
  pointer-events: auto;
  position: relative;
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
  color: inherit;
  opacity: 1;
  transition:
    color 0.35s ease,
    opacity 0.25s ease;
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
.guest-navbar.is-dark-bg .nav-link.is-active {
  text-shadow: 0 0 10px rgba(255, 240, 190, 0.4);
}

.guest-navbar.is-light-bg .nav-link.is-active {
  text-shadow: 0 0 8px rgba(90, 62, 53, 0.25);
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
    background 0.35s ease,
    border-color 0.35s ease,
    opacity 0.25s ease,
    visibility 0.25s ease;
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
   DARK BACKGROUND SECTION (Home, Contact) — cream text
   ═══════════════════════════════════════════════════════ */
.guest-navbar.is-dark-bg .brand-text,
.guest-navbar.is-dark-bg .nav-link,
.guest-navbar.is-dark-bg .mobile-burger-btn {
  color: var(--navbar-color-dark-bg);
}

.guest-navbar.is-dark-bg .active-pill {
  background: rgba(255, 240, 190, 0.16);
  border: 1px solid rgba(255, 240, 190, 0.25);
}

/* ═══════════════════════════════════════════════════════
   LIGHT BACKGROUND SECTION — dark brown text
   ═══════════════════════════════════════════════════════ */
.guest-navbar.is-light-bg .brand-text,
.guest-navbar.is-light-bg .nav-link,
.guest-navbar.is-light-bg .mobile-burger-btn {
  color: var(--navbar-color-light-bg);
}

.guest-navbar.is-light-bg .active-pill {
  background: rgba(90, 62, 53, 0.1);
  border: 1px solid rgba(90, 62, 53, 0.18);
}

/* ═══════════════════════════════════════════════════════
   SCROLLED STATE — DYNAMIC ISLAND (PILL SHAPE)
   ═══════════════════════════════════════════════════════ */
.guest-navbar.is-scrolled .navbar-inner {
  pointer-events: auto;
  margin-top: 0.875rem;
  max-width: min(920px, 92vw);
  padding: 0.85rem 2.25rem;
  border-radius: 999px;

  /* ── FROSTED ICE GLASS (MORE TRANSLUCENT) ─────────────────────────── */
  /* Lowered opacity to allow more background to show through, while keeping frost texture */
  background:
    linear-gradient(
      160deg,
      rgba(255, 254, 250, 0.45) 0%,
      rgba(245, 238, 225, 0.38) 50%,
      rgba(252, 248, 240, 0.42) 100%
    );

  /* Max blur for heavy frost + de-saturate bleed-through */
  backdrop-filter: blur(40px) saturate(1.1) brightness(1.08) contrast(0.95);
  -webkit-backdrop-filter: blur(44px) saturate(1.6) brightness(1.08) contrast(0.95);

  /* Crisp white borders — bright top edge = ice surface highlight */
  border: 1.5px solid rgba(255, 255, 255, 0.65);
  box-shadow: none;
}

/* Spacing and text sizing inside Dynamic Island */
.guest-navbar.is-scrolled .navbar-menu {
  gap: 1.25rem;
}

.guest-navbar.is-scrolled .nav-link {
  font-size: var(--navbar-navlink-scrolled-font-size);
  padding: 0.45rem 1.1rem;
}

/* ────────────────────────────────────────────────────────────
   DYNAMIC ISLAND — WHITE FONT SYSTEM
   White text + dark text-shadow for readability on light frosted glass.
   All sections use white in scrolled state.
   ──────────────────────────────────────────────────────────── */
.guest-navbar.is-scrolled .brand-text,
.guest-navbar.is-scrolled .nav-link {
  color: var(--navbar-color-scrolled);
  /* Dark shadow behind white text keeps it legible on bright frosted glass */
  text-shadow:
    0 1px 4px rgba(30, 10, 5, 0.50),
    0 0   8px rgba(20,  5, 0, 0.25);
}

/* Active item is brighter white with stronger glow */
.guest-navbar.is-scrolled .nav-link.is-active {
  color: var(--navbar-color-scrolled);
  text-shadow:
    0 1px 6px rgba(20,  5, 0, 0.60),
    0 0  12px rgba(20,  5, 0, 0.30);
}

/* Active pill: dark tinted to contrast white background */
.guest-navbar.is-scrolled .active-pill {
  background: rgba(30, 12, 6, 0.18);
  border: 1px solid rgba(20, 8, 4, 0.22);
}

/* ═══════════════════════════════════════════════════════
   HIDDEN STATE
   ═══════════════════════════════════════════════════════ */
.guest-navbar.is-hidden {
  opacity: 0;
  pointer-events: none;
  transform: translateY(-110%); /* Slides up smoothly and cleanly */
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

/* Adaptive liquid-glass panel + desktop navbar dynamic font color system */
.mobile-drawer-overlay.is-dark-bg .mobile-drawer-panel {
  background: linear-gradient(
    155deg,
    rgba(28, 20, 18, 0.56) 0%,
    rgba(20, 14, 13, 0.46) 55%,
    rgba(32, 22, 20, 0.52) 100%
  );
  border-right: 1.5px solid rgba(255, 255, 255, 0.30);
  box-shadow:
    16px 0 44px rgba(10, 5, 3, 0.36),
    inset -1px 0 0 rgba(255, 255, 255, 0.16);
  color: var(--navbar-color-dark-bg, #FFF0BE);
}

.mobile-drawer-overlay.is-light-bg .mobile-drawer-panel {
  background: linear-gradient(
    155deg,
    rgba(255, 254, 250, 0.72) 0%,
    rgba(248, 243, 234, 0.62) 55%,
    rgba(255, 252, 246, 0.68) 100%
  );
  border-right: 1.5px solid rgba(255, 255, 255, 0.82);
  box-shadow:
    16px 0 44px rgba(45, 28, 18, 0.16),
    inset -1px 0 0 rgba(255, 255, 255, 0.6);
  color: var(--navbar-color-light-bg, #5A3E35);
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

.mobile-drawer-overlay.is-dark-bg .mobile-drawer-link.is-active {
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

.mobile-drawer-overlay.is-light-bg .mobile-drawer-link.is-active {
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
    background: transparent;
    border: none;
    border-radius: 0;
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
      color 0.32s ease;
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
    border: 1.5px solid rgba(255, 255, 255, 0.62);
    pointer-events: none;
    will-change: transform, opacity, border-radius;
    transition: opacity 0.28s ease, transform 0.34s ease, border-radius 0.34s ease;
  }

  /* Trailing liquid residue wake */
  .guest-navbar:not(.is-touch-desktop-mode) .mobile-burger-btn::after {
    content: '';
    position: absolute;
    inset: 4px;
    z-index: 0;
    border-radius: 10px;
    opacity: 0;
    filter: blur(6px);
    pointer-events: none;
    will-change: transform, opacity;
  }

  .guest-navbar:not(.is-touch-desktop-mode).is-dark-bg .mobile-burger-btn::before {
    background: linear-gradient(
      155deg,
      rgba(34, 24, 20, 0.46) 0%,
      rgba(24, 18, 16, 0.34) 55%,
      rgba(36, 26, 22, 0.44) 100%
    );
    border-color: rgba(255, 255, 255, 0.44);
    box-shadow:
      0 6px 20px rgba(10, 5, 3, 0.28),
      inset 0 1px 0 rgba(255, 255, 255, 0.3);
  }

  .guest-navbar:not(.is-touch-desktop-mode).is-dark-bg .mobile-burger-btn::after {
    background: radial-gradient(ellipse at 30% 50%, rgba(255, 245, 225, 0.45), rgba(255, 240, 200, 0.14));
  }

  .guest-navbar:not(.is-touch-desktop-mode).is-light-bg .mobile-burger-btn::before {
    background: linear-gradient(
      155deg,
      rgba(255, 254, 250, 0.54) 0%,
      rgba(246, 240, 230, 0.38) 55%,
      rgba(255, 252, 246, 0.50) 100%
    );
    border-color: rgba(255, 255, 255, 0.84);
    box-shadow:
      0 6px 20px rgba(60, 40, 28, 0.14),
      inset 0 1px 0 rgba(255, 255, 255, 0.92);
  }

  .guest-navbar:not(.is-touch-desktop-mode).is-light-bg .mobile-burger-btn::after {
    background: radial-gradient(ellipse at 30% 50%, rgba(255, 255, 255, 0.78), rgba(205, 185, 168, 0.34));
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

  @media (prefers-reduced-motion: reduce) {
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
}
</style>
