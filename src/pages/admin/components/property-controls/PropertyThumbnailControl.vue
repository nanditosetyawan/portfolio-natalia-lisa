<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { isVideoMediaSource, videoPosterSrc } from '../../../../utils/videoMediaPlayer'

const props = defineProps<{ modelValue: string | number | boolean | null; disabled?: boolean; label?: string }>()
const loadFailed = ref(false)
const isVideo = computed(() => typeof props.modelValue === 'string' && isVideoMediaSource(props.modelValue))

watch(() => props.modelValue, () => { loadFailed.value = false })
</script>

<template>
  <figure class="media-thumbnail" :class="{ empty: !modelValue || loadFailed }" aria-live="polite">
    <video
      v-if="isVideo && typeof modelValue === 'string' && modelValue && !loadFailed"
      :src="videoPosterSrc(modelValue)"
      muted
      preload="metadata"
      playsinline
      @loadeddata="loadFailed = false"
      @error="loadFailed = true"
    />
    <img
      v-else-if="typeof modelValue === 'string' && modelValue && !loadFailed"
      :src="modelValue"
      :alt="`${label ?? 'Selected media'} preview`"
      @load="loadFailed = false"
      @error="loadFailed = true"
    />
    <span v-else>{{ modelValue ? 'Media unavailable' : 'No media assigned' }}</span>
  </figure>
</template>

<style scoped>
.media-thumbnail { width: 100%; height: 108px; margin: 0; overflow: hidden; display: grid; place-items: center; border: 1px solid rgba(73,54,47,.16); border-radius: 12px; background: linear-gradient(135deg,#fffaf4,#eee5d9); }
.media-thumbnail img,
.media-thumbnail video { width: 100%; height: 100%; object-fit: cover; display: block; }
.media-thumbnail span { color: #927a6f; font-size: .68rem; font-weight: 700; }
</style>
