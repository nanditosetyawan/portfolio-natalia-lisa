<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { FileText, LoaderCircle, Plus, RefreshCw } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import ProductEmptyState from '../../components/ProductEmptyState.vue'
import ProductSkeleton from '../../components/ProductSkeleton.vue'
import { productFeedback } from '../../composables/useProductFeedback'
import {
  editorDraftRepository,
  favoriteRepository,
  FavoriteLimitError,
  type SaveDraftResult
} from '../../repositories/editorRevisionRepository'
import { useEditorStore } from '../../stores/editor'
import DraftLibraryCard from './components/DraftLibraryCard.vue'

const router = useRouter()
const editor = useEditorStore()
const drafts = ref<SaveDraftResult[]>([])
const favorites = ref(new Set<string>())
const loading = ref(true)
const errorMessage = ref('')
const pendingId = ref<string | null>(null)

function normalizeError(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

async function load(showSkeleton = true): Promise<void> {
  if (showSkeleton) loading.value = true
  errorMessage.value = ''
  try {
    const [nextDrafts, nextFavorites] = await Promise.all([
      editorDraftRepository.listDrafts(),
      favoriteRepository.listFavorites()
    ])
    drafts.value = nextDrafts
    favorites.value = new Set(nextFavorites.map((item) => item.revision.id))
  } catch (error) {
    errorMessage.value = normalizeError(error, 'Drafts could not be loaded.')
    productFeedback.error('Draft Library unavailable', errorMessage.value)
  } finally {
    loading.value = false
  }
}

function openDraft(id: string): void {
  void router.push({ name: 'admin-edit', query: { draft: id } })
}

function openNew(): void {
  void router.push({ name: 'admin-edit', query: { draft: 'new' } })
}

function isFavorite(id: string): boolean {
  return favorites.value.has(id)
}

async function toggleFavorite(item: SaveDraftResult): Promise<void> {
  pendingId.value = item.revision.id
  errorMessage.value = ''
  try {
    const removing = isFavorite(item.revision.id)
    if (removing) {
      await favoriteRepository.removeFavorite(item.revision.id)
      favorites.value.delete(item.revision.id)
    } else {
      await favoriteRepository.addFavorite(item.revision.id)
      favorites.value.add(item.revision.id)
    }
    favorites.value = new Set(favorites.value)
    productFeedback.success(removing ? 'Removed from Favorites' : 'Added to Favorites', 'The Draft itself remains unchanged.')
  } catch (error) {
    errorMessage.value = error instanceof FavoriteLimitError ? error.message : normalizeError(error, 'Favorite update failed.')
    productFeedback.error('Favorite update failed', errorMessage.value)
  } finally {
    pendingId.value = null
  }
}

async function deleteDraft(item: SaveDraftResult): Promise<void> {
  const accepted = await productFeedback.confirm({
    title: 'Delete this Draft?',
    message: 'The Draft and its Favorite reference will be removed. Published and Guest Runtime remain unchanged.',
    confirmLabel: 'Delete Draft',
    tone: 'danger'
  })
  if (!accepted) return
  pendingId.value = item.revision.id
  errorMessage.value = ''
  try {
    await editorDraftRepository.discardDraft(item.revision.id)
    await load(false)
    productFeedback.success('Draft deleted', 'Published and Guest Runtime were not modified.')
  } catch (error) {
    errorMessage.value = normalizeError(error, 'Draft could not be deleted.')
    productFeedback.error('Draft deletion failed', errorMessage.value)
  } finally {
    pendingId.value = null
  }
}

async function renameDraft(item: SaveDraftResult, draftName: string | null): Promise<void> {
  pendingId.value = item.revision.id
  errorMessage.value = ''
  try {
    const saved = await editorDraftRepository.renameDraft({
      draftRevisionId: item.revision.id,
      draftName,
      expectedDraftLockVersion: item.revision.lock_version
    })
    drafts.value = drafts.value.map((candidate) => (
      candidate.revision.id === saved.revision.id ? saved : candidate
    ))
    if (editor.draftRevisionId === saved.revision.id) {
      editor.draftName = saved.revision.draft_name ?? null
      editor.draftLockVersion = saved.revision.lock_version
    }
    productFeedback.success('Nama draft diperbarui', saved.revision.draft_name || `Draft #${saved.revision.revision_number}`)
  } catch (error) {
    errorMessage.value = normalizeError(error, 'Nama draft gagal diperbarui.')
    productFeedback.error('Gagal ubah nama draft', errorMessage.value)
  } finally {
    pendingId.value = null
  }
}

onMounted(() => void load())
</script>

<template>
  <section class="library-page">
    <div class="library-command">
      <div class="library-command__copy">
        <h2 class="library-command__title">Saved editor workspaces</h2>
        <p class="library-command__desc">Resume a saved draft in the Editor or start a clean copy from Published.</p>
      </div>
      <div class="library-command__actions">
        <button class="refresh-drafts" type="button" :disabled="loading" @click="void load()">
          <LoaderCircle v-if="loading" class="spin" :size="15" aria-hidden="true" />
          <RefreshCw v-else :size="15" aria-hidden="true" />
          <span>Refresh</span>
        </button>
        <button class="new-draft" type="button" @click="openNew">
          <Plus :size="16" stroke-width="2.25" aria-hidden="true" />
          <span>New draft</span>
        </button>
      </div>
    </div>
    <p v-if="errorMessage && drafts.length" class="notice notice-error" role="alert">{{ errorMessage }} <button type="button" @click="void load(false)">Retry</button></p>
    <div class="library-meta"><span>{{ drafts.length }} / 10 drafts</span></div>

    <ProductSkeleton v-if="loading" variant="cards" :count="3" label="Loading saved Drafts" />
    <ProductEmptyState v-else-if="errorMessage && !drafts.length" title="Drafts could not be loaded" :description="errorMessage" eyebrow="Connection issue" :icon="RefreshCw" tone="error">
      <button type="button" @click="void load()">Retry</button>
      <button type="button" @click="openNew">Open a new workspace</button>
    </ProductEmptyState>
    <ProductEmptyState v-else-if="!drafts.length" title="No saved Drafts yet" description="Start from the current Published portfolio, then Save Draft when your workspace is ready." :icon="FileText">
      <button type="button" @click="openNew">Create a Draft</button>
      <button type="button" @click="void load()">Refresh</button>
    </ProductEmptyState>
    <div v-else class="draft-grid">
      <DraftLibraryCard
        v-for="item in drafts"
        :key="item.revision.id"
        :revision="item.revision"
        :favorite="isFavorite(item.revision.id)"
        :busy="pendingId === item.revision.id"
        @open="openDraft(item.revision.id)"
        @favorite="void toggleFavorite(item)"
        @delete="void deleteDraft(item)"
        @rename="void renameDraft(item, $event)"
      />
    </div>
  </section>
</template>

<style scoped>
.library-page{max-width:1180px;margin:0 auto;padding-bottom:2rem;color:#49362f}
.library-command{display:flex;justify-content:space-between;align-items:center;gap:1.25rem;margin-bottom:1.15rem;padding:1.15rem 1.35rem;border:1px solid #e5d8cf;border-radius:16px;background:#faf9f5}
.library-command__copy{min-width:0;display:grid;gap:.2rem}
.library-command__title{margin:0;font-size:1.1rem;font-weight:700;color:#49362f;letter-spacing:-.01em}
.library-command__desc{margin:0;color:#7b5f3b;font-size:.875rem;line-height:1.45;max-width:68ch}
.library-command__actions{display:flex;align-items:center;gap:.65rem;flex-shrink:0}
.new-draft,.refresh-drafts{min-height:2.65rem;display:inline-flex;align-items:center;justify-content:center;gap:.45rem;border-radius:12px;padding:.55rem 1.05rem;cursor:pointer;font-size:.85rem;font-weight:700;transition:background-color .16s ease,border-color .16s ease,box-shadow .16s ease}
.refresh-drafts{border:1px solid #decfc5;background:#fff;color:#5a3e35}
.refresh-drafts:hover:not(:disabled){border-color:#cdb6a8;background:#fff5eb}
.refresh-drafts:disabled{opacity:.6;cursor:wait}
.new-draft{border:1px solid #7b2329;color:#fffdf8;background:#8d363a}
.new-draft:hover{background:#7b2329;box-shadow:0 4px 12px rgba(123,35,41,.18)}
.new-draft:focus-visible,.refresh-drafts:focus-visible{outline:2px solid #8d363a;outline-offset:2px}
.library-meta{display:flex;justify-content:flex-start;align-items:center;margin-bottom:1.1rem;padding:0 .15rem;color:#7b5f3b;font-size:.85rem}
.draft-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:1.35rem}
.notice{padding:.8rem 1rem;border:1px solid #d99898;border-radius:14px;background:#fff2ee;color:#8d363a;margin-bottom:1rem}.notice button{border:0;color:inherit;background:transparent;font-weight:800;text-decoration:underline;cursor:pointer}.spin{animation:library-spin .8s linear infinite}@keyframes library-spin{to{transform:rotate(360deg)}}
@media(max-width:720px){.library-command{flex-direction:column;align-items:stretch;padding:1rem}.library-command__actions{width:100%}.library-command__actions button{flex:1}}
@media(max-width:640px){.draft-grid{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){.spin{animation:none}}
</style>
