import type {
  EditorInstance,
  EditorInstanceType,
  EditorSnapshot,
  SnapshotMediaReference
} from '../types/editorSnapshot'
import { resolveMediaSource } from '../repositories/mediaRepository'
import { findDecorationMotif } from '../editor/decorationCatalog'
import { isVideoMediaSource, syncVideoContainerDom } from '../utils/videoMediaPlayer'

export interface DynamicInstanceRuntimeOptions {
  resolveMediaUrl?: (assetId: string, reference: SnapshotMediaReference) => string
}

interface DynamicInstanceRenderContext {
  root: HTMLElement
  element: HTMLElement
  instance: EditorInstance
  snapshot: EditorSnapshot
  options: DynamicInstanceRuntimeOptions
}

interface DynamicInstanceRenderer {
  type: EditorInstanceType
  tagName: string
  create: (instance: EditorInstance) => HTMLElement
  update: (context: DynamicInstanceRenderContext) => void
}

export interface DynamicInstanceRenderResult {
  created: string[]
  updated: string[]
  removed: string[]
  missingSections: string[]
}

const renderers = new Map<EditorInstanceType, DynamicInstanceRenderer>()
const dynamicLayerAttribute = 'snapshotInstanceLayer'
const decorationLayerAttribute = 'snapshotDecorationLayer'

export function registerDynamicInstanceRenderer(renderer: DynamicInstanceRenderer): void {
  if (renderers.has(renderer.type)) throw new Error(`Dynamic instance renderer already registered: ${renderer.type}`)
  renderers.set(renderer.type, renderer)
}

export function registeredDynamicInstanceTypes(): EditorInstanceType[] {
  return [...renderers.keys()]
}

function sectionRoot(root: HTMLElement, sectionId: string): HTMLElement | null {
  if (root.dataset.editorSectionId === sectionId) return root
  return [...root.querySelectorAll<HTMLElement>('[data-editor-section-id]')]
    .find((element) => element.dataset.editorSectionId === sectionId) ?? null
}

function sectionBaseZIndex(section: HTMLElement): number {
  return [...section.querySelectorAll<HTMLElement>('*')].reduce((highest, element) => {
    if (element.closest('[data-snapshot-instance-layer], [data-snapshot-decoration-layer]')) return highest
    const value = Number.parseInt(getComputedStyle(element).zIndex, 10)
    return Number.isFinite(value) ? Math.max(highest, value) : highest
  }, 0)
}

// Decoration x/y/width/height are authored on the 1440px laptop canvas. On fluid desktop/tablet/
// touch-desktop widths (>= 768px, outside Admin Editor) each decoration's center is mapped by
// (hostWidth/1440, hostHeight/refHeight) while size uses min(sx, sy) so SVGs never stretch and
// no CSS zoom/transform is placed on the layer (preserving Bring Front / Send Back z-index interleaving).
const DECORATION_DESIGN_WIDTH = 1440
const DECORATION_MIN_SCALED_WIDTH = 768
const DECORATION_MAX_SCALE_X = 1.35
const DECORATION_MAX_SCALE_Y = 1.2
const DECORATION_SECTION_REF_HEIGHT: Record<string, number> = {
  portfolio: 760,
  about: 832,
  education: 808,
  college: 760,
  shs: 960,
  experience: 760,
  certificate: 836,
  contact: 912,
  'contact-detail': 760,
  'text-me': 760
}
const FROZEN_EXPERIENCE_SEED_IDS = new Set([
  'decor-experience-syringe',
  'decor-experience-ecg',
  'decor-experience-dots',
  'decor-experience-circle'
])
const EXPERIENCE_EDITOR_TITLE_HEIGHT = 196
const EXPERIENCE_EDITOR_CARD_HEIGHT = 540
const EXPERIENCE_FROZEN_REF_HEIGHT = 900
const EXPERIENCE_CARD_0_TOP_SAFE_Y = 140
const decorationScaleObservers = new WeakMap<HTMLElement, ResizeObserver>()

function parsePixelMetric(value: number | string | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const match = value.trim().match(/^(-?\d+(?:\.\d+)?)(?:px)?$/i)
    if (match) return Number(match[1])
  }
  return fallback
}

interface ExperienceCardDecorationSlot {
  cardIndex: number
  offsetFromNaturalCenter: number
}

function resolveExperienceElementSlots(
  element: HTMLElement,
  cardCount: number,
  isDecoration: boolean
): ExperienceCardDecorationSlot[] {
  if (cardCount <= 0) return []
  const baseY = Number(isDecoration ? element.dataset.decorBaseY : element.dataset.instanceBaseY)
  const baseH = Number(isDecoration ? element.dataset.decorBaseH : element.dataset.instanceBaseH)
  if (!Number.isFinite(baseY) || !Number.isFinite(baseH)) return []
  const id = element.dataset.snapshotInstanceId ?? ''
  if (isDecoration && FROZEN_EXPERIENCE_SEED_IDS.has(id) && baseY <= 920) return []
  const elTop = baseY
  const elBottom = baseY + Math.max(1, baseH)
  // Keep decorations placed purely inside the top Experience title bar pinned statically
  if (isDecoration && elBottom <= EXPERIENCE_EDITOR_TITLE_HEIGHT) return []

  const slots: ExperienceCardDecorationSlot[] = []
  for (let cardIndex = 0; cardIndex < cardCount; cardIndex += 1) {
    const cardTop = EXPERIENCE_EDITOR_TITLE_HEIGHT + cardIndex * EXPERIENCE_EDITOR_CARD_HEIGHT
    const cardBottom = cardTop + EXPERIENCE_EDITOR_CARD_HEIGHT
    if (elBottom > cardTop && elTop < cardBottom) {
      const naturalCenterY = cardTop + 0.5 * EXPERIENCE_EDITOR_CARD_HEIGHT
      slots.push({
        cardIndex,
        offsetFromNaturalCenter: (baseY + baseH / 2) - naturalCenterY
      })
    }
  }
  if (slots.length > 0) return slots

  // Below last card (or edge-case overflow): bind to nearest boundary card
  const fallbackIndex = elBottom <= EXPERIENCE_EDITOR_TITLE_HEIGHT ? 0 : cardCount - 1
  const naturalCenterY = EXPERIENCE_EDITOR_TITLE_HEIGHT + (fallbackIndex + 0.5) * EXPERIENCE_EDITOR_CARD_HEIGHT
  return [{
    cardIndex: fallbackIndex,
    offsetFromNaturalCenter: (baseY + baseH / 2) - naturalCenterY
  }]
}

function isStickyDesktopExperienceHost(host: HTMLElement): boolean {
  if (!host.closest('.experience-section')) return false
  if (host.closest('.experience-section.is-editor-preview, .experience-section.is-touch-natural-flow')) return false
  return typeof window === 'undefined' || window.innerWidth > 900
}

export function applyExperienceStickyDecorations(
  section: HTMLElement,
  progress: number,
  stickyHeight: number,
  cardCount: number,
  stickyCardCenter: number,
  cardOffsetScale: number
): void {
  if (section.closest('[data-editor-mode="true"]') || section.classList.contains('is-editor-preview') || section.classList.contains('is-touch-natural-flow')) return
  const stageSlidePx = Math.round(Math.max(44, Math.min(84, stickyHeight * 0.085)))
  const halfCardVisual = 0.5 * EXPERIENCE_EDITOR_CARD_HEIGHT * cardOffsetScale

  const syncLayer = (selector: string, isDecoration: boolean) => {
    const layer = section.querySelector<HTMLElement>(selector)
    if (!layer) return
    for (const child of layer.children) {
      if (!(child instanceof HTMLElement) || !child.dataset.snapshotInstanceId) continue
      const slots = resolveExperienceElementSlots(child, cardCount, isDecoration)
      if (!slots.length) {
        delete child.dataset.decorCardTracked
        child.style.clipPath = ''
        continue
      }
      child.dataset.decorCardTracked = 'true'
      const xRaw = Number(isDecoration ? (child.dataset.decorScaledX ?? child.dataset.decorBaseX) : child.dataset.instanceBaseX)
      const x = Number.isFinite(xRaw) ? xRaw : 0
      const baseH = Number.parseFloat(child.style.height) || Number(isDecoration ? child.dataset.decorBaseH : child.dataset.instanceBaseH) || 0

      // When an element spans across a seam (Card i bottom & Card i+1 top), show the slice matching the active/brightest card
      let chosen = slots[0]!
      let chosenAlpha = -1
      let chosenDelta = 0
      for (const slot of slots) {
        const delta = progress - slot.cardIndex
        const alpha = delta >= 0 ? Math.max(0, 1 - delta / 0.42) : Math.max(0, 1 - (-delta) / 0.56)
        if (alpha > chosenAlpha) {
          chosen = slot
          chosenAlpha = alpha
          chosenDelta = delta
        }
      }

      const slideY = -Math.max(-1, Math.min(1, chosenDelta)) * stageSlidePx
      const stickyY = stickyCardCenter + chosen.offsetFromNaturalCenter * cardOffsetScale - baseH / 2 + slideY
      const cardFrameTop = stickyCardCenter - halfCardVisual + slideY
      const cardFrameBottom = stickyCardCenter + halfCardVisual + slideY
      const topLimit = chosen.cardIndex === 0 ? (EXPERIENCE_CARD_0_TOP_SAFE_Y + slideY) : cardFrameTop
      const clipTop = chosen.cardIndex > 0 || slots.length > 1 ? Math.max(0, topLimit - stickyY) : 0
      const clipBottom = chosen.cardIndex < cardCount - 1 ? Math.max(0, (stickyY + baseH) - cardFrameBottom) : 0

      const baseOpacity = Number(child.dataset.instanceBaseOpacity ?? 1)
      const effectiveAlpha = Number(((Number.isFinite(baseOpacity) ? baseOpacity : 1) * chosenAlpha).toFixed(3))
      child.style.translate = `${x}px ${Number(stickyY.toFixed(2))}px`
      child.style.clipPath = clipTop > 0.5 || clipBottom > 0.5
        ? `inset(${clipTop.toFixed(2)}px 0px ${clipBottom.toFixed(2)}px 0px)`
        : ''
      child.style.opacity = String(effectiveAlpha)
      child.style.visibility = effectiveAlpha <= 0.01 ? 'hidden' : 'visible'
      child.style.pointerEvents = !isDecoration && effectiveAlpha > 0.1 ? 'auto' : 'none'
    }
  }

  syncLayer('[data-snapshot-decoration-layer="experience"]', true)
  syncLayer('[data-snapshot-instance-layer="experience"]', false)
}

export function clearExperienceStickyDecorations(section: HTMLElement): void {
  let hadTracked = false
  for (const selector of ['[data-snapshot-decoration-layer="experience"]', '[data-snapshot-instance-layer="experience"]']) {
    const layer = section.querySelector<HTMLElement>(selector)
    if (!layer) continue
    for (const child of layer.children) {
      if (child instanceof HTMLElement && child.dataset.decorCardTracked) {
        delete child.dataset.decorCardTracked
        child.style.clipPath = ''
        child.style.opacity = child.dataset.instanceBaseOpacity ?? ''
        child.style.visibility = ''
        child.style.pointerEvents = selector.includes('decoration') ? 'none' : 'auto'
        hadTracked = true
      }
    }
  }
  if (hadTracked) syncDecorationLayers(section)
}

function syncDecorationScale(layer: HTMLElement): void {
  if (layer.closest('[data-editor-mode="true"]')) return
  const host = layer.parentElement
  if (!host) return
  const width = host.offsetWidth
  const height = host.offsetHeight
  const sectionId = layer.dataset[decorationLayerAttribute] ?? ''
  const isZoomedStaticSection = Boolean(host.closest('.guest-home.is-stage-scaled'))
    && !host.closest('.experience-section')
  const stickyExp = sectionId === 'experience' && isStickyDesktopExperienceHost(host)
  const isZoomedExpStage = stickyExp && Boolean(host.closest('.guest-home.is-stage-scaled'))
  const compactTouch = typeof window !== 'undefined'
    && window.matchMedia?.('(pointer: coarse)').matches === true
    && window.innerHeight <= 500
    && !document.documentElement.classList.contains('is-touch-desktop-mode')
  const shouldScale = !isZoomedStaticSection && !isZoomedExpStage && width >= DECORATION_MIN_SCALED_WIDTH && height > 0 && !compactTouch
  const sx = shouldScale ? Math.min(DECORATION_MAX_SCALE_X, width / DECORATION_DESIGN_WIDTH) : 1
  const isNaturalFlowExperience = sectionId === 'experience'
    && Boolean(host.closest('.experience-section.is-touch-natural-flow'))
  const isFixedAspectSection = sectionId === 'certificate'
  const refH = DECORATION_SECTION_REF_HEIGHT[sectionId] ?? 900
  const sy = shouldScale && !isNaturalFlowExperience
    ? (isFixedAspectSection ? Math.min(DECORATION_MAX_SCALE_Y, sx) : Math.min(DECORATION_MAX_SCALE_Y, height / refH))
    : 1
  const sizeScale = Math.min(sx, sy)
  const isIdentity = Math.abs(sx - 1) < 0.002 && Math.abs(sy - 1) < 0.002
  const cardCount = stickyExp ? Math.max(1, host.querySelectorAll('.exp-card').length) : 0
  const frozenSy = stickyExp && height > 0 ? height / EXPERIENCE_FROZEN_REF_HEIGHT : sy

  for (const child of layer.children) {
    if (!(child instanceof HTMLElement) || child.dataset.snapshotInstanceType !== 'decoration') continue
    const baseX = Number(child.dataset.decorBaseX)
    const baseY = Number(child.dataset.decorBaseY)
    const baseW = Number(child.dataset.decorBaseW)
    const baseH = Number(child.dataset.decorBaseH)
    if (!Number.isFinite(baseX) || !Number.isFinite(baseY) || !Number.isFinite(baseW) || !Number.isFinite(baseH)) continue
    const nextW = isIdentity ? baseW : Number((baseW * sizeScale).toFixed(2))
    const nextH = isIdentity ? baseH : Number((baseH * sizeScale).toFixed(2))
    const nextX = isIdentity ? baseX : Number(((baseX + baseW / 2) * sx - nextW / 2).toFixed(2))
    const isCardTracked = stickyExp && resolveExperienceElementSlots(child, cardCount, true).length > 0
    const effectiveSy = stickyExp && !isCardTracked ? frozenSy : sy
    const nextY = (Math.abs(effectiveSy - 1) < 0.002 && isIdentity)
      ? baseY
      : Number(((baseY + baseH / 2) * effectiveSy - nextH / 2).toFixed(2))
    child.style.width = `${nextW}px`
    child.style.height = `${nextH}px`
    child.dataset.decorScaledX = String(nextX)
    if (isCardTracked) {
      child.dataset.decorCardTracked = 'true'
      continue
    }
    delete child.dataset.decorCardTracked
    child.style.translate = `${nextX}px ${nextY}px`
  }
  if (stickyExp) {
    const expSection = host.closest<HTMLElement>('.experience-section') ?? host
    expSection.dispatchEvent(new CustomEvent('experience-decor-sync'))
  }
}

export function syncDecorationLayers(root: HTMLElement): void {
  if (root.closest('[data-editor-mode="true"]') || root.dataset.editorMode === 'true') return
  for (const layer of root.querySelectorAll<HTMLElement>('[data-snapshot-decoration-layer]')) {
    syncDecorationScale(layer)
  }
  const expSection = root.classList.contains('experience-section')
    ? root
    : root.querySelector<HTMLElement>('.experience-section')
  if (expSection && !expSection.classList.contains('is-editor-preview') && !expSection.classList.contains('is-touch-natural-flow')) {
    expSection.dispatchEvent(new CustomEvent('experience-decor-sync'))
  }
}

function watchDecorationScale(layer: HTMLElement): void {
  if (layer.closest('[data-editor-mode="true"]')) return
  if (decorationScaleObservers.has(layer) || typeof ResizeObserver === 'undefined' || !layer.parentElement) return
  const observer = new ResizeObserver(() => syncDecorationScale(layer))
  observer.observe(layer.parentElement)
  decorationScaleObservers.set(layer, observer)
}

function unwatchDecorationScale(layer: HTMLElement): void {
  decorationScaleObservers.get(layer)?.disconnect()
  decorationScaleObservers.delete(layer)
}

function decorationLayer(section: HTMLElement, sectionId: string): HTMLElement {
  // Host Experience layers inside .exp-sticky-stage so coordinates, zoom, and z-index match Admin Editor 1:1.
  const host = sectionId === 'experience'
    ? (section.querySelector<HTMLElement>('.exp-sticky-stage') ?? section.querySelector<HTMLElement>('.exp-sticky-viewport') ?? section)
    : section
  const existing = [...host.children].find((element): element is HTMLElement =>
    element instanceof HTMLElement && element.dataset[decorationLayerAttribute] === sectionId
  )
  if (existing) {
    existing.style.zIndex = ''
    watchDecorationScale(existing)
    return existing
  }

  // Keep z-index auto so individual decorations (default zIndex 1; tape/sparkles 4-6) share the section stacking context while overflow: hidden clips edge blobs.
  const layer = document.createElement('div')
  layer.className = 'snapshot-decoration-layer'
  layer.dataset[decorationLayerAttribute] = sectionId
  layer.setAttribute('aria-hidden', 'true')
  layer.style.position = 'absolute'
  layer.style.inset = '0'
  layer.style.overflow = 'hidden'
  layer.style.pointerEvents = 'none'
  host.prepend(layer)
  watchDecorationScale(layer)
  return layer
}

function dynamicLayer(section: HTMLElement, sectionId: string): HTMLElement {
  const host = sectionId === 'experience'
    ? (section.querySelector<HTMLElement>('.exp-sticky-stage') ?? section)
    : section
  const existing = [...host.children].find((element): element is HTMLElement =>
    element instanceof HTMLElement && element.dataset[dynamicLayerAttribute] === sectionId
  )
  if (existing) {
    existing.style.zIndex = ''
    return existing
  }

  // Keep z-index auto so dynamic images share the section's stacking context with fixed text/images.
  const layer = document.createElement('div')
  layer.className = 'snapshot-dynamic-instance-layer'
  layer.dataset[dynamicLayerAttribute] = sectionId
  layer.style.position = 'absolute'
  layer.style.inset = '0'
  layer.style.pointerEvents = 'none'
  host.append(layer)
  return layer
}

function resolveImageInstanceMedia(
  instance: EditorInstance,
  snapshot: EditorSnapshot,
  options: DynamicInstanceRuntimeOptions
) {
  if (instance.source.kind !== 'media-assignment') {
    return { assignment: undefined, reference: undefined, source: '', isVideo: false }
  }
  const { assignmentEntityId } = instance.source
  const assignment = snapshot.media.assignments.find((candidate) => candidate.entityId === assignmentEntityId)
  const reference = assignment
    ? snapshot.media.references.find((candidate) => candidate.assetId === assignment.assetId)
    : undefined
  const source = assignment && reference
    ? options.resolveMediaUrl?.(assignment.assetId, reference) ?? resolveMediaSource(reference)
    : ''
  return {
    assignment,
    reference,
    source,
    isVideo: isVideoMediaSource(source, reference?.mimeType)
  }
}

function createVideoInstanceElement(instance: EditorInstance): HTMLElement {
  const container = document.createElement('div')
  container.className = 'snapshot-dynamic-instance snapshot-dynamic-video video-media-wrap'
  container.dataset.snapshotInstanceId = instance.instanceId
  container.dataset.snapshotMediaKind = 'video'
  container.style.position = 'absolute'
  container.style.inset = '0 auto auto 0'
  container.style.width = '320px'
  container.style.height = '240px'
  container.style.maxWidth = 'none'
  container.style.maxHeight = 'none'
  container.style.pointerEvents = 'auto'
  return container
}

function imageRenderer(): DynamicInstanceRenderer {
  return {
    type: 'image',
    tagName: 'IMG',
    create: (instance) => {
      const image = document.createElement('img')
      image.className = 'snapshot-dynamic-instance snapshot-dynamic-image'
      image.dataset.snapshotInstanceId = instance.instanceId
      image.dataset.snapshotMediaKind = 'image'
      image.decoding = 'async'
      image.loading = 'lazy'
      image.draggable = false
      image.style.position = 'absolute'
      image.style.inset = '0 auto auto 0'
      image.style.maxWidth = 'none'
      image.style.maxHeight = 'none'
      image.style.pointerEvents = 'auto'
      image.style.objectFit = 'cover'
      return image
    },
    update: ({ element, instance, snapshot, options }) => {
      const { assignment, reference, source, isVideo } = resolveImageInstanceMedia(instance, snapshot, options)
      if (instance.source.kind !== 'media-assignment') return
      const layout = snapshot.layout[instance.instanceId]
      const bg = snapshot.backgrounds[instance.instanceId]
      element.dataset.instanceBaseX = String(parsePixelMetric(layout?.x, 0))
      element.dataset.instanceBaseY = String(parsePixelMetric(layout?.y, 0))
      element.dataset.instanceBaseH = String(parsePixelMetric(layout?.height, isVideo ? 240 : 200))
      element.dataset.instanceBaseOpacity = String(typeof bg?.opacity === 'number' && Number.isFinite(bg.opacity) ? bg.opacity : 1)
      element.dataset.mediaUsageId = instance.instanceId
      element.dataset.entityId = instance.instanceId
      if (assignment) element.dataset.mediaAssetId = assignment.assetId
      else delete element.dataset.mediaAssetId
      if (reference?.storagePath) element.dataset.mediaCanonicalPath = reference.storagePath
      else delete element.dataset.mediaCanonicalPath

      if (isVideo) {
        element.dataset.snapshotMediaKind = 'video'
        if (source) {
          syncVideoContainerDom(element, {
            source,
            label: reference?.alt?.trim() || instance.label,
            objectFit: 'cover',
            objectPosition: assignment?.objectPosition ?? '50% 50%'
          })
        }
        return
      }

      if (!(element instanceof HTMLImageElement)) return
      element.dataset.snapshotMediaKind = 'image'
      if (source && element.getAttribute('src') !== source) {
        element.dataset.mediaLoadState = 'loading'
        element.src = source
      }
      if (!source) element.removeAttribute('src')
      element.alt = reference?.alt?.trim() || instance.label
      element.style.objectPosition = assignment?.objectPosition ?? '50% 50%'
      if (reference?.width) element.width = reference.width
      else element.removeAttribute('width')
      if (reference?.height) element.height = reference.height
      else element.removeAttribute('height')
    }
  }
}

function decorationRenderer(): DynamicInstanceRenderer {
  return {
    type: 'decoration',
    tagName: 'DIV',
    create: (instance) => {
      const node = document.createElement('div')
      node.className = 'snapshot-dynamic-instance snapshot-dynamic-decoration'
      node.dataset.snapshotInstanceId = instance.instanceId
      node.setAttribute('aria-hidden', 'true')
      node.setAttribute('role', 'presentation')
      node.style.position = 'absolute'
      node.style.inset = '0 auto auto 0'
      node.style.boxSizing = 'border-box'
      node.style.pointerEvents = 'none'
      return node
    },
    update: ({ element, instance, snapshot }) => {
      if (instance.source.kind !== 'system-decoration') return
      const motif = findDecorationMotif(instance.source.motifId)
      if (!motif) return
      element.dataset.entityId = instance.instanceId
      element.dataset.decorationMotifId = motif.id
      element.dataset.decorationRenderKind = motif.renderKind
      if (motif.renderKind === 'svg' && motif.svgRaw) {
        if (element.dataset.renderedMotifId !== motif.id) {
          element.innerHTML = motif.svgRaw
          element.dataset.renderedMotifId = motif.id
        }
      } else if (element.dataset.renderedMotifId !== motif.id) {
        element.innerHTML = ''
        element.dataset.renderedMotifId = motif.id
      }
      const bg = snapshot.backgrounds[instance.instanceId]
      const layout = snapshot.layout[instance.instanceId]
      element.style.color = bg?.color ?? motif.defaultColor
      element.style.backgroundColor = ''
      element.dataset.instanceBaseOpacity = String(bg?.opacity ?? motif.defaultOpacity)
      element.style.opacity = String(bg?.opacity ?? motif.defaultOpacity)
      const blur = typeof bg?.blur === 'number' && Number.isFinite(bg.blur) ? bg.blur : motif.defaultBlur
      element.style.filter = blur && blur > 0 ? `blur(${blur}px)` : ''
      if (layout?.width !== undefined) element.style.width = typeof layout.width === 'number' ? `${layout.width}px` : String(layout.width)
      if (layout?.height !== undefined) element.style.height = typeof layout.height === 'number' ? `${layout.height}px` : String(layout.height)
      element.dataset.decorBaseX = String(parsePixelMetric(layout?.x, 0))
      element.dataset.decorBaseY = String(parsePixelMetric(layout?.y, 0))
      element.dataset.decorBaseW = String(parsePixelMetric(layout?.width, motif.defaultWidth))
      element.dataset.decorBaseH = String(parsePixelMetric(layout?.height, motif.defaultHeight))
    }
  }
}

registerDynamicInstanceRenderer(imageRenderer())
registerDynamicInstanceRenderer(decorationRenderer())

function syncManagedDecorationFlag(root: HTMLElement, managed: boolean): void {
  const apply = (el: HTMLElement) => {
    if (managed) el.dataset.managedDecorations = 'true'
    else delete el.dataset.managedDecorations
  }
  apply(root)
  root.querySelectorAll<HTMLElement>('[data-editor-section-id], .education-global').forEach(apply)
}

/**
 * Reconciles DOM from the canonical instance manifest. The DOM nodes are a
 * runtime projection only; identity and all values remain in EditorSnapshot.
 */
export function renderDynamicInstances(
  root: HTMLElement,
  snapshot: EditorSnapshot,
  options: DynamicInstanceRuntimeOptions = {}
): DynamicInstanceRenderResult {
  const result: DynamicInstanceRenderResult = { created: [], updated: [], removed: [], missingSections: [] }
  syncManagedDecorationFlag(root, snapshot.compatibility.schemaVersion >= 3)
  const existing = new Map(
    [...root.querySelectorAll<HTMLElement>('[data-snapshot-instance-id]')]
      .flatMap((element) => element.dataset.snapshotInstanceId ? [[element.dataset.snapshotInstanceId, element] as const] : [])
  )
  const retained = new Set<string>()
  const imageLayers = new Map<string, HTMLElement>()
  const decorationLayers = new Map<string, HTMLElement>()
  const ordered = [...(snapshot.instances ?? [])].sort(
    (left, right) => left.sectionId.localeCompare(right.sectionId)
      || left.type.localeCompare(right.type)
      || left.order - right.order
  )

  for (const instance of ordered) {
    const renderer = renderers.get(instance.type)
    if (!renderer) continue
    const targetSection = sectionRoot(root, instance.sectionId)
    if (!targetSection) {
      result.missingSections.push(instance.sectionId)
      continue
    }
    const targetLayer = instance.type === 'decoration'
      ? (decorationLayers.get(instance.sectionId) ?? decorationLayer(targetSection, instance.sectionId))
      : (imageLayers.get(instance.sectionId) ?? dynamicLayer(targetSection, instance.sectionId))
    if (instance.type === 'decoration') decorationLayers.set(instance.sectionId, targetLayer)
    else imageLayers.set(instance.sectionId, targetLayer)
    let element = existing.get(instance.instanceId)
    const isDynamicVideo = instance.type === 'image' && resolveImageInstanceMedia(instance, snapshot, options).isVideo
    const desiredTag = isDynamicVideo ? 'DIV' : renderer.tagName
    if (element?.tagName !== desiredTag) {
      element?.remove()
      element = undefined
    }
    if (!element) {
      element = isDynamicVideo ? createVideoInstanceElement(instance) : renderer.create(instance)
      result.created.push(instance.instanceId)
    } else result.updated.push(instance.instanceId)
    element.dataset.snapshotInstanceId = instance.instanceId
    element.dataset.snapshotInstanceType = instance.type
    element.dataset.snapshotInstanceSection = instance.sectionId
    const explicitZ = snapshot.layout[instance.instanceId]?.zIndex
    element.style.zIndex = instance.type === 'decoration'
      ? String(explicitZ ?? 1)
      : String(explicitZ ?? sectionBaseZIndex(targetSection) + instance.order + 1)
    renderer.update({ root, element, instance, snapshot, options })
    targetLayer.append(element)
    retained.add(instance.instanceId)
  }

  for (const [instanceId, element] of existing) {
    if (retained.has(instanceId)) continue
    element.remove()
    result.removed.push(instanceId)
  }
  for (const layer of root.querySelectorAll<HTMLElement>('[data-snapshot-instance-layer], [data-snapshot-decoration-layer]')) {
    if (!layer.querySelector('[data-snapshot-instance-id]')) {
      unwatchDecorationScale(layer)
      layer.remove()
    }
  }
  return result
}
