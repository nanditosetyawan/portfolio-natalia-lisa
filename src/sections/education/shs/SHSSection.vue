<script setup lang="ts">
import { computed } from 'vue'
import { Calendar, Sparkles } from 'lucide-vue-next'
import PhotoArea from '../../../components/PhotoArea.vue'
import { usePhotoAreaImagesStore } from '../../../stores/photoAreaImages'
import { useSiteStore } from '../../../stores/site'
import { useEditorStore } from '../../../stores/editor'
import { useSnapshotDomReapply } from '../../../editor/propertyRuntime'
import { resolveGuestViewportUnits, useInjectedTouchDesktopMode } from '../../../composables/useTouchDesktopMode'

const site = useSiteStore()
const editorStore = useEditorStore()
useSnapshotDomReapply()
const isTouchDesktopMode = useInjectedTouchDesktopMode()
const unit = (value: string | undefined) => resolveGuestViewportUnits(value, isTouchDesktopMode.value)
const photoAreaImages = usePhotoAreaImagesStore()
const entries = computed(() => site.shsEntries)
const vConfig = computed(() => site.current.visual.shs)
const selectedFrameId = computed(() => {
  const id = editorStore.selectedObjectId
  return entries.value.some((item) => item.frameIds.back === id || item.frameIds.front === id) ? id : ''
})
</script>

<template>
  <section
    v-for="item in entries"
    :id="item.order === 0 ? 'shs-section' : undefined"
    :key="item.id"
    data-entity-id="shs-section-bg"
    data-editor-section-id="shs"
    class="shs-section"
    :class="{ 'is-touch-desktop': isTouchDesktopMode }"
    :style="{
      backgroundColor: vConfig.section.backgroundColor,
      minHeight: unit(vConfig.section.minHeight),
      zIndex: vConfig.section.zIndex
    }"
  >
    <div class="shs-container">
      <!-- Dot grid top-left -->
      <div class="shs-dot-grid dots-tl" aria-hidden="true" :style="{
        width: `${vConfig.dotGrid.width}`,
        height: `${vConfig.dotGrid.height}`,
        opacity: vConfig.dotGrid.opacity,
        top: vConfig.dotGridTopLeft.top,
        left: vConfig.dotGridTopLeft.left
      }"></div>
      <!-- Dot grid bottom-right -->
      <div class="shs-dot-grid dots-br" aria-hidden="true" :style="{
        width: `${vConfig.dotGrid.width}`,
        height: `${vConfig.dotGrid.height}`,
        opacity: vConfig.dotGrid.opacity,
        bottom: vConfig.dotGridBottomRight.bottom,
        right: vConfig.dotGridBottomRight.right
      }"></div>
      <!-- Subtle organic shape top-right -->
      <div class="shs-organic" aria-hidden="true" :style="{
        top: vConfig.organicShape.top,
        right: vConfig.organicShape.right,
        width: vConfig.organicShape.width,
        height: vConfig.organicShape.height,
        opacity: vConfig.organicShape.opacity
      }"></div>

      <!-- Left visual — polaroid frames -->
      <div class="shs-visual">
        <!-- Back frame (larger, rotated left) -->
        <div class="polaroid frame-back" :class="{ 'is-selected': selectedFrameId === item.frameIds.back }" aria-hidden="true" :data-photo-area-id="item.frameIds.back" :style="{
          backgroundColor: vConfig.frameBack.backgroundColor,
          border: vConfig.frameBack.border,
          borderRadius: vConfig.frameBack.borderRadius,
          boxShadow: vConfig.frameBack.boxShadow,
          width: vConfig.frameBack.width,
          height: vConfig.frameBack.height,
          top: vConfig.frameBack.top,
          left: vConfig.frameBack.left,
          transform: `rotate(${vConfig.frameBack.transformRotate})`,
          zIndex: vConfig.frameBack.zIndex
        }">
          <PhotoArea class="polaroid-photo" style="pointer-events: none;" :omit-editor-id="true" :frame-id="item.frameIds.back" :source="photoAreaImages.frames[item.frameIds.back]?.source || ''" :alt="`${item.school} frame back photo`" :object-position="site.current.photoAreas.find(area => area.id === item.frameIds.back)?.objectPosition || vConfig.frameBackImage.objectPosition">
            <div class="image-boundary-placeholder" :style="{
              color: vConfig.frameBackPlaceholder.color,
              opacity: vConfig.frameBackPlaceholder.opacity,
              '--placeholder-border-width': vConfig.frameBackPlaceholder.borderWidth,
              fontSize: vConfig.frameBackPlaceholder.fontSize,
              '--placeholder-label-offset': vConfig.frameBackPlaceholder.labelOffset
            }">
              <span class="boundary-label boundary-top">↑ TOP</span>
              <span class="boundary-label boundary-bottom">↓ BOTTOM</span>
              <span class="boundary-label boundary-left">← LEFT</span>
              <span class="boundary-label boundary-right">→ RIGHT</span>
              <span class="boundary-label boundary-center">PHOTO AREA</span>
            </div>
          </PhotoArea>
          <div class="polaroid-bottom"></div>
        </div>

        <!-- Front frame (smaller, rotated right) -->
        <div class="polaroid frame-front" :class="{ 'is-selected': selectedFrameId === item.frameIds.front }" :data-photo-area-id="item.frameIds.front" :style="{
          backgroundColor: vConfig.frameFront.backgroundColor,
          border: vConfig.frameFront.border,
          borderRadius: vConfig.frameFront.borderRadius,
          boxShadow: vConfig.frameFront.boxShadow,
          width: vConfig.frameFront.width,
          height: vConfig.frameFront.height,
          bottom: vConfig.frameFront.bottom,
          right: vConfig.frameFront.right,
          transform: `rotate(${vConfig.frameFront.transformRotate})`,
          zIndex: vConfig.frameFront.zIndex
        }">
          <PhotoArea class="polaroid-photo" style="pointer-events: none;" :omit-editor-id="true" :frame-id="item.frameIds.front" :source="photoAreaImages.frames[item.frameIds.front]?.source || ''" :alt="`${item.school} frame front photo`" :object-position="site.current.photoAreas.find(area => area.id === item.frameIds.front)?.objectPosition || vConfig.frameFrontImage.objectPosition">
            <div class="image-boundary-placeholder" :style="{
              color: vConfig.frameFrontPlaceholder.color,
              opacity: vConfig.frameFrontPlaceholder.opacity,
              '--placeholder-border-width': vConfig.frameFrontPlaceholder.borderWidth,
              fontSize: vConfig.frameFrontPlaceholder.fontSize,
              '--placeholder-label-offset': vConfig.frameFrontPlaceholder.labelOffset
            }">
              <span class="boundary-label boundary-top">↑ TOP</span>
              <span class="boundary-label boundary-bottom">↓ BOTTOM</span>
              <span class="boundary-label boundary-left">← LEFT</span>
              <span class="boundary-label boundary-right">→ RIGHT</span>
              <span class="boundary-label boundary-center">PHOTO AREA</span>
            </div>
          </PhotoArea>
          <div class="polaroid-bottom"></div>
        </div>
      </div>

      <!-- Decorative large SHS badge (top-left, independently editable) -->
      <div
        v-if="item.order === 0"
        class="shs-deco-text"
        data-entity-id="shs-deco-badge"
        :style="{
          top: vConfig.decoText.top,
          left: vConfig.decoText.left,
          rotate: vConfig.decoText.transformRotate,
          color: vConfig.decoText.color,
          fontSize: unit(vConfig.decoText.fontSize),
          fontWeight: vConfig.decoText.fontWeight,
          fontFamily: vConfig.decoText.fontFamily
        }"
      >
        <span>S</span><span>H</span><span>S</span>
        <div class="deco-sparkles" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
      </div>

      <!-- Sparkles upper-right -->
        <div class="shs-sparkles" aria-hidden="true" :style="{
          top: vConfig.sparkles.top,
          right: vConfig.sparkles.right,
          color: vConfig.sparkles.color
        }">
          <Sparkles :size="16" :stroke-width="1.5" />
          <Sparkles :size="12" :stroke-width="1.5" />
        </div>

<!-- Right content — info block (group for drag, independently styled children) -->
        <div class="shs-content" :data-entity-id="item.id">
          <span
            class="shs-label"
            :data-entity-id="`${item.id}-label`"
            :style="{
              color: vConfig.label.color,
              fontSize: vConfig.label.fontSize,
              fontWeight: vConfig.label.fontWeight,
              letterSpacing: vConfig.label.letterSpacing,
              fontFamily: vConfig.label.fontFamily,
              marginBottom: vConfig.label.marginBottom
            }"
          >{{ item.label }}</span>
          <h2
            class="shs-school"
            :data-entity-id="`${item.id}-school`"
            :style="{
              color: vConfig.school.color,
              fontSize: unit(vConfig.school.fontSize),
              fontWeight: vConfig.school.fontWeight,
              lineHeight: vConfig.school.lineHeight,
              letterSpacing: vConfig.school.letterSpacing,
              fontFamily: vConfig.school.fontFamily
            }"
          >{{ item.school }}</h2>

          <div
            class="shs-calendar"
            :data-entity-id="`${item.id}-period`"
            :style="{
              color: vConfig.calendar.color,
              fontSize: vConfig.calendar.fontSize,
              fontWeight: vConfig.calendar.fontWeight,
              fontFamily: vConfig.calendar.fontFamily ?? (vConfig.calendar as { family?: string }).family,
              gap: vConfig.calendar.gap,
              marginBottom: vConfig.calendar.marginBottom
            }"
          >
            <Calendar class="shs-calendar-icon" :stroke-width="1.8" />
            <!-- shortcut: fallback .family untuk snapshot lama, hapus setelah semua revisi terbit ulang -->
            <span class="shs-calendar-text">{{ item.period }}</span>
          </div>

          <div class="shs-separator" aria-hidden="true">
            <span class="sep-line"></span>
            <span class="sep-dot"></span>
            <span class="sep-line"></span>
          </div>

          <p
            class="shs-desc"
            :data-entity-id="`${item.id}-description`"
            :style="{
              color: vConfig.description.color,
              fontSize: vConfig.description.fontSize,
              fontWeight: vConfig.description.fontWeight,
              lineHeight: vConfig.description.lineHeight,
              fontFamily: vConfig.description.fontFamily
            }"
          >
            {{ item.description }}
          </p>
        </div>
      </div>
  </section>
</template>

<style scoped>
.shs-section {
  position: relative;
  overflow: clip;
  isolation: isolate;
  padding-bottom: 200px;
}

.shs-container {
  position: relative;
  margin: 0 auto;
  display: flex;
  align-items: center;
  min-height: var(--guest-vh, 100vh);
}

/* ===== Dot grids ===== */
.shs-dot-grid {
  position: absolute;
  z-index: 1;
}

.dots-tl {
  top: 0;
  left: 0;
}

.dots-br {
  bottom: 0;
  right: 0;
}

/* Subtle organic shape top-right */
.shs-organic {
  position: absolute;
  z-index: 0;
}

/* ===== Left visual — polaroid frames ===== */
.shs-visual {
  flex: 1 1 55%;
  position: relative;
  height: 580px;
}

.polaroid {
  position: absolute;
  overflow: visible;
}

.polaroid-photo {
  border-radius: 2px;
  overflow: hidden;
}

.polaroid-photo img {
  display: block;
}

.image-boundary-placeholder {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border: var(--placeholder-border-width, 2px) dashed var(--placeholder-color, #8D363A);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  opacity: var(--placeholder-opacity, 0.5);
  overflow: hidden;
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

.polaroid-bottom {
  height: 40px;
}

.tape {
  position: absolute;
  box-shadow: 0 1px 2px rgba(61, 40, 34, 0.12);
  z-index: 9;
}

.tape-tl {
}

.tape-br {
}

/* Back frame — larger, behind */
.frame-back {
  padding: 12px 12px 0;
  display: flex;
  flex-direction: column;
}

.frame-back .polaroid-photo {
  flex: 1;
}

/* Front frame — smaller, in front */
.frame-front {
  padding: 12px 12px 0;
  display: flex;
  flex-direction: column;
}

.frame-front .polaroid-photo {
  flex: 1;
}

/* ===== Decorative large SHS text ===== */
.shs-deco-text {
  position: absolute;
  z-index: 6;
  display: flex;
  align-items: flex-start;
  gap: 0;
  line-height: 0.85;
  text-shadow: 2px 2px 0 rgba(141, 54, 58, 0.15);
  white-space: nowrap;
  user-select: none;
  transition: color 0.2s ease;
}

.shs-deco-text span {
  display: inline-block;
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  font-weight: inherit;
  font-style: inherit;
  letter-spacing: inherit;
  text-shadow: inherit;
}

.deco-sparkles {
  display: flex;
  gap: 0.04em;
  margin-left: 0.07em;
  margin-top: 0.03em;
  pointer-events: none;
}

.deco-sparkles span {
  display: inline-block;
  width: 0.05em;
  height: 0.18em;
  background: currentColor;
  border-radius: 1px;
}

.deco-sparkles span:nth-child(1) {
  transform: rotate(-20deg);
  height: 0.14em;
}

.deco-sparkles span:nth-child(2) {
  transform: rotate(0deg);
  height: 0.21em;
}

.deco-sparkles span:nth-child(3) {
  transform: rotate(15deg);
  height: 0.12em;
}

/* Sparkles upper-right */
.shs-sparkles {
  position: absolute;
  z-index: 2;
  display: flex;
  gap: 0.75rem;
}

/* Curved arrow — right side */
.shs-arrow {
  position: absolute;
  z-index: 4;
}

/* ===== Right content — info block ===== */
.shs-content {
  flex: 1 1 40%;
  z-index: 3;
  position: relative;
  left: -2.5rem;
}

.shs-label {
  display: block;
}

.shs-school {
  margin: 0 0 1rem;
}

.shs-calendar {
  display: inline-flex;
  align-items: center;
  font-family: 'Inter', system-ui, sans-serif;
}

.shs-calendar-icon {
  width: 1.25em;
  height: 1.25em;
  flex-shrink: 0;
  color: currentColor;
}

.shs-calendar-text {
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  font-weight: inherit;
  font-style: inherit;
  letter-spacing: inherit;
  text-shadow: inherit;
}

.shs-separator {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 1.25rem;
}

.sep-line {
  flex: 1;
  height: 1.5px;
  background: rgba(141, 54, 58, 0.25);
  max-width: 40px;
}

.sep-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #8D363A;
  opacity: 0.5;
}

.shs-desc {
  max-width: 32rem;
  margin: 0;
}

@media (max-width: 767px) {
  .shs-section:not(.is-touch-desktop) {
    min-height: auto !important;
    padding:
      clamp(3.5rem, 9vw, 5rem)
      max(1.25rem, env(safe-area-inset-right))
      clamp(4rem, 10vw, 5.5rem)
      max(1.25rem, env(safe-area-inset-left)) !important;
  }

  .shs-section:not(.is-touch-desktop) .shs-container {
    flex-direction: column-reverse;
    align-items: stretch;
    min-height: auto !important;
    padding: 0 !important;
    gap: 2rem !important;
  }

  .shs-section:not(.is-touch-desktop) .shs-deco-text {
    top: 0 !important;
    left: auto !important;
    right: 0 !important;
    font-size: clamp(1.3rem, 6.2vw, 2rem) !important;
    opacity: 0.42;
  }

  .shs-section:not(.is-touch-desktop) .shs-content {
    flex: none !important;
    width: 100%;
    left: 0 !important;
  }

  .shs-section:not(.is-touch-desktop) .shs-school {
    font-size: clamp(1.7rem, 8.2vw, 2.5rem) !important;
    overflow-wrap: anywhere;
  }

  .shs-section:not(.is-touch-desktop) .shs-visual {
    flex: none !important;
    width: 100%;
    height: clamp(280px, 84vw, 390px) !important;
    max-width: 100%;
  }

  .shs-section:not(.is-touch-desktop) .frame-back {
    width: min(68%, 235px) !important;
    height: auto !important;
    aspect-ratio: 310 / 350;
    top: 2% !important;
    left: 2% !important;
  }

  .shs-section:not(.is-touch-desktop) .frame-front {
    width: min(58%, 195px) !important;
    height: auto !important;
    aspect-ratio: 250 / 290;
    bottom: 2% !important;
    right: 2% !important;
  }
}
</style>
