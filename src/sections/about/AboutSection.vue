<script setup lang="ts">
import { computed, onBeforeUnmount, ref, type ComponentPublicInstance } from 'vue'
import { ArrowDown, ArrowRight, Sparkle } from 'lucide-vue-next'
import PhotoArea from '../../components/PhotoArea.vue'
import { usePhotoAreaImagesStore } from '../../stores/photoAreaImages'
import { useSiteStore } from '../../stores/site'
import { useEditorStore } from '../../stores/editor'
import { useSnapshotDomReapply } from '../../editor/propertyRuntime'
import { resolveGuestViewportUnits, useInjectedTouchDesktopMode } from '../../composables/useTouchDesktopMode'

const site = useSiteStore()
const editorStore = useEditorStore()
useSnapshotDomReapply()
const isTouchDesktopMode = useInjectedTouchDesktopMode()
const unit = (value: string | undefined) => resolveGuestViewportUnits(value, isTouchDesktopMode.value)
const selectedFrameId = computed(() => (
  editorStore.selectedObjectId === 'about-frame-main' || editorStore.selectedObjectId === 'about-frame-back-2'
    ? editorStore.selectedObjectId
    : ''
))
const photoAreaImages = usePhotoAreaImagesStore()
const about = computed(() => site.current.content.about)
const vConfig = computed(() => site.current.visual.about)
const paragraphs = computed(() => site.aboutParagraphs)
const foregroundSource = computed(() => site.mediaSourceForUsage('about-foreground-portrait'))
const containerMinHeight = computed(() => unit(vConfig.value.container.minHeight || 'calc(100vh - 13.5rem)'))
const photoAreaObjectPosition = (id: string, fallback: string) => site.current.photoAreas.find((area) => area.id === id)?.objectPosition ?? fallback

// Keep Paragraph 2 left accent bar height smoothly synced as text wraps taller/shorter.
const p2BarHeight = ref<string>('100%')
let p2ResizeObserver: ResizeObserver | null = null
let observedP2El: HTMLElement | null = null

function setP2ParagraphEl(candidate: Element | ComponentPublicInstance | null): void {
  const el = candidate instanceof HTMLElement ? candidate : null
  if (el === observedP2El) return
  p2ResizeObserver?.disconnect()
  p2ResizeObserver = null
  observedP2El = el
  if (!el || typeof ResizeObserver === 'undefined') {
    p2BarHeight.value = '100%'
    return
  }
  const syncHeight = () => {
    const measured = Math.round(el.offsetHeight)
    if (measured > 0) p2BarHeight.value = `${measured}px`
  }
  syncHeight()
  p2ResizeObserver = new ResizeObserver(syncHeight)
  p2ResizeObserver.observe(el)
}

onBeforeUnmount(() => {
  p2ResizeObserver?.disconnect()
  p2ResizeObserver = null
  observedP2El = null
})
</script>

<template>
  <section
    id="about"
    data-editor-section-id="about"
    data-entity-id="about-section-bg"
    class="about-section"
    :class="{ 'is-touch-desktop': isTouchDesktopMode }"
    :style="{
      backgroundColor: vConfig.section.backgroundColor,
      minHeight: unit(vConfig.section.minHeight)
    }"
  >
    <!-- Subtle edge/background decoration -->
    <div class="bg-decor" aria-hidden="true">
      <div class="bg-ring ring-1" :style="{
        width: vConfig.bgRing1.width,
        height: vConfig.bgRing1.height,
        top: vConfig.bgRing1.top,
        left: vConfig.bgRing1.left
      }"></div>
      <div class="bg-ring ring-2" :style="{
        width: vConfig.bgRing2.width,
        height: vConfig.bgRing2.height,
        bottom: vConfig.bgRing2.bottom,
        right: vConfig.bgRing2.right,
        boxShadow: vConfig.bgRing2.boxShadow
      }"></div>
      <div class="bg-grid grid-area"></div>
    </div>

    <div
      class="about-container"
      :style="{
        maxWidth: vConfig.container.maxWidth
      }"
    >
      <!-- Left content column -->
      <div
        class="about-content"
      >
        <h2
          class="about-title"
          :data-entity-id="about.id"
          :style="{
            color: vConfig.title.color,
            fontSize: unit(vConfig.title.fontSize),
            fontWeight: vConfig.title.fontWeight,
            lineHeight: vConfig.title.lineHeight,
            fontFamily: vConfig.title.fontFamily
          }"
        >
          {{ about.title }}
        </h2>

        <!-- Curved decorative lines under title -->
        <div class="title-swooshes" aria-hidden="true">
          <svg class="swoosh swoosh-1" viewBox="0 0 120 24" width="120" height="24" fill="none" :stroke="vConfig.titleSwooshes.color" :stroke-width="vConfig.titleSwooshes.strokeWidth"><path d="M2 22 Q 60 -8 118 22"/></svg>
          <svg class="swoosh swoosh-2" viewBox="0 0 96 20" width="96" height="20" fill="none" :stroke="vConfig.titleSwooshes.color" :stroke-width="vConfig.titleSwooshes.strokeWidth"><path d="M2 18 Q 48 -6 94 18"/></svg>
          <svg class="swoosh swoosh-3" viewBox="0 0 72 16" width="72" height="16" fill="none" :stroke="vConfig.titleSwooshes.color" :stroke-width="vConfig.titleSwooshes.strokeWidth"><path d="M2 14 Q 36 -4 70 14"/></svg>
        </div>

        <template v-for="paragraph in paragraphs" :key="paragraph.id">
          <div v-if="paragraph.order === 1" class="about-p2-wrap">
            <div
              class="about-p2-accent-bar"
              data-entity-id="about-p2-accent-bar"
              aria-hidden="true"
              :style="{ height: p2BarHeight }"
            ></div>
            <p
              :ref="setP2ParagraphEl"
              class="about-paragraph p2"
              :data-entity-id="paragraph.id"
              :style="{
                color: vConfig.paragraph.color,
                fontSize: vConfig.paragraph.fontSize,
                fontWeight: vConfig.paragraph.fontWeight,
                lineHeight: vConfig.paragraph.lineHeight,
                maxWidth: vConfig.paragraph.maxWidth,
                fontFamily: vConfig.paragraph.fontFamily
              }"
            >
              {{ paragraph.body }}
            </p>
          </div>
          <p
            v-else
            class="about-paragraph"
            :class="`p${paragraph.order + 1}`"
            :data-entity-id="paragraph.id"
            :style="{
              color: vConfig.paragraph.color,
              fontSize: vConfig.paragraph.fontSize,
              fontWeight: vConfig.paragraph.fontWeight,
              lineHeight: vConfig.paragraph.lineHeight,
              maxWidth: vConfig.paragraph.maxWidth,
              fontFamily: vConfig.paragraph.fontFamily
            }"
          >
            {{ paragraph.body }}
          </p>
        </template>

        <a
          :href="`#${about.cta.targetSectionId}`"
          :data-entity-id="about.cta.id"
          class="learn-more-btn"
          :style="{
            backgroundColor: vConfig.button.backgroundColor,
            color: vConfig.button.color,
            fontSize: vConfig.button.fontSize,
            fontWeight: vConfig.button.fontWeight
          }"
        >
          <span>{{ about.cta.text }}</span>
          <ArrowRight :size="16" :stroke-width="2.5" />
        </a>
      </div>

      <!-- Right visual column -->
      <div
        class="about-visual"
      >
        <div
            class="polaroid frame-back-2"
            :class="{ 'is-selected': selectedFrameId === 'about-frame-back-2' }"
            aria-hidden="true"
            data-photo-area-id="about-frame-back-2"
            :style="{
              backgroundColor: vConfig.frameBack2.backgroundColor,
              border: vConfig.frameBack2.border,
              borderRadius: vConfig.frameBack2.borderRadius,
              boxShadow: vConfig.frameBack2.boxShadow,
              transform: 'rotate(' + vConfig.frameBack2.transformRotate + ')',
              zIndex: vConfig.frameBack2.zIndex
            }"
          >
          <PhotoArea class="polaroid-photo" style="pointer-events: none;" :omit-editor-id="true" frame-id="about-frame-back-2" :source="photoAreaImages.frames['about-frame-back-2'].source" alt="About back 2 photo" :object-fit="(vConfig.frameBack2Image.objectFit as 'scale-down' | 'cover' | 'contain')" :object-position="photoAreaObjectPosition('about-frame-back-2', vConfig.frameBack2Image.objectPosition)">
            <div class="image-boundary-placeholder" :style="{
              color: vConfig.frameBack2Placeholder.color,
              opacity: vConfig.frameBack2Placeholder.opacity,
              '--placeholder-border-width': vConfig.frameBack2Placeholder.borderWidth,
              fontSize: vConfig.frameBack2Placeholder.fontSize,
              '--placeholder-label-offset': vConfig.frameBack2Placeholder.labelOffset
            }">
              <span class="boundary-label boundary-top">↑ TOP</span>
              <span class="boundary-label boundary-bottom">↓ BOTTOM</span>
              <span class="boundary-label boundary-left">← LEFT</span>
              <span class="boundary-label boundary-right">→ RIGHT</span>
              <span class="boundary-label boundary-center">PHOTO AREA</span>
            </div>
          </PhotoArea>
          <div class="polaroid-caption"></div>
        </div>
        <div
          class="polaroid frame-main"
          :class="{ 'is-selected': selectedFrameId === 'about-frame-main' }"
          data-photo-area-id="about-frame-main"
          :style="{
            backgroundColor: vConfig.frameMain.backgroundColor,
            border: vConfig.frameMain.border,
            borderRadius: vConfig.frameMain.borderRadius,
            boxShadow: vConfig.frameMain.boxShadow,
            transform: 'rotate(' + vConfig.frameMain.transformRotate + ')',
            zIndex: vConfig.frameMain.zIndex
          }"
        >
          <PhotoArea class="polaroid-photo" style="pointer-events: none;" :omit-editor-id="true" frame-id="about-frame-main" :source="photoAreaImages.frames['about-frame-main'].source" alt="About main photo" :object-fit="(vConfig.frameMainImage.objectFit as 'scale-down' | 'cover' | 'contain')" :object-position="photoAreaObjectPosition('about-frame-main', vConfig.frameMainImage.objectPosition)">
            <div class="image-boundary-placeholder" :style="{
              color: vConfig.frameMainPlaceholder.color,
              opacity: vConfig.frameMainPlaceholder.opacity,
              '--placeholder-border-width': vConfig.frameMainPlaceholder.borderWidth,
              fontSize: vConfig.frameMainPlaceholder.fontSize,
              '--placeholder-label-offset': vConfig.frameMainPlaceholder.labelOffset
            }">
              <span class="boundary-label boundary-top">↑ TOP</span>
              <span class="boundary-label boundary-bottom">↓ BOTTOM</span>
              <span class="boundary-label boundary-left">← LEFT</span>
              <span class="boundary-label boundary-right">→ RIGHT</span>
              <span class="boundary-label boundary-center">PHOTO AREA</span>
            </div>
          </PhotoArea>
          <div class="polaroid-caption"></div>
          <div
            class="tape tape-top"
            aria-hidden="true"
            :style="{
              width: vConfig.tape.width,
              height: vConfig.tape.height,
              top: vConfig.tape.top,
              left: vConfig.tape.left,
              transform: vConfig.tape.rotation + ' translateX(-50%)',
              background: vConfig.tape.color,
              opacity: vConfig.tape.opacity,
              boxShadow: vConfig.tape.boxShadow,
              zIndex: vConfig.tape.zIndex
            }"
          ></div>
        </div>
      </div>
    </div>

    <img
      v-if="foregroundSource"
      class="about-foreground-portrait"
      data-about-foreground="about-foreground-portrait"
      data-media-usage-id="about-foreground-portrait"
      :src="foregroundSource"
      alt="Lisa Natalia"
      width="740"
      height="1343"
      loading="lazy"
      decoding="async"
      :style="{
        zIndex: vConfig.foregroundPortrait.zIndex,
        objectPosition: site.mediaObjectPositionForUsage('about-foreground-portrait')
      }"
    />

    <!-- Foreground decorative elements -->
    <div class="front-decor" aria-hidden="true">
      <div class="decor-dots" :style="{
        top: vConfig.decorDots.top,
        right: vConfig.decorDots.right,
        width: vConfig.decorDots.width,
        height: vConfig.decorDots.height,
        opacity: vConfig.decorDots.opacity
      }"></div>
      <div class="decor-sparkle sp-1" :style="{
        top: vConfig.decorSparkle1.top,
        left: vConfig.decorSparkle1.left,
        color: vConfig.decorSparkle1.color,
        opacity: vConfig.decorSparkle1.opacity
      }">
        <Sparkle :size="22" :stroke-width="1.5" />
      </div>
      <div class="decor-sparkle sp-2" :style="{
        bottom: vConfig.decorSparkle2.bottom,
        right: vConfig.decorSparkle2.right,
        color: vConfig.decorSparkle2.color,
        opacity: vConfig.decorSparkle2.opacity
      }">
        <Sparkle :size="14" :stroke-width="1.5" />
      </div>
      <div class="decor-arrow" :style="{
        top: vConfig.decorArrow.top,
        right: vConfig.decorArrow.right,
        color: vConfig.decorArrow.color,
        opacity: vConfig.decorArrow.opacity
      }">
        <svg viewBox="0 0 64 64" width="64" height="64" fill="none" :stroke="vConfig.decorArrow.color" :stroke-width="vConfig.decorArrow.strokeWidth" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 50 Q 12 22 42 20"/>
          <path d="M42 20 L 34 11 M42 20 L 33 27"/>
        </svg>
      </div>
      <div class="decor-plant" :style="{
        left: vConfig.decorPlant.left,
        bottom: vConfig.decorPlant.bottom,
        color: vConfig.decorPlant.color,
        opacity: vConfig.decorPlant.opacity
      }">
        <svg viewBox="0 0 80 90" width="80" height="90" fill="none" :stroke="vConfig.decorPlant.color" :stroke-width="vConfig.decorPlant.strokeWidth" stroke-linecap="round">
          <path d="M40 90 C 40 60 40 34 40 12"/>
          <path d="M40 72 C 26 68 16 55 18 44"/>
          <ellipse cx="21" cy="43" rx="11" ry="5.5" fill="currentColor" opacity="0.5" transform="rotate(-38 21 43)"/>
          <path d="M40 55 C 54 51 63 38 61 27"/>
          <ellipse cx="59" cy="27" rx="11" ry="5.5" fill="currentColor" opacity="0.5" transform="rotate(38 59 27)"/>
          <path d="M40 36 C 28 32 22 21 25 12"/>
          <ellipse cx="27" cy="12" rx="9" ry="4.5" fill="currentColor" opacity="0.6" transform="rotate(-45 27 12)"/>
        </svg>
      </div>
    </div>

    <!-- Scroll arrow -->
    <a href="#education"
      class="about-scroll-arrow"
      aria-label="Scroll to Education section"
      :style="{
        bottom: vConfig.scrollArrow.bottom,
        color: vConfig.scrollArrow.color,
        border: vConfig.scrollArrow.border,
        width: vConfig.scrollArrow.width,
        height: vConfig.scrollArrow.height
      }">
      <ArrowDown :size="20" :stroke-width="2" />
    </a>

    <!-- Torn paper bottom edge (fixed color-only accent) -->
    <div class="about-torn-edge" data-entity-id="about-torn-edge" aria-hidden="true"></div>
  </section>
</template>

<style scoped>
.about-section {
  position: relative;
  background: #FFF0BE;
  min-height: var(--guest-vh, 100vh);
  padding: v-bind('vConfig.section.padding');
  overflow: hidden;
  isolation: isolate;
}

/* ===== Torn paper bottom edge ===== */
.about-torn-edge {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 48px;
  background-color: #FFFDF3;
  z-index: 7;
  pointer-events: none;
  transition: background-color 0.2s ease;
  clip-path: polygon(
    0 100%, 0 62%, 2% 38%, 4% 62%, 7% 26%, 10% 56%, 13% 22%, 16% 52%,
    20% 30%, 23% 58%, 27% 24%, 30% 54%, 33% 28%, 36% 60%, 40% 26%, 43% 56%,
    46% 30%, 50% 62%, 53% 28%, 56% 55%, 60% 24%, 63% 52%, 66% 22%, 69% 56%,
    73% 30%, 76% 60%, 80% 24%, 83% 52%, 86% 28%, 89% 58%, 93% 22%, 96% 50%,
    98% 32%, 100% 56%, 100% 100%
  );
  filter: drop-shadow(0 3px 3px rgba(141, 54, 58, 0.08));
}

:global([data-editor-mode="true"] .about-section .about-torn-edge) {
  pointer-events: auto;
  cursor: pointer;
}

/* ===== Subtle background decoration ===== */
.bg-decor {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
}

.bg-ring {
  position: absolute;
  border-radius: 50%;
  background: transparent;
  box-shadow: inset 0 0 0 1.5px rgba(220, 190, 170, 0.18);
  border: none;
}

.ring-1 {
  width: 260px;
  height: 260px;
  top: -70px;
  left: -70px;
}

.ring-2 {
  width: 320px;
  height: 320px;
  bottom: 10%;
  right: -110px;
  box-shadow: inset 0 0 0 1.5px rgba(220, 190, 170, 0.14);
}

/* ===== Container / two column layout ===== */
.about-container {
  position: relative;
  max-width: 1400px;
  margin: 0 auto;
  display: flex;
  gap: v-bind("vConfig.container.gap || '3.5rem'");
  min-height: v-bind(containerMinHeight);
  align-items: center;
}

/* ===== Left content ===== */
.about-content {
  flex: 1 1 v-bind('vConfig.content.flexBasis');
  padding-top: v-bind('vConfig.content.paddingTop');
}

.about-title {
  color: #8D363A;
  font-size: clamp(3.5rem, calc(6 * var(--guest-vw-unit, 1vw)), 5.5rem);
  font-weight: 700;
  line-height: 1.02;
  letter-spacing: -0.01em;
  margin: 0;
  font-family: Georgia, 'Times New Roman', serif;
}

.title-swooshes {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  margin: 0.75rem 0 2rem;
  margin-left: 0.5rem;
}

.swoosh-2 {
  margin-top: 2px;
  margin-left: 10px;
}

.swoosh-3 {
  margin-top: 2px;
  margin-left: 22px;
}

.about-paragraph {
  color: #3A3030;
  font-size: 1.02rem;
  font-weight: 400;
  line-height: 1.75;
  max-width: 34rem;
  font-family: 'Inter', system-ui, sans-serif;
  margin: 0 0 1.1rem;
}

.about-p2-wrap {
  position: relative;
  margin: 0 0 1.75rem;
}

.about-p2-accent-bar {
  position: absolute;
  left: 0;
  top: 0;
  width: 3px;
  border-radius: 2px;
  background-color: #FF9A86;
  pointer-events: none;
  transition: height 0.26s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.2s ease;
}

:global([data-editor-mode="true"] .about-section .about-p2-accent-bar) {
  pointer-events: auto;
  cursor: pointer;
}

:global([data-editor-mode="true"] .about-section .about-p2-accent-bar::after) {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: -5px;
  width: 14px;
}

.p2 {
  border-left: none;
  padding-left: 1rem;
  margin: 0;
}

.learn-more-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  text-shadow: none;
  gap: 0.6rem;
  background: #FF9A86;
  color: #FFFFFF;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 0.9rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  padding: 0.85rem 1.75rem;
  border-radius: 999px;
  text-decoration: none;
  margin-top: 0.75rem;
  transition: transform 0.2s ease, background 0.2s ease, box-shadow 0.2s ease;
}

.learn-more-btn:hover {
  transform: translateY(-2px);
  background: #D62828;
  box-shadow: 0 10px 20px rgba(214, 40, 40, 0.22);
}

/* ===== Right visual column ===== */
.about-visual {
  flex: 1 1 v-bind('vConfig.visual.flexBasis');
  position: relative;
  height: v-bind('vConfig.visual.height');
}

/* Polaroid base */
.polaroid {
  position: absolute;
  padding: 12px 12px 0;
  display: flex;
  flex-direction: column;
}

.polaroid-photo {
  flex: 1;
  border-radius: 2px;
  overflow: hidden;
  width: 100%;
  height: 100%;
}

.polaroid-caption {
  height: 38px;
}

/* Image boundary placeholder (shown when frame has no image source) */
.image-boundary-placeholder {
  width: 100%;
  height: 100%;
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
  font-size: var(--placeholder-font-size, 0.65rem);
  opacity: 1;
}

/* Back frame 2 - lower right */
.frame-back-2 {
  width: v-bind('vConfig.frameBack2.width');
  height: v-bind('vConfig.frameBack2.height');
  bottom: v-bind('vConfig.frameBack2.bottom');
  right: v-bind('vConfig.frameBack2.right');
}

/* Main frame - center front */
.frame-main {
  width: v-bind('vConfig.frameMain.width');
  height: v-bind('vConfig.frameMain.height');
  top: v-bind('vConfig.frameMain.top');
  left: v-bind('vConfig.frameMain.left');
}

.about-foreground-portrait {
  position: absolute;
  display: block;
  height: auto;
  max-width: none;
  object-fit: contain;
  width: v-bind('vConfig.foregroundPortrait.width');
  top: v-bind('vConfig.foregroundPortrait.top');
  right: v-bind('vConfig.foregroundPortrait.right');
}

.placeholder-main {
  background: #F4EBDC;
  border: 1.5px dashed rgba(141, 54, 58, 0.35);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.6rem;
  text-align: center;
}

.placeholder-icon {
  color: rgba(141, 54, 58, 0.45);
}

.placeholder-label {
  color: rgba(141, 54, 58, 0.55);
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  line-height: 1.5;
  font-family: 'Inter', system-ui, sans-serif;
}

/* Tape */
.tape {
  position: absolute;
  background: rgba(255, 214, 166, 0.75);
  width: 96px;
  height: 26px;
  z-index: 4;
}

.tape-top {
  top: -13px;
  left: 50%;
  transform: translateX(-50%) rotate(-4deg);
  box-shadow: inset 0 0 0 1px rgba(255, 214, 166, 0.6);
}

/* ===== Foreground decorative elements ===== */
.front-decor {
  position: absolute;
  inset: 0;
  z-index: 4;
  pointer-events: none;
  overflow: hidden;
}

.decor-dots {
  position: absolute;
  top: 3.25rem;
  right: 4.5rem;
  width: 84px;
  height: 84px;
  background-image: radial-gradient(#FF9A86 2.2px, transparent 2.2px);
  background-size: 14px 14px;
  opacity: 0.5;
}

.decor-sparkle {
  position: absolute;
  color: #FF9A86;
}

.sp-1 {
  top: 22%;
  left: 5%;
}

.sp-2 {
  bottom: 24%;
  right: 10%;
  color: #D62828;
}

.decor-arrow {
  position: absolute;
  top: 34%;
  right: 6%;
  opacity: 0.85;
}

.decor-plant {
  position: absolute;
  left: 1.5rem;
  bottom: 1.5rem;
  opacity: 0.9;
}

/* ===== Scroll arrow (circle) ===== */
.about-scroll-arrow {
  position: absolute;
  bottom: 5.25rem;
  left: 50%;
  transform: translateX(-50%);
  width: 46px;
  height: 46px;
  border-radius: 50%;
  border: 2px solid #FF9A86;
  color: #FF9A86;
  display: flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
  z-index: 8;
  animation: about-bounce 2.2s ease-in-out infinite;
  background: rgba(255, 240, 190, 0.55);
  transition: background 0.2s ease, color 0.2s ease;
}

.about-scroll-arrow:hover {
  background: #FF9A86;
  color: #FFFFFF;
}

@keyframes about-bounce {
  0%, 100% {
    transform: translateX(-50%) translateY(0);
  }
  50% {
    transform: translateX(-50%) translateY(7px);
  }
}

@media (max-width: 1100px) {
  .about-section:not(.is-touch-desktop) {
    padding-left: v-bind('vConfig.responsive.tablet.sectionPaddingLeft');
    padding-right: v-bind('vConfig.responsive.tablet.sectionPaddingRight');
  }

  .about-section:not(.is-touch-desktop) .about-container {
    gap: v-bind('vConfig.responsive.tablet.containerGap');
  }

  .about-section:not(.is-touch-desktop) .frame-back-2 {
    width: v-bind('vConfig.responsive.tablet.frameBackWidth');
    height: v-bind('vConfig.responsive.tablet.frameBackHeight');
    bottom: v-bind('vConfig.responsive.tablet.frameBackBottom');
    right: v-bind('vConfig.responsive.tablet.frameBackRight');
  }

  .about-section:not(.is-touch-desktop) .frame-main {
    width: v-bind('vConfig.responsive.tablet.frameMainWidth');
    height: v-bind('vConfig.responsive.tablet.frameMainHeight');
    top: v-bind('vConfig.responsive.tablet.frameMainTop');
    left: v-bind('vConfig.responsive.tablet.frameMainLeft');
  }

  .about-section:not(.is-touch-desktop) .about-foreground-portrait {
    width: v-bind('vConfig.responsive.tablet.portraitWidth');
    right: v-bind('vConfig.responsive.tablet.portraitRight');
  }
}

@media (max-width: 767px) {
  .about-section:not(.is-touch-desktop) {
    min-height: auto !important;
    padding: clamp(4.5rem, 10vw, 6rem) max(1.25rem, env(safe-area-inset-right)) clamp(4rem, 9vw, 5.5rem) max(1.25rem, env(safe-area-inset-left)) !important;
  }

  .about-section:not(.is-touch-desktop) .about-container {
    flex-direction: column;
    align-items: stretch;
    min-height: auto !important;
    gap: 2.25rem !important;
  }

  .about-section:not(.is-touch-desktop) .about-content {
    flex-basis: auto !important;
    padding-top: 0 !important;
    max-width: 100%;
  }

  .about-section:not(.is-touch-desktop) .about-title {
    font-size: clamp(2.25rem, 11vw, 3.6rem) !important;
    max-width: 100%;
    overflow-wrap: anywhere;
  }

  .about-section:not(.is-touch-desktop) .about-cta {
    max-width: 100%;
    min-height: 44px;
    height: auto !important;
    padding: 0.8rem 1.75rem !important;
  }

  .about-section:not(.is-touch-desktop) .about-visual {
    flex-basis: auto !important;
    width: 100%;
    height: clamp(290px, 82vw, 410px) !important;
    max-width: 100%;
  }

  .about-section:not(.is-touch-desktop) .frame-back-2 {
    width: min(76%, 270px) !important;
    height: min(78%, 270px) !important;
    top: 4%;
    right: 2%;
    bottom: auto;
  }

  .about-section:not(.is-touch-desktop) .frame-main {
    width: min(72%, 250px) !important;
    height: min(74%, 250px) !important;
    top: 12%;
    left: 2%;
    right: auto;
  }

  .about-section:not(.is-touch-desktop) .about-foreground-portrait {
    width: min(56%, 200px) !important;
    height: auto !important;
    max-height: 92%;
    top: auto;
    right: 0;
    bottom: 0;
  }
}

</style>
