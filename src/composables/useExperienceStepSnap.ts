import type Lenis from 'lenis'
import type { VirtualScrollData } from 'lenis'

const STEP_DURATION_S = 0.56
const BOUNDARY_DURATION_S = 0.60
const TAIL_COOLDOWN_MS = 140
const BOUNDARY_SETTLE_MS = 280
const TOUCHPAD_NEW_SWIPE_GAP_MS = 280
const INERTIA_DECAY_WINDOW_MS = 2400
const WHEEL_MIN_DELTA_PX = 3
const INERTIA_TAIL_MAX_DELTA_PX = 36
const REVERSE_CANCEL_MIN_DELTA_PX = 24
const CARD_SETTLE_TOLERANCE_PX = 6

const experienceStepEasing = (t: number) => (
  t < 0.5
    ? 4 * t * t * t
    : 1 - Math.pow(-2 * t + 2, 3) / 2
)

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function useExperienceStepSnap() {
  let lenis: Lenis | null = null
  let programmaticNavigationDepth = 0
  let snapping = false
  let snapDirection: 1 | -1 | 0 = 0
  let lastCompletedDirection: 1 | -1 | 0 = 0
  let lastCompletedAt = 0
  let cooldownUntil = 0
  let boundaryGuardUntil = 0
  let lastTailEventAt = 0
  let lastTailAbsDelta = 0
  let tailUnlockedForGesture = false
  let activeSnapTimer: ReturnType<typeof setTimeout> | null = null

  function clearSnapTimer(): void {
    if (activeSnapTimer) {
      clearTimeout(activeSnapTimer)
      activeSnapTimer = null
    }
  }

  function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  function attachLenis(instance: Lenis): void {
    lenis = instance
  }

  function setStepDatasetFlag(active: boolean): void {
    if (typeof document === 'undefined') return
    if (active) {
      document.documentElement.dataset.expStepActive = '1'
    } else {
      delete document.documentElement.dataset.expStepActive
    }
  }

  function cancelSnap(): void {
    clearSnapTimer()
    setStepDatasetFlag(false)
    if (!lenis || !snapping) {
      snapping = false
      snapDirection = 0
      return
    }
    snapping = false
    snapDirection = 0
    lenis.scrollTo(lenis.scroll, { immediate: true, force: true })
  }

  function setProgrammaticNavigation(active: boolean): void {
    programmaticNavigationDepth = Math.max(
      0,
      programmaticNavigationDepth + (active ? 1 : -1)
    )
    if (active) cancelSnap()
  }

  function glideToY(
    targetY: number,
    direction: 1 | -1,
    durationS: number,
    data: VirtualScrollData,
    landsOnExitEdge = false
  ): boolean {
    if (!lenis) return true
    if (data.event.cancelable) data.event.preventDefault()

    const clampedTarget = Math.max(
      0,
      Math.min(targetY, document.documentElement.scrollHeight - window.innerHeight)
    )

    snapping = true
    snapDirection = direction
    tailUnlockedForGesture = false
    lastTailEventAt = performance.now()
    lastTailAbsDelta = Math.abs(data.deltaY)
    setStepDatasetFlag(true)
    clearSnapTimer()

    const finalizeStep = (cooldownMs: number) => {
      snapping = false
      setStepDatasetFlag(false)
      lastCompletedDirection = direction
      snapDirection = 0
      const now = performance.now()
      lastCompletedAt = now
      cooldownUntil = now + cooldownMs
      if (landsOnExitEdge) {
        boundaryGuardUntil = Math.max(boundaryGuardUntil, now + BOUNDARY_SETTLE_MS)
      }
    }

    // Fallback reset in case Lenis is interrupted externally before onComplete fires
    activeSnapTimer = setTimeout(() => {
      if (snapping) finalizeStep(120)
      activeSnapTimer = null
    }, Math.round(durationS * 1000) + 180)

    lenis.scrollTo(clampedTarget, {
      duration: durationS,
      easing: experienceStepEasing,
      lock: false,
      force: true,
      userData: { experienceStepSnap: direction },
      onComplete: () => {
        clearSnapTimer()
        finalizeStep(TAIL_COOLDOWN_MS)
      }
    })
    return false
  }

  function handleVirtualScroll(data: VirtualScrollData): boolean {
    if (!lenis) return true
    if (data.event.type !== 'wheel') {
      if (data.event.type === 'touchstart') cancelSnap()
      return true
    }
    if (Math.abs(data.deltaY) <= Math.abs(data.deltaX)) return true
    if (programmaticNavigationDepth > 0 || prefersReducedMotion()) return true
    if (window.innerWidth <= 900) return true

    const exp = document.getElementById('experience')
    if (!exp) return true
    if (
      exp.classList.contains('is-editor-preview')
      || exp.classList.contains('is-touch-natural-flow')
    ) {
      return true
    }

    const cards = exp.querySelectorAll('.exp-card')
    const count = cards.length
    if (count < 2) return true

    const vh = window.innerHeight
    if (vh <= 0) return true

    const now = performance.now()
    const absDelta = Math.abs(data.deltaY)
    const dir: 1 | -1 = data.deltaY > 0 ? 1 : -1

    if (snapping) {
      lastTailEventAt = now
      lastTailAbsDelta = absDelta
      // Ignore tiny reverse micro-jitter (touchpad springback) so active upward/downward snaps never cancel mid-glide
      if (dir === snapDirection || absDelta < REVERSE_CANCEL_MIN_DELTA_PX) {
        if (data.event.cancelable) data.event.preventDefault()
        return false
      }
      cancelSnap()
    }

    const expRect = exp.getBoundingClientRect()
    const cardH = expRect.height > 0 ? expRect.height / count : vh
    const currentY = window.scrollY
    const expTopY = Math.round(expRect.top + currentY)
    const lastStopOffset = (count - 1) * cardH
    const relY = currentY - expTopY

    const gapSinceLastTail = now - lastTailEventAt
    const isRisingEdge = absDelta >= 12 && absDelta > lastTailAbsDelta + 2
    if (
      lastCompletedDirection !== dir
      || gapSinceLastTail >= TOUCHPAD_NEW_SWIPE_GAP_MS
      || isRisingEdge
      || absDelta >= INERTIA_TAIL_MAX_DELTA_PX
    ) {
      tailUnlockedForGesture = true
    }

    // Only suppress continuous monotonically shrinking inertia tails right after a snap; never lock out paused or rising swipes
    const isDecayingTail =
      !tailUnlockedForGesture
      && lastCompletedDirection === dir
      && (now - lastCompletedAt) < INERTIA_DECAY_WINDOW_MS
      && absDelta < INERTIA_TAIL_MAX_DELTA_PX
      && absDelta <= lastTailAbsDelta + 1.5
    if (
      relY >= -CARD_SETTLE_TOLERANCE_PX
      && relY <= lastStopOffset + CARD_SETTLE_TOLERANCE_PX
    ) {
      if (isDecayingTail) {
        lastTailEventAt = now
        lastTailAbsDelta = absDelta
        if (data.event.cancelable) data.event.preventDefault()
        return false
      }
      if (!tailUnlockedForGesture && now < cooldownUntil && dir === lastCompletedDirection) {
        lastTailEventAt = now
        lastTailAbsDelta = absDelta
        if (data.event.cancelable) data.event.preventDefault()
        return false
      }
      if (absDelta < WHEEL_MIN_DELTA_PX) {
        if (data.event.cancelable) data.event.preventDefault()
        return false
      }
    } else if (absDelta < WHEEL_MIN_DELTA_PX) {
      return true
    }

    // 1) Entering Experience cleanly from SHS above when scrolling down into top half of viewport
    if (dir > 0 && relY < -CARD_SETTLE_TOLERANCE_PX && expRect.top <= vh * 0.55 && expRect.top > 0) {
      return glideToY(expTopY, 1, BOUNDARY_DURATION_S, data, true)
    }

    // 2) Returning cleanly to Last Experience card when scrolling up from upper edge of Certificate
    if (dir < 0 && relY > lastStopOffset + CARD_SETTLE_TOLERANCE_PX) {
      const cert = document.getElementById('certificate')
      const certRect = cert?.getBoundingClientRect()
      if (certRect && certRect.top >= -vh * 0.35 && certRect.top <= vh * 0.92) {
        return glideToY(expTopY + lastStopOffset, -1, BOUNDARY_DURATION_S, data, true)
      }
      return true
    }

    // 3) Outside Experience sticky travel range — leave other sections untouched
    if (relY < -CARD_SETTLE_TOLERANCE_PX || relY > lastStopOffset + CARD_SETTLE_TOLERANCE_PX) {
      return true
    }

    // 4) Inside Experience [0 .. count - 1]: strict 1-card step transitions (never stop mid-page)
    const rawProgress = clamp(relY / cardH, 0, count - 1)
    const nearestIndex = Math.round(rawProgress)
    const atRestStop = Math.abs(relY - nearestIndex * cardH) <= CARD_SETTLE_TOLERANCE_PX

    // Extra boundary settle guard at Card 0 (up -> SHS) and Last Card (down -> Certificate)
    const exitingBoundary =
      atRestStop
      && ((dir < 0 && nearestIndex === 0) || (dir > 0 && nearestIndex === count - 1))
    if (exitingBoundary && !tailUnlockedForGesture && now < boundaryGuardUntil) {
      lastTailEventAt = now
      lastTailAbsDelta = absDelta
      if (data.event.cancelable) data.event.preventDefault()
      return false
    }

    if (dir > 0) {
      if (atRestStop) {
        if (nearestIndex < count - 1) {
          const nextIdx = nearestIndex + 1
          return glideToY(expTopY + nextIdx * cardH, 1, STEP_DURATION_S, data, nextIdx === count - 1)
        }
        // Last Experience card -> glide cleanly onto Certificate so bottom never hangs halfway
        const cert = document.getElementById('certificate')
        if (cert) {
          const certTopY = Math.floor(cert.getBoundingClientRect().top + currentY)
          return glideToY(certTopY, 1, BOUNDARY_DURATION_S, data)
        }
        return true
      }
      const nextIndex = clamp(Math.ceil(rawProgress), 0, count - 1)
      return glideToY(expTopY + nextIndex * cardH, 1, STEP_DURATION_S, data, nextIndex === count - 1)
    }

    // Scrolling UP inside Experience
    if (atRestStop) {
      if (nearestIndex > 0) {
        const prevIdx = nearestIndex - 1
        return glideToY(expTopY + prevIdx * cardH, -1, STEP_DURATION_S, data, prevIdx === 0)
      }
      // First Experience card -> glide cleanly back up to SHS
      const shs = document.getElementById('shs-section')
      if (shs) {
        const shsTopY = Math.floor(shs.getBoundingClientRect().top + currentY)
        return glideToY(shsTopY, -1, BOUNDARY_DURATION_S, data)
      }
      return true
    }
    const prevIndex = clamp(Math.floor(rawProgress), 0, count - 1)
    return glideToY(expTopY + prevIndex * cardH, -1, STEP_DURATION_S, data, prevIndex === 0)
  }

  function destroy(): void {
    cancelSnap()
    programmaticNavigationDepth = 0
    lastCompletedDirection = 0
    lastCompletedAt = 0
    cooldownUntil = 0
    boundaryGuardUntil = 0
    lastTailEventAt = 0
    lastTailAbsDelta = 0
    tailUnlockedForGesture = false
    lenis = null
  }

  return {
    attachLenis,
    destroy,
    handleVirtualScroll,
    setProgrammaticNavigation
  }
}
