<script setup lang="ts">
import { computed, ref, nextTick, watch } from 'vue'
import { useSnapshotDomReapply } from '../editor/propertyRuntime'
import { isVideoMediaSource, syncVideoContainerDom } from '../utils/videoMediaPlayer'
const props = defineProps<{
  frameId: string
  source: string
  alt: string
  objectPosition?: string
  objectFit?: 'scale-down' | 'cover' | 'contain'
  omitEditorId?: boolean
}>()

const imageRef = ref<HTMLImageElement | null>(null)
const videoHostRef = ref<HTMLElement | null>(null)
const naturalWidth = ref(0)
const naturalHeight = ref(0)
useSnapshotDomReapply()

const isVideoSource = computed(() => isVideoMediaSource(props.source))

const imageStyle = computed(() => ({
  objectPosition: props.objectPosition ?? 'center center',
  ...(props.objectFit ? { objectFit: props.objectFit } : {})
}))

function onImageLoad(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  naturalWidth.value = image.naturalWidth
  naturalHeight.value = image.naturalHeight
}

watch(() => props.source, async () => {
  naturalWidth.value = 0
  naturalHeight.value = 0
  await nextTick()
  if (imageRef.value?.complete && imageRef.value.naturalWidth) {
    naturalWidth.value = imageRef.value.naturalWidth
    naturalHeight.value = imageRef.value.naturalHeight
  }
})

watch(
  [() => props.source, () => props.alt, () => props.objectPosition, () => props.objectFit, videoHostRef],
  () => {
    if (!isVideoSource.value || !props.source || !videoHostRef.value) return
    syncVideoContainerDom(videoHostRef.value, {
      source: props.source,
      label: props.alt,
      objectFit: props.objectFit,
      objectPosition: props.objectPosition,
      onMetadata: (width, height) => {
        naturalWidth.value = width
        naturalHeight.value = height
      }
    })
  },
  { immediate: true, flush: 'post' }
)
</script>

<template>
  <div
    class="photo-area-boundary"
    :data-frame-id="frameId"
    :data-photo-area-id="omitEditorId ? undefined : frameId"
  >
    <div
      v-if="source && isVideoSource"
      ref="videoHostRef"
      class="photo-area-image photo-area-video"
      :data-natural-width="naturalWidth || undefined"
      :data-natural-height="naturalHeight || undefined"
    />
    <img
      v-else-if="source"
      ref="imageRef"
      class="photo-area-image"
      :src="source"
      :alt="alt"
      loading="lazy"
      decoding="async"
      :style="imageStyle"
      :data-natural-width="naturalWidth || undefined"
      :data-natural-height="naturalHeight || undefined"
      @load="onImageLoad"
    />
    <slot v-else />
  </div>
</template>

<style scoped>
.photo-area-boundary {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  /* overflow: hidden removed to allow alpha-aware shadows to bleed outside bounds */
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.photo-area-image {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
</style>
