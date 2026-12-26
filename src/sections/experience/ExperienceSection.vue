<template>
  <!--
    SECTION: count-derived scroll budget (100vh per entity) on desktop.
    The inner sticky viewport stays fixed at top:0 while user scrolls through.
    Only .exp-card elements move (translate). Everything else is frozen.
    NO overflow:hidden on the outer section — kills sticky!
  -->
  <section
    id="experience"
    ref="sectionRef"
    data-entity-id="experience-section-bg"
    data-editor-section-id="experience"
    class="experience-section"
    :class="{
      'is-editor-preview': isEditorMode,
      'is-touch-desktop': isTouchDesktopMode,
      'is-touch-natural-flow': isTouchDevice && !isEditorMode
    }"
    :style="{
      backgroundColor: vConfig.section.backgroundColor,
      '--experience-scroll-height': `${site.experienceScrollBudgetVh}vh`
    }"
  >

    <!-- ┌─────────────────────────────────────────────────────────────────┐ -->
    <!--
      ── STICKY VIEWPORT — freezes in place while scroll budget runs     ──
      ── In Admin Edit preview, renders as natural stacked flow for      ──
      ── native 60fps scrolling with zero clipping or sticky jitter.     ──
    -->
    <div ref="stickyViewportRef" class="exp-sticky-viewport">
      <div ref="stickyStageRef" class="exp-sticky-stage">

      <!-- ── Background decorations — FROZEN, inside sticky ── -->
      <div class="exp-decor" aria-hidden="true">
        <div class="decor-syringe"
          :style="{
            width: vConfig.decorSyringe.width,
            height: vConfig.decorSyringe.height,
            top: vConfig.decorSyringe.top,
            left: vConfig.decorSyringe.left,
            opacity: vConfig.decorSyringe.opacity
          }">
          <svg :viewBox="'0 0 80 120'" :width="vConfig.decorSyringe.width" :height="vConfig.decorSyringe.height" fill="none">
            <path d="M40 10 L40 60" :stroke="vConfig.decorSyringe.color" stroke-width="2.5" stroke-linecap="round" />
            <path d="M30 25 Q40 15 50 25 Q50 35 40 40 Q30 35 30 25" :fill="vConfig.decorSyringe.color" opacity="0.85" />
            <rect x="36" y="55" width="8" height="40" rx="4" fill="#FF9A86" opacity="0.9" />
            <rect x="38" y="95" width="4" height="20" rx="2" fill="#FF9A86" />
            <line x1="28" y1="45" x2="52" y2="45" :stroke="vConfig.decorSyringe.color" stroke-width="2" stroke-linecap="round" />
          </svg>
        </div>
        <div class="decor-heartbeat"
          :style="{
             width: vConfig.decorHeartbeat.width,
             height: vConfig.decorHeartbeat.height,
             bottom: vConfig.decorHeartbeat.bottom,
             right: vConfig.decorHeartbeat.right,
             opacity: vConfig.decorHeartbeat.opacity
          }">
          <svg :viewBox="'0 0 120 40'" :width="vConfig.decorHeartbeat.width" :height="vConfig.decorHeartbeat.height" fill="none">
            <path d="M5 20 L25 20 L35 5 L50 35 L60 15 L70 25 L115 20"
              :stroke="vConfig.decorHeartbeat.color" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </div>
        <div class="decor-dots"
          :style="{
            width: vConfig.decorDots.width,
            height: vConfig.decorDots.height,
            top: vConfig.decorDots.top,
            left: vConfig.decorDots.left,
            transform: 'translateX(' + vConfig.decorDots.transformTranslateX + ')',
            backgroundImage: 'radial-gradient(' + vConfig.decorDots.color + ' 2px, transparent 2px)',
            opacity: vConfig.decorDots.opacity
          }"></div>
        <div class="decor-circle"
          :style="{
            width: vConfig.decorCircle.width,
            height: vConfig.decorCircle.height,
            bottom: vConfig.decorCircle.bottom,
            right: vConfig.decorCircle.right,
            borderRadius: vConfig.decorCircle.borderRadius,
            background: vConfig.decorCircle.color,
            border: vConfig.decorCircle.border,
            opacity: vConfig.decorCircle.opacity
          }"></div>
      </div>

      <!-- ── Section title — FROZEN (position:absolute, no transform) ── -->
      <h2
        class="experience-title"
        :data-entity-id="site.current.content.experience.id"
        :style="{
          color: vConfig.title.color,
          fontSize: unit(vConfig.title.fontSize),
          fontWeight: vConfig.title.fontWeight,
          fontFamily: vConfig.title.fontFamily,
          letterSpacing: vConfig.title.letterSpacing,
          top: unit(vConfig.title.top)
        }"
      >
        {{ sectionTitle }}
      </h2>

      <!--
        ── Timeline rail — FROZEN.
        Center vertical line + faint static dot + pulsing active dot.
        Active dot's `top` is driven by JS → it dips DOWN to greet incoming card.
      ── -->
      <div class="timeline-rail" data-entity-id="experience-timeline" aria-hidden="true">
        <div class="timeline-line"></div>
        <!-- Active pulsing dot: updated directly via DOM ref on scroll (zero Vue re-render) -->
        <div ref="dotRef" class="tl-active-dot" style="top: 50%"></div>
      </div>

      <!--
        ── Cards viewport — clipping container on Guest desktop.
        Each .exp-card is position:absolute on Guest desktop and translated via DOM ref.
        Text (.exp-text) and Photo frame (.exp-image-frame) are strictly independent entities.
      ── -->
      <div ref="cardsViewportRef" class="exp-cards-viewport">
        <div
          v-for="(item, i) in items"
          :key="item.id"
          :ref="(el) => setCardRef(el, i)"
          class="exp-card"
          :class="item.layout"
          :style="{
            paddingTop: (isDesktop && !useNaturalFlow) ? unit(vConfig.card.paddingTop) : undefined,
            paddingBottom: (isDesktop && !useNaturalFlow) ? unit(vConfig.card.paddingBottom) : undefined
          }"
        >
          <!-- Editor-only safe zone & GSAP boundary guide so placed elements stay inside a single stop -->
          <div v-if="isEditorMode" class="exp-editor-zone-guide" aria-hidden="true">
            <span class="exp-zone-badge">
              Area Experience {{ i + 1 }} · {{ item.title }}
            </span>
            <span v-if="i < items.length - 1" class="exp-zone-seam-warning">
              Batas scroll GSAP Experience {{ i + 1 }} / {{ i + 2 }} — hindari menaruh elemen di garis ini
            </span>
          </div>
          <!-- Text block — independent drag group; its 3 children style independently -->
          <div class="exp-text" :data-entity-id="item.id">
            <h3 class="exp-item-title"
              :data-entity-id="`${item.id}-title`"
              :style="{
                color: vConfig.itemTitle.color,
                fontSize: unit(vConfig.itemTitle.fontSize),
                fontWeight: vConfig.itemTitle.fontWeight,
                lineHeight: vConfig.itemTitle.lineHeight,
                fontFamily: vConfig.itemTitle.fontFamily
              }"
            >
              {{ item.title }}
            </h3>
            <div class="exp-meta"
              :data-entity-id="`${item.id}-date`"
              :style="{
                color: vConfig.date.color,
                fontSize: vConfig.date.fontSize,
                fontWeight: vConfig.date.fontWeight,
                fontFamily: vConfig.date.fontFamily
              }"
            >
              <svg class="calendar-icon" viewBox="0 0 24 24"
                fill="none" stroke="currentColor" stroke-width="2"
                stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
              <span class="exp-date">{{ item.date }}</span>
            </div>
            <p class="exp-description"
              :data-entity-id="`${item.id}-description`"
              :style="{
                color: vConfig.description.color,
                fontSize: vConfig.description.fontSize,
                lineHeight: vConfig.description.lineHeight,
                fontFamily: vConfig.description.fontFamily
              }"
            >
              {{ item.description }}
            </p>
          </div>

          <!-- Photo frame — strictly independent from .exp-text -->
          <div class="exp-image-wrapper">
            <div
              class="exp-image-frame"
              :class="{ 'is-selected': selectedFrameId === item.frameId }"
              :data-photo-area-id="item.frameId"
              :style="frameStyle(item.frameId)"
            >
              <PhotoArea
                class="exp-frame-photo"
                style="pointer-events: none;"
                :omit-editor-id="true"
                :frame-id="item.frameId"
                :source="frameImages.frames[item.frameId]?.source || ''"
                :alt="`${item.title} photo`"
                :object-position="imageObjectPosition(item.frameId)"
                :style="{ borderRadius: frameConfig(item.frameId).image.borderRadius }"
              >
                <div class="image-boundary-placeholder" :style="placeholderStyle(item.frameId)">
                  <span class="boundary-label boundary-top">↑ TOP</span>
                  <span class="boundary-label boundary-bottom">↓ BOTTOM</span>
                  <span class="boundary-label boundary-left">← LEFT</span>
                  <span class="boundary-label boundary-right">→ RIGHT</span>
                  <span class="boundary-label boundary-center">PHOTO AREA</span>
                </div>
              </PhotoArea>
            </div>
          </div>
        </div>
      </div>

      </div><!-- /exp-sticky-stage -->
    </div><!-- /exp-sticky-viewport -->
  </section>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick, type CSSProperties, type ComponentPublicInstance } from 'vue'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import type { ExperienceFrameId } from '../../data/default/experience'
import PhotoArea from '../../components/PhotoArea.vue'
import { applyExperienceStickyDecorations, clearExperienceStickyDecorations } from '../../runtime/dynamicInstanceRuntime'
import { usePhotoAreaImagesStore } from '../../stores/photoAreaImages'
import { useSiteStore } from '../../stores/site'
import { useEditorStore } from '../../stores/editor'
import { useSnapshotDomReapply } from '../../editor/propertyRuntime'
import { resolveGuestViewportUnits, useInjectedTouchDesktopMode, useInjectedTouchDevice } from '../../composables/useTouchDesktopMode'

gsap.registerPlugin(ScrollTrigger)

const props = defineProps<{ editorPreview?: boolean }>()

// ──────────────────────────────────────────────
// DATA
// ──────────────────────────────────────────────
const site = useSiteStore()
const editorStore = useEditorStore()
useSnapshotDomReapply()
const isTouchDesktopMode = useInjectedTouchDesktopMode()
const isTouchDevice = useInjectedTouchDevice()
const unit = (value: string | undefined) => resolveGuestViewportUnits(value, isTouchDesktopMode.value)
const items = computed(() => site.experienceEntries)
const sectionTitle = computed(() => site.current.content.experience.title)
const vConfig = computed(() => site.current.visual.experience)
const selectedFrameId = computed(() => {
  const id = editorStore.selectedObjectId
  return items.value.some((item) => item.frameId === id) ? id : ''
})
const frameImages = usePhotoAreaImagesStore()

const frameConfig = (frameId: ExperienceFrameId) => vConfig.value.imageFrames[frameId]
const imageObjectPosition = (frameId: ExperienceFrameId) => site.current.photoAreas.find((area) => area.id === frameId)?.objectPosition ?? frameConfig(frameId).image.objectPosition
const frameStyle = (frameId: ExperienceFrameId): CSSProperties => ({
  position: 'relative',
  width: frameConfig(frameId).maxWidth || frameConfig(frameId).width,
  aspectRatio: frameConfig(frameId).aspectRatio,
  backgroundColor: frameConfig(frameId).backgroundColor,
  border: frameConfig(frameId).border,
  borderRadius: frameConfig(frameId).borderRadius,
  padding: frameConfig(frameId).padding,
  boxShadow: frameConfig(frameId).boxShadow,
  '--frame-rotation': (isDesktop.value || isTouchDesktopMode.value) ? frameConfig(frameId).transformRotate : '0deg',
  zIndex: frameConfig(frameId).zIndex
})
const placeholderStyle = (frameId: ExperienceFrameId) => {
  const placeholder = frameConfig(frameId).image.placeholder
  return {
    '--placeholder-color': placeholder.color,
    '--placeholder-opacity': placeholder.opacity,
    '--placeholder-border-width': placeholder.borderWidth,
    '--placeholder-font-size': placeholder.fontSize,
    '--placeholder-label-offset': placeholder.labelOffset
  }
}

// ──────────────────────────────────────────────
// GSAP SCROLLTRIGGER CHOREOGRAPHY (Guest Desktop ONLY)
// Connects Experience 1 -> 2 -> 3 -> ... smoothly below the frozen header,
// snaps to exact centered stops so cards never rest halfway or collide with
// the section title or navbar, while keeping Editor & Touch devices natural.
// ──────────────────────────────────────────────
const sectionRef = ref<HTMLElement | null>(null)
const stickyViewportRef = ref<HTMLElement | null>(null)
const stickyStageRef = ref<HTMLElement | null>(null)
const cardsViewportRef = ref<HTMLElement | null>(null)
const dotRef = ref<HTMLElement | null>(null)
const cardRefs: Array<HTMLElement | null> = []
const isDesktop = ref(false)
const isEditorRuntime = ref(false)
const isEditorMode = computed(() => Boolean(props.editorPreview) || isEditorRuntime.value)
const useNaturalFlow = computed(() => isEditorMode.value || isTouchDevice.value)
let gsapContext: gsap.Context | null = null
let experienceTimeline: gsap.core.Timeline | null = null
let experienceTrigger: ScrollTrigger | null = null
let resizeFrameId = 0

function setCardRef(el: Element | ComponentPublicInstance | null, index: number): void {
  cardRefs[index] = el instanceof HTMLElement ? el : null
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function dotStopVh(index: number, count: number): number {
  if (count <= 1) return 50
  return 47 + (index / (count - 1)) * 6
}

function syncStageClipAndDecor(progress: number): void {
  const section = sectionRef.value
  const count = items.value.length
  if (!section || !count) return

  const sticky = stickyViewportRef.value
  const stickyHeight = sticky?.offsetHeight || window.innerHeight
  const stageHeight = stickyStageRef.value?.offsetHeight || stickyHeight
  const firstCard = cardRefs[0]
  const cardHeight = firstCard?.offsetHeight || stageHeight
  const cardStyle = firstCard ? window.getComputedStyle(firstCard) : null
  const paddingTop = cardStyle ? (Number.parseFloat(cardStyle.paddingTop) || 192) : 192
  const paddingBottom = cardStyle ? (Number.parseFloat(cardStyle.paddingBottom) || 36) : 36
  const contentHeight = Math.max(240, cardHeight - paddingTop - paddingBottom)
  const stickyCardCenter = paddingTop + contentHeight / 2
  const cardOffsetScale = Math.min(1.05, Math.max(0.6, contentHeight / 672))

  if (cardsViewportRef.value) {
    // Keep inset(0px) across scroll & stops so rotated polaroid drop shadows never flash cut horizontally
    cardsViewportRef.value.style.clipPath = 'inset(0px 0px 0px 0px)'
  }

  applyExperienceStickyDecorations(section, progress, cardHeight, count, stickyCardCenter, cardOffsetScale)
}

function teardownGsapExperience(): void {
  experienceTrigger?.kill()
  experienceTrigger = null
  experienceTimeline?.kill()
  experienceTimeline = null
  gsapContext?.revert()
  gsapContext = null
}

function clearCardInlineStyles(): void {
  if (cardsViewportRef.value) cardsViewportRef.value.style.clipPath = ''
  for (const card of cardRefs) {
    if (!card) continue
    card.style.transform = ''
    card.style.opacity = ''
    card.style.visibility = ''
    for (const inner of card.querySelectorAll<HTMLElement>('.exp-text, .exp-image-wrapper')) {
      inner.style.transform = ''
    }
  }
  if (dotRef.value) dotRef.value.style.top = '50%'
  if (sectionRef.value) clearExperienceStickyDecorations(sectionRef.value)
}

function buildGsapExperience(): void {
  teardownGsapExperience()

  if (useNaturalFlow.value || !isDesktop.value) {
    clearCardInlineStyles()
    return
  }

  const section = sectionRef.value
  const count = items.value.length
  const cards = cardRefs.slice(0, count).filter((card): card is HTMLElement => Boolean(card))
  if (!section || !cards.length) return

  const stageHeight = stickyStageRef.value?.offsetHeight || stickyViewportRef.value?.offsetHeight || window.innerHeight
  const stageSlidePx = Math.round(Math.max(44, Math.min(84, stageHeight * 0.085)))

  gsapContext = gsap.context(() => {
    // Initialize deterministic starting pose (Card 0 crisp centered, Cards 1..N tucked smoothly below stage)
    cards.forEach((card, i) => {
      const innerEls = [...card.querySelectorAll<HTMLElement>('.exp-text, .exp-image-wrapper')]
      gsap.set(card, {
        y: i === 0 ? 0 : stageSlidePx,
        autoAlpha: i === 0 ? 1 : 0,
        force3D: true
      })
      gsap.set(innerEls, {
        scale: i === 0 ? 1 : 0.97,
        transformOrigin: 'center center'
      })
    })

    if (dotRef.value) {
      gsap.set(dotRef.value, { top: `${dotStopVh(0, count)}%` })
    }

    if (count === 1) {
      syncStageClipAndDecor(0)
      return
    }

    const tl = gsap.timeline({ paused: true })
    for (let i = 0; i < count; i += 1) {
      const card = cards[i]
      const innerEls = [...card.querySelectorAll<HTMLElement>('.exp-text, .exp-image-wrapper')]

      // Exit cleanly across [i .. i + 0.42] before incoming card enters so opposing columns never collide
      if (i < count - 1) {
        tl.to(card, {
          y: -stageSlidePx,
          autoAlpha: 0,
          duration: 0.42,
          ease: 'power2.in',
          force3D: true
        }, i)
        tl.to(innerEls, {
          scale: 0.97,
          duration: 0.42,
          ease: 'power2.in'
        }, i)
      }

      // Enter cleanly across [i - 0.56 .. i] (after previous card finished fading out at i - 0.58)
      if (i > 0) {
        tl.to(card, {
          y: 0,
          autoAlpha: 1,
          duration: 0.56,
          ease: 'power3.out',
          force3D: true
        }, i - 0.56)
        tl.to(innerEls, {
          scale: 1,
          duration: 0.56,
          ease: 'power3.out',
          stagger: 0.04
        }, i - 0.56)
      }
    }

    // Center timeline dot dips on transition midpoint and glides subtly along rail across stops
    if (dotRef.value) {
      for (let i = 0; i < count - 1; i += 1) {
        const startVh = dotStopVh(i, count)
        const endVh = dotStopVh(i + 1, count)
        const dipVh = Math.max(startVh, endVh) + 10
        tl.to(dotRef.value, {
          top: `${dipVh}%`,
          duration: 0.5,
          ease: 'sine.inOut'
        }, i)
        tl.to(dotRef.value, {
          top: `${endVh}%`,
          duration: 0.5,
          ease: 'sine.out'
        }, i + 0.5)
      }
    }

    experienceTimeline = tl

    const syncAtCurrentScroll = () => {
      const rect = section.getBoundingClientRect()
      const cardH = rect.height / count
      const cardProgress = cardH > 0 ? Math.max(0, Math.min(count - 1, -rect.top / cardH)) : 0
      tl.progress(cardProgress / (count - 1))
      syncStageClipAndDecor(cardProgress)
    }

    const stepIncrement = 1 / (count - 1)
    experienceTrigger = ScrollTrigger.create({
      trigger: section,
      start: 'top top',
      end: 'bottom bottom',
      scrub: true,
      snap: {
        snapTo: (value) => {
          if (typeof document !== 'undefined' && document.documentElement.dataset.expStepActive === '1') {
            return value
          }
          const nearest = Math.round(value / stepIncrement) * stepIncrement
          // Do not trigger an extra GSAP snap tween when Lenis already rests within 0.005 of a card stop
          return Math.abs(value - nearest) < 0.005 ? value : clamp01(nearest)
        },
        duration: { min: 0.24, max: 0.52 },
        delay: 0.72,
        ease: 'power3.out',
        inertia: false
      },
      onUpdate: (self) => {
        tl.progress(self.progress)
        syncStageClipAndDecor(self.progress * (count - 1))
      }
    })

    syncAtCurrentScroll()
  }, section)
}

function handleExperienceDecorSync(): void {
  const section = sectionRef.value
  const count = items.value.length
  if (!section || !count || useNaturalFlow.value || !isDesktop.value) return
  const rect = section.getBoundingClientRect()
  const cardH = rect.height / count
  const progress = cardH > 0 ? Math.max(0, Math.min(count - 1, -rect.top / cardH)) : 0
  syncStageClipAndDecor(progress)
}

function onResize(): void {
  if (resizeFrameId) cancelAnimationFrame(resizeFrameId)
  resizeFrameId = requestAnimationFrame(() => {
    resizeFrameId = 0
    isDesktop.value = !isTouchDevice.value && window.innerWidth > 900
    buildGsapExperience()
    ScrollTrigger.refresh()
  })
}

watch([isTouchDesktopMode, isTouchDevice, useNaturalFlow], () => {
  isDesktop.value = !isTouchDevice.value && window.innerWidth > 900
  void nextTick(() => {
    buildGsapExperience()
    ScrollTrigger.refresh()
  })
})

watch(() => items.value.length, () => {
  cardRefs.length = items.value.length
  void nextTick(() => {
    buildGsapExperience()
    ScrollTrigger.refresh()
  })
})

onMounted(() => {
  isEditorRuntime.value = !!sectionRef.value?.closest('.editor-preview-runtime')
  isDesktop.value = !isTouchDevice.value && window.innerWidth > 900
  sectionRef.value?.addEventListener('experience-decor-sync', handleExperienceDecorSync)
  void nextTick(() => {
    buildGsapExperience()
    ScrollTrigger.refresh()
  })
  window.addEventListener('resize', onResize, { passive: true })
})

onUnmounted(() => {
  if (resizeFrameId) cancelAnimationFrame(resizeFrameId)
  sectionRef.value?.removeEventListener('experience-decor-sync', handleExperienceDecorSync)
  window.removeEventListener('resize', onResize)
  teardownGsapExperience()
})
</script>

<style scoped>
/* ══════════════════════════════════════════════════════════════════
   OUTER SECTION — count-derived desktop scroll budget / auto mobile
   MUST NOT have overflow:hidden — it destroys position:sticky
══════════════════════════════════════════════════════════════════ */
.experience-section {
  position: relative;
  background: #FFF0BE;
  isolation: isolate;
  /* mobile default: normal flow */
}

@media (min-width: 901px) {
  .experience-section {
    height: var(--experience-scroll-height);
  }
}

/* ══════════════════════════════════════════════════════════════════
   STICKY VIEWPORT — freezes on screen while outer section scrolls.
   overflow:hidden is placed HERE (not on outer section) to clip
   cards entering/exiting without breaking sticky.
══════════════════════════════════════════════════════════════════ */
.exp-sticky-viewport {
  /* Mobile: normal block */
  position: relative;
  width: 100%;
  height: var(--guest-vh, 100vh);
  height: var(--guest-vh, 100dvh);
  overflow: hidden;
  background: inherit;
}

.exp-sticky-stage {
  position: relative;
  width: 100%;
  height: 100%;
}

@media (min-width: 901px) {
  .exp-sticky-viewport {
    position: sticky;
    top: 0;
  }

  :global(.guest-home.is-stage-scaled .experience-section:not(.is-editor-preview):not(.is-touch-natural-flow) .exp-sticky-viewport) {
    height: 100vh;
    height: 100dvh;
  }

  :global(.guest-home.is-stage-scaled .experience-section:not(.is-editor-preview):not(.is-touch-natural-flow) .exp-sticky-stage) {
    width: 1440px;
    height: calc(100% / var(--exp-stage-zoom, 1));
    margin: 0 auto;
    zoom: var(--exp-stage-zoom, 1);
  }
}

/* Admin Edit Preview & Touch devices (Mobile Desktop + native Mobile): natural stacked flow — no sticky stop scroll */
.experience-section.is-editor-preview,
.experience-section.is-touch-natural-flow {
  height: auto !important;
  min-height: var(--guest-vh, 100vh);
  padding-bottom: 4rem;
}

.experience-section.is-editor-preview .exp-sticky-viewport,
.experience-section.is-touch-natural-flow .exp-sticky-viewport {
  position: relative !important;
  height: auto !important;
  overflow: visible !important;
}

.experience-section.is-editor-preview .experience-title,
.experience-section.is-touch-natural-flow .experience-title {
  position: relative;
  top: auto !important;
  padding: clamp(3.5rem, calc(6 * var(--guest-vh-unit, 1vh)), 5rem) 1rem 2rem;
  pointer-events: auto;
}

.experience-section.is-touch-natural-flow .experience-title {
  padding-top: 6rem !important;
}

.experience-section.is-editor-preview .timeline-rail,
.experience-section.is-touch-natural-flow .timeline-rail {
  top: 12rem;
  bottom: 4rem;
}

.experience-section.is-touch-natural-flow .timeline-rail {
  top: 14rem;
}

.experience-section.is-editor-preview .timeline-line,
.experience-section.is-touch-natural-flow .timeline-line {
  top: 0;
  bottom: 0;
}

.experience-section.is-editor-preview .tl-active-dot,
.experience-section.is-touch-natural-flow .tl-active-dot {
  display: none;
}

.experience-section.is-editor-preview .exp-cards-viewport,
.experience-section.is-touch-natural-flow .exp-cards-viewport {
  position: relative;
  inset: auto;
  overflow: visible;
}

.experience-section.is-editor-preview .exp-sticky-stage,
.experience-section.is-touch-natural-flow .exp-sticky-stage {
  height: auto;
}

.experience-section.is-editor-preview .exp-card,
.experience-section.is-touch-natural-flow .exp-card {
  position: relative;
  height: auto;
  min-height: 540px;
  padding-top: 3.5rem !important;
  padding-bottom: 3.5rem !important;
  transform: none !important;
  will-change: auto;
}

.experience-section.is-touch-natural-flow:not(.is-touch-desktop) .exp-card {
  min-height: auto;
  padding-top: 2rem !important;
  padding-bottom: 2rem !important;
}

.exp-editor-zone-guide {
  position: absolute;
  inset: 14px 24px;
  border: 2px dashed rgba(141, 54, 58, 0.32);
  border-radius: 16px;
  pointer-events: none;
  z-index: 1;
}

.exp-zone-badge {
  position: absolute;
  top: 10px;
  left: 14px;
  max-width: calc(100% - 28px);
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  border: 1px solid rgba(141, 54, 58, 0.28);
  color: #8D363A;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.exp-zone-seam-warning {
  position: absolute;
  left: 50%;
  bottom: -24px;
  transform: translateX(-50%);
  padding: 3px 12px;
  border-radius: 999px;
  background: rgba(141, 54, 58, 0.92);
  color: #FFF6E9;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 2px 8px rgba(45, 25, 26, 0.14);
}

/* ══════════════════════════════════════════════════════════════════
   BACKGROUND DECORATIONS — all inside sticky, all frozen
══════════════════════════════════════════════════════════════════ */
.exp-decor {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  overflow: hidden;
}

.decor-syringe {}

.decor-heartbeat {
  position: absolute;
}

.decor-dots {
  position: absolute;
  background-image: radial-gradient(#FF9A86 2px, transparent 2px);
  background-size: 16px 16px;
}

.decor-circle {
  position: absolute;
}

/* ══════════════════════════════════════════════════════════════════
   TITLE — position:absolute, frozen, never translated
══════════════════════════════════════════════════════════════════ */
.experience-title {
  position: absolute;
  top: clamp(5.5rem, calc(10 * var(--guest-vh-unit, 1vh)), 7.5rem);
  left: 0;
  right: 0;
  text-align: center;
  font-family: Georgia, 'Times New Roman', serif;
  font-size: clamp(3rem, calc(5 * var(--guest-vw-unit, 1vw)), 4.5rem);
  font-weight: 700;
  color: #8D363A;
  margin: 0;
  z-index: 10;
  pointer-events: auto;
}

/* ══════════════════════════════════════════════════════════════════
   TIMELINE RAIL — frozen, center of sticky viewport.
   Active dot's top is driven by JS computed (dotTopVh).
══════════════════════════════════════════════════════════════════ */
.timeline-rail {
  display: none;  /* hidden on mobile */
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 0;         /* zero-width — children use absolute positioning */
  z-index: 5;
  pointer-events: none;
}

:global([data-editor-mode="true"] .experience-section .timeline-rail) {
  width: 24px;
  transform: translateX(-50%);
  pointer-events: auto;
  cursor: pointer;
}

.timeline-line {
  position: absolute;
  left: 50%;
  top: calc(32 * var(--guest-vh-unit, 1vh));
  bottom: calc(24 * var(--guest-vh-unit, 1vh));
  width: 2px;
  transform: translateX(-50%);
  background: linear-gradient(
    to bottom,
    transparent 0%,
    var(--timeline-accent-color, #FFB399) 5%,
    var(--timeline-accent-color, #FFB399) 95%,
    transparent 100%
  );
  opacity: 0.9;
  transition: background 0.2s ease;
}

/* Pulsing active dot — JS sets top:XX vh or px */
.tl-active-dot {
  position: absolute;
  left: 50%;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--timeline-dot-color, #D62828);
  border: 2.5px solid #FFF0BE;
  /* center horizontally on the line */
  transform: translate(-50%, -50%);
  z-index: 6;
  /* Smooth top transition so dot glides rather than jumps */
  transition: top 0.08s linear, background-color 0.2s ease;
  /* Pulsing ring */
  animation: dot-pulse 1.6s ease-out infinite;
}

@keyframes dot-pulse {
  0%   { box-shadow: 0 0 0 0   color-mix(in srgb, var(--timeline-dot-color, #D62828) 60%, transparent); }
  65%  { box-shadow: 0 0 0 12px transparent; }
  100% { box-shadow: 0 0 0 0   transparent; }
}

@media (min-width: 901px) {
  .timeline-rail {
    display: block;
  }
}

.experience-section.is-touch-desktop:not(.is-editor-preview) .timeline-rail {
  display: block;
}

/* ══════════════════════════════════════════════════════════════════
   CARDS VIEWPORT — clips cards entering/exiting
══════════════════════════════════════════════════════════════════ */
.exp-cards-viewport {
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: 3;
}

/* ══════════════════════════════════════════════════════════════════
   INDIVIDUAL CARD — position:absolute, translated by JS.
   NO CSS transition — transform tracks scroll pixel-for-pixel.
   Content: text-left + image-right (or reversed for even cards).
══════════════════════════════════════════════════════════════════ */
.exp-card {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: var(--guest-vh, 100vh);
  display: flex;
  align-items: center;
  box-sizing: border-box;
  /* Top padding so content sits below the frozen "Experience" title */
  padding-top: clamp(12rem, calc(20 * var(--guest-vh-unit, 1vh)), 16rem);
  padding-bottom: clamp(2rem, calc(4 * var(--guest-vh-unit, 1vh)), 4rem);
  will-change: transform;
  /* NO transition — must follow scroll exactly, zero lag */
}

/* Klinik 1, 3 — text left, photo right */
.exp-card.layout-text-left {
  flex-direction: row;
  justify-content: space-between;
  padding-left: 8%;
  padding-right: 6%;
}

/* Klinik 2, 4 — photo left, text right */
.exp-card.layout-img-left {
  flex-direction: row-reverse;
  justify-content: space-between;
  padding-left: 6%;
  padding-right: 8%;
}

/* ══════════════════════════════════════════════════════════════════
   TEXT BLOCK
══════════════════════════════════════════════════════════════════ */
.exp-text {
  width: 40%;
  flex-shrink: 0;
  z-index: 2;
}

.exp-item-title {
  font-family: Georgia, 'Times New Roman', serif;
  font-size: clamp(1.75rem, calc(2.8 * var(--guest-vw-unit, 1vw)), 2.4rem);
  font-weight: 700;
  color: #8D363A;
  margin: 0 0 0.75rem;
  line-height: 1.15;
}

.exp-meta {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  color: #FF9A86;
  font-size: 0.95rem;
  font-weight: 500;
  margin-bottom: 1rem;
  font-family: 'Inter', system-ui, sans-serif;
}

.calendar-icon {
  width: 1.15em;
  height: 1.15em;
  flex-shrink: 0;
  opacity: 0.85;
  color: currentColor;
}
.exp-date {
  letter-spacing: inherit;
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  font-weight: inherit;
  font-style: inherit;
  text-shadow: inherit;
}

.exp-description {
  color: #3A3030;
  font-size: 1.05rem;
  line-height: 1.75;
  margin: 0;
  font-family: 'Inter', system-ui, sans-serif;
}

/* ══════════════════════════════════════════════════════════════════
   IMAGE BLOCK — travels with text as one unit
══════════════════════════════════════════════════════════════════ */
.exp-image-wrapper {
  width: 44%;
  flex-shrink: 0;
  display: flex;
  justify-content: center;
  align-items: center;
  position: relative;
}

.exp-image-frame {
  box-sizing: border-box;
  position: relative;
  transform: rotate(var(--frame-rotation, 0deg));
  transition: transform 0.3s ease, box-shadow 0.3s ease, background-color 0.2s ease;
}

.exp-image-frame:hover {
  transform: rotate(var(--frame-rotation, 0deg)) scale(1.02);
}

.exp-frame-photo {
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.exp-frame-photo img {
  display: block;
}

.image-boundary-placeholder {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  border: var(--placeholder-border-width, 2px) dashed var(--placeholder-color, #8D363A);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  position: relative;
  pointer-events: none;
  opacity: var(--placeholder-opacity, 0.5);
}

.image-boundary-placeholder .boundary-label {
  position: absolute;
  font-size: var(--placeholder-font-size, 0.65rem);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  font-family: 'Inter', system-ui, sans-serif;
  pointer-events: none;
  color: var(--placeholder-color, #8D363A);
}

.image-boundary-placeholder .boundary-top {
  top: var(--placeholder-label-offset, 0.45rem);
  left: 50%;
  transform: translateX(-50%);
}

.image-boundary-placeholder .boundary-bottom {
  bottom: var(--placeholder-label-offset, 0.45rem);
  left: 50%;
  transform: translateX(-50%);
}

.image-boundary-placeholder .boundary-left {
  left: var(--placeholder-label-offset, 0.45rem);
  top: 50%;
  transform: translateY(-50%);
}

.image-boundary-placeholder .boundary-right {
  right: var(--placeholder-label-offset, 0.45rem);
  top: 50%;
  transform: translateY(-50%);
}

.image-boundary-placeholder .boundary-center {
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  opacity: 1;
}

/* ══════════════════════════════════════════════════════════════════
   MOBILE — revert to normal stacked flow (no sticky, no translate)
══════════════════════════════════════════════════════════════════ */
@media (max-width: 900px) {
  .experience-section:not(.is-touch-desktop) .exp-sticky-viewport {
    position: relative;
    height: auto;
    overflow: visible;
  }

  .experience-section:not(.is-touch-desktop) .experience-title {
    position: relative;
    top: auto;
    padding: clamp(3rem, 6vh, 5rem) 1rem 2rem;
  }

  .experience-section:not(.is-touch-desktop) .exp-cards-viewport {
    position: relative;
    overflow: visible;
  }

  .experience-section:not(.is-touch-desktop) .exp-card {
    position: relative;
    height: auto;
    min-height: 100svh;
    justify-content: center;
    gap: 2rem;
  }

  .experience-section:not(.is-touch-desktop) .exp-card.layout-text-left,
  .experience-section:not(.is-touch-desktop) .exp-card.layout-img-left {
    flex-direction: column;
  }

  .experience-section:not(.is-touch-desktop) .exp-text,
  .experience-section:not(.is-touch-desktop) .exp-image-wrapper {
    width: 100%;
  }

  .experience-section:not(.is-touch-desktop) .exp-image-frame {
    max-width: 100%;
  }

  .experience-section:not(.is-touch-desktop) .decor-syringe,
  .experience-section:not(.is-touch-desktop) .decor-heartbeat { opacity: 0.4; }
}

@media (max-width: 767px) {
  .experience-section:not(.is-touch-desktop) .experience-title {
    font-size: clamp(2.1rem, 10.5vw, 3.25rem) !important;
    padding:
      max(5.25rem, calc(env(safe-area-inset-top) + 4rem))
      max(1.25rem, env(safe-area-inset-right))
      1.5rem
      max(1.25rem, env(safe-area-inset-left)) !important;
    overflow-wrap: anywhere;
  }

  .experience-section:not(.is-touch-desktop) .exp-card.layout-text-left,
  .experience-section:not(.is-touch-desktop) .exp-card.layout-img-left {
    padding-left: max(1.25rem, env(safe-area-inset-left)) !important;
    padding-right: max(1.25rem, env(safe-area-inset-right)) !important;
  }

  .experience-section:not(.is-touch-desktop) .exp-item-title {
    font-size: clamp(1.35rem, 6.2vw, 1.9rem) !important;
    overflow-wrap: anywhere;
  }

  .experience-section:not(.is-touch-desktop) .exp-description {
    font-size: 0.96rem;
  }

  .experience-section:not(.is-touch-desktop) .exp-image-frame {
    width: min(100%, 340px) !important;
    max-width: 100% !important;
  }
}

@media (hover: none) and (pointer: coarse) and (max-height: 500px) {
  .experience-section.is-touch-natural-flow:not(.is-touch-desktop) .experience-title {
    padding-top: 4.75rem !important;
  }

  .experience-section.is-touch-natural-flow:not(.is-touch-desktop) .timeline-rail {
    top: 11rem;
  }
}

</style>
