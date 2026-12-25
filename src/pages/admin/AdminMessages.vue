<template>
  <div class="messages-page">
    <div class="messages-toolbar">
      <div>
        <p class="toolbar-eyebrow">Inbox</p>
        <h1>Messages</h1>
      </div>
      <label class="search-box">
        <Search :size="16" aria-hidden="true" />
        <span class="sr-only">Search messages</span>
        <input v-model="search" type="search" placeholder="Search messages" />
      </label>
    </div>

    <div class="messages-workspace">
      <div class="messages-list-panel">
        <ProductSkeleton v-if="isLoading && !messages.length" class="messages-skeleton" variant="list" :count="4" label="Loading messages" />
        <ProductEmptyState v-else-if="errorMessage && !messages.length" compact title="Messages could not be loaded" :description="errorMessage" eyebrow="Connection issue" :icon="CircleAlert" tone="error">
          <button type="button" @click="void loadMessages()">Retry</button>
        </ProductEmptyState>
        <ProductEmptyState
          v-else-if="filteredMessages.length === 0"
          compact
          :title="trimmedSearch ? 'No matching messages' : 'No messages yet'"
          :description="trimmedSearch ? `No inbox item matches “${trimmedSearch}”. Try a different search.` : 'New portfolio messages will appear here when they arrive.'"
          :eyebrow="trimmedSearch ? 'Search results' : 'Inbox'"
          :icon="trimmedSearch ? SearchX : Inbox"
        >
          <button type="button" @click="trimmedSearch ? clearSearch() : void loadMessages()">{{ trimmedSearch ? 'Clear search' : 'Refresh inbox' }}</button>
        </ProductEmptyState>
        <div v-else class="messages-list" :class="{ 'is-refreshing': isLoading }" :aria-busy="isLoading">
          <article
            v-for="msg in filteredMessages"
            :key="msg.id"
            class="message-row"
            :class="{ 'message-row--selected': selectedMessageId === msg.id, 'message-row--unread': !msg.read_at }"
            @click="selectMessage(msg.id)"
          >
            <button type="button" class="message-open" :aria-label="`Open message from ${msg.name}`" @click.stop="selectMessage(msg.id)">
              <span class="message-avatar" aria-hidden="true">{{ initials(msg.name) }}</span>
              <span class="message-content">
                <span class="message-header-row">
                  <HighlightedText class="message-sender" :class="{ 'message-sender--unread': !msg.read_at }" :text="msg.name" :query="search" />
                  <span class="message-timestamp">{{ relativeTime(msg.created_at) }}</span>
                </span>
                <span class="message-status-row">
                  <span v-if="!msg.read_at" class="new-badge">NEW</span>
                  <HighlightedText v-if="msg.email" class="message-email" :text="msg.email" :query="search" />
                </span>
                <HighlightedText class="message-preview" :text="msg.message" :query="search" />
                <span v-if="!msg.is_saved" class="message-meta">
                  <span class="message-badge">Expires in {{ expiresIn(msg.expires_at) }}</span>
                </span>
              </span>
            </button>
            <div class="message-actions">
              <button type="button" class="message-save-btn" :class="{ 'message-save-btn--active': msg.is_saved }" :disabled="isMessageBusy(msg.id)" :aria-busy="isMessageBusy(msg.id)" :aria-label="msg.is_saved ? 'Unsave message' : 'Save message'" @click.stop="toggleSaved(msg)">
                <Heart :size="17" :fill="msg.is_saved ? 'currentColor' : 'none'" />
              </button>
              <button type="button" class="message-delete-btn" :disabled="isMessageBusy(msg.id)" :aria-busy="isMessageBusy(msg.id)" aria-label="Delete message" @click.stop="void requestDelete(msg)">
                <Trash2 :size="15" />
              </button>
            </div>
          </article>
        </div>
      </div>

      <div class="messages-detail-panel">
        <div v-if="selectedMessage" class="message-detail">
          <div class="detail-header">
            <div class="detail-header-main">
              <div class="detail-sender-identity">
                <span class="detail-avatar" aria-hidden="true">{{ initials(selectedMessage.name) }}</span>
                <div class="detail-sender-meta">
                  <div class="detail-sender-line">
                    <h2 class="detail-sender-name">
                      <HighlightedText :text="selectedMessage.name" :query="search" />
                    </h2>
                    <span v-if="!selectedMessage.read_at" class="new-badge">NEW</span>
                    <span v-else class="detail-status" :class="{ 'detail-status--saved': selectedMessage.is_saved }">
                      {{ selectedMessage.is_saved ? 'Saved' : `Expires in ${expiresIn(selectedMessage.expires_at)}` }}
                    </span>
                  </div>
                  <p v-if="selectedMessage.email" class="detail-sender-email">
                    <HighlightedText :text="selectedMessage.email" :query="search" />
                  </p>
                </div>
              </div>
              <button
                type="button"
                class="detail-save"
                :class="{ 'detail-save--active': selectedMessage.is_saved }"
                :disabled="isMessageBusy(selectedMessage.id)"
                :aria-busy="isMessageBusy(selectedMessage.id)"
                @click="toggleSaved(selectedMessage)"
              >
                <Heart :size="15" :fill="selectedMessage.is_saved ? 'currentColor' : 'none'" aria-hidden="true" />
                <span>{{ selectedMessage.is_saved ? 'Unsave' : 'Save' }}</span>
              </button>
            </div>
          </div>
          <div class="detail-field detail-field--message">
            <label class="detail-label">Message</label>
            <div class="detail-message-scroll">
              <p class="detail-message"><HighlightedText :text="selectedMessage.message" :query="search" /></p>
            </div>
          </div>
          <div class="detail-footer">
            <span class="detail-footnote">Received {{ relativeTime(selectedMessage.created_at) }}</span>
            <time class="detail-timestamp" :datetime="selectedMessage.created_at">{{ fullTimestamp(selectedMessage.created_at) }}</time>
          </div>
        </div>
        <ProductEmptyState v-else compact title="Select a message" description="Choose a message from the inbox to read its complete content." eyebrow="Message details" :icon="MailOpen" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { CircleAlert, Heart, Inbox, MailOpen, Search, SearchX, Trash2 } from 'lucide-vue-next'
import HighlightedText from '../../components/HighlightedText.vue'
import ProductEmptyState from '../../components/ProductEmptyState.vue'
import ProductSkeleton from '../../components/ProductSkeleton.vue'
import { productFeedback } from '../../composables/useProductFeedback'
import { filterMessages, messageRepository, type MessageRecord } from '../../repositories/messageRepository'

const messages = ref<MessageRecord[]>([])
const selectedMessageId = ref<string | null>(null)
const search = ref('')
const isLoading = ref(false)
const errorMessage = ref('')
const pendingMessageIds = ref<Record<string, boolean>>({})
let requestSequence = 0

function isMessageBusy(id: string): boolean {
  return Boolean(pendingMessageIds.value[id])
}

function setMessageBusy(id: string, busy: boolean): void {
  const next = { ...pendingMessageIds.value }
  if (busy) next[id] = true
  else delete next[id]
  pendingMessageIds.value = next
}

const trimmedSearch = computed(() => search.value.trim())
const filteredMessages = computed(() => filterMessages(messages.value, search.value))
const selectedMessage = computed(() => messages.value.find((message) => message.id === selectedMessageId.value) ?? null)

function relativeTime(value: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000)
  if (seconds < 60) return 'Baru saja'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} menit lalu`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} jam lalu`
  if (seconds < 172800) return 'Kemarin'
  if (seconds < 604800) return `${Math.floor(seconds / 86400)} hari lalu`
  if (seconds < 2_592_000) return `${Math.floor(seconds / 604800)} minggu lalu`
  if (seconds < 31_536_000) return `${Math.floor(seconds / 2_592_000)} bulan lalu`
  return `${Math.floor(seconds / 31_536_000)} tahun lalu`
}

function fullTimestamp(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(parsed)
}

function expiresIn(value: string | null): string {
  if (!value) return 'never'
  const days = Math.max(0, Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000))
  return `${days} day${days === 1 ? '' : 's'}`
}

function initials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?'
}

async function loadMessages() {
  const sequence = ++requestSequence
  isLoading.value = true
  errorMessage.value = ''
  try {
    const nextMessages = await messageRepository.list()
    if (sequence !== requestSequence) return
    messages.value = nextMessages
    if (selectedMessageId.value && !messages.value.some((message) => message.id === selectedMessageId.value)) selectedMessageId.value = null
  } catch (error) {
    if (sequence !== requestSequence) return
    errorMessage.value = error instanceof Error ? error.message : 'Messages could not be loaded.'
    productFeedback.error('Messages unavailable', errorMessage.value)
  } finally {
    if (sequence === requestSequence) isLoading.value = false
  }
}

async function selectMessage(id: string) {
  selectedMessageId.value = id
  const message = messages.value.find((candidate) => candidate.id === id)
  if (!message || message.read_at) return
  try {
    const updated = await messageRepository.markRead(id)
    const index = messages.value.findIndex((candidate) => candidate.id === id)
    if (index >= 0) messages.value[index] = updated
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'Read state could not be saved.'
    productFeedback.warning('Read state not saved', errorMessage.value)
  }
}

async function toggleSaved(message: MessageRecord) {
  if (isMessageBusy(message.id)) return
  setMessageBusy(message.id, true)
  try {
    const updated = await messageRepository.setSaved(message.id, !message.is_saved)
    const index = messages.value.findIndex((candidate) => candidate.id === message.id)
    if (index >= 0) messages.value[index] = updated
    productFeedback.success(updated.is_saved ? 'Message saved' : 'Message unsaved', updated.is_saved ? 'Saved messages do not expire.' : 'The normal expiration policy applies again.')
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'Message could not be updated.'
    productFeedback.error('Message update failed', errorMessage.value)
  } finally {
    setMessageBusy(message.id, false)
  }
}

async function requestDelete(message: MessageRecord): Promise<void> {
  if (isMessageBusy(message.id)) return
  const warningMessage = message.is_saved
    ? `Pesan dari "${message.name}" ditandai sebagai favorit (love). Tetap hapus permanen dari database?`
    : `Hapus pesan dari "${message.name}" secara permanen dari database?`

  const accepted = await productFeedback.confirm({
    title: 'Hapus Pesan',
    message: warningMessage,
    confirmLabel: 'Ya',
    cancelLabel: 'Tidak',
    tone: 'danger'
  })
  if (!accepted || isMessageBusy(message.id)) return
  setMessageBusy(message.id, true)
  try {
    await messageRepository.delete(message.id)
    messages.value = messages.value.filter((candidate) => candidate.id !== message.id)
    if (selectedMessageId.value === message.id) selectedMessageId.value = null
    productFeedback.success('Pesan berhasil dihapus')
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'Message could not be deleted.'
    productFeedback.error('Gagal menghapus pesan', errorMessage.value)
  } finally {
    setMessageBusy(message.id, false)
  }
}

function clearSearch(): void {
  search.value = ''
}

onMounted(() => void loadMessages())
onBeforeUnmount(() => {
  requestSequence += 1
})
</script>

<style scoped>
.messages-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #f6f4e8;
  color: #5a3e35;
  font-family: Inter, system-ui, sans-serif;
  overflow: hidden;
}
.messages-toolbar { display: flex; align-items: end; justify-content: space-between; gap: 1.5rem; padding: 0 0 1rem; flex-shrink: 0; }
.toolbar-eyebrow { margin: 0 0 .25rem; color: #b8746f; font-size: .7rem; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; }
.messages-toolbar h1 { margin: 0; font-family: Georgia, serif; font-size: 2rem; font-weight: 500; }
.search-box {
  display: flex;
  align-items: center;
  gap: .6rem;
  width: min(32rem, 100%);
  min-width: 20rem;
  padding: .65rem .85rem;
  border: 1px solid #e8ded0;
  border-radius: .75rem;
  color: #a08b7c;
  background: #fffdf9;
  box-shadow: 0 2px 8px rgba(90, 62, 53, 0.04);
  transition: border-color .18s ease, box-shadow .18s ease;
}
.search-box:focus-within {
  border-color: #b8746f;
  box-shadow: 0 0 0 3px rgba(184, 116, 111, 0.15);
}
.search-box input { min-width: 0; width: 100%; border: 0; outline: 0; color: #5a3e35; background: transparent; font: inherit; font-size: .82rem; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }
.messages-workspace { display: flex; flex: 1 1 auto; min-height: 0; overflow: hidden; border-top: 1px solid #e8ded0; }
.messages-list-panel { width: 40%; min-width: 320px; max-width: 460px; overflow: hidden; border-right: 1px solid #e8ded0; }
.messages-list { height: 100%; overflow-y: auto; padding: .8rem 1rem; display: flex; flex-direction: column; gap: .45rem; transition: opacity .16s ease; }
.messages-list.is-refreshing { opacity: .68; }
.messages-skeleton { padding: .8rem 1rem; }
.message-row { display: flex; align-items: flex-start; gap:.15rem; padding:0; overflow:hidden; border: 1px solid #ede9dd; border-radius: .85rem; background: #faf9f5; transition: border-color .18s ease, background .18s ease, transform .18s ease, box-shadow .18s ease; }
.message-open { min-width:0;flex:1;display:flex;align-items:flex-start;gap:.7rem;padding:.8rem;border:0;color:inherit;background:transparent;text-align:left;cursor:pointer; }
.message-row:hover, .message-row--selected { border-color: #e4b5a6; background: #fff5eb; transform: translateY(-1px); }
.message-row--unread { border-color: #e8b6b2; background: #fffdf7; box-shadow: inset 3px 0 #c6787f; }
.message-row--unread .message-sender { font-weight: 800; }
.message-avatar { flex: 0 0 2.55rem; width: 2.55rem; height: 2.55rem; display: grid; place-items: center; border-radius: 50%; color: #fff; background: linear-gradient(135deg, #b9646e, #d98788); font-size: .75rem; font-weight: 800; letter-spacing: .03em; }
.message-content { min-width: 0; flex: 1; }
.message-header-row { display: flex; align-items: baseline; justify-content: space-between; gap: .5rem; }
.message-sender { overflow: hidden; color: #5a3e35; font-size: .86rem; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
.message-timestamp { color: #9a8b73; font-size: .68rem; white-space: nowrap; }
.message-status-row { min-height: 1.1rem; display: flex; align-items: center; gap: .4rem; margin-top: .18rem; }
.message-email { overflow: hidden; color: #b0988e; font-size: .68rem; text-overflow: ellipsis; white-space: nowrap; }
.message-preview { display: block; overflow: hidden; margin-top: .25rem; color: #7b5f3b; font-size: .76rem; line-height: 1.45; text-overflow: ellipsis; white-space: nowrap; }
.message-meta { display:block;margin-top: .5rem; }
.new-badge { display: inline-flex; align-items: center; padding: .2rem .42rem; border-radius: 999px; color: #a34e5d; background: #f5dce0; font-size: .6rem; font-weight: 850; letter-spacing: .06em; }
.message-badge, .detail-status { display: inline-flex; align-items: center; gap: .25rem; padding: .22rem .45rem; border-radius: 999px; color: #9a795e; background: #f3eadb; font-size: .65rem; font-weight: 700; }
.message-badge--saved, .detail-status--saved { color: #a34e5d; background: #f5dce0; }
.message-actions { display: flex; align-items: center; gap: .15rem; padding:.6rem .45rem .6rem 0; }
.message-save-btn, .message-delete-btn, .detail-save { display: grid; place-items: center; border: 0; border-radius: .5rem; color: #b8a88a; background: transparent; cursor: pointer; transition: color .18s ease, background .18s ease, transform .18s ease; }
.message-save-btn, .message-delete-btn { width: 2rem; height: 2rem; }
.message-save-btn:hover, .message-save-btn--active { color: #c05c70; background: transparent; transform: scale(1.08); }
.message-delete-btn:hover { color: #b44e2a; background: #ffeeec; transform: scale(1.05); }
.messages-detail-panel {
  min-width: 0;
  flex: 1;
  height: 100%;
  overflow: hidden;
  background: #f6f4e8;
  padding: 1.25rem 1.5rem;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}
.messages-detail-panel :deep(.product-empty-state) {
  flex: 1;
  height: 100%;
}
.message-detail {
  width: 100%;
  height: 100%;
  max-height: 100%;
  padding: 1.75rem 2rem;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  background: #ffffff;
  border: 1px solid #ead8ce;
  border-radius: 1.25rem;
  box-shadow: 0 4px 24px rgba(90, 62, 53, 0.05);
  overflow: hidden;
  box-sizing: border-box;
}
.detail-header {
  display: flex;
  flex-direction: column;
  padding-bottom: 1.15rem;
  border-bottom: 1px solid #ead8ce;
  flex-shrink: 0;
}
.detail-header-main {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}
.detail-sender-identity {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  min-width: 0;
  flex: 1;
}
.detail-avatar {
  flex: 0 0 2.75rem;
  width: 2.75rem;
  height: 2.75rem;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: #fff;
  background: linear-gradient(135deg, #8d363a, #b85b69);
  font-size: 0.8rem;
  font-weight: 800;
  letter-spacing: 0.03em;
}
.detail-sender-meta {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.22rem;
}
.detail-sender-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.detail-sender-name {
  margin: 0;
  color: #49362f;
  font-family: Georgia, serif;
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.25;
  word-break: break-word;
}
.detail-sender-email {
  margin: 0;
  color: #7b5f3b;
  font-size: 0.82rem;
  word-break: break-word;
}
.detail-save {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  gap: .38rem;
  min-height: 2.35rem;
  padding: .42rem .75rem;
  border: 1px solid transparent;
  border-radius: 999px;
  color: #7b665c;
  background: transparent;
  font: inherit;
  font-size: .78rem;
  font-weight: 700;
}
.detail-save:hover {
  color: #8d363a;
  background: transparent;
  border-color: transparent;
  transform: translateY(-1px);
}
.detail-save--active,
.detail-save--active:hover {
  color: #8d363a;
  background: #f9e2e5;
  border-color: #dfafb5;
}
.detail-field { display: flex; flex-direction: column; gap: .35rem; }
.detail-label { color: #9a8b73; font-size: .68rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.detail-message { color: #5a3e35; font-size: .95rem; line-height: 1.7; }
.detail-field--message {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: .4rem;
}
.detail-message-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: .6rem;
}
.detail-message-scroll::-webkit-scrollbar {
  width: 6px;
}
.detail-message-scroll::-webkit-scrollbar-track {
  background: transparent;
}
.detail-message-scroll::-webkit-scrollbar-thumb {
  background: #e6dacd;
  border-radius: 999px;
}
.detail-message-scroll::-webkit-scrollbar-thumb:hover {
  background: #cbb9a9;
}
.detail-message { margin: 0; white-space: pre-wrap; word-break: break-word; }
.detail-footer {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .5rem 1rem;
  flex-wrap: wrap;
  padding-top: .85rem;
  border-top: 1px solid #f0e6dc;
}
.detail-footnote,
.detail-timestamp {
  color: #8c776b;
  font-size: .74rem;
}
.detail-timestamp {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.messages-empty, .detail-empty { height: 100%; display: grid; place-items: center; align-content: center; gap: .45rem; padding: 2rem; color: #b8a88a; font-size: .9rem; text-align: center; }
mark { padding: 0 .08em; border-radius: .18em; color: #7b3f48; background: #f4d29a; }
@media (max-width: 1024px) {
  .messages-workspace { height: auto; min-height: calc(100vh - 132px); flex-direction: column; }
  .messages-list-panel { width: 100%; max-width: none; min-width: 0; max-height: 45vh; border-right: 0; border-bottom: 1px solid #e8ded0; }
  .messages-detail-panel { min-height: 50vh; height: 55vh; padding: 1rem; }
  .message-detail { padding: 1.25rem 1.5rem; }
}
@media (max-width: 600px) {
  .messages-toolbar { align-items: stretch; flex-direction: column; padding: 1.25rem 1rem .8rem; }
  .search-box { min-width: 0; }
  .message-row { gap: .6rem; }
  .message-avatar { flex-basis: 2.55rem; }
  .message-timestamp { font-size: .65rem; }
  .messages-detail-panel { padding: .75rem; }
  .message-detail { padding: 1rem; border-radius: 1rem; }
}
</style>
