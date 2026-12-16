import type {
  EditorInstance,
  EditorSnapshot,
  SnapshotEntityReference
} from '../types/editorSnapshot'
import {
  getDecorationMotif,
  isDecorationMotifId,
  type DecorationMotifId
} from './decorationCatalog'

export const MAX_DYNAMIC_INSTANCES_PER_SECTION = 50
export const MAX_DYNAMIC_INSTANCES_PER_SNAPSHOT = 500
export const MAX_DECORATION_INSTANCES_PER_SECTION = 30
export const MAX_DECORATION_INSTANCES_PER_SNAPSHOT = 300

const nonIdentifierCharacters = /[^a-z0-9]+/gi

export function normalizeEditorSectionId(section: string): string {
  return section
    .trim()
    .toLocaleLowerCase()
    .replace(nonIdentifierCharacters, '-')
    .replace(/^-+|-+$/g, '') || 'section'
}

export function editorSectionLabel(snapshot: EditorSnapshot, sectionId: string): string {
  const normalized = normalizeEditorSectionId(sectionId)
  const fixed = snapshot.entities.find((entity) => normalizeEditorSectionId(entity.section) === normalized)
  if (fixed) return fixed.section
  return normalized.split('-').map((part) => part ? `${part[0]?.toLocaleUpperCase()}${part.slice(1)}` : '').join(' ')
}

export function createDynamicImageInstance(
  snapshot: EditorSnapshot,
  section: string,
  label?: string,
  instanceId = `${normalizeEditorSectionId(section)}-image-${crypto.randomUUID()}`,
  createdAt = new Date().toISOString()
): EditorInstance {
  const sectionId = normalizeEditorSectionId(section)
  const sectionImages = snapshot.instances.filter((instance) => instance.type === 'image' && instance.sectionId === sectionId)
  return {
    instanceId,
    type: 'image',
    sectionId,
    label: (label?.trim() || `Image ${sectionImages.length + 2}`).slice(0, 128),
    order: sectionImages.reduce((highest, instance) => Math.max(highest, instance.order), -1) + 1,
    source: { kind: 'media-assignment', assignmentEntityId: instanceId },
    createdAt
  }
}

export function createDynamicDecorationInstance(
  snapshot: EditorSnapshot,
  section: string,
  motifId: DecorationMotifId,
  label?: string,
  instanceId = `${normalizeEditorSectionId(section)}-decor-${crypto.randomUUID()}`,
  createdAt = new Date().toISOString()
): EditorInstance {
  if (!isDecorationMotifId(motifId)) {
    throw new Error(`Unsupported decoration motif: ${String(motifId)}.`)
  }
  const sectionId = normalizeEditorSectionId(section)
  const sectionDecorations = snapshot.instances.filter((instance) => instance.type === 'decoration' && instance.sectionId === sectionId)
  const motif = getDecorationMotif(motifId)
  return {
    instanceId,
    type: 'decoration',
    sectionId,
    label: (label?.trim() || motif.label).slice(0, 128),
    order: sectionDecorations.reduce((highest, instance) => Math.max(highest, instance.order), -1) + 1,
    source: { kind: 'system-decoration', motifId },
    createdAt
  }
}

export function editorInstanceEntityReference(instance: EditorInstance, snapshot: EditorSnapshot): SnapshotEntityReference {
  return {
    entityId: instance.instanceId,
    section: editorSectionLabel(snapshot, instance.sectionId),
    kind: instance.type === 'decoration' ? 'decoration' : 'media',
    label: instance.label
  }
}

export function snapshotObjectReferences(snapshot: EditorSnapshot): SnapshotEntityReference[] {
  const references = new Map(snapshot.entities.map((entity) => [entity.entityId, entity]))
  for (const instance of snapshot.instances ?? []) {
    if (!references.has(instance.instanceId)) references.set(instance.instanceId, editorInstanceEntityReference(instance, snapshot))
  }
  return [...references.values()]
}

export function findSnapshotObjectReference(snapshot: EditorSnapshot, objectId: string): SnapshotEntityReference | undefined {
  const fixed = snapshot.entities.find((entity) => entity.entityId === objectId)
  if (fixed) return fixed
  const instance = (snapshot.instances ?? []).find((candidate) => candidate.instanceId === objectId)
  return instance ? editorInstanceEntityReference(instance, snapshot) : undefined
}

export function findEditorInstance(snapshot: EditorSnapshot, instanceId: string): EditorInstance | undefined {
  return (snapshot.instances ?? []).find((instance) => instance.instanceId === instanceId)
}

export function isDynamicInstance(snapshot: EditorSnapshot, objectId: string): boolean {
  return (snapshot.instances ?? []).some((instance) => instance.instanceId === objectId)
}

export function sectionInstanceCount(snapshot: EditorSnapshot, section: string): number {
  const sectionId = normalizeEditorSectionId(section)
  return snapshot.instances.filter((instance) => instance.type === 'image' && instance.sectionId === sectionId).length
}

export function sectionDecorationCount(snapshot: EditorSnapshot, section: string): number {
  const sectionId = normalizeEditorSectionId(section)
  return snapshot.instances.filter((instance) => instance.type === 'decoration' && instance.sectionId === sectionId).length
}

export function totalImageInstanceCount(snapshot: EditorSnapshot): number {
  return snapshot.instances.filter((instance) => instance.type === 'image').length
}

export function totalDecorationInstanceCount(snapshot: EditorSnapshot): number {
  return snapshot.instances.filter((instance) => instance.type === 'decoration').length
}

export function assertCanInsertEditorInstance(snapshot: EditorSnapshot, section: string): void {
  if (totalImageInstanceCount(snapshot) >= MAX_DYNAMIC_INSTANCES_PER_SNAPSHOT) {
    throw new Error(`Maximum ${MAX_DYNAMIC_INSTANCES_PER_SNAPSHOT} additional objects reached for this portfolio.`)
  }
  if (sectionInstanceCount(snapshot, section) >= MAX_DYNAMIC_INSTANCES_PER_SECTION) {
    throw new Error(`Maximum ${MAX_DYNAMIC_INSTANCES_PER_SECTION} images reached in this part of the page.`)
  }
}

export function assertCanInsertDecorationInstance(snapshot: EditorSnapshot, section: string): void {
  if (totalDecorationInstanceCount(snapshot) >= MAX_DECORATION_INSTANCES_PER_SNAPSHOT) {
    throw new Error(`Maximum ${MAX_DECORATION_INSTANCES_PER_SNAPSHOT} decorative elements reached for this portfolio.`)
  }
  if (sectionDecorationCount(snapshot, section) >= MAX_DECORATION_INSTANCES_PER_SECTION) {
    throw new Error(`Maximum ${MAX_DECORATION_INSTANCES_PER_SECTION} decorative elements reached in this section.`)
  }
}
