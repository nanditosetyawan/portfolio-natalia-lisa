<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Sparkles, X } from 'lucide-vue-next'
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

const props = defineProps<{
  open: boolean
  activeSectionId: string
  sections: ElementsSectionOption[]
}>()

const emit = defineEmits<{
  close: []
  insert: [payload: { sectionId: string; motifId: DecorationMotifId }]
}>()

const activeCategory = ref<'all' | DecorationCategoryId>('all')
const chosenSectionId = ref(props.activeSectionId || 'portfolio')

watch(
  () => props.open,
  (isOpen, wasOpen) => {
    if (isOpen && !wasOpen && props.activeSectionId && props.sections.some((sec) => sec.id === props.activeSectionId)) {
      chosenSectionId.value = props.activeSectionId
    }
  },
  { immediate: true }
)

const currentSection = computed(
  () => props.sections.find((sec) => sec.id === chosenSectionId.value) ?? props.sections[0] ?? { id: 'portfolio', label: 'Portfolio', count: 0 }
)
const isAtLimit = computed(() => currentSection.value.count >= MAX_DECORATION_INSTANCES_PER_SECTION)
const filteredMotifs = computed(() => (
  activeCategory.value === 'all'
    ? DECORATION_CATALOG
    : DECORATION_CATALOG.filter((motif) => motif.category === activeCategory.value)
))

function handleKeydown(event: KeyboardEvent): void {
  if (props.open && event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) window.addEventListener('keydown', handleKeydown)
    else window.removeEventListener('keydown', handleKeydown)
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('keydown', handleKeydown)
})

function handleInsert(motifId: DecorationMotifId): void {
  if (isAtLimit.value) return
  emit('insert', { sectionId: currentSection.value.id, motifId })
}
</script>

<template>
  <aside
    v-if="open"
    class="elements-drawer"
    role="dialog"
    aria-label="Decorative Elements"
    data-elements-picker-panel="true"
  >
    <header class="elements-header">
      <div class="elements-title">
        <Sparkles :size="16" />
        <div>
          <strong>Elements</strong>
          <small>Built-in system motifs (0 storage cost)</small>
        </div>
      </div>
      <button type="button" class="elements-close" aria-label="Close Elements panel" @click="emit('close')">
        <X :size="15" />
      </button>
    </header>

    <div class="elements-target-bar">
      <label class="elements-section-label">
        <span>Target section</span>
        <select v-model="chosenSectionId" class="elements-section-select" aria-label="Target section for new element">
          <option v-for="sec in sections" :key="sec.id" :value="sec.id">
            {{ sec.label }} ({{ sec.count }}/{{ MAX_DECORATION_INSTANCES_PER_SECTION }})
          </option>
        </select>
      </label>
      <span
        class="elements-quota-pill"
        :class="{ 'is-warning': currentSection.count >= MAX_DECORATION_INSTANCES_PER_SECTION - 5, 'is-full': isAtLimit }"
        data-elements-quota
      >
        {{ currentSection.count }} / {{ MAX_DECORATION_INSTANCES_PER_SECTION }}
      </span>
    </div>

    <p v-if="isAtLimit" class="elements-limit-banner" role="status">
      Maximum {{ MAX_DECORATION_INSTANCES_PER_SECTION }} elements reached in {{ currentSection.label }}. Delete one or pick another section.
    </p>

    <div class="elements-tabs" role="tablist" aria-label="Element categories">
      <button
        type="button"
        role="tab"
        :aria-selected="activeCategory === 'all'"
        :class="{ active: activeCategory === 'all' }"
        @click="activeCategory = 'all'"
      >
        All ({{ DECORATION_CATALOG.length }})
      </button>
      <button
        v-for="cat in DECORATION_CATEGORIES"
        :key="cat.id"
        type="button"
        role="tab"
        :aria-selected="activeCategory === cat.id"
        :class="{ active: activeCategory === cat.id }"
        @click="activeCategory = cat.id"
      >
        {{ cat.label }}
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
  </aside>
</template>

<style scoped>
.elements-drawer {
  position: fixed;
  top: 4.65rem;
  left: 15.85rem;
  width: min(326px, calc(100vw - 2rem));
  max-height: calc(100vh - 5.9rem);
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
  padding: 0.9rem;
  background: #fffaf4;
  border: 1px solid #e6d8c7;
  border-radius: 16px;
  box-shadow: 0 22px 48px rgba(61, 40, 34, 0.18), 0 4px 12px rgba(61, 40, 34, 0.08);
  z-index: 65;
  color: #3d2822;
}

.elements-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.elements-title {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  color: #8d363a;
}

.elements-title strong {
  display: block;
  font-size: 0.92rem;
  line-height: 1.15;
}

.elements-title small {
  display: block;
  font-size: 0.7rem;
  color: #7c675e;
}

.elements-close {
  display: grid;
  place-items: center;
  width: 1.85rem;
  height: 1.85rem;
  border: 1px solid #e8ded0;
  border-radius: 50%;
  background: #fff5eb;
  color: #6b4e47;
  cursor: pointer;
}

.elements-close:hover {
  background: #f5e5d6;
  color: #8d363a;
}

.elements-target-bar {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.55rem 0.65rem;
  background: #f8efe4;
  border: 1px solid #eadcc9;
  border-radius: 10px;
}

.elements-section-label {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  flex: 1;
  min-width: 0;
}

.elements-section-label span {
  font-size: 0.67rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #7c675e;
}

.elements-section-select {
  width: 100%;
  padding: 0.32rem 0.45rem;
  border: 1px solid #decbb6;
  border-radius: 7px;
  background: #ffffff;
  color: #3d2822;
  font-size: 0.78rem;
  font-weight: 600;
}

.elements-quota-pill {
  flex-shrink: 0;
  padding: 0.28rem 0.55rem;
  border-radius: 999px;
  background: #efe2d2;
  color: #5a3c35;
  font-size: 0.72rem;
  font-weight: 700;
  white-space: nowrap;
}

.elements-quota-pill.is-warning {
  background: #fde7c7;
  color: #9a520c;
}

.elements-quota-pill.is-full {
  background: #f9d5d5;
  color: #9e1c24;
}

.elements-limit-banner {
  margin: 0;
  padding: 0.45rem 0.6rem;
  border-radius: 8px;
  background: #fdf0ef;
  border: 1px solid #efc2c2;
  color: #8f1d24;
  font-size: 0.73rem;
  line-height: 1.35;
}

.elements-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
}

.elements-tabs button {
  padding: 0.26rem 0.55rem;
  border: 1px solid #e6d8c7;
  border-radius: 999px;
  background: #ffffff;
  color: #6b4e47;
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
}

.elements-tabs button.active {
  background: #8d363a;
  border-color: #8d363a;
  color: #fffaf4;
}

.elements-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.45rem;
  overflow-y: auto;
  padding-right: 0.15rem;
}

.element-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  padding: 0.55rem 0.35rem;
  border: 1px solid #e9dccb;
  border-radius: 10px;
  background: #ffffff;
  color: #5b3b34;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.15s ease;
}

.element-card:hover:not(:disabled) {
  border-color: #8d363a;
  background: #fff5eb;
  transform: translateY(-1px);
}

.element-card:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.element-preview {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  color: #8d363a;
}

.element-preview-svg {
  display: block;
  width: 34px;
  height: 34px;
}

.element-preview-svg :deep(svg) {
  display: block;
  width: 100%;
  height: 100%;
}

.element-preview-css {
  display: block;
  width: 30px;
  height: 30px;
  border-radius: 50%;
}

.preview-blur-blob {
  background: #f29d80;
  filter: blur(5px);
}

.preview-thin-ring {
  border: 1.5px solid #8d363a;
  background: transparent;
}

.preview-soft-circle {
  background: rgba(242, 157, 128, 0.32);
  border: 2px solid rgba(141, 54, 58, 0.42);
}

.element-label {
  font-size: 0.67rem;
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  color: #4a352f;
}
</style>
