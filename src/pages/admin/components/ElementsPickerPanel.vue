<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { Check, ChevronDown, X } from 'lucide-vue-next'
import {
  DECORATION_CATALOG,
  DECORATION_CATEGORIES,
  type DecorationCategoryId,
  type DecorationMotifId
} from '../../../editor/decorationCatalog'
import { MAX_DECORATION_INSTANCES_PER_SECTION } from '../../../editor/editorInstances'

export interface ElementsSectionOption {
  id: string
  label: string
  count: number
}

type ResizeDirection = 'n' | 'e' | 's' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

const props = defineProps<{
  open: boolean
  activeSectionId: string
  sections: ElementsSectionOption[]
}>()

const emit = defineEmits<{
  close: []
  insert: [payload: { sectionId: string; motifId: DecorationMotifId; panelCenterX: number }]
}>()

const VIEWPORT_MARGIN = 8
const MIN_WIDTH = 300
const MAX_WIDTH_CAP = 720
const MIN_HEIGHT = 340
const DEFAULT_LEFT = 254
const DEFAULT_TOP = 74
const DEFAULT_WIDTH = 348
const DEFAULT_HEIGHT = 560

const activeCategory = ref<'all' | DecorationCategoryId>('all')
const chosenSectionId = ref(props.activeSectionId || 'portfolio')
const dropdownOpen = ref(false)
const highlightedIndex = ref(0)
const isDragging = ref(false)
const isResizing = ref(false)
const hasCustomGeometry = ref(false)

const dropdownRootEl = ref<HTMLElement | null>(null)
const dropdownTriggerEl = ref<HTMLButtonElement | null>(null)
const dropdownListEl = ref<HTMLElement | null>(null)

const box = reactive({
  left: DEFAULT_LEFT,
  top: DEFAULT_TOP,
  width: DEFAULT_WIDTH,
  height: DEFAULT_HEIGHT
})

interface PointerSession {
  mode: 'drag' | 'resize'
  dir?: ResizeDirection
  pointerId: number
  captureEl: HTMLElement
  startX: number
  startY: number
  startLeft: number
  startTop: number
  startWidth: number
  startHeight: number
}

let activeSession: PointerSession | null = null

const currentSection = computed(
  () => props.sections.find((sec) => sec.id === chosenSectionId.value)
    ?? props.sections[0]
    ?? { id: 'portfolio', label: 'Portfolio', count: 0 }
)
const isAtLimit = computed(() => currentSection.value.count >= MAX_DECORATION_INSTANCES_PER_SECTION)
const filteredMotifs = computed(() => (
  activeCategory.value === 'all'
    ? DECORATION_CATALOG
    : DECORATION_CATALOG.filter((motif) => motif.category === activeCategory.value)
))

const panelStyle = computed(() => ({
  left: `${Math.round(box.left)}px`,
  top: `${Math.round(box.top)}px`,
  width: `${Math.round(box.width)}px`,
  height: `${Math.round(box.height)}px`
}))

function viewportBounds(): { vw: number; vh: number; maxWidth: number; maxHeight: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900
  const maxWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH_CAP, vw - VIEWPORT_MARGIN * 2))
  const maxHeight = Math.max(MIN_HEIGHT, vh - VIEWPORT_MARGIN * 2)
  return { vw, vh, maxWidth, maxHeight }
}

function clampBox(): void {
  const { vw, vh, maxWidth, maxHeight } = viewportBounds()
  box.width = Math.min(Math.max(box.width, MIN_WIDTH), maxWidth)
  box.height = Math.min(Math.max(box.height, MIN_HEIGHT), maxHeight)
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - box.width - VIEWPORT_MARGIN)
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - box.height - VIEWPORT_MARGIN)
  box.left = Math.min(Math.max(box.left, VIEWPORT_MARGIN), maxLeft)
  box.top = Math.min(Math.max(box.top, VIEWPORT_MARGIN), maxTop)
}

function resetGeometry(): void {
  box.left = DEFAULT_LEFT
  box.top = DEFAULT_TOP
  box.width = DEFAULT_WIDTH
  box.height = DEFAULT_HEIGHT
  hasCustomGeometry.value = false
  clampBox()
}

function handleWindowResize(): void {
  if (props.open) clampBox()
}

function startDrag(event: PointerEvent): void {
  if (event.button !== 0) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, input, select, [role="listbox"]')) return
  const captureEl = event.currentTarget as HTMLElement | null
  if (!captureEl) return
  event.preventDefault()
  dropdownOpen.value = false
  captureEl.setPointerCapture?.(event.pointerId)
  activeSession = {
    mode: 'drag',
    pointerId: event.pointerId,
    captureEl,
    startX: event.clientX,
    startY: event.clientY,
    startLeft: box.left,
    startTop: box.top,
    startWidth: box.width,
    startHeight: box.height
  }
  isDragging.value = true
  hasCustomGeometry.value = true
  window.addEventListener('pointermove', handlePointerMove)
  window.addEventListener('pointerup', finishPointerSession)
  window.addEventListener('pointercancel', finishPointerSession)
}

function startResize(dir: ResizeDirection, event: PointerEvent): void {
  if (event.button !== 0) return
  const captureEl = event.currentTarget as HTMLElement | null
  if (!captureEl) return
  event.preventDefault()
  event.stopPropagation()
  dropdownOpen.value = false
  captureEl.setPointerCapture?.(event.pointerId)
  activeSession = {
    mode: 'resize',
    dir,
    pointerId: event.pointerId,
    captureEl,
    startX: event.clientX,
    startY: event.clientY,
    startLeft: box.left,
    startTop: box.top,
    startWidth: box.width,
    startHeight: box.height
  }
  isResizing.value = true
  hasCustomGeometry.value = true
  window.addEventListener('pointermove', handlePointerMove)
  window.addEventListener('pointerup', finishPointerSession)
  window.addEventListener('pointercancel', finishPointerSession)
}

function handlePointerMove(event: PointerEvent): void {
  const session = activeSession
  if (!session || event.pointerId !== session.pointerId) return
  const dx = event.clientX - session.startX
  const dy = event.clientY - session.startY
  const { vw, vh, maxWidth, maxHeight } = viewportBounds()

  if (session.mode === 'drag') {
    const maxLeft = Math.max(VIEWPORT_MARGIN, vw - box.width - VIEWPORT_MARGIN)
    const maxTop = Math.max(VIEWPORT_MARGIN, vh - box.height - VIEWPORT_MARGIN)
    box.left = Math.min(Math.max(session.startLeft + dx, VIEWPORT_MARGIN), maxLeft)
    box.top = Math.min(Math.max(session.startTop + dy, VIEWPORT_MARGIN), maxTop)
    return
  }

  const dir = session.dir!
  const rightEdge = session.startLeft + session.startWidth
  const bottomEdge = session.startTop + session.startHeight

  if (dir.includes('e')) {
    const allowedMax = Math.min(maxWidth, vw - VIEWPORT_MARGIN - session.startLeft)
    box.width = Math.min(Math.max(session.startWidth + dx, MIN_WIDTH), Math.max(MIN_WIDTH, allowedMax))
  }
  if (dir.includes('w')) {
    const minLeft = Math.max(VIEWPORT_MARGIN, rightEdge - maxWidth)
    const maxLeft = rightEdge - MIN_WIDTH
    const nextLeft = Math.min(Math.max(session.startLeft + dx, minLeft), maxLeft)
    box.left = nextLeft
    box.width = rightEdge - nextLeft
  }
  if (dir.includes('s')) {
    const allowedMax = Math.min(maxHeight, vh - VIEWPORT_MARGIN - session.startTop)
    box.height = Math.min(Math.max(session.startHeight + dy, MIN_HEIGHT), Math.max(MIN_HEIGHT, allowedMax))
  }
  if (dir.includes('n')) {
    const minTop = Math.max(VIEWPORT_MARGIN, bottomEdge - maxHeight)
    const maxTop = bottomEdge - MIN_HEIGHT
    const nextTop = Math.min(Math.max(session.startTop + dy, minTop), maxTop)
    box.top = nextTop
    box.height = bottomEdge - nextTop
  }
}

function finishPointerSession(event?: PointerEvent): void {
  const session = activeSession
  if (!session) return
  if (event && event.pointerId !== session.pointerId) return
  if (session.captureEl.hasPointerCapture?.(session.pointerId)) {
    session.captureEl.releasePointerCapture(session.pointerId)
  }
  activeSession = null
  isDragging.value = false
  isResizing.value = false
  window.removeEventListener('pointermove', handlePointerMove)
  window.removeEventListener('pointerup', finishPointerSession)
  window.removeEventListener('pointercancel', finishPointerSession)
}

function toggleDropdown(): void {
  if (dropdownOpen.value) {
    closeDropdown()
    return
  }
  const currentIdx = props.sections.findIndex((sec) => sec.id === currentSection.value.id)
  highlightedIndex.value = currentIdx >= 0 ? currentIdx : 0
  dropdownOpen.value = true
  void nextTick(() => {
    const activeOption = dropdownListEl.value?.querySelector<HTMLElement>('[aria-selected="true"]')
    activeOption?.scrollIntoView({ block: 'nearest' })
  })
}

function closeDropdown(restoreFocus = false): void {
  if (!dropdownOpen.value) return
  dropdownOpen.value = false
  if (restoreFocus) dropdownTriggerEl.value?.focus()
}

function selectSection(sectionId: string): void {
  chosenSectionId.value = sectionId
  closeDropdown(true)
}

function handleDropdownKeydown(event: KeyboardEvent): void {
  const total = props.sections.length
  if (!total) return

  if (!dropdownOpen.value) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      toggleDropdown()
    }
    return
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault()
    highlightedIndex.value = (highlightedIndex.value + 1) % total
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    highlightedIndex.value = (highlightedIndex.value - 1 + total) % total
  } else if (event.key === 'Home') {
    event.preventDefault()
    highlightedIndex.value = 0
  } else if (event.key === 'End') {
    event.preventDefault()
    highlightedIndex.value = total - 1
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    const picked = props.sections[highlightedIndex.value]
    if (picked) selectSection(picked.id)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeDropdown(true)
  } else if (event.key === 'Tab') {
    closeDropdown(false)
  }
}

function handleDocumentPointerDown(event: PointerEvent): void {
  if (!dropdownOpen.value) return
  const target = event.target as Node | null
  if (target && dropdownRootEl.value?.contains(target)) return
  closeDropdown(false)
}

function handleKeydown(event: KeyboardEvent): void {
  if (!props.open || event.key !== 'Escape') return
  event.preventDefault()
  if (dropdownOpen.value) {
    closeDropdown(true)
    return
  }
  emit('close')
}

watch(
  () => props.activeSectionId,
  (nextSectionId) => {
    if (nextSectionId && props.sections.some((sec) => sec.id === nextSectionId)) {
      chosenSectionId.value = nextSectionId
    }
  }
)

watch(
  () => props.open,
  (isOpen, wasOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) {
      if (!wasOpen) {
        if (props.activeSectionId && props.sections.some((sec) => sec.id === props.activeSectionId)) {
          chosenSectionId.value = props.activeSectionId
        }
        dropdownOpen.value = false
        if (!hasCustomGeometry.value) resetGeometry()
        else clampBox()
      }
      window.addEventListener('keydown', handleKeydown)
      window.addEventListener('resize', handleWindowResize)
      document.addEventListener('pointerdown', handleDocumentPointerDown, true)
    } else {
      dropdownOpen.value = false
      finishPointerSession()
      window.removeEventListener('keydown', handleKeydown)
      window.removeEventListener('resize', handleWindowResize)
      document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  finishPointerSession()
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleKeydown)
    window.removeEventListener('resize', handleWindowResize)
    document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  }
})

function handleInsert(motifId: DecorationMotifId): void {
  if (isAtLimit.value) return
  emit('insert', {
    sectionId: currentSection.value.id,
    motifId,
    panelCenterX: Math.round(box.left + box.width / 2)
  })
}

const CATEGORY_SHORT_LABELS: Record<DecorationCategoryId, string> = {
  medical: 'Medical',
  academic: 'Academic',
  accents: 'Accents',
  shapes: 'Shapes'
}

const resizeHandles: ResizeDirection[] = ['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se']
</script>

<template>
  <Teleport to="body">
    <aside
      v-if="open"
      class="elements-window"
      :class="{ 'is-dragging': isDragging, 'is-resizing': isResizing }"
      :style="panelStyle"
      role="dialog"
      aria-label="Elements"
      data-elements-picker-panel="true"
    >
      <header
        class="elements-header"
        data-elements-drag-handle="true"
        title="Drag to move. Double-click to reset size and position."
        @pointerdown="startDrag"
        @dblclick="resetGeometry"
      >
        <div class="elements-heading">
          <svg class="elements-grip" width="10" height="14" viewBox="0 0 10 14" aria-hidden="true">
            <circle cx="2.5" cy="2.5" r="1.2" fill="currentColor" />
            <circle cx="7.5" cy="2.5" r="1.2" fill="currentColor" />
            <circle cx="2.5" cy="7" r="1.2" fill="currentColor" />
            <circle cx="7.5" cy="7" r="1.2" fill="currentColor" />
            <circle cx="2.5" cy="11.5" r="1.2" fill="currentColor" />
            <circle cx="7.5" cy="11.5" r="1.2" fill="currentColor" />
          </svg>
          <h2 class="elements-title">Elements</h2>
        </div>

        <button
          type="button"
          class="elements-close"
          aria-label="Close Elements panel"
          @pointerdown.stop
          @click="emit('close')"
        >
          <X :size="15" :stroke-width="2" />
        </button>
      </header>

      <div ref="dropdownRootEl" class="elements-section-row">
        <span id="elements-section-field-label" class="elements-section-caption">Section</span>

        <div class="elements-select-wrap">
          <button
            ref="dropdownTriggerEl"
            type="button"
            class="elements-select-trigger"
            :class="{ 'is-open': dropdownOpen }"
            role="combobox"
            aria-labelledby="elements-section-field-label"
            aria-haspopup="listbox"
            :aria-expanded="dropdownOpen"
            aria-controls="elements-section-listbox"
            data-section-dropdown-trigger="true"
            @click="toggleDropdown"
            @keydown="handleDropdownKeydown"
          >
            <span class="elements-select-value">{{ currentSection.label }}</span>
            <ChevronDown class="elements-select-chevron" :size="15" :stroke-width="2" aria-hidden="true" />
          </button>

          <ul
            v-if="dropdownOpen"
            id="elements-section-listbox"
            ref="dropdownListEl"
            class="elements-select-menu"
            role="listbox"
            aria-labelledby="elements-section-field-label"
            data-section-dropdown-menu="true"
            @keydown="handleDropdownKeydown"
          >
            <li
              v-for="(sec, idx) in sections"
              :key="sec.id"
              role="option"
              class="elements-select-option"
              :class="{
                'is-selected': sec.id === currentSection.id,
                'is-highlighted': idx === highlightedIndex
              }"
              :aria-selected="sec.id === currentSection.id"
              :data-section-option-id="sec.id"
              @mouseenter="highlightedIndex = idx"
              @click="selectSection(sec.id)"
            >
              <span class="elements-select-option-label">{{ sec.label }}</span>
              <Check
                v-if="sec.id === currentSection.id"
                class="elements-select-check"
                :size="14"
                :stroke-width="2.25"
                aria-hidden="true"
              />
            </li>
          </ul>
        </div>
      </div>

      <p v-if="isAtLimit" class="elements-limit-banner" role="status" data-elements-limit-banner="true">
        {{ currentSection.label }} has reached its {{ MAX_DECORATION_INSTANCES_PER_SECTION }}-element limit. Remove an element or switch sections.
      </p>

      <div class="elements-tabs" role="tablist" aria-label="Element categories">
        <button
          type="button"
          role="tab"
          :aria-selected="activeCategory === 'all'"
          :class="{ active: activeCategory === 'all' }"
          @click="activeCategory = 'all'"
        >
          All
        </button>
        <button
          v-for="cat in DECORATION_CATEGORIES"
          :key="cat.id"
          type="button"
          role="tab"
          :title="cat.label"
          :aria-label="cat.label"
          :aria-selected="activeCategory === cat.id"
          :class="{ active: activeCategory === cat.id }"
          @click="activeCategory = cat.id"
        >
          {{ CATEGORY_SHORT_LABELS[cat.id] }}
        </button>
      </div>

      <div class="elements-grid">
        <button
          v-for="motif in filteredMotifs"
          :key="motif.id"
          type="button"
          class="element-card"
          :data-element-motif-id="motif.id"
          :disabled="isAtLimit"
          :title="`Add ${motif.label} to ${currentSection.label}`"
          @click="handleInsert(motif.id)"
        >
          <span class="element-preview" aria-hidden="true">
            <!-- Static repo SVG asset from DECORATION_CATALOG (sanitized, currentColor) -->
            <span
              v-if="motif.renderKind === 'svg' && motif.svgRaw"
              class="element-preview-svg"
              v-html="motif.svgRaw"
            ></span>
            <span
              v-else
              class="element-preview-css"
              :class="`preview-${motif.id}`"
            ></span>
          </span>
          <span class="element-label">{{ motif.label }}</span>
        </button>
      </div>

      <span class="elements-corner-cue" aria-hidden="true"></span>

      <div
        v-for="dir in resizeHandles"
        :key="dir"
        class="resize-handle"
        :class="`resize-${dir}`"
        :data-elements-resize="dir"
        aria-hidden="true"
        @pointerdown="startResize(dir, $event)"
      ></div>
    </aside>
  </Teleport>
</template>

<style scoped>
.elements-window {
  position: fixed;
  z-index: 4100;
  display: flex;
  flex-direction: column;
  background: #faf6ee;
  border: 1px solid #dfd2c2;
  border-radius: 12px;
  box-shadow: 0 20px 44px rgba(58, 36, 30, 0.16), 0 2px 8px rgba(58, 36, 30, 0.06);
  color: #3a241e;
  user-select: none;
  box-sizing: border-box;
  overflow: visible;
  transition: opacity 0.12s ease;
}

.elements-window.is-dragging {
  opacity: 0.94;
}

.elements-window.is-dragging,
.elements-window.is-resizing {
  transition: none;
}

/* Header drag bar */
.elements-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.78rem 0.85rem 0.68rem 0.9rem;
  border-bottom: 1px solid #e9dfd1;
  cursor: grab;
  touch-action: none;
  flex-shrink: 0;
}

.elements-window.is-dragging .elements-header {
  cursor: grabbing;
}

.elements-heading {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}

.elements-grip {
  flex-shrink: 0;
  color: #8f7a6e;
  opacity: 0.72;
}

.elements-header:hover .elements-grip {
  color: #62483f;
  opacity: 1;
}

.elements-title {
  margin: 0;
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 1.02rem;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.2;
  color: #3a241e;
}

.elements-close {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: #62483f;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.elements-close:hover {
  background: #f0e6d8;
  border-color: #dfd2c2;
  color: #3a241e;
}

.elements-close:focus-visible {
  outline: 2px solid #8d363a;
  outline-offset: 2px;
}

/* Section picker row */
.elements-section-row {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  padding: 0.68rem 0.9rem 0.55rem;
  flex-shrink: 0;
}

.elements-section-caption {
  font-size: 0.76rem;
  font-weight: 600;
  color: #62483f;
  white-space: nowrap;
  flex-shrink: 0;
}

.elements-select-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
}

.elements-select-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  height: 34px;
  padding: 0 0.68rem 0 0.75rem;
  border: 1px solid #d9cab7;
  border-radius: 8px;
  background: #ffffff;
  color: #3a241e;
  font-size: 0.81rem;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.elements-select-trigger:hover {
  border-color: #b79f89;
  background: #fffdf9;
}

.elements-select-trigger.is-open {
  border-color: #8d363a;
  background: #ffffff;
}

.elements-select-trigger:focus-visible {
  outline: 2px solid #8d363a;
  outline-offset: 2px;
}

.elements-select-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.elements-select-chevron {
  flex-shrink: 0;
  color: #62483f;
  transition: transform 0.16s ease, color 0.14s ease;
}

.elements-select-trigger.is-open .elements-select-chevron {
  transform: rotate(180deg);
  color: #8d363a;
}

.elements-select-menu {
  position: absolute;
  top: calc(100% + 5px);
  left: 0;
  right: 0;
  z-index: 30;
  margin: 0;
  padding: 5px;
  list-style: none;
  max-height: 360px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #d6c7b7 transparent;
  background: #ffffff;
  border: 1px solid #d9cab7;
  border-radius: 8px;
  box-shadow: 0 12px 28px rgba(58, 36, 30, 0.14);
}

.elements-select-menu::-webkit-scrollbar,
.elements-grid::-webkit-scrollbar {
  width: 6px;
}

.elements-select-menu::-webkit-scrollbar-track,
.elements-grid::-webkit-scrollbar-track {
  background: transparent;
}

.elements-select-menu::-webkit-scrollbar-thumb,
.elements-grid::-webkit-scrollbar-thumb {
  background: #d6c7b7;
  border-radius: 999px;
}

.elements-select-menu::-webkit-scrollbar-thumb:hover,
.elements-grid::-webkit-scrollbar-thumb:hover {
  background: #bca792;
}

.elements-select-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.46rem 0.6rem;
  border-radius: 6px;
  font-size: 0.8rem;
  font-weight: 500;
  color: #3a241e;
  cursor: pointer;
  transition: background-color 0.1s ease, color 0.1s ease;
}

.elements-select-option.is-highlighted {
  background: #f3ece0;
}

.elements-select-option.is-selected {
  background: #f6e9e7;
  color: #8d363a;
  font-weight: 600;
}

.elements-select-option-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.elements-select-check {
  flex-shrink: 0;
  color: #8d363a;
}

/* Silent 30-element limit banner (shown only when full) */
.elements-limit-banner {
  margin: 0 0.9rem 0.45rem;
  padding: 0.5rem 0.65rem;
  border-radius: 6px;
  background: #f9ebea;
  border: 1px solid #e4bdbd;
  color: #7c1f24;
  font-size: 0.74rem;
  line-height: 1.4;
  flex-shrink: 0;
}

/* Category tabs */
.elements-tabs {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 0.3rem;
  padding: 0.15rem 0.9rem 0.55rem;
  border-bottom: 1px solid #e9dfd1;
  overflow-x: auto;
  scrollbar-width: none;
  flex-shrink: 0;
}

.elements-tabs::-webkit-scrollbar {
  display: none;
}

.elements-tabs button {
  position: relative;
  flex-shrink: 0;
  padding: 0.34rem 0.48rem;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: #62483f;
  font-size: 0.73rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.elements-tabs button:hover {
  background: #f3ece0;
  color: #3a241e;
}

.elements-tabs button.active {
  background: #8d363a;
  color: #ffffff;
}

.elements-tabs button:focus-visible {
  outline: 2px solid #8d363a;
  outline-offset: 2px;
}

/* Fluid auto-fill motif grid */
.elements-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
  align-content: start;
  gap: 0.5rem;
  padding: 0.72rem 0.85rem 1.05rem 0.9rem;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: #d6c7b7 transparent;
}

.element-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.36rem;
  min-height: 82px;
  padding: 0.58rem 0.38rem;
  border: 1px solid #e5d8c8;
  border-radius: 8px;
  background: #ffffff;
  color: #3a241e;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, transform 0.12s ease;
}

.element-card:hover:not(:disabled) {
  border-color: #8d363a;
  background: #fff9f2;
}

.element-card:active:not(:disabled) {
  transform: scale(0.98);
}

.element-card:focus-visible {
  outline: 2px solid #8d363a;
  outline-offset: 2px;
}

.element-card:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.element-preview {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  color: #8d363a;
}

.element-preview-svg {
  display: block;
  width: 32px;
  height: 32px;
}

.element-preview-svg :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.element-preview-svg :deep(path),
.element-preview-svg :deep(circle),
.element-preview-svg :deep(rect),
.element-preview-svg :deep(line),
.element-preview-svg :deep(polyline),
.element-preview-svg :deep(polygon),
.element-preview-svg :deep(ellipse) {
  vector-effect: non-scaling-stroke;
  stroke-width: 1.65px;
  stroke-opacity: 0.95;
}

.element-preview-css {
  display: block;
  width: 28px;
  height: 28px;
  border-radius: 50%;
}

.preview-blur-blob {
  background: #e28d73;
  filter: blur(5px);
}

.preview-thin-ring {
  border: 1.5px solid #8d363a;
  background: transparent;
}

.preview-soft-circle {
  background: rgba(226, 141, 115, 0.28);
  border: 1.75px solid rgba(141, 54, 58, 0.45);
}

.element-label {
  font-size: 0.69rem;
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  color: #3a241e;
}

/* Subtle bottom-right resize cue */
.elements-corner-cue {
  position: absolute;
  right: 5px;
  bottom: 5px;
  width: 9px;
  height: 9px;
  pointer-events: none;
  background: linear-gradient(
    135deg,
    transparent 35%,
    #cbbba8 35%,
    #cbbba8 48%,
    transparent 48%,
    transparent 68%,
    #cbbba8 68%,
    #cbbba8 82%,
    transparent 82%
  );
}

/* 4-edge + 4-corner invisible resize hit zones */
.resize-handle {
  position: absolute;
  z-index: 20;
  touch-action: none;
}

.resize-n {
  top: -4px;
  left: 10px;
  right: 10px;
  height: 8px;
  cursor: ns-resize;
}

.resize-s {
  bottom: -4px;
  left: 10px;
  right: 10px;
  height: 8px;
  cursor: ns-resize;
}

.resize-e {
  top: 10px;
  bottom: 10px;
  right: -4px;
  width: 8px;
  cursor: ew-resize;
}

.resize-w {
  top: 10px;
  bottom: 10px;
  left: -4px;
  width: 8px;
  cursor: ew-resize;
}

.resize-nw {
  top: -5px;
  left: -5px;
  width: 14px;
  height: 14px;
  cursor: nwse-resize;
}

.resize-ne {
  top: -5px;
  right: -5px;
  width: 14px;
  height: 14px;
  cursor: nesw-resize;
}

.resize-sw {
  bottom: -5px;
  left: -5px;
  width: 14px;
  height: 14px;
  cursor: nesw-resize;
}

.resize-se {
  bottom: -5px;
  right: -5px;
  width: 14px;
  height: 14px;
  cursor: nwse-resize;
}

@media (prefers-reduced-motion: reduce) {
  .elements-window,
  .elements-close,
  .elements-select-trigger,
  .elements-select-chevron,
  .elements-select-option,
  .elements-tabs button,
  .element-card {
    transition: none;
  }
}
</style>
