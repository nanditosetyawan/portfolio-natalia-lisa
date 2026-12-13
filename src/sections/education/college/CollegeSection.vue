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
const entries = computed(() => site.collegeEntries)
const vConfig = computed(() => site.current.visual.college)
const selectedFrameId = computed(() => {
  const id = editorStore.selectedObjectId
  return entries.value.some((item) => item.frameIds.back === id || item.frameIds.front === id) ? id : ''
})
</script>

<template>
  <section
    v-for="item in entries"
    :id="item.order === 0 ? 'college-section' : undefined"
    :key="item.id"
    data-entity-id="college-section-bg"
    data-editor-section-id="college"
    class="college-section"
    :class="{ 'is-touch-desktop': isTouchDesktopMode }"
    :style="{
      backgroundColor: vConfig.section.backgroundColor,
      minHeight: unit(vConfig.section.minHeight)
    }"
  >
    <div
      v-if="item.order === 0"
      class="college-deco-text"
      data-entity-id="college-deco-badge"
      :style="{
        top: '10%',
        right: vConfig.decoText.right,
        rotate: vConfig.decoText.transformRotate,
        color: vConfig.decoText.color,
        fontSize: vConfig.decoText.fontSize,
        fontWeight: vConfig.decoText.fontWeight,
        fontFamily: vConfig.decoText.fontFamily
      }"
    >
      <span class="badge-text" data-inline-editable-text>{{ site.current.content.college.badgeText ?? 'COLLEGE' }}</span>
      <div class="deco-lines" aria-hidden="true">
        <span></span><span></span><span></span>
      </div>
    </div>

    <div
      class="college-container"
      :style="{
        maxWidth: vConfig.container.maxWidth,
        padding: vConfig.container.padding,
        gap: vConfig.container.gap
      }"
    >
      <div class="college-content"
        :data-entity-id="item.id"
        :style="{
          flexBasis: vConfig.content.flexBasis
        }"
      >
          <div class="college-sparkles" aria-hidden="true">
            <Sparkles :size="22" :stroke-width="1.5" />
            <Sparkles :size="14" :stroke-width="1.5" />
          </div>

          <span
          class="college-label"
          :data-entity-id="`${item.id}-label`"
          :style="{
            color: vConfig.label.color,
            fontSize: vConfig.label.fontSize,
            fontWeight: vConfig.label.fontWeight,
            fontFamily: vConfig.label.fontFamily,
            marginBottom: vConfig.label.marginBottom
          }"
        >
          {{ item.label }}
        </span>
          <h2
        class="college-school"
        :data-entity-id="`${item.id}-school`"
        :style="{
          color: vConfig.school.color,
          fontSize: unit(vConfig.school.fontSize),
          fontWeight: vConfig.school.fontWeight,
          fontFamily: vConfig.school.fontFamily
        }"
      >
        {{ item.school }}
      </h2>

      <div
        class="college-calendar"
        :data-entity-id="`${item.id}-period`"
        :style="{
          color: vConfig.calendar.color,
          fontSize: vConfig.calendar.fontSize,
          fontWeight: vConfig.calendar.fontWeight,
          fontFamily: vConfig.calendar.fontFamily,
          gap: vConfig.calendar.gap,
          marginBottom: vConfig.calendar.marginBottom
        }"
      >
        <Calendar class="college-calendar-icon" :stroke-width="1.8" />
        <span class="college-calendar-text">
          {{ item.period }}
        </span>
      </div>

          <p class="college-desc" :data-entity-id="`${item.id}-description`" :style="{
            color: vConfig.description.color,
            fontSize: vConfig.description.fontSize,
            fontWeight: vConfig.description.fontWeight,
            lineHeight: vConfig.description.lineHeight,
            fontFamily: vConfig.description.fontFamily
          }">
            {{ item.description }}
          </p>
      </div>

      <!-- Right visual - polaroid frames -->
<div class="college-visual" :style="{
        flexBasis: vConfig.visual.flexBasis,
        height: vConfig.visual.height
      }">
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
          <div class="tape tape-tl" aria-hidden="true" :style="{
            width: vConfig.tapeTl.width,
            height: vConfig.tapeTl.height,
            top: vConfig.tapeTl.top,
            left: vConfig.tapeTl.left,
            transform: `rotate(${vConfig.tapeTl.transformRotate})`
          }"></div>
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
    </div>
  </section>
</template>

<style scoped>
.college-section {
  position: relative;
  background: #FFF0BE;
  min-height: var(--guest-vh, 100vh);
  overflow: hidden;
  isolation: isolate;
}

.college-container {
  position: relative;
  max-width: 1400px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  min-height: var(--guest-vh, 100vh);
  padding: 6rem 5rem;
  gap: 3rem;
}

/* ===== Dot grids ===== */
.college-dot-grid {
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

/* Subtle circle */
.college-circle {
  position: absolute;
  z-index: 0;
}

/* ===== Left content ===== */
.college-content {
  flex: 1 1 40%;
  z-index: 3;
  position: relative;
}

.college-sparkles {
  display: flex;
  gap: 1rem;
  color: #FF9A86;
  margin-bottom: 0.75rem;
}

.college-label {
  display: block;
  color: #FF9A86;
  font-size: 1.15rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  font-family: 'Inter', system-ui, sans-serif;
  margin-bottom: 0.25rem;
}

.college-school {
  color: #8D363A;
  font-size: clamp(2.5rem, calc(5 * var(--guest-vw-unit, 1vw)), 4rem);
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.01em;
  margin: 0 0 1rem;
  font-family: Georgia, 'Times New Roman', serif;
}

.college-calendar {
  display: inline-flex;
  align-items: center;
  gap: 0.6rem;
  color: #FF9A86;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 1.05rem;
  font-weight: 600;
  margin-bottom: 1.25rem;
}

.college-calendar-icon {
  width: 1.25em;
  height: 1.25em;
  flex-shrink: 0;
  color: currentColor;
}

.college-calendar-text {
  color: inherit;
  font-size: 1em;
  font-weight: inherit;
  font-family: inherit;
  font-style: inherit;
  letter-spacing: inherit;
  text-shadow: inherit;
}

.college-deco-text {
  position: absolute;
  z-index: 8;
  display: inline-flex;
  flex-wrap: nowrap;
  align-items: flex-start;
  gap: 0;
  color: #FF9A86;
  font-size: 4.5rem;
  font-weight: 800;
  line-height: 0.85;
  font-family: 'Inter', system-ui, sans-serif;
  text-shadow: 2px 2px 0 rgba(141, 54, 58, 0.15);
  white-space: nowrap;
  user-select: none;
  transition: color 0.2s ease;
}

.college-deco-text > span {
  color: inherit;
  font-size: 1em;
  font-weight: inherit;
  line-height: inherit;
  font-family: inherit;
  font-style: inherit;
  letter-spacing: inherit;
  text-shadow: inherit;
}

.college-deco-text .deco-lines {
  display: flex;
  gap: 0.06em;
  margin-top: 0.06em;
  margin-left: 0.06em;
  pointer-events: none;
}

.college-deco-text .deco-lines span {
  width: 0.045em;
  height: 0.26em;
  background: currentColor;
  border-radius: 2px;
  transform: rotate(-15deg);
}

.college-deco-text .deco-lines span:nth-child(2) {
  height: 0.2em;
  transform: rotate(0deg);
}

.college-deco-text .deco-lines span:nth-child(3) {
  height: 0.14em;
  transform: rotate(15deg);
}

.college-desc {
  color: #3A3030;
  font-size: 0.98rem;
  font-weight: 400;
  line-height: 1.75;
  max-width: 32rem;
  font-family: 'Inter', system-ui, sans-serif;
  margin: 0;
}

/* ===== Right visual — polaroid frames ===== */
.college-visual {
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
  width: 80px;
  height: 24px;
  background: rgba(255, 214, 166, 0.72);
  z-index: 5;
}

.tape-tl {
  top: -12px;
  left: 10%;
  transform: rotate(-5deg);
}

.tape-br {
  bottom: 44px;
  right: 10%;
  transform: rotate(3deg);
}

/* Back frame - larger, behind */
.frame-back {
  width: 310px;
  height: 350px;
  top: 5%;
  left: 5%;
  transform: rotate(-7deg);
  z-index: 1;
  padding: 12px 12px 0;
  display: flex;
  flex-direction: column;
}

.frame-back .polaroid-photo {
  flex: 1;
}

/* Front frame - smaller, in front */
.frame-front {
  width: 250px;
  height: 290px;
  bottom: 8%;
  right: 5%;
  transform: rotate(5deg);
  z-index: 3;
  padding: 12px 12px 0;
  display: flex;
  flex-direction: column;
}

.frame-front .polaroid-photo {
  flex: 1;
}

@media (max-width: 767px) {
  .college-section:not(.is-touch-desktop) {
    min-height: auto !important;
    padding:
      clamp(3.5rem, 9vw, 5rem)
      max(1.25rem, env(safe-area-inset-right))
      clamp(3.5rem, 9vw, 5rem)
      max(1.25rem, env(safe-area-inset-left)) !important;
  }

  .college-section:not(.is-touch-desktop) .college-deco-text {
    top: 1.1rem !important;
    right: 1rem !important;
    font-size: clamp(1.25rem, 5.8vw, 1.9rem) !important;
    opacity: 0.42;
  }

  .college-section:not(.is-touch-desktop) .college-container {
    flex-direction: column;
    align-items: stretch;
    min-height: auto !important;
    padding: 0 !important;
    gap: 2rem !important;
  }

  .college-section:not(.is-touch-desktop) .college-content {
    flex: none !important;
    width: 100%;
  }

  .college-section:not(.is-touch-desktop) .college-school {
    font-size: clamp(1.7rem, 8.2vw, 2.5rem) !important;
    overflow-wrap: anywhere;
  }

  .college-section:not(.is-touch-desktop) .college-visual {
    flex: none !important;
    width: 100%;
    height: clamp(280px, 84vw, 390px) !important;
    max-width: 100%;
  }

  .college-section:not(.is-touch-desktop) .frame-back {
    width: min(68%, 235px) !important;
    height: auto !important;
    aspect-ratio: 310 / 350;
    top: 2% !important;
    left: 2% !important;
  }

  .college-section:not(.is-touch-desktop) .frame-front {
    width: min(58%, 195px) !important;
    height: auto !important;
    aspect-ratio: 250 / 290;
    bottom: 2% !important;
    right: 2% !important;
  }
}

</style>
