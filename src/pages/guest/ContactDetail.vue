<template>
  <div ref="runtimeRoot" class="contact-detail-page" :class="{ 'contact-detail-page--editor-preview': editorPreview, 'is-touch-desktop-mode': isTouchDesktopMode }">
    <!-- Floating Back Button (Back to Home) -->
    <button v-if="!editorPreview" class="back-home-btn" @click="$router.push('/')" aria-label="Kembali ke Beranda">
      <ArrowLeft class="back-icon" />
    </button>

    <!-- SECTION 1: CONTACT2 (1 Viewport Height) -->
    <section class="section-contact2" data-editor-section-id="contact-detail" :data-entity-id="detail.sectionId">
      <div class="contact2-container">
        <!-- Left Side: Responsive Photo Placeholder / Input Image -->
        <div class="contact2-left">
          <div class="contact2-photo-frame" :data-entity-id="detail.mainPhotoId" :data-photo-area-id="detail.mainPhotoId">
            <PhotoArea
              omit-editor-id
              :frame-id="detail.mainPhotoId"
              :source="mainPhoto?.source ?? ''"
              :alt="detail.title.text || 'Lisa Natalia'"
              :object-position="mainPhoto?.objectPosition"
              :object-fit="mainPhotoFit"
              style="pointer-events: none;"
            >
              <div class="contact2-photo-placeholder">
                <div class="contact2-placeholder-decor-line"></div>
                <span class="contact2-placeholder-text">Photo Area</span>
              </div>
            </PhotoArea>
          </div>
        </div>

        <!-- Right Side: Text & Social Welcome Box -->
        <div class="contact2-right">
          <div class="welcome-box" :data-entity-id="detail.welcomeGroupId">
            <h1 class="welcome-title" :data-entity-id="detail.title.id">{{ detail.title.text }}</h1>
            <h2 class="welcome-subtitle" :data-entity-id="detail.subtitle.id">{{ detail.subtitle.text }}</h2>
            <p class="welcome-desc" :data-entity-id="detail.description.id">
              {{ detail.description.text }}
            </p>
            
            <!-- Horizontal Social Circle Buttons -->
            <div v-if="editorPreview || waHref || linkedinHref || cvHref" class="social-circle-buttons">
              <a
                v-if="editorPreview || waHref"
                :data-entity-id="detail.socialLinks.whatsapp.id"
                :href="editorPreview ? undefined : (waHref || undefined)"
                :target="editorPreview || !waHref ? undefined : '_blank'"
                :rel="editorPreview || !waHref ? undefined : 'noopener noreferrer'"
                class="social-circle-btn"
                :class="{ 'social-circle-btn--unlinked': editorPreview && !waHref }"
                aria-label="WhatsApp"
                @click="editorPreview && $event.preventDefault()"
              >
                <img :src="waLogo" alt="WhatsApp" class="social-logo-img" decoding="async" />
              </a>
              <a
                v-if="editorPreview || linkedinHref"
                :data-entity-id="detail.socialLinks.linkedin.id"
                :href="editorPreview ? undefined : (linkedinHref || undefined)"
                :target="editorPreview || !linkedinHref ? undefined : '_blank'"
                :rel="editorPreview || !linkedinHref ? undefined : 'noopener noreferrer'"
                class="social-circle-btn"
                :class="{ 'social-circle-btn--unlinked': editorPreview && !linkedinHref }"
                aria-label="LinkedIn"
                @click="editorPreview && $event.preventDefault()"
              >
                <img :src="linkedinLogo" alt="LinkedIn" class="social-logo-img" decoding="async" />
              </a>
              <a
                v-if="editorPreview || cvHref"
                :data-entity-id="detail.socialLinks.cv.id"
                :href="editorPreview ? undefined : (cvHref || undefined)"
                :target="editorPreview || !cvHref ? undefined : '_blank'"
                :rel="editorPreview || !cvHref ? undefined : 'noopener noreferrer'"
                class="social-circle-btn"
                :class="{ 'social-circle-btn--unlinked': editorPreview && !cvHref }"
                aria-label="CV / Resume"
                @click="editorPreview && $event.preventDefault()"
              >
                <img :src="cvLogo" alt="CV" class="social-logo-img" decoding="async" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- SECTION 2: MESSAGE (Form 2/3 and Image/Placeholder 1/3) -->
    <section id="message-section" class="section-message" data-editor-section-id="text-me" :data-entity-id="detail.messageSectionId">
      <div class="message-container">
        <!-- Left Column: Card Form (2/3 Width) -->
        <div class="message-left-column">
          <div class="message-card" :data-entity-id="detail.messageCardId">
            <h3 class="message-card-title" :data-entity-id="detail.message.title.id">{{ detail.message.title.text }}</h3>
            
            <form @submit.prevent="handleSubmit" class="message-form">
              <div class="message-fields-group" :data-entity-id="detail.messageFieldsId">
                <div class="form-row-grid">
                  <div class="form-group" data-entity-id="contact-detail-field-name">
                    <label for="name">Nama</label>
                    <input 
                      type="text" 
                      id="name" 
                      v-model="form.name" 
                      placeholder="Nama lengkap Anda" 
                      required 
                      :readonly="editorPreview"
                      :tabindex="editorPreview ? -1 : undefined"
                      class="form-input" 
                    />
                  </div>

                  <div class="form-group" data-entity-id="contact-detail-field-email">
                    <label for="email">Email</label>
                    <input 
                      type="email" 
                      id="email" 
                      v-model="form.email" 
                      placeholder="name@example.com" 
                      :readonly="editorPreview"
                      :tabindex="editorPreview ? -1 : undefined"
                      class="form-input" 
                    />
                  </div>
                </div>

                <div class="form-group" data-entity-id="contact-detail-field-message">
                  <label for="message">Message</label>
                  <textarea 
                    id="message" 
                    v-model="form.message" 
                    placeholder="Tulis pesan Anda di sini..." 
                    rows="3" 
                    required 
                    :readonly="editorPreview"
                    :tabindex="editorPreview ? -1 : undefined"
                    class="form-textarea"
                  ></textarea>
                </div>
              </div>

              <button 
                type="submit" 
                class="btn-submit"
                :data-entity-id="detail.message.submitButton.id"
                :disabled="isSubmitting"
                :class="{ 'btn-clicked': isClicked }"
                @mousedown="handleMouseDown"
                @mouseup="handleMouseUp"
                @mouseleave="handleMouseLeave"
              >
                <span>{{ isSubmitting ? 'Mengirim…' : detail.message.submitButton.text }}</span>
                <Send v-if="!isClicked" class="send-icon" />
              </button>
            </form>

            <Transition name="fade">
              <div v-if="showSuccessAlert || submitError" class="success-alert" :class="{ 'success-alert--error': submitError }" role="status" aria-live="polite">
                <span>{{ submitError || 'Pesan berhasil terkirim!' }}</span>
              </div>
            </Transition>
          </div>
        </div>

        <!-- Right Column: Tall Photo Box matching Card Height (1/3 Width) -->
        <div class="message-right-column">
          <div class="message-photo-frame" :data-entity-id="detail.messagePhotoId" :data-photo-area-id="detail.messagePhotoId">
            <PhotoArea
              omit-editor-id
              :frame-id="detail.messagePhotoId"
              :source="messagePhoto?.source ?? ''"
              alt="Message illustration"
              :object-position="messagePhoto?.objectPosition"
              :object-fit="messagePhotoFit"
              style="pointer-events: none;"
            >
              <div class="message-photo-placeholder">
                <div class="message-placeholder-decor-line"></div>
                <span class="message-placeholder-text">Photo Area</span>
              </div>
            </PhotoArea>
          </div>
        </div>
      </div>
    </section>

    <!-- MODAL DIALOG: KONFIRMASI KIRIM SALINAN VIA EMAIL (MAILTO) -->
    <Teleport to="body">
      <Transition name="mailto-modal-fade">
        <div
          v-if="showMailtoModal"
          class="mailto-modal-backdrop"
          role="presentation"
          @click.self="closeMailtoModal"
        >
          <div
            class="mailto-modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mailto-modal-title"
            tabindex="-1"
            @keydown.esc="closeMailtoModal"
          >
            <button
              type="button"
              class="mailto-modal-close"
              aria-label="Tutup dialog"
              @click="closeMailtoModal"
            >
              <X :size="18" aria-hidden="true" />
            </button>

            <div class="mailto-modal-icon-badge" aria-hidden="true">
              <CheckCircle2 :size="28" />
            </div>

            <div class="mailto-modal-content">
              <h3 id="mailto-modal-title" class="mailto-modal-title">Pesan Berhasil Dikirim!</h3>
              <p class="mailto-modal-desc">
                Pesan Anda sudah berhasil dikirim. Apakah Anda juga ingin mengirim via mail juga?
              </p>

              <!-- Option buttons for sending email -->
              <div class="mailto-provider-list">
                <!-- 1. Buka via Gmail Web -->
                <button
                  type="button"
                  class="btn-provider btn-provider--gmail"
                  @click="openGmailWeb"
                >
                  <span class="provider-badge provider-badge--gmail">
                    <Mail :size="16" />
                  </span>
                  <span class="provider-info">
                    <strong>Buka di Gmail (Web)</strong>
                    <small>Langsung di browser &amp; otomatis terisi</small>
                  </span>
                  <ExternalLink :size="15" class="provider-arrow" />
                </button>

                <!-- 2. Aplikasi Email di Perangkat -->
                <button
                  type="button"
                  class="btn-provider btn-provider--default"
                  @click="openDefaultMailto"
                >
                  <span class="provider-badge provider-badge--default">
                    <Send :size="15" />
                  </span>
                  <span class="provider-info">
                    <strong>Aplikasi Email di Perangkat</strong>
                    <small>Outlook, Apple Mail, atau default OS</small>
                  </span>
                  <ExternalLink :size="15" class="provider-arrow" />
                </button>
              </div>

              <!-- Extra actions: Outlook Web & Copy fallback -->
              <div class="mailto-secondary-row">
                <button type="button" class="btn-subtle-action" @click="openOutlookWeb">
                  <span>Outlook Web</span>
                  <ExternalLink :size="12" />
                </button>
                <span class="subtle-divider" aria-hidden="true">•</span>
                <button type="button" class="btn-subtle-action" @click="copyMessageToClipboard">
                  <Check v-if="isCopied" :size="13" class="text-success" />
                  <Copy v-else :size="13" />
                  <span>{{ isCopied ? 'Tersalin ke Clipboard!' : 'Salin Pesan' }}</span>
                </button>
              </div>
            </div>

            <div class="mailto-modal-actions">
              <button
                type="button"
                class="btn-modal-dismiss"
                @click="closeMailtoModal"
              >
                Tidak, Cukup Ini
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, onUpdated, reactive, ref, watch } from 'vue'
import { ArrowLeft, Check, CheckCircle2, Copy, ExternalLink, Mail, Send, X } from 'lucide-vue-next'
import PhotoArea from '../../components/PhotoArea.vue'
import { usePhotoAreaRegistry } from '../../composables/usePhotoAreaRegistry'
import { defaultContact } from '../../data/default/contact'
import { responsiveBreakpointForWidth, responsiveSnapshotEntityId, type ResponsiveBreakpoint } from '../../editor/responsiveLayout'
import {
  contactLinksRepository,
  sanitizeContactHref,
  subscribeContactLinksInvalidation,
  type ContactSocialLinks
} from '../../repositories/contactLinksRepository'
import { messageRepository } from '../../repositories/messageRepository'
import {
  activeGuestEditorSnapshot,
  initializePublishedRuntime,
  subscribePublishedRuntimeInvalidation
} from '../../runtime/publishedRuntime'
import { applyPublishedSnapshotDom } from '../../runtime/publishedSnapshotDom'
import { provideSnapshotDomReapply, SNAPSHOT_DOM_REAPPLY_KEY } from '../../editor/propertyRuntime'
import { useSiteStore } from '../../stores/site'
import { provideTouchDesktopMode, resolveBreakpointWidth } from '../../composables/useTouchDesktopMode'

const props = defineProps<{ editorPreview?: boolean }>()

const site = useSiteStore()
const isTouchDesktopMode = provideTouchDesktopMode(!props.editorPreview)
const photoRegistry = usePhotoAreaRegistry()
const runtimeRoot = ref<HTMLElement | null>(null)
const liveContactLinks = ref<ContactSocialLinks | null>(null)
let unsubscribeRuntimeInvalidation: (() => void) | null = null
let unsubscribeContactLinks: (() => void) | null = null
let liveLinksRequestId = 0
let appliedRuntimeBreakpoint: ResponsiveBreakpoint | null = null
let appliedStackedViewport: boolean | null = null
let clickResetTimer: ReturnType<typeof setTimeout> | null = null
let successAlertTimer: ReturnType<typeof setTimeout> | null = null
const guestRuntimeReady = props.editorPreview ? null : initializePublishedRuntime()
const parentDomReapply = props.editorPreview ? inject(SNAPSHOT_DOM_REAPPLY_KEY, null) : null
let reapplyingGuestDom = false

async function refreshLiveContactLinks(): Promise<void> {
  const requestId = ++liveLinksRequestId
  try {
    const configured = await contactLinksRepository.loadConfigured()
    if (requestId === liveLinksRequestId) liveContactLinks.value = configured
  } catch {
    // Keep snapshot fallback or last loaded contact links if live fetch fails.
  }
}

const detail = computed(() => site.current.content.contact.detail ?? defaultContact.detail)
const waHref = computed(() => sanitizeContactHref(liveContactLinks.value ? liveContactLinks.value.whatsapp : detail.value.socialLinks.whatsapp.href))
const linkedinHref = computed(() => sanitizeContactHref(liveContactLinks.value ? liveContactLinks.value.linkedin : detail.value.socialLinks.linkedin.href))
const cvHref = computed(() => sanitizeContactHref(liveContactLinks.value ? liveContactLinks.value.cv : detail.value.socialLinks.cv.href))
const targetEmail = computed(() => liveContactLinks.value?.recipientEmail?.trim() || '')
const mainPhoto = computed(() => photoRegistry.find(detail.value.mainPhotoId))
const messagePhoto = computed(() => photoRegistry.find(detail.value.messagePhotoId))
const mainPhotoFit = computed(() => site.contactDetailMedia[detail.value.mainPhotoId]?.objectFit)
const messagePhotoFit = computed(() => site.contactDetailMedia[detail.value.messagePhotoId]?.objectFit)

function projectGuestDom(): void {
  if (props.editorPreview || reapplyingGuestDom || !runtimeRoot.value || !activeGuestEditorSnapshot.value) return
  reapplyingGuestDom = true
  try {
    applyPublishedSnapshotDom(runtimeRoot.value, activeGuestEditorSnapshot.value)
    const width = resolveBreakpointWidth(runtimeRoot.value)
    appliedRuntimeBreakpoint = responsiveBreakpointForWidth(width)
    appliedStackedViewport = width <= 768
    if (appliedStackedViewport) {
      for (const stackedId of [detail.value.mainPhotoId, detail.value.welcomeGroupId]) {
        const hasStackedOverride = Boolean(
          activeGuestEditorSnapshot.value.layout[responsiveSnapshotEntityId('mobile', stackedId)]
          || activeGuestEditorSnapshot.value.layout[responsiveSnapshotEntityId('tablet', stackedId)]
        )
        if (!hasStackedOverride) {
          const element = runtimeRoot.value.querySelector<HTMLElement>(`[data-entity-id="${stackedId}"]`)
          if (element) element.style.translate = ''
        }
      }
    }
  } finally {
    reapplyingGuestDom = false
  }
}

if (!props.editorPreview) provideSnapshotDomReapply(projectGuestDom)
if (parentDomReapply) {
  onMounted(parentDomReapply)
  onUpdated(parentDomReapply)
} else if (!props.editorPreview) {
  onUpdated(projectGuestDom)
}

async function applyPublishedStyles(): Promise<void> {
  await nextTick()
  projectGuestDom()
}

function handleRuntimeResize(): void {
  if (props.editorPreview || !runtimeRoot.value || !activeGuestEditorSnapshot.value) return
  const width = resolveBreakpointWidth(runtimeRoot.value)
  const next = responsiveBreakpointForWidth(width)
  const stacked = width <= 768
  if (next !== appliedRuntimeBreakpoint || stacked !== appliedStackedViewport) void applyPublishedStyles()
}

watch(isTouchDesktopMode, () => { void applyPublishedStyles() })

onMounted(async () => {
  unsubscribeContactLinks = subscribeContactLinksInvalidation(() => {
    void refreshLiveContactLinks()
  })
  const liveLinksTask = refreshLiveContactLinks()
  if (guestRuntimeReady) await guestRuntimeReady
  await liveLinksTask
  await applyPublishedStyles()
  if (!props.editorPreview) {
    unsubscribeRuntimeInvalidation = subscribePublishedRuntimeInvalidation()
    window.addEventListener('resize', handleRuntimeResize, { passive: true })
  }
})

onBeforeUnmount(() => {
  liveLinksRequestId += 1
  unsubscribeContactLinks?.()
  unsubscribeContactLinks = null
  unsubscribeRuntimeInvalidation?.()
  unsubscribeRuntimeInvalidation = null
  window.removeEventListener('resize', handleRuntimeResize)
  if (clickResetTimer) {
    clearTimeout(clickResetTimer)
    clickResetTimer = null
  }
  if (successAlertTimer) {
    clearTimeout(successAlertTimer)
    successAlertTimer = null
  }
  if (copyTimer) {
    clearTimeout(copyTimer)
    copyTimer = null
  }
})

watch(activeGuestEditorSnapshot, () => {
  void applyPublishedStyles()
})

// Form State
const form = reactive({
  name: '',
  email: '',
  message: ''
})

const isClicked = ref(false)
const showSuccessAlert = ref(false)
const isSubmitting = ref(false)
const submitError = ref('')
const showMailtoModal = ref(false)
const pendingMailto = reactive({
  name: '',
  email: '',
  message: ''
})

const closeMailtoModal = () => {
  showMailtoModal.value = false
}

const isCopied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | null = null

function buildEmailPayload() {
  const subject = `Pesan dari ${pendingMailto.name || 'Pengunjung Web'} - Portfolio Lisa Natalia`
  const senderInfo = pendingMailto.email ? `Email Pengirim: ${pendingMailto.email}\n` : ''
  const body =
    `Halo Lisa Natalia,\n\n` +
    `Nama Pengirim: ${pendingMailto.name || '-'}\n` +
    `${senderInfo}\n` +
    `Pesan:\n${pendingMailto.message || '-'}\n\n` +
    `---\n` +
    `Pesan ini dikirimkan melalui formulir kontak web portfolio Lisa Natalia.`
  return { subject, body }
}

const openGmailWeb = () => {
  if (!targetEmail.value) {
    showMailtoModal.value = false
    return
  }
  const { subject, body } = buildEmailPayload()
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(targetEmail.value)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  showMailtoModal.value = false
  window.open(gmailUrl, '_blank', 'noopener,noreferrer')
}

const openOutlookWeb = () => {
  if (!targetEmail.value) {
    showMailtoModal.value = false
    return
  }
  const { subject, body } = buildEmailPayload()
  const outlookUrl = `https://outlook.live.com/mail/0/deeplink/compose?to=${encodeURIComponent(targetEmail.value)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  showMailtoModal.value = false
  window.open(outlookUrl, '_blank', 'noopener,noreferrer')
}

const openDefaultMailto = () => {
  if (!targetEmail.value) {
    showMailtoModal.value = false
    return
  }
  const { subject, body } = buildEmailPayload()
  const mailtoUrl = `mailto:${targetEmail.value}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  showMailtoModal.value = false

  const mailtoLink = document.createElement('a')
  mailtoLink.href = mailtoUrl
  mailtoLink.style.display = 'none'
  document.body.appendChild(mailtoLink)
  mailtoLink.click()
  document.body.removeChild(mailtoLink)
}

const copyMessageToClipboard = async () => {
  const { subject, body } = buildEmailPayload()
  const textToCopy = `Tujuan: ${targetEmail.value}\nSubjek: ${subject}\n\n${body}`
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(textToCopy)
    } else {
      const textarea = document.createElement('textarea')
      textarea.value = textToCopy
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
    }
    isCopied.value = true
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      isCopied.value = false
      copyTimer = null
    }, 2500)
  } catch {
    // copy fallback
  }
}

// Inline SVGs as data URIs matching the theme's red (#7B2329) and gold (#D4C4B4 / #E8DED0) tones
const waLogo = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237B2329' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z'></path></svg>"
const linkedinLogo = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237B2329' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z'></path><rect x='2' y='9' width='4' height='12'></rect><circle cx='4' cy='4' r='2'></circle></svg>"
const cvLogo = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%237B2329' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z'></path><polyline points='14 2 14 8 20 8'></polyline><line x1='16' y1='13' x2='8' y2='13'></line><line x1='16' y1='17' x2='8' y2='17'></line><polyline points='10 9 9 9 8 9'></polyline></svg>"

// Form Action
const handleMouseDown = () => {
  if (props.editorPreview) return
  isClicked.value = true
}

const handleMouseUp = () => {
  if (props.editorPreview) return
  if (clickResetTimer) clearTimeout(clickResetTimer)
  clickResetTimer = setTimeout(() => {
    isClicked.value = false
    clickResetTimer = null
  }, 350)
}

const handleMouseLeave = () => {
  isClicked.value = false
}

const handleSubmit = async () => {
  if (props.editorPreview) return
  isSubmitting.value = true
  submitError.value = ''
  showSuccessAlert.value = false
  try {
    const nameVal = form.name.trim()
    const emailVal = form.email.trim()
    const messageVal = form.message.trim()

    await messageRepository.create({ name: nameVal, email: emailVal, message: messageVal })
    showSuccessAlert.value = true

    pendingMailto.name = nameVal
    pendingMailto.email = emailVal
    pendingMailto.message = messageVal

    form.name = ''
    form.email = ''
    form.message = ''

    if (successAlertTimer) clearTimeout(successAlertTimer)
    successAlertTimer = setTimeout(() => {
      showSuccessAlert.value = false
      successAlertTimer = null
    }, 4000)

    if (targetEmail.value) {
      showMailtoModal.value = true
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Pesan belum dapat dikirim.'
    submitError.value = message.includes("You have reached today's message limit")
      ? "You have reached today's message limit. Please try again tomorrow."
      : message.includes('"PT429"')
        ? 'Maaf, pengiriman pesan sedang dibatasi sementara. Silakan coba lagi nanti.'
        : message
  } finally {
    isSubmitting.value = false
  }
}
</script>

<style scoped>
.contact-detail-page {
  background-color: #F6F4E8;
  font-family: 'Inter', system-ui, sans-serif;
  color: #5A3E35;
  position: relative;
  overflow-x: hidden;
}

/* Floating Back Button (Perfect Circle) */
.back-home-btn {
  position: fixed;
  top: 24px;
  left: 24px;
  z-index: 100;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  background: rgba(250, 249, 245, 0.9);
  border: 1px solid rgba(232, 222, 208, 0.6);
  color: #5A3E35;
  border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05);
  backdrop-filter: blur(8px);
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}

.back-home-btn:hover {
  background: #FFF5EB;
  border-color: #7B2329;
  color: #7B2329;
  transform: translateX(-2px);
}

.back-icon {
  width: 20px;
  height: 20px;
}

/* ================= SECTION 1: CONTACT2 ================= */
.section-contact2 {
  position: relative;
  isolation: isolate;
  min-height: var(--guest-vh, 100vh);
  display: flex;
  align-items: center;
  justify-content: flex-start;
  background-color: #7B2329;
  color: #ffffff;
  padding: 4rem 4% 4rem 8%;
  box-sizing: border-box;
}

.contact2-container {
  position: relative;
  z-index: 2;
  max-width: 1200px;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 6rem; /* Increased spacing between photo and content */
  overflow: visible;
}

/* Left side - Portrait Tall Photo Frame (Height Reduced) */
.contact2-left {
  flex: 0 0 auto;
  display: flex;
  justify-content: flex-start;
}

.contact2-photo-frame {
  width: 350px; /* Target width as modified by user */
  aspect-ratio: 3/4.2;
  border-radius: 20px;
  overflow: hidden;
  box-shadow: 0 20px 45px -12px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.08);
  background: #5c1a1e;
  display: flex;
}

.contact2-portrait-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

/* Kotak Kosong Placeholder - Contact 2 specific */
.contact2-photo-placeholder {
  flex: 1;
  align-self: stretch;
  border: 2px dashed rgba(232, 222, 208, 0.25);
  border-radius: 20px;
  margin: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: rgba(255, 255, 255, 0.03);
}

.contact2-placeholder-decor-line {
  width: 32px;
  height: 2px;
  background: rgba(232, 222, 208, 0.2);
}

.contact2-placeholder-text {
  font-size: 0.72rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgba(232, 222, 208, 0.35);
  font-weight: 600;
}

/* Right side - Typography & Social Circles */
.contact2-right {
  flex: 1;
  min-width: 0;
  overflow: visible;
}

.welcome-box {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1rem;
  width: fit-content;
  max-width: none;
  overflow: visible;
}

.welcome-title {
  font-family: 'Impact', 'Arial Black', 'Franklin Gothic Heavy', sans-serif;
  font-size: clamp(3.2rem, calc(5.2 * var(--guest-vw-unit, 1vw)), 5.2rem);
  text-transform: uppercase;
  line-height: 1.0;
  margin: 0;
  letter-spacing: -0.01em;
  color: #ffffff;
}

.welcome-subtitle {
  font-size: clamp(1.1rem, calc(1.8 * var(--guest-vw-unit, 1vw)), 1.5rem);
  font-weight: 500;
  color: #E8DED0;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  margin: 0;
}

.welcome-desc {
  font-size: clamp(0.92rem, calc(1 * var(--guest-vw-unit, 1vw)), 1.1rem);
  line-height: 1.6;
  color: #F5EAE6;
  margin: 0 0 0.8rem 0;
  max-width: 31em;
}

/* Horizontal Social Circles */
.social-circle-buttons {
  display: flex;
  flex-direction: row;
  gap: 12px;
  margin-top: 4px;
}

.social-circle-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--social-icon-size, 44px);
  height: var(--social-icon-size, 44px);
  border-radius: 50%;
  background-color: var(--social-icon-bg, #FAF9F5);
  border: 1px solid rgba(123, 35, 41, 0.1);
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.1);
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}

.social-circle-btn:hover {
  transform: translateY(-2px);
  background-color: var(--social-icon-bg, #E8DED0);
  filter: brightness(0.93);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.15);
}

.social-circle-btn--unlinked {
  opacity: 0.6;
  border-style: dashed;
}

.social-logo-img {
  width: calc(var(--social-icon-size, 44px) * 0.455);
  height: calc(var(--social-icon-size, 44px) * 0.455);
  display: block;
}

/* ================= SECTION 2: MESSAGE ================= */
.section-message {
  position: relative;
  isolation: isolate;
  min-height: var(--guest-vh, 100vh);
  background-color: #F6F4E8;
  display: flex;
  align-items: center;
  padding: 3rem 2rem;
  box-sizing: border-box;
}

.message-container {
  position: relative;
  z-index: 2;
  max-width: 1200px;
  width: 100%;
  display: flex;
  align-items: stretch; /* Stretch children horizontally to align heights */
  gap: 1.8rem; /* Reduced gap between form card and placeholder */
  margin: 0 auto;
}

/* Left Column: Form Card (2/3 Width) */
.message-left-column {
  flex: 2; /* 2/3 */
  display: flex;
  flex-direction: column;
  justify-content: center;
}

/* Reduced height of card and form, optimized for 1 viewport */
.message-card {
  background: #ffffff;
  border-radius: 24px;
  padding: 2.2rem 2.5rem;
  box-shadow: 0 12px 36px -12px rgba(90, 62, 53, 0.1), 0 0 0 1px rgba(90, 62, 53, 0.03);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: center;
  height: 100%; /* Stretches to container height */
}

.message-card-title {
  font-family: 'Impact', 'Arial Black', 'Franklin Gothic Heavy', sans-serif;
  font-size: 2rem;
  text-transform: uppercase;
  color: #7B2329;
  margin: 0 0 1.2rem 0;
  letter-spacing: 0.02em;
}

.message-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.message-fields-group {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.form-row-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.85rem;
  color: #5A3E35;
}

.form-group label {
  font-size: 0.85em;
  font-family: inherit;
  font-weight: 700;
  font-style: inherit;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #7B5F3B;
}

.form-group[style*="color"] label {
  color: inherit;
}

.form-group[style*="font-weight"] label {
  font-weight: inherit;
}

.form-input,
.form-textarea {
  width: 100%;
  padding: 11px 14px;
  background-color: var(--contact-field-bg, #FAF9F5);
  border: 1.5px solid #E8DED0;
  border-radius: 10px;
  font-size: 1em;
  font-family: inherit;
  font-weight: inherit;
  font-style: inherit;
  color: inherit;
  outline: none;
  transition: border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.2s ease;
  box-sizing: border-box;
}

.form-input::placeholder,
.form-textarea::placeholder {
  color: var(--contact-ph-tint, rgba(90, 62, 53, 0.55));
  font-style: var(--contact-ph-style, normal);
  font-size: var(--contact-ph-size, 1em);
  font-family: inherit;
  font-weight: inherit;
}

.form-input:focus,
.form-textarea:focus {
  border-color: #7B2329;
  background-color: var(--contact-field-bg, #FAF9F5);
  box-shadow: 0 0 0 3px rgba(123, 35, 41, 0.06);
}

.contact-detail-page--editor-preview .form-input,
.contact-detail-page--editor-preview .form-textarea {
  pointer-events: none;
  user-select: none;
}

.form-textarea {
  resize: none;
}

/* Submit Button & Active Outline */
.btn-submit {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 13px 28px;
  background-color: #7B2329;
  color: #ffffff;
  border: 2px solid transparent;
  border-radius: 12px;
  font-size: 0.85rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease, filter 0.2s ease;
}

.contact-detail-page:not(.contact-detail-page--editor-preview) .btn-submit:hover {
  filter: brightness(0.92);
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(123, 35, 41, 0.2);
}

.btn-submit:disabled {
  opacity: .65;
  cursor: wait;
  transform: none;
  box-shadow: none;
}

.contact-detail-page:not(.contact-detail-page--editor-preview) .btn-submit:active,
.contact-detail-page:not(.contact-detail-page--editor-preview) .btn-submit.btn-clicked {
  background-color: transparent !important;
  color: #7B2329 !important;
  border-color: #7B2329 !important;
  box-shadow: none !important;
  transform: translateY(1px);
}

.send-icon {
  width: 14px;
  height: 14px;
}

.success-alert {
  margin-top: 1rem;
  padding: 10px 14px;
  background: #E8EFE8;
  border: 1px solid #C0D6C0;
  border-radius: 10px;
  color: #3E543E;
  font-size: 0.8rem;
  font-weight: 600;
}

.success-alert--error {
  background: #fff1ef;
  border-color: #efc4bd;
  color: #a33d32;
}

/* Right Column: Tall Photo Frame matching Card Height (1/3 Width) */
.message-right-column {
  flex: 1; /* 1/3 */
  display: flex;
  flex-direction: column;
  justify-content: stretch;
  align-items: stretch;
}

/* Independent styling for Message specific placeholder box matching textme height */
.message-photo-frame {
  height: 100%;
  width: 100%;
  max-width: 320px;
  border-radius: 24px;
  overflow: hidden;
  box-shadow: 0 12px 30px -8px rgba(90, 62, 53, 0.15);
  background: #FAF9F5;
  border: 1px solid #E8DED0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}

.message-portrait-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

/* Kotak Kosong Placeholder - Message specific */
.message-photo-placeholder {
  flex: 1;
  align-self: stretch;
  border: 2px dashed rgba(123, 35, 41, 0.2);
  border-radius: 18px;
  margin: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: rgba(123, 35, 41, 0.01);
}

.message-placeholder-decor-line {
  width: 32px;
  height: 2px;
  background: rgba(123, 35, 41, 0.15);
}

.message-placeholder-text {
  font-size: 0.72rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgba(123, 35, 41, 0.3);
  font-weight: 600;
}

/* ================= RESPONSIVE ================= */
@media (max-width: 1024px) {
  .contact-detail-page:not(.is-touch-desktop-mode) .section-contact2 {
    padding: 4rem 4%;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .contact2-container {
    gap: 2.5rem;
  }
}

@media (max-width: 768px) {
  .contact-detail-page:not(.is-touch-desktop-mode) .back-home-btn {
    top: max(1rem, env(safe-area-inset-top));
    left: max(1rem, env(safe-area-inset-left));
    min-width: 44px;
    min-height: 44px;
  }

  /* Section 1 Mobile */
  .contact-detail-page:not(.is-touch-desktop-mode) .section-contact2 {
    min-height: auto;
    padding:
      max(5.25rem, calc(env(safe-area-inset-top) + 4rem))
      max(1.25rem, env(safe-area-inset-right))
      3rem
      max(1.25rem, env(safe-area-inset-left));
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .contact2-container {
    flex-direction: column;
    gap: 2rem;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .contact2-left {
    width: 100%;
    justify-content: center;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .contact2-photo-frame {
    max-width: min(280px, 100%);
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .contact2-right {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .welcome-box {
    width: 100%;
    max-width: 100%;
    align-items: center;
    text-align: center;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .welcome-title {
    max-width: 100%;
    font-size: clamp(2.1rem, 11vw, 3.4rem);
    overflow-wrap: anywhere;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .welcome-desc {
    max-width: min(480px, 100%);
    margin-left: auto;
    margin-right: auto;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .social-circle-buttons {
    justify-content: center;
    flex-wrap: wrap;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .social-circle-btn {
    min-width: 44px;
    min-height: 44px;
  }

  /* Section 2 Mobile */
  .contact-detail-page:not(.is-touch-desktop-mode) .section-message {
    min-height: auto;
    padding:
      3rem
      max(1.25rem, env(safe-area-inset-right))
      max(3rem, calc(env(safe-area-inset-bottom) + 1.5rem))
      max(1.25rem, env(safe-area-inset-left));
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .message-container {
    flex-direction: column;
    gap: 2.25rem;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .message-left-column {
    flex: none;
    width: 100%;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .message-right-column {
    flex: none;
    width: 100%;
    height: clamp(260px, 78vw, 380px);
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .message-photo-frame {
    width: 100%;
    max-width: 280px;
    height: 100%;
    margin: 0 auto;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .message-card {
    padding: 1.75rem 1.25rem;
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .form-row-grid {
    grid-template-columns: 1fr;
    gap: 1rem;
  }

  /* Prevent iOS Safari forced auto-zoom when tapping form fields (<16px triggers zoom). */
  .contact-detail-page:not(.is-touch-desktop-mode):not(.contact-detail-page--editor-preview) .form-input,
  .contact-detail-page:not(.is-touch-desktop-mode):not(.contact-detail-page--editor-preview) .form-textarea {
    font-size: max(16px, 1em);
  }

  .contact-detail-page:not(.is-touch-desktop-mode) .btn-submit {
    width: 100%;
    min-height: 48px;
  }
}

/* ==========================================================================
   Mailto Confirmation Modal Dialog (Warm Luxury / Cream & Burgundy Style)
   ========================================================================== */
.mailto-modal-backdrop {
  position: fixed;
  z-index: 10000;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgba(45, 36, 34, 0.45);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}

.mailto-modal-dialog {
  position: relative;
  width: min(30rem, calc(100vw - 2rem));
  padding: 2.25rem 2rem 1.85rem;
  border: 1px solid #ead8ce;
  border-radius: 28px;
  background: #fffaf4;
  color: #5a3e35;
  box-shadow: 0 1.5rem 4rem rgba(55, 38, 32, 0.22);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  outline: none;
}

.mailto-modal-close {
  position: absolute;
  top: 1rem;
  right: 1rem;
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  border: none;
  border-radius: 50%;
  color: #8c7a70;
  background: transparent;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.mailto-modal-close:hover {
  background: #f0e6dc;
  color: #5a3e35;
}

.mailto-modal-icon-badge {
  display: grid;
  place-items: center;
  width: 3.8rem;
  height: 3.8rem;
  margin-bottom: 1.15rem;
  border-radius: 20px;
  background: #eef5f0;
  color: #2e734c;
  box-shadow: 0 4px 12px rgba(46, 115, 76, 0.12);
}

.mailto-modal-content {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.mailto-modal-title {
  margin: 0 0 0.5rem;
  font-family: 'Playfair Display', Georgia, serif;
  font-size: 1.35rem;
  font-weight: 700;
  color: #5a3e35;
  line-height: 1.25;
}

.mailto-modal-desc {
  margin: 0 0 1.25rem;
  max-width: 24rem;
  font-size: 0.88rem;
  color: #7d675e;
  line-height: 1.55;
}

.mailto-provider-list {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  width: 100%;
  margin-bottom: 0.85rem;
}

.btn-provider {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  width: 100%;
  padding: 0.8rem 1rem;
  border-radius: 16px;
  border: 1px solid #ead8ce;
  background: #ffffff;
  color: #5a3e35;
  text-align: left;
  cursor: pointer;
  transition: all 0.16s ease;
  box-shadow: 0 2px 6px rgba(90, 62, 53, 0.04);
}

.btn-provider:hover {
  background: #fdf8f2;
  border-color: #d8c2b5;
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(90, 62, 53, 0.08);
}

.btn-provider:active {
  transform: translateY(0);
}

.btn-provider--gmail {
  border-color: #e5cbbf;
  background: #fffcf9;
}

.btn-provider--gmail:hover {
  border-color: #7B2329;
  background: #fff8f6;
}

.provider-badge {
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 12px;
  flex-shrink: 0;
}

.provider-badge--gmail {
  background: #fbeee9;
  color: #c93b2b;
}

.provider-badge--default {
  background: #efe9e2;
  color: #5a3e35;
}

.provider-info {
  display: flex;
  flex-direction: column;
  flex-grow: 1;
}

.provider-info strong {
  font-size: 0.88rem;
  font-weight: 700;
  color: #5a3e35;
  line-height: 1.25;
}

.provider-info small {
  font-size: 0.73rem;
  color: #8c7a70;
  line-height: 1.35;
  margin-top: 0.15rem;
}

.provider-arrow {
  color: #a49187;
  flex-shrink: 0;
  transition: transform 0.15s ease, color 0.15s ease;
}

.btn-provider:hover .provider-arrow {
  color: #5a3e35;
  transform: translate(1px, -1px);
}

.mailto-secondary-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.6rem;
  width: 100%;
  margin-bottom: 1.25rem;
}

.btn-subtle-action {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.25rem 0.5rem;
  border: none;
  background: transparent;
  color: #8c7a70;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  border-radius: 6px;
  transition: color 0.15s ease, background-color 0.15s ease;
}

.btn-subtle-action:hover {
  color: #5a3e35;
  background: #f4ecdf;
}

.subtle-divider {
  color: #cfbeaf;
  font-size: 0.75rem;
}

.text-success {
  color: #2e734c;
}

.mailto-modal-actions {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 100%;
}

.btn-modal-dismiss {
  width: 100%;
  min-height: 2.85rem;
  padding: 0.65rem 1.35rem;
  border-radius: 999px;
  border: 1px solid #d8c7bc;
  background: #ffffff;
  color: #684e45;
  font-size: 0.86rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.btn-modal-dismiss:hover {
  background: #f5eee6;
  border-color: #cbbaa8;
}

.mailto-modal-fade-enter-active,
.mailto-modal-fade-leave-active {
  transition: opacity 0.2s ease;
}

.mailto-modal-fade-enter-active .mailto-modal-dialog,
.mailto-modal-fade-leave-active .mailto-modal-dialog {
  transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease;
}

.mailto-modal-fade-enter-from,
.mailto-modal-fade-leave-to {
  opacity: 0;
}

.mailto-modal-fade-enter-from .mailto-modal-dialog,
.mailto-modal-fade-leave-to .mailto-modal-dialog {
  opacity: 0;
  transform: scale(0.96) translateY(0.5rem);
}

@media (max-width: 640px) {
  .mailto-modal-dialog {
    padding: 1.85rem 1.35rem 1.5rem;
  }

  .btn-modal-dismiss {
    width: 100%;
    min-height: 3rem;
  }
}
</style>
