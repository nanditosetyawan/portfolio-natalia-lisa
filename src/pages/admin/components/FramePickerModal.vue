<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, watch } from 'vue'
import { X } from 'lucide-vue-next'

export interface FramePreset {
  id: string
  label: string
  borderRadius: string
  clipPath: string
}

export interface FrameApplyPayload {
  preset: FramePreset
}

const props = defineProps<{
  open: boolean
  targetLabel?: string
}>()

const emit = defineEmits<{
  close: []
  apply: [payload: FrameApplyPayload]
}>()

const FRAME_PRESETS: readonly FramePreset[] = [
  { id: 'rectangle', label: 'Kotak', borderRadius: '0px', clipPath: 'none' },
  { id: 'rounded', label: 'Kotak Sudut Tumpul', borderRadius: '24px', clipPath: 'none' },
  { id: 'circle', label: 'Lingkaran', borderRadius: '9999px', clipPath: 'none' },
  { id: 'pill', label: 'Pill Gede', borderRadius: '999px', clipPath: 'none' },
  { id: 'triangle', label: 'Segitiga', borderRadius: '0px', clipPath: 'polygon(50% 0%, 0% 100%, 100% 100%)' },
  { id: 'hexagon', label: 'Segi Enam', borderRadius: '0px', clipPath: 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)' }
]

const state = reactive({
  x: 120,
  y: 96,
  width: 440,
  height: 410
})

let dragMode: 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se' | null = null
let startX = 0
let startY = 0
let origX = 0
let origY = 0
let origW = 0
let origH = 0

watch(() => props.open, (isOpen) => {
  if (!isOpen || typeof window === 'undefined') return
  state.width = Math.min(460, Math.max(320, window.innerWidth - 32))
  state.height = Math.min(430, Math.max(300, window.innerHeight - 64))
  state.x = Math.max(16, Math.round((window.innerWidth - state.width) / 2))
  state.y = Math.max(16, Math.round((window.innerHeight - state.height) / 2))
})

const windowStyle = computed(() => ({
  left: `${state.x}px`,
  top: `${state.y}px`,
  width: `${state.width}px`,
  height: `${state.height}px`
}))

function startInteraction(mode: NonNullable<typeof dragMode>, event: PointerEvent): void {
  if (event.button !== 0) return
  event.preventDefault()
  dragMode = mode
  startX = event.clientX
  startY = event.clientY
  origX = state.x
  origY = state.y
  origW = state.width
  origH = state.height
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopInteraction, { once: true })
  window.addEventListener('pointercancel', stopInteraction, { once: true })
}

function onPointerMove(event: PointerEvent): void {
  if (!dragMode) return
  const dx = event.clientX - startX
  const dy = event.clientY - startY
  const minW = 300
  const minH = 280
  const maxW = window.innerWidth - 16
  const maxH = window.innerHeight - 16

  if (dragMode === 'move') {
    state.x = Math.min(window.innerWidth - state.width - 8, Math.max(8, origX + dx))
    state.y = Math.min(window.innerHeight - state.height - 8, Math.max(8, origY + dy))
    return
  }
  if (dragMode.includes('e')) state.width = Math.min(maxW - origX, Math.max(minW, origW + dx))
  if (dragMode.includes('s')) state.height = Math.min(maxH - origY, Math.max(minH, origH + dy))
  if (dragMode.includes('w')) {
    const nextW = Math.min(origX + origW - 8, Math.max(minW, origW - dx))
    state.x = origX + (origW - nextW)
    state.width = nextW
  }
  if (dragMode.includes('n')) {
    const nextH = Math.min(origY + origH - 8, Math.max(minH, origH - dy))
    state.y = origY + (origH - nextH)
    state.height = nextH
  }
}

function stopInteraction(): void {
  dragMode = null
  window.removeEventListener('pointermove', onPointerMove)
}

onBeforeUnmount(stopInteraction)
</script>

<template>
  <Teleport to="body">
    <section
      v-if="open"
      class="frame-picker-window"
      role="dialog"
      aria-label="Tambah Frame"
      :style="windowStyle"
    >
      <div class="fp-edge fp-edge--n" @pointerdown="startInteraction('n', $event)" />
      <div class="fp-edge fp-edge--s" @pointerdown="startInteraction('s', $event)" />
      <div class="fp-edge fp-edge--e" @pointerdown="startInteraction('e', $event)" />
      <div class="fp-edge fp-edge--w" @pointerdown="startInteraction('w', $event)" />
      <div class="fp-corner fp-corner--nw" @pointerdown="startInteraction('nw', $event)" />
      <div class="fp-corner fp-corner--ne" @pointerdown="startInteraction('ne', $event)" />
      <div class="fp-corner fp-corner--sw" @pointerdown="startInteraction('sw', $event)" />
      <div class="fp-corner fp-corner--se" @pointerdown="startInteraction('se', $event)" />

      <header class="fp-header" @pointerdown="startInteraction('move', $event)">
        <div>
          <span class="fp-eyebrow">Frame Shapes</span>
          <h2>Tambah Frame</h2>
          <p v-if="targetLabel">Target: {{ targetLabel }}</p>
        </div>
        <button type="button" class="fp-close" aria-label="Tutup jendela frame" @pointerdown.stop @click="emit('close')">
          <X :size="18" />
        </button>
      </header>

      <div class="fp-grid">
        <button
          v-for="preset in FRAME_PRESETS"
          :key="preset.id"
          type="button"
          class="fp-card"
          @click="emit('apply', { preset })"
        >
          <span
            class="fp-shape"
            :class="`fp-shape--${preset.id}`"
            :style="{
              borderRadius: preset.borderRadius,
              clipPath: preset.clipPath
            }"
          />
          <span class="fp-card-label">{{ preset.label }}</span>
        </button>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.frame-picker-window {
  position: fixed;
  z-index: 2600;
  display: flex;
  flex-direction: column;
  padding: 1.1rem;
  border: 1px solid rgba(91, 67, 57, .16);
  border-radius: 22px;
  background: #f8f4eb;
  color: #4e3932;
  box-shadow: 0 1.5rem 4rem rgba(49, 37, 32, .24);
  overflow: hidden;
  user-select: none;
}
.fp-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: .85rem;
  cursor: grab;
}
.fp-header:active { cursor: grabbing; }
.fp-eyebrow { color: #b05b68; font-size: .58rem; font-weight: 900; letter-spacing: .13em; text-transform: uppercase; }
.fp-header h2 { margin: .12rem 0 .18rem; font: 700 1.35rem/1.1 Georgia, serif; color: #4e3932; }
.fp-header p { margin: 0; color: #8a7468; font-size: .72rem; }
.fp-close { display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border: 1px solid rgba(91, 67, 57, .14); border-radius: 50%; background: #fffdf8; color: inherit; cursor: pointer; flex: 0 0 auto; }
.fp-close:hover { border-color: #b85b69; color: #8f3e4c; }

.fp-grid {
  flex: 1 1 auto;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: .65rem;
  align-content: start;
}
.fp-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: .55rem;
  padding: .95rem .5rem;
  border: 1px solid rgba(91, 67, 57, .13);
  border-radius: 14px;
  background: #fffdf8;
  cursor: pointer;
  transition: border-color .15s ease, background-color .15s ease, transform .12s ease;
}
.fp-card:hover { border-color: #b85b69; background: #f4dfe0; color: #8f3e4c; transform: translateY(-1px); }
.fp-shape { width: 44px; height: 34px; background: linear-gradient(135deg, #e5c3b3, #b85b69); }
.fp-shape--circle { width: 38px; height: 38px; }
.fp-shape--pill { width: 52px; height: 28px; }
.fp-shape--triangle { width: 40px; height: 36px; }
.fp-shape--hexagon { width: 42px; height: 38px; }
.fp-card-label { font-size: .72rem; font-weight: 800; color: inherit; text-align: center; line-height: 1.2; }

.fp-edge { position: absolute; z-index: 5; }
.fp-edge--n { top: 0; left: 8px; right: 8px; height: 6px; cursor: ns-resize; }
.fp-edge--s { bottom: 0; left: 8px; right: 8px; height: 6px; cursor: ns-resize; }
.fp-edge--e { top: 8px; bottom: 8px; right: 0; width: 6px; cursor: ew-resize; }
.fp-edge--w { top: 8px; bottom: 8px; left: 0; width: 6px; cursor: ew-resize; }
.fp-corner { position: absolute; z-index: 6; width: 10px; height: 10px; }
.fp-corner--nw { top: 0; left: 0; cursor: nwse-resize; }
.fp-corner--ne { top: 0; right: 0; cursor: nesw-resize; }
.fp-corner--sw { bottom: 0; left: 0; cursor: nesw-resize; }
.fp-corner--se { bottom: 0; right: 0; cursor: nwse-resize; }
</style>
