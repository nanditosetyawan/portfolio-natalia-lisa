<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { Check, Search } from 'lucide-vue-next'
import type { LibraryFontOption } from '../../../editor/inspectorPresentation'

const props = defineProps<{
  open: boolean
  fonts: LibraryFontOption[]
  currentValue?: string
}>()

const emit = defineEmits<{
  close: []
  apply: [fontValue: string]
}>()

const windowEl = ref<HTMLElement | null>(null)
const search = ref('')
const selectedId = ref<string | null>(null)
const isDragging = ref(false)
const isResizing = ref(false)

const MARGIN = 12
const MIN_WIDTH = 360
const MIN_HEIGHT = 320

const box = reactive({ x: 180, y: 72, width: 780, height: 540 })

type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
let activePointer:
  | { kind: 'drag'; startX: number; startY: number; origX: number; origY: number }
  | { kind: 'resize'; edge: ResizeEdge; startX: number; startY: number; origX: number; origY: number; origW: number; origH: number }
  | null = null

const filteredFonts = computed(() => {
  const query = search.value.trim().toLowerCase()
  if (!query) return props.fonts
  return props.fonts.filter((font) => font.label.toLowerCase().includes(query))
})

const selectedFont = computed(() => props.fonts.find((font) => font.id === selectedId.value) ?? null)

const windowStyle = computed(() => ({
  left: `${Math.round(box.x)}px`,
  top: `${Math.round(box.y)}px`,
  width: `${Math.round(box.width)}px`,
  height: `${Math.round(box.height)}px`
}))

function clampBox(): void {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const maxW = Math.max(280, vw - MARGIN * 2)
  const maxH = Math.max(260, vh - MARGIN * 2)
  box.width = Math.min(maxW, Math.max(Math.min(MIN_WIDTH, maxW), box.width))
  box.height = Math.min(maxH, Math.max(Math.min(MIN_HEIGHT, maxH), box.height))
  box.x = Math.min(Math.max(MARGIN, vw - box.width - MARGIN), Math.max(MARGIN, box.x))
  box.y = Math.min(Math.max(MARGIN, vh - box.height - MARGIN), Math.max(MARGIN, box.y))
}

function centerWindow(): void {
  const vw = window.innerWidth
  const vh = window.innerHeight
  box.width = Math.min(780, Math.max(MIN_WIDTH, vw - 48))
  box.height = Math.min(540, Math.max(MIN_HEIGHT, vh - 64))
  box.x = Math.round((vw - box.width) / 2)
  box.y = Math.round((vh - box.height) / 2)
  clampBox()
}

function startDrag(event: PointerEvent): void {
  if (event.button !== 0) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, input, label')) return
  event.preventDefault()
  isDragging.value = true
  activePointer = { kind: 'drag', startX: event.clientX, startY: event.clientY, origX: box.x, origY: box.y }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopPointerInteraction)
}

function startResize(edge: ResizeEdge, event: PointerEvent): void {
  if (event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  isResizing.value = true
  activePointer = {
    kind: 'resize',
    edge,
    startX: event.clientX,
    startY: event.clientY,
    origX: box.x,
    origY: box.y,
    origW: box.width,
    origH: box.height
  }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopPointerInteraction)
}

function onPointerMove(event: PointerEvent): void {
  if (!activePointer) return
  const vw = window.innerWidth
  const vh = window.innerHeight
  const dx = event.clientX - activePointer.startX
  const dy = event.clientY - activePointer.startY

  if (activePointer.kind === 'drag') {
    box.x = Math.min(vw - box.width - MARGIN, Math.max(MARGIN, activePointer.origX + dx))
    box.y = Math.min(vh - box.height - MARGIN, Math.max(MARGIN, activePointer.origY + dy))
    return
  }

  const { edge, origX, origY, origW, origH } = activePointer
  const minW = Math.min(MIN_WIDTH, vw - MARGIN * 2)
  const minH = Math.min(MIN_HEIGHT, vh - MARGIN * 2)
  let nextX = origX
  let nextY = origY
  let nextW = origW
  let nextH = origH

  if (edge.includes('e')) {
    nextW = Math.min(vw - origX - MARGIN, Math.max(minW, origW + dx))
  }
  if (edge.includes('s')) {
    nextH = Math.min(vh - origY - MARGIN, Math.max(minH, origH + dy))
  }
  if (edge.includes('w')) {
    const right = origX + origW
    nextW = Math.min(right - MARGIN, Math.max(minW, origW - dx))
    nextX = right - nextW
  }
  if (edge.includes('n')) {
    const bottom = origY + origH
    nextH = Math.min(bottom - MARGIN, Math.max(minH, origH - dy))
    nextY = bottom - nextH
  }

  box.x = nextX
  box.y = nextY
  box.width = nextW
  box.height = nextH
}

function stopPointerInteraction(): void {
  activePointer = null
  isDragging.value = false
  isResizing.value = false
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', stopPointerInteraction)
}

function handleViewportResize(): void {
  if (!props.open) return
  clampBox()
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}

function confirmSelection(): void {
  if (!selectedFont.value) return
  emit('apply', selectedFont.value.value)
}

function applyCard(font: LibraryFontOption): void {
  selectedId.value = font.id
  emit('apply', font.value)
}

function previewFontSize(font: LibraryFontOption): string {
  if (font.id === 'press-start-2p') return '1rem'
  if (font.id === 'great-vibes') return '1.92rem'
  if (font.id === 'nanum-pen-script') return '2.02rem'
  if (font.id === 'jetbrains-mono') return '1.48rem'
  if (font.id === 'permanent-marker') return '1.58rem'
  if (font.id === 'bangers') return '1.78rem'
  return '1.76rem'
}

watch(() => props.open, async (open) => {
  if (!open) {
    stopPointerInteraction()
    window.removeEventListener('resize', handleViewportResize)
    return
  }
  search.value = ''
  const current = (props.currentValue ?? '').trim().toLowerCase()
  const matched = props.fonts.find((font) => (
    font.value.toLowerCase() === current
    || current.startsWith(`'${font.label.toLowerCase()}'`)
    || current.startsWith(font.label.toLowerCase())
  ))
  selectedId.value = matched?.id ?? null
  centerWindow()
  window.addEventListener('resize', handleViewportResize, { passive: true })
  await nextTick()
  windowEl.value?.focus()
})

onBeforeUnmount(() => {
  stopPointerInteraction()
  window.removeEventListener('resize', handleViewportResize)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="font-window-layer" @keydown="handleKeydown">
      <section
        ref="windowEl"
        class="font-window"
        :class="{ 'is-dragging': isDragging, 'is-resizing': isResizing }"
        :style="windowStyle"
        role="dialog"
        aria-modal="false"
        aria-labelledby="font-library-window-title"
        tabindex="-1"
        data-font-library-window="true"
      >
        <!-- 8-direction OS-style window resize handles -->
        <div class="resize-handle resize-n" @pointerdown="startResize('n', $event)" />
        <div class="resize-handle resize-s" @pointerdown="startResize('s', $event)" />
        <div class="resize-handle resize-e" @pointerdown="startResize('e', $event)" />
        <div class="resize-handle resize-w" @pointerdown="startResize('w', $event)" />
        <div class="resize-handle resize-ne" @pointerdown="startResize('ne', $event)" />
        <div class="resize-handle resize-nw" @pointerdown="startResize('nw', $event)" />
        <div class="resize-handle resize-se" data-font-window-resize="se" @pointerdown="startResize('se', $event)" />
        <div class="resize-handle resize-sw" @pointerdown="startResize('sw', $event)" />

        <!-- Sculpted dark obsidian title bar (draggable, zero top-right X or Maximize buttons) -->
        <header
          class="font-window-header"
          data-font-window-drag="true"
          @pointerdown="startDrag"
          @dblclick="centerWindow"
        >
          <span class="header-drag-pill" aria-hidden="true" />
          <div class="header-main-row">
            <div class="header-identity">
              <h2 id="font-library-window-title">Font Library</h2>
              <span class="header-divider" aria-hidden="true" />
              <span class="font-count-note">{{ filteredFonts.length }} fonts</span>
            </div>

            <label class="font-search-field">
              <Search :size="14" aria-hidden="true" />
              <span class="sr-only">Cari font</span>
              <input
                v-model="search"
                type="search"
                placeholder="Cari font..."
                data-font-library-search="true"
              />
            </label>
          </div>
        </header>

        <!-- Clean cool-mist canvas with pure specimen cards -->
        <div class="font-window-body" data-font-library-grid="true">
          <div v-if="filteredFonts.length" class="font-card-grid">
            <button
              v-for="font in filteredFonts"
              :key="font.id"
              type="button"
              class="font-card"
              :class="{ 'is-selected': selectedId === font.id }"
              :aria-pressed="selectedId === font.id"
              :data-font-card-id="font.id"
              @click="selectedId = font.id"
              @dblclick="applyCard(font)"
            >
              <div class="font-card-preview" aria-hidden="true">
                <span :style="{ fontFamily: font.value, fontSize: previewFontSize(font) }">{{ font.sample }}</span>
              </div>

              <div class="font-card-meta">
                <strong class="font-card-name">{{ font.label }}</strong>
                <span class="font-card-radio" aria-hidden="true">
                  <Check v-if="selectedId === font.id" :size="12" :stroke-width="3.2" />
                </span>
              </div>
            </button>
          </div>

          <div v-else class="font-empty-state">
            <p v-if="search.trim()">Tidak ada font yang cocok dengan "{{ search.trim() }}".</p>
            <p v-else>Belum ada font tambahan di Font Library.</p>
            <button v-if="search.trim()" type="button" class="empty-reset-btn" @click="search = ''">
              Tampilkan semua font
            </button>
          </div>
        </div>

        <!-- Crisp white footer: live preview tile + equal-width Cancel (Crimson) & Add (Editorial Cobalt) -->
        <footer class="font-window-footer">
          <div class="font-selection-status">
            <template v-if="selectedFont">
              <span class="selection-sample" :style="{ fontFamily: selectedFont.value }" aria-hidden="true">Aa</span>
              <strong class="selection-name">{{ selectedFont.label }}</strong>
            </template>
            <span v-else class="selection-placeholder">Pilih font untuk diterapkan</span>
          </div>

          <div class="font-window-actions">
            <button
              type="button"
              class="btn-font-cancel"
              data-font-library-cancel="true"
              @click="emit('close')"
            >
              Cancel
            </button>
            <button
              type="button"
              class="btn-font-add"
              data-font-library-add="true"
              :disabled="!selectedFont"
              @click="confirmSelection"
            >
              Add
            </button>
          </div>
        </footer>

        <span class="corner-grip-mark" aria-hidden="true" />
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.font-window-layer {
  position: fixed;
  inset: 0;
  z-index: 2500;
  pointer-events: none;
}

.font-window {
  position: fixed;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  box-sizing: border-box;
  border: 1px solid rgba(52, 11, 15, 0.32);
  border-radius: 16px;
  background: transparent;
  color: #3b1216;
  box-shadow:
    0 28px 68px -12px rgba(42, 8, 12, 0.44),
    0 8px 22px -4px rgba(42, 8, 12, 0.24);
  pointer-events: auto;
  outline: none;
  overflow: hidden;
  user-select: none;
}

.font-window *,
.font-window *::before,
.font-window *::after {
  box-sizing: border-box;
}

.font-window.is-dragging,
.font-window.is-resizing {
  box-shadow:
    0 34px 76px -10px rgba(42, 8, 12, 0.52),
    0 0 0 2px rgba(107, 26, 34, 0.48);
}

/* Solid warm rosewood-cocoa title bar (100% opaque, lighter brown with subtle red warmth) */
.font-window-header {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.42rem;
  min-width: 0;
  padding: 0.48rem 1.05rem 0.82rem;
  background: linear-gradient(180deg, #844845 0%, #6e3937 100%);
  border-bottom: 1px solid rgba(255, 240, 224, 0.2);
  color: #fff9f2;
  cursor: grab;
  touch-action: none;
}

.font-window.is-dragging .font-window-header {
  cursor: grabbing;
}

.header-drag-pill {
  align-self: center;
  width: 40px;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 240, 190, 0.32);
  transition: background-color 0.16s ease, width 0.16s ease;
}

.font-window-header:hover .header-drag-pill {
  width: 52px;
  background: rgba(255, 240, 190, 0.58);
}

.font-window.is-dragging .header-drag-pill {
  width: 56px;
  background: rgba(255, 240, 190, 0.82);
}

.header-main-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.85rem;
  min-width: 0;
}

.header-identity {
  display: flex;
  align-items: baseline;
  gap: 0.62rem;
  min-width: 0;
  flex: 1 1 auto;
}

.header-identity h2 {
  margin: 0;
  font: 700 1.02rem/1.15 'Inter', system-ui, sans-serif;
  letter-spacing: -0.02em;
  color: #fff7f2;
  white-space: nowrap;
}

.header-divider {
  width: 1px;
  height: 12px;
  flex-shrink: 0;
  background: rgba(255, 232, 220, 0.28);
  align-self: center;
}

.font-count-note {
  font: 600 0.72rem/1 'Inter', system-ui, sans-serif;
  color: #ede0d4;
  white-space: nowrap;
  flex-shrink: 0;
}

.font-search-field {
  flex: 0 1 236px;
  min-width: 132px;
  display: flex;
  align-items: center;
  gap: 0.48rem;
  padding: 0.42rem 0.7rem;
  border: 1px solid rgba(255, 240, 224, 0.26);
  border-radius: 9px;
  background: rgba(38, 24, 17, 0.3);
  color: #ede0d4;
  cursor: text;
  transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}

.font-search-field:hover {
  border-color: rgba(255, 240, 190, 0.48);
  background: rgba(38, 24, 17, 0.38);
}

.font-search-field:focus-within {
  border-color: #f3c969;
  background: rgba(38, 24, 17, 0.44);
  box-shadow: 0 0 0 3px rgba(243, 201, 105, 0.28);
  color: #fff9f2;
}

.font-search-field input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: #fff9f2;
  font: 500 0.76rem/1.2 'Inter', system-ui, sans-serif;
  user-select: text;
}

.font-search-field input::placeholder {
  color: #e6d6c8;
}

/* Warm bone ivory canvas (putih kekuningan tulang) behind crisp white specimen cards */
.font-window-body {
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 1.05rem;
  background: #f6f2e4;
  box-shadow: inset 0 2px 8px rgba(52, 11, 15, 0.08);
}

.font-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(164px, 1fr));
  gap: 0.9rem;
}

/* Crisp pure-white specimen cards lifted cleanly off warm bone ivory */
.font-card {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 0;
  border: 2px solid #dfd7c4;
  border-radius: 13px;
  background: #ffffff;
  color: #3b1216;
  text-align: left;
  overflow: hidden;
  cursor: pointer;
  box-shadow:
    0 2px 6px rgba(52, 11, 15, 0.06),
    0 10px 20px -14px rgba(52, 11, 15, 0.18);
  transition:
    transform 0.16s ease,
    border-color 0.16s ease,
    background-color 0.16s ease,
    box-shadow 0.16s ease;
}

.font-card:hover {
  transform: translateY(-2px);
  border-color: #9e424a;
  box-shadow:
    0 0 0 2px rgba(107, 26, 34, 0.14),
    0 12px 24px -12px rgba(52, 11, 15, 0.22);
}

.font-card:hover .font-card-preview {
  background: #fffdf6;
}

.font-card:active {
  transform: translateY(0);
}

/* Bold, unmistakable full-card Warm Espresso + Champagne selection highlight */
.font-card.is-selected {
  transform: translateY(-2px);
  border-color: #6e3937;
  box-shadow:
    0 0 0 3px rgba(110, 57, 55, 0.24),
    0 14px 28px -8px rgba(56, 26, 24, 0.28);
}

.font-card:focus-visible,
.btn-font-cancel:focus-visible,
.btn-font-add:focus-visible,
.empty-reset-btn:focus-visible {
  outline: 2.5px solid #f3c969;
  outline-offset: 2px;
}

/* Generous preview box with inner padding so script swashes & slanted display strokes never clip */
.font-card-preview {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 98px;
  padding: 0.45rem 0.5rem;
  background: #ffffff;
  color: #3b1216;
  text-align: center;
  transition: background-color 0.16s ease, color 0.16s ease;
}

.font-card.is-selected .font-card-preview {
  background: #fff4d4;
  color: #3f2a1f;
}

.font-card-preview span {
  display: inline-block;
  padding: 0.32rem 0.72rem;
  line-height: 1.38;
  white-space: nowrap;
}

/* Crisp warm bone nameplate -> bold Deep Burgundy with warm champagne text when selected */
.font-card-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.66rem 0.78rem;
  background: #faf7ef;
  border-top: 1px solid #eae2d2;
  transition: background-color 0.16s ease, border-color 0.16s ease;
}

.font-card.is-selected .font-card-meta {
  background: #6e3937;
  border-top-color: #6e3937;
}

.font-card-name {
  min-width: 0;
  font: 700 0.8rem/1.2 'Inter', system-ui, sans-serif;
  color: #3b1216;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.font-card.is-selected .font-card-name {
  color: #fff7e6;
}

.font-card-radio {
  display: grid;
  place-items: center;
  width: 21px;
  height: 21px;
  flex-shrink: 0;
  border-radius: 999px;
  border: 1.5px solid #cec2ae;
  background: #ffffff;
  color: #340b0f;
  transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.15s ease;
}

.font-card:hover .font-card-radio {
  border-color: #9e424a;
}

.font-card.is-selected .font-card-radio {
  border-color: #f3c969;
  background: #f3c969;
  color: #340b0f;
  transform: scale(1.06);
}

.font-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.7rem;
  min-height: 200px;
  padding: 1.5rem;
  border: 1.5px dashed #cfc4ae;
  border-radius: 12px;
  background: #fffdf7;
  text-align: center;
}

.font-empty-state p {
  margin: 0;
  font-size: 0.82rem;
  font-weight: 600;
  color: #5c181e;
}

.empty-reset-btn {
  padding: 0.48rem 0.95rem;
  border: 1.5px solid #6b1a22;
  border-radius: 8px;
  background: #6b1a22;
  color: #fff7e6;
  font: 700 0.74rem/1 'Inter', system-ui, sans-serif;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.empty-reset-btn:hover {
  background: #430f14;
  border-color: #430f14;
}

/* Lighter, semi-translucent warm rosewood-cocoa footer */
.font-window-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  min-width: 0;
  padding: 0.82rem 1.05rem;
  background: rgba(124, 67, 64, 0.76);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border-top: 1px solid rgba(255, 244, 230, 0.22);
}

.font-selection-status {
  display: flex;
  align-items: center;
  gap: 0.62rem;
  min-width: 0;
  flex: 1 1 140px;
}

.selection-sample {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border-radius: 9px;
  background: #fff8e6;
  color: #5c181e;
  font-size: 1rem;
  box-shadow: 0 2px 8px rgba(32, 6, 9, 0.22);
}

.selection-name {
  font-size: 0.82rem;
  color: #ffffff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.selection-placeholder {
  font-size: 0.72rem;
  font-weight: 600;
  color: #fff2eb;
}

.font-window-actions {
  display: grid;
  grid-template-columns: repeat(2, 118px);
  gap: 0.55rem;
  margin-left: auto;
  flex-shrink: 0;
}

.btn-font-cancel,
.btn-font-add {
  width: 100%;
  min-height: 38px;
  padding: 0.55rem 0.75rem;
  border: 0;
  border-radius: 9px;
  font: 700 0.8rem/1 'Inter', system-ui, sans-serif;
  letter-spacing: 0.01em;
  cursor: pointer;
  transition: background-color 0.15s ease, transform 0.12s ease, box-shadow 0.15s ease;
}

.btn-font-cancel {
  background: #d92d36;
  color: #ffffff;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.18),
    0 2px 8px -1px rgba(24, 4, 6, 0.36);
}

.btn-font-cancel:hover {
  background: #ba2028;
  box-shadow: 0 4px 12px -2px rgba(24, 4, 6, 0.44);
}

.btn-font-cancel:active {
  background: #9e1920;
  transform: translateY(1px);
}

.btn-font-add {
  background: #f3c969;
  color: #380d11;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.36),
    0 2px 10px -1px rgba(24, 4, 6, 0.38);
}

.btn-font-add:hover:not(:disabled) {
  background: #e8b952;
  box-shadow: 0 4px 14px -2px rgba(24, 4, 6, 0.46);
}

.btn-font-add:active:not(:disabled) {
  background: #dba73d;
  transform: translateY(1px);
}

.btn-font-add:disabled {
  background: rgba(46, 31, 23, 0.44);
  color: #f3e8df;
  box-shadow: none;
  cursor: not-allowed;
}

/* 8-direction window resize edges */
.resize-handle {
  position: absolute;
  z-index: 6;
  touch-action: none;
}

.resize-n { top: 0; left: 10px; right: 10px; height: 6px; cursor: ns-resize; }
.resize-s { bottom: 0; left: 10px; right: 10px; height: 6px; cursor: ns-resize; }
.resize-e { top: 10px; bottom: 10px; right: 0; width: 6px; cursor: ew-resize; }
.resize-w { top: 10px; bottom: 10px; left: 0; width: 6px; cursor: ew-resize; }
.resize-ne { top: 0; right: 0; width: 12px; height: 12px; cursor: nesw-resize; }
.resize-nw { top: 0; left: 0; width: 12px; height: 12px; cursor: nwse-resize; }
.resize-se { bottom: 0; right: 0; width: 16px; height: 16px; cursor: nwse-resize; }
.resize-sw { bottom: 0; left: 0; width: 12px; height: 12px; cursor: nesw-resize; }

.corner-grip-mark {
  position: absolute;
  right: 4px;
  bottom: 4px;
  width: 10px;
  height: 10px;
  pointer-events: none;
  background:
    linear-gradient(135deg, transparent 45%, #d6a4a9 45%, #d6a4a9 55%, transparent 55%),
    linear-gradient(135deg, transparent 72%, #d6a4a9 72%, #d6a4a9 82%, transparent 82%);
  opacity: 0.78;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (prefers-reduced-motion: reduce) {
  .header-drag-pill,
  .font-card,
  .font-card-preview,
  .font-card-meta,
  .font-card-radio,
  .btn-font-cancel,
  .btn-font-add {
    transition: none;
  }
}
</style>
