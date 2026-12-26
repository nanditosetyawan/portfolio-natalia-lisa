export function isVideoMediaSource(
  source: string | null | undefined,
  mimeType?: string | null
): boolean {
  if (mimeType && mimeType.trim().toLowerCase().startsWith('video/')) return true
  if (typeof source !== 'string') return false
  const trimmed = source.trim()
  if (!trimmed) return false
  if (/^data:video\//i.test(trimmed)) return true
  const withoutHashAndQuery = trimmed.split(/[?#]/)[0] ?? ''
  return /\.(mp4|webm|mov|m4v|ogv)$/i.test(withoutHashAndQuery)
}

export function videoPosterSrc(source: string | null | undefined): string {
  if (typeof source !== 'string') return ''
  const trimmed = source.trim()
  if (!trimmed) return ''
  if (trimmed.includes('#') || /^data:|^blob:/i.test(trimmed)) return trimmed
  return `${trimmed}#t=0.01`
}

const THIN_PLAY_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="8 5 19 12 8 19 8 5"></polygon></svg>'

const THIN_PAUSE_ICON =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="9" y1="5" x2="9" y2="19"></line><line x1="15" y1="5" x2="15" y2="19"></line></svg>'

const MINIMAL_EXPAND_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>'

const LIGHTBOX_CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>'

const LIGHTBOX_MUTE_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>'

const LIGHTBOX_SOUND_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>'

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const whole = Math.floor(seconds)
  const mins = Math.floor(whole / 60)
  const secs = whole % 60
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`
}

let activeModalCleanup: (() => void) | null = null

export function openVideoFullscreenModal(source: string, label = 'Video', startTime = 0): void {
  if (typeof document === 'undefined' || !source.trim()) return
  activeModalCleanup?.()

  const backdrop = document.createElement('div')
  backdrop.className = 'video-lightbox-backdrop is-controls-visible'
  backdrop.setAttribute('role', 'dialog')
  backdrop.setAttribute('aria-modal', 'true')
  backdrop.setAttribute('aria-label', label || 'Fullscreen video player')

  const stage = document.createElement('div')
  stage.className = 'video-lightbox-stage'

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'video-lightbox-close'
  closeBtn.setAttribute('aria-label', 'Tutup pemutar video')
  closeBtn.innerHTML = LIGHTBOX_CLOSE_ICON

  const video = document.createElement('video')
  video.className = 'video-lightbox-player'
  video.src = source
  video.playsInline = true
  video.controls = false
  video.disablePictureInPicture = true
  video.setAttribute('controlslist', 'nodownload noplaybackrate')
  video.addEventListener('contextmenu', (event) => event.preventDefault())

  const controls = document.createElement('div')
  controls.className = 'video-lightbox-controls'

  const playPauseBtn = document.createElement('button')
  playPauseBtn.type = 'button'
  playPauseBtn.className = 'video-lightbox-btn'
  playPauseBtn.setAttribute('aria-label', 'Play or pause')
  playPauseBtn.innerHTML = THIN_PAUSE_ICON

  const seek = document.createElement('input')
  seek.type = 'range'
  seek.className = 'video-lightbox-seek'
  seek.min = '0'
  seek.max = '100'
  seek.step = '0.1'
  seek.value = '0'
  seek.setAttribute('aria-label', 'Video timeline')

  const timeLabel = document.createElement('span')
  timeLabel.className = 'video-lightbox-time'
  timeLabel.textContent = '0:00 / 0:00'

  const muteBtn = document.createElement('button')
  muteBtn.type = 'button'
  muteBtn.className = 'video-lightbox-btn'
  muteBtn.setAttribute('aria-label', 'Mute or unmute')
  muteBtn.innerHTML = LIGHTBOX_SOUND_ICON

  controls.append(playPauseBtn, seek, timeLabel, muteBtn)
  stage.append(video, closeBtn, controls)
  backdrop.append(stage)
  document.body.append(backdrop)

  let hideTimer: number | null = null
  const scheduleHideControls = () => {
    if (hideTimer !== null) window.clearTimeout(hideTimer)
    backdrop.classList.add('is-controls-visible')
    if (!video.paused && !video.ended) {
      hideTimer = window.setTimeout(() => {
        backdrop.classList.remove('is-controls-visible')
      }, 2200)
    }
  }

  const syncPlayUi = () => {
    playPauseBtn.innerHTML = video.paused || video.ended ? THIN_PLAY_ICON : THIN_PAUSE_ICON
    scheduleHideControls()
  }

  const syncTimeUi = () => {
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0
    seek.max = String(duration || 100)
    seek.value = String(video.currentTime || 0)
    timeLabel.textContent = `${formatTime(video.currentTime)} / ${formatTime(duration)}`
  }

  const togglePlay = () => {
    if (video.paused || video.ended) {
      void video.play().catch(() => {})
    } else {
      video.pause()
    }
  }

  video.addEventListener('loadedmetadata', () => {
    if (startTime > 0 && Number.isFinite(video.duration)) {
      video.currentTime = Math.min(startTime, Math.max(0, video.duration - 0.1))
    }
    syncTimeUi()
  })
  video.addEventListener('timeupdate', syncTimeUi)
  video.addEventListener('play', syncPlayUi)
  video.addEventListener('pause', syncPlayUi)
  video.addEventListener('ended', syncPlayUi)
  video.addEventListener('click', togglePlay)
  playPauseBtn.addEventListener('click', togglePlay)
  seek.addEventListener('input', () => {
    video.currentTime = Number(seek.value) || 0
    scheduleHideControls()
  })
  muteBtn.addEventListener('click', () => {
    video.muted = !video.muted
    muteBtn.innerHTML = video.muted ? LIGHTBOX_MUTE_ICON : LIGHTBOX_SOUND_ICON
    scheduleHideControls()
  })

  const onMouseActivity = () => scheduleHideControls()
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      cleanup()
    } else if (event.key === ' ') {
      event.preventDefault()
      togglePlay()
    }
  }

  stage.addEventListener('mousemove', onMouseActivity)
  stage.addEventListener('pointermove', onMouseActivity)
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) cleanup()
  })
  closeBtn.addEventListener('click', () => cleanup())
  window.addEventListener('keydown', onKeyDown)

  const cleanup = () => {
    if (hideTimer !== null) window.clearTimeout(hideTimer)
    video.pause()
    window.removeEventListener('keydown', onKeyDown)
    backdrop.remove()
    if (activeModalCleanup === cleanup) activeModalCleanup = null
  }

  activeModalCleanup = cleanup
  void video.play().catch(() => syncPlayUi())
}

export interface SyncVideoDomOptions {
  source: string
  label: string
  objectFit?: string
  objectPosition?: string
  onMetadata?: (width: number, height: number) => void
}

export function syncVideoContainerDom(host: HTMLElement, options: SyncVideoDomOptions): HTMLVideoElement {
  host.classList.add('video-media-wrap')

  let video = host.querySelector<HTMLVideoElement>(':scope > video.video-media-el')
  let playBtn = host.querySelector<HTMLButtonElement>(':scope > button.video-media-play-btn')
  let expandBtn = host.querySelector<HTMLButtonElement>(':scope > button.video-media-expand-btn')

  if (!video || !playBtn || !expandBtn) {
    host.textContent = ''

    video = document.createElement('video')
    video.className = 'video-media-el'
    video.preload = 'metadata'
    video.playsInline = true
    video.controls = false
    video.autoplay = false
    video.loop = false
    video.disablePictureInPicture = true
    video.setAttribute('controlslist', 'nodownload noplaybackrate')
    video.addEventListener('contextmenu', (event) => event.preventDefault())

    playBtn = document.createElement('button')
    playBtn.type = 'button'
    playBtn.className = 'video-media-play-btn'
    playBtn.setAttribute('aria-label', 'Play or pause video')
    playBtn.innerHTML = THIN_PLAY_ICON

    expandBtn = document.createElement('button')
    expandBtn.type = 'button'
    expandBtn.className = 'video-media-expand-btn'
    expandBtn.setAttribute('aria-label', 'Perbesar video')
    expandBtn.title = 'Perbesar video'
    expandBtn.innerHTML = MINIMAL_EXPAND_ICON

    const syncPlayingState = () => {
      const playing = !video!.paused && !video!.ended
      host.classList.toggle('is-playing', playing)
      playBtn!.innerHTML = playing ? THIN_PAUSE_ICON : THIN_PLAY_ICON
    }

    const toggleInlinePlay = (event: Event) => {
      if (host.closest('[data-editor-mode="true"]')) return
      event.stopPropagation()
      if (video!.paused || video!.ended) {
        void video!.play().catch(() => {})
      } else {
        video!.pause()
      }
    }

    video.addEventListener('play', syncPlayingState)
    video.addEventListener('pause', syncPlayingState)
    video.addEventListener('ended', syncPlayingState)
    video.addEventListener('click', toggleInlinePlay)
    playBtn.addEventListener('click', toggleInlinePlay)
    expandBtn.addEventListener('click', (event) => {
      if (host.closest('[data-editor-mode="true"]')) return
      event.stopPropagation()
      const current = video!.currentTime || 0
      const activeSrc = host.dataset.videoSource || video!.currentSrc || video!.src
      const activeLabel = host.dataset.videoLabel || 'Video'
      video!.pause()
      openVideoFullscreenModal(activeSrc, activeLabel, current)
    })

    video.addEventListener('loadedmetadata', () => {
      if (video!.videoWidth && video!.videoHeight) {
        host.dataset.naturalWidth = String(video!.videoWidth)
        host.dataset.naturalHeight = String(video!.videoHeight)
        options.onMetadata?.(video!.videoWidth, video!.videoHeight)
      }
    })

    host.append(video, playBtn, expandBtn)
  }

  host.dataset.videoSource = options.source
  host.dataset.videoLabel = options.label
  video.style.objectFit = options.objectFit || 'cover'
  video.style.objectPosition = options.objectPosition || '50% 50%'

  const nextSrc = videoPosterSrc(options.source)
  if (nextSrc && video.dataset.rawSrc !== nextSrc) {
    video.dataset.rawSrc = nextSrc
    video.src = nextSrc
  }

  return video
}
