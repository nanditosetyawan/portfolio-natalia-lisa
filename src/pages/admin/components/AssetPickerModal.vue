<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Search, X } from 'lucide-vue-next'
import { EDITOR_IMAGE_FILE_ACCEPT, VIDEO_MEDIA_FILE_ACCEPT, isCertificateDocumentAsset, validateMediaUploadFile } from '../../../lib/mediaUploadRules'
import { useMediaLibraryStore } from '../../../stores/mediaLibrary'
import type { MediaLibraryAsset, MediaLibraryFilter } from '../../../types/mediaLibrary'
import AssetVirtualGrid from './AssetVirtualGrid.vue'

const props = withDefaults(defineProps<{
  open: boolean
  targetLabel?: string
  currentAssetId?: string | null
  mode?: 'insert' | 'replace' | 'browse'
  category?: 'image' | 'document' | 'video'
  allowUpload?: boolean
  centered?: boolean
  eyebrow?: string
  customTitle?: string
  customDescription?: string
  customActionLabel?: string
}>(), { mode: 'insert', category: 'image', allowUpload: true, centered: false })

const emit = defineEmits<{
  close: []
  apply: [asset: MediaLibraryAsset]
}>()

const library = useMediaLibraryStore()
const panel = ref<HTMLElement | null>(null)
const search = ref('')
const filter = ref<MediaLibraryFilter>('all')
const selectedId = ref<string | null>(null)
const uploadError = ref('')
const uploading = ref(false)

const tabs = computed<Array<{ value: MediaLibraryFilter; label: string }>>(() => (
  props.category === 'document'
    ? [
        { value: 'all', label: 'Semua' },
        { value: 'favorites', label: 'Favorit' },
        { value: 'recent', label: 'Terbaru' }
      ]
    : [
        { value: 'all', label: 'All' },
        { value: 'favorites', label: 'Favorites' },
        { value: 'recent', label: 'Recent' }
      ]
))
const searchPlaceholder = computed(() => (
  props.category === 'document'
    ? 'Cari nama atau file sertifikat...'
    : 'Search name, type, usage or folder'
))
const cancelLabel = computed(() => (props.category === 'document' ? 'Batal' : 'Cancel'))

const assets = computed(() => library
  .queryAssets({ search: search.value, filter: filter.value, sort: 'newest' })
  .filter((asset) => {
    if (props.category === 'document') return isCertificateDocumentAsset(asset)
    if (props.category === 'video') return asset.mimeType.startsWith('video/')
    return props.mode === 'browse' || (asset.mimeType.startsWith('image/') && !isCertificateDocumentAsset(asset))
  }))
const selectedAsset = computed(() => assets.value.find((asset) => asset.id === selectedId.value) ?? library.assets.find((asset) => asset.id === selectedId.value) ?? null)
const eyebrowText = computed(() => props.eyebrow || (props.category === 'document' ? 'Galeri Dokumen' : 'Asset Library'))
const title = computed(() => props.customTitle || (props.mode === 'browse'
  ? 'Browse Media'
  : props.mode === 'replace' && props.currentAssetId
    ? 'Replace Selected Image'
    : 'Choose from Media'))
const description = computed(() => props.customDescription || (props.mode === 'browse'
  ? 'Browse reusable assets in the existing Media Library.'
  : props.mode === 'replace'
    ? `Choose or upload an asset for ${props.targetLabel || 'the selected image'}. Its layout and styling will be preserved.`
    : `Add an existing asset as another image in ${props.targetLabel ? `${props.targetLabel}'s section` : 'the selected section'}.`))
const actionLabel = computed(() => props.customActionLabel || (props.mode === 'browse'
  ? 'Show in Media Library'
  : props.mode === 'replace'
    ? (props.currentAssetId ? 'Replace Image' : 'Use Image')
    : 'Add Image'))

function selectAsset(asset: MediaLibraryAsset): void {
  selectedId.value = asset.id
}

function applyAsset(asset = selectedAsset.value): void {
  if (asset) emit('apply', asset)
}

async function handlePickerFileUpload(file: File): Promise<void> {
  if (uploading.value || library.mutating) return
  uploadError.value = ''
  uploading.value = true
  try {
    validateMediaUploadFile(file, props.category === 'video' ? 'video' : 'image')
    const asset = await library.upload(file, props.category === 'video' ? { category: 'video' } : {})
    // Add to Media Library only; user explicitly adds it to the Editor via Add Image / double-click.
    search.value = ''
    filter.value = 'all'
    selectedId.value = asset.id
  } catch (error) {
    uploadError.value = error instanceof Error ? error.message : 'Image upload failed.'
  } finally {
    uploading.value = false
  }
}

function resetView(): void {
  search.value = ''
  filter.value = 'all'
}

function handleDialogKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}

function syncInitialSelection(): void {
  const preferred = props.currentAssetId && assets.value.some((asset) => asset.id === props.currentAssetId)
    ? props.currentAssetId
    : assets.value[0]?.id ?? null
  selectedId.value = preferred
}

watch(() => props.open, async (open) => {
  if (!open) return
  uploadError.value = ''
  syncInitialSelection()
  if (!library.lastLoadedAt && !library.loading) {
    try { await library.refresh() } catch { /* Error is rendered in the picker. */ }
  }
  if (!selectedId.value) syncInitialSelection()
  await nextTick()
  panel.value?.focus()
})

watch(assets, (nextAssets) => {
  if (!props.open || nextAssets.length === 0) return
  if (!selectedId.value || !nextAssets.some((asset) => asset.id === selectedId.value)) {
    syncInitialSelection()
  }
})
</script>

<template>
  <div v-if="open" class="asset-picker-layer" :class="{ 'is-centered': centered }" @keydown="handleDialogKeydown" @click.self="centered && emit('close')">
    <section ref="panel" class="asset-picker" data-lenis-prevent role="dialog" :aria-modal="centered ? 'true' : 'false'" aria-labelledby="asset-picker-title" tabindex="-1">
      <header>
        <div>
          <span class="eyebrow">{{ eyebrowText }}</span>
          <h2 id="asset-picker-title">{{ title }}</h2>
          <p>{{ description }}</p>
        </div>
        <button type="button" class="close-button" aria-label="Close asset picker" @click="emit('close')"><X :size="18" /></button>
      </header>

      <label class="picker-search">
        <Search :size="16" aria-hidden="true" />
        <span class="sr-only">Search media</span>
        <input v-model="search" type="search" :placeholder="searchPlaceholder" autofocus />
      </label>

      <nav class="picker-tabs" aria-label="Asset picker filters">
        <button v-for="tab in tabs" :key="tab.value" type="button" :class="{ active: filter === tab.value }" :aria-pressed="filter === tab.value" @click="filter = tab.value">{{ tab.label }}</button>
      </nav>

      <p v-if="library.error" class="picker-error" role="alert">{{ library.error }} <button type="button" @click="void library.refresh()">Retry</button></p>
      <p v-if="uploadError" class="picker-error" role="alert">{{ uploadError }}</p>

      <div class="picker-grid">
        <AssetVirtualGrid
          :assets="assets"
          :selected-ids="selectedId ? [selectedId] : []"
          :primary-id="selectedId"
          :busy="library.loading"
          :show-upload-card="allowUpload && mode !== 'browse'"
          :uploading="uploading || library.mutating"
          :upload-progress="library.uploadProgress"
          :upload-accept="props.category === 'video' ? VIDEO_MEDIA_FILE_ACCEPT : EDITOR_IMAGE_FILE_ACCEPT"
          @select="selectAsset($event)"
          @activate="applyAsset($event)"
          @favorite="library.toggleFavorite($event.id)"
          @upload="void handlePickerFileUpload($event)"
          @reset="resetView"
        />
      </div>

      <footer>
        <div v-if="selectedAsset" class="picker-selection">
          <img v-if="selectedAsset.thumbnailUrl" :src="selectedAsset.thumbnailUrl" alt="" />
          <span><strong>{{ selectedAsset.name }}</strong><small>{{ selectedAsset.location }} · {{ selectedAsset.usageCount }} usages</small></span>
        </div>
        <span v-else class="picker-selection-empty">
          {{ allowUpload ? 'Select an asset or click + to upload' : 'Pilih gambar WEBP dari Galeri Dokumen' }}
        </span>
        <div class="picker-actions">
          <button type="button" @click="emit('close')">{{ cancelLabel }}</button>
          <button type="button" class="primary" :disabled="!selectedAsset" @click="applyAsset()">{{ actionLabel }}</button>
        </div>
      </footer>
    </section>
  </div>
</template>

<style scoped>
.asset-picker-layer { position: fixed; z-index: 2600; inset: 0; display: flex; justify-content: flex-end; padding: 1rem; pointer-events: none; background: linear-gradient(90deg,transparent 25%,rgba(49,37,32,.08)); }
.asset-picker-layer.is-centered { justify-content: center; align-items: center; pointer-events: auto; background: rgba(17, 17, 19, 0.34); backdrop-filter: blur(6px) grayscale(1); }
.asset-picker-layer.is-centered .asset-picker { height: min(700px,calc(100vh - 2.5rem)); }
.asset-picker { display: grid; grid-template-rows: auto auto auto minmax(260px,1fr) auto; gap: .8rem; width: min(720px,calc(100vw - 2rem)); min-height: 0; padding: 1.1rem; border: 1px solid rgba(91,67,57,.16); border-radius: 22px; background: #f8f4eb; color: #4e3932; box-shadow: 0 1.5rem 4rem rgba(49,37,32,.24); pointer-events: auto; outline: none; }
.asset-picker > header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
.asset-picker h2 { margin: .12rem 0 .18rem; font: 700 1.45rem/1.1 Georgia,serif; }
.asset-picker p { margin: 0; color: #8a7468; font-size: .72rem; }
.eyebrow { color: #b05b68; font-size: .58rem; font-weight: 900; letter-spacing: .13em; text-transform: uppercase; }
.close-button { display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border: 1px solid rgba(91,67,57,.14); border-radius: 50%; background: #fffdf8; color: inherit; cursor: pointer; }
.picker-search { display: flex; align-items: center; gap: .55rem; padding: .65rem .75rem; border: 1px solid rgba(91,67,57,.17); border-radius: 12px; background: #fffdf8; color: #9b8277; }
.picker-search input { min-width: 0; flex: 1; border: 0; outline: 0; background: transparent; color: #4e3932; font: 500 .76rem system-ui; }
.picker-tabs { display: flex; gap: .4rem; }
.picker-tabs button { border: 1px solid rgba(91,67,57,.13); border-radius: 999px; padding: .38rem .7rem; background: rgba(255,253,248,.8); color: #795f55; font-size: .65rem; font-weight: 800; cursor: pointer; }
.picker-tabs button.active { border-color: #b85b69; background: #f4dfe0; color: #8f3e4c; }
.picker-grid { min-height: 0; overflow: hidden; }
.picker-error { padding: .55rem .65rem; border-radius: 10px; background: #fff0eb; color: #954c4c !important; }.picker-error button { border: 0; background: transparent; color: inherit; text-decoration: underline; cursor: pointer; }
.asset-picker > footer { display: flex; align-items: center; justify-content: space-between; gap: .75rem; padding-top: .75rem; border-top: 1px solid rgba(91,67,57,.12); }
.picker-selection { display: flex; align-items: center; gap: .55rem; min-width: 0; }.picker-selection img { width: 42px; height: 42px; object-fit: cover; border-radius: 9px; }.picker-selection span { display: grid; min-width: 0; }.picker-selection strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .72rem; }.picker-selection small,.picker-selection-empty { color: #927d72; font-size: .62rem; }
.picker-actions { display: flex; gap: .45rem; }.picker-actions button { border: 1px solid rgba(91,67,57,.15); border-radius: 10px; padding: .58rem .9rem; background: #fffdf8; color: #604941; font-weight: 800; cursor: pointer; }.picker-actions button.primary { border-color: #a64c5c; background: #a64c5c; color: white; }.picker-actions button:disabled { opacity: .45; cursor: not-allowed; }
.picker-upload-button { position: relative; display: inline-flex; align-items: center; border: 1px solid rgba(91,67,57,.18); border-radius: 10px; padding: .58rem .9rem; background: #fffdf8; color: #604941; font-weight: 800; cursor: pointer; }
.picker-upload-button input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.picker-upload-button.disabled { opacity: .55; cursor: wait; }
.asset-picker button:focus-visible,.asset-picker input:focus-visible { outline: 3px solid rgba(184,91,105,.32); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
@media (max-width: 720px) { .asset-picker-layer { padding: 0; }.asset-picker { width: 100vw; height: 100dvh; border-radius: 0; }.asset-picker > footer { align-items: flex-end; }.picker-selection { max-width: 48%; } }
</style>
