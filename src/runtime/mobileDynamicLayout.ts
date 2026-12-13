import type { EditorSnapshot, LayoutSettings } from '../types/editorSnapshot'
import { responsiveSnapshotEntityId } from '../editor/responsiveLayout'

export interface LayoutRect {
  l: number
  t: number
  r: number
  b: number
  w: number
  h: number
}

export interface DesktopDynamicItem {
  id: string
  rect: LayoutRect
  zIndex: number
  order: number
}

export interface MobileOverlaidItem {
  id: string
  left: number
  top: number
  width: number
  height: number
  zIndex: number
}

export interface MobileQueuedCluster {
  width: number
  height: number
  items: MobileOverlaidItem[]
}

export interface MobileSectionDynamicPlan {
  overlaid: MobileOverlaidItem[]
  queuedClusters: MobileQueuedCluster[]
}

interface AnchorDesktopSpec {
  id: string
  l: number
  t: number
  w: number
  h: number
}

interface SectionMobileStageConfig {
  stageSelector: string
  textSelector?: string
  queueAfterSelector: string
  anchors: AnchorDesktopSpec[]
}

// Reference 1440px desktop anchor positions for built-in frames/hero media.
// Snapshot layout overrides (x, y, width, height) are added on top of these bases.
const SECTION_STAGE_CONFIG: Record<string, SectionMobileStageConfig> = {
  about: {
    stageSelector: '.about-visual',
    textSelector: '.about-content',
    queueAfterSelector: '.about-container',
    anchors: [
      { id: 'about-frame-back-2', l: 714, t: 101, w: 430, h: 300 },
      { id: 'about-frame-main', l: 1060, t: 250, w: 300, h: 300 }
    ]
  },
  college: {
    stageSelector: '.college-visual',
    textSelector: '.college-content',
    queueAfterSelector: '.college-container',
    anchors: [
      { id: 'college-frame-back', l: 770, t: 220, w: 480, h: 360 },
      { id: 'college-frame-front', l: 1030, t: 420, w: 280, h: 350 }
    ]
  },
  shs: {
    stageSelector: '.shs-visual',
    textSelector: '.shs-content',
    queueAfterSelector: '.shs-container',
    anchors: [
      { id: 'shs-frame-back', l: 104, t: 242, w: 380, h: 330 },
      { id: 'shs-frame-front', l: 357, t: 470, w: 300, h: 280 }
    ]
  }
}

const FALLBACK_QUEUE_AFTER: Record<string, string> = {
  portfolio: '.profile-image-wrapper',
  experience: '.exp-container',
  contact: '.contact-container',
  education: '.edu-container'
}

// Sections where user-added dynamic media outside built-in templates must stay hidden on native mobile
export const MOBILE_HIDDEN_DYNAMIC_SECTIONS = new Set(['certificate'])
// Sections where every dynamic element stacks strictly one-per-row downward below the main visual
const MOBILE_SEQUENTIAL_ROW_SECTIONS = new Set(['portfolio'])

const EDGE_PADDING = 8
const QUEUE_MAX_CLUSTER_HEIGHT = 380
const EXP_EDITOR_HEADER_HEIGHT = 176
const EXP_EDITOR_CARD_HEIGHT = 540

export function resolveExperienceCardIndex(itemRect: LayoutRect, cardCount: number): number {
  if (cardCount <= 1) return 0
  const centerY = (itemRect.t + itemRect.b) / 2
  const rawIndex = Math.floor((centerY - EXP_EDITOR_HEADER_HEIGHT) / EXP_EDITOR_CARD_HEIGHT)
  return Math.max(0, Math.min(cardCount - 1, rawIndex))
}

export function makeRect(l: number, t: number, w: number, h: number): LayoutRect {
  const safeW = Math.max(1, w)
  const safeH = Math.max(1, h)
  return { l, t, r: l + safeW, b: t + safeH, w: safeW, h: safeH }
}

export function rectsOverlap(a: LayoutRect, b: LayoutRect): boolean {
  return a.r > b.l && a.l < b.r && a.b > b.t && a.t < b.b
}

function unionRects(rects: LayoutRect[]): LayoutRect | null {
  if (!rects.length) return null
  let minL = Infinity
  let minT = Infinity
  let maxR = -Infinity
  let maxB = -Infinity
  for (const r of rects) {
    if (r.l < minL) minL = r.l
    if (r.t < minT) minT = r.t
    if (r.r > maxR) maxR = r.r
    if (r.b > maxB) maxB = r.b
  }
  return makeRect(minL, minT, maxR - minL, maxB - minT)
}

function parsePx(value: string | number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

export function resolveDesktopAnchorUnion(
  sectionId: string,
  layoutMap: Record<string, LayoutSettings | undefined>
): LayoutRect | null {
  const config = SECTION_STAGE_CONFIG[sectionId]
  if (!config) return null
  const rects = config.anchors.map((spec) => {
    const layout = layoutMap[spec.id]
    const dx = parsePx(layout?.x, 0)
    const dy = parsePx(layout?.y, 0)
    const w = Math.max(40, parsePx(layout?.width, spec.w))
    const h = Math.max(40, parsePx(layout?.height, spec.h))
    return makeRect(spec.l + dx, spec.t + dy, w, h)
  })
  return unionRects(rects)
}

/**
 * Pure planner deciding which dynamic images stay proportionally overlaid on the
 * mobile visual stage (only when they overlapped the built-in frames on desktop
 * AND remain strictly inside the phone viewport) vs queued cleanly below the
 * frames (preserving mutual overlap clusters at proportional scale).
 */
export function planMobileSectionDynamicLayout(params: {
  viewportWidth: number
  queueContainerWidth?: number
  anchorDesktopRect: LayoutRect | null
  anchorMobileRect: LayoutRect | null
  textMobileRect?: LayoutRect | null
  sequentialRows?: boolean
  items: DesktopDynamicItem[]
}): MobileSectionDynamicPlan {
  const { viewportWidth, queueContainerWidth, anchorDesktopRect, anchorMobileRect, textMobileRect, sequentialRows = false, items } = params
  const overlaid: MobileOverlaidItem[] = []
  const toQueue: DesktopDynamicItem[] = []

  const stageScale = anchorDesktopRect && anchorMobileRect && anchorDesktopRect.w > 0 && anchorDesktopRect.h > 0
    ? Math.min(anchorMobileRect.w / anchorDesktopRect.w, anchorMobileRect.h / anchorDesktopRect.h)
    : 0

  for (const item of items) {
    if (anchorDesktopRect && anchorMobileRect && stageScale > 0 && rectsOverlap(item.rect, anchorDesktopRect)) {
      const mappedW = Math.max(24, Math.round(item.rect.w * stageScale))
      const mappedH = Math.max(24, Math.round(item.rect.h * stageScale))
      const mappedLeft = Math.round(anchorMobileRect.l + (item.rect.l - anchorDesktopRect.l) * stageScale)
      const mappedTop = Math.round(anchorMobileRect.t + (item.rect.t - anchorDesktopRect.t) * stageScale)
      const mappedRect = makeRect(mappedLeft, mappedTop, mappedW, mappedH)
      const collidesWithText = textMobileRect ? rectsOverlap(mappedRect, textMobileRect) : false
      const staysInsideScreen =
        !collidesWithText &&
        mappedLeft >= EDGE_PADDING &&
        mappedLeft + mappedW <= viewportWidth - EDGE_PADDING &&
        mappedTop >= anchorMobileRect.t - 16

      if (staysInsideScreen) {
        overlaid.push({
          id: item.id,
          left: mappedLeft,
          top: mappedTop,
          width: mappedW,
          height: mappedH,
          zIndex: item.zIndex
        })
        continue
      }
    }
    toQueue.push(item)
  }

  // Group queued images that overlapped each other on desktop into connected clusters (unless sequentialRows is set)
  const visited = new Set<number>()
  const rawClusters: DesktopDynamicItem[][] = []
  if (sequentialRows) {
    for (const item of toQueue) rawClusters.push([item])
  } else {
    for (let i = 0; i < toQueue.length; i++) {
      if (visited.has(i)) continue
      const cluster: DesktopDynamicItem[] = []
      const stack = [i]
      visited.add(i)
      while (stack.length) {
        const idx = stack.pop()!
        const current = toQueue[idx]!
        cluster.push(current)
        for (let j = 0; j < toQueue.length; j++) {
          if (!visited.has(j) && rectsOverlap(current.rect, toQueue[j]!.rect)) {
            visited.add(j)
            stack.push(j)
          }
        }
      }
      rawClusters.push(cluster)
    }
  }

  // Sort clusters by desktop vertical then horizontal reading order
  const withBounds = rawClusters.map((cluster) => ({
    cluster,
    bounds: unionRects(cluster.map((item) => item.rect))!
  })).sort((a, b) => a.bounds.t - b.bounds.t || a.bounds.l - b.bounds.l)

  const innerAvail = queueContainerWidth && queueContainerWidth > 0 ? queueContainerWidth : viewportWidth - 32
  const maxQueueWidth = Math.max(180, Math.min(innerAvail, viewportWidth - 32, 380))
  const queuedClusters: MobileQueuedCluster[] = withBounds.map(({ cluster, bounds }) => {
    const scale = Math.min(1, maxQueueWidth / bounds.w, QUEUE_MAX_CLUSTER_HEIGHT / bounds.h)
    const sorted = [...cluster].sort((a, b) => a.zIndex - b.zIndex || a.order - b.order)
    return {
      width: Math.max(24, Math.round(bounds.w * scale)),
      height: Math.max(24, Math.round(bounds.h * scale)),
      items: sorted.map((item, idx) => ({
        id: item.id,
        left: Math.round((item.rect.l - bounds.l) * scale),
        top: Math.round((item.rect.t - bounds.t) * scale),
        width: Math.max(24, Math.round(item.rect.w * scale)),
        height: Math.max(24, Math.round(item.rect.h * scale)),
        zIndex: idx + 1
      }))
    }
  })

  return { overlaid, queuedClusters }
}

export function restoreMobileDynamicQueues(root: HTMLElement): void {
  for (const hiddenEl of root.querySelectorAll<HTMLElement>('[data-mobile-hidden-dynamic="true"]')) {
    hiddenEl.style.display = ''
    delete hiddenEl.dataset.mobileHiddenDynamic
  }
  for (const queue of root.querySelectorAll<HTMLElement>('.mobile-dynamic-media-queue')) {
    const section = queue.closest<HTMLElement>('[data-editor-section-id]')
    const sectionId = section?.dataset.editorSectionId
    const layer = section && sectionId
      ? [...section.children].find((child): child is HTMLElement =>
          child instanceof HTMLElement && child.dataset.snapshotInstanceLayer === sectionId
        )
      : null
    for (const img of queue.querySelectorAll<HTMLElement>('[data-snapshot-instance-id][data-snapshot-instance-type="image"]')) {
      img.style.position = 'absolute'
      img.style.inset = '0 auto auto 0'
      img.style.maxWidth = 'none'
      img.style.maxHeight = 'none'
      if (layer) layer.append(img)
    }
    queue.remove()
  }
}

function buildMobileQueueElement(
  clusters: MobileQueuedCluster[],
  elById: Map<string, HTMLElement>,
  queueKey: string
): HTMLElement {
  const queue = document.createElement('div')
  queue.className = 'mobile-dynamic-media-queue'
  queue.dataset.mobileDynamicQueue = queueKey

  for (const cluster of clusters) {
    const box = document.createElement('div')
    box.className = 'mobile-dynamic-cluster'
    box.style.width = `${cluster.width}px`
    box.style.height = `${cluster.height}px`

    for (const placed of cluster.items) {
      const el = elById.get(placed.id)
      if (!el) continue
      el.style.position = 'absolute'
      el.style.inset = '0 auto auto 0'
      el.style.width = `${placed.width}px`
      el.style.height = `${placed.height}px`
      el.style.translate = `${placed.left}px ${placed.top}px`
      el.style.rotate = ''
      el.style.zIndex = String(placed.zIndex)
      el.style.maxWidth = 'none'
      el.style.maxHeight = 'none'
      box.append(el)
    }
    queue.append(box)
  }
  return queue
}

export function applyMobileDynamicImageLayout(
  root: HTMLElement,
  snapshot: EditorSnapshot,
  viewportWidth: number
): void {
  restoreMobileDynamicQueues(root)

  for (const section of root.querySelectorAll<HTMLElement>('[data-editor-section-id]')) {
    const sectionId = section.dataset.editorSectionId
    if (!sectionId) continue

    if (MOBILE_HIDDEN_DYNAMIC_SECTIONS.has(sectionId)) {
      for (const el of section.querySelectorAll<HTMLElement>('[data-snapshot-instance-layer], [data-snapshot-instance-id][data-snapshot-instance-type="image"]')) {
        el.style.display = 'none'
        el.dataset.mobileHiddenDynamic = 'true'
      }
      continue
    }

    const candidates = [...section.querySelectorAll<HTMLElement>('[data-snapshot-instance-id][data-snapshot-instance-type="image"]')]
      .filter((el) => {
        const id = el.dataset.snapshotInstanceId
        return Boolean(id && !snapshot.layout[responsiveSnapshotEntityId('mobile', id)])
      })
    if (!candidates.length) continue

    const sectionRect = section.getBoundingClientRect()
    const stageConfig = SECTION_STAGE_CONFIG[sectionId]
    const stageEl = stageConfig ? section.querySelector<HTMLElement>(stageConfig.stageSelector) : null
    const textEl = stageConfig?.textSelector ? section.querySelector<HTMLElement>(stageConfig.textSelector) : null
    let anchorMobileRect: LayoutRect | null = null
    if (stageEl) {
      const r = stageEl.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        anchorMobileRect = makeRect(r.left - sectionRect.left, r.top - sectionRect.top, r.width, r.height)
      }
    }
    let textMobileRect: LayoutRect | null = null
    if (textEl) {
      const r = textEl.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        textMobileRect = makeRect(r.left - sectionRect.left, r.top - sectionRect.top, r.width, r.height)
      }
    }
    const secStyle = getComputedStyle(section)
    const padX = (Number.parseFloat(secStyle.paddingLeft) || 0) + (Number.parseFloat(secStyle.paddingRight) || 0)
    const queueContainerWidth = Math.max(180, Math.floor(sectionRect.width - padX))
    const anchorDesktopRect = resolveDesktopAnchorUnion(sectionId, snapshot.layout)

    const items: DesktopDynamicItem[] = []
    const elById = new Map<string, HTMLElement>()
    candidates.forEach((el, idx) => {
      const id = el.dataset.snapshotInstanceId!
      elById.set(id, el)
      const layout = snapshot.layout[id]
      const x = parsePx(layout?.x, 0)
      const y = parsePx(layout?.y, 0)
      const attrW = Number.parseFloat(el.getAttribute('width') ?? '')
      const attrH = Number.parseFloat(el.getAttribute('height') ?? '')
      const fallbackW = Number.isFinite(attrW) && attrW > 0 ? attrW : 240
      const fallbackH = Number.isFinite(attrH) && attrH > 0 ? attrH : 240
      const w = Math.max(24, parsePx(layout?.width, fallbackW))
      const h = Math.max(24, parsePx(layout?.height, fallbackH))
      const zIndex = typeof layout?.zIndex === 'number' && Number.isFinite(layout.zIndex)
        ? layout.zIndex
        : Number.parseInt(el.style.zIndex || '1', 10) || 1
      items.push({ id, rect: makeRect(x, y, w, h), zIndex, order: idx })
    })

    // Experience: attach each dynamic image directly below the specific Experience entry frame it belongs to
    if (sectionId === 'experience') {
      const expCards = [...section.querySelectorAll<HTMLElement>('.exp-card')]
      if (expCards.length) {
        const grouped = new Map<number, DesktopDynamicItem[]>()
        for (const item of items) {
          const cardIdx = resolveExperienceCardIndex(item.rect, expCards.length)
          const bucket = grouped.get(cardIdx) ?? []
          bucket.push(item)
          grouped.set(cardIdx, bucket)
        }
        for (const [cardIdx, cardItems] of grouped) {
          const cardEl = expCards[cardIdx]
          if (!cardEl) continue
          const cardStyle = getComputedStyle(cardEl)
          const cardPadX = (Number.parseFloat(cardStyle.paddingLeft) || 0) + (Number.parseFloat(cardStyle.paddingRight) || 0)
          const cardInnerW = Math.max(180, Math.floor(cardEl.getBoundingClientRect().width - cardPadX))
          const entryPlan = planMobileSectionDynamicLayout({
            viewportWidth,
            queueContainerWidth: cardInnerW,
            anchorDesktopRect: null,
            anchorMobileRect: null,
            items: cardItems
          })
          if (!entryPlan.queuedClusters.length) continue
          const queue = buildMobileQueueElement(entryPlan.queuedClusters, elById, `experience-entry-${cardIdx}`)
          const imageWrapper = cardEl.querySelector<HTMLElement>('.exp-image-wrapper')
          if (imageWrapper) imageWrapper.insertAdjacentElement('afterend', queue)
          else cardEl.append(queue)
        }
        continue
      }
    }

    const plan = planMobileSectionDynamicLayout({
      viewportWidth,
      queueContainerWidth,
      anchorDesktopRect,
      anchorMobileRect,
      textMobileRect,
      sequentialRows: MOBILE_SEQUENTIAL_ROW_SECTIONS.has(sectionId),
      items
    })

    for (const placed of plan.overlaid) {
      const el = elById.get(placed.id)
      if (!el) continue
      el.style.position = 'absolute'
      el.style.inset = '0 auto auto 0'
      el.style.width = `${placed.width}px`
      el.style.height = `${placed.height}px`
      el.style.translate = `${placed.left}px ${placed.top}px`
      el.style.rotate = ''
      el.style.maxWidth = 'calc(100% - 16px)'
      el.style.maxHeight = 'none'
    }

    if (plan.queuedClusters.length) {
      const queue = buildMobileQueueElement(plan.queuedClusters, elById, sectionId)
      const afterSelector = stageConfig?.queueAfterSelector ?? FALLBACK_QUEUE_AFTER[sectionId]
      const anchorHost = afterSelector ? section.querySelector<HTMLElement>(afterSelector) : null
      if (anchorHost?.parentElement) {
        anchorHost.insertAdjacentElement('afterend', queue)
      } else {
        section.append(queue)
      }
    }
  }
}

