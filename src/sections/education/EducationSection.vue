<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown } from 'lucide-vue-next'
import { useSiteStore } from '../../stores/site'
import { useSnapshotDomReapply } from '../../editor/propertyRuntime'
import { resolveGuestViewportUnits, useInjectedTouchDesktopMode } from '../../composables/useTouchDesktopMode'

const site = useSiteStore()
useSnapshotDomReapply()
const isTouchDesktopMode = useInjectedTouchDesktopMode()
const unit = (value: string | undefined) => resolveGuestViewportUnits(value, isTouchDesktopMode.value)
const education = computed(() => site.current.content.education)
const vConfig = computed(() => site.current.visual.education)
</script>

<template>
  <section
    id="education"
    data-editor-section-id="education"
    data-entity-id="education-section-bg"
    class="education-section"
    :class="{ 'is-touch-desktop': isTouchDesktopMode }"
    :style="{
      backgroundColor: vConfig.section.backgroundColor,
      minHeight: unit(vConfig.section.minHeight),
      paddingBottom: unit(vConfig.section.paddingBottom)
    }"
  >
    <div class="education-container" :style="{
      maxWidth: vConfig.container.maxWidth,
      padding: vConfig.container.padding,
      margin: vConfig.container.margin
    }">
      <div class="edu-content"
        :style="{
          transform: `translateY(${unit(vConfig.title.transformTranslateY)})`
        }">
        <div
          class="edu-icon"
          data-entity-id="education-toga-icon"
          :style="{
            color: vConfig.icon.color,
            fontSize: `${vConfig.icon.width}px`
          }"
        >
          <svg class="edu-icon-svg" viewBox="0 0 120 100" fill="none" xmlns="http://www.w3.org/2000/svg">
            <polygon points="60,8 115,35 60,55 5,35" fill="currentColor" />
            <polygon points="60,8 115,35 60,55 5,35" fill="rgba(0,0,0,0.08)" />
            <path d="M25 42 L25 68 C25 68 42 82 60 82 C78 82 95 68 95 68 L95 42 L60 60 Z" fill="currentColor" opacity="0.85" />
            <line x1="105" y1="35" x2="105" y2="78" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
            <circle cx="105" cy="82" r="5" fill="#FF9A86" />
          </svg>
        </div>

        <h1
          class="edu-title"
          :data-entity-id="education.id"
          :style="{
            color: vConfig.title.color,
            fontSize: unit(vConfig.title.fontSize),
            fontWeight: vConfig.title.fontWeight,
            lineHeight: vConfig.title.lineHeight,
            letterSpacing: vConfig.title.letterSpacing,
            fontFamily: vConfig.title.fontFamily
          }"
        >
          {{ education.title }}
        </h1>
      </div>

      <div
        class="scroll-indicator"
        data-entity-id="education-scroll-cue"
        :style="{
           color: vConfig.scrollIndicator.color,
           gap: vConfig.scrollIndicator.gap,
           bottom: vConfig.scrollIndicator.bottom,
           transform: `translateX(-50%) translateY(${vConfig.scrollIndicator.translateY})`
         }"
      >
        <span class="scroll-text">SCROLL DOWN</span>
        <ArrowDown :stroke-width="1.5" class="scroll-arrow" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.education-section {
  position: relative;
  padding-bottom: calc(clamp(4rem, calc(10 * var(--guest-vh-unit, 1vh)), 8rem) + 200px);
  overflow: hidden;
  isolation: isolate;
}

.education-container {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.edu-content {
  position: relative;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1.5rem;
}

.edu-icon {
  position: relative;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
  transition: color 0.2s ease;
}

.edu-icon-svg {
  width: 1em;
  height: 0.836em;
  display: block;
}

.edu-title {
  position: relative;
  z-index: 2;
  width: 100%;
  font-size: clamp(5.5rem, calc(14 * var(--guest-vw-unit, 1vw)), 11rem);
  font-weight: 700;
  line-height: 1.02;
  letter-spacing: -0.01em;
  margin: 0;
  font-family: Georgia, 'Times New Roman', serif;
  text-align: center;
}

.scroll-indicator {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 0.78rem;
  font-weight: 600;
  font-style: normal;
  transition: color 0.2s ease;
}

.scroll-text {
  font-family: inherit;
  font-size: 1em;
  font-weight: inherit;
  font-style: inherit;
  color: inherit;
  letter-spacing: 0.15em;
  text-transform: uppercase;
}

.scroll-arrow {
  width: 1.6em;
  height: 1.6em;
  color: currentColor;
  animation: edu-bounce 2s ease-in-out infinite;
}

@keyframes edu-bounce {
  0%, 100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(6px);
  }
}

@media (max-width: 767px) {
  .education-section:not(.is-touch-desktop) {
    min-height: auto !important;
    padding:
      clamp(4.5rem, 12vw, 6.5rem)
      max(1.25rem, env(safe-area-inset-right))
      clamp(5rem, 13vw, 7rem)
      max(1.25rem, env(safe-area-inset-left)) !important;
  }

  .education-section:not(.is-touch-desktop) .education-container {
    padding: 0 !important;
  }

  .education-section:not(.is-touch-desktop) .edu-content {
    transform: none !important;
    gap: 1rem;
  }

  .education-section:not(.is-touch-desktop) .edu-icon {
    font-size: clamp(50px, 17vw, 74px) !important;
  }

  .education-section:not(.is-touch-desktop) .edu-title {
    font-size: clamp(2.15rem, 12vw, 3.85rem) !important;
    line-height: 1.05;
    overflow-wrap: anywhere;
  }

  .education-section:not(.is-touch-desktop) .scroll-indicator {
    position: relative !important;
    left: auto !important;
    bottom: auto !important;
    transform: none !important;
    margin-top: 2rem;
  }
}
</style>
