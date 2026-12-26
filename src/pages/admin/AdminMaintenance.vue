<template>
  <div class="maintenance-page">
    <div class="maintenance-container">
      <button type="button" class="maintenance-card maintenance-card--import" :disabled="isBusy" aria-label="Validate and restore an imported backup package" @click="fileInput?.click()">
        <span class="maintenance-illustration"><Upload class="illustration-icon" /></span>
        <span class="maintenance-content">
          <span class="maintenance-title">Validate &amp; Restore</span>
          <span class="maintenance-description">Validate a portable ZIP archive, then restore your full workspace in 1 click or import a specific Snapshot as a new Draft.</span>
        </span>
        <span class="maintenance-chevron"><ChevronRight class="chevron-icon" /></span>
      </button>

      <button type="button" class="maintenance-card maintenance-card--export" aria-label="Export portfolio backup" @click="openExport">
        <span class="maintenance-illustration"><Download class="illustration-icon" /></span>
        <span class="maintenance-content">
          <span class="maintenance-title">Export</span>
          <span class="maintenance-description">Download one portable ZIP archive with all drafts, favorites, gallery media, inbox messages, certificates, and contact links.</span>
        </span>
        <span class="maintenance-chevron"><ChevronRight class="chevron-icon" /></span>
      </button>

      <button type="button" class="maintenance-card maintenance-card--reset" :disabled="checkingPublishedState || hasActivePublished === false" aria-label="Reset system to default" @click="openResetModal">
        <span class="maintenance-illustration"><RefreshCw class="illustration-icon" /></span>
        <span class="maintenance-content">
          <span class="maintenance-title">Reset System</span>
          <span class="maintenance-description">Reset all configuration to the default system state.</span>
        </span>
        <span class="maintenance-chevron"><ChevronRight class="chevron-icon" /></span>
      </button>

      <div class="maintenance-info-banner">
        <Info class="info-icon" />
        <span class="info-text">Portable ZIP archives bundle snapshot layouts, styles, and custom WEBP/GIF assets for cross-account restore. Auth tokens, passwords, and API keys are never exported.</span>
      </div>

      <input ref="fileInput" class="maintenance-file-input" type="file" accept=".zip,.json,application/zip,application/json" :disabled="isBusy" aria-label="Choose backup package to validate" @change="validateImport" />

      <section v-if="importResult" class="validation-result" :class="{ 'validation-result--error': !importResult.valid }">
        <FileCheck v-if="importResult.valid" :size="20" aria-hidden="true" />
        <CircleAlert v-else :size="20" aria-hidden="true" />
        <div class="validation-body">
          <strong role="status" aria-live="polite">{{ importResult.valid ? 'Backup is valid and ready to restore' : 'Backup validation failed' }}</strong>

          <dl class="validation-summary-list" aria-label="Validated archive contents">
            <div class="validation-summary-chip">
              <dt>Format</dt>
              <dd>{{ formatPackageKindLabel(importResult.kind) }}</dd>
            </div>
            <div class="validation-summary-chip">
              <dt>Drafts</dt>
              <dd>{{ importResult.summary.drafts }}</dd>
            </div>
            <div class="validation-summary-chip">
              <dt>Favorites</dt>
              <dd>{{ importResult.summary.favorites }}</dd>
            </div>
            <div v-if="importResult.summary.themes > 0" class="validation-summary-chip">
              <dt>Themes</dt>
              <dd>{{ importResult.summary.themes }}</dd>
            </div>
            <div class="validation-summary-chip">
              <dt>Media refs</dt>
              <dd>{{ importResult.summary.mediaReferences }}</dd>
            </div>
            <div class="validation-summary-chip">
              <dt>Bundled images</dt>
              <dd>{{ importResult.summary.bundledMedia }}</dd>
            </div>
            <div v-if="importResult.summary.libraryAssets > 0" class="validation-summary-chip">
              <dt>Gallery media</dt>
              <dd>{{ importResult.summary.libraryAssets }}</dd>
            </div>
            <div v-if="importResult.summary.messages > 0" class="validation-summary-chip">
              <dt>Messages</dt>
              <dd>{{ importResult.summary.messages }} ({{ importResult.summary.savedMessages }} saved)</dd>
            </div>
            <div v-if="importResult.summary.certificates > 0" class="validation-summary-chip">
              <dt>Certificates</dt>
              <dd>{{ importResult.summary.certificates }}</dd>
            </div>
            <div v-if="importResult.summary.hasContactLinks" class="validation-summary-chip">
              <dt>Contact links</dt>
              <dd>Included</dd>
            </div>
          </dl>

          <div v-if="importResult.valid && importResult.summary.bundledMedia > 0" class="validation-media-notice">
            <ImageIcon :size="17" aria-hidden="true" />
            <span>
              Package includes {{ importResult.summary.bundledMedia }} bundled {{ importResult.summary.bundledMedia === 1 ? 'image' : 'images' }} ({{ formattedBundledBytes }})<template v-if="importResult.summary.unusedLibraryAssets > 0"> including {{ importResult.summary.unusedLibraryAssets }} unused gallery {{ importResult.summary.unusedLibraryAssets === 1 ? 'asset' : 'assets' }}</template> that will auto-upload to Storage when imported.
            </span>
          </div>

          <ul v-if="importResult.errors.length"><li v-for="error in importResult.errors" :key="error">{{ error }}</li></ul>
          <ul v-if="importResult.warnings.length"><li v-for="warning in importResult.warnings" :key="warning">{{ warning }}</li></ul>
          <small v-if="!designRestoredMessage && !importedDraftInfo && !fullRestoreInfo && !restoreError && busyAction === 'idle'">Validation is read-only. No repository or Storage data has been changed.</small>

          <div v-if="importResult.valid && (importResult.kind === 'production-backup' || designSystemPayload || snapshotChoices.length)" class="validation-actions">
            <div v-if="importResult.kind === 'production-backup'" class="validation-full-restore">
              <label v-if="importResult.summary.published > 0" class="validation-restore-option">
                <input v-model="restorePublishedSite" type="checkbox" :disabled="isBusy" />
                <span>Also restore &amp; publish exported live site</span>
              </label>
              <button
                type="button"
                class="validation-action-btn validation-action-btn--restore-all"
                :disabled="isBusy"
                :aria-busy="busyAction === 'restoring-full'"
                @click="restoreCompleteArchive"
              >
                {{ busyAction === 'restoring-full' ? 'Restoring Full Workspace...' : 'Restore Full Archive (1-Click)' }}
              </button>
              <p class="validation-full-hint">Restores all Drafts (up to 10), Favorites, Media Gallery (used &amp; unused), Design System, Certificates, Contact links, and Inbox Messages with original auto-destroy countdowns.</p>
            </div>

            <div v-if="snapshotChoices.length > 1" class="validation-snapshot-picker">
              <label for="maintenance-snapshot-select">Snapshot to import as Draft</label>
              <select id="maintenance-snapshot-select" v-model="selectedSnapshotId" :disabled="isBusy" aria-label="Snapshot to import as Draft">
                <option v-for="choice in snapshotChoices" :key="choice.id" :value="choice.id">{{ choice.label }}</option>
              </select>
            </div>
            <p v-else-if="snapshotChoices.length === 1" class="validation-snapshot-single">Target snapshot: {{ snapshotChoices[0]?.label }}</p>

            <div
              v-if="(busyAction === 'importing-draft' || busyAction === 'restoring-full') && importProgress.total > 0"
              class="validation-upload-progress"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              <div class="validation-upload-progress__head">
                <span class="validation-upload-progress__label">
                  <LoaderCircle :size="16" class="spin" aria-hidden="true" />
                  <span>{{ importProgressLabel }}</span>
                </span>
                <span class="validation-upload-progress__count">{{ importProgress.current }} / {{ importProgress.total }}</span>
              </div>
              <progress class="validation-progress-bar" :value="importProgress.current" :max="importProgress.total" aria-label="Image upload progress"></progress>
              <span v-if="importProgress.label" class="validation-upload-progress__file">{{ importProgress.label }}</span>
            </div>

            <div class="validation-action-buttons">
              <button v-if="designSystemPayload" type="button" class="validation-action-btn" :disabled="isBusy" @click="restoreDesignSystemFromBackup">
                {{ busyAction === 'restoring-design' ? 'Restoring Design System...' : 'Restore Design System' }}
              </button>
              <button
                v-if="snapshotChoices.length"
                type="button"
                class="validation-action-btn validation-action-btn--primary"
                :disabled="isBusy || !selectedSnapshotChoice"
                :aria-busy="busyAction === 'importing-draft'"
                @click="restoreSnapshotAsDraft"
              >
                {{ busyAction === 'importing-draft' ? (importProgress.total > 0 ? 'Uploading Images &amp; Importing...' : 'Importing Draft...') : 'Import Snapshot as New Draft' }}
              </button>
            </div>
          </div>

          <p v-if="designRestoredMessage" class="validation-action-status">{{ designRestoredMessage }}</p>
          <div v-if="fullRestoreInfo" class="validation-action-status validation-action-status--full" role="status">
            <div class="validation-full-summary">
              <span>
                Restored {{ fullRestoreInfo.draftsRestored }} {{ fullRestoreInfo.draftsRestored === 1 ? 'draft' : 'drafts' }},
                {{ fullRestoreInfo.favoritesRestored }} {{ fullRestoreInfo.favoritesRestored === 1 ? 'favorite' : 'favorites' }},
                {{ fullRestoreInfo.mediaUploadedCount }} uploaded / {{ fullRestoreInfo.mediaReusedCount }} reused gallery assets,
                {{ fullRestoreInfo.certificatesRestored }} {{ fullRestoreInfo.certificatesRestored === 1 ? 'certificate' : 'certificates' }},
                {{ fullRestoreInfo.messagesRestored }} {{ fullRestoreInfo.messagesRestored === 1 ? 'message' : 'messages' }}<template v-if="fullRestoreInfo.messagesSkippedExpired > 0"> ({{ fullRestoreInfo.messagesSkippedExpired }} expired skipped)</template><template v-if="fullRestoreInfo.contactRestored">, Contact links applied</template><template v-if="fullRestoreInfo.publishedRestored">, live Published site updated</template>.
              </span>
              <ul v-if="fullRestoreInfo.warnings.length" class="validation-full-warnings">
                <li v-for="warn in fullRestoreInfo.warnings" :key="warn">{{ warn }}</li>
              </ul>
            </div>
            <div class="validation-full-links">
              <button type="button" class="validation-link-btn" @click="router.push({ name: 'admin-drafts' })">Open Drafts</button>
              <button type="button" class="validation-link-btn" @click="router.push({ name: 'admin-media' })">Open Media</button>
              <button type="button" class="validation-link-btn" @click="router.push({ name: 'admin-messages' })">Open Messages</button>
              <button type="button" class="validation-link-btn" @click="router.push({ name: 'admin-contact' })">Open Contact</button>
            </div>
          </div>
          <div v-if="importedDraftInfo" class="validation-action-status validation-action-status--draft">
            <span>
              Imported as Draft #{{ importedDraftInfo.revisionNumber }}.
              <template v-if="importedDraftInfo.uploadedMediaCount > 0">
                Uploaded {{ importedDraftInfo.uploadedMediaCount }} {{ importedDraftInfo.uploadedMediaCount === 1 ? 'image' : 'images' }} to Storage.
              </template>
              Live Published site was not changed.
            </span>
            <button type="button" class="validation-link-btn" @click="openImportedDraft">Open Draft in Editor</button>
          </div>
          <p v-if="restoreError" class="validation-action-error" role="alert">{{ restoreError }}</p>
        </div>
      </section>

      <p v-if="pageError && !exportOpen" class="maintenance-error" role="alert">{{ pageError }}</p>
    </div>

    <div v-if="exportOpen" class="maintenance-modal-backdrop" role="presentation" @click.self="closeExport">
      <section
        ref="exportDialog"
        class="maintenance-modal maintenance-modal--export"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-title"
        aria-describedby="export-subtitle"
        tabindex="-1"
        @keydown="handleExportModalKeydown"
      >
        <header class="export-modal-header">
          <div class="export-modal-heading">
            <h2 id="export-title">Export Portfolio Archive</h2>
            <p id="export-subtitle" class="export-modal-subtitle">
              Packages all drafts, favorites, published snapshots, gallery media (used &amp; unused), inbox messages, certificates, and contact links into one ZIP.
            </p>
          </div>
          <button type="button" class="modal-close" aria-label="Close export dialog" @click="closeExport">
            <X :size="18" aria-hidden="true" />
          </button>
        </header>

        <div class="export-modal-body">
          <div v-if="exportLoading" class="export-loading" role="status" aria-live="polite">
            <ProductSkeleton variant="list" :count="2" label="Preparing repository data and image inventory" />
            <p class="export-loading-caption">Checking drafts, gallery media, messages, certificates, and contact links...</p>
          </div>

          <div v-else-if="prepareError" class="export-error-box" role="alert">
            <CircleAlert :size="18" aria-hidden="true" />
            <div class="export-error-copy">
              <strong>Could not read workspace data</strong>
              <p>{{ prepareError }}</p>
            </div>
            <button type="button" class="export-retry-btn" @click="openExport">Retry</button>
          </div>

          <template v-else-if="backup">
            <section class="export-inventory-panel" aria-labelledby="export-inventory-heading">
              <h3 id="export-inventory-heading" class="export-inventory-title">Archive contents</h3>
              <dl class="backup-summary" aria-label="Included archive records">
                <div class="backup-summary-item">
                  <dt>Drafts</dt>
                  <dd>{{ backup.drafts.length }}</dd>
                </div>
                <div class="backup-summary-item">
                  <dt>Gallery media</dt>
                  <dd>{{ backup.libraryAssets?.length ?? backup.mediaManifest.length }}</dd>
                </div>
                <div class="backup-summary-item">
                  <dt>Messages</dt>
                  <dd>{{ backup.messages?.length ?? 0 }}</dd>
                </div>
                <div class="backup-summary-item">
                  <dt>Certificates</dt>
                  <dd>{{ backup.certificates?.length ?? 0 }}</dd>
                </div>
              </dl>
              <div class="backup-media-readout">
                <span class="backup-media-count">
                  <ImageIcon :size="16" aria-hidden="true" />
                  <strong>{{ backup.mediaManifest.length }} {{ backup.mediaManifest.length === 1 ? 'image file' : 'image files' }}</strong> included in ZIP
                </span>
                <span class="backup-media-scope">{{ secondaryExportScopeLine }}</span>
              </div>
            </section>

            <div v-if="isEmptyWorkspace" class="export-empty-notice" role="status">
              <Info :size="16" aria-hidden="true" />
              <span>No published revision or saved drafts exist yet. The ZIP archive will package only baseline workspace data.</span>
            </div>

            <div class="export-actions-zone">
              <div class="export-primary-actions">
                <button
                  type="button"
                  class="export-btn-primary"
                  :disabled="isExporting"
                  :aria-busy="isExporting && activeExportScope === 'full'"
                  @click="startZipExport('full')"
                >
                  <span class="export-btn-primary__icon" aria-hidden="true">
                    <LoaderCircle v-if="isExporting && activeExportScope === 'full'" :size="20" class="spin" />
                    <Archive v-else :size="20" />
                  </span>
                  <span class="export-btn-primary__text">
                    <strong>{{ isExporting && activeExportScope === 'full' ? 'Bundling Full Archive...' : 'Download Full Archive' }}</strong>
                    <small>{{ fullArchiveSummaryLine }}</small>
                  </span>
                  <span class="export-ext-tag" aria-hidden="true">.zip</span>
                </button>
              </div>

              <div class="export-scoped-block">
                <h3 class="export-scoped-heading">Or export a specific collection</h3>
                <div class="export-scoped-actions" role="group" aria-label="Scoped ZIP archives">
                  <button
                    type="button"
                    class="export-btn-scoped"
                    :disabled="isExporting || backup.drafts.length === 0"
                    :aria-busy="isExporting && activeExportScope === 'drafts'"
                    @click="startZipExport('drafts')"
                  >
                    <span class="export-btn-scoped__icon" aria-hidden="true">
                      <LoaderCircle v-if="isExporting && activeExportScope === 'drafts'" :size="16" class="spin" />
                      <Download v-else :size="16" />
                    </span>
                    <span class="export-btn-scoped__text">
                      <strong>Drafts Archive</strong>
                      <small v-if="backup.drafts.length === 0">No drafts saved</small>
                      <small v-else>{{ backup.drafts.length }} {{ backup.drafts.length === 1 ? 'draft' : 'drafts' }} &amp; media</small>
                    </span>
                    <span class="export-ext-tag export-ext-tag--subtle" aria-hidden="true">.zip</span>
                  </button>

                  <button
                    type="button"
                    class="export-btn-scoped"
                    :disabled="isExporting || backup.favorites.length === 0"
                    :aria-busy="isExporting && activeExportScope === 'favorites'"
                    @click="startZipExport('favorites')"
                  >
                    <span class="export-btn-scoped__icon" aria-hidden="true">
                      <LoaderCircle v-if="isExporting && activeExportScope === 'favorites'" :size="16" class="spin" />
                      <Download v-else :size="16" />
                    </span>
                    <span class="export-btn-scoped__text">
                      <strong>Favorites Archive</strong>
                      <small v-if="backup.favorites.length === 0">No favorites saved</small>
                      <small v-else>{{ backup.favorites.length }} {{ backup.favorites.length === 1 ? 'favorite' : 'favorites' }} &amp; media</small>
                    </span>
                    <span class="export-ext-tag export-ext-tag--subtle" aria-hidden="true">.zip</span>
                  </button>
                </div>
              </div>
            </div>

            <div v-if="isExporting" class="export-progress-box" role="status" aria-live="polite" aria-atomic="true">
              <div class="export-progress-head">
                <span class="export-progress-label">
                  <LoaderCircle :size="15" class="spin" aria-hidden="true" />
                  <span>{{ exportProgressLabel }}</span>
                </span>
                <span v-if="exportProgress.total > 0" class="export-progress-count">{{ exportProgress.current }} / {{ exportProgress.total }}</span>
              </div>
              <progress
                class="export-progress-bar"
                :value="exportProgress.total > 0 ? exportProgress.current : 1"
                :max="exportProgress.total > 0 ? exportProgress.total : 1"
                aria-label="ZIP archive bundling progress"
              ></progress>
              <div class="export-progress-foot">
                <span class="export-progress-file">{{ exportProgress.label || 'Preparing ZIP entries...' }}</span>
                <button type="button" class="export-cancel-btn" @click="cancelZipExport">Cancel</button>
              </div>
            </div>

            <div v-else-if="exportError" class="export-error-box" role="alert">
              <CircleAlert :size="18" aria-hidden="true" />
              <div class="export-error-copy">
                <strong>ZIP export stopped</strong>
                <p>{{ exportError }}</p>
              </div>
              <button type="button" class="export-retry-btn" @click="startZipExport(lastRequestedScope)">Retry ZIP Export</button>
            </div>

            <div v-else-if="lastExportSummary" class="export-success-box" role="status" aria-live="polite">
              <ShieldCheck :size="16" aria-hidden="true" />
              <span>{{ lastExportSummary }}</span>
            </div>

            <p v-else class="export-boundary">
              <ShieldCheck :size="16" aria-hidden="true" />
              <span>All drafts, unused gallery WEBP/GIF assets, certificates, contact links, and messages (with expiry timestamps) are included cleanly. Auth tokens, passwords, and service keys are never exported.</span>
            </p>
          </template>
        </div>
      </section>
    </div>

    <!-- Factory Reset Modal -->
    <div v-if="showResetModal" class="maintenance-modal-backdrop" role="presentation" @click.self="closeResetModal">
      <section ref="resetDialog" class="maintenance-modal" role="dialog" aria-modal="true" aria-labelledby="reset-title" tabindex="-1" @keydown.esc="closeResetModal">
        <header>
          <div><span style="color: #c93d4d;">Danger Zone</span><h2 id="reset-title">Reset Published Site</h2></div>
          <button type="button" class="modal-close" aria-label="Close reset dialog" @click="closeResetModal"><X :size="18" /></button>
        </header>

        <div class="reset-modal-content">
          <p class="reset-warning-text">
            <strong>Are you sure?</strong> This action will immediately revert the live website to the default factory layout and permanently erase all <strong>Publish History</strong>.
          </p>

          <ul class="reset-features-list">
            <li class="reset-feature-danger"><CircleAlert :size="16" /> <span><strong>Publish History and Rollback versions</strong> will be permanently deleted. Past live versions cannot be restored via Rollback after Reset.</span></li>
            <li><ShieldCheck :size="16" /> <span><strong>Drafts and Favorites</strong> will not be deleted. You can still access and publish them later.</span></li>
            <li><ShieldCheck :size="16" /> <span><strong>Media &amp; Certificates</strong> will be preserved safely.</span></li>
          </ul>

          <div class="reset-confirm-field">
            <label for="reset-confirm-input">Type <strong>RESET</strong> to confirm</label>
            <input
              id="reset-confirm-input"
              v-model="resetConfirmText"
              type="text"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              placeholder="RESET"
              aria-label="Type RESET to confirm reset"
              :disabled="resetLoading"
            />
          </div>

          <p v-if="resetStatus" class="maintenance-error" role="alert" style="margin-bottom: 1rem;">{{ resetStatus }}</p>
        </div>

        <div class="reset-modal-actions">
          <button type="button" class="btn-cancel" :disabled="resetLoading" @click="closeResetModal">Cancel</button>
          <button type="button" class="btn-danger" :disabled="resetLoading || !canConfirmReset" @click="executeResetSystem">
            <RefreshCw v-if="resetLoading" :size="16" class="spin" />
            Yes, Reset Published Site
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Archive, ChevronRight, CircleAlert, Download, FileCheck, Image as ImageIcon, Info, LoaderCircle, RefreshCw, ShieldCheck, Upload, X } from 'lucide-vue-next'
import ProductSkeleton from '../../components/ProductSkeleton.vue'
import { productFeedback } from '../../composables/useProductFeedback'
import { editorPublishRepository } from '../../repositories/editorRevisionRepository'
import { invalidatePublishedRuntimeCache } from '../../runtime/publishedRuntime'
import { useDesignSystemStore } from '../../stores/designSystem'
import { useSiteStore } from '../../stores/site'
import {
  createProductionBackup,
  exportBackupZip,
  exportScopedArchiveZip,
  extractBackupDesignSystem,
  importBackupSnapshotAsDraft,
  listBackupSnapshots,
  restoreFullBackup,
  validateBackupFile,
  type BackupProgressEvent,
  type BackupValidationResult,
  type FullBackupRestoreResult,
  type ProductionBackup
} from '../../production/backup'

const router = useRouter()
const fileInput = ref<HTMLInputElement | null>(null)
const exportDialog = ref<HTMLElement | null>(null)
const resetDialog = ref<HTMLElement | null>(null)
const site = useSiteStore()
const designSystem = useDesignSystemStore()
const hasActivePublished = ref<boolean | null>(null)
const checkingPublishedState = ref(false)
const exportOpen = ref(false)
const exportLoading = ref(false)
const backup = ref<ProductionBackup | null>(null)
const prepareError = ref('')
const isExporting = ref(false)
const activeExportScope = ref<'full' | 'drafts' | 'favorites'>('full')
const lastRequestedScope = ref<'full' | 'drafts' | 'favorites'>('full')
const exportError = ref('')
const lastExportSummary = ref('')
const exportProgress = ref<BackupProgressEvent>({ phase: 'downloading', current: 0, total: 0 })
let exportAbortController: AbortController | null = null
let exportRunId = 0
let previouslyFocusedElement: HTMLElement | null = null

const importResult = ref<BackupValidationResult | null>(null)
const busyAction = ref<'idle' | 'validating' | 'restoring-design' | 'importing-draft' | 'restoring-full'>('idle')
const isBusy = computed(() => busyAction.value !== 'idle')
const selectedSnapshotId = ref('')
const restorePublishedSite = ref(false)
const designRestoredMessage = ref('')
const importedDraftInfo = ref<{ revisionId: string; revisionNumber: number; uploadedMediaCount: number } | null>(null)
const fullRestoreInfo = ref<FullBackupRestoreResult | null>(null)
const restoreError = ref('')
const importProgress = ref<BackupProgressEvent>({ phase: 'checking', current: 0, total: 0 })
let validationRunId = 0
const pageError = ref('')
const showResetModal = ref(false)
const resetConfirmText = ref('')
const canConfirmReset = computed(() => resetConfirmText.value.trim().toUpperCase() === 'RESET')
const resetLoading = ref(false)
const resetStatus = ref('')

const designSystemPayload = computed(() => importResult.value ? extractBackupDesignSystem(importResult.value) : null)
const snapshotChoices = computed(() => importResult.value ? listBackupSnapshots(importResult.value) : [])
const selectedSnapshotChoice = computed(() => snapshotChoices.value.find((choice) => choice.id === selectedSnapshotId.value) ?? snapshotChoices.value[0] ?? null)

const isEmptyWorkspace = computed(() => Boolean(
  backup.value
  && !backup.value.published
  && backup.value.drafts.length === 0
  && backup.value.favorites.length === 0
  && (backup.value.libraryAssets?.length ?? 0) === 0
  && (backup.value.messages?.length ?? 0) === 0
  && (backup.value.certificates?.length ?? 0) === 0
  && !backup.value.contactLinks
))

const fullArchiveSummaryLine = computed(() => {
  if (!backup.value) return ''
  const parts: string[] = []
  if (backup.value.published) parts.push('Published site')
  parts.push(`${backup.value.drafts.length} ${backup.value.drafts.length === 1 ? 'draft' : 'drafts'}`)
  parts.push(`${backup.value.mediaManifest.length} ${backup.value.mediaManifest.length === 1 ? 'image' : 'images'}`)
  const msgCount = backup.value.messages?.length ?? 0
  if (msgCount > 0) parts.push(`${msgCount} ${msgCount === 1 ? 'message' : 'messages'}`)
  const certCount = backup.value.certificates?.length ?? 0
  if (certCount > 0) parts.push(`${certCount} ${certCount === 1 ? 'certificate' : 'certificates'}`)
  if (backup.value.contactLinks) parts.push('contact links')
  return parts.join(', ')
})

const secondaryExportScopeLine = computed(() => {
  if (!backup.value) return 'Layouts, colors, fonts & decorations'
  const parts: string[] = []
  parts.push(`Published ${backup.value.published ? 1 : 0}`)
  parts.push(`Favorites ${backup.value.favorites.length}`)
  if (backup.value.contactLinks) parts.push('Contact saved')
  return parts.join(', ')
})

const exportProgressLabel = computed(() => {
  if (exportProgress.value.phase === 'packing') return 'Packaging archive into ZIP...'
  if (exportProgress.value.total > 0) {
    return `Bundling image ${Math.min(exportProgress.value.current + 1, exportProgress.value.total)} of ${exportProgress.value.total}...`
  }
  return 'Preparing ZIP archive...'
})

const importProgressLabel = computed(() => {
  if (importProgress.value.phase === 'saving') return 'Saving Draft & remapping media...'
  if (importProgress.value.total > 0) {
    return `Uploading embedded image ${Math.min(importProgress.value.current + 1, importProgress.value.total)} of ${importProgress.value.total}...`
  }
  return 'Checking repository storage...'
})

const formattedBundledBytes = computed(() => {
  const bytes = importResult.value?.embeddedMedia?.totalBytes ?? 0
  if (bytes <= 0) return '0 KB'
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
})

function formatPackageKindLabel(kind: BackupValidationResult['kind']): string {
  if (kind === 'production-backup') return 'Full Portfolio Archive'
  if (kind === 'scoped-archive') return 'Scoped ZIP Archive'
  if (kind === 'editor-snapshot') return 'Snapshot JSON'
  if (kind === 'design-system') return 'Design System JSON'
  return 'Unknown'
}

async function refreshPublishedState(): Promise<void> {
  checkingPublishedState.value = true
  try {
    const publishedRevision = await editorPublishRepository.getPublishedRevision()
    hasActivePublished.value = Boolean(publishedRevision)
  } catch {
    hasActivePublished.value = site.guestRuntimeSource === null ? null : site.guestRuntimeSource === 'published'
  } finally {
    checkingPublishedState.value = false
  }
}

onMounted(() => {
  void refreshPublishedState()
})

async function openExport(): Promise<void> {
  const currentRun = ++exportRunId
  previouslyFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null
  exportOpen.value = true
  exportLoading.value = true
  isExporting.value = false
  prepareError.value = ''
  exportError.value = ''
  lastExportSummary.value = ''
  pageError.value = ''
  backup.value = null
  await nextTick()
  exportDialog.value?.focus()
  try {
    const prepared = await createProductionBackup()
    if (currentRun !== exportRunId) return
    backup.value = prepared
  } catch (error) {
    if (currentRun !== exportRunId) return
    prepareError.value = error instanceof Error ? error.message : 'Backup could not be prepared.'
    pageError.value = prepareError.value
    productFeedback.error('Backup preparation failed', prepareError.value)
  } finally {
    if (currentRun === exportRunId) exportLoading.value = false
  }
}

function closeExport(): void {
  exportRunId += 1
  if (isExporting.value && exportAbortController) {
    exportAbortController.abort()
  }
  isExporting.value = false
  exportOpen.value = false
  const returnTarget = previouslyFocusedElement
  previouslyFocusedElement = null
  void nextTick(() => {
    returnTarget?.focus()
  })
}

function handleExportModalKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeExport()
    return
  }
  if (event.key !== 'Tab' || !exportDialog.value) return
  const focusable = [...exportDialog.value.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((element) => element.offsetParent !== null)
  if (focusable.length === 0) return
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  if (event.shiftKey && (document.activeElement === first || document.activeElement === exportDialog.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function cancelZipExport(): void {
  exportAbortController?.abort()
}

async function startZipExport(scope: 'full' | 'drafts' | 'favorites'): Promise<void> {
  if (!backup.value || isExporting.value) return
  const currentRun = ++exportRunId
  isExporting.value = true
  activeExportScope.value = scope
  lastRequestedScope.value = scope
  exportError.value = ''
  lastExportSummary.value = ''
  exportProgress.value = { phase: 'downloading', current: 0, total: 0 }
  exportAbortController = new AbortController()
  try {
    const onProgress = (progress: BackupProgressEvent) => {
      if (currentRun === exportRunId) exportProgress.value = progress
    }
    const result = scope === 'full'
      ? await exportBackupZip(backup.value, { signal: exportAbortController.signal, onProgress })
      : await exportScopedArchiveZip(backup.value, scope, { signal: exportAbortController.signal, onProgress })
    if (currentRun !== exportRunId) return

    const countNote = result.bundledMediaCount > 0
      ? ` (${result.bundledMediaCount} bundled ${result.bundledMediaCount === 1 ? 'image' : 'images'})`
      : ''
    lastExportSummary.value = `Downloaded ${result.filename}${countNote}.`
    productFeedback.success('ZIP archive exported', `${result.filename}${countNote}`)
  } catch (error) {
    if (currentRun !== exportRunId) return
    const message = error instanceof Error ? error.message : 'ZIP export failed.'
    if (message === 'Export cancelled.') {
      exportError.value = 'Export was cancelled before the ZIP finished.'
    } else {
      exportError.value = message
      productFeedback.error('ZIP export failed', message)
    }
  } finally {
    if (currentRun === exportRunId) {
      isExporting.value = false
      exportAbortController = null
    }
  }
}

async function validateImport(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || isBusy.value) return
  const currentRun = ++validationRunId
  busyAction.value = 'validating'
  pageError.value = ''
  designRestoredMessage.value = ''
  importedDraftInfo.value = null
  fullRestoreInfo.value = null
  restoreError.value = ''
  selectedSnapshotId.value = ''
  importProgress.value = { phase: 'checking', current: 0, total: 0 }
  try {
    const result = await validateBackupFile(file)
    if (currentRun !== validationRunId) return
    importResult.value = result
    if (result.valid) {
      pageError.value = ''
      selectedSnapshotId.value = listBackupSnapshots(result)[0]?.id ?? ''
      restorePublishedSite.value = result.summary.published > 0 && hasActivePublished.value !== true
      productFeedback.success('Backup is valid', `Contains ${result.summary.drafts} Drafts, ${result.summary.bundledMedia} images, and ${result.summary.messages} messages.`)
    } else {
      pageError.value = result.errors[0] || 'Backup validation failed'
      productFeedback.error('Backup validation failed', pageError.value)
    }
  } catch (error) {
    if (currentRun !== validationRunId) return
    pageError.value = error instanceof Error ? error.message : 'File validation failed.'
    productFeedback.error('File validation failed', pageError.value)
  } finally {
    if (currentRun === validationRunId) busyAction.value = 'idle'
    if (fileInput.value) fileInput.value.value = ''
  }
}

async function restoreDesignSystemFromBackup(): Promise<void> {
  const payload = designSystemPayload.value
  if (!payload || isBusy.value) return
  busyAction.value = 'restoring-design'
  designRestoredMessage.value = ''
  restoreError.value = ''
  try {
    const outcome = await designSystem.replaceWorkspace(payload)
    if (!outcome.localSaved) throw new Error(outcome.message)
    designRestoredMessage.value = outcome.message
    productFeedback.success('Design System restored', outcome.message)
  } catch (error) {
    restoreError.value = error instanceof Error ? error.message : 'Design System restore failed.'
    productFeedback.error('Design System restore failed', restoreError.value)
  } finally {
    busyAction.value = 'idle'
  }
}

async function restoreCompleteArchive(): Promise<void> {
  if (!importResult.value?.valid || importResult.value.kind !== 'production-backup' || isBusy.value) return
  busyAction.value = 'restoring-full'
  fullRestoreInfo.value = null
  importedDraftInfo.value = null
  designRestoredMessage.value = ''
  restoreError.value = ''
  importProgress.value = { phase: 'checking', current: 0, total: 0 }
  try {
    const summary = await restoreFullBackup(importResult.value, {
      includePublished: restorePublishedSite.value,
      onProgress: (progress) => {
        importProgress.value = progress
      }
    })
    fullRestoreInfo.value = summary
    if (summary.publishedRestored) hasActivePublished.value = true
    productFeedback.success(
      'Full archive restored',
      `${summary.draftsRestored} draft(s), ${summary.mediaUploadedCount} uploaded asset(s), ${summary.messagesRestored} message(s).`
    )
  } catch (error) {
    restoreError.value = error instanceof Error ? error.message : 'Full archive restore failed.'
    productFeedback.error('Full archive restore failed', restoreError.value)
  } finally {
    busyAction.value = 'idle'
    importProgress.value = { phase: 'checking', current: 0, total: 0 }
  }
}

async function restoreSnapshotAsDraft(): Promise<void> {
  const choice = selectedSnapshotChoice.value
  if (!choice || isBusy.value) return
  busyAction.value = 'importing-draft'
  importedDraftInfo.value = null
  restoreError.value = ''
  importProgress.value = { phase: 'checking', current: 0, total: 0 }
  try {
    const saved = await importBackupSnapshotAsDraft(choice.snapshot, {
      embeddedMedia: importResult.value?.embeddedMedia,
      draftName: choice.draftName ?? null,
      onProgress: (progress) => {
        importProgress.value = progress
      }
    })
    importedDraftInfo.value = saved
    const uploadMsg = saved.uploadedMediaCount > 0
      ? `${saved.uploadedMediaCount} bundled image(s) uploaded. `
      : ''
    productFeedback.success(`Imported as Draft #${saved.revisionNumber}`, `${uploadMsg}Live Published site was not changed.`)
  } catch (error) {
    restoreError.value = error instanceof Error ? error.message : 'Snapshot import failed.'
    productFeedback.error('Snapshot import failed', restoreError.value)
  } finally {
    busyAction.value = 'idle'
    importProgress.value = { phase: 'checking', current: 0, total: 0 }
  }
}

function openImportedDraft(): void {
  if (!importedDraftInfo.value) return
  void router.push({ name: 'admin-edit', query: { draft: importedDraftInfo.value.revisionId } })
}

function openResetModal(): void {
  resetConfirmText.value = ''
  resetStatus.value = ''
  showResetModal.value = true
  void nextTick(() => resetDialog.value?.focus())
}

function closeResetModal(): void {
  if (resetLoading.value) return
  showResetModal.value = false
  resetConfirmText.value = ''
  resetStatus.value = ''
}

async function executeResetSystem(): Promise<void> {
  if (!canConfirmReset.value || resetLoading.value) return
  try {
    resetLoading.value = true
    resetStatus.value = 'Clearing published revisions...'
    const { supabaseClient } = await import('../../lib/supabaseClient')
    if (supabaseClient) {
      const { error } = await supabaseClient.rpc('reset_site_to_default')
      if (error) throw error

      invalidatePublishedRuntimeCache(0)
      hasActivePublished.value = false
      productFeedback.success('System Reset Complete', 'The published site has been reverted to factory defaults.')
      window.location.reload()
    } else {
      throw new Error('Supabase client not available.')
    }
  } catch (err: any) {
    const errorMsg = err?.message || (typeof err === 'string' ? err : 'Unknown error')
    resetStatus.value = `Reset failed: ${errorMsg}`
    console.error('Factory Reset Error:', err)
  } finally {
    resetLoading.value = false
  }
}
</script>

<style scoped>
.maintenance-page{background:#F6F4E8;min-height:100vh;display:flex;justify-content:center;padding:0 2rem 2rem;font-family:'Inter',system-ui,sans-serif}.maintenance-container{width:100%;max-width:880px;display:flex;flex-direction:column;gap:18px;margin-top:24px}.maintenance-card{background:#FAF9F5;border-radius:24px;padding:20px;box-shadow:0 8px 25px -12px rgba(90,62,53,.1),0 0 0 1px rgba(90,62,53,.05);display:flex;align-items:center;gap:20px;width:100%;text-align:left;cursor:pointer;border:none;transition:all .2s ease;color:inherit}.maintenance-card:hover{transform:translateY(-2px);box-shadow:0 12px 30px -8px rgba(90,62,53,.12),0 0 0 1px rgba(90,62,53,.06)}.maintenance-card:disabled{cursor:not-allowed;opacity:.72}.maintenance-card:disabled:hover{transform:none;box-shadow:0 8px 25px -12px rgba(90,62,53,.1),0 0 0 1px rgba(90,62,53,.05)}.maintenance-card:focus-visible{outline:3px solid #3F2B24;outline-offset:3px}.maintenance-illustration{flex:0 0 38%;max-width:180px;display:flex;align-items:center;justify-content:center;height:96px;border-radius:16px;background:linear-gradient(150deg,#FFF5EB 0%,#FFE4B5 100%);box-shadow:inset 0 2px 6px rgba(90,62,53,.06)}.illustration-icon{width:40px;height:40px;color:#7B5F3B;opacity:.85}.maintenance-content{flex:1;display:flex;flex-direction:column;min-width:0}.maintenance-title{margin:0 0 4px;font-size:1rem;font-weight:600;color:#5A3E35}.maintenance-description{margin:0;font-size:.8125rem;color:#6E5130;line-height:1.4}.maintenance-chevron{flex:0 0 auto;display:flex;align-items:center;justify-content:center;color:#5A3E35;opacity:.75}.chevron-icon{width:16px;height:16px}.maintenance-info-banner{display:flex;align-items:flex-start;gap:10px;padding:14px 16px;background:#EBE9E0;border:1px solid #C9C2B3;border-radius:18px;font-size:.8125rem;color:#5E483E;line-height:1.45}.info-icon{width:16px;height:16px;flex-shrink:0;margin-top:2px;color:#8D5005}.maintenance-file-input{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}

.validation-result{display:grid;grid-template-columns:auto minmax(0,1fr);gap:.75rem;border:1.5px solid #547360;border-radius:18px;padding:1rem;background:#EEF7F1;color:#3F2B24}.validation-result--error{border-color:#9B3A42;background:#FFF0EF}.validation-body{min-width:0}.validation-result strong{display:block;margin:0;font-size:.9375rem;color:#2D523A}.validation-result--error strong{color:#9B3A42}.validation-result ul{margin:.55rem 0;padding-left:1.2rem;font-size:.8125rem;line-height:1.45;color:#3F2B24}.validation-result small{display:block;margin-top:.55rem;color:#5C473E;font-size:.75rem;line-height:1.4}
.validation-summary-list{display:flex;flex-wrap:wrap;gap:.45rem 1rem;margin:.55rem 0 .25rem;padding:.55rem .75rem;border-radius:10px;background:rgba(255,255,255,.78)}.validation-summary-chip{display:inline-flex;align-items:baseline;gap:.35rem;font-size:.78rem}.validation-summary-chip dt{color:#5C473E;font-weight:600}.validation-summary-chip dd{margin:0;color:#3F2B24;font-weight:800;font-variant-numeric:tabular-nums}
.validation-media-notice{display:flex;align-items:flex-start;gap:.55rem;margin-top:.65rem;padding:.65rem .8rem;border:1.5px solid #487559;border-radius:10px;background:#E4F1E8;color:#2D523A;font-size:.8125rem;font-weight:600;line-height:1.45}.validation-media-notice svg{flex:0 0 auto;margin-top:.1rem}
.validation-actions{display:grid;gap:.7rem;margin-top:.9rem;padding-top:.85rem;border-top:1px solid rgba(45,82,58,.2)}
.validation-full-restore{display:flex;flex-direction:column;gap:.55rem;padding:.75rem .85rem;border:1.5px solid #C5A99B;border-radius:12px;background:#FBF7EF}
.validation-restore-option{display:inline-flex;align-items:center;gap:.5rem;min-height:36px;color:#3F2B24;font-size:.8125rem;font-weight:700;cursor:pointer}
.validation-restore-option input{width:18px;height:18px;accent-color:#8D363A;cursor:pointer}
.validation-action-btn--restore-all{min-height:48px;width:100%;border-color:#8D363A;background:#8D363A;color:#FFFFFF;font-size:.875rem;box-shadow:0 4px 12px rgba(141,54,58,.2)}
.validation-action-btn--restore-all:hover:not(:disabled){border-color:#74292C;background:#74292C}
.validation-full-hint{margin:0;color:#5E483E;font-size:.75rem;line-height:1.4}
.validation-snapshot-picker{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}.validation-snapshot-picker label{color:#3F2B24;font-size:.8125rem;font-weight:700}.validation-snapshot-picker select{min-width:0;max-width:100%;flex:1 1 240px;min-height:44px;border:1.5px solid #5D7F6A;border-radius:10px;padding:.55rem .75rem;background:#FFFFFF;color:#3F2B24;font-size:.8125rem}.validation-snapshot-single{margin:0;color:#3F2B24;font-size:.8125rem;font-weight:600}
.validation-upload-progress{display:flex;flex-direction:column;gap:.45rem;border:1.5px solid #5D7F6A;border-radius:12px;padding:.75rem .85rem;background:#FFFFFF;color:#2D523A}.validation-upload-progress__head{display:flex;align-items:center;justify-content:space-between;gap:.5rem;font-size:.8125rem;font-weight:700}.validation-upload-progress__label{display:inline-flex;align-items:center;gap:.45rem;min-width:0}.validation-upload-progress__count{font-family:'JetBrains Mono',monospace;font-size:.75rem;font-variant-numeric:tabular-nums;color:#5C473E}.validation-progress-bar{width:100%;height:8px;border:1px solid #5D7F6A;border-radius:999px;background:#D9ECE0;accent-color:#355D44;overflow:hidden}.validation-progress-bar::-webkit-progress-bar{background:#D9ECE0;border-radius:999px}.validation-progress-bar::-webkit-progress-value{background:#355D44;border-radius:999px}.validation-upload-progress__file{color:#5C473E;font-family:'JetBrains Mono',monospace;font-size:.72rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.validation-action-buttons{display:flex;flex-wrap:wrap;gap:.55rem}.validation-action-btn{min-height:44px;border:1.5px solid #5D7F6A;border-radius:10px;padding:.6rem .95rem;background:#FFFDF8;color:#355D44;font-size:.8125rem;font-weight:700;cursor:pointer}.validation-action-btn--primary{border-color:#355D44;background:#355D44;color:#FFFFFF}.validation-action-btn--primary:hover:not(:disabled){border-color:#294A35;background:#294A35}.validation-action-btn:disabled{border-color:#8A9B90;background:#E4ECE7;color:#4C6154;cursor:not-allowed}.validation-action-btn[aria-busy="true"]{border-color:#5D7F6A;background:#E4F1E8;color:#2B4C38;cursor:wait}.validation-action-btn--restore-all[aria-busy="true"]{border-color:#74292C;background:#74292C;color:#FFFFFF;cursor:wait}.validation-action-btn:focus-visible,.validation-link-btn:focus-visible,.validation-snapshot-picker select:focus-visible{outline:3px solid #3F2B24;outline-offset:2px}.validation-action-status{margin:.65rem 0 0;padding:.65rem .8rem;border-radius:10px;background:rgba(255,255,255,.85);color:#2D523A;font-size:.8125rem;font-weight:600}.validation-action-status--draft,.validation-action-status--full{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.55rem}.validation-action-status--full{flex-direction:column;align-items:stretch}.validation-full-summary{line-height:1.45}.validation-full-warnings{margin:.35rem 0 0;padding-left:1.1rem;font-size:.75rem;color:#7A490D}.validation-full-links{display:flex;flex-wrap:wrap;gap:.5rem}.validation-link-btn{min-height:44px;border:1.5px solid #355D44;border-radius:10px;padding:.55rem .9rem;background:#FFFFFF;color:#355D44;font-size:.8125rem;font-weight:700;cursor:pointer}.validation-link-btn:hover{background:#355D44;color:#FFFFFF}.validation-action-error{margin:.65rem 0 0;padding:.65rem .8rem;border-radius:10px;background:#FFF0EF;border:1px solid #9B3A42;color:#9B3A42;font-size:.8125rem;font-weight:600}.maintenance-error{margin:0;border-radius:12px;padding:.75rem;background:#FFF0EF;color:#9B3A42;font-size:.8125rem}

.maintenance-modal-backdrop{position:fixed;z-index:5000;inset:0;display:grid;place-items:center;padding:1rem;background:rgba(47,36,31,.42);backdrop-filter:blur(3px)}
.maintenance-modal{width:min(580px,100%);max-height:min(760px,92dvh);overflow:auto;border:1.5px solid #856B5E;border-radius:20px;padding:1.5rem;background:#FBF7EF;color:#3F2B24;box-shadow:0 24px 60px rgba(49,37,32,.26);outline:0}
.maintenance-modal--export{display:flex;flex-direction:column;overflow:hidden}
.maintenance-modal header,.export-modal-header{display:flex;align-items:flex-start;justify-content:space-between;gap:.85rem}
.maintenance-modal header span{color:#8D363A;font-size:.68rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase}
.maintenance-modal h2{margin:0;color:#3F2B24;font:700 clamp(1.2rem,2.5vw,1.4rem)/1.22 Georgia,serif}
.export-modal-heading{min-width:0}.export-modal-subtitle{margin:.4rem 0 0;max-width:58ch;color:#5E483E;font-size:.875rem;line-height:1.45}
.modal-close{display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;border:1.5px solid #8F7568;border-radius:50%;background:#FFFFFF;color:#3F2B24;cursor:pointer;transition:background-color .16s ease,border-color .16s ease}
.modal-close:hover{background:#F2ECE1;border-color:#8D363A}
.export-modal-body{flex:1 1 auto;min-height:0;overflow-y:auto;margin:1.1rem -.25rem -.35rem;padding:.15rem .25rem .35rem;display:flex;flex-direction:column;gap:1rem}
.export-loading{display:flex;flex-direction:column;gap:.75rem;padding:.75rem 0}
.export-loading-caption{margin:0;text-align:center;color:#5E483E;font-size:.84rem;font-weight:600}
.spin{animation:maintenance-spin .8s linear infinite}

.export-inventory-panel{border-radius:12px;background:#F2ECE1;cursor:default}
.export-inventory-title{margin:0;padding:.8rem .95rem 0;color:#5E483E;font-size:.78rem;font-weight:700}
.backup-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:0;padding:.65rem .95rem .8rem}
.backup-summary-item{display:flex;flex-direction:column;gap:.15rem;padding:.1rem .65rem}
.backup-summary-item:first-child{padding-left:0}
.backup-summary-item+.backup-summary-item{border-left:1px solid #CBB9A6}
.backup-summary-item dt{color:#5E483E;font-size:.75rem;font-weight:600}
.backup-summary-item dd{margin:0;color:#3F2B24;font-size:1.18rem;font-weight:800;font-variant-numeric:tabular-nums}
.backup-media-readout{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.4rem .75rem;padding:.68rem .95rem;border-top:1px solid #D9CCBC;background:#EFE8DC;border-radius:0 0 12px 12px;font-size:.8125rem;line-height:1.4}
.backup-media-count{display:inline-flex;align-items:center;gap:.45rem;color:#2C523B;font-weight:600}
.backup-media-scope{color:#5E483E;font-size:.75rem;font-weight:600}

.export-empty-notice{display:flex;align-items:flex-start;gap:.55rem;border:1px solid #D3AD6A;border-radius:12px;padding:.75rem .9rem;background:#FFF7E6;color:#7A490D;font-size:.8125rem;line-height:1.45}
.export-empty-notice svg{flex:0 0 auto;margin-top:.1rem}

.export-actions-zone{padding-top:1rem;border-top:1px solid #D9CCBC;display:flex;flex-direction:column;gap:1rem}
.export-primary-actions{display:grid;grid-template-columns:1fr}
.export-btn-primary{display:flex;align-items:center;gap:.85rem;width:100%;min-height:72px;border:1.5px solid #8D363A;border-radius:14px;padding:.9rem 1rem;background:#8D363A;color:#FFFFFF;text-align:left;cursor:pointer;box-shadow:0 4px 12px rgba(141,54,58,.22);transition:background-color .16s ease,border-color .16s ease,transform .16s ease,box-shadow .16s ease}
.export-btn-primary:hover:not(:disabled){background:#74292C;border-color:#74292C;transform:translateY(-1px);box-shadow:0 6px 16px rgba(116,41,44,.28)}
.export-btn-primary:active:not(:disabled){background:#5D2023;border-color:#5D2023;transform:translateY(0)}
.export-btn-primary:disabled{background:#EFEAE2;border-color:#8D786C;color:#614B41;cursor:not-allowed;box-shadow:none;transform:none}
.export-btn-primary:disabled .export-btn-primary__text small{color:#614B41}
.export-btn-primary:disabled .export-btn-primary__icon{background:#E2D7CA;color:#614B41}
.export-btn-primary:disabled .export-ext-tag{background:#DFD5C8;color:#614B41}
.export-btn-primary[aria-busy="true"]{background:#74292C;border-color:#74292C;color:#FFFFFF;cursor:wait}
.export-btn-primary[aria-busy="true"] .export-btn-primary__text small{color:#FCECEB}
.export-btn-primary[aria-busy="true"] .export-btn-primary__icon,.export-btn-primary[aria-busy="true"] .export-ext-tag{background:rgba(255,255,255,.18);color:#FFFFFF}
.export-btn-primary__icon{display:grid;place-items:center;flex:0 0 auto;width:2.5rem;height:2.5rem;border-radius:10px;background:rgba(255,255,255,.16);color:#FFFFFF}
.export-btn-primary__text{flex:1;min-width:0;display:flex;flex-direction:column;gap:.2rem}
.export-btn-primary__text strong{font-size:.9375rem;font-weight:700;line-height:1.2}
.export-btn-primary__text small{color:#FCECEB;font-size:.78rem;font-weight:500;line-height:1.35}
.export-ext-tag{flex:0 0 auto;padding:.26rem .55rem;border-radius:6px;background:rgba(255,255,255,.18);color:#FFFFFF;font-family:'JetBrains Mono',monospace;font-size:.72rem;font-weight:700}
.export-ext-tag--subtle{background:#F2ECE1;color:#5E483E}

.export-scoped-block{display:flex;flex-direction:column;gap:.55rem}
.export-scoped-heading{margin:0;color:#5E483E;font-size:.8125rem;font-weight:700}
.export-scoped-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.65rem}
.export-btn-scoped{display:flex;align-items:center;gap:.65rem;width:100%;min-height:56px;border:1.5px solid #947A6C;border-radius:12px;padding:.65rem .8rem;background:#FAF6EE;color:#3F2B24;text-align:left;cursor:pointer;transition:border-color .16s ease,background-color .16s ease}
.export-btn-scoped:hover:not(:disabled){border-color:#8D363A;background:#FFF7F6}
.export-btn-scoped:active:not(:disabled){background:#F3E7E3}
.export-btn-scoped:disabled{border:1.5px dashed #8D786C;background:#EFEAE2;color:#614B41;cursor:not-allowed}
.export-btn-scoped__icon{display:grid;place-items:center;flex:0 0 auto;width:2.1rem;height:2.1rem;border-radius:8px;background:#EFE6DA;color:#8D363A}
.export-btn-scoped:disabled .export-btn-scoped__icon{background:#E2D7CA;color:#614B41}
.export-btn-scoped__text{flex:1;min-width:0;display:flex;flex-direction:column;gap:.1rem}
.export-btn-scoped__text strong{font-size:.84rem;font-weight:700;line-height:1.2}
.export-btn-scoped__text small{color:#5E483E;font-size:.75rem;font-weight:500;line-height:1.3}
.export-btn-scoped:disabled .export-btn-scoped__text small{color:#614B41}

.export-progress-box{display:flex;flex-direction:column;gap:.5rem;border:1.5px solid #947A6C;border-radius:12px;padding:.85rem 1rem;background:#F2ECE1}
.export-progress-head,.export-progress-foot{display:flex;align-items:center;justify-content:space-between;gap:.75rem}
.export-progress-label{display:inline-flex;align-items:center;gap:.45rem;color:#3F2B24;font-size:.8125rem;font-weight:700}
.export-progress-count{color:#5E483E;font-family:'JetBrains Mono',monospace;font-size:.75rem;font-weight:700;font-variant-numeric:tabular-nums}
.export-progress-bar{width:100%;height:8px;border:1px solid #947A6C;border-radius:999px;background:#FBF7EF;accent-color:#8D363A;overflow:hidden}
.export-progress-bar::-webkit-progress-bar{background:#FBF7EF;border-radius:999px}
.export-progress-bar::-webkit-progress-value{background:#8D363A;border-radius:999px}
.export-progress-file{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#5E483E;font-family:'JetBrains Mono',monospace;font-size:.72rem}
.export-cancel-btn{flex:0 0 auto;min-height:44px;padding:.45rem .85rem;border:1.5px solid #8F7568;border-radius:10px;background:#FFFFFF;color:#3F2B24;font-size:.78rem;font-weight:700;cursor:pointer}
.export-cancel-btn:hover{background:#F2ECE1;border-color:#8D363A}

.export-error-box{display:flex;flex-wrap:wrap;align-items:flex-start;gap:.65rem;border:1.5px solid #9B3A42;border-radius:12px;padding:.85rem 1rem;background:#FFF0EF;color:#3F2B24}
.export-error-box svg{flex:0 0 auto;margin-top:.1rem;color:#9B3A42}
.export-error-copy{flex:1 1 200px;min-width:0}
.export-error-copy strong{display:block;color:#9B3A42;font-size:.875rem}
.export-error-copy p{margin:.25rem 0 0;color:#3F2B24;font-size:.8125rem;line-height:1.45}
.export-retry-btn{flex:0 0 auto;min-height:44px;padding:.5rem .95rem;border:1.5px solid #9B3A42;border-radius:10px;background:#9B3A42;color:#FFFFFF;font-size:.8125rem;font-weight:700;cursor:pointer}
.export-retry-btn:hover{background:#7E2C33;border-color:#7E2C33}

.export-success-box,.export-boundary{display:flex;align-items:flex-start;gap:.55rem;margin:0;border-radius:12px;padding:.8rem .9rem;font-size:.8125rem;line-height:1.45}
.export-success-box{border:1.5px solid #487559;background:#EEF7F1;color:#2D523A;font-weight:600}
.export-boundary{background:#EFE8DC;color:#5E483E}
.export-success-box svg,.export-boundary svg{flex:0 0 auto;margin-top:.1rem;color:#2D523A}

.maintenance-modal button:focus-visible{outline:none;box-shadow:0 0 0 2px #FBF7EF,0 0 0 5px #3F2B24}
@keyframes maintenance-spin{to{transform:rotate(360deg)}}

.reset-modal-content{margin-top:1.25rem;color:#5a3e35;line-height:1.5}.reset-warning-text{margin:0 0 1rem 0;padding:.85rem 1rem;background:#fff0ef;border:1px solid #e2b9b9;border-radius:12px;color:#963f47;font-size:.85rem;line-height:1.4}.reset-features-list{list-style:none;padding:0;margin:0 0 1.1rem 0;display:flex;flex-direction:column;gap:.75rem}.reset-features-list li{display:flex;align-items:flex-start;gap:.5rem;font-size:.85rem;color:#7b5f3b}.reset-features-list li svg{flex-shrink:0;color:#b45f04;margin-top:.15rem}.reset-features-list li.reset-feature-danger{color:#963f47}.reset-features-list li.reset-feature-danger svg{color:#c93d4d}.reset-confirm-field{display:flex;flex-direction:column;gap:.4rem;margin-bottom:1.1rem}.reset-confirm-field label{font-size:.82rem;color:#5a3e35}.reset-confirm-field input{width:100%;padding:.65rem .8rem;border:1px solid #ddc9bf;border-radius:12px;background:#fff;color:#4e3932;font-size:.88rem;font-weight:600;box-sizing:border-box}.reset-confirm-field input:focus{outline:2px solid #b85b69;outline-offset:1px}.reset-modal-actions{display:flex;justify-content:flex-end;gap:.65rem;padding-top:1rem;border-top:1px solid rgba(91,67,57,.1)}.reset-modal-actions button{min-height:44px;padding:.65rem 1.25rem;border-radius:99px;font-weight:600;font-size:.85rem;cursor:pointer;display:flex;align-items:center;gap:.4rem;transition:all .2s}.reset-modal-actions .btn-cancel{background:transparent;border:1px solid #decfc5;color:#684e45}.reset-modal-actions .btn-cancel:hover{background:#f4eee6}.reset-modal-actions .btn-danger{background:#e11d48;border:1px solid #be123c;color:#fff;box-shadow:0 2px 8px rgba(225,29,72,.2)}.reset-modal-actions .btn-danger:not(:disabled):hover{background:#be123c}.reset-modal-actions button:disabled{opacity:.6;cursor:not-allowed}

@media(max-width:768px){
  .maintenance-page{padding:0 .85rem 1.5rem}
  .maintenance-card{position:relative;flex-direction:column;text-align:center}
  .maintenance-content{text-align:center;align-items:center}
  .maintenance-illustration{flex:0 0 auto;max-width:140px;margin:0 auto}
  .maintenance-chevron{position:absolute;top:20px;right:20px}
}
@media(max-width:559px){
  .maintenance-modal-backdrop{padding:.75rem}
  .maintenance-modal{padding:1rem;border-radius:18px}
  .export-modal-body{gap:.75rem;margin-top:.85rem}
  .backup-summary{grid-template-columns:repeat(2,minmax(0,1fr));row-gap:.55rem}
  .backup-summary-item:nth-child(odd){padding-left:0;border-left:none}
  .backup-summary-item:nth-child(n+3){padding-top:.55rem;border-top:1px solid #CBB9A6}
  .export-scoped-actions{grid-template-columns:1fr}
  .validation-action-buttons{flex-direction:column}
  .validation-action-btn,.validation-link-btn,.validation-snapshot-picker select{width:100%;justify-content:center}
}
@media(prefers-reduced-motion:reduce){
  .maintenance-card,.modal-close,.export-btn-primary,.export-btn-scoped,.spin{transition:none;animation:none}
}
</style>
