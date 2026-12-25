<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { Check, Heart, ImageOff, Plus, SearchX, ShieldCheck } from 'lucide-vue-next'
import ProductEmptyState from '../../../components/ProductEmptyState.vue'
import ProductSkeleton from '../../../components/ProductSkeleton.vue'
import type { MediaLibraryAsset } from '../../../types/mediaLibrary'
import { isVideoMediaSource, videoPosterSrc } from '../../../utils/videoMediaPlayer'

const props = defineProps<{
  assets: MediaLibraryAsset[]
  selectedIds: string[]
  primaryId?: string | null
  busy?: boolean
  showUploadCard?: boolean
  uploading?: boolean
  uploadProgress?: number | null
  uploadAccept?: string
}>()

const hasDeterminateProgress = computed(() => (
  typeof props.uploadProgress === 'number' && Number.isFinite(props.uploadProgress)
))
const displayPercent = computed(() => (
  hasDeterminateProgress.value
    ? Math.min(100, Math.max(0, Math.round(props.uploadProgress ?? 0)))
    : 0
))

const emit = defineEmits<{
  select: [asset: MediaLibraryAsset, mode: 'replace' | 'toggle' | 'range']
  activate: [asset: MediaLibraryAsset]
  favorite: [asset: MediaLibraryAsset]
  upload: [file: File]
  reset: []
}>()

const viewport = ref<HTMLElement | null>(null)
const viewportWidth = ref(0)
const viewportHeight = ref(0)
const scrollTop = ref(0)
let resizeObserver: ResizeObserver | null = null
let resizeFrameRequest = 0

const GAP = 16
const MIN_CARD_WIDTH = 228
const ROW_HEIGHT = 276
const OVERSCAN = 2

const uploadSlotCount = computed(() => (props.showUploadCard ? 1 : 0))
const totalItems = computed(() => props.assets.length + uploadSlotCount.value)
const columns = computed(() => Math.max(1, Math.floor((viewportWidth.value + GAP) / (MIN_CARD_WIDTH + GAP))))
const cardWidth = computed(() => Math.max(MIN_CARD_WIDTH, (viewportWidth.value - GAP * (columns.value - 1)) / columns.value))
const rowCount = computed(() => Math.ceil(totalItems.value / columns.value))
const canvasHeight = computed(() => Math.max(viewportHeight.value, rowCount.value * ROW_HEIGHT))
const startRow = computed(() => Math.max(0, Math.floor(scrollTop.value / ROW_HEIGHT) - OVERSCAN))
const endRow = computed(() => Math.min(rowCount.value, Math.ceil((scrollTop.value + viewportHeight.value) / ROW_HEIGHT) + OVERSCAN))
const visibleAssets = computed(() => {
  const offset = uploadSlotCount.value
  const assetStart = Math.max(0, startRow.value * columns.value - offset)
  const assetEnd = Math.max(0, endRow.value * columns.value - offset)
  return props.assets.slice(assetStart, assetEnd).map((asset, localOffset) => ({
    asset,
    index: assetStart + localOffset + offset
  }))
})

function handleUploadCardClick(event: MouseEvent): void {
  if (props.uploading) event.preventDefault()
}

function handleUploadChange(event: Event): void {
  const input = event.target as HTMLInputElement
  if (props.uploading) {
    input.value = ''
    return
  }
  const file = input.files?.[0]
  input.value = ''
  if (file) emit('upload', file)
}

function updateMetrics(): void {
  if (!viewport.value) return
  const nextWidth = viewport.value.clientWidth
  const nextHeight = viewport.value.clientHeight
  if (viewportWidth.value !== nextWidth) viewportWidth.value = nextWidth
  if (viewportHeight.value !== nextHeight) viewportHeight.value = nextHeight
}

function scheduleMetrics(): void {
  if (resizeFrameRequest) return
  resizeFrameRequest = requestAnimationFrame(() => {
    resizeFrameRequest = 0
    updateMetrics()
  })
}

function cardStyle(index: number): Record<string, string> {
  const column = index % columns.value
  const row = Math.floor(index / columns.value)
  return {
    width: `${cardWidth.value}px`,
    transform: `translate(${column * (cardWidth.value + GAP)}px, ${row * ROW_HEIGHT}px)`
  }
}

function selectionMode(event: MouseEvent): 'replace' | 'toggle' | 'range' {
  if (event.shiftKey) return 'range'
  if (event.ctrlKey || event.metaKey) return 'toggle'
  return 'replace'
}

function select(asset: MediaLibraryAsset, event: MouseEvent): void {
  emit('select', asset, selectionMode(event))
}

function scrollIndexIntoView(index: number): void {
  if (!viewport.value) return
  const top = Math.floor(index / columns.value) * ROW_HEIGHT
  const bottom = top + ROW_HEIGHT
  if (top < viewport.value.scrollTop) viewport.value.scrollTop = top
  else if (bottom > viewport.value.scrollTop + viewport.value.clientHeight) viewport.value.scrollTop = bottom - viewport.value.clientHeight
}

function handleKeydown(event: KeyboardEvent, asset: MediaLibraryAsset): void {
  const index = props.assets.findIndex((candidate) => candidate.id === asset.id)
  if (index < 0) return
  let nextIndex = index
  if (event.key === 'ArrowRight') nextIndex += 1
  else if (event.key === 'ArrowLeft') nextIndex -= 1
  else if (event.key === 'ArrowDown') nextIndex += columns.value
  else if (event.key === 'ArrowUp') nextIndex -= columns.value
  else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = props.assets.length - 1
  else if (event.key === 'Enter') {
    event.preventDefault()
    emit('activate', asset)
    return
  } else if (event.key === ' ') {
    event.preventDefault()
    emit('select', asset, event.shiftKey ? 'range' : (event.ctrlKey || event.metaKey ? 'toggle' : 'replace'))
    return
  } else return
  event.preventDefault()
  nextIndex = Math.max(0, Math.min(props.assets.length - 1, nextIndex))
  const next = props.assets[nextIndex]
  if (!next) return
  emit('select', next, event.shiftKey ? 'range' : 'replace')
  scrollIndexIntoView(nextIndex)
  void nextTick(() => document.querySelector<HTMLElement>(`[data-asset-card-id="${CSS.escape(next.id)}"]`)?.focus())
}

function beginDrag(event: DragEvent, asset: MediaLibraryAsset): void {
  if (!event.dataTransfer) return
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData('application/x-portfolio-asset', asset.id)
  event.dataTransfer.setData('text/plain', asset.id)
}

function formatBytes(value: number | null): string {
  if (value === null) return 'Unknown size'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

function resolution(asset: MediaLibraryAsset): string {
  return asset.width && asset.height ? `${asset.width} × ${asset.height}` : 'Resolution unknown'
}

function aspectRatio(asset: MediaLibraryAsset): string {
  if (!asset.width || !asset.height) return '—'
  const divisor = greatestCommonDivisor(asset.width, asset.height)
  return `${Math.round(asset.width / divisor)}:${Math.round(asset.height / divisor)}`
}

function greatestCommonDivisor(left: number, right: number): number {
  let a = Math.round(left)
  let b = Math.round(right)
  while (b) [a, b] = [b, a % b]
  return Math.max(a, 1)
}

onMounted(() => {
  resizeObserver = new ResizeObserver(scheduleMetrics)
  if (viewport.value) resizeObserver.observe(viewport.value)
  updateMetrics()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  if (resizeFrameRequest) cancelAnimationFrame(resizeFrameRequest)
})
</script>

<template>
  <div
    ref="viewport"
    class="asset-grid-viewport"
    role="grid"
    aria-label="Media assets"
    :aria-rowcount="rowCount"
    :aria-colcount="columns"
    :aria-busy="busy"
    @scroll="scrollTop = ($event.currentTarget as HTMLElement).scrollTop"
  >
    <ProductSkeleton v-if="busy && !assets.length" class="asset-grid-loading" variant="cards" :count="6" label="Loading media assets" />
    <div v-else class="asset-grid-canvas" :style="{ height: `${canvasHeight}px` }">
      <label
        v-if="showUploadCard && startRow === 0"
        class="asset-card asset-upload-card"
        :class="{ 'is-uploading': uploading }"
        :style="cardStyle(0)"
        :aria-disabled="uploading ? 'true' : undefined"
        :aria-busy="uploading ? 'true' : undefined"
        role="gridcell"
        aria-rowindex="1"
        aria-colindex="1"
        data-asset-upload-card="true"
        @click="handleUploadCardClick"
      >
        <input
          type="file"
          :accept="uploadAccept"
          :disabled="uploading"
          aria-label="Upload new image to Media Library"
          @change="handleUploadChange"
        />
        <span class="asset-upload-plus" aria-hidden="true"><Plus :size="36" :stroke-width="1.8" /></span>
        <strong>{{ uploading ? 'Uploading...' : 'Upload to Library' }}</strong>
        <div v-if="uploading" class="upload-progress-row" role="progressbar" :aria-valuenow="displayPercent" aria-valuemin="0" aria-valuemax="100" aria-label="Uploading progress">
          <div class="upload-progress-track">
            <span
              class="upload-progress-bar"
              :class="{ 'is-determinate': hasDeterminateProgress }"
              :style="hasDeterminateProgress ? { width: `${Math.max(4, displayPercent)}%` } : undefined"
            />
          </div>
          <span class="upload-progress-pct">{{ displayPercent }}%</span>
        </div>
        <small>{{ uploadAccept?.includes('video') ? 'MP4, WEBM, MOV · maks 40 MB' : 'WEBP or GIF · then click Add Image' }}</small>
      </label>
      <article
        v-for="item in visibleAssets"
        :key="item.asset.id"
        class="asset-card"
        :class="{ 'is-selected': selectedIds.includes(item.asset.id) }"
        :style="cardStyle(item.index)"
        role="gridcell"
        :aria-selected="selectedIds.includes(item.asset.id)"
        :aria-rowindex="Math.floor(item.index / columns) + 1"
        :aria-colindex="(item.index % columns) + 1"
        :aria-label="`${item.asset.name}, ${resolution(item.asset)}, ${formatBytes(item.asset.fileSize)}, ${item.asset.usageCount} usages`"
        :tabindex="primaryId === item.asset.id || (!primaryId && item.index === 0) ? 0 : -1"
        :data-asset-card-id="item.asset.id"
        draggable="true"
        @click="select(item.asset, $event)"
        @dblclick="emit('activate', item.asset)"
        @keydown="handleKeydown($event, item.asset)"
        @dragstart="beginDrag($event, item.asset)"
      >
        <div class="asset-thumbnail">
          <video v-if="(item.asset.thumbnailUrl || item.asset.sourceUrl) && isVideoMediaSource(item.asset.sourceUrl, item.asset.mimeType)" :src="videoPosterSrc(item.asset.thumbnailUrl || item.asset.sourceUrl)" muted preload="metadata" playsinline />
          <img v-else-if="item.asset.thumbnailUrl" :src="item.asset.thumbnailUrl" :alt="item.asset.name" loading="lazy" decoding="async" />
          <ImageOff v-else :size="34" aria-hidden="true" />
          <span v-if="selectedIds.includes(item.asset.id)" class="asset-selected-badge" aria-hidden="true"><Check :size="13" :stroke-width="3" />Selected</span>
          <span class="asset-kind">{{ isVideoMediaSource(item.asset.sourceUrl, item.asset.mimeType) ? 'VIDEO' : item.asset.kind }}</span>
          <button
            type="button"
            class="favorite-button"
            :class="{ active: item.asset.isFavorite }"
            :aria-label="item.asset.isFavorite ? `Remove ${item.asset.name} from media favorites` : `Add ${item.asset.name} to media favorites`"
            :aria-pressed="item.asset.isFavorite"
            @click.stop="emit('favorite', item.asset)"
          ><Heart :size="16" :fill="item.asset.isFavorite ? 'currentColor' : 'none'" /></button>
        </div>
        <div class="asset-card-body">
          <strong :title="item.asset.name">{{ item.asset.name }}</strong>
          <span>{{ resolution(item.asset) }} · {{ aspectRatio(item.asset) }}</span>
          <span>{{ formatBytes(item.asset.fileSize) }} · {{ item.asset.usageCount }} {{ item.asset.usageCount === 1 ? 'usage' : 'usages' }}</span>
          <small :class="`safety-${item.asset.safety}`"><ShieldCheck :size="12" />{{ item.asset.safeToDelete ? 'Safe to delete' : item.asset.location }}</small>
        </div>
      </article>
    </div>
    <ProductEmptyState v-if="!assets.length && !busy && !showUploadCard" compact title="No assets found" description="No media matches the current search and filter selection." eyebrow="Asset Library" :icon="SearchX">
      <button type="button" @click="emit('reset')">Clear filters</button>
    </ProductEmptyState>
  </div>
</template>

<style scoped>
.asset-grid-viewport { position: relative; min-height: 360px; height: 100%; overflow: auto; overscroll-behavior: contain; outline: none; scrollbar-gutter: stable; }
.asset-grid-canvas { position: relative; min-width: 100%; }
.asset-card { position: absolute; top: 0; left: 0; height: 258px; overflow: hidden; border: 1px solid rgba(91,67,57,.14); border-radius: 17px; background: rgba(255,253,247,.92); color: #4e3932; box-shadow: 0 .2rem .6rem rgba(73,54,47,.04); cursor: pointer; transition: border-color .16s ease, box-shadow .16s ease, transform .16s ease; box-sizing: border-box; }
.asset-card:hover { border-color: rgba(184,91,105,.45); box-shadow: 0 .65rem 1.4rem rgba(73,54,47,.11); }
.asset-card.is-selected { border: 3px solid #9e2a3b; background: #fff1ee; box-shadow: 0 0 0 4px rgba(158,42,59,.28), 0 .85rem 1.8rem rgba(73,54,47,.18); z-index: 2; }
.asset-card.is-selected .asset-thumbnail::after { content: ''; position: absolute; inset: 0; border-radius: 13px 13px 0 0; box-shadow: inset 0 0 0 2.5px rgba(255,255,255,.72); pointer-events: none; }
.asset-selected-badge { position: absolute; top: .5rem; left: .5rem; z-index: 3; display: inline-flex; align-items: center; gap: .22rem; padding: .24rem .55rem; border-radius: 999px; background: #9e2a3b; color: #fff; font-size: .64rem; font-weight: 800; letter-spacing: .04em; box-shadow: 0 2px 8px rgba(49,37,32,.36); pointer-events: none; }
.asset-card:focus-visible { outline: 3px solid rgba(184,91,105,.38); outline-offset: 2px; }
.asset-thumbnail { position: relative; display: grid; place-items: center; height: 164px; overflow: hidden; background: linear-gradient(135deg,#f0e9dc,#ddd2c0); color: #9d887d; }
.asset-thumbnail img,.asset-thumbnail video { width: 100%; height: 100%; object-fit: cover; display: block; }
.upload-progress-row { display: flex; align-items: center; gap: .5rem; width: 84%; }
.upload-progress-track { flex: 1; height: 6px; border-radius: 999px; background: rgba(184,91,105,.16); overflow: hidden; }
.upload-progress-bar { display: block; width: 45%; height: 100%; border-radius: 999px; background: #a64c5c; animation: upload-indeterminate 1.1s ease-in-out infinite; }
.upload-progress-bar.is-determinate { animation: none; transition: width .16s ease; }
.upload-progress-pct { min-width: 2.35rem; text-align: right; font-size: .72rem; font-weight: 800; font-variant-numeric: tabular-nums; color: #7a3e48; white-space: nowrap; }
@keyframes upload-indeterminate { 0% { transform: translateX(-100%); } 100% { transform: translateX(240%); } }
.asset-kind { position: absolute; left: .55rem; bottom: .5rem; padding: .22rem .45rem; border-radius: 999px; background: rgba(50,38,33,.78); color: #fff; font-size: .56rem; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
.favorite-button { position: absolute; top: .5rem; right: .5rem; display: grid; place-items: center; width: 2rem; height: 2rem; border: 1px solid rgba(255,255,255,.8); border-radius: 50%; background: rgba(255,253,247,.92); color: #7e6a60; cursor: pointer; }
.favorite-button.active { color: #b14d61; }
.favorite-button:focus-visible { outline: 3px solid rgba(184,91,105,.4); outline-offset: 2px; }
.asset-card-body { display: grid; gap: .2rem; padding: .72rem .78rem; }
.asset-card-body strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .78rem; }
.asset-card-body span { color: #8c7568; font-size: .62rem; }
.asset-card-body small { display: inline-flex; align-items: center; gap: .22rem; width: fit-content; color: #8a7064; font-size: .58rem; font-weight: 800; }
.asset-card-body .safety-safe { color: #557a61; }
.asset-card-body .safety-published { color: #9f5964; }
.asset-upload-card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .55rem; padding: 1.25rem; border: 2px dashed rgba(184,91,105,.45); background: rgba(255,250,244,.85); color: #8d4b57; text-align: center; }
.asset-upload-card:hover { border-color: #b85b69; background: #fff4ec; }
.asset-upload-card.is-uploading { opacity: .8; cursor: not-allowed; pointer-events: none; border-style: solid; border-color: rgba(184,91,105,.38); background: #fff6f2; }
.asset-upload-card.is-uploading .asset-upload-plus { opacity: .45; }
.asset-upload-card input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.asset-upload-plus { display: grid; place-items: center; width: 64px; height: 64px; border-radius: 50%; border: 1.5px dashed rgba(184,91,105,.55); background: rgba(255,255,255,.92); color: #a64c5c; }
.asset-upload-card strong { font-size: .82rem; font-weight: 800; color: #5b3d35; }
.asset-upload-card small { font-size: .64rem; color: #927b70; }
.asset-grid-loading { padding:.8rem; }
@media (prefers-reduced-motion: reduce) { .asset-card { transition: none; } }
</style>
