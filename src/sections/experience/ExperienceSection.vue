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
    :style="{
      backgroundColor: vConfig.section.backgroundColor,
      '--experience-scroll-height': `${site.experienceScrollBudgetVh}vh`
    }"
  >

    <!-- ┌─────────────────────────────────────────────────────────────────┐ -->
    <!-- 
      ── STICKY VIEWPORT — freezes in place while scroll budget runs     ──
      ── overflow:hidden clips cards as they enter/exit the screen       ──
      ── In Editor Mode, CSS sticky fails due to transform: scale(),     ──
      ── so we polyfill it using editorStickyTransform                   ──
    -->
    <div class="exp-sticky-viewport" :style="{
      transform: editorStickyTransform,
      position: (isEditorRuntime && isDesktop) ? 'relative' : undefined
    }">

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
          fontSize: vConfig.title.fontSize,
          fontWeight: vConfig.title.fontWeight,
          fontFamily: vConfig.title.fontFamily,
          letterSpacing: vConfig.title.letterSpacing,
          top: vConfig.title.top
        }"
      >
        {{ sectionTitle }}
      </h2>

      <!--
        ── Timeline rail — FROZEN.
        Center vertical line + faint static dot + pulsing active dot.
        Active dot's `top` is driven by JS → it dips DOWN to greet incoming card.
      ── -->
      <div class="timeline-rail" aria-hidden="true">
        <div class="timeline-line"></div>
        <!-- Active pulsing dot: JS sets top via rafProgress -->
        <div class="tl-active-dot" :style="{ top: dotTopVh + 'vh' }"></div>
      </div>

      <!--
        ── Cards viewport — clipping container.
        Each .exp-card is position:absolute.
        transform: translateY((index - rafProgress) * 100vh)
          card 0 starts at 0vh  (visible from the start)
          card 1 starts at 100vh (below, slides in when rafProgress → 1)
          card 2 starts at 200vh, card 3 at 300vh, etc.
        Moving DOWN in page increases rafProgress → cards move UP.
      ── -->
      <div class="exp-cards-viewport">
        <div
          v-for="(item, i) in items"
          :key="item.id"
          :data-entity-id="item.id"
          class="exp-card"
          :class="item.layout"
          :style="{
            transform: isDesktop ? `translateY(${(i - rafProgress) * 100}vh)` : 'none',
            paddingTop: isDesktop ? vConfig.card.paddingTop : '2rem',
            paddingBottom: isDesktop ? vConfig.card.paddingBottom : '2rem',
            paddingLeft: isDesktop ? undefined : '1.5rem',
            paddingRight: isDesktop ? undefined : '1.5rem'
          }"
        >
          <!-- Text: title + date + description — moves with card -->
          <div class="exp-text">
            <h3 class="exp-item-title"
              :style="{
                color: vConfig.itemTitle.color,
                fontSize: vConfig.itemTitle.fontSize,
                fontWeight: vConfig.itemTitle.fontWeight,
                lineHeight: vConfig.itemTitle.lineHeight,
                fontFamily: vConfig.itemTitle.fontFamily
              }"
            >
              {{ item.title }}
            </h3>
            <div class="exp-meta"
              :style="{
                color: vConfig.date.color,
                fontSize: vConfig.date.fontSize,
                fontWeight: vConfig.date.fontWeight,
                fontFamily: vConfig.date.fontFamily
              }"
            >
              <svg class="calendar-icon" viewBox="0 0 24 24" width="16" height="16"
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

          <!-- Photo(s): moves with card as one unit -->
          <div class="exp-image-wrapper">
            <div
              class="exp-image-frame"
              :class="{ 'is-selected': editorStore.selectedObjectId === item.frameId }"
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

    </div><!-- /exp-sticky-viewport -->
  </section>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, type CSSProperties } from 'vue'
import type { ExperienceFrameId } from '../../data/default/experience'
import PhotoArea from '../../components/PhotoArea.vue'
import { usePhotoAreaImagesStore } from '../../stores/photoAreaImages'
import { useSiteStore } from '../../stores/site'
import { useEditorStore } from '../../stores/editor'
import { useSnapshotDomReapply } from '../../editor/propertyRuntime'

// ──────────────────────────────────────────────
// DATA
// ──────────────────────────────────────────────
const site = useSiteStore()
const editorStore = useEditorStore()
useSnapshotDomReapply()
const items = computed(() => site.experienceEntries)
const sectionTitle = computed(() => site.current.content.experience.title)
const vConfig = computed(() => site.current.visual.experience)
const frameImages = usePhotoAreaImagesStore()

const frameConfig = (frameId: ExperienceFrameId) => vConfig.value.imageFrames[frameId]
const imageObjectPosition = (frameId: ExperienceFrameId) => site.current.photoAreas.find((area) => area.id === frameId)?.objectPosition ?? frameConfig(frameId).image.objectPosition
const frameStyle = (frameId: ExperienceFrameId): CSSProperties => ({
  position: frameConfig(frameId).position as CSSProperties['position'],
  width: frameConfig(frameId).width,
  maxWidth: frameConfig(frameId).maxWidth,
  aspectRatio: frameConfig(frameId).aspectRatio,
  backgroundColor: frameConfig(frameId).backgroundColor,
  border: frameConfig(frameId).border,
  borderRadius: frameConfig(frameId).borderRadius,
  padding: frameConfig(frameId).padding,
  boxShadow: frameConfig(frameId).boxShadow,
  '--frame-rotation': isDesktop.value ? frameConfig(frameId).transformRotate : '0deg',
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
// RAF-DRIVEN SCROLL PROGRESS
// Using requestAnimationFrame for pixel-perfect sync with Lenis smooth scroll.
// Progress: 0.0 = Klinik 1 visible, 3.0 = Klinik 4 visible
// ──────────────────────────────────────────────
const sectionRef = ref<HTMLElement | null>(null)
const rafProgress = ref(0)   // drives card transforms
let rafId = 0
const isDesktop = ref(false)
let sectionObserver: IntersectionObserver | null = null
let sectionVisible = false

// Force HMR 1
const isEditorRuntime = ref(false)
const rawProgress = ref(0)

const editorStickyTransform = computed(() => {
  if (!isEditorRuntime.value || !isDesktop.value) return 'none'
  // Max sticky offset in vh: container height (n*100) minus viewport height (100)
  const maxOffset = items.value.length * 100 - 100
  const offsetVh = Math.max(0, Math.min(maxOffset, rawProgress.value * 100))
  return `translateY(${offsetVh}vh)`
})

function loop() {
  rafId = 0
  if (sectionRef.value && isDesktop.value && sectionVisible) {
    const rect = sectionRef.value.getBoundingClientRect()
    const canvas = sectionRef.value.closest('.canvas-scroll')
    let scrolled = 0
    if (canvas) {
      // Editor mode: canvas-scroll is the scroll container
      const canvasRect = canvas.getBoundingClientRect()
      scrolled = canvasRect.top - rect.top
    } else {
      // Guest mode: window is the scroll container
      scrolled = -rect.top
    }
    
    // We calculate cardHeight from getBoundingClientRect() to cancel out any Editor scaling factors
    // Note: rect.height is exactly (n * 100)vh.
    const cardHeight = rect.height / items.value.length
    const raw = cardHeight > 0 ? scrolled / cardHeight : 0
    rawProgress.value = raw
    rafProgress.value = Math.max(0, Math.min(items.value.length - 1, raw))
  }
  if (isDesktop.value && sectionVisible) rafId = requestAnimationFrame(loop)
}

function scheduleLoop() {
  if (!rafId && isDesktop.value && sectionVisible) rafId = requestAnimationFrame(loop)
}

function onResize() {
  isDesktop.value = window.innerWidth > 900
  if (!isDesktop.value && rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  } else scheduleLoop()
}

onMounted(() => {
  isEditorRuntime.value = !!sectionRef.value?.closest('.editor-preview-runtime')
  onResize()
  window.addEventListener('resize', onResize)
  if (typeof IntersectionObserver !== 'undefined') {
    sectionObserver = new IntersectionObserver(([entry]) => {
      sectionVisible = Boolean(entry?.isIntersecting)
      if (!sectionVisible && rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      } else scheduleLoop()
    }, { rootMargin: '100% 0px' })
    if (sectionRef.value) sectionObserver.observe(sectionRef.value)
  }
})

onUnmounted(() => {
  cancelAnimationFrame(rafId)
  sectionObserver?.disconnect()
  window.removeEventListener('resize', onResize)
})

// ──────────────────────────────────────────────
// DOT POSITION
// At rest (between cards): 50vh (center)
// During transition t ∈ (0,1): dips DOWN toward 72vh (toward the incoming card)
// then returns to 50vh as card settles.
// Uses sin curve so motion is smooth and natural.
// ──────────────────────────────────────────────
const dotTopVh = computed(() => {
  const p = rafProgress.value
  const t = p - Math.floor(p)           // 0..1 within each interval
  const lastCard = items.value.length === 0 || p >= items.value.length - 1 // clamped at last card
  if (lastCard) return 50
  
  // 50 = center, 14 = max dip (peaks at t=0.5 → 64vh from top)
  // Dikurangi dari 22 agar saat dip (turun) tidak terlalu jauh/menabrak frame garis bawah (fix: titik mentok kurang naik)
  return 50 + 14 * Math.sin(Math.PI * t)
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
  height: 100vh;
  overflow: hidden;
  background: inherit;
}

@media (min-width: 901px) {
  .exp-sticky-viewport {
    position: sticky;
    top: 0;
  }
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
  top: clamp(5.5rem, 10vh, 7.5rem);
  left: 0;
  right: 0;
  text-align: center;
  font-family: Georgia, 'Times New Roman', serif;
  font-size: clamp(3rem, 5vw, 4.5rem);
  font-weight: 700;
  color: #8D363A;
  margin: 0;
  z-index: 10;
  pointer-events: none;
}

/* ══════════════════════════════════════════════════════════════════
   TIMELINE RAIL — frozen, center of sticky viewport.
   Active dot's top is driven by JS computed (dotTopVh).
══════════════════════════════════════════════════════════════════ */
.timeline-rail {
  display: none;  /* hidden on mobile */
}

@media (min-width: 901px) {
  .timeline-rail {
    display: block;
    position: absolute;
    left: 50%;
    top: 0;
    bottom: 0;
    width: 0;         /* zero-width — children use absolute positioning */
    z-index: 5;
    pointer-events: none;
  }

  .timeline-line {
    position: absolute;
    left: 0;
    top: 32vh;
    bottom: 24vh;
    width: 2px;
    transform: translateX(-50%);
    background: linear-gradient(
      to bottom,
      transparent 0%,
      #FFB399 5%,
      #FFB399 95%,
      transparent 100%
    );
    opacity: 0.9;
  }

  /* Pulsing active dot — JS sets top:XX vh  */
  .tl-active-dot {
    position: absolute;
    left: 0;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #D62828;
    border: 2.5px solid #FFF0BE;
    /* center horizontally on the line */
    transform: translate(-50%, -50%);
    z-index: 6;
    /* Smooth top transition so dot glides rather than jumps */
    transition: top 0.08s linear;
    /* Pulsing ring */
    animation: dot-pulse 1.6s ease-out infinite;
  }

  @keyframes dot-pulse {
    0%   { box-shadow: 0 0 0 0   rgba(214, 40, 40, 0.6); }
    65%  { box-shadow: 0 0 0 12px rgba(214, 40, 40, 0);  }
    100% { box-shadow: 0 0 0 0   rgba(214, 40, 40, 0);  }
  }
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
  height: 100vh;
  display: flex;
  align-items: center;
  box-sizing: border-box;
  /* Top padding so content sits below the frozen "Experience" title */
  padding-top: clamp(12rem, 20vh, 16rem);
  padding-bottom: clamp(2rem, 4vh, 4rem);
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
  font-size: clamp(1.75rem, 2.8vw, 2.4rem);
  font-weight: 700;
  color: #8D363A;
  margin: 0 0 0.75rem;
  line-height: 1.15;
}

.exp-meta {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: #FF9A86;
  font-size: 0.95rem;
  font-weight: 500;
  margin-bottom: 1rem;
  font-family: 'Inter', system-ui, sans-serif;
}

.calendar-icon { flex-shrink: 0; opacity: 0.85; }
.exp-date      { letter-spacing: 0.02em; }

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
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%) rotate(var(--frame-rotation, 0deg));
}

.exp-image-frame:hover {
  transform: translate(-50%, -50%) rotate(var(--frame-rotation, 0deg)) scale(1.02);
  box-shadow:
    0 24px 48px rgba(61, 40, 34, 0.16),
    0 10px 20px rgba(61, 40, 34, 0.1);
  transition: transform 0.3s ease, box-shadow 0.3s ease;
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
  .exp-sticky-viewport {
    position: relative;
    height: auto;
    overflow: visible;
  }

  .experience-title {
    position: relative;
    top: auto;
    padding: clamp(3rem, 6vh, 5rem) 1rem 2rem;
  }

  .exp-cards-viewport {
    position: relative;
    overflow: visible;
  }

  .exp-card {
    position: relative;
    height: auto;
    min-height: 100svh;
    justify-content: center;
    gap: 2rem;
  }

  .exp-card.layout-text-left,
  .exp-card.layout-img-left {
    flex-direction: column;
  }

  .exp-text,
  .exp-image-wrapper {
    width: 100%;
  }

  .exp-image-frame {
    max-width: 100%;
  }

  .decor-syringe,
  .decor-heartbeat { opacity: 0.4; }
}

@media (max-width: 480px) {
  .exp-item-title  { font-size: clamp(1.4rem, 6vw, 2rem); }
  .exp-description { font-size: 0.95rem; }
}

/* Active selection */
.is-selected {
  z-index: 999 !important;
}
</style>
