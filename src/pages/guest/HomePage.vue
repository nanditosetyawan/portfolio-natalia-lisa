<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onUnmounted, onUpdated, ref, watch } from 'vue'
import GuestNavbar from '../../components/GuestNavbar.vue'
import PortfolioSection from '../../sections/portfolio/PortfolioSection.vue'
import AboutSection from '../../sections/about/AboutSection.vue'
import EducationGlobal from '../../components/EducationGlobal.vue'
import ExperienceSection from '../../sections/experience/ExperienceSection.vue'
import CertificateSection from '../../sections/certificate/CertificateSection.vue'
import ContactSection from '../../sections/contact/ContactSection.vue'
import { useSiteStore } from '../../stores/site'
import {
  activeGuestEditorSnapshot,
  initializePublishedRuntime,
  subscribePublishedRuntimeInvalidation
} from '../../runtime/publishedRuntime'
import { applyPublishedSnapshotDom } from '../../runtime/publishedSnapshotDom'
import { provideSnapshotDomReapply, SNAPSHOT_DOM_REAPPLY_KEY } from '../../editor/propertyRuntime'
import { responsiveBreakpointForWidth, responsiveSnapshotEntityId, type ResponsiveBreakpoint } from '../../editor/responsiveLayout'
import type { EditorSnapshot } from '../../types/editorSnapshot'
import { applyGuestSeo, updateHeroImagePreload } from '../../production/seo'
import { evaluateIsTouchDevice, provideTouchDesktopMode } from '../../composables/useTouchDesktopMode'

const props = defineProps<{ editorPreview?: boolean }>()

const site = useSiteStore()
const isTouchDesktopMode = provideTouchDesktopMode(!props.editorPreview)
const runtimeRoot = ref<HTMLElement | null>(null)
const heroImageSource = computed(() => site.mediaSourceForUsage(site.current.content.profile.mediaUsageId))
let unsubscribeRuntimeInvalidation: (() => void) | null = null
let appliedRuntimeBreakpoint: ResponsiveBreakpoint | null = null
let appliedMobileFlow: boolean | null = null
const guestRuntimeReady = props.editorPreview ? null : initializePublishedRuntime()
const parentDomReapply = props.editorPreview ? inject(SNAPSHOT_DOM_REAPPLY_KEY, null) : null
let reapplyingGuestDom = false

function isCompactMobileViewport(width: number): boolean {
  if (isTouchDesktopMode.value) return false
  return width <= 767 || (evaluateIsTouchDevice() && window.innerHeight <= 500)
}

function applyMobileGeometryGuard(root: HTMLElement, snapshot: EditorSnapshot): void {
  const width = root.clientWidth || window.innerWidth
  if (!isCompactMobileViewport(width)) return
  const scale = Math.min(1, width / 1440)
  for (const el of root.querySelectorAll<HTMLElement>('[data-entity-id], [data-photo-area-id], [data-media-usage-id]')) {
    const id = el.dataset.snapshotInstanceId || el.dataset.entityId || el.dataset.photoAreaId || el.dataset.mediaUsageId
    if (!id || snapshot.layout[responsiveSnapshotEntityId('mobile', id)]) continue
    if (el.dataset.snapshotInstanceId) {
      const layout = snapshot.layout[id]
      const rawW = typeof layout?.width === 'number' ? layout.width : Number.parseFloat(String(layout?.width ?? el.style.width))
      const rawH = typeof layout?.height === 'number' ? layout.height : Number.parseFloat(String(layout?.height ?? el.style.height))
      const rawX = typeof layout?.x === 'number' ? layout.x : 0
      const rawY = typeof layout?.y === 'number' ? layout.y : 0
      const scaledW = Number.isFinite(rawW) && rawW > 0 ? Math.min(width - 24, Math.max(64, Math.round(rawW * scale))) : null
      const scaledH = Number.isFinite(rawH) && rawH > 0 ? Math.max(48, Math.round(rawH * scale)) : null
      if (scaledW) el.style.width = `${scaledW}px`
      if (scaledH) el.style.height = `${scaledH}px`
      const maxX = Math.max(8, width - (scaledW ?? 120) - 8)
      const clampedX = Math.max(8, Math.min(maxX, Math.round(rawX * scale)))
      const clampedY = Math.max(8, Math.round(rawY * scale))
      el.style.translate = `${clampedX}px ${clampedY}px`
      el.style.rotate = ''
      el.style.maxWidth = 'calc(100% - 16px)'
      continue
    }
    el.style.translate = ''
    el.style.rotate = ''
    const pxW = Number.parseFloat(el.style.width)
    if (el.style.width.endsWith('px') && Number.isFinite(pxW) && pxW > width - 24) {
      el.style.width = ''
      el.style.height = ''
    }
  }
}

function reapplyGuestDom(): void {
  if (props.editorPreview || reapplyingGuestDom || !runtimeRoot.value || !activeGuestEditorSnapshot.value) return
  reapplyingGuestDom = true
  try {
    applyPublishedSnapshotDom(runtimeRoot.value, activeGuestEditorSnapshot.value)
    applyMobileGeometryGuard(runtimeRoot.value, activeGuestEditorSnapshot.value)
  } finally {
    reapplyingGuestDom = false
  }
}
if (!props.editorPreview) provideSnapshotDomReapply(reapplyGuestDom)
if (parentDomReapply) {
  onMounted(parentDomReapply)
  onUpdated(parentDomReapply)
} else if (!props.editorPreview) {
  onUpdated(reapplyGuestDom)
}

async function applyPublishedStyles(): Promise<void> {
  await nextTick()
  if (!props.editorPreview && runtimeRoot.value && activeGuestEditorSnapshot.value) {
    applyPublishedSnapshotDom(runtimeRoot.value, activeGuestEditorSnapshot.value)
    applyMobileGeometryGuard(runtimeRoot.value, activeGuestEditorSnapshot.value)
    const width = runtimeRoot.value.clientWidth || window.innerWidth
    appliedRuntimeBreakpoint = responsiveBreakpointForWidth(width)
    appliedMobileFlow = isCompactMobileViewport(width)
  }
}

function handleRuntimeResize(): void {
  if (props.editorPreview || !runtimeRoot.value || !activeGuestEditorSnapshot.value) return
  const width = runtimeRoot.value.clientWidth || window.innerWidth
  const next = responsiveBreakpointForWidth(width)
  const nextMobileFlow = isCompactMobileViewport(width)
  if (next !== appliedRuntimeBreakpoint || nextMobileFlow !== appliedMobileFlow) void applyPublishedStyles()
}

async function retryPublishedRuntime(): Promise<void> {
  site.publishedRuntimeStatus = 'loading'
  await initializePublishedRuntime({ force: true })
  await applyPublishedStyles()
}

onMounted(async () => {
  if (guestRuntimeReady) await guestRuntimeReady
  await applyPublishedStyles()
  if (!props.editorPreview) unsubscribeRuntimeInvalidation = subscribePublishedRuntimeInvalidation()
  if (!props.editorPreview) window.addEventListener('resize', handleRuntimeResize, { passive: true })
})
onUnmounted(() => {
  unsubscribeRuntimeInvalidation?.()
  window.removeEventListener('resize', handleRuntimeResize)
})
watch(activeGuestEditorSnapshot, applyPublishedStyles)
watch(isTouchDesktopMode, () => { void applyPublishedStyles() })
watch(heroImageSource, (source) => {
  if (!props.editorPreview) updateHeroImagePreload(source)
}, { immediate: true })
watch([
  () => site.current,
  () => site.guestRuntimeSource,
  () => site.publishedRevisionNumber,
  () => site.publishedAt
], () => {
  if (!props.editorPreview) applyGuestSeo({
    site: site.current,
    source: site.guestRuntimeSource,
    revisionNumber: site.publishedRevisionNumber,
    publishedAt: site.publishedAt
  })
}, { deep: true, immediate: true })

function focusMainContent(): void {
  const main = document.getElementById('main')
  main?.focus({ preventScroll: true })
  main?.scrollIntoView({ block: 'start' })
}

function mediaSourceType(source: string): string {
  if (!source) return 'empty'
  if (source.startsWith('blob:')) return 'temporary-object-url'
  if (source.startsWith('data:')) return 'embedded-data'
  if (source.includes('/storage/v1/object/public/')) return 'public-storage'
  if (source.includes('/storage/v1/object/sign/')) return 'signed-storage'
  if (/^https?:/i.test(source)) return 'external-url'
  if (/^\/?(?:draft|published)\//i.test(source)) return 'storage-path'
  return 'application-asset'
}

function mediaCanonicalPath(image: HTMLImageElement): string | null {
  if (image.dataset.mediaCanonicalPath) return image.dataset.mediaCanonicalPath
  try {
    const match = new URL(image.currentSrc || image.src, location.href).pathname.match(/\/storage\/v1\/object\/(?:public|sign)\/[^/]+\/(.+)$/)
    return match?.[1] ? decodeURIComponent(match[1]) : null
  } catch {
    return null
  }
}

function mediaDiagnostic(image: HTMLImageElement) {
  const usage = site.current.mediaUsages.find((candidate) => candidate.id === image.dataset.mediaUsageId)
  return {
    entityId: image.dataset.entityId ?? image.dataset.mediaUsageId ?? image.dataset.photoAreaId ?? null,
    instanceId: image.dataset.snapshotInstanceId ?? null,
    assetId: image.dataset.mediaAssetId ?? usage?.mediaAssetId ?? null,
    canonicalPath: mediaCanonicalPath(image),
    sourceType: mediaSourceType(image.currentSrc || image.src)
  }
}

function handleMediaLoad(event: Event): void {
  if (!(event.target instanceof HTMLImageElement)) return
  event.target.dataset.mediaLoadState = 'loaded'
  event.target.removeAttribute('aria-invalid')
}

function handleMediaLoadError(event: Event): void {
  if (!(event.target instanceof HTMLImageElement)) return
  event.target.dataset.mediaLoadState = 'error'
  event.target.setAttribute('aria-invalid', 'true')
  const detail = mediaDiagnostic(event.target)
  window.dispatchEvent(new CustomEvent('portfolio:media-load-error', { detail }))
  if (import.meta.env.DEV) console.warn('[media-load-error]', detail)
}
</script>

<template>
  <a v-if="!editorPreview" class="skip-link" href="#main" @click.prevent="focusMainContent">Skip to main content</a>
  <div
    v-if="editorPreview || site.publishedRuntimeStatus === 'ready'"
    ref="runtimeRoot"
    class="guest-home"
    :class="{ 'is-touch-desktop-mode': isTouchDesktopMode }"
    @load.capture="handleMediaLoad"
    @error.capture="handleMediaLoadError"
  >
    <GuestNavbar :editor-preview="editorPreview" />
    <PortfolioSection />
    <AboutSection />
    <EducationGlobal />
    <ExperienceSection :editor-preview="editorPreview" />
    <CertificateSection :editor-preview="editorPreview" />
    <ContactSection />
  </div>
  <main v-else class="published-runtime-state" :aria-busy="site.publishedRuntimeStatus === 'loading'">
    <p class="published-runtime-kicker">Portfolio</p>
    <h1>{{ site.publishedRuntimeStatus === 'loading' ? 'Loading published site…' : 'Published site is temporarily unavailable.' }}</h1>
    <p v-if="site.publishedRuntimeStatus !== 'loading'">The Guest Runtime did not fall back to Draft or editable content.</p>
    <button v-if="site.publishedRuntimeStatus === 'error'" type="button" @click="retryPublishedRuntime">Retry</button>
  </main>
</template>

<style scoped>
.guest-home {
  min-height: 100vh;
}

.skip-link { position: fixed; z-index: 12000; top: .75rem; left: .75rem; transform: translateY(-180%); border-radius: 999px; padding: .65rem 1rem; background: #5a3e35; color: #fff; font-weight: 800; text-decoration: none; transition: transform .15s ease; }
.skip-link:focus { transform: translateY(0); outline: 3px solid #fff; outline-offset: 2px; }

.published-runtime-state {
  min-height: 100vh;
  display: grid;
  place-content: center;
  gap: .75rem;
  padding: 2rem;
  text-align: center;
  color: #5a3e35;
  background: #f6f4e8;
}
.published-runtime-state h1,
.published-runtime-state p { margin: 0; }
.published-runtime-kicker { color: #b85b69; font-size: .75rem; font-weight: 800; letter-spacing: .18em; text-transform: uppercase; }
.published-runtime-state button { justify-self: center; padding: .65rem 1.15rem; border: 1px solid #d7b9ae; border-radius: 999px; color: #5a3e35; background: #fffaf4; cursor: pointer; }
</style>
