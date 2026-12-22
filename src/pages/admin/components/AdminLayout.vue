<template>
  <div class="admin-layout">
    <AdminSidebar
      :items="sidebarItems"
      :active-path="route.path"
      :is-drawer="true"
      :is-open="sidebarOpen"
      @close="sidebarOpen = false"
      @logout="handleLogout"
    />
    
    <div
      class="dashboard-content"
      :class="{ dimmed: sidebarOpen }"
    >
      <AdminHeader
        :title="pageTitle"
        show-hamburger
        :menu-open="sidebarOpen"
        @toggle-sidebar="sidebarOpen = !sidebarOpen"
      >
        <template v-if="isEditPage">
          <button class="tbar-btn tbar-undo" title="Undo (Ctrl+Z)" aria-label="Undo (Ctrl+Z)" :disabled="!editor.canUndo" @click="handleUndo">
            <Undo />
          </button>
          <button class="tbar-btn tbar-redo" title="Redo (Ctrl+Shift+Z)" aria-label="Redo (Ctrl+Shift+Z)" :disabled="!editor.canRedo" @click="handleRedo">
            <Redo />
          </button>
          <span v-if="editorSaveStatus" class="editor-save-status" :class="{ 'editor-save-status--dirty': editorHasChanges }">
            {{ editorSaveStatus }}
          </span>
          <span v-if="editorPublishStatus" class="editor-publish-status" :class="{ 'editor-publish-status--failed': editorPublishStatus === 'Failed' }">{{ editorPublishStatus }}</span>
          <button class="tbar-btn tbar-save" title="Save Draft (Ctrl+S)" :disabled="isSaving || editor.isPublishing" @click="handleEditorSave">
            <LoaderCircle v-if="isSaving" class="spin" />
            <Save v-else />
            <span>{{ isSaving ? 'Saving…' : 'Save Draft' }}</span>
          </button>
          <button class="tbar-btn tbar-publish" :disabled="publishDisabled" :title="publishDisabledReason" @click="openPublishDialog">
            <LoaderCircle v-if="editor.isPublishing" class="spin" aria-hidden="true" />
            <svg v-else aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6l-6-6z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="8" y1="13" x2="16" y2="13"></line>
              <line x1="8" y1="17" x2="16" y2="17"></line>
              <line x1="8" y1="9" x2="8.5" y2="9"></line>
            </svg>
            <span>{{ editor.isPublishing ? 'Publishing…' : 'Publish' }}</span>
          </button>
        </template>
        <template v-else-if="isManageMediaPage">
          <button
            type="button"
            class="tbar-btn tbar-cleanup"
            data-storage-cleanup-trigger
            @click="showStorageCleanup = true"
          >
            <Trash2 :size="15" aria-hidden="true" />
            <span>Clean Storage</span>
          </button>
        </template>
        <template v-else-if="isMessagesPage">
          <div ref="retentionWrapRef" class="messages-retention-wrap">
            <button
              type="button"
              class="messages-retention-btn"
              aria-label="Informasi penyimpanan pesan"
              :aria-expanded="showRetentionTooltip"
              @click="showRetentionTooltip = !showRetentionTooltip"
              @mouseenter="showRetentionTooltip = true"
              @mouseleave="showRetentionTooltip = false"
            >
              <Info :size="20" aria-hidden="true" />
            </button>
            <Transition name="retention-bubble">
              <div
                v-if="showRetentionTooltip"
                class="messages-retention-bubble"
                role="tooltip"
                @mouseenter="showRetentionTooltip = true"
                @mouseleave="showRetentionTooltip = false"
              >
                <span class="bubble-arrow" aria-hidden="true"></span>
                Pesan anda akan dihapus dalam 30 Hari  kecuali anda menyimpannya
              </div>
            </Transition>
          </div>
        </template>
      </AdminHeader>
      <main class="admin-content" :class="{ 'admin-content--editor': isEditPage, 'admin-content--messages': isMessagesPage }">
        <router-view />
      </main>
    </div>

    <div v-if="showPublishDialog" class="publish-modal-backdrop" role="presentation" @click.self="closePublishDialog">
      <section class="publish-modal" role="dialog" aria-modal="true" aria-labelledby="publish-dialog-title" tabindex="-1" @keydown.esc="closePublishDialog">
        <p class="publish-modal-kicker">Published Runtime</p>
        <h2 id="publish-dialog-title">Publish this saved Draft?</h2>
        <p>Draft #{{ editor.draftRevisionNumber ?? '-' }} remains in the Draft Library. Favorites and Editor history will not be removed.</p>
        <label for="publish-note">Publish note <span>(optional)</span></label>
        <textarea id="publish-note" v-model="publishNote" maxlength="500" rows="3" placeholder="What changed in this revision?"></textarea>
        <ul v-if="editorPublishErrors.length" class="publish-errors" aria-live="assertive">
          <li v-for="error in editorPublishErrors" :key="error">{{ error }}</li>
        </ul>
        <div class="publish-modal-actions">
          <button ref="publishCancelButton" type="button" class="publish-cancel" :disabled="editor.isPublishing" @click="closePublishDialog">Cancel</button>
          <button type="button" class="publish-confirm" :disabled="editor.isPublishing" @click="confirmPublish">
            <LoaderCircle v-if="editor.isPublishing" class="spin" :size="15" aria-hidden="true" />
            <span>{{ editor.isPublishing ? 'Publishing…' : 'Publish atomically' }}</span>
          </button>
        </div>
      </section>
    </div>
    <StorageCleanupDialog
      v-if="isManageMediaPage"
      :open="showStorageCleanup"
      @close="showStorageCleanup = false"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { LoaderCircle, Undo, Redo, Save, Trash2, Info } from 'lucide-vue-next'
import { useAuthStore } from '../../../stores/auth'
import AdminSidebar from './AdminSidebar.vue'
import AdminHeader from './AdminHeader.vue'
import StorageCleanupDialog from './StorageCleanupDialog.vue'
import { editorHasChanges, editorSaveStatus, markEditorChanged, saveEditor } from '../../../composables/useEditorSession'
import { editorPublishErrors, editorPublishStatus, publishEditor, resetEditorPublishFeedback } from '../../../composables/useEditorPublish'
import { collectClientProtectedStoragePaths, runBackgroundStorageCleanup } from '../../../repositories/mediaRepository'
import { useCertificatesStore } from '../../../stores/certificates'
import { useEditorStore } from '../../../stores/editor'
import { useMediaLibraryStore } from '../../../stores/mediaLibrary'
import { useSiteStore } from '../../../stores/site'
import { productFeedback } from '../../../composables/useProductFeedback'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const sidebarOpen = ref(false)
const isSaving = ref(false)
const showPublishDialog = ref(false)
const showStorageCleanup = ref(false)
const showRetentionTooltip = ref(false)
const retentionWrapRef = ref<HTMLElement | null>(null)
const publishNote = ref('')
const publishCancelButton = ref<HTMLButtonElement | null>(null)
const editor = useEditorStore()
const mediaLibrary = useMediaLibraryStore()
const certificatesStore = useCertificatesStore()
const siteStore = useSiteStore()
const BACKGROUND_CLEANUP_IDLE_DELAY_MS = 1500
let backgroundCleanupTimer: ReturnType<typeof setTimeout> | null = null

function handleDocumentClick(event: MouseEvent) {
  if (retentionWrapRef.value && !retentionWrapRef.value.contains(event.target as Node)) {
    showRetentionTooltip.value = false
  }
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && showRetentionTooltip.value) {
    showRetentionTooltip.value = false
  }
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick)
  document.addEventListener('keydown', handleDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick)
  document.removeEventListener('keydown', handleDocumentKeydown)
})

const sidebarItems = [
  { path: '/admin', label: 'Dashboard', icon: 'layout-dashboard' },
  { path: '/admin/edit', label: 'Edit', icon: 'edit' },
  { path: '/admin/drafts', label: 'Drafts', icon: 'file-text' },
  { path: '/admin/certificates', label: 'Manage Certifikat', icon: 'award' },
  { path: '/admin/favorites', label: 'Favorites', icon: 'heart' },
  { path: '/admin/published', label: 'Publish History', icon: 'clock' },
  { path: '/admin/media', label: 'Manage Media', icon: 'image' },
  { path: '/admin/maintenance', label: 'Maintenance', icon: 'wrench' },
  { path: '/admin/messages', label: 'Messages', icon: 'mail' },
  { path: '/admin/contact', label: 'Contact', icon: 'contact' },
]

const handleLogout = async () => {
  await auth.logout()
  await router.replace('/')
}

const handleEditorSave = async () => {
  isSaving.value = true
  try {
    await saveEditor()
    productFeedback.success('Draft saved', `Draft #${editor.draftRevisionNumber ?? 'new'} is safely stored.`)
  } catch (error) {
    productFeedback.error('Draft save failed', error instanceof Error ? error.message : 'Your local changes were kept. Retry when ready.')
  } finally {
    isSaving.value = false
  }
}

const handleUndo = () => {
  if (!editor.canUndo) return
  editor.undo()
  markEditorChanged()
}
const handleRedo = () => {
  if (!editor.canRedo) return
  editor.redo()
  markEditorChanged()
}

const publishDisabled = computed(() => !editor.draftRevisionId || editorHasChanges.value || editor.hasUnsavedChanges || editor.registeredPropertyErrors.length > 0 || isSaving.value || editor.isSavingDraft || editor.isPublishing)
const publishDisabledReason = computed(() => {
  if (editor.registeredPropertyErrors.length) return `Resolve ${editor.registeredPropertyErrors.length} invalid editor properties before publishing.`
  if (!editor.draftRevisionId) return 'Save this workspace as a Draft before publishing.'
  if (editorHasChanges.value || editor.hasUnsavedChanges) return 'Save Draft before publishing.'
  return editor.isPublishing ? 'Publish is in progress.' : 'Publish the saved Draft.'
})

async function openPublishDialog(): Promise<void> {
  if (publishDisabled.value) return
  resetEditorPublishFeedback()
  publishNote.value = ''
  showPublishDialog.value = true
  await nextTick()
  publishCancelButton.value?.focus()
}

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target instanceof HTMLElement ? target : null
  return Boolean(element?.closest('input, textarea, select, [contenteditable="true"]'))
}

function handleEditorShortcut(event: KeyboardEvent): void {
  if (!isEditPage.value || !event.ctrlKey || event.altKey || isTypingTarget(event.target)) return
  const key = event.key.toLowerCase()
  if (key === 's') {
    event.preventDefault()
    void handleEditorSave()
  } else if (key === 'p') {
    event.preventDefault()
    openPublishDialog()
  } else if (key === 'z' && event.shiftKey) {
    event.preventDefault()
    handleRedo()
  } else if (key === 'z') {
    event.preventDefault()
    handleUndo()
  }
}

onMounted(() => window.addEventListener('keydown', handleEditorShortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', handleEditorShortcut))

function closePublishDialog(): void {
  if (editor.isPublishing) return
  showPublishDialog.value = false
}

function formatPublishErrorMessage(error: unknown): string {
  const raw = editorPublishErrors.value[0] || (error instanceof Error ? error.message : String(error ?? ''))
  const trimmed = raw.trim()
  if (!trimmed) return 'Terjadi kesalahan saat publish. Versi Published sebelumnya tetap aktif.'
  if (/failed to fetch|networkerror|network request failed|load failed|offline/i.test(trimmed)) {
    return 'Koneksi terputus saat publish. Periksa internet Anda lalu coba lagi.'
  }
  if (/PT409|\(409\)|changed while|older published/i.test(trimmed)) {
    return 'Draf atau versi Published berubah sejak dimuat. Muat ulang editor lalu coba publish kembali.'
  }
  if (/admin access required|jwt|unauthorized|\(401\)|\(403\)/i.test(trimmed)) {
    return 'Sesi admin berakhir atau akses ditolak. Silakan login ulang lalu coba lagi.'
  }
  return trimmed
}

async function confirmPublish(): Promise<void> {
  if (editor.isPublishing) return
  resetEditorPublishFeedback()
  try {
    await publishEditor(publishNote.value)
    showPublishDialog.value = false
    productFeedback.notify({
      key: 'editor-publish-result',
      tone: 'success',
      title: 'Publish berhasil!',
      message: `Revisi #${editor.publishedRevisionNumber ?? '-'} sekarang tayang di situs utama. Draf Anda tetap tersimpan aman.`,
      durationMs: 5000
    })
  } catch (error) {
    const message = formatPublishErrorMessage(error)
    editorPublishStatus.value = 'Failed'
    editorPublishErrors.value = editorPublishErrors.value.length > 1
      ? editorPublishErrors.value
      : [message]
    productFeedback.notify({
      key: 'editor-publish-result',
      tone: 'error',
      title: 'Publish gagal',
      message,
      durationMs: 6500
    })
  }
}

const pageTitle = computed(() => {
  const titles: Record<string, string> = {
    '/admin': 'Dashboard',
    '/admin/edit': 'Edit',
    '/admin/drafts': 'Draft Library',
    '/admin/certificates': 'Certifikat',
    '/admin/favorites': 'Favorite Drafts',
    '/admin/published': 'Publish History',
    '/admin/media': 'Manage Media',
    '/admin/media/library': 'Asset Library',
    '/admin/media/images': 'Image Gallery',
    '/admin/media/videos': 'Video Gallery',
    '/admin/media/documents': 'Document Gallery',
    '/admin/maintenance': 'Maintenance',
    '/admin/messages': 'Messages',
    '/admin/contact': 'Contact',
  }
  return titles[route.path] || 'Admin'
})

const isEditPage = computed(() => route.path === '/admin/edit')
const isMessagesPage = computed(() => route.path === '/admin/messages')
const isManageMediaPage = computed(() => route.path === '/admin/media')
const isAutoCleanupRoute = computed(() => route.path === '/admin' || route.path === '/admin/media')

function clearBackgroundCleanupTimer(): void {
  if (backgroundCleanupTimer !== null) {
    clearTimeout(backgroundCleanupTimer)
    backgroundCleanupTimer = null
  }
}

function scheduleBackgroundStorageCleanup(enabled: boolean): void {
  clearBackgroundCleanupTimer()
  if (!enabled || typeof window === 'undefined') return
  backgroundCleanupTimer = setTimeout(() => {
    backgroundCleanupTimer = null
    if (
      !isAutoCleanupRoute.value
      || !auth.isAdmin
      || !auth.session?.access_token
      || (typeof navigator !== 'undefined' && navigator.onLine === false)
      || editor.isSavingDraft
      || editor.isPublishing
      || mediaLibrary.mutating
      || showStorageCleanup.value
    ) {
      return
    }
    const extraProtectedPaths = collectClientProtectedStoragePaths({
      draftSnapshot: editor.draftSnapshot,
      draftMediaReferences: editor.draftMediaReferences,
      libraryAssets: mediaLibrary.assets,
      libraryRows: mediaLibrary.rows,
      databaseCertificates: certificatesStore.databaseCertificates,
      editableCertificates: certificatesStore.editableCards,
      siteMediaAssets: siteStore.current.mediaAssets,
      sitePhotoAreas: siteStore.current.photoAreas
    })
    void runBackgroundStorageCleanup({ extraProtectedPaths })
  }, BACKGROUND_CLEANUP_IDLE_DELAY_MS)
}

watch(
  [isAutoCleanupRoute, () => auth.isAdmin, () => auth.session?.access_token],
  ([onTargetRoute, isAdmin, token]) => {
    scheduleBackgroundStorageCleanup(Boolean(onTargetRoute && isAdmin && token))
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  clearBackgroundCleanupTimer()
})

watch(isManageMediaPage, (active) => {
  if (!active) showStorageCleanup.value = false
})
</script>

<style scoped>
.admin-layout {
  position: relative;
  --admin-header-height: 72px;
  height: 100dvh;
  min-height: 0;
  background-color: #F6F4E8;
  overflow: hidden;
}

.dashboard-content {
  height: 100dvh;
  min-height: 0;
  display: flex;
  flex-direction: column;
  transition: filter 0.3s ease;
}

.dashboard-content.dimmed {
  filter: brightness(0.92);
}

.admin-content {
  flex: 1;
  padding: 2rem;
  overflow: auto;
  min-height: 0;
}

.admin-content--editor {
  flex: 0 0 auto;
  height: calc(100dvh - var(--admin-header-height));
  min-height: 0;
  padding: 0;
  overflow: hidden;
}

.admin-content--messages {
  flex: 0 0 auto;
  height: calc(100dvh - var(--admin-header-height));
  min-height: 0;
  padding: 1.5rem 2rem;
  overflow: hidden;
  box-sizing: border-box;
}

.tbar-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.4rem 0.5rem;
  border: none;
  border-radius: 9999px;
  font-size: 0.8rem;
  font-weight: 500;
  cursor: pointer;
  opacity: 1;
  transition: all 0.2s ease;
}

.tbar-btn:disabled {
  cursor: not-allowed;
  opacity: .62;
}

.editor-save-status {
  color: #7B5F3B;
  font-size: .75rem;
  font-weight: 700;
  white-space: nowrap;
}

.editor-save-status--dirty {
  color: #B45F04;
}

.editor-publish-status { color: #8d363a; font-size: .75rem; font-weight: 800; white-space: nowrap; }
.editor-publish-status--failed { color: #a53f32; }

.tbar-undo,
.tbar-redo {
  background: transparent;
  color: #7B5F3B;
  width: 36px;
  height: 36px;
  padding: 0;
  justify-content: center;
}

.tbar-undo:hover:not(:disabled),
.tbar-redo:hover:not(:disabled) {
  background: transparent;
  color: #5A3E35;
}

.tbar-save {
  background: rgba(255, 255, 255, 0.8);
  color: #5A3E35;
  border: 1px solid rgba(138, 124, 110, 0.3);
}

.tbar-save:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.9);
}

.tbar-cleanup {
  background: rgba(255, 255, 255, 0.85);
  color: #5A3E35;
  border: 1px solid rgba(138, 124, 110, 0.32);
  padding: 0.48rem 0.9rem;
  font-weight: 600;
  white-space: nowrap;
}

.tbar-cleanup:hover:not(:disabled) {
  background: #FFF0EF;
  border-color: rgba(201, 61, 77, 0.35);
  color: #963F47;
}

.tbar-cleanup:focus-visible {
  outline: 2px solid #7B5F3B;
  outline-offset: 2px;
}

.tbar-publish {
  background: #FF9A86;
  color: #FFFFFF;
}

.tbar-publish:hover:not(:disabled) {
  background: #B53235;
  box-shadow: 0 4px 12px rgba(150, 37, 41, 0.32);
}

.tbar-publish:active:not(:disabled) {
  background: #8F2226;
}

.publish-modal-backdrop { position: fixed; inset: 0; z-index: 1200; display: grid; place-items: center; padding: 1rem; background: rgba(64,43,37,.32); backdrop-filter: blur(5px); }
.publish-modal { width: min(520px, 100%); padding: 1.75rem; border: 1px solid rgba(141,54,58,.18); border-radius: 26px; color: #5a3e35; background: #fffaf4; box-shadow: 0 24px 70px rgba(77,48,40,.24); }
.publish-modal-kicker { margin: 0 0 .35rem; color: #b85b69; font-size: .72rem; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
.publish-modal h2 { margin: 0; font-size: 1.35rem; }
.publish-modal > p:not(.publish-modal-kicker) { margin: .65rem 0 1.2rem; color: #765f56; line-height: 1.55; }
.publish-modal label { display: block; margin-bottom: .4rem; font-size: .82rem; font-weight: 800; }
.publish-modal label span { font-weight: 500; color: #917d73; }
.publish-modal textarea { width: 100%; resize: vertical; padding: .75rem .85rem; border: 1px solid #ddc9bf; border-radius: 14px; color: #5a3e35; background: #fff; font: inherit; }
.publish-modal textarea:focus { outline: 2px solid rgba(184,91,105,.28); border-color: #b85b69; }
.publish-errors { margin: .85rem 0 0; padding: .75rem 1rem .75rem 2rem; border-radius: 14px; color: #8d363a; background: #fff0eb; font-size: .82rem; }
.publish-modal-actions { display: flex; justify-content: flex-end; gap: .65rem; margin-top: 1.2rem; }
.publish-modal-actions button { display: inline-flex; align-items: center; justify-content: center; gap: .4rem; padding: .7rem 1.15rem; border-radius: 999px; font-weight: 800; cursor: pointer; transition: background-color .18s ease, border-color .18s ease, box-shadow .18s ease; }
.publish-cancel { border: 1px solid #ddc9bf; color: #5a3e35; background: transparent; }
.publish-cancel:hover:not(:disabled) { background: #f3ece4; border-color: #cbb2a5; }
.publish-confirm { border: 1px solid #ff8d79; color: #fff; background: #ff8d79; }
.publish-confirm:hover:not(:disabled) { border-color: #962529; background: #b53235; box-shadow: 0 4px 14px rgba(150, 37, 41, 0.34); }
.publish-confirm:active:not(:disabled) { border-color: #781b1e; background: #8f2226; }
.publish-modal-actions button:disabled { cursor: wait; opacity: .65; }
.messages-retention-wrap {
  position: relative;
  display: flex;
  align-items: center;
}
.messages-retention-btn {
  display: grid;
  place-items: center;
  width: 2.4rem;
  height: 2.4rem;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: #7b5f3b;
  background: transparent;
  cursor: pointer;
  box-shadow: none;
  transition: color .18s ease, transform .18s ease;
}
.messages-retention-btn:hover {
  background: transparent;
  color: #5a3e35;
  transform: scale(1.08);
}
.messages-retention-btn:focus-visible {
  outline: 2px solid #b8746f;
  outline-offset: 2px;
}
.messages-retention-bubble {
  position: absolute;
  right: calc(100% + 14px);
  top: 50%;
  transform: translateY(-50%);
  z-index: 100;
  width: max-content;
  max-width: 22rem;
  padding: .75rem 1rem;
  border: 1px solid #ead8ce;
  border-radius: 14px;
  color: #5a3e35;
  background: #ffffff;
  box-shadow: 0 8px 30px rgba(90, 62, 53, 0.14);
  font-size: .84rem;
  font-weight: 600;
  line-height: 1.45;
  white-space: normal;
  pointer-events: auto;
}
.messages-retention-bubble .bubble-arrow {
  position: absolute;
  right: -6px;
  top: 50%;
  transform: translateY(-50%) rotate(45deg);
  width: 10px;
  height: 10px;
  background: #ffffff;
  border-right: 1px solid #ead8ce;
  border-top: 1px solid #ead8ce;
}
.retention-bubble-enter-active, .retention-bubble-leave-active {
  transition: opacity .18s ease, transform .18s ease;
}
.retention-bubble-enter-from, .retention-bubble-leave-to {
  opacity: 0;
  transform: translateY(-50%) translateX(8px);
}
.spin{animation:admin-layout-spin .8s linear infinite}@keyframes admin-layout-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.spin{animation:none}}
</style>
