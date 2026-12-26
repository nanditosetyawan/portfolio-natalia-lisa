<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { ArrowDown, Check, Heart, LoaderCircle, PencilLine, Pill, Plus, Sparkles, Trash2, X } from 'lucide-vue-next'
import gambar1 from '../../../data/default/template_gambar/gambar1.webp'
import { defaultNavigation } from '../../../data/default/navigation'
import { defaultProfile } from '../../../data/default/profile'
import { defaultNavbarConfig } from '../../../data/default/visual/navbar'
import { defaultPortfolioConfig } from '../../../data/default/visual/portfolio'
import { applyRegisteredSnapshotProperties } from '../../../editor/propertyRuntime'
import type { RevisionRecord } from '../../../repositories/editorRevisionRepository'
import { resolveMediaSource } from '../../../repositories/mediaRepository'
import { renderDynamicInstances } from '../../../runtime/dynamicInstanceRuntime'
import type { EditorSnapshot } from '../../../types/editorSnapshot'

const STAGE_WIDTH = 1440
const STAGE_HEIGHT = 900

const props = withDefaults(defineProps<{
  revision: RevisionRecord
  favorite?: boolean
  busy?: boolean
}>(), {
  favorite: false,
  busy: false
})

const emit = defineEmits<{
  open: []
  favorite: []
  delete: []
  rename: [draftName: string | null]
}>()

const previewViewport = ref<HTMLElement | null>(null)
const previewStage = ref<HTMLElement | null>(null)
const renameInputRef = ref<HTMLInputElement | null>(null)
const renameButtonRef = ref<HTMLButtonElement | null>(null)
const isEditingName = ref(false)
const draftNameInput = ref('')
const previewScale = ref(280 / STAGE_WIDTH)
let resizeObserver: ResizeObserver | null = null

const snapshot = computed(() => props.revision.snapshot)
const portfolioConfig = computed(() => snapshot.value.visual?.portfolio ?? defaultPortfolioConfig)
const navbarConfig = computed(() => snapshot.value.visual?.navbar ?? defaultNavbarConfig)
const portfolioId = computed(() => snapshot.value.content?.portfolio?.id || 'portfolio-hero')
const portfolioTitle = computed(() => snapshot.value.content?.portfolio?.title || 'PORTFOLIO')
const profileUsageId = computed(() => snapshot.value.content?.profile?.mediaUsageId || defaultProfile.mediaUsageId)
const profileName = computed(() => snapshot.value.content?.profile?.name || defaultProfile.name)
const navBrand = computed(() => snapshot.value.content?.navigation?.brand || defaultNavigation.brand)
const navItems = computed(() => snapshot.value.content?.navigation?.navItems ?? defaultNavigation.navItems)

const resolvedPreviewSnapshot = computed<EditorSnapshot>(() => {
  const raw = toRaw(snapshot.value)
  return {
    ...raw,
    media: {
      ...raw.media,
      references: (raw.media?.references ?? []).map((reference) => {
        const resolved = resolveMediaSource(reference)
        const fallback = reference.assetId === 'media-profile-primary' ? gambar1 : reference.uri
        return {
          ...reference,
          uri: resolved || fallback
        }
      })
    }
  }
})

const profileImageAssignment = computed(() =>
  resolvedPreviewSnapshot.value.media.assignments.find((assignment) => assignment.entityId === profileUsageId.value)
)

const profileImageSrc = computed(() => {
  const assignment = profileImageAssignment.value
  if (assignment) {
    const reference = resolvedPreviewSnapshot.value.media.references.find((candidate) => candidate.assetId === assignment.assetId)
    if (reference?.uri) return reference.uri
  }
  return gambar1
})

const profileObjectPosition = computed(() => profileImageAssignment.value?.objectPosition || '50% 50%')

function fallbackTitle(): string {
  return props.revision.snapshot.content.portfolio.title || `Draft #${props.revision.revision_number}`
}

function title(): string {
  return props.revision.draft_name?.trim() || fallbackTitle()
}

async function toggleRename(): Promise<void> {
  if (props.busy) return
  if (isEditingName.value) {
    cancelRename()
    return
  }
  draftNameInput.value = props.revision.draft_name?.trim() || ''
  isEditingName.value = true
  await nextTick()
  renameInputRef.value?.focus()
  renameInputRef.value?.select()
}

function cancelRename(): void {
  isEditingName.value = false
  draftNameInput.value = props.revision.draft_name?.trim() || ''
  void nextTick(() => renameButtonRef.value?.focus())
}

function submitRename(): void {
  if (props.busy) return
  const normalized = draftNameInput.value.trim().slice(0, 80)
  const current = props.revision.draft_name?.trim() || ''
  isEditingName.value = false
  if (normalized === current) return
  emit('rename', normalized || null)
}

function relative(value: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - Date.parse(value)) / 1000))
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h ago`
  return `${Math.round(seconds / 86400)}d ago`
}

function updatePreviewScale(): void {
  const width = previewViewport.value?.clientWidth ?? 0
  if (width > 0) previewScale.value = width / STAGE_WIDTH
}

function applyMiniPreviewDom(): void {
  const stage = previewStage.value
  if (!stage) return
  const resolved = resolvedPreviewSnapshot.value
  const portfolioSnapshot: EditorSnapshot = {
    ...resolved,
    instances: (resolved.instances ?? []).filter((instance) => instance.sectionId === 'portfolio')
  }
  renderDynamicInstances(stage, portfolioSnapshot)
  applyRegisteredSnapshotProperties(stage, resolved)
}

onMounted(async () => {
  updatePreviewScale()
  if (previewViewport.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updatePreviewScale)
    resizeObserver.observe(previewViewport.value)
  }
  await nextTick()
  applyMiniPreviewDom()
})

watch(() => props.revision.snapshot, async () => {
  await nextTick()
  applyMiniPreviewDom()
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <article class="draft-library-card" :aria-busy="busy">
    <button
      type="button"
      class="draft-library-card__surface"
      :aria-label="`Open ${title()} in Editor`"
      :disabled="busy"
      @click="isEditingName ? cancelRename() : emit('open')"
    >
      <span ref="previewViewport" class="draft-library-card__preview" aria-hidden="true">
        <span
          ref="previewStage"
          class="draft-mini-stage"
          :style="{
            width: `${STAGE_WIDTH}px`,
            height: `${STAGE_HEIGHT}px`,
            transform: `scale(${previewScale})`
          }"
        >
          <span
            class="mini-portfolio-section"
            data-editor-section-id="portfolio"
            data-entity-id="portfolio-section-bg"
            :style="{
              backgroundColor: portfolioConfig.section.backgroundColor,
              backgroundImage: portfolioConfig.section.backgroundImage
            }"
          >
            <!-- Mini Top Navbar matching GuestNavbar top state -->
            <span class="mini-navbar" :style="{ color: navbarConfig.colors.darkBgText }">
              <span
                class="mini-navbar-brand"
                data-entity-id="navigation-brand"
                :style="{
                  fontFamily: navbarConfig.brand.fontFamily,
                  fontSize: navbarConfig.brand.fontSize,
                  fontWeight: navbarConfig.brand.fontWeight,
                  letterSpacing: navbarConfig.brand.letterSpacing
                }"
              >
                {{ navBrand }}
              </span>
              <span class="mini-navbar-links">
                <span
                  v-for="(item, index) in navItems"
                  :key="item.id"
                  class="mini-navbar-link"
                  :class="{ 'is-active': index === 0 }"
                  :data-entity-id="item.id"
                  :style="{
                    fontFamily: navbarConfig.navLink.fontFamily,
                    fontSize: navbarConfig.navLink.fontSize,
                    fontWeight: navbarConfig.navLink.fontWeight,
                    letterSpacing: navbarConfig.navLink.letterSpacing
                  }"
                >
                  {{ item.label }}
                </span>
              </span>
            </span>

            <!-- Mini Portfolio Hero matching PortfolioSection -->
            <span class="mini-main-content">
              <span class="mini-portfolio-layout">
                <span
                  class="mini-portfolio-title"
                  :data-entity-id="portfolioId"
                  :style="{
                    fontWeight: portfolioConfig.title.fontWeight,
                    lineHeight: portfolioConfig.title.lineHeight,
                    letterSpacing: portfolioConfig.title.letterSpacing,
                    textTransform: portfolioConfig.title.textTransform as any,
                    color: portfolioConfig.title.color,
                    fontFamily: portfolioConfig.title.fontFamily
                  }"
                >
                  {{ portfolioTitle }}
                </span>

                <span
                  class="profile-image-wrapper mini-profile-wrapper"
                  :style="{
                    bottom: portfolioConfig.profileImageWrapper.bottom,
                    left: portfolioConfig.profileImageWrapper.left,
                    transform: portfolioConfig.profileImageWrapper.transform,
                    zIndex: portfolioConfig.profileImageWrapper.zIndex
                  }"
                >
                  <img
                    v-if="profileImageSrc"
                    :src="profileImageSrc"
                    :alt="profileName"
                    class="mini-profile-image"
                    loading="lazy"
                    decoding="async"
                    :data-media-usage-id="profileUsageId"
                    :style="{
                      borderRadius: portfolioConfig.profileImage.borderRadius,
                      objectPosition: profileObjectPosition
                    }"
                  />
                </span>
              </span>

              <!-- Decorative Layer -->
              <span class="mini-decorative-layer">
                <span
                  class="mini-decor"
                  :style="{
                    top: portfolioConfig.decorStethoscope.top,
                    left: portfolioConfig.decorStethoscope.left,
                    transform: `rotate(${portfolioConfig.decorStethoscope.transformRotate})`,
                    opacity: portfolioConfig.decorStethoscope.opacity,
                    color: portfolioConfig.decorStethoscope.color
                  }"
                >
                  <svg :width="portfolioConfig.decorStethoscope.width" :height="portfolioConfig.decorStethoscope.height" viewBox="0 0 80 80" fill="none">
                    <path d="M40 15 C40 15 30 10 20 20 C10 30 15 45 25 50 C30 52 35 55 40 60 C45 55 50 52 55 50 C65 45 70 30 60 20 C50 10 40 15 40 15Z" stroke="currentColor" stroke-width="2" fill="none" />
                    <circle cx="40" cy="65" r="6" stroke="currentColor" stroke-width="2" fill="none" />
                    <line x1="40" y1="60" x2="40" y2="58" stroke="currentColor" stroke-width="2" />
                  </svg>
                </span>

                <span
                  class="mini-decor"
                  :style="{
                    top: portfolioConfig.decorEcg.top,
                    left: portfolioConfig.decorEcg.left,
                    opacity: portfolioConfig.decorEcg.opacity,
                    color: portfolioConfig.decorEcg.color
                  }"
                >
                  <svg :width="portfolioConfig.decorEcg.width" :height="portfolioConfig.decorEcg.height" viewBox="0 0 100 40" fill="none">
                    <polyline points="0,20 15,20 25,5 35,35 45,15 55,25 65,20 100,20" stroke="currentColor" stroke-width="2" fill="none" />
                  </svg>
                </span>

                <span class="mini-decor" :style="{ top: portfolioConfig.decorCross1.top, right: portfolioConfig.decorCross1.right, color: portfolioConfig.decorPill.color }">
                  <Plus :size="Number(portfolioConfig.decorCross1.size)" :stroke-width="2.5" />
                </span>
                <span class="mini-decor" :style="{ top: portfolioConfig.decorCross2.top, left: portfolioConfig.decorCross2.left, color: portfolioConfig.decorPill.color }">
                  <Plus :size="Number(portfolioConfig.decorCross2.size)" :stroke-width="2.5" />
                </span>
                <span class="mini-decor" :style="{ top: portfolioConfig.decorCross3.top, left: portfolioConfig.decorCross3.left, color: portfolioConfig.decorPill.color }">
                  <Plus :size="Number(portfolioConfig.decorCross3.size)" :stroke-width="2.5" />
                </span>
                <span
                  class="mini-decor"
                  :style="{
                    top: portfolioConfig.decorPill.top,
                    right: portfolioConfig.decorPill.right,
                    transform: `rotate(${portfolioConfig.decorPill.transformRotate})`,
                    color: portfolioConfig.decorPill.color
                  }"
                >
                  <Pill :size="Number(portfolioConfig.decorPill.size)" :stroke-width="1.5" />
                </span>
                <span class="mini-decor" :style="{ top: portfolioConfig.decorSparkle1.top, left: portfolioConfig.decorSparkle1.left, color: portfolioConfig.decorPill.color }">
                  <Sparkles :size="Number(portfolioConfig.decorSparkle1.size)" :stroke-width="1.5" />
                </span>
                <span class="mini-decor" :style="{ top: portfolioConfig.decorSparkle2.top, left: portfolioConfig.decorSparkle2.left, color: portfolioConfig.decorPill.color }">
                  <Sparkles :size="Number(portfolioConfig.decorSparkle2.size)" :stroke-width="1.5" />
                </span>
              </span>

              <span class="mini-scroll-arrow" :style="{ bottom: portfolioConfig.scrollArrow.bottom, left: portfolioConfig.scrollArrow.left, color: portfolioConfig.scrollArrow.color }">
                <ArrowDown :size="Number(portfolioConfig.scrollArrow.size)" :stroke-width="1.5" />
              </span>
            </span>
          </span>
        </span>
      </span>

      <span v-if="!isEditingName" class="draft-library-card__copy">
        <strong>{{ title() }}</strong>
        <small>Revision {{ revision.revision_number }} · base {{ revision.base_revision_number ?? '—' }}</small>
        <small>Modified {{ relative(revision.updated_at) }}</small>
      </span>
    </button>
    <div v-if="isEditingName" class="draft-library-card__copy draft-library-card__copy--editing" @keydown.esc.stop.prevent="cancelRename">
      <form class="draft-library-card__rename-form" @submit.prevent="submitRename">
        <input
          ref="renameInputRef"
          v-model="draftNameInput"
          type="text"
          maxlength="80"
          class="draft-library-card__rename-input"
          aria-label="Nama draft"
          :placeholder="fallbackTitle()"
          :disabled="busy"
        />
        <button type="submit" class="draft-library-card__rename-action is-save" aria-label="Simpan nama draft" title="Simpan" :disabled="busy">
          <Check :size="14" aria-hidden="true" />
        </button>
        <button type="button" class="draft-library-card__rename-action is-cancel" aria-label="Batal ubah nama" title="Batal" :disabled="busy" @click="cancelRename">
          <X :size="14" aria-hidden="true" />
        </button>
      </form>
      <small>Revision {{ revision.revision_number }} · base {{ revision.base_revision_number ?? '—' }}</small>
      <small>Modified {{ relative(revision.updated_at) }}</small>
    </div>
    <footer>
      <button type="button" class="draft-library-card__favorite" :aria-label="favorite ? 'Remove favorite' : 'Add favorite'" :aria-pressed="favorite" :disabled="busy" @click="emit('favorite')">
        <LoaderCircle v-if="busy" class="product-spin" :size="16" aria-hidden="true" />
        <Heart v-else :size="16" :fill="favorite ? 'currentColor' : 'none'" aria-hidden="true" />
      </button>
      <button ref="renameButtonRef" type="button" class="draft-library-card__rename" :aria-expanded="isEditingName" :disabled="busy" @click.stop="toggleRename"><PencilLine :size="13" aria-hidden="true" />Edit Nama</button>
      <button type="button" class="is-danger draft-library-card__delete" aria-label="Delete draft" title="Delete draft" :disabled="busy" @click="emit('delete')"><Trash2 :size="15" aria-hidden="true" /></button>
    </footer>
  </article>
</template>

<style scoped>
.draft-library-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid #e5d8cf;
  border-radius: 20px;
  color: #5a3e35;
  background: #fff;
  box-shadow: 0 0.5rem 1.6rem -1rem rgba(73, 54, 47, 0.38);
  transition: transform var(--product-motion-standard) var(--product-ease), box-shadow var(--product-motion-standard) var(--product-ease), border-color var(--product-motion-standard) var(--product-ease);
}

.draft-library-card:hover {
  transform: translateY(-3px);
  border-color: #dbc4ba;
  box-shadow: 0 1rem 2rem -1rem rgba(73, 54, 47, 0.42);
}

.draft-library-card__surface {
  width: 100%;
  display: grid;
  padding: 0;
  border: 0;
  color: inherit;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.draft-library-card__preview {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  background: #8d363a;
  border-bottom: 1px solid rgba(91, 67, 57, 0.12);
}

.draft-mini-stage {
  position: absolute;
  top: 0;
  left: 0;
  display: block;
  transform-origin: top left;
  pointer-events: none;
  user-select: none;
  overflow: hidden;
}

.mini-portfolio-section {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  overflow: hidden;
  isolation: isolate;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
}

.mini-navbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 76px;
  padding: 0 64px;
}

.mini-navbar-brand {
  display: inline-block;
  white-space: nowrap;
}

.mini-navbar-links {
  display: flex;
  align-items: center;
  gap: 28px;
}

.mini-navbar-link {
  display: inline-block;
  padding: 8px 16px;
  border-radius: 999px;
  white-space: nowrap;
}

.mini-navbar-link.is-active {
  background: rgba(255, 255, 255, 0.18);
}

.mini-main-content {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  padding-top: 60px;
  box-sizing: border-box;
}

.mini-portfolio-layout {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  width: 100%;
  height: calc(100% - 60px);
  padding: 252px 64px 0;
  box-sizing: border-box;
}

.mini-portfolio-title {
  position: relative;
  z-index: 10;
  display: block;
  font-size: 187px;
  text-align: center;
  white-space: nowrap;
}

.mini-profile-wrapper {
  position: absolute;
  display: block;
}

.mini-profile-image {
  display: block;
  width: 518px;
  height: auto;
  max-width: none;
  max-height: 720px;
  object-fit: contain;
}

.mini-decorative-layer {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: block;
  overflow: hidden;
  pointer-events: none;
}

.mini-decor {
  position: absolute;
  display: block;
}

.mini-scroll-arrow {
  position: absolute;
  z-index: 15;
  display: flex;
  align-items: center;
  justify-content: center;
  transform: translateX(-50%);
}

.draft-library-card__copy {
  display: grid;
  gap: 0.25rem;
  padding: 0.85rem 0.85rem 0.7rem;
}

.draft-library-card__copy > strong {
  overflow: hidden;
  font-size: 0.96rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.draft-library-card__copy small {
  color: #8c7568;
  font-size: 0.72rem;
}

.draft-library-card__rename-form {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.draft-library-card__rename-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 1.65rem;
  padding: 0 0 0.1rem;
  border: 0;
  border-bottom: 1.5px solid #c58c82;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  color: #5a3e35;
  font-size: 0.96rem;
  font-weight: 700;
}

.draft-library-card__rename-input:focus {
  outline: none;
  border-bottom-color: #8d363a;
  box-shadow: none;
}

.draft-library-card__rename-action {
  flex: 0 0 1.9rem;
  width: 1.9rem;
  height: 1.9rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  border: 1px solid #e2d5cb;
  background: #fff9f2;
  color: #684e45;
  cursor: pointer;
}

.draft-library-card__rename-action.is-save {
  border-color: #8d363a;
  background: #8d363a;
  color: #fff;
}

.draft-library-card__rename-action.is-cancel:hover:not(:disabled) {
  background: #f5ebe0;
}

.draft-library-card footer {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  margin-top: auto;
  padding: 0 0.75rem 0.85rem;
}

.draft-library-card footer button {
  min-height: 2.1rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.24rem;
  padding: 0.42rem 0.5rem;
  border: 1px solid #e2d5cb;
  border-radius: 999px;
  color: #684e45;
  background: #fff9f2;
  font-size: 0.66rem;
  font-weight: 800;
  white-space: nowrap;
  cursor: pointer;
}

.draft-library-card footer button:hover:not(:disabled) {
  border-color: #d4b7ac;
  background: #fff3e9;
}

.draft-library-card footer .draft-library-card__favorite {
  flex: 0 0 2.15rem;
  width: 2.15rem;
  padding: 0;
  color: #b14d61;
}

.draft-library-card footer .is-danger {
  margin-left: auto;
  flex: 0 0 2.15rem;
  width: 2.15rem;
  padding: 0;
  color: #963f47;
  border-color: #e6cbc9;
  background: #fdf4f3;
}

.draft-library-card footer .is-danger:hover:not(:disabled) {
  border-color: #d7a6a3;
  background: #fae6e4;
}

.draft-library-card button:disabled {
  cursor: wait;
  opacity: 0.6;
}

.product-spin {
  animation: product-card-spin 0.8s linear infinite;
}

@keyframes product-card-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 520px) {
  .draft-library-card footer {
    flex-wrap: nowrap;
  }

  .draft-library-card footer .draft-library-card__rename {
    flex: 1;
    min-width: 0;
  }

  .draft-library-card footer .is-danger {
    margin-left: auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .draft-library-card {
    transition: none;
  }

  .product-spin {
    animation: none;
  }
}
</style>
