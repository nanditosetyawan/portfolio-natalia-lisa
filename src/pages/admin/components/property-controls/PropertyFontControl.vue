<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronDown, Plus } from 'lucide-vue-next'
import { libraryFontOptions, shippedFontOptions } from '../../../../editor/inspectorPresentation'
import FontLibraryModal from '../FontLibraryModal.vue'

const props = defineProps<{
  modelValue: string | number | boolean | null
  disabled?: boolean
  placeholder?: string
  label?: string
  options?: Array<{ label: string; value: string }>
}>()

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const root = ref<HTMLElement | null>(null)
const triggerBtn = ref<HTMLButtonElement | null>(null)
const menuEl = ref<HTMLElement | null>(null)
const menuOpen = ref(false)
const libraryOpen = ref(false)
const menuStyle = ref<Record<string, string>>({})

const currentValue = computed(() => (props.modelValue === null || props.modelValue === undefined ? '' : String(props.modelValue)))

function firstFontName(stack: string): string {
  return stack.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '') || 'Default'
}

const classicOptions = computed(() => shippedFontOptions)

const allSelectOptions = computed(() => {
  const list = [...shippedFontOptions, ...libraryFontOptions.map(({ label, value }) => ({ label, value }))]
  const upsert = (option: { label: string; value: string }) => {
    if (list.some((item) => item.value === option.value)) return
    const sameLabelIndex = list.findIndex((item) => item.label.toLowerCase() === option.label.toLowerCase())
    if (sameLabelIndex !== -1) {
      list.splice(sameLabelIndex, 1, option)
      return
    }
    list.unshift(option)
  }
  if (props.options) {
    for (const option of props.options) upsert(option)
  }
  const active = currentValue.value.trim()
  if (active) upsert({ label: firstFontName(active), value: active })
  return list
})

const activeLabel = computed(() => {
  const active = currentValue.value.trim()
  if (!active) return props.placeholder || 'Select font'
  const direct = allSelectOptions.value.find((option) => option.value === active)
  if (direct) return direct.label
  const byName = allSelectOptions.value.find((option) => option.label.toLowerCase() === firstFontName(active).toLowerCase())
  return byName?.label ?? firstFontName(active)
})

const activeFontFamily = computed(() => currentValue.value.trim() || "'Inter', system-ui, sans-serif")

const isLibraryFontActive = computed(() => {
  const active = currentValue.value.trim().toLowerCase()
  const activeFirst = firstFontName(active).toLowerCase()
  return libraryFontOptions.some((font) => font.value.toLowerCase() === active || font.label.toLowerCase() === activeFirst)
})

function isClassicOptionActive(option: { label: string; value: string }): boolean {
  const active = currentValue.value.trim().toLowerCase()
  return option.value.toLowerCase() === active || firstFontName(active).toLowerCase() === option.label.toLowerCase()
}

function updateMenuPosition(): void {
  if (!menuOpen.value || !root.value) return
  const trigger = root.value.getBoundingClientRect()
  const menuHeight = menuEl.value?.offsetHeight || 236
  const pad = 10
  const gap = 6
  const spaceBelow = window.innerHeight - trigger.bottom - pad
  const top = spaceBelow >= menuHeight + gap || spaceBelow >= trigger.top - pad
    ? trigger.bottom + gap
    : Math.max(pad, trigger.top - menuHeight - gap)
  menuStyle.value = {
    top: `${Math.round(top)}px`,
    left: `${Math.round(trigger.left)}px`,
    width: `${Math.round(trigger.width)}px`
  }
}

async function toggleMenu(): Promise<void> {
  if (props.disabled) return
  menuOpen.value = !menuOpen.value
  if (menuOpen.value) {
    await nextTick()
    updateMenuPosition()
  }
}

function selectOption(value: string): void {
  menuOpen.value = false
  emit('update:modelValue', value)
  triggerBtn.value?.focus()
}

function openFontLibrary(): void {
  menuOpen.value = false
  libraryOpen.value = true
}

function closeFontLibrary(): void {
  libraryOpen.value = false
  void nextTick(() => triggerBtn.value?.focus())
}

function applyLibraryFont(fontValue: string): void {
  libraryOpen.value = false
  emit('update:modelValue', fontValue)
  void nextTick(() => triggerBtn.value?.focus())
}

function handleNativeSelectChange(event: Event): void {
  emit('update:modelValue', (event.target as HTMLSelectElement).value)
}

function handleOutsidePointer(event: PointerEvent): void {
  if (!menuOpen.value) return
  const target = event.target as Node | null
  if (target && (root.value?.contains(target) || menuEl.value?.contains(target))) return
  menuOpen.value = false
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if (menuOpen.value && event.key === 'Escape') {
    event.preventDefault()
    menuOpen.value = false
    triggerBtn.value?.focus()
  }
}

function handleViewportUpdate(event?: Event): void {
  if (!menuOpen.value) return
  if (event && menuEl.value && event.target instanceof Node && menuEl.value.contains(event.target)) return
  updateMenuPosition()
}

watch(menuOpen, async (open) => {
  if (!open) return
  await nextTick()
  updateMenuPosition()
})

onMounted(() => {
  window.addEventListener('pointerdown', handleOutsidePointer, true)
  window.addEventListener('keydown', handleGlobalKeydown)
  window.addEventListener('resize', handleViewportUpdate, { passive: true })
  window.addEventListener('scroll', handleViewportUpdate, true)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', handleOutsidePointer, true)
  window.removeEventListener('keydown', handleGlobalKeydown)
  window.removeEventListener('resize', handleViewportUpdate)
  window.removeEventListener('scroll', handleViewportUpdate, true)
})
</script>

<template>
  <div ref="root" class="font-dropdown-shell">
    <button
      ref="triggerBtn"
      type="button"
      class="font-dropdown-trigger"
      :class="{ 'is-open': menuOpen, 'is-library-font': isLibraryFontActive }"
      :disabled="disabled"
      :aria-label="label || 'Font'"
      aria-haspopup="listbox"
      :aria-expanded="menuOpen"
      data-font-dropdown-trigger="true"
      @click="toggleMenu"
    >
      <span class="font-glyph-chip" :style="{ fontFamily: activeFontFamily }" aria-hidden="true">Aa</span>
      <span class="font-trigger-label">{{ activeLabel }}</span>
      <ChevronDown class="font-trigger-chevron" :class="{ 'is-open': menuOpen }" :size="15" aria-hidden="true" />
    </button>

    <!-- Synchronized native select preserved for programmatic accessibility / E2E compatibility -->
    <select
      class="sr-only-select"
      aria-hidden="true"
      tabindex="-1"
      :value="currentValue"
      :disabled="disabled"
      @change="handleNativeSelectChange"
    >
      <option v-for="option in allSelectOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select>

    <Teleport to="body">
      <div
        v-if="menuOpen"
        ref="menuEl"
        class="font-dropdown-menu"
        :style="menuStyle"
        role="listbox"
        :aria-label="label || 'Font options'"
        data-font-dropdown-menu="true"
      >
        <div class="font-dropdown-list">
          <button
            v-for="option in classicOptions"
            :key="option.value"
            type="button"
            role="option"
            class="font-option-item"
            :class="{ 'is-active': isClassicOptionActive(option) }"
            :aria-selected="isClassicOptionActive(option)"
            :data-font-option="option.label"
            @click="selectOption(option.value)"
          >
            <span class="font-option-name" :style="{ fontFamily: option.value }">{{ option.label }}</span>
            <Check v-if="isClassicOptionActive(option)" :size="14" :stroke-width="2.6" aria-hidden="true" />
          </button>
        </div>

        <div class="font-dropdown-footer">
          <button
            type="button"
            class="font-more-btn"
            data-font-library-trigger="true"
            @click="openFontLibrary"
          >
            <span class="font-more-left">
              <Plus :size="14" :stroke-width="2.5" aria-hidden="true" />
              <span>More Fonts</span>
            </span>
            <span class="font-more-count">{{ libraryFontOptions.length }}</span>
          </button>
        </div>
      </div>
    </Teleport>

    <FontLibraryModal
      :open="libraryOpen"
      :fonts="libraryFontOptions"
      :current-value="currentValue"
      @close="closeFontLibrary"
      @apply="applyLibraryFont"
    />
  </div>
</template>

<style scoped>
.font-dropdown-shell {
  position: relative;
  width: 100%;
}

.font-dropdown-trigger {
  width: 100%;
  min-height: 42px;
  display: flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.42rem 0.65rem 0.42rem 0.45rem;
  border: 1.5px solid #c6b4a3 !important;
  border-radius: 10px !important;
  background: #fffdf8 !important;
  color: #3f2d27 !important;
  font: 700 0.78rem/1.2 'Inter', system-ui, sans-serif;
  text-align: left;
  box-shadow: 0 1px 2px rgba(73, 54, 47, 0.08);
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease;
}

.font-dropdown-trigger:hover:not(:disabled) {
  border-color: #a44955 !important;
  background: #fff9f2 !important;
  box-shadow: 0 3px 10px rgba(73, 54, 47, 0.09);
}

.font-dropdown-trigger.is-open {
  border-color: #8d363a !important;
  background: #ffffff !important;
  box-shadow: 0 0 0 3px rgba(141, 54, 58, 0.15);
}

.font-dropdown-trigger:focus-visible {
  outline: 2.5px solid #8d363a;
  outline-offset: 2px;
}

.font-dropdown-trigger:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.font-glyph-chip {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border: 1px solid #dfd0c1;
  border-radius: 7px;
  background: #f4ebe0;
  color: #7b2329;
  font-size: 0.8rem;
  font-weight: 700;
  line-height: 1;
}

.font-dropdown-trigger.is-library-font .font-glyph-chip {
  border-color: #dfc07a;
  background: #fff2cc;
  color: #7b2329;
}

.font-trigger-label {
  flex: 1 1 auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.font-trigger-chevron {
  flex-shrink: 0;
  color: #785f54;
  transition: transform 0.16s ease, color 0.16s ease;
}

.font-trigger-chevron.is-open {
  transform: rotate(180deg);
  color: #8d363a;
}

.sr-only-select {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
  pointer-events: none;
}

.font-dropdown-menu {
  position: fixed;
  z-index: 2450;
  display: grid;
  gap: 0.35rem;
  padding: 0.42rem;
  border: 1.5px solid #c6b4a3;
  border-radius: 12px;
  background: #fffdf8;
  color: #3f2d27;
  box-shadow: 0 14px 34px rgba(49, 37, 32, 0.2), 0 2px 6px rgba(49, 37, 32, 0.08);
  box-sizing: border-box;
}

.font-dropdown-list {
  display: grid;
  gap: 0.16rem;
}

.font-option-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.52rem 0.65rem;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: #3f2d27;
  font-size: 0.84rem;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.13s ease, border-color 0.13s ease, color 0.13s ease;
}

.font-option-item:hover {
  background: #f5ede1;
  border-color: #dfd0c1;
}

.font-option-item.is-active {
  background: #f7e6e7;
  border-color: #dfb7bc;
  color: #7b2329;
}

.font-option-item:focus-visible,
.font-more-btn:focus-visible {
  outline: 2.5px solid #7b2329;
  outline-offset: 1px;
}

.font-option-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.font-dropdown-footer {
  padding-top: 0.38rem;
  border-top: 1px solid #e7dbcd;
}

.font-more-btn {
  width: 100%;
  min-height: 36px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.48rem 0.68rem;
  border: 1.5px solid #6b1d23;
  border-radius: 9px;
  background: #7b2329;
  color: #fff6ec;
  font: 700 0.76rem/1 'Inter', system-ui, sans-serif;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.font-more-btn:hover {
  border-color: #4a1217;
  background: #5c181e;
  color: #fff0be;
}

.font-more-left {
  display: inline-flex;
  align-items: center;
  gap: 0.38rem;
}

.font-more-count {
  padding: 0.16rem 0.42rem;
  border-radius: 6px;
  background: rgba(255, 240, 190, 0.22);
  color: #fff0be;
  font-size: 0.68rem;
  font-weight: 800;
}

.font-more-btn:hover .font-more-count {
  background: rgba(243, 201, 105, 0.28);
  color: #fff0be;
}

@media (prefers-reduced-motion: reduce) {
  .font-dropdown-trigger,
  .font-trigger-chevron,
  .font-option-item,
  .font-more-btn {
    transition: none;
  }
}
</style>
