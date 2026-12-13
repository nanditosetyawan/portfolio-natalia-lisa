<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ArrowDown, Pill, Sparkles, Plus } from 'lucide-vue-next'
import { useSiteStore } from '../../stores/site'
import { useSnapshotDomReapply } from '../../editor/propertyRuntime'
import { resolveGuestViewportUnits, useInjectedTouchDesktopMode } from '../../composables/useTouchDesktopMode'

const site = useSiteStore()
useSnapshotDomReapply()
const isTouchDesktopMode = useInjectedTouchDesktopMode()
const unit = (value: string | undefined) => resolveGuestViewportUnits(value, isTouchDesktopMode.value)
const vConfig = computed(() => site.current.visual.portfolio)
const profile = computed(() => site.current.content.profile)
const profileImageSrc = computed(() => site.mediaSourceForUsage(profile.value.mediaUsageId))

// Breakpoint detection for responsive image geometry
const isMobile = ref(false)
const isTablet = ref(false)

const updateBreakpoints = () => {
  if (isTouchDesktopMode.value) {
    isMobile.value = false
    isTablet.value = false
    return
  }
  isMobile.value = window.matchMedia('(max-width: 767px)').matches
  isTablet.value = window.matchMedia('(min-width: 768px) and (max-width: 1023px)').matches
}

watch(isTouchDesktopMode, updateBreakpoints)

onMounted(() => {
  updateBreakpoints()
  window.addEventListener('resize', updateBreakpoints)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateBreakpoints)
})

const imgWidth = computed(() => {
  if (isMobile.value) return vConfig.value.profileImage.mobileWidth
  if (isTablet.value) return vConfig.value.profileImage.tabletWidth
  return unit(vConfig.value.profileImage.width)
})

const imgMaxHeight = computed(() => {
  if (isMobile.value) return vConfig.value.profileImage.mobileMaxHeight
  if (isTablet.value) return vConfig.value.profileImage.tabletMaxHeight
  return unit(vConfig.value.profileImage.maxHeight)
})

const wrapperLeft = computed(() => {
  if (isMobile.value) return vConfig.value.profileImageWrapper.mobileLeft
  return vConfig.value.profileImageWrapper.left
})

const wrapperTransform = computed(() => {
  if (isMobile.value) return vConfig.value.profileImageWrapper.mobileTransform
  if (isTablet.value) return vConfig.value.profileImageWrapper.tabletTransform
  return vConfig.value.profileImageWrapper.transform
})
</script>

<template>
  <div
    class="portfolio-section"
    :class="{ 'is-touch-desktop': isTouchDesktopMode }"
    data-editor-section-id="portfolio"
    data-entity-id="portfolio-section-bg"
    :style="{
      minHeight: unit(vConfig.section.minHeight),
      backgroundColor: vConfig.section.backgroundColor,
      backgroundImage: vConfig.section.backgroundImage
    }"
  >
    <main id="main" tabindex="-1" class="main-content" :data-entity-id="site.current.content.portfolio.id">
      <div class="portfolio-layout">
        <h1
          class="portfolio-title"
          :data-entity-id="site.current.content.portfolio.id"
          :style="{
            fontSize: unit(vConfig.title.fontSize),
            fontWeight: vConfig.title.fontWeight,
            lineHeight: vConfig.title.lineHeight,
            letterSpacing: vConfig.title.letterSpacing,
            textTransform: vConfig.title.textTransform,
            color: vConfig.title.color,
            fontFamily: vConfig.title.fontFamily
          }"
        >
          {{ site.current.content.portfolio.title }}
        </h1>

          <div class="profile-image-wrapper" :style="{
            bottom: vConfig.profileImageWrapper.bottom,
            left: wrapperLeft,
            transform: wrapperTransform,
            zIndex: vConfig.profileImageWrapper.zIndex
          }">
            <img v-if="profileImageSrc" :src="profileImageSrc" :alt="site.current.content.profile.name" class="profile-image" width="740" height="1343" loading="eager" decoding="async" fetchpriority="high" :data-media-usage-id="site.current.content.profile.mediaUsageId" :style="{
              width: imgWidth,
              height: vConfig.profileImage.height,
              maxWidth: vConfig.profileImage.maxWidth,
              maxHeight: imgMaxHeight,
              borderRadius: vConfig.profileImage.borderRadius,
              objectPosition: site.mediaObjectPositionForUsage(profile.mediaUsageId)
            }" />
          </div>
      </div>

      <!-- Decorative Elements -->
      <div class="decorative-layer" aria-hidden="true">
        <!-- Stethoscope -->
        <div class="decor-stethoscope" :style="{ top: vConfig.decorStethoscope.top, left: vConfig.decorStethoscope.left, transform: 'rotate(' + vConfig.decorStethoscope.transformRotate + ')', opacity: vConfig.decorStethoscope.opacity, color: vConfig.decorStethoscope.color }">
          <svg :width="vConfig.decorStethoscope.width" :height="vConfig.decorStethoscope.height" viewBox="0 0 80 80" fill="none">
            <path d="M40 15 C40 15 30 10 20 20 C10 30 15 45 25 50 C30 52 35 55 40 60 C45 55 50 52 55 50 C65 45 70 30 60 20 C50 10 40 15 40 15Z" stroke="currentColor" stroke-width="2" fill="none"/>
            <circle cx="40" cy="65" r="6" stroke="currentColor" stroke-width="2" fill="none"/>
            <line x1="40" y1="60" x2="40" y2="58" stroke="currentColor" stroke-width="2"/>
          </svg>
        </div>

        <!-- ECG/Heartbeat -->
        <div class="decor-ecg" :style="{ top: vConfig.decorEcg.top, left: vConfig.decorEcg.left, opacity: vConfig.decorEcg.opacity, color: vConfig.decorEcg.color }">
          <svg :width="vConfig.decorEcg.width" :height="vConfig.decorEcg.height" viewBox="0 0 100 40" fill="none">
            <polyline points="0,20 15,20 25,5 35,35 45,15 55,25 65,20 100,20" stroke="currentColor" stroke-width="2" fill="none"/>
          </svg>
        </div>

        <!-- Crosses -->
        <div class="decor-cross cross-1" :style="{ top: vConfig.decorCross1.top, right: vConfig.decorCross1.right, color: vConfig.decorPill.color }">
          <Plus :size="Number(vConfig.decorCross1.size)" :stroke-width="2.5" />
        </div>
        <div class="decor-cross cross-2" :style="{ top: vConfig.decorCross2.top, left: vConfig.decorCross2.left, color: vConfig.decorPill.color }">
          <Plus :size="Number(vConfig.decorCross2.size)" :stroke-width="2.5" />
        </div>
        <div class="decor-cross cross-3" :style="{ top: vConfig.decorCross3.top, left: vConfig.decorCross3.left, color: vConfig.decorPill.color }">
          <Plus :size="Number(vConfig.decorCross3.size)" :stroke-width="2.5" />
        </div>

        <!-- Pill -->
        <div class="decor-pill" :style="{ top: vConfig.decorPill.top, right: vConfig.decorPill.right, transform: 'rotate(' + vConfig.decorPill.transformRotate + ')', color: vConfig.decorPill.color }">
          <Pill :size="Number(vConfig.decorPill.size)" :stroke-width="1.5" />
        </div>

        <!-- Circles -->
        <div class="decor-circle circle-1" :style="{ top: vConfig.decorCircle1.top, right: vConfig.decorCircle1.right, width: vConfig.decorCircle1.width, height: vConfig.decorCircle1.height, opacity: vConfig.decorCircle.opacity, color: vConfig.decorCircle.color }"></div>
        <div class="decor-circle circle-2" :style="{ top: vConfig.decorCircle2.top, right: vConfig.decorCircle2.right, width: vConfig.decorCircle2.width, height: vConfig.decorCircle2.height, opacity: vConfig.decorCircle.opacity, color: vConfig.decorCircle.color }"></div>
        <div class="decor-circle circle-3" :style="{ bottom: vConfig.decorCircle3.bottom, left: vConfig.decorCircle3.left, width: vConfig.decorCircle3.width, height: vConfig.decorCircle3.height, opacity: vConfig.decorCircle.opacity, color: vConfig.decorCircle.color }"></div>

        <!-- Sparkles -->
        <div class="decor-sparkle sparkle-1" :style="{ top: vConfig.decorSparkle1.top, left: vConfig.decorSparkle1.left, width: vConfig.decorSparkle1.width, height: vConfig.decorSparkle1.height, color: vConfig.decorPill.color }">
          <Sparkles :size="Number(vConfig.decorSparkle1.size)" :stroke-width="1.5" />
        </div>
        <div class="decor-sparkle sparkle-2" :style="{ top: vConfig.decorSparkle2.top, left: vConfig.decorSparkle2.left, width: vConfig.decorSparkle2.width, height: vConfig.decorSparkle2.height, color: vConfig.decorPill.color }">
          <Sparkles :size="Number(vConfig.decorSparkle2.size)" :stroke-width="1.5" />
        </div>
      </div>

      <!-- Scroll Arrow -->
      <a href="#about" class="scroll-arrow" data-entity-id="portfolio-scroll-arrow" aria-label="Scroll to About section" :style="{ bottom: vConfig.scrollArrow.bottom, left: vConfig.scrollArrow.left, color: vConfig.scrollArrow.color }">
        <ArrowDown :size="Number(vConfig.scrollArrow.size)" :stroke-width="1.5" />
      </a>
    </main>
  </div>
</template>

<style scoped>
.portfolio-section {
  background: transparent;
  position: relative;
  overflow: hidden;
  isolation: isolate;
}

.main-content {
  min-height: var(--guest-vh, 100vh);
  position: relative;
  padding-top: 60px;
}

.portfolio-layout {
  position: relative;
  padding: 0 4rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  min-height: calc(var(--guest-vh, 100vh) - 60px);
  padding-top: calc(28 * var(--guest-vh-unit, 1vh));
}

.portfolio-title {
  position: relative;
  z-index: 10;
}

.profile-image-wrapper {
  position: absolute;
}

.profile-image {
  display: block;
  object-fit: contain;
}

/* Decorative Layer */
.decorative-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 5;
  overflow: hidden;
}

/* Stethoscope */
.decor-stethoscope {
  position: absolute;
}

/* ECG */
.decor-ecg {
  position: absolute;
}

/* Crosses */
.decor-cross {
  position: absolute;
}

/* Pill */
.decor-pill {
  position: absolute;
}

/* Circles */
.decor-circle {
  position: absolute;
  border-radius: 50%;
  filter: blur(60px);
}

/* Sparkles */
.decor-sparkle {
  position: absolute;
}

/* Scroll Arrow */
.scroll-arrow {
  position: absolute;
  z-index: 15;
  text-decoration: none;
  display: flex;
  align-items: center;
  justify-content: center;
  animation: bounce 2s ease-in-out infinite;
  transition: opacity 0.2s ease, color 0.2s ease;
}

  .scroll-arrow:hover {
    opacity: 0.7;
  }

  @keyframes bounce {
    0%, 100% {
      transform: translateX(-50%) translateY(0);
    }
    50% {
      transform: translateX(-50%) translateY(8px);
    }
  }

    /* Responsive: Tablet */
  @media (max-width: 1023px) {
    .portfolio-section:not(.is-touch-desktop) .portfolio-layout {
      padding: 0 2rem;
    }

    .portfolio-section:not(.is-touch-desktop) .profile-image-wrapper {
      transform: v-bind(wrapperTransform);
    }

    .portfolio-section:not(.is-touch-desktop) .profile-image {
      width: v-bind(imgWidth);
      max-height: v-bind(imgMaxHeight);
    }
  }

  /* Responsive: Native Mobile (<= 767px, strictly off in touch-desktop & desktop) */
  @media (max-width: 767px) {
    .portfolio-section:not(.is-touch-desktop) {
      min-height: 100svh !important;
      height: auto;
      overflow: hidden;
    }

    .portfolio-section:not(.is-touch-desktop) .main-content {
      min-height: 100svh;
      padding-top: max(3.5rem, env(safe-area-inset-top));
    }

    .portfolio-section:not(.is-touch-desktop) .portfolio-layout {
      justify-content: center;
      padding: clamp(2rem, 6svh, 4rem) max(1rem, env(safe-area-inset-right)) clamp(4.25rem, 10svh, 5.5rem) max(1rem, env(safe-area-inset-left));
      min-height: calc(100svh - max(3.5rem, env(safe-area-inset-top)));
    }

    .portfolio-section:not(.is-touch-desktop) .portfolio-title {
      font-size: clamp(2.5rem, 13.5vw, 5rem) !important;
      max-width: 100%;
      text-align: center;
      overflow-wrap: anywhere;
    }

    .portfolio-section:not(.is-touch-desktop) .profile-image-wrapper {
      position: relative !important;
      left: auto !important;
      bottom: auto !important;
      transform: none !important;
      margin-top: clamp(1rem, 4vw, 1.75rem);
      width: auto;
      max-width: calc(100% - 1.5rem);
    }

    .portfolio-section:not(.is-touch-desktop) .profile-image {
      width: min(320px, 82vw) !important;
      height: auto !important;
      max-width: 100% !important;
      max-height: 54svh !important;
    }
  }

  /* Native Mobile Short Landscape (e.g. 568x320 .. 956x440) */
  @media (hover: none) and (pointer: coarse) and (max-height: 500px) {
    .portfolio-section:not(.is-touch-desktop) {
      min-height: 100svh !important;
      height: auto;
    }

    .portfolio-section:not(.is-touch-desktop) .portfolio-layout {
      justify-content: center;
      padding: clamp(2.5rem, 10svh, 3.75rem) max(1rem, env(safe-area-inset-right)) 3.25rem max(1rem, env(safe-area-inset-left));
      min-height: calc(100svh - 56px);
    }

    .portfolio-section:not(.is-touch-desktop) .profile-image-wrapper {
      position: relative !important;
      left: auto !important;
      bottom: auto !important;
      transform: none !important;
      margin-top: 0.85rem;
    }

    .portfolio-section:not(.is-touch-desktop) .profile-image {
      width: min(260px, 46vw) !important;
      height: auto !important;
      max-height: 52svh !important;
    }
  }
</style>
