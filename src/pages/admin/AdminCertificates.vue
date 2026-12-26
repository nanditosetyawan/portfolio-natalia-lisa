<template>
  <section class="library-page admin-certificates">
    <header class="library-heading">
      <div>
        <p class="eyebrow">Workspace</p>
        <h1>Manage Certifikat</h1>
        <p>Kelola data sertifikat dan sinkronkan ke draf halaman utama.</p>
      </div>
    </header>

    <div class="certificates-toolbar">
      <div class="toolbar-left">
        <button type="button" class="add-btn" @click="openAddModal">
          <Plus :size="16" stroke-width="2.5" />
          <span>Tambah Sertifikat</span>
        </button>
        <span class="cert-count">
          <strong>{{ certificates.length }}</strong>
          <span>/ 20 Sertifikat</span>
        </span>
      </div>

      <div class="toolbar-right">
        <div class="draft-sync-bar">
          <label for="draft-select" class="draft-label">
            <Layers :size="14" aria-hidden="true" />
            <span>Draf</span>
          </label>
          <div class="draft-dropdown-wrapper">
            <select
              id="draft-select"
              v-model="selectedDraftId"
              class="draft-dropdown"
              :disabled="loadingDrafts || draftsList.length === 0"
            >
              <option disabled value="">
                {{ loadingDrafts ? 'Memuat draf...' : 'Belum ada draf tersimpan' }}
              </option>
              <option v-for="draft in draftsList" :key="draft.revision.id" :value="draft.revision.id">
                {{ formatDraftOptionLabel(draft) }}
              </option>
            </select>
            <span class="draft-dropdown-chevron" aria-hidden="true">
              <ChevronDown :size="15" stroke-width="2.2" />
            </span>
          </div>
          <button
            type="button"
            class="update-btn"
            @click="syncToDraft"
            :disabled="!selectedDraftId || isSyncing"
          >
            <RefreshCw :size="14" :class="{ spin: isSyncing }" />
            <span>{{ isSyncing ? 'Menyinkronkan...' : 'Update' }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- ADD / EDIT MODAL -->
    <div v-if="showModal" class="modal-backdrop" @click.self="handleModalBackdropClick">
      <div class="modal-content cert-form-modal" role="dialog" aria-modal="true" aria-labelledby="cert-form-title">
        <header class="modal-header">
          <div class="modal-title-group">
            <h2 id="cert-form-title">{{ isEditing ? 'Edit Sertifikat' : 'Tambah Sertifikat' }}</h2>
            <p class="modal-subtitle">Lengkapi informasi sertifikat dan pilih media dari Galeri Dokumen.</p>
          </div>
          <button type="button" class="modal-close-btn" aria-label="Tutup form sertifikat" @click="closeModal" :disabled="isUploading">
            <X :size="18" />
          </button>
        </header>

        <form @submit.prevent="submitCertificate" class="cert-form">
          <div class="cert-form-body">
          <div class="form-group">
            <label for="cert-title-input">Judul Sertifikat</label>
            <input
              id="cert-title-input"
              v-model="formTitle"
              type="text"
              required
              placeholder="Contoh: Sertifikat Kompetensi Keperawatan"
            />
          </div>

          <!-- FULL DATE RANGE / NOW -->
          <div class="form-group">
            <div class="field-label-row">
              <span class="field-heading">Periode Tanggal</span>
              <label class="now-toggle">
                <input v-model="formIsNow" type="checkbox" data-test="cert-now-toggle" />
                <span>Sampai Sekarang (Now)</span>
              </label>
            </div>
            <div class="date-range-grid">
              <div class="date-field" :class="{ 'is-disabled': false }">
                <label class="date-sub-label" for="cert-start-date">Tanggal Mulai</label>
                <input
                  id="cert-start-date"
                  v-model="formStartDate"
                  type="date"
                  required
                  data-test="cert-start-date"
                />
              </div>
              <div class="date-field" :class="{ 'is-disabled': formIsNow }">
                <label class="date-sub-label" for="cert-end-date">
                  Tanggal Selesai {{ formIsNow ? '(Now)' : '(Opsional)' }}
                </label>
                <input
                  id="cert-end-date"
                  v-model="formEndDate"
                  type="date"
                  :disabled="formIsNow"
                  :min="formStartDate || undefined"
                  data-test="cert-end-date"
                />
              </div>
            </div>
            <p v-if="formattedDatePreview" class="date-preview-line">
              <Calendar :size="14" aria-hidden="true" />
              <span>{{ formattedDatePreview }}</span>
            </p>
          </div>

          <div class="form-group">
            <div class="field-label-row">
              <label for="cert-desc-input">Ringkasan Kartu</label>
              <span class="char-counter" :class="{ 'near-limit': formSummary.length >= 70 }">
                {{ formSummary.length }} / {{ CERT_SUMMARY_MAX_LENGTH }}
              </span>
            </div>
            <textarea
              id="cert-desc-input"
              v-model="formSummary"
              required
              rows="2"
              :maxlength="CERT_SUMMARY_MAX_LENGTH"
              placeholder="Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do eiusmod."
            ></textarea>
          </div>

          <div class="form-group">
            <div class="field-label-row">
              <label for="cert-detail-desc-input">Detail Sertifikat</label>
              <span class="char-counter" :class="{ 'near-limit': formDetail.length >= 185 }">
                {{ formDetail.length }} / {{ CERT_DETAIL_MAX_LENGTH }}
              </span>
            </div>
            <textarea
              id="cert-detail-desc-input"
              v-model="formDetail"
              rows="3"
              :maxlength="CERT_DETAIL_MAX_LENGTH"
              placeholder="Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt..."
            ></textarea>
          </div>

          <!-- THUMBNAIL (MEDIA GALLERY DOKUMEN ONLY, NO DIRECT UPLOAD) -->
          <div class="form-group media-section">
            <label>Thumbnail (Galeri Dokumen WEBP)</label>

            <div v-if="activeThumbPreviewUrl" class="selected-thumb-card">
              <img :src="activeThumbPreviewUrl" alt="Preview thumbnail sertifikat" class="thumb-preview-img" />
              <div class="selected-thumb-meta">
                <strong>{{ activeThumbName }}</strong>
                <span>Galeri Dokumen (WEBP)</span>
              </div>
              <button
                type="button"
                class="secondary-picker-btn"
                data-test="pick-thumb-btn"
                @click="openDocumentPicker('thumbnail')"
              >
                <FolderOpen :size="15" />
                <span>Ganti</span>
              </button>
            </div>

            <button
              v-else
              type="button"
              class="gallery-picker-trigger"
              data-test="pick-thumb-btn"
              @click="openDocumentPicker('thumbnail')"
            >
              <span class="trigger-icon-wrap">
                <ImageIcon :size="20" stroke-width="1.75" />
              </span>
              <span class="trigger-copy">
                <strong>Pilih Thumbnail dari Galeri Dokumen</strong>
                <small>Gunakan file WEBP sertifikat yang tersedia di Media → Dokumen.</small>
              </span>
            </button>
          </div>

          <!-- DETAIL IMAGES (GALLERY DOKUMEN + REDIRECT TO MANAGE MEDIA DOCUMENTS) -->
          <div class="form-group media-section">
            <div class="field-label-row">
              <label>Gambar Detail Sertifikat (Maks. 3)</label>
              <span class="detail-quota">{{ totalDetailCount }} / 3</span>
            </div>

            <div v-if="totalDetailCount > 0" class="selected-files-list">
              <div v-for="(d, index) in existingDetails" :key="`existing-${d.id}`" class="selected-file-item">
                <div class="detail-frame-media">
                  <img :src="getMediaUrl(d.media_asset_id)" alt="detail preview" class="tiny-preview" />
                </div>
                <div class="detail-frame-meta">
                  <span class="file-name">{{ mediaAssetsById[d.media_asset_id]?.alt_text || `Foto Tersimpan ${index + 1}` }}</span>
                </div>
                <button type="button" class="remove-file-btn" aria-label="Hapus foto tersimpan" @click="removeExistingDetail(index)">
                  <X :size="14" />
                </button>
              </div>

              <div v-for="(asset, index) in selectedDetailAssets" :key="`gallery-${asset.id}-${index}`" class="selected-file-item">
                <div class="detail-frame-media">
                  <img v-if="asset.thumbnailUrl || asset.sourceUrl" :src="asset.thumbnailUrl || asset.sourceUrl" alt="detail preview" class="tiny-preview" />
                  <ImageIcon v-else :size="20" class="tiny-icon" />
                </div>
                <div class="detail-frame-meta">
                  <span class="file-name">{{ asset.name }}</span>
                </div>
                <button type="button" class="remove-file-btn" aria-label="Hapus foto galeri" @click="removeSelectedDetailAsset(index)">
                  <X :size="14" />
                </button>
              </div>
            </div>

            <div v-if="totalDetailCount < 3" class="detail-actions-row">
              <button
                type="button"
                class="detail-gallery-btn"
                data-test="pick-detail-btn"
                :disabled="isUploading"
                @click="openDocumentPicker('detail')"
              >
                <FolderOpen :size="16" />
                <span>Pilih dari Galeri Dokumen</span>
              </button>
              <button
                type="button"
                class="detail-upload-btn"
                data-test="cert-upload-redirect-btn"
                :disabled="isUploading"
                @click="goToDocumentUpload"
              >
                <Upload :size="15" />
                <span>Upload</span>
              </button>
            </div>
            <p v-else class="detail-limit-note">Maksimal 3 gambar detail sudah tercapai.</p>
          </div>

          <p v-if="uploadError" class="error-msg" role="alert">{{ uploadError }}</p>
          <p v-if="isUploading" class="uploading-msg">{{ uploadProgress || 'Menyimpan...' }}</p>
          </div>

          <div class="modal-actions">
            <button type="button" class="cancel-btn" @click="closeModal" :disabled="isUploading">Batal</button>
            <button type="submit" class="primary-btn" :disabled="isUploading">
              {{ isUploading ? 'Menyimpan...' : 'Simpan Sertifikat' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- ASSET PICKER MODAL (REUSED FROM EDITOR — GALERI DOKUMEN WEBP) -->
    <AssetPickerModal
      :open="pickerMode !== null"
      category="document"
      :allow-upload="false"
      centered
      :mode="pickerMode === 'thumbnail' ? 'replace' : 'insert'"
      :current-asset-id="pickerMode === 'thumbnail' ? currentThumbAssetId : null"
      eyebrow="Galeri Dokumen"
      :custom-title="pickerMode === 'thumbnail' ? 'Pilih Thumbnail Sertifikat' : 'Pilih Gambar Detail Sertifikat'"
      :custom-description="pickerMode === 'thumbnail'
        ? 'Pilih satu file WEBP sertifikat dari Media → Dokumen sebagai thumbnail.'
        : 'Pilih gambar WEBP sertifikat dari Media → Dokumen untuk tampilan detail.'"
      :custom-action-label="pickerMode === 'thumbnail' ? 'Gunakan Thumbnail' : 'Tambahkan Gambar'"
      @apply="handleDocumentAssetPicked"
      @close="pickerMode = null"
    />

    <!-- DELETE CONFIRMATION MODAL -->
    <div v-if="deleteConfirmTarget" class="modal-backdrop" @click.self="cancelDeleteCertificate">
      <div class="modal-content delete-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="cert-delete-dialog-title">
        <header class="modal-header modal-header-compact">
          <div>
            <p class="modal-eyebrow">Konfirmasi Hapus</p>
            <h2 id="cert-delete-dialog-title">Hapus Sertifikat?</h2>
          </div>
          <button type="button" class="modal-close-btn" aria-label="Tutup konfirmasi hapus" @click="cancelDeleteCertificate" :disabled="Boolean(isDeleting)">
            <X :size="18" />
          </button>
        </header>

        <p class="delete-confirm-desc">
          Sertifikat <strong>{{ deleteConfirmTarget.title }}</strong> beserta relasi fotonya akan dihapus dari daftar Manage Certifikat.
        </p>

        <div v-if="deleteReferencingPublished" class="delete-published-warning" role="alert">
          <p class="delete-published-warning-title">
            Sertifikat ini sedang tayang di situs Published aktif (Revisi #{{ deleteReferencingPublished.revision_number }}):
          </p>
          <p class="delete-published-warning-note">
            Sertifikat ini akan tetap tampil di situs publik hingga Anda melakukan <strong>Update ke Draf</strong> lalu <strong>Publish ulang</strong>. File gambarnya di Storage tetap dipertahankan agar foto di situs publik tidak putus (404).
          </p>
        </div>

        <div v-if="deleteReferencingDrafts.length > 0" class="delete-draft-warning" role="alert">
          <p class="delete-draft-warning-title">
            Sertifikat ini sedang dipakai di {{ deleteReferencingDrafts.length }} Draf:
          </p>
          <ul class="delete-draft-list">
            <li v-for="draft in deleteReferencingDrafts" :key="draft.revision.id">
              <strong>Draf #{{ draft.revision.revision_number }}</strong>
              <span>({{ formatShortTimestamp(draft.revision.updated_at) }})</span>
            </li>
          </ul>
          <p class="delete-draft-warning-note">
            Jika tetap dihapus, sertifikat ini juga akan otomatis dihapus dari Draf tersebut.
          </p>
        </div>

        <div class="modal-actions">
          <button type="button" class="cancel-btn" @click="cancelDeleteCertificate" :disabled="Boolean(isDeleting)">Batal</button>
          <button type="button" class="danger-confirm-btn" @click="confirmDeleteCertificate" :disabled="Boolean(isDeleting)">
            {{ isDeleting ? 'Menghapus...' : ((deleteReferencingDrafts.length > 0 || deleteReferencingPublished) ? 'Tetap Hapus' : 'Hapus') }}
          </button>
        </div>
      </div>
    </div>

    <!-- CERTIFICATES LIST -->
    <div class="certificates-list" v-if="!loading">
      <div
        v-for="(cert, index) in certificates"
        :key="cert.id"
        class="cert-item"
        :class="{ 'is-expanded': isExpanded(cert.id) }"
        :draggable="true"
        @dragstart="onDragStart($event, index)"
        @dragover.prevent="onDragOver($event, index)"
        @drop="onDrop($event, index)"
        @dragend="onDragEnd"
      >
        <div class="cert-header" @click="toggleCard(cert.id)">
          <div class="cert-drag-handle" title="Geser untuk mengubah urutan" @click.stop>
            <GripVertical :size="18" />
          </div>
          <div class="cert-thumb">
            <img :src="getMediaUrl(cert.thumbnail?.media_asset_id)" alt="thumb" v-if="cert.thumbnail" />
            <div class="no-thumb" v-else>
              <ImageIcon :size="20" stroke-width="1.5" />
            </div>
          </div>
          <div class="cert-info">
            <h3>{{ cert.title }}</h3>
            <span class="cert-date">
              <Calendar :size="13" aria-hidden="true" />
              <span>{{ cert.date }}</span>
            </span>
            <p class="cert-desc">{{ decodeCertificateDescription(cert.description).summary }}</p>
          </div>
          <div class="cert-actions" @click.stop>
            <div class="cert-crud-group">
              <button
                type="button"
                @click="openEditModal(cert)"
                class="edit-btn"
                :disabled="isDeleting === cert.id || checkingDeleteId === cert.id"
              >
                <Pencil :size="13" aria-hidden="true" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                @click="requestDeleteCertificate(cert)"
                class="delete-btn"
                :disabled="isDeleting === cert.id || checkingDeleteId === cert.id"
              >
                <Trash2 :size="13" aria-hidden="true" />
                <span>{{ isDeleting === cert.id || checkingDeleteId === cert.id ? '...' : 'Hapus' }}</span>
              </button>
            </div>
            <span class="cert-actions-divider" aria-hidden="true"></span>
            <button
              type="button"
              class="expand-btn"
              :aria-expanded="isExpanded(cert.id)"
              aria-label="Lihat detail sertifikat"
              @click="toggleCard(cert.id)"
            >
              <ChevronDown :class="{ 'is-rotated': isExpanded(cert.id) }" :size="18" stroke-width="2.2" />
            </button>
          </div>
        </div>

        <!-- EXPANDED SLIDE SHOW -->
        <Transition name="cert-expand">
          <div class="cert-body" v-if="isExpanded(cert.id)">
            <div class="cert-slideshow">
              <div class="slide-container">
                <div class="slide-track" :style="{ transform: `translateX(-${(currentSlides[cert.id] ?? 0) * 100}%)` }">
                  <div class="slide-item" v-for="image in cert.details" :key="image.id">
                    <img :src="getMediaUrl(image.media_asset_id)" alt="detail" class="slide-img" />
                  </div>
                  <div class="slide-item" v-if="cert.details.length === 0">
                    <div class="no-slide">Tidak ada gambar detail</div>
                  </div>
                </div>
              </div>
              <div class="slide-dots" v-if="cert.details.length > 1">
                <button
                  v-for="(_, i) in cert.details"
                  :key="i"
                  type="button"
                  class="slide-dot"
                  :class="{ 'is-active': (currentSlides[cert.id] ?? 0) === i }"
                  :aria-label="`Slide ${i + 1}`"
                  @click.stop="goToSlide(cert.id, i)"
                />
              </div>
            </div>
          </div>
        </Transition>
      </div>

      <div v-if="certificates.length === 0" class="empty-state">
        <p class="empty-title">Belum ada sertifikat</p>
        <p class="empty-desc">Klik tombol <strong>Tambah Sertifikat</strong> di atas untuk menambahkan data baru.</p>
      </div>
    </div>
    <div v-else class="loading-state">
      Memuat daftar sertifikat...
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Calendar,
  ChevronDown,
  FolderOpen,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X
} from 'lucide-vue-next'
import { supabaseClient } from '../../lib/supabaseClient'
import { supabasePublicStorageUrl } from '../../lib/supabaseRest'
import { isManagedLibraryPath } from '../../repositories/mediaRepository'
import { useCertificatesStore } from '../../stores/certificates'
import { useEditorStore } from '../../stores/editor'
import { useMediaLibraryStore } from '../../stores/mediaLibrary'
import {
  editorDraftRepository,
  editorPublishRepository,
  type RevisionRecord,
  type SaveDraftResult
} from '../../repositories/editorRevisionRepository'
import { productFeedback } from '../../composables/useProductFeedback'
import {
  CERT_DETAIL_MAX_LENGTH,
  CERT_SUMMARY_MAX_LENGTH,
  cloneCertificateCard,
  decodeCertificateDescription,
  encodeCertificateDescription,
  type CertificateCard
} from '../../data/default/certificates'
import type { MediaLibraryAsset } from '../../types/mediaLibrary'
import AssetPickerModal from './components/AssetPickerModal.vue'

const PORTFOLIO_MEDIA_BUCKET = 'portfolio-media'
const PERSISTED_WORKSPACE_KEY = 'portfolio:editor-unsaved-workspace:v1'

const router = useRouter()
const certificatesStore = useCertificatesStore()
const editorStore = useEditorStore()
const mediaLibrary = useMediaLibraryStore()

// Draft Sync State
const draftsList = ref<SaveDraftResult[]>([])
const selectedDraftId = ref<string>('')
const loadingDrafts = ref(false)
const isSyncing = ref(false)

interface CertImage {
  id: string
  role: string
  media_asset_id: string
  order_index: number
}

interface Certificate {
  id: string
  title: string
  date: string
  description: string
  order_index: number
  thumbnail?: CertImage
  details: CertImage[]
}

interface CertMediaMeta {
  storage_bucket: string | null
  storage_path: string | null
  source_url: string | null
  alt_text?: string | null
}

const certificates = ref<Certificate[]>([])
const mediaAssetsById = ref<Record<string, CertMediaMeta>>({})
const loading = ref(true)

// Modal State
const showModal = ref(false)
const isEditing = ref(false)
const editingCertId = ref<string | null>(null)
const pickerMode = ref<'thumbnail' | 'detail' | null>(null)

// Form State
const formTitle = ref('')
const formStartDate = ref('')
const formEndDate = ref('')
const formIsNow = ref(false)
const formSummary = ref('')
const formDetail = ref('')
const selectedThumbAsset = ref<MediaLibraryAsset | null>(null)
const selectedDetailAssets = ref<MediaLibraryAsset[]>([])
const existingThumb = ref<CertImage | null>(null)
const existingDetails = ref<CertImage[]>([])

const uploadError = ref('')
const isUploading = ref(false)
const uploadProgress = ref('')
const isDeleting = ref<string | null>(null)
const checkingDeleteId = ref<string | null>(null)
const deleteConfirmTarget = ref<Certificate | null>(null)
const deleteReferencingDrafts = ref<SaveDraftResult[]>([])
const deleteReferencingPublished = ref<RevisionRecord | null>(null)
const deletedDetails = ref<CertImage[]>([])

// Drag and drop state
const draggedIndex = ref<number | null>(null)

// Slideshow state
const expandedCards = ref<Set<string>>(new Set())
const currentSlides = reactive<Record<string, number>>({})
const slideTimers: Record<string, ReturnType<typeof setInterval>> = {}

const INDONESIAN_MONTHS: Record<string, number> = {
  januari: 1, jan: 1, january: 1,
  februari: 2, feb: 2, february: 2,
  maret: 3, mar: 3, march: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6, june: 6,
  juli: 7, jul: 7, july: 7,
  agustus: 8, agu: 8, agt: 8, aug: 8, august: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, oct: 10, october: 10,
  november: 11, nov: 11,
  desember: 12, des: 12, dec: 12, december: 12
}

const fullDateFormatter = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric'
})

function formatIsoToIndonesianFullDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (
    Number.isNaN(date.getTime())
    || date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) {
    return ''
  }
  return fullDateFormatter.format(date)
}

function formatCertificateDateRange(startIso: string, endIso: string, isNow: boolean): string {
  const formattedStart = formatIsoToIndonesianFullDate(startIso)
  if (!formattedStart) return ''
  if (isNow) return `${formattedStart} – Now`
  const formattedEnd = formatIsoToIndonesianFullDate(endIso)
  if (formattedEnd) return `${formattedStart} – ${formattedEnd}`
  return formattedStart
}

function parseSingleDateToken(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''

  const isoDay = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (isoDay) return trimmed

  const isoMonth = /^(\d{4})-(\d{2})$/.exec(trimmed)
  if (isoMonth) return `${isoMonth[1]}-${isoMonth[2]}-01`

  const yearOnly = /^(\d{4})$/.exec(trimmed)
  if (yearOnly) return `${yearOnly[1]}-01-01`

  const cleaned = trimmed.replace(/^[A-Za-zÀ-ÿ]+,\s*/u, '')
  const dmy = /^(\d{1,2})\s+([A-Za-zÀ-ÿ]+)\s+(\d{4})$/u.exec(cleaned)
  if (dmy) {
    const day = Number(dmy[1])
    const month = INDONESIAN_MONTHS[dmy[2].toLowerCase()]
    const year = Number(dmy[3])
    if (month && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    }
  }

  const my = /^([A-Za-zÀ-ÿ]+)\s+(\d{4})$/u.exec(cleaned)
  if (my) {
    const month = INDONESIAN_MONTHS[my[1].toLowerCase()]
    const year = Number(my[2])
    if (month) return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`
  }

  return ''
}

function parseStoredCertificateDate(raw: string): { startDate: string; endDate: string; isNow: boolean } {
  const trimmed = (raw || '').trim()
  if (!trimmed) return { startDate: '', endDate: '', isNow: false }

  const single = parseSingleDateToken(trimmed)
  if (single) return { startDate: single, endDate: '', isNow: false }

  const parts = trimmed.split(/\s+[–—-]\s+/)
  if (parts.length >= 2) {
    const left = parseSingleDateToken(parts[0])
    const rightRaw = parts.slice(1).join(' - ').trim()
    if (/^(now|sekarang)$/i.test(rightRaw)) {
      return { startDate: left, endDate: '', isNow: true }
    }
    return { startDate: left, endDate: parseSingleDateToken(rightRaw), isNow: false }
  }

  return { startDate: '', endDate: '', isNow: false }
}

const formattedDatePreview = computed(() =>
  formatCertificateDateRange(formStartDate.value, formEndDate.value, formIsNow.value)
)

const totalDetailCount = computed(
  () => existingDetails.value.length + selectedDetailAssets.value.length
)

const currentThumbAssetId = computed(
  () => selectedThumbAsset.value?.id ?? existingThumb.value?.media_asset_id ?? null
)

const activeThumbPreviewUrl = computed(() => {
  if (selectedThumbAsset.value) return selectedThumbAsset.value.thumbnailUrl || selectedThumbAsset.value.sourceUrl
  if (existingThumb.value) return getMediaUrl(existingThumb.value.media_asset_id)
  return ''
})

const activeThumbName = computed(() => {
  if (selectedThumbAsset.value) return selectedThumbAsset.value.name
  const assetId = existingThumb.value?.media_asset_id
  if (assetId && mediaAssetsById.value[assetId]?.alt_text) return mediaAssetsById.value[assetId].alt_text!
  return 'Thumbnail tersimpan'
})

watch(formIsNow, (isNow) => {
  if (isNow) formEndDate.value = ''
})

function formatShortTimestamp(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(parsed)
}

function formatDraftOptionLabel(draft: SaveDraftResult): string {
  return `Draf #${draft.revision.revision_number} · ${formatShortTimestamp(draft.revision.updated_at)}`
}

onMounted(async () => {
  await loadAvailableDrafts()
  void loadCertificates()
})

async function loadAvailableDrafts() {
  loadingDrafts.value = true
  try {
    draftsList.value = await editorDraftRepository.listDrafts()
    if (draftsList.value.length === 0) {
      selectedDraftId.value = ''
    } else if (!draftsList.value.some((draft) => draft.revision.id === selectedDraftId.value)) {
      selectedDraftId.value = draftsList.value[0].revision.id
    }
  } catch (error) {
    console.error('Failed to load drafts:', error)
  } finally {
    loadingDrafts.value = false
  }
}

function collectCertificatePhotoAreaIds(cards: CertificateCard[]): Set<string> {
  const ids = new Set<string>()
  for (const card of cards) {
    if (card.thumbnail?.id) ids.add(card.thumbnail.id)
    for (const detail of card.detailImages) {
      if (detail?.id) ids.add(detail.id)
    }
  }
  return ids
}

function syncEditorMemoryAndBackupAfterDraftSave(
  draftRevisionId: string,
  lockVersion: number,
  syncedCards: CertificateCard[]
): void {
  if (editorStore.draftRevisionId === draftRevisionId) {
    editorStore.draftSnapshot.certificateCards = syncedCards.map((card) => cloneCertificateCard(card))
    editorStore.draftLockVersion = lockVersion
    if (!editorStore.hasUnsavedChanges) editorStore.syncSavedBaseline()
  }

  if (typeof window === 'undefined') return
  try {
    const raw = window.sessionStorage.getItem(PERSISTED_WORKSPACE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as {
      draftRevisionId?: string | null
      draftLockVersion?: number | null
      snapshot?: { certificateCards?: CertificateCard[] }
    } | null
    if (!parsed || parsed.draftRevisionId !== draftRevisionId || !parsed.snapshot) return
    parsed.snapshot.certificateCards = syncedCards.map((card) => cloneCertificateCard(card))
    parsed.draftLockVersion = lockVersion
    window.sessionStorage.setItem(PERSISTED_WORKSPACE_KEY, JSON.stringify(parsed))
  } catch {
    // Session backup sync is best-effort.
  }
}

async function syncToDraft() {
  if (!selectedDraftId.value) return
  isSyncing.value = true
  try {
    await certificatesStore.fetchCertificates(true)
    if (certificatesStore.errorMessage) {
      throw new Error(certificatesStore.errorMessage)
    }

    const draft = await editorDraftRepository.loadDraft(selectedDraftId.value)
    if (!draft) throw new Error('Draf tidak ditemukan.')

    const syncedCards = certificatesStore.databaseCertificates.map((card) => cloneCertificateCard(card))
    const certPhotoAreaIds = new Set<string>([
      ...collectCertificatePhotoAreaIds(draft.revision.snapshot.certificateCards ?? []),
      ...collectCertificatePhotoAreaIds(syncedCards)
    ])

    // Remove legacy per-photo media assignments on certificate slots so synced DB images always take effect.
    if (draft.revision.snapshot.media && Array.isArray(draft.revision.snapshot.media.assignments)) {
      draft.revision.snapshot.media.assignments = draft.revision.snapshot.media.assignments.filter(
        (assignment) => !certPhotoAreaIds.has(assignment.entityId)
      )
    }

    draft.revision.snapshot.certificateCards = syncedCards

    const saved = await editorDraftRepository.saveDraft({
      snapshot: draft.revision.snapshot,
      mediaReferences: draft.mediaReferences,
      draftRevisionId: draft.revision.id,
      expectedBaseRevision: draft.revision.base_revision_number,
      expectedDraftLockVersion: draft.revision.lock_version
    })

    syncEditorMemoryAndBackupAfterDraftSave(saved.revision.id, saved.revision.lock_version, syncedCards)
    await loadAvailableDrafts()
    productFeedback.success('Sukses', `Sertifikat berhasil disinkronkan ke Draf #${saved.revision.revision_number}.`)
  } catch (error) {
    console.error('Failed to sync certificates to draft:', error)
    productFeedback.error('Gagal Menyinkronkan', error instanceof Error ? error.message : 'Terjadi kesalahan.')
  } finally {
    isSyncing.value = false
  }
}

onBeforeUnmount(() => {
  Object.keys(slideTimers).forEach((id) => clearSlideTimer(id))
})

async function loadCertificates() {
  loading.value = true
  try {
    const { data: certsData, error: certsError } = await supabaseClient
      .from('certificates')
      .select('*')
      .order('order_index', { ascending: true })

    if (certsError) throw certsError

    const { data: imagesData, error: imagesError } = await supabaseClient
      .from('certificate_images')
      .select('*')
      .order('order_index', { ascending: true })

    if (imagesError) throw imagesError

    const assetIds = [...new Set(
      ((imagesData || []) as Array<{ media_asset_id?: string | null }>)
        .map((img) => img.media_asset_id)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    )]
    const nextAssetsById: Record<string, CertMediaMeta> = {}
    if (assetIds.length > 0) {
      const { data: assetsData } = await supabaseClient
        .from('media_assets')
        .select('id, storage_bucket, storage_path, source_url, alt_text')
        .in('id', assetIds)
      for (const asset of (assetsData ?? []) as Array<CertMediaMeta & { id: string }>) {
        nextAssetsById[asset.id] = {
          storage_bucket: asset.storage_bucket ?? null,
          storage_path: asset.storage_path ?? null,
          source_url: asset.source_url ?? null,
          alt_text: asset.alt_text ?? null
        }
      }
    }
    mediaAssetsById.value = nextAssetsById

    const parsed: Certificate[] = (certsData || []).map((c: any) => {
      const images = (imagesData || []).filter((img: any) => img.certificate_id === c.id)
      return {
        id: c.id,
        title: c.title,
        date: c.date,
        description: c.description,
        order_index: c.order_index,
        thumbnail: images.find((img: any) => img.role === 'thumbnail'),
        details: images.filter((img: any) => img.role === 'detail')
      }
    })

    certificates.value = parsed
  } catch (e) {
    console.error('Failed to load certificates', e)
  } finally {
    loading.value = false
  }
}

function getMediaUrl(assetId?: string) {
  if (!assetId) return ''
  const asset = mediaAssetsById.value[assetId]
  if (asset?.source_url) return asset.source_url
  if (asset?.storage_path) return supabasePublicStorageUrl(asset.storage_bucket || PORTFOLIO_MEDIA_BUCKET, asset.storage_path)
  return supabasePublicStorageUrl(PORTFOLIO_MEDIA_BUCKET, `published/certificates/${assetId}.webp`)
}

function openDocumentPicker(target: 'thumbnail' | 'detail') {
  uploadError.value = ''
  pickerMode.value = target
  if (!mediaLibrary.loading) void mediaLibrary.refresh()
}

function handleDocumentAssetPicked(asset: MediaLibraryAsset) {
  uploadError.value = ''
  if (pickerMode.value === 'thumbnail') {
    selectedThumbAsset.value = asset
  } else if (pickerMode.value === 'detail') {
    if (totalDetailCount.value >= 3) {
      uploadError.value = 'Maksimal total 3 foto detail.'
    } else {
      selectedDetailAssets.value = [...selectedDetailAssets.value, asset]
    }
  }
  pickerMode.value = null
}

function goToDocumentUpload() {
  if (isUploading.value) return
  pickerMode.value = null
  showModal.value = false
  void router.push({ name: 'admin-media-documents' })
}

function removeSelectedDetailAsset(index: number) {
  selectedDetailAssets.value.splice(index, 1)
}

function removeExistingDetail(index: number) {
  const removed = existingDetails.value.splice(index, 1)
  if (removed[0]) deletedDetails.value.push(removed[0])
}

function openAddModal() {
  isEditing.value = false
  editingCertId.value = null
  formTitle.value = ''
  formStartDate.value = ''
  formEndDate.value = ''
  formIsNow.value = false
  formSummary.value = ''
  formDetail.value = ''
  selectedThumbAsset.value = null
  selectedDetailAssets.value = []
  existingThumb.value = null
  existingDetails.value = []
  deletedDetails.value = []
  uploadError.value = ''
  pickerMode.value = null
  showModal.value = true
}

function openEditModal(cert: Certificate) {
  isEditing.value = true
  editingCertId.value = cert.id
  formTitle.value = cert.title
  const parsedDate = parseStoredCertificateDate(cert.date)
  formStartDate.value = parsedDate.startDate
  formEndDate.value = parsedDate.endDate
  formIsNow.value = parsedDate.isNow
  const decodedDescription = decodeCertificateDescription(cert.description)
  formSummary.value = decodedDescription.summary
  formDetail.value = decodedDescription.detail
  existingThumb.value = cert.thumbnail || null
  existingDetails.value = [...cert.details]
  deletedDetails.value = []
  selectedThumbAsset.value = null
  selectedDetailAssets.value = []
  uploadError.value = ''
  pickerMode.value = null
  showModal.value = true
}

function closeModal() {
  if (isUploading.value) return
  pickerMode.value = null
  showModal.value = false
}

function handleModalBackdropClick() {
  if (pickerMode.value !== null) {
    pickerMode.value = null
    return
  }
  closeModal()
}

function matchesAssetIdentifier(value: unknown, assetId: string, storagePath: string): boolean {
  if (typeof value !== 'string' || !value) return false
  return value.includes(assetId) || (Boolean(storagePath) && value.includes(storagePath))
}

function isAssetReferencedInSnapshot(snapshot: unknown, assetId: string, storagePath = `published/certificates/${assetId}.webp`): boolean {
  if (!snapshot || typeof snapshot !== 'object' || !assetId) return false
  const record = snapshot as Record<string, unknown>

  if (Array.isArray(record.certificateCards)) {
    for (const card of record.certificateCards) {
      if (!card || typeof card !== 'object') continue
      const candidate = card as { thumbnail?: { source?: unknown }; detailImages?: Array<{ source?: unknown }> }
      if (matchesAssetIdentifier(candidate.thumbnail?.source, assetId, storagePath)) return true
      if (Array.isArray(candidate.detailImages) && candidate.detailImages.some((detail) => matchesAssetIdentifier(detail?.source, assetId, storagePath))) {
        return true
      }
    }
  }

  const media = record.media
  if (media && typeof media === 'object') {
    const typedMedia = media as {
      references?: Array<{ assetId?: unknown; storagePath?: unknown; uri?: unknown }>
      assignments?: Array<{ assetId?: unknown }>
    }
    if (Array.isArray(typedMedia.references) && typedMedia.references.some((ref) =>
      ref?.assetId === assetId
      || (Boolean(storagePath) && ref?.storagePath === storagePath)
      || matchesAssetIdentifier(ref?.uri, assetId, storagePath)
    )) {
      return true
    }
    if (Array.isArray(typedMedia.assignments) && typedMedia.assignments.some((assignment) => assignment?.assetId === assetId)) {
      return true
    }
  }

  const backgrounds = record.backgrounds
  if (backgrounds && typeof backgrounds === 'object') {
    for (const bg of Object.values(backgrounds as Record<string, { imageAssetId?: unknown } | undefined>)) {
      if (bg?.imageAssetId === assetId) return true
    }
  }

  return false
}

function certificateAssetIds(cert: Certificate): string[] {
  return [
    cert.thumbnail?.media_asset_id,
    ...cert.details.map((detail) => detail.media_asset_id)
  ].filter((value): value is string => Boolean(value))
}

function isCertificateReferencedInSnapshot(snapshot: unknown, cert: Certificate): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false
  const record = snapshot as { certificateCards?: Array<{ id?: unknown }> }
  if (Array.isArray(record.certificateCards) && record.certificateCards.some((card) => card?.id === cert.id)) {
    return true
  }
  return certificateAssetIds(cert).some((assetId) =>
    isAssetReferencedInSnapshot(snapshot, assetId, mediaAssetsById.value[assetId]?.storage_path || undefined)
  )
}

async function listProtectedRevisionSnapshots(): Promise<unknown[] | null> {
  try {
    const [revisionsRes, latestDrafts, activePublished] = await Promise.all([
      supabaseClient.from('site_revisions').select('snapshot').in('status', ['published', 'draft', 'archived']),
      editorDraftRepository.listDrafts(),
      editorPublishRepository.getPublishedRevision()
    ])
    if (revisionsRes.error) return null
    const snapshots: unknown[] = (revisionsRes.data ?? []).map((row: { snapshot: unknown }) => row.snapshot)
    for (const draft of latestDrafts) snapshots.push(draft.revision.snapshot)
    if (activePublished) snapshots.push(activePublished.snapshot)
    return snapshots
  } catch {
    return null
  }
}

async function removeUnreferencedAssets(assetIds: string[]): Promise<string[]> {
  const uniqueIds = [...new Set(assetIds.filter((id): id is string => Boolean(id && id.trim())))]
  if (uniqueIds.length === 0) return []

  const snapshots = await listProtectedRevisionSnapshots()
  if (snapshots === null) return uniqueIds

  const [certImagesRes, entityMediaRes, photoFramesRes, mediaAssetsRes] = await Promise.all([
    supabaseClient.from('certificate_images').select('media_asset_id').in('media_asset_id', uniqueIds),
    supabaseClient.from('entity_media').select('media_asset_id').in('media_asset_id', uniqueIds),
    supabaseClient.from('photo_frames').select('media_asset_id').in('media_asset_id', uniqueIds),
    supabaseClient.from('media_assets').select('id, storage_bucket, storage_path').in('id', uniqueIds)
  ])
  if (certImagesRes.error || entityMediaRes.error || photoFramesRes.error || mediaAssetsRes.error) {
    return uniqueIds
  }

  const stillBoundInTables = new Set<string>()
  for (const row of [...(certImagesRes.data ?? []), ...(entityMediaRes.data ?? []), ...(photoFramesRes.data ?? [])]) {
    const id = (row as { media_asset_id?: string | null }).media_asset_id
    if (id) stillBoundInTables.add(id)
  }

  const assetRowsById = new Map<string, { storage_bucket: string | null; storage_path: string | null }>()
  for (const row of mediaAssetsRes.data ?? []) {
    const typed = row as { id: string; storage_bucket: string | null; storage_path: string | null }
    assetRowsById.set(typed.id, typed)
  }

  const retainedAssetIds: string[] = []
  for (const assetId of uniqueIds) {
    const assetRow = assetRowsById.get(assetId)
    const bucket = assetRow?.storage_bucket || PORTFOLIO_MEDIA_BUCKET
    const storagePath = assetRow?.storage_path || `published/certificates/${assetId}.webp`

    // Never auto-delete reusable Media Library assets when editing/deleting a certificate.
    if (
      isManagedLibraryPath(storagePath)
      || stillBoundInTables.has(assetId)
      || snapshots.some((snapshot) => isAssetReferencedInSnapshot(snapshot, assetId, storagePath))
    ) {
      retainedAssetIds.push(assetId)
      continue
    }

    const { error: deleteRowError } = await supabaseClient.from('media_assets').delete().eq('id', assetId)
    if (deleteRowError) {
      retainedAssetIds.push(assetId)
      continue
    }
    await supabaseClient.storage.from(bucket).remove([storagePath])
  }

  return retainedAssetIds
}

async function submitCertificate() {
  uploadError.value = ''

  if (!isEditing.value && certificates.value.length >= 20) {
    uploadError.value = 'Maksimal 20 sertifikat tercapai. Hapus yang lama terlebih dahulu.'
    return
  }

  const formattedDate = formatCertificateDateRange(formStartDate.value, formEndDate.value, formIsNow.value)
  if (!formattedDate) {
    uploadError.value = 'Tanggal mulai wajib diisi.'
    return
  }
  if (!formIsNow.value && formEndDate.value && formEndDate.value < formStartDate.value) {
    uploadError.value = 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.'
    return
  }
  const normalizedSummary = formSummary.value.trim()
  if (!normalizedSummary) {
    uploadError.value = 'Ringkasan kartu wajib diisi.'
    return
  }
  if (normalizedSummary.length > CERT_SUMMARY_MAX_LENGTH) {
    uploadError.value = `Ringkasan kartu maksimal ${CERT_SUMMARY_MAX_LENGTH} karakter (saat ini ${normalizedSummary.length}).`
    return
  }
  const normalizedDetail = formDetail.value.trim()
  if (normalizedDetail.length > CERT_DETAIL_MAX_LENGTH) {
    uploadError.value = `Detail sertifikat maksimal ${CERT_DETAIL_MAX_LENGTH} karakter (saat ini ${normalizedDetail.length}).`
    return
  }
  const encodedDescription = encodeCertificateDescription(normalizedSummary, normalizedDetail)

  if (!selectedThumbAsset.value && !existingThumb.value) {
    uploadError.value = 'Thumbnail wajib dipilih dari Galeri Dokumen.'
    return
  }

  isUploading.value = true

  try {
    const now = new Date().toISOString()
    const certId = isEditing.value && editingCertId.value ? editingCertId.value : crypto.randomUUID()
    const assetsPendingCleanup: string[] = []

    // 1. Create or update certificate row FIRST (foreign key parent)
    uploadProgress.value = 'Menyimpan data sertifikat...'
    if (isEditing.value) {
      const { error } = await supabaseClient.from('certificates').update({
        title: formTitle.value.trim(),
        date: formattedDate,
        description: encodedDescription,
        updated_at: now
      }).eq('id', certId).select().single()
      if (error) throw error
    } else {
      const { error } = await supabaseClient.from('certificates').insert({
        id: certId,
        title: formTitle.value.trim(),
        date: formattedDate,
        description: encodedDescription,
        order_index: 0,
        active: true,
        created_at: now,
        updated_at: now
      }).select().single()
      if (error) throw error
    }

    // 2. Manage Thumbnail (picked from Media Gallery Dokumen)
    if (selectedThumbAsset.value) {
      uploadProgress.value = 'Menyimpan thumbnail dari Galeri Dokumen...'
      const nextThumbAssetId = selectedThumbAsset.value.id

      if (isEditing.value && existingThumb.value) {
        const { error: thumbDeleteErr } = await supabaseClient.from('certificate_images').delete().eq('id', existingThumb.value.id)
        if (thumbDeleteErr) throw thumbDeleteErr
        if (existingThumb.value.media_asset_id && existingThumb.value.media_asset_id !== nextThumbAssetId) {
          assetsPendingCleanup.push(existingThumb.value.media_asset_id)
        }
      }

      const { error: thumbInsertErr } = await supabaseClient.from('certificate_images').insert({
        id: crypto.randomUUID(),
        certificate_id: certId,
        role: 'thumbnail',
        order_index: 0,
        media_asset_id: nextThumbAssetId,
        object_position: '50% 50%',
        placeholder_config: {},
        created_at: now,
        updated_at: now
      })
      if (thumbInsertErr) throw thumbInsertErr
    }

    // 3. Manage Details
    if (deletedDetails.value.length > 0) {
      uploadProgress.value = 'Menghapus foto detail yang dibuang...'
      const detailIds = deletedDetails.value.map((d) => d.id)
      const { error: detailDeleteErr } = await supabaseClient.from('certificate_images').delete().in('id', detailIds)
      if (detailDeleteErr) throw detailDeleteErr
      for (const detail of deletedDetails.value) {
        if (detail.media_asset_id) assetsPendingCleanup.push(detail.media_asset_id)
      }
    }

    let nextDetailOrderIndex = existingDetails.value.reduce(
      (maxIndex, detail) => Math.max(maxIndex, Number.isFinite(detail.order_index) ? detail.order_index : -1),
      -1
    ) + 1

    if (selectedDetailAssets.value.length > 0) {
      uploadProgress.value = 'Menyimpan foto detail dari Galeri Dokumen...'
      for (const asset of selectedDetailAssets.value) {
        const { error: detailInsertErr } = await supabaseClient.from('certificate_images').insert({
          id: crypto.randomUUID(),
          certificate_id: certId,
          role: 'detail',
          order_index: nextDetailOrderIndex++,
          media_asset_id: asset.id,
          object_position: '50% 50%',
          placeholder_config: {},
          created_at: now,
          updated_at: now
        })
        if (detailInsertErr) throw detailInsertErr
      }
    }

    await removeUnreferencedAssets(assetsPendingCleanup)

    await loadCertificates()
    await certificatesStore.fetchCertificates(true)

    if (!isEditing.value) {
      const newCert = certificates.value.find((c) => c.id === certId)
      if (newCert) {
        const currentOrder = certificates.value.filter((c) => c.id !== certId)
        await saveNewOrder([newCert, ...currentOrder])
      }
    }

    if (mediaLibrary.lastLoadedAt && !mediaLibrary.loading) {
      void mediaLibrary.refresh().catch(() => undefined)
    }

    pickerMode.value = null
    showModal.value = false
    productFeedback.success(
      isEditing.value ? 'Sertifikat diperbarui' : 'Sertifikat ditambahkan',
      'Data tersimpan di database. Klik Update untuk menyinkronkan ke draf terpilih.'
    )
  } catch (e: any) {
    uploadError.value = e?.message || 'Gagal menyimpan sertifikat.'
    console.error(e)
  } finally {
    isUploading.value = false
    uploadProgress.value = ''
  }
}

function pruneCertificateFromSnapshot(snapshot: SaveDraftResult['revision']['snapshot'], cert: Certificate) {
  const nextSnapshot = structuredClone(snapshot)
  const removedPhotoIds = new Set<string>(
    [cert.thumbnail?.id, ...cert.details.map((detail) => detail.id)].filter((value): value is string => Boolean(value))
  )
  const removedEntityIds = new Set<string>([cert.id, ...removedPhotoIds])

  nextSnapshot.certificateCards = Array.isArray(nextSnapshot.certificateCards)
    ? nextSnapshot.certificateCards.filter((card) => card.id !== cert.id)
    : []
  nextSnapshot.entities = Array.isArray(nextSnapshot.entities)
    ? nextSnapshot.entities.filter((entity) => !removedEntityIds.has(entity.entityId))
    : []
  for (const entityId of removedEntityIds) {
    if (nextSnapshot.layout) delete nextSnapshot.layout[entityId]
    if (nextSnapshot.typography) delete nextSnapshot.typography[entityId]
    if (nextSnapshot.backgrounds) delete nextSnapshot.backgrounds[entityId]
    if (nextSnapshot.buttons) delete nextSnapshot.buttons[entityId]
    if (nextSnapshot.animations) delete nextSnapshot.animations[entityId]
    if (nextSnapshot.session?.objectStates) delete nextSnapshot.session.objectStates[entityId]
  }
  if (nextSnapshot.media) {
    if (Array.isArray(nextSnapshot.media.assignments)) {
      nextSnapshot.media.assignments = nextSnapshot.media.assignments.filter((assignment) => !removedPhotoIds.has(assignment.entityId))
    }
    if (nextSnapshot.media.styles) {
      for (const photoId of removedPhotoIds) delete nextSnapshot.media.styles[photoId]
    }
  }
  if (nextSnapshot.session && removedEntityIds.has(nextSnapshot.session.selectedEntityId)) {
    nextSnapshot.session.selectedEntityId = ''
  }
  return nextSnapshot
}

async function requestDeleteCertificate(cert: Certificate) {
  if (isDeleting.value || checkingDeleteId.value) return
  checkingDeleteId.value = cert.id
  try {
    const [latestDrafts, activePublished] = await Promise.all([
      editorDraftRepository.listDrafts(),
      editorPublishRepository.getPublishedRevision()
    ])
    draftsList.value = latestDrafts
    deleteReferencingDrafts.value = latestDrafts.filter((draft) =>
      Array.isArray(draft.revision.snapshot.certificateCards)
      && draft.revision.snapshot.certificateCards.some((card) => card.id === cert.id)
    )
    deleteReferencingPublished.value = activePublished && isCertificateReferencedInSnapshot(activePublished.snapshot, cert)
      ? activePublished
      : null
    deleteConfirmTarget.value = cert
  } catch (error) {
    productFeedback.error(
      'Gagal memeriksa referensi Draf & Published',
      error instanceof Error ? error.message : 'Tidak dapat memeriksa penggunaan sertifikat pada Draf atau versi Published.'
    )
  } finally {
    checkingDeleteId.value = null
  }
}

function cancelDeleteCertificate() {
  if (isDeleting.value) return
  deleteConfirmTarget.value = null
  deleteReferencingDrafts.value = []
  deleteReferencingPublished.value = null
}

async function confirmDeleteCertificate() {
  const cert = deleteConfirmTarget.value
  if (!cert || isDeleting.value) return
  const id = cert.id
  const draftsToClean = [...deleteReferencingDrafts.value]
  isDeleting.value = id
  try {
    const assetIds = certificateAssetIds(cert)

    const { error: imagesDeleteErr } = await supabaseClient.from('certificate_images').delete().eq('certificate_id', id)
    if (imagesDeleteErr) throw imagesDeleteErr
    const { error: certDeleteErr } = await supabaseClient.from('certificates').delete().eq('id', id)
    if (certDeleteErr) throw certDeleteErr

    const cleanedDraftNumbers: number[] = []
    for (const draft of draftsToClean) {
      const freshDraft = await editorDraftRepository.loadDraft(draft.revision.id)
      const targetDraft = freshDraft ?? draft
      if (!targetDraft.revision.snapshot.certificateCards.some((card) => card.id === id)) continue
      const prunedSnapshot = pruneCertificateFromSnapshot(targetDraft.revision.snapshot, cert)
      const savedDraft = await editorDraftRepository.saveDraft({
        snapshot: prunedSnapshot,
        mediaReferences: targetDraft.mediaReferences,
        draftRevisionId: targetDraft.revision.id,
        expectedBaseRevision: targetDraft.revision.base_revision_number,
        expectedDraftLockVersion: targetDraft.revision.lock_version
      })
      syncEditorMemoryAndBackupAfterDraftSave(
        savedDraft.revision.id,
        savedDraft.revision.lock_version,
        prunedSnapshot.certificateCards
      )
      cleanedDraftNumbers.push(targetDraft.revision.revision_number)
    }

    const retainedAssets = await removeUnreferencedAssets(assetIds)

    deleteConfirmTarget.value = null
    deleteReferencingDrafts.value = []
    deleteReferencingPublished.value = null
    await loadCertificates()
    await certificatesStore.fetchCertificates(true)
    await loadAvailableDrafts()

    const draftSummary = cleanedDraftNumbers.length > 0
      ? ` dan dihilangkan dari ${cleanedDraftNumbers.map((num) => `Draf #${num}`).join(', ')}`
      : ''
    const retentionSummary = retainedAssets.length > 0
      ? ' Aset galeri / gambar yang masih dirujuk tetap dipertahankan di Storage.'
      : ''

    productFeedback.success(
      'Sertifikat dihapus',
      cleanedDraftNumbers.length > 0 || retainedAssets.length > 0
        ? `Sertifikat dihapus${draftSummary}.${retentionSummary}`
        : 'Sertifikat berhasil dihapus.'
    )
  } catch (error: any) {
    productFeedback.error('Gagal menghapus sertifikat', error?.message || 'Terjadi kesalahan saat menghapus sertifikat.')
  } finally {
    isDeleting.value = null
  }
}

// Drag and drop sorting
function onDragStart(event: DragEvent, index: number) {
  draggedIndex.value = index
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.dropEffect = 'move'
  }
}

function onDragOver(event: DragEvent, _index: number) {
  event.preventDefault()
}

async function onDrop(_event: DragEvent, index: number) {
  if (draggedIndex.value === null || draggedIndex.value === index) return

  const previousList = [...certificates.value]
  const newList = [...previousList]
  const [removed] = newList.splice(draggedIndex.value, 1)
  newList.splice(index, 0, removed)

  certificates.value = newList
  draggedIndex.value = null

  if (!(await saveNewOrder(newList))) {
    certificates.value = previousList
  }
}

function onDragEnd() {
  draggedIndex.value = null
}

async function saveNewOrder(list: Certificate[]): Promise<boolean> {
  try {
    const promises = list.map((cert, idx) =>
      supabaseClient.from('certificates').update({ order_index: idx }).eq('id', cert.id)
    )

    const results = await Promise.all(promises)
    for (const res of results) {
      if (res.error) throw res.error
    }

    certificates.value = list.map((c, i) => ({ ...c, order_index: i }))
    await certificatesStore.fetchCertificates(true)
    return true
  } catch (e) {
    console.error('Failed to save order', e)
    productFeedback.error(
      'Gagal menyimpan urutan baru',
      (e as { message?: string } | null)?.message || 'Perubahan urutan sertifikat tidak dapat disimpan.'
    )
    return false
  }
}

// Slideshow functions
function isExpanded(id: string): boolean {
  return expandedCards.value.has(id)
}

function toggleCard(id: string) {
  if (expandedCards.value.has(id)) {
    expandedCards.value.delete(id)
    expandedCards.value = new Set(expandedCards.value)
    clearSlideTimer(id)
  } else {
    expandedCards.value.add(id)
    expandedCards.value = new Set(expandedCards.value)
    currentSlides[id] = 0
    startAutoSlide(id)
  }
}

function startAutoSlide(id: string) {
  const card = certificates.value.find((c) => c.id === id)
  if (!card || card.details.length <= 1) return
  clearSlideTimer(id)
  slideTimers[id] = setInterval(() => {
    currentSlides[id] = ((currentSlides[id] ?? 0) + 1) % card.details.length
  }, 3000)
}

function clearSlideTimer(id: string) {
  if (slideTimers[id]) {
    clearInterval(slideTimers[id])
    delete slideTimers[id]
  }
}

function goToSlide(id: string, index: number) {
  currentSlides[id] = index
  const card = certificates.value.find((c) => c.id === id)
  if (card && card.details.length > 1) {
    clearSlideTimer(id)
    startAutoSlide(id)
  }
}

watch(certificates, (nextCards) => {
  const visibleIds = new Set(nextCards.map((c) => c.id))
  Object.keys(slideTimers).forEach((id) => {
    if (!visibleIds.has(id)) clearSlideTimer(id)
  })
})
</script>

<style scoped>
/* Matches AdminFavorites.vue outer layout, margin, padding & heading typography */
.library-page {
  max-width: 1180px;
  margin: 0 auto;
  color: #49362f;
}

.library-heading {
  margin-bottom: 1.5rem;
}

.eyebrow {
  margin: 0;
  color: #b45f69;
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.library-heading h1 {
  margin: 0.25rem 0;
  font-size: 2rem;
  color: #5a3e35;
}

.library-heading p {
  margin: 0;
  color: #7b5f3b;
}

/* Toolbar & Draft Sync Bar */
.certificates-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 1rem;
  margin-bottom: 1.5rem;
}

.toolbar-left {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  flex-wrap: wrap;
}

.add-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 2.65rem;
  padding: 0.65rem 1.2rem;
  border-radius: 12px;
  border: 1px solid #7b2329;
  background: #8d363a;
  color: #fffdf8;
  font-size: 0.875rem;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.16s ease, transform 0.16s ease, box-shadow 0.16s ease;
}

.add-btn:hover {
  background: #7b2329;
  box-shadow: 0 4px 12px rgba(123, 35, 41, 0.2);
}

.add-btn:active {
  transform: translateY(1px);
}

.cert-count {
  display: inline-flex;
  align-items: center;
  gap: 0.32rem;
  min-height: 2.65rem;
  padding: 0 0.85rem;
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid #dfd2c7;
  font-size: 0.82rem;
  font-variant-numeric: tabular-nums;
  color: #7b5f3b;
}

.cert-count strong {
  color: #49362f;
  font-weight: 800;
}

.toolbar-right {
  display: flex;
  align-items: center;
}

.draft-sync-bar {
  display: inline-flex;
  align-items: stretch;
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid #decfc5;
  box-shadow: 0 2px 10px rgba(73, 54, 47, 0.05);
  overflow: hidden;
}

.draft-label {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0 0.85rem;
  background: #faf6f0;
  border-right: 1px solid #ede3d8;
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: #6d584e;
  white-space: nowrap;
}

.draft-dropdown-wrapper {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
}

.draft-dropdown {
  appearance: none;
  min-width: 220px;
  max-width: 300px;
  min-height: 2.6rem;
  padding: 0.45rem 2.25rem 0.45rem 0.85rem;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: #49362f;
  font-size: 0.83rem;
  font-weight: 600;
  font-family: inherit;
  outline: none;
  cursor: pointer;
  transition: background-color 0.16s ease;
}

.draft-dropdown:hover:not(:disabled) {
  background: #faf8f4;
}

.draft-dropdown:focus-visible {
  background: #fff9f2;
  box-shadow: inset 0 0 0 2px rgba(141, 54, 58, 0.28);
}

.draft-dropdown:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.draft-dropdown-chevron {
  position: absolute;
  right: 0.55rem;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  color: #7b5f3b;
  pointer-events: none;
}

.update-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 2.6rem;
  padding: 0.45rem 1.05rem;
  border: 0;
  border-left: 1px solid #7b2329;
  border-radius: 0;
  background: #8d363a;
  color: #fffdf8;
  font-size: 0.83rem;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.16s ease, opacity 0.16s ease;
}

.update-btn:hover:not(:disabled) {
  background: #7b2329;
}

.update-btn:disabled {
  background: #ebe4dc;
  border-left-color: #decfc5;
  color: #6b584f;
  cursor: not-allowed;
}

.spin {
  animation: cert-spin 0.8s linear infinite;
}

@keyframes cert-spin {
  to {
    transform: rotate(360deg);
  }
}

/* Modals (z-index 2200 stays below AssetPickerModal's 2600) */
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.25rem;
  background: rgba(17, 17, 19, 0.44);
  backdrop-filter: blur(6px) grayscale(1);
}

.modal-content {
  width: min(640px, 100%);
  max-height: calc(100vh - 1.5rem);
  overflow-y: auto;
  padding: 1.5rem 1.65rem;
  border-radius: 18px;
  border: 1px solid #dfd2c7;
  background: #ffffff;
  color: #49362f;
  box-shadow: 0 24px 60px rgba(15, 17, 21, 0.18);
}

.cert-form-modal {
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
  background: #ffffff;
}

.cert-form-modal .modal-header {
  flex-shrink: 0;
  margin-bottom: 0;
  padding: 1rem 1.45rem 0.9rem;
  background: #ffffff;
  border-bottom: 1px solid #ede4dc;
}

.modal-title-group {
  display: flex;
  flex-direction: column;
  gap: 0.22rem;
}

.cert-form {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background: #ffffff;
}

.cert-form-body {
  display: flex;
  flex-direction: column;
  gap: 0.95rem;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 1.05rem 1.45rem;
  background: #ffffff;
}

.cert-form-modal .modal-actions {
  flex-shrink: 0;
  margin-top: 0;
  padding: 0.85rem 1.45rem;
  background: #ffffff;
  border-top: 1px solid #ede4dc;
}

.modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1.25rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid #ede4dc;
}

.modal-header-compact {
  margin-bottom: 1rem;
  padding-bottom: 0.75rem;
}

.modal-eyebrow {
  margin: 0 0 0.2rem;
  color: #b05b68;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.modal-header h2 {
  margin: 0;
  font: 700 1.3rem/1.2 Georgia, serif;
  color: #49362f;
}

.modal-subtitle {
  margin: 0;
  font-size: 0.82rem;
  color: #7b665c;
  line-height: 1.45;
}

.modal-close-btn {
  display: grid;
  place-items: center;
  width: 2.2rem;
  height: 2.2rem;
  flex-shrink: 0;
  border-radius: 10px;
  border: 1px solid #e2d5ca;
  background: #ffffff;
  color: #5a3e35;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.modal-close-btn:hover:not(:disabled) {
  background: #f8f6f4;
  border-color: #c7b1a3;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.48rem;
}

.form-group > label,
.field-label-row > label,
.field-heading {
  font-size: 0.82rem;
  font-weight: 700;
  color: #49362f;
}

.field-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.form-group input[type='text'],
.form-group input[type='date'],
.form-group textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 0.66rem 0.85rem;
  border-radius: 11px;
  border: 1px solid #dcd0c5;
  background: #ffffff;
  color: #49362f;
  font-family: inherit;
  font-size: 0.9rem;
  outline: none;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}

.form-group input[type='date'] {
  font-size: 0.87rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.form-group input[type='text']:focus,
.form-group input[type='date']:focus,
.form-group textarea:focus {
  border-color: #8d363a;
  box-shadow: 0 0 0 3px rgba(141, 54, 58, 0.14);
}

.form-group input[type='date']:disabled {
  background: #ffffff;
  opacity: 0.5;
  cursor: not-allowed;
}

.form-group textarea {
  resize: vertical;
  min-height: 68px;
  line-height: 1.45;
}

.char-counter,
.detail-quota {
  font-size: 0.74rem;
  font-weight: 700;
  color: #8a7468;
}

.char-counter.near-limit {
  color: #99500f;
}

/* Flat Date Range Fields (Zero Card-in-Card, Pure White Surface) */
.now-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.42rem;
  padding: 0.1rem 0;
  border: 0;
  background: transparent;
  font-size: 0.76rem;
  font-weight: 600;
  color: #5a3e35;
  cursor: pointer;
  user-select: none;
}

.now-toggle input[type='checkbox'] {
  width: 14px;
  height: 14px;
  accent-color: #8d363a;
  cursor: pointer;
}

.date-range-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
}

.date-field {
  display: flex;
  flex-direction: column;
  gap: 0.34rem;
}

.date-field.is-disabled .date-sub-label {
  opacity: 0.55;
}

.date-sub-label {
  font-size: 0.74rem;
  font-weight: 600;
  color: #7b665c;
}

.date-preview-line {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0.05rem 0 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: #8d363a;
  font-size: 0.78rem;
  font-weight: 600;
}

/* Thumbnail & Detail Gallery Pickers (Flat Pure White Surface, Zero Nested Cards) */
.media-section {
  gap: 0.55rem;
}

.gallery-picker-trigger {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  width: 100%;
  padding: 0.85rem 1rem;
  border-radius: 11px;
  border: 1.5px dashed #d5c8be;
  background: #ffffff;
  color: #49362f;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

.gallery-picker-trigger:hover {
  border-color: #8d363a;
  background: #fdf9f9;
}

.trigger-icon-wrap {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  flex-shrink: 0;
  border-radius: 8px;
  background: transparent;
  color: #8d363a;
}

.trigger-copy {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}

.trigger-copy strong {
  font-size: 0.88rem;
  color: #49362f;
}

.trigger-copy small {
  font-size: 0.76rem;
  color: #7b665c;
}

.selected-thumb-card {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  padding: 0.55rem 0.75rem;
  border-radius: 11px;
  border: 1px solid #dcd0c5;
  background: #ffffff;
}

.thumb-preview-img {
  width: 52px;
  height: 52px;
  flex-shrink: 0;
  object-fit: cover;
  border-radius: 8px;
  border: 0;
  background: #ffffff;
}

.selected-thumb-meta {
  display: flex;
  flex-direction: column;
  gap: 0.18rem;
  flex: 1;
  min-width: 0;
}

.selected-thumb-meta strong {
  font-size: 0.88rem;
  color: #49362f;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.selected-thumb-meta span {
  font-size: 0.74rem;
  color: #7b665c;
}

.secondary-picker-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.38rem;
  min-height: 2.2rem;
  padding: 0.42rem 0.85rem;
  border-radius: 10px;
  border: 1px solid #dfc1c3;
  background: #ffffff;
  color: #8d363a;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.secondary-picker-btn:hover {
  background: #fdf6f6;
  border-color: #c9999c;
}

.selected-files-list {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.75rem;
}

.selected-file-item {
  position: relative;
  display: flex;
  flex-direction: column;
  border-radius: 11px;
  border: 1px solid #dcd0c5;
  background: #ffffff;
  overflow: hidden;
}

.detail-frame-media {
  position: relative;
  aspect-ratio: 16 / 9;
  max-height: 92px;
  width: 100%;
  background: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.tiny-preview {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.tiny-icon {
  color: #8a7468;
}

.detail-frame-meta {
  padding: 0.45rem 0.6rem;
  border-top: 0;
  background: #ffffff;
}

.file-name {
  display: block;
  font-size: 0.76rem;
  font-weight: 600;
  color: #49362f;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.remove-file-btn {
  position: absolute;
  top: 0.4rem;
  right: 0.4rem;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.45);
  background: rgba(24, 24, 28, 0.72);
  color: #ffffff;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.remove-file-btn:hover {
  background: #8d363a;
}

.detail-actions-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.detail-gallery-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 2.35rem;
  padding: 0.5rem 0.95rem;
  border-radius: 10px;
  border: 1px solid #dfc1c3;
  background: #ffffff;
  color: #8d363a;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.detail-gallery-btn:hover {
  background: #fdf6f6;
  border-color: #c9999c;
}

.detail-upload-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.35rem;
  padding: 0.5rem 0.95rem;
  border-radius: 10px;
  border: 1px solid #dcd0c5;
  background: #ffffff;
  color: #5a3e35;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.detail-upload-btn:hover:not(:disabled) {
  background: #f8f6f4;
  border-color: #cbbab0;
}

.detail-upload-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.detail-limit-note {
  margin: 0;
  font-size: 0.78rem;
  font-weight: 600;
  color: #8a7468;
}

.error-msg {
  margin: 0;
  padding: 0.65rem 0.85rem;
  border-radius: 10px;
  border: 1px solid rgba(141, 54, 58, 0.28);
  background: #fdeeed;
  color: #8d363a;
  font-size: 0.83rem;
  font-weight: 600;
}

.uploading-msg {
  margin: 0;
  padding: 0.6rem 0.85rem;
  border-radius: 10px;
  background: #eef4ef;
  color: #2d6a4f;
  font-size: 0.83rem;
  font-weight: 600;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.65rem;
  margin-top: 0.5rem;
  padding-top: 1rem;
  border-top: 1px solid #ede4dc;
}

.cancel-btn {
  padding: 0.62rem 1.1rem;
  border-radius: 10px;
  border: 1px solid #dcd0c5;
  background: #ffffff;
  color: #5a3e35;
  font-size: 0.86rem;
  font-weight: 700;
  cursor: pointer;
}

.cancel-btn:hover:not(:disabled) {
  background: #f8f6f4;
}

.primary-btn {
  padding: 0.62rem 1.25rem;
  border-radius: 10px;
  border: 1px solid #7b2329;
  background: #8d363a;
  color: #fffdf8;
  font-size: 0.86rem;
  font-weight: 700;
  cursor: pointer;
}

.primary-btn:hover:not(:disabled) {
  background: #7b2329;
}

.primary-btn:disabled,
.cancel-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* Delete Confirmation Modal */
.delete-confirm-modal {
  max-width: 500px;
}

.delete-confirm-desc {
  margin: 0 0 1rem;
  color: #5a3e35;
  line-height: 1.5;
  font-size: 0.9rem;
}

.delete-published-warning {
  background: #fff8e6;
  border: 1px solid #e6c67c;
  border-radius: 12px;
  padding: 0.85rem 1rem;
  margin-bottom: 0.9rem;
  color: #6b4714;
}

.delete-published-warning-title {
  margin: 0 0 0.4rem;
  font-weight: 700;
  font-size: 0.86rem;
}

.delete-published-warning-note {
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.45;
  color: #7b531b;
}

.delete-draft-warning {
  background: #fdf0ef;
  border: 1px solid #e2b4b2;
  border-radius: 12px;
  padding: 0.85rem 1rem;
  margin-bottom: 0.9rem;
  color: #7b2329;
}

.delete-draft-warning-title {
  margin: 0 0 0.4rem;
  font-weight: 700;
  font-size: 0.86rem;
}

.delete-draft-list {
  margin: 0 0 0.45rem;
  padding-left: 1.2rem;
  font-size: 0.83rem;
}

.delete-draft-list li {
  margin-bottom: 0.2rem;
}

.delete-draft-warning-note {
  margin: 0;
  font-size: 0.8rem;
  color: #8d363a;
}

.danger-confirm-btn {
  padding: 0.62rem 1.2rem;
  border-radius: 10px;
  border: 1px solid #8d252a;
  background: #b53439;
  color: #fffdf8;
  font-size: 0.86rem;
  font-weight: 700;
  cursor: pointer;
}

.danger-confirm-btn:hover:not(:disabled) {
  background: #8d252a;
}

.danger-confirm-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* Clean White (#FFFFFF) Certificate Cards */
.certificates-list {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.cert-item {
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border: 1px solid #e6d8cf;
  border-radius: 16px;
  box-shadow: 0 4px 16px -6px rgba(73, 54, 47, 0.08);
  overflow: hidden;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}

.cert-item:hover {
  border-color: rgba(141, 54, 58, 0.32);
  box-shadow: 0 8px 22px -6px rgba(73, 54, 47, 0.12);
}

.cert-header {
  display: flex;
  align-items: center;
  padding: 1rem 1.2rem;
  gap: 1.05rem;
  cursor: pointer;
}

.cert-drag-handle {
  display: grid;
  place-items: center;
  width: 24px;
  flex-shrink: 0;
  cursor: grab;
  color: #a39286;
  user-select: none;
  transition: color 0.15s ease;
}

.cert-drag-handle:hover {
  color: #6d584e;
}

.cert-thumb {
  width: 72px;
  height: 72px;
  flex-shrink: 0;
  border-radius: 11px;
  border: 1px solid #e8ddd4;
  background: #faf8f4;
  overflow: hidden;
}

.cert-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.no-thumb {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #9b887d;
}

.cert-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.28rem;
}

.cert-info h3 {
  margin: 0;
  font-size: 1.02rem;
  font-weight: 700;
  line-height: 1.3;
  color: #45312a;
}

.cert-date {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.79rem;
  font-weight: 700;
  color: #8d363a;
}

.cert-desc {
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.48;
  color: #6d584e;
  word-break: break-word;
}

.cert-actions {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-shrink: 0;
}

.cert-crud-group {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}

.cert-actions-divider {
  width: 1px;
  height: 24px;
  background: #e6d8cf;
  flex-shrink: 0;
}

.edit-btn,
.delete-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 2.15rem;
  padding: 0.4rem 0.82rem;
  border-radius: 9px;
  font-size: 0.8rem;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.edit-btn {
  background: #faf6f0;
  color: #49362f;
  border: 1px solid #dfd2c7;
}

.edit-btn:hover:not(:disabled) {
  background: #f2ebe1;
  border-color: #cbbab0;
}

.delete-btn {
  background: #fdf4f4;
  color: #8d363a;
  border: 1px solid #ecd0cf;
}

.delete-btn:hover:not(:disabled) {
  background: #fae4e3;
  border-color: #dcb1b0;
}

.edit-btn:disabled,
.delete-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.expand-btn {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  border: 1px solid #e6d8cf;
  background: #faf8f4;
  color: #5a3e35;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.expand-btn:hover {
  background: #f3ece2;
  border-color: #d2c1b4;
  color: #49362f;
}

.expand-btn svg {
  transition: transform 0.22s ease;
}

.expand-btn .is-rotated {
  transform: rotate(180deg);
}

.empty-state,
.loading-state {
  text-align: center;
  padding: 3rem 1.5rem;
  border-radius: 16px;
  border: 1px dashed rgba(91, 67, 57, 0.22);
  background: #f3efe6;
  color: #7b665c;
}

.empty-title {
  margin: 0 0 0.35rem;
  font-size: 1rem;
  font-weight: 700;
  color: #5a3e35;
}

.empty-desc {
  margin: 0;
  font-size: 0.875rem;
}

/* Expand & Slide Show */
.cert-expand-enter-active {
  transition: max-height 0.35s ease, opacity 0.25s ease;
  overflow: hidden;
}

.cert-expand-leave-active {
  transition: max-height 0.26s ease, opacity 0.2s ease;
  overflow: hidden;
}

.cert-expand-enter-from,
.cert-expand-leave-to {
  max-height: 0 !important;
  opacity: 0;
}

.cert-expand-enter-to,
.cert-expand-leave-from {
  max-height: 620px;
  opacity: 1;
}

.cert-body {
  border-top: 1px solid #efe6dd;
  padding: 1.25rem 1.5rem 1.4rem;
  background: #faf8f4;
}

.cert-slideshow {
  width: 100%;
  max-width: 600px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.9rem;
}

.slide-container {
  width: 100%;
  aspect-ratio: 297 / 210;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid #e5d9ce;
  background: #ffffff;
  box-shadow: 0 4px 14px rgba(73, 54, 47, 0.06);
}

.slide-track {
  display: flex;
  width: 100%;
  height: 100%;
  transition: transform 0.45s cubic-bezier(0.25, 1, 0.35, 1);
}

.slide-item {
  flex: 0 0 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.45rem;
  box-sizing: border-box;
  overflow: hidden;
}

.slide-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.no-slide {
  color: #8a7468;
  font-size: 0.88rem;
  font-weight: 600;
}

.slide-dots {
  display: flex;
  gap: 0.5rem;
}

.slide-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #c9bdb1;
  border: none;
  cursor: pointer;
  padding: 0;
  transition: background-color 0.2s ease, transform 0.2s ease;
}

.slide-dot.is-active {
  background: #8d363a;
  transform: scale(1.25);
}

@media (max-width: 720px) {
  .date-range-grid {
    grid-template-columns: 1fr;
  }

  .selected-files-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .cert-header {
    flex-wrap: wrap;
    gap: 0.85rem;
  }

  .cert-actions {
    width: 100%;
    justify-content: space-between;
    padding-top: 0.6rem;
    border-top: 1px solid #efe6dd;
  }

  .cert-actions-divider {
    display: none;
  }

  .draft-sync-bar {
    width: 100%;
  }

  .draft-dropdown {
    min-width: 0;
    width: 100%;
  }

  .draft-dropdown-wrapper {
    flex: 1;
    min-width: 140px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}
</style>
