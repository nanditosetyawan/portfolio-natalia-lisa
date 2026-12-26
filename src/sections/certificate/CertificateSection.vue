<script setup lang="ts">
import { computed, ref, reactive, onMounted, onBeforeUnmount, watch } from 'vue'
import { Calendar, ChevronDown, Image as ImageIcon } from 'lucide-vue-next'
import {
  decodeCertificateDescription,
  type CertificateCard,
  type CertificatePhotoArea
} from '../../data/default/certificates'
import PhotoArea from '../../components/PhotoArea.vue'
import { useCertificatesStore } from '../../stores/certificates'
import { useSiteStore } from '../../stores/site'
import { useEditorStore } from '../../stores/editor'
import { useSnapshotDomReapply } from '../../editor/propertyRuntime'
import { isSupabaseConfigured } from '../../lib/supabaseRest'
import { activeGuestEditorSnapshot, refreshPublishedCertificates } from '../../runtime/publishedRuntime'
import { resolveGuestViewportUnits, useInjectedTouchDesktopMode } from '../../composables/useTouchDesktopMode'

const props = defineProps<{ editorPreview?: boolean }>()

// ===== Card Data =====
// Add image URLs to the `detailImages` array to replace placeholders.
// Empty string '' = show placeholder. Replace with actual URL to show real photo.
// Use default certificates data
const site = useSiteStore()
const editorStore = useEditorStore()
useSnapshotDomReapply()
const isTouchDesktopMode = useInjectedTouchDesktopMode()
const unit = (value: string | undefined) => resolveGuestViewportUnits(value, isTouchDesktopMode.value)
const certificatesTitle = computed(() => site.current.content.certificate.title)
const vConfig = computed(() => site.current.visual.certificate)
const certificatesStore = useCertificatesStore()
const usesPublishedCertificateRuntime = () => (
  !props.editorPreview && (isSupabaseConfigured() || site.guestRuntimeSource === 'published')
)

const isRefreshSpinning = ref(false)
let refreshPending = false
let refreshSpinFallbackTimer: ReturnType<typeof setTimeout> | null = null

function clearRefreshSpinFallback() {
  if (refreshSpinFallbackTimer) {
    clearTimeout(refreshSpinFallbackTimer)
    refreshSpinFallbackTimer = null
  }
}

function handleRefreshSpinIteration() {
  if (!refreshPending) {
    isRefreshSpinning.value = false
    clearRefreshSpinFallback()
  }
}

async function refreshCertificates() {
  if (refreshPending || certificatesStore.isLoading) return
  refreshPending = true
  isRefreshSpinning.value = true
  clearRefreshSpinFallback()
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  try {
    if (usesPublishedCertificateRuntime()) {
      await refreshPublishedCertificates()
    } else {
      await certificatesStore.refreshCertificates()
    }
  } finally {
    refreshPending = false
    if (reducedMotion) {
      isRefreshSpinning.value = false
    } else {
      // Fallback if animationiteration doesn't fire (e.g. background tab); otherwise stops cleanly right at 360deg
      refreshSpinFallbackTimer = setTimeout(() => {
        isRefreshSpinning.value = false
        refreshSpinFallbackTimer = null
      }, 800)
    }
  }
}
const cards = computed(() => certificatesStore.displayedCards)
const isCardStyleSelected = computed(() => editorStore.selectedObjectId === 'certificate-card')
const downloadBtnAccent = computed(() => {
  const snapshot = props.editorPreview ? editorStore.draftSnapshot : activeGuestEditorSnapshot.value
  const bg = snapshot?.buttons?.['certificate-download-btn']?.backgroundColor
  return typeof bg === 'string' && bg.trim() ? bg.trim() : '#8D363A'
})
const photoSource = (image: CertificateCard['thumbnail']) => image.source
const cardSummary = (card: CertificateCard) => decodeCertificateDescription(card.description).summary
const cardDetail = (card: CertificateCard) => decodeCertificateDescription(card.description).detail
const cardDetailSlides = (card: CertificateCard): CertificatePhotoArea[] => {
  const list = card.detailImages.slice(0, 3)
  if (list.length > 0) return list
  return [{
    id: `${card.id}-detail-empty`,
    source: '',
    placeholder: {
      label: 'Foto Sertifikat 1',
      hint: '420 × 297 px',
      color: 'rgba(54, 45, 37, 0.45)',
      opacity: 1
    },
    image: { objectPosition: 'center center' }
  }]
}
const hasMultipleSlides = (card: CertificateCard) => card.detailImages.slice(0, 3).length > 1
const placeholderDimensionHint = (hint: string | undefined) => (
  hint && hint.trim() && hint !== 'Pilih gambar di Admin' ? hint : '420 × 297 px'
)
const certificateOrigin = (id: string) => (
  certificatesStore.databaseCertificates.some((card) => card.id === id) ? 'database' : 'default'
)

// ===== Expand State =====
const expandedCards = ref<Set<string>>(new Set())
const currentSlides = reactive<Record<string, number>>({})
const downloadMessage = ref('')
const slideTimers: Record<string, ReturnType<typeof setInterval>> = {}
let cameraLockRaf = 0
let cameraLockCleanup: (() => void) | null = null

function stopCameraLock() {
  if (cameraLockRaf) {
    cancelAnimationFrame(cameraLockRaf)
    cameraLockRaf = 0
  }
  cameraLockCleanup?.()
  cameraLockCleanup = null
}

function stabilizeCardCamera(cardEl: HTMLElement, anchorTop: number) {
  stopCameraLock()
  const startedAt = performance.now()
  const abort = () => stopCameraLock()
  window.addEventListener('wheel', abort, { passive: true, once: true })
  window.addEventListener('touchstart', abort, { passive: true, once: true })
  window.addEventListener('keydown', abort, { passive: true, once: true })
  cameraLockCleanup = () => {
    window.removeEventListener('wheel', abort)
    window.removeEventListener('touchstart', abort)
    window.removeEventListener('keydown', abort)
  }

  const tick = () => {
    cameraLockRaf = 0
    if (!cardEl.isConnected) {
      stopCameraLock()
      return
    }
    const delta = cardEl.getBoundingClientRect().top - anchorTop
    if (Math.abs(delta) > 0.5) {
      const detail = { delta, handled: false }
      window.dispatchEvent(new CustomEvent('portfolio:sync-scroll-delta', { detail }))
      if (!detail.handled) window.scrollBy(0, delta)
    }
    if (performance.now() - startedAt < 520) {
      cameraLockRaf = requestAnimationFrame(tick)
    } else {
      stopCameraLock()
    }
  }
  cameraLockRaf = requestAnimationFrame(tick)
}

function isExpanded(id: string): boolean {
  return expandedCards.value.has(id)
}

function toggleCard(id: string) {
  const isClosingSelf = expandedCards.value.has(id)
  const previousOpenIds = [...expandedCards.value].filter((openId) => openId !== id)
  const cardEl = !props.editorPreview && typeof document !== 'undefined'
    ? document.querySelector<HTMLElement>(`.guest-home [data-certificate-id="${CSS.escape(id)}"]`)
      ?? document.querySelector<HTMLElement>(`[data-certificate-id="${CSS.escape(id)}"]`)
    : null
  const beforeTop = cardEl ? cardEl.getBoundingClientRect().top : null
  // Only stabilize camera when an already-open card ABOVE this card collapses (avoids jarring scroll jumps on mobile).
  const hadOpenCardAbove = beforeTop !== null && previousOpenIds.some((openId) => {
    const openEl = document.querySelector<HTMLElement>(`.guest-home [data-certificate-id="${CSS.escape(openId)}"]`)
      ?? document.querySelector<HTMLElement>(`[data-certificate-id="${CSS.escape(openId)}"]`)
    return openEl ? openEl.getBoundingClientRect().top < beforeTop : false
  })

  // Single-open accordion: close every other open card and stop its slideshow timer.
  for (const openId of expandedCards.value) clearSlideTimer(openId)

  if (isClosingSelf) {
    expandedCards.value = new Set()
    stopCameraLock()
    return
  }

  expandedCards.value = new Set([id])
  currentSlides[id] = 0
  startAutoSlide(id)

  if (cardEl && beforeTop !== null && hadOpenCardAbove) {
    const clampedAnchor = Math.max(76, Math.min(beforeTop, window.innerHeight - 96))
    stabilizeCardCamera(cardEl, clampedAnchor)
  }
}

function handleCardHeaderClick(id: string, event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('[data-editor-mode="true"]') && !target.closest('.action-btn')) {
    return
  }
  toggleCard(id)
}

function startAutoSlide(id: string) {
  if (!site.current.behavior.certificate.autoplay) return
  const card = cards.value.find(c => c.id === id)
  const slideCount = card ? card.detailImages.slice(0, 3).length : 0
  if (slideCount <= 1) return
  clearSlideTimer(id)
  slideTimers[id] = setInterval(() => {
    currentSlides[id] = ((currentSlides[id] ?? 0) + 1) % slideCount
  }, site.current.behavior.certificate.slideshowIntervalMs)
}

function clearSlideTimer(id: string) {
  if (slideTimers[id]) {
    clearInterval(slideTimers[id])
    delete slideTimers[id]
  }
}

function goToSlide(id: string, index: number) {
  const card = cards.value.find(c => c.id === id)
  const slideCount = card ? card.detailImages.slice(0, 3).length : 0
  if (slideCount <= 0) return
  currentSlides[id] = Math.max(0, Math.min(index, slideCount - 1))
  if (slideCount > 1) {
    clearSlideTimer(id)
    startAutoSlide(id)
  }
}

function downloadCert(card: CertificateCard, event?: MouseEvent) {
  const target = event?.target as HTMLElement | null
  if (props.editorPreview || target?.closest('[data-editor-mode="true"]')) {
    return
  }
  const validImages = card.detailImages.slice(0, 3).map((image) => photoSource(image)).filter(Boolean)
  if (validImages.length === 0) {
    downloadMessage.value = `Gambar sertifikat "${card.title}" belum tersedia.`
    return
  }
  downloadMessage.value = `${validImages.length} file sertifikat mulai diunduh.`
  // Download each image individually
  validImages.forEach((imgUrl, i) => {
    const a = document.createElement('a')
    a.href = imgUrl
    a.download = validImages.length === 1
      ? `${card.title}.jpg`
      : `${card.title}_${i + 1}.jpg`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  })
}

watch(() => editorStore.selectedObjectId, (nextId) => {
  if (!props.editorPreview || nextId !== 'certificate-download-btn') return
  if (expandedCards.value.size === 0 && cards.value.length > 0) {
    const firstCard = cards.value[0]!
    expandedCards.value = new Set([firstCard.id])
    currentSlides[firstCard.id] = 0
  }
})

watch(cards, (nextCards) => {
  const visibleIds = new Set(nextCards.map((card) => card.id))
  Object.keys(slideTimers).forEach((id) => {
    if (!visibleIds.has(id)) clearSlideTimer(id)
  })
})

onMounted(() => {
  if (!certificatesStore.isInitialized && !usesPublishedCertificateRuntime()) {
    certificatesStore.loadInitial()
  }
})

onBeforeUnmount(() => {
  stopCameraLock()
  clearRefreshSpinFallback()
  Object.keys(slideTimers).forEach(id => clearSlideTimer(id))
})
</script>
<template>
  <section
    id="certificate"
    data-entity-id="certificate-section-bg"
    data-editor-section-id="certificate"
    class="certificate-section"
    :class="{ 'is-touch-desktop': isTouchDesktopMode }"
    :style="{
      backgroundColor: vConfig.section.backgroundColor,
      minHeight: unit(vConfig.section.minHeight),
      padding: vConfig.section.padding,
      overflow: vConfig.section.overflow,
      '--cert-download-accent': downloadBtnAccent
    }"
  >
    <!-- Background blobs -->
    <div class="blob blob-top-right" aria-hidden="true"
      :style="{
        top: vConfig.blobTopRight.top,
        right: vConfig.blobTopRight.right,
        width: vConfig.blobTopRight.width,
        height: vConfig.blobTopRight.height,
        backgroundColor: vConfig.blobTopRight.backgroundColor,
        opacity: vConfig.blobTopRight.opacity
      }"></div>
    <div class="blob blob-bottom-right" aria-hidden="true"
      :style="{
        bottom: vConfig.blobBottomRight.bottom,
        right: vConfig.blobBottomRight.right,
        width: vConfig.blobBottomRight.width,
        height: vConfig.blobBottomRight.height,
        backgroundColor: vConfig.blobBottomRight.backgroundColor,
        opacity: vConfig.blobBottomRight.opacity
      }"></div>
    <div class="blob blob-bottom-left" aria-hidden="true"
      :style="{
        bottom: vConfig.blobBottomLeft.bottom,
        left: vConfig.blobBottomLeft.left,
        width: vConfig.blobBottomLeft.width,
        height: vConfig.blobBottomLeft.height,
        backgroundColor: vConfig.blobBottomLeft.backgroundColor,
        opacity: vConfig.blobBottomLeft.opacity
      }"></div>
    <!-- Dot Grids -->
    <div class="dot-grid dots-tr" aria-hidden="true"
      :style="{
        top: vConfig.dotGridTR.top,
        right: vConfig.dotGridTR.right,
        width: vConfig.dotGridTR.width,
        height: vConfig.dotGridTR.height,
        color: vConfig.dotGridTR.color,
        opacity: vConfig.dotGridTR.opacity
      }">
      <svg width="120" height="120" fill="none">
        <pattern id="dots-pattern-tr" x="0" y="0" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.8" fill="currentColor" />
        </pattern>
        <rect width="120" height="120" fill="url(#dots-pattern-tr)" />
      </svg>
    </div>
    <div class="dot-grid dots-bl" aria-hidden="true"
      :style="{
        bottom: vConfig.dotGridBL.bottom,
        left: vConfig.dotGridBL.left,
        width: vConfig.dotGridBL.width,
        height: vConfig.dotGridBL.height,
        color: vConfig.dotGridBL.color,
        opacity: vConfig.dotGridBL.opacity
      }">
      <svg width="120" height="120" fill="none">
        <pattern id="dots-pattern-bl" x="0" y="0" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.8" fill="currentColor" />
        </pattern>
        <rect width="120" height="120" fill="url(#dots-pattern-bl)" />
      </svg>
    </div>
    <!-- Line-Art Decorations -->
    <div class="outline-decor decor-cert" aria-hidden="true"
      :style="{
        top: vConfig.decorCert.top,
        left: vConfig.decorCert.left,
        transform: 'rotate(' + vConfig.decorCert.transformRotate + ')',
        color: vConfig.decorCert.color
      }">
      <svg :width="vConfig.decorCert.width" :height="vConfig.decorCert.height" viewBox="0 0 160 160" fill="none">
        <rect x="28" y="22" width="104" height="116" rx="4" stroke="currentColor" :stroke-width="vConfig.decorCert.strokeWidth" :opacity="vConfig.decorCert.opacity" />
        <path d="M110 22 L110 42 L130 22" stroke="currentColor" :stroke-width="vConfig.decorCert.strokeWidth" :opacity="vConfig.decorCert.opacity" />
        <circle cx="80" cy="108" r="24" stroke="currentColor" :stroke-width="vConfig.decorCert.strokeWidth" :opacity="vConfig.decorCert.opacity" />
        <circle cx="80" cy="108" r="16" stroke="currentColor" :stroke-width="vConfig.decorCert.strokeWidth" :opacity="vConfig.decorCert.opacity" />
        <circle cx="80" cy="108" r="6" stroke="currentColor" :stroke-width="vConfig.decorCert.strokeWidth" :opacity="vConfig.decorCert.opacity" />
        <path d="M60 126 C60 138 70 146 80 146 C90 146 100 138 100 126" stroke="currentColor" :stroke-width="vConfig.decorCert.strokeWidth" :opacity="vConfig.decorCert.opacity" fill="none" />
        <path d="M60 126 C54 132 52 142 60 150" stroke="currentColor" :stroke-width="vConfig.decorCert.strokeWidth" :opacity="vConfig.decorCert.opacity" fill="none" />
        <path d="M100 126 C106 132 108 142 100 150" stroke="currentColor" :stroke-width="vConfig.decorCert.strokeWidth" :opacity="vConfig.decorCert.opacity" fill="none" />
      </svg>
    </div>
    <div class="outline-decor decor-medal" aria-hidden="true"
      :style="{
        top: vConfig.decorMedal.top,
        right: vConfig.decorMedal.right,
        transform: 'rotate(' + vConfig.decorMedal.transformRotate + ')',
        color: vConfig.decorMedal.color
      }">
      <svg :width="vConfig.decorMedal.width" :height="vConfig.decorMedal.height" viewBox="0 0 160 160" fill="none">
        <path d="M45 50 L55 82 L80 68 L105 82 L115 50" stroke="currentColor" :stroke-width="vConfig.decorMedal.strokeWidth" :opacity="vConfig.decorMedal.opacity" fill="none" />
        <line x1="80" y1="68" x2="80" y2="50" stroke="currentColor" :stroke-width="vConfig.decorMedal.strokeWidth" :opacity="vConfig.decorMedal.opacity" />
        <circle cx="80" cy="105" r="28" stroke="currentColor" :stroke-width="vConfig.decorMedal.strokeWidth" :opacity="vConfig.decorMedal.opacity" />
        <circle cx="80" cy="105" r="20" stroke="currentColor" :stroke-width="vConfig.decorMedal.strokeWidth" :opacity="vConfig.decorMedal.opacity" />
        <path d="M80 87 L84 97 L94 97 L87 103 L90 113 L80 107 L70 113 L73 103 L66 97 L76 97 Z" stroke="currentColor" :stroke-width="vConfig.decorMedal.strokeWidth" :opacity="vConfig.decorMedal.opacity" fill="none" />
        <path d="M60 125 L55 148 L75 135 L80 148 L85 135 L105 148 L100 125" stroke="currentColor" :stroke-width="vConfig.decorMedal.strokeWidth" :opacity="vConfig.decorMedal.opacity" fill="none" />
      </svg>
    </div>
    <!-- Additional Decorative Elements -->
    <div class="outline-decor decor-left" aria-hidden="true"
      :style="{
        top: vConfig.decorLeft.top,
        left: vConfig.decorLeft.left,
        transform: 'rotate(' + vConfig.decorLeft.transformRotate + ')',
        color: vConfig.decorLeft.color
      }">
      <svg :width="vConfig.decorLeft.width" :height="vConfig.decorLeft.height" viewBox="0 0 160 160" fill="none">
        <circle cx="80" cy="80" r="55" stroke="currentColor" stroke-width="1.5" stroke-dasharray="4 4" opacity="0.15" />
        <circle cx="80" cy="80" r="40" stroke="currentColor" stroke-width="1" opacity="0.1" />
        <path d="M30 80 Q80 30 130 80 Q80 130 30 80" stroke="currentColor" stroke-width="1.2" opacity="0.12" fill="none" />
      </svg>
    </div>
    <div class="outline-decor decor-right-bottom" aria-hidden="true"
      :style="{
        bottom: vConfig.decorRightBottom.bottom,
        right: vConfig.decorRightBottom.right,
        transform: 'rotate(' + vConfig.decorRightBottom.transformRotate + ')',
        color: vConfig.decorRightBottom.color
      }">
      <svg :width="vConfig.decorRightBottom.width" :height="vConfig.decorRightBottom.height" viewBox="0 0 160 160" fill="none">
        <circle cx="80" cy="80" r="50" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 5" opacity="0.15" />
        <circle cx="80" cy="80" r="35" stroke="currentColor" stroke-width="1" stroke-dasharray="3 3" opacity="0.1" />
        <path d="M80 30 L80 130 M30 80 L130 80" stroke="currentColor" stroke-width="1" opacity="0.08" />
      </svg>
    </div>
    

    <div class="certificate-container">
      <!-- Title -->
      <div class="title-wrapper">
        <h2
          class="certificate-title"
          :data-entity-id="site.current.content.certificate.id"
          :style="{
            fontFamily: vConfig.certificateTitle.fontFamily,
            fontSize: unit(vConfig.certificateTitle.fontSize),
            fontWeight: vConfig.certificateTitle.fontWeight,
            color: vConfig.certificateTitle.color,
            textTransform: vConfig.certificateTitle.textTransform,
            letterSpacing: vConfig.certificateTitle.letterSpacing,
            margin: vConfig.certificateTitle.margin,
            lineHeight: vConfig.certificateTitle.lineHeight,
            textShadow: vConfig.certificateTitle.textShadow
          }"
        >
          {{ certificatesTitle }}
          <div class="title-sparkles" aria-hidden="true"
           :style="{ color: vConfig.titleSparkles.color }">
            <svg class="sparkle sparkle-1" viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
              <path d="M12 0 C12 7 17 12 24 12 C17 12 12 17 12 24 C12 17 7 12 0 12 C7 12 12 7 12 0 Z" />
            </svg>
            <svg class="sparkle sparkle-2" viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
              <path d="M7 0 C7 4 10 7 14 7 C10 7 7 10 7 14 C7 10 4 7 0 7 C4 7 7 4 7 0 Z" />
            </svg>
          </div>
        </h2>
        <div class="title-line-divider" data-entity-id="certificate-title-divider" aria-hidden="true" :style="{
          display: vConfig.titleLineDivider.display,
          alignItems: vConfig.titleLineDivider.alignItems,
          justifyContent: vConfig.titleLineDivider.justifyContent,
          width: vConfig.titleLineDivider.width,
          margin: vConfig.titleLineDivider.margin
        }">
          <div class="line-segment" :style="{
            flexGrow: vConfig.lineSegment.flexGrow,
            height: vConfig.lineSegment.height,
            backgroundColor: `var(--divider-accent-color, ${vConfig.lineSegment.backgroundColor})`,
            opacity: vConfig.lineSegment.opacity
          }"></div>
          <div class="line-gap" :style="{
            width: vConfig.lineGap.width,
            flexShrink: vConfig.lineGap.flexShrink
          }"></div>
          <div class="line-segment" :style="{
            flexGrow: vConfig.lineSegment.flexGrow,
            height: vConfig.lineSegment.height,
            backgroundColor: `var(--divider-accent-color, ${vConfig.lineSegment.backgroundColor})`,
            opacity: vConfig.lineSegment.opacity
          }"></div>
        </div>
      </div>

      <!-- Cards Stack (v-for loop) -->
      <div class="cards-stack" :data-certificate-count="cards.length">
        <div
          v-for="card in cards"
          :key="card.id"
          class="certificate-card"
          :class="{ 'is-selected': isCardStyleSelected, 'is-expanded': isExpanded(card.id) }"
          data-entity-id="certificate-card"
          :data-certificate-id="card.id"
          :data-certificate-origin="certificateOrigin(card.id)"
          :style="{ backgroundColor: vConfig.certificateCard.backgroundColor }"
        >
          <!-- Card Header — always visible, clickable to expand/collapse -->
          <div class="card-header" @click="handleCardHeaderClick(card.id, $event)">
<!-- Thumbnail -->
             <div class="card-thumbnail-wrapper">
               <div class="card-thumbnail">
                 <PhotoArea
                   class="thumbnail-image"
                   style="pointer-events: none;"
                   :omit-editor-id="true"
                   :frame-id="card.thumbnail.id"
                   :source="photoSource(card.thumbnail)"
                   :alt="`${card.title} - thumbnail`"
                   :object-position="card.thumbnail.image.objectPosition"
                 >
                 <div class="placeholder" :style="{ color: card.thumbnail.placeholder.color, opacity: card.thumbnail.placeholder.opacity }">
                   <div class="placeholder-icon"><ImageIcon :size="28" stroke-width="1.5" /></div>
                   <span class="placeholder-label">Thumbnail</span>
                   <span class="placeholder-sublabel">92 × 92 px</span>
                 </div>
                 </PhotoArea>
               </div>
             </div>
<!-- Info -->
             <div class="card-info">
               <div
                 class="info-metadata"
                 data-entity-id="certificate-card-date"
                 :style="{
                   fontFamily: vConfig.infoDate.fontFamily,
                   fontSize: vConfig.infoDate.fontSize,
                   fontWeight: vConfig.infoDate.fontWeight,
                   letterSpacing: vConfig.infoDate.letterSpacing
                 }"
               >
                 <Calendar class="info-calendar-icon" stroke-width="2.2" />
                 <span class="info-date">{{ card.date }}</span>
               </div>
               <h3 class="info-title"
                 data-entity-id="certificate-card-title"
                 :style="{
                   fontFamily: vConfig.infoTitle.fontFamily,
                   fontSize: vConfig.infoTitle.fontSize,
                   fontWeight: vConfig.infoTitle.fontWeight,
                   color: vConfig.infoTitle.color,
                   margin: vConfig.infoTitle.margin,
                   lineHeight: vConfig.infoTitle.lineHeight
                 }"
               >{{ card.title }}</h3>
               <p class="info-description"
                 data-entity-id="certificate-card-description"
                 :style="{
                   fontFamily: vConfig.infoDescription.fontFamily,
                   fontSize: vConfig.infoDescription.fontSize,
                   fontWeight: vConfig.infoDescription.fontWeight,
                   color: vConfig.infoDescription.color,
                   margin: vConfig.infoDescription.margin,
                   lineHeight: vConfig.infoDescription.lineHeight,
                   opacity: vConfig.infoDescription.opacity
                 }"
               >{{ cardSummary(card) }}</p>
             </div>
            <!-- Action button — ChevronDown, rotates 180° when expanded -->
            <div class="card-action">
              <button
                class="action-btn"
                :aria-label="isExpanded(card.id) ? 'Tutup detail sertifikat' : 'Buka detail sertifikat'"
                @click.stop="toggleCard(card.id)"
              >
                <ChevronDown
                  class="action-icon"
                  :class="{ 'is-rotated': isExpanded(card.id) }"
                  :size="20"
                  stroke-width="2.5"
                />
              </button>
            </div>
          </div>

          <!-- Card Body — Varian 2B expand layout (2 columns: slide frame left + tabs/detail/download right) -->
          <Transition name="cert-expand">
            <div class="card-body" v-if="isExpanded(card.id)">
              <div class="opsi2-grid">
                <div class="slide-container">
                  <div
                    class="slide-track"
                    :style="{ transform: `translateX(-${Math.min(currentSlides[card.id] ?? 0, cardDetailSlides(card).length - 1) * 100}%)` }"
                  >
                    <div
                      class="slide-item"
                      v-for="(image, idx) in cardDetailSlides(card)"
                      :key="image.id"
                      :data-slide-id="image.id"
                    >
                      <PhotoArea
                        class="cert-photo-area"
                        style="pointer-events: none;"
                        :omit-editor-id="true"
                        :frame-id="image.id"
                        :source="photoSource(image)"
                        :alt="`${card.title} - foto ${idx + 1}`"
                        :object-position="image.image.objectPosition"
                      >
                        <div class="cert-placeholder" :style="{ color: image.placeholder.color, opacity: image.placeholder.opacity }">
                          <ImageIcon :size="44" stroke-width="1.2" />
                          <span>{{ image.placeholder.label || 'Foto Sertifikat' }}</span>
                          <span class="cert-placeholder-hint">{{ placeholderDimensionHint(image.placeholder.hint) }}</span>
                        </div>
                      </PhotoArea>
                    </div>
                  </div>

                  <!-- Sliding dot indicators inside bottom of certificate image (only when 2-3 images) -->
                  <div class="dots-inside" v-if="hasMultipleSlides(card)" aria-hidden="true">
                    <button
                      v-for="(_, i) in cardDetailSlides(card)"
                      :key="i"
                      type="button"
                      class="slide-dot"
                      :class="{ 'is-active': (currentSlides[card.id] ?? 0) === i }"
                      @click.stop="goToSlide(card.id, i)"
                      :aria-label="`Halaman ${i + 1}`"
                    />
                  </div>
                </div>

                <div class="side">
                  <!-- Mini page tabs (only when 2-3 images) -->
                  <div class="mini-strip" v-if="hasMultipleSlides(card)">
                    <button
                      v-for="(_, i) in cardDetailSlides(card)"
                      :key="i"
                      type="button"
                      class="mini-page"
                      :class="{ 'is-active': (currentSlides[card.id] ?? 0) === i }"
                      @click.stop="goToSlide(card.id, i)"
                      :aria-label="`Pilih Halaman ${i + 1}`"
                    >
                      Hal {{ i + 1 }}
                    </button>
                  </div>

                  <div class="middle-slot" v-if="cardDetail(card)">
                    <div class="detail-eyebrow">Detail Sertifikat</div>
                    <p
                      class="detail-text"
                      data-entity-id="certificate-card-description"
                      :style="{
                        fontFamily: vConfig.infoDescription.fontFamily,
                        fontSize: vConfig.infoDescription.fontSize,
                        fontWeight: vConfig.infoDescription.fontWeight,
                        color: vConfig.infoDescription.color,
                        margin: vConfig.infoDescription.margin,
                        lineHeight: vConfig.infoDescription.lineHeight,
                        opacity: vConfig.infoDescription.opacity
                      }"
                    >{{ cardDetail(card) }}</p>
                  </div>

                  <button
                    type="button"
                    class="cert-download-btn"
                    data-entity-id="certificate-download-btn"
                    @click.stop="downloadCert(card, $event)"
                    title="Download sertifikat"
                    aria-label="Download sertifikat"
                  >Download</button>
                </div>
              </div>
            </div>
          </Transition>
        </div>
      </div>
    </div>

    <p v-if="certificatesStore.isLoading" class="certificate-status" role="status" aria-live="polite">
      Loading certificates...
    </p>
    <p v-else-if="certificatesStore.errorMessage" class="certificate-status certificate-status-error" role="status" aria-live="polite">
      {{ certificatesStore.errorMessage }}
    </p>
    <p v-if="downloadMessage" class="certificate-status" role="status" aria-live="polite">{{ downloadMessage }}</p>

    <!-- Bottom refresh button -->
    <div class="bottom-action">
      <button
        class="refresh-btn"
        :disabled="certificatesStore.isLoading || isRefreshSpinning"
        aria-label="Refresh and show all certificates"
        @click="refreshCertificates()"
      >
        <svg
          class="refresh-icon"
          :class="{ 'is-loading': isRefreshSpinning }"
          @animationiteration="handleRefreshSpinIteration"
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <polyline points="23 4 23 10 17 10" />
          <polyline points="1 20 1 14 7 14" />
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </svg>
      </button>
    </div>
  </section>
</template>
<style scoped>
/* ===== Base Canvas Setup ===== */
.certificate-section {
  position: relative;
  min-height: var(--guest-vh, 100vh);
  background-color: #FDEBD6; /* Warm peach/cream */
  padding: 6.5rem 1.5rem 7.5rem;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  isolation: isolate;
}
.certificate-container {
  width: 100%;
  max-width: 1100px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
}
/* ===== Organic Background Blobs (Layer 2) ===== */
.blob {
  position: absolute;
  background-color: #FAD6B4; /* Darker peach organic wave shape */
  border-radius: 50%;
  filter: blur(50px);
  opacity: 0.65;
  z-index: 1;
  pointer-events: none;
}
.blob-top-right {
  top: -8%;
  right: -5%;
  width: 320px;
  height: 320px;
}
.blob-bottom-right {
  bottom: 8%;
  right: -10%;
  width: 280px;
  height: 280px;
}
.blob-bottom-left {
  bottom: -6%;
  left: -8%;
  width: 360px;
  height: 360px;
}
/* ===== Dot Grids (Layer 3) ===== */
.dot-grid {
  position: absolute;
  z-index: 2;
  pointer-events: none;
}
.dots-tr {
  top: 4%;
  right: 2%;
}
.dots-bl {
  bottom: 12%;
  left: 2%;
}
/* ===== Large Line-Art Outline Decorations (Layer 4) ===== */
.outline-decor {
  position: absolute;
  z-index: 3;
  pointer-events: none;
}
.decor-cert {
  top: 14%;
  left: 6%;
  transform: rotate(-12deg);
}
.decor-medal {
  top: 12%;
  right: 6%;
  transform: rotate(15deg);
}
.decor-left {
  top: 42%;
  left: 3%;
  transform: rotate(20deg);
}
.decor-right-bottom {
  bottom: 12%;
  right: 8%;
  transform: rotate(-18deg);
}
/* ===== Organic Wave Shapes (Layer 4.5) ===== */
.wave-shape {
  position: absolute;
  z-index: 3;
  pointer-events: none;
}
.wave-top {
  top: 25%;
  right: 12%;
}
.wave-bottom {
  bottom: 30%;
  left: 5%;
}
/* ===== Title and Sparkles (Layer 5) ===== */
.title-wrapper {
  margin-bottom: 3.5rem;
  text-align: center;
  position: relative;
}
.certificate-title {
  position: relative;
  z-index: 10;
  display: inline-block;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: clamp(3rem, calc(7 * var(--guest-vw-unit, 1vw)), 5.5rem);
  font-weight: 900; /* Extra bold / black */
  color: #FFFFFF;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin: 0 0 1rem;
  line-height: 1;
  /* Strong deep drop shadow toward background */
  text-shadow: 4px 6px 12px #362D25,
               1px 2px 3px rgba(54, 45, 37, 0.75);
}
.title-sparkles {
  position: absolute;
  top: -15px;
  right: -25px;
  width: 35px;
  height: 35px;
  pointer-events: none;
}
.sparkle {
  position: absolute;
}
.sparkle-1 {
  top: 0;
  left: 0;
  animation: shine 3s ease-in-out infinite;
}
.sparkle-2 {
  bottom: 2px;
  right: -5px;
  animation: shine 3s ease-in-out infinite 1.5s;
}
@keyframes shine {
  0%, 100% {
    transform: scale(0.85);
    opacity: 0.6;
  }
  50% {
    transform: scale(1.1);
    opacity: 1;
  }
}
/* Broken thin line below title */
.title-line-divider {
  position: relative;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 240px;
  margin: 0 auto;
}
:global([data-editor-mode="true"] .certificate-section .title-line-divider) {
  padding: 8px 0;
  cursor: pointer;
}
.line-segment {
  flex-grow: 1;
  height: 1.5px;
  background-color: var(--divider-accent-color, #F28C38); /* Accent orange/brown */
  opacity: 0.85;
  transition: background-color 0.2s ease;
}
.line-gap {
  width: 36px;
  flex-shrink: 0;
}
/* ===== Certificate Cards Stack (Layer 7) ===== */
.cards-stack {
  display: flex;
  flex-direction: column;
  gap: 2.2rem; /* Relatively large visually balanced gap */
  width: 100%;
  max-width: 880px;
}
.certificate-card {
  position: relative;
  z-index: 10;
  display: flex;
  flex-direction: column;
  border-radius: 20px; /* Large rounded corners */
  padding: 1.05rem 1.8rem;
  gap: 0;
  /* Soft outer shadow + subtle inner highlight */
  box-shadow: 
    0 15px 30px rgba(54, 45, 37, 0.08),
    0 5px 12px rgba(54, 45, 37, 0.04),
    inset 0 1px 0 rgba(255, 255, 255, 0.6);
  transition: transform 0.3s ease, box-shadow 0.3s ease;
}
.certificate-card:hover {
  transform: translateY(-4px);
  box-shadow: 
    0 20px 35px rgba(54, 45, 37, 0.12),
    0 8px 18px rgba(54, 45, 37, 0.06),
    inset 0 1px 0 rgba(255, 255, 255, 0.8);
}
.card-header {
  display: flex;
  flex-direction: row;
  align-items: center;
  width: 100%;
  gap: 2rem;
  cursor: pointer;
}
/* --- Region 1: Thumbnail Image Placeholder --- */
.card-thumbnail-wrapper {
  flex-shrink: 0;
}
.card-thumbnail {
  width: 92px;
  height: 92px;
  aspect-ratio: 1 / 1;
  background-color: #B5ABA0; /* Taupe / warm gray */
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #FFFFFF;
  padding: 0;
  overflow: hidden;
  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.08);
}
.thumbnail-image {
  width: 100%;
  height: 100%;
  border-radius: 12px;
}
.placeholder {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  padding: 0.5rem;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.placeholder-icon {
  margin-bottom: 4px;
  opacity: 0.9;
}
.placeholder-label {
  color: #362D25;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 0.85rem;
  font-weight: 500;
  line-height: 1.2;
}
.placeholder-sublabel {
  color: #362D25;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 0.7rem;
  opacity: 0.85;
  line-height: 1.1;
  white-space: nowrap;
}
/* --- Region 2: Text block in center --- */
.card-info {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
}
.info-metadata {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  color: #99500F; /* Accessible orange accent on the card surface. */
  margin-bottom: 0.4rem;
}
.info-calendar-icon {
  width: 1.15em;
  height: 1.15em;
  flex-shrink: 0;
  color: currentColor;
}
.info-date {
  color: inherit;
  font-family: inherit;
  font-size: inherit;
  font-weight: inherit;
  font-style: inherit;
  letter-spacing: inherit;
  text-shadow: inherit;
}
.info-description {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
/* Typography now driven from vConfig via inline :style */
/* --- Region 3: Action Arrow Button --- */
.card-action {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  /* card-header has some padding, so the button sits nicely right-aligned */
}
.action-btn {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background-color: #FFFFFF;
  border: none;
  color: #F28C38;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 10px rgba(54, 45, 37, 0.08);
  cursor: pointer;
  transition: background-color 0.2s ease, transform 0.2s ease, color 0.2s ease;
}
.action-btn:hover {
  background-color: #F28C38;
  color: #FFFFFF;
  transform: scale(1.05);
}

/* ChevronDown rotates 180° when card is expanded */
.action-icon {
  transition: transform 0.35s cubic-bezier(0.25, 1, 0.35, 1);
}
.action-icon.is-rotated {
  transform: rotate(180deg);
}
/* ===== Bottom-center Circular Refresh Button (Layer 9) ===== */
.bottom-action {
  position: relative;
  margin-top: 3.5rem;
  z-index: 10;
}
.certificate-status {
  position: relative;
  z-index: 10;
  margin: 1.5rem 0 -2rem;
  color: rgba(54, 45, 37, 0.7);
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 0.82rem;
  text-align: center;
}
.certificate-status-error {
  color: #8D363A;
}
.refresh-btn {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background-color: #FFFFFF;
  border: none;
  color: #F28C38;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6px 16px rgba(54, 45, 37, 0.12);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: transform 0.22s ease, box-shadow 0.22s ease;
}
.refresh-btn:disabled {
  cursor: wait;
  opacity: 0.78;
}
.refresh-btn:active {
  transform: scale(0.95);
}
.refresh-icon {
  transform-origin: center;
  will-change: transform;
  transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.refresh-icon.is-loading {
  transition: none !important;
  animation: certificate-refresh-spin 0.68s linear infinite;
}
@keyframes certificate-refresh-spin {
  from { transform: rotate3d(0, 0, 1, 0deg); }
  to { transform: rotate3d(0, 0, 1, 360deg); }
}
@media (hover: hover) and (pointer: fine) {
  .refresh-btn:hover {
    transform: scale(1.08);
    box-shadow: 0 8px 20px rgba(54, 45, 37, 0.16);
  }
  .refresh-btn:hover .refresh-icon:not(.is-loading) {
    transform: rotate(180deg);
  }
}

/* ===== Card Header + Body Structure ===== */
.certificate-card {
  display: flex;
  flex-direction: column; /* Stack header and body vertically */
  border-radius: 20px;
  overflow: hidden; /* Required for body expand clipping */
  box-shadow:
    0 15px 30px rgba(54, 45, 37, 0.08),
    0 5px 12px rgba(54, 45, 37, 0.04),
    inset 0 1px 0 rgba(255, 255, 255, 0.6);
  transition: box-shadow 0.3s ease;
}
.certificate-card:hover {
  box-shadow:
    0 20px 35px rgba(54, 45, 37, 0.12),
    0 8px 18px rgba(54, 45, 37, 0.06),
    inset 0 1px 0 rgba(255, 255, 255, 0.8);
}

/* Header row — always visible, cursor pointer since whole row toggles */
.card-header {
  display: flex;
  flex-direction: row;
  align-items: center;
  padding: 1.5rem 1.8rem;
  gap: 2rem;
  cursor: pointer;
  user-select: none;
}
.card-header:hover .card-thumbnail {
  transform: scale(1.03);
}

/* ===== Expand transition ===== */
.cert-expand-enter-active {
  transition: max-height 0.45s cubic-bezier(0.25, 1, 0.35, 1), opacity 0.3s ease;
  overflow: hidden;
}
.cert-expand-leave-active {
  transition: max-height 0.35s cubic-bezier(0.4, 0, 1, 1), opacity 0.25s ease;
  overflow: hidden;
}
.cert-expand-enter-from,
.cert-expand-leave-to {
  max-height: 0 !important;
  opacity: 0;
}
.cert-expand-enter-to,
.cert-expand-leave-from {
  max-height: 1200px;
  opacity: 1;
}

/* ===== Card Body (Varian 2B expanded area) ===== */
.card-body {
  position: relative;
  align-self: stretch;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  margin-top: 0.95rem;
  padding: 18px 20px 6px;
  border-top: 1px solid rgba(242, 140, 56, 0.14);
}

.opsi2-grid {
  display: grid;
  grid-template-columns: minmax(0, min(420px, 55%)) minmax(0, 1fr);
  gap: 26px;
  align-items: stretch;
}

.opsi2-grid > * {
  min-width: 0;
}

/* Slide container: clips overflow so only 1 slide shows and enforces A4 landscape aspect ratio */
.slide-container {
  position: relative;
  width: 100%;
  min-width: 0;
  aspect-ratio: 297 / 210; /* A4 Landscape ratio */
  overflow: hidden;
  border-radius: 14px;
  background: #EEE2D6; /* Background fill for empty space */
}

/* Slide track: flex row, translateX for smooth sliding */
.slide-track {
  display: flex;
  width: 100%;
  min-width: 0;
  height: 100%;
  transition: transform 0.45s cubic-bezier(0.25, 1, 0.35, 1);
}

/* Each slide fills 100% of the container width and height */
.slide-item {
  width: 100%;
  min-width: 0;
  height: 100%;
  flex: 0 0 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.cert-photo-area {
  width: 100%;
  height: 100%;
  border-radius: 14px;
}

/* Placeholder when no image URL provided */
.cert-placeholder {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: linear-gradient(135deg, #EEE2D6 0%, #E7D8C9 100%);
  border-radius: 14px;
  border: 1.5px dashed rgba(141, 91, 52, 0.28);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  color: #7C6A5B;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 0.85rem;
  font-weight: 600;
  pointer-events: none;
}

.cert-placeholder-hint {
  font-size: 0.78rem;
  font-weight: 600;
  opacity: 0.78;
}

/* ===== Sliding dot indicators inside bottom-center of frame (2-3 slides only) ===== */
.dots-inside {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  background: transparent;
  z-index: 2;
}

.slide-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--cert-download-accent, #8D363A) 34%, transparent);
  border: none;
  cursor: pointer;
  padding: 0;
  transition: width 0.25s ease, border-radius 0.25s ease, opacity 0.2s ease;
}

.slide-dot.is-active {
  width: 16px;
  border-radius: 999px;
  background: var(--cert-download-accent, #8D363A);
}

.slide-dot:hover:not(.is-active) {
  background: color-mix(in srgb, var(--cert-download-accent, #8D363A) 55%, transparent);
}

/* ===== Right Column: Mini Pages + Detail Text + Download Pill ===== */
.side {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  height: 100%;
  gap: 12px;
}

.mini-strip {
  margin-top: 8px;
  display: flex;
  gap: 6px;
  width: min(198px, 60%);
}

.mini-page {
  flex: 1;
  aspect-ratio: 297 / 210;
  border-radius: 6px;
  background: #F5ECE2;
  border: 1.5px solid transparent;
  display: grid;
  place-items: center;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 10px;
  font-weight: 700;
  color: #7C6A5B;
  cursor: pointer;
  padding: 0;
  transition: border-color 0.18s ease, background-color 0.18s ease, color 0.18s ease;
}

.mini-page.is-active {
  border-color: #8D363A;
  background: #FFF8F2;
  color: #8D363A;
}

.middle-slot {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 5px;
}

.detail-eyebrow {
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #8D5B34;
}

.detail-text {
  margin: 0;
  overflow-wrap: anywhere;
}

/* ===== Download pill button — bottom of right column, zero shadow, synced accent dot ===== */
.cert-download-btn {
  margin-top: 6px;
  display: inline-flex;
  width: fit-content;
  align-items: center;
  justify-content: center;
  padding: 10px 22px;
  border-radius: 999px;
  background-color: #8D363A;
  color: #FFFFFF;
  font-family: 'Inter', system-ui, sans-serif;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.2;
  border: 0;
  box-shadow: none;
  cursor: pointer;
  transition: filter 0.18s ease;
}

.cert-download-btn:hover {
  filter: brightness(1.06);
}
/* ===== Responsive Breakpoints — Native Mobile ONLY (strictly off on laptop, MacBook, tablet, touch-desktop) ===== */
@media (max-width: 767px), ((hover: none) and (pointer: coarse) and (max-height: 500px)) {
  .certificate-section:not(.is-touch-desktop) {
    min-height: auto !important;
    overflow-anchor: none;
    padding:
      clamp(4.75rem, 13vw, 5.75rem)
      max(1rem, env(safe-area-inset-right))
      clamp(4.25rem, 10vw, 5.5rem)
      max(1rem, env(safe-area-inset-left)) !important;
  }

  /* Lock layout geometry only on mobile non-desktop while preserving Admin colors/fonts/shadows */
  .certificate-section:not(.is-touch-desktop) .title-wrapper {
    width: 100%;
    max-width: 100%;
    margin: 0 auto 1.75rem !important;
    padding: 0 0.5rem;
    box-sizing: border-box;
    text-align: center !important;
    translate: none !important;
    rotate: none !important;
  }

  .certificate-section:not(.is-touch-desktop) .certificate-title {
    font-size: clamp(1.35rem, 7.2vw, 2.35rem) !important;
    max-width: 100% !important;
    width: auto !important;
    margin: 0 0 0.75rem !important;
    text-align: center !important;
    overflow-wrap: break-word;
    translate: none !important;
    rotate: none !important;
    left: auto !important;
    right: auto !important;
    top: auto !important;
    bottom: auto !important;
  }

  .certificate-section:not(.is-touch-desktop) .title-line-divider {
    width: min(200px, 60vw) !important;
    margin: 0 auto !important;
  }

  .certificate-section:not(.is-touch-desktop) .cards-stack {
    width: 100% !important;
    max-width: 540px !important;
    gap: 0.9rem !important;
    translate: none !important;
    rotate: none !important;
  }

  .certificate-section:not(.is-touch-desktop) .certificate-card {
    width: 100% !important;
    max-width: 100% !important;
    height: auto !important;
    padding: 0 !important;
    border-radius: 16px;
    translate: none !important;
    rotate: none !important;
    left: auto !important;
    right: auto !important;
    top: auto !important;
    bottom: auto !important;
    transition: box-shadow 0.25s ease;
  }

  /* Disable hover translateY(-4px) lift on touch mobile to prevent vertical tap jolt */
  .certificate-section:not(.is-touch-desktop) .certificate-card:hover {
    transform: none;
  }

  .certificate-section:not(.is-touch-desktop) .card-header {
    display: grid !important;
    grid-template-columns: clamp(56px, 16vw, 66px) minmax(0, 1fr) 36px;
    align-items: center;
    gap: 0.8rem !important;
    padding: 0.9rem 0.95rem !important;
    box-sizing: border-box;
  }

  .certificate-section:not(.is-touch-desktop) .card-thumbnail-wrapper {
    align-self: flex-start;
  }

  .certificate-section:not(.is-touch-desktop) .card-thumbnail {
    width: clamp(56px, 16vw, 66px) !important;
    height: clamp(56px, 16vw, 66px) !important;
    border-radius: 10px;
  }

  .certificate-section:not(.is-touch-desktop) .thumbnail-image {
    border-radius: 10px;
  }

  .certificate-section:not(.is-touch-desktop) .placeholder {
    padding: 0.25rem;
  }

  .certificate-section:not(.is-touch-desktop) .placeholder-icon {
    margin-bottom: 1px;
  }

  .certificate-section:not(.is-touch-desktop) .placeholder-icon svg {
    width: 18px;
    height: 18px;
  }

  .certificate-section:not(.is-touch-desktop) .placeholder-label {
    font-size: 0.58rem;
  }

  .certificate-section:not(.is-touch-desktop) .placeholder-sublabel {
    font-size: 0.52rem;
  }

  .certificate-section:not(.is-touch-desktop) .card-info {
    min-width: 0;
    align-items: flex-start !important;
    text-align: left !important;
    gap: 0.16rem;
  }

  .certificate-section:not(.is-touch-desktop) .info-metadata {
    font-size: clamp(0.72rem, 3vw, 0.8rem) !important;
    margin: 0 0 0.15rem !important;
    translate: none !important;
    rotate: none !important;
    max-width: 100%;
  }

  .certificate-section:not(.is-touch-desktop) .info-title {
    font-size: clamp(0.96rem, 4.1vw, 1.12rem) !important;
    line-height: 1.25 !important;
    margin: 0 0 0.18rem !important;
    text-align: left !important;
    max-width: 100% !important;
    overflow-wrap: anywhere;
    translate: none !important;
    rotate: none !important;
  }

  /* Collapsed: clamp long descriptions cleanly to 2 lines with ellipsis (...); full detail renders in .card-body */
  .certificate-section:not(.is-touch-desktop) .info-description {
    font-size: clamp(0.8rem, 3.3vw, 0.88rem) !important;
    line-height: 1.45 !important;
    margin: 0 !important;
    text-align: left !important;
    max-width: 100% !important;
    width: 100%;
    overflow-wrap: anywhere;
    translate: none !important;
    rotate: none !important;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    max-height: 2.95em;
  }

  .certificate-section:not(.is-touch-desktop) .card-action {
    align-self: center !important;
    justify-self: end;
  }

  .certificate-section:not(.is-touch-desktop) .action-btn {
    width: 36px;
    height: 36px;
  }

  .certificate-section:not(.is-touch-desktop) .action-btn:hover {
    transform: none;
  }

  .certificate-section:not(.is-touch-desktop) .card-body {
    margin-top: 0.65rem;
    padding: 0.9rem 0.7rem 0.35rem !important;
  }

  .certificate-section:not(.is-touch-desktop) .opsi2-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  .certificate-section:not(.is-touch-desktop) .mini-strip {
    margin-top: 0;
    width: min(100%, 220px);
  }

  .certificate-section:not(.is-touch-desktop) .slide-container,
  .certificate-section:not(.is-touch-desktop) .cert-photo-area,
  .certificate-section:not(.is-touch-desktop) .cert-placeholder {
    border-radius: 10px;
  }

  .certificate-section:not(.is-touch-desktop) .bottom-action {
    margin-top: 2rem;
  }

  .certificate-section:not(.is-touch-desktop) .outline-decor {
    opacity: 0.5;
    transform: scale(0.8);
  }

  .certificate-section:not(.is-touch-desktop) .decor-cert {
    left: 2%;
    top: 14%;
  }

  .certificate-section:not(.is-touch-desktop) .decor-medal {
    right: 2%;
    top: 12%;
  }
}

</style>
