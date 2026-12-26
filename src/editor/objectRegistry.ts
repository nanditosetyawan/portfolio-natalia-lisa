import type {
  EditorObject,
  EditorObjectUxMetadata,
  EditorObjectType,
  EditorObjectTypeRegistration,
  EditorValue
} from '../types/editor'
import type { SnapshotEntityReference } from '../types/editorSnapshot'

export interface EditorObjectCandidate {
  id: string
  section: string
  label: string
  kind: string
  capabilities?: string[]
  propertyValues?: Record<string, EditorValue>
  objectType?: EditorObjectType
  layerId?: string
  parentLayerId?: string
  isMedia?: boolean
  ux?: EditorObjectUxMetadata
}

const registrations = new Map<EditorObjectType, EditorObjectTypeRegistration>()

const sectionBackgroundUxPolicy: EditorObjectUxMetadata = {
  excludedCapabilities: ['position', 'rotate', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
  visibleProperties: ['runtime.backgroundColor'],
  disableDelete: true
}

const accentColorOnlyUxPolicy: EditorObjectUxMetadata = {
  excludedCapabilities: ['divider', 'position', 'rotate', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
  visibleProperties: ['runtime.backgroundColor'],
  disableDelete: true
}

const certificateCardUxPolicy: EditorObjectUxMetadata = {
  excludedCapabilities: ['container', 'position', 'media-insert', 'layout', 'effects', 'rotate', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
  excludedProperties: ['position.width', 'position.height'],
  visibleProperties: ['runtime.backgroundColor'],
  disableDelete: true
}

const certificateCardTextUxPolicy: EditorObjectUxMetadata = {
  excludedCapabilities: ['content', 'position', 'rotate', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
  disableDelete: true
}

const certificateDownloadButtonUxPolicy: EditorObjectUxMetadata = {
  excludedCapabilities: [
    'content', 'position', 'rotate', 'media-insert', 'font-hover',
    'button', 'button-border', 'button-radius',
    'layout', 'effects',
    'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'
  ],
  excludedProperties: ['font.spacing', 'font.shadow', 'effects.shadow', 'runtime.textAlign', 'runtime.lineHeight'],
  disableDelete: true
}

const rotatableGroupedTextContainerUxPolicy: EditorObjectUxMetadata = {
  excludedCapabilities: ['container', 'background', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
  excludedProperties: ['position.width', 'position.height'],
  disableDelete: true
}

function groupedTextChildUxPolicy(groupId: string, allowGroupRotate = false): EditorObjectUxMetadata {
  return {
    excludedCapabilities: allowGroupRotate
      ? ['position', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation']
      : ['position', 'rotate', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    dragGroupEntityId: groupId,
    ...(allowGroupRotate ? { rotateGroupEntityId: groupId } : {}),
    disableDelete: true
  }
}

export function isPhotoFrameEntityId(id: string): boolean {
  return /-frame-/.test(id) || /^contact-detail-photo-/.test(id)
}

export function isContactSocialIconEntityId(id: string): boolean {
  return id === 'contact-detail-wa' || id === 'contact-detail-linkedin' || id === 'contact-detail-cv'
}

export function isContactMessageFieldEntityId(id: string): boolean {
  return id === 'contact-detail-field-name' || id === 'contact-detail-field-email' || id === 'contact-detail-field-message'
}

const messageFieldUxPolicy: EditorObjectUxMetadata = {
  excludedCapabilities: ['content', 'position', 'rotate', 'media-insert', 'font-hover', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
  excludedProperties: ['font.spacing', 'font.shadow', 'runtime.textAlign', 'layer.bringFront', 'layer.sendBack'],
  disableDelete: true
}

export function isNavbarEntityId(id: string): boolean {
  return id === 'navigation-brand' || id.startsWith('navigation-')
}

const navbarUxPolicy: EditorObjectUxMetadata = {
  excludedCapabilities: [
    'position',
    'rotate',
    'layout',
    'animation',
    'hover-animation',
    'click-animation',
    'scroll-animation',
    'text-animation',
    'timeline-animation'
  ],
  excludedProperties: [
    'font.shadow',
    'effects.shadow',
    'runtime.textAlign',
    'font.positionX',
    'font.positionY',
    'font.rotate',
    'effects.blur',
    'effects.opacity',
    'layer.bringFront',
    'layer.sendBack',
    'runtime.zIndex',
    'layout.visibility',
    'responsive.visibility'
  ]
}

export function resolveFixedUxPolicy(id: string, section?: string, objectType?: EditorObjectType): EditorObjectUxMetadata | undefined {
  if (isNavbarEntityId(id) || section === 'Navigation') return navbarUxPolicy
  if (contactDetailUxPolicies[id]) return contactDetailUxPolicies[id]
  if (isContactMessageFieldEntityId(id)) return messageFieldUxPolicy
  if (isPhotoFrameEntityId(id)) {
    return { excludedCapabilities: ['media-insert', 'media-outline'] }
  }
  const eduChildMatch = id.match(/^((?:college|shs)-[^-]+)-(?:label|school|period|description)$/)
  if (eduChildMatch) return groupedTextChildUxPolicy(eduChildMatch[1]!, true)
  if (/^(?:college|shs)-[^-]+$/.test(id)) return rotatableGroupedTextContainerUxPolicy
  if (section === 'Experience' && id !== 'experience-section') {
    const expChildMatch = id.match(/^(.+)-(?:title|date|description)$/)
    if (expChildMatch) return groupedTextChildUxPolicy(expChildMatch[1]!, true)
    if (objectType === 'Container') return rotatableGroupedTextContainerUxPolicy
  }
  if (id === 'certificate-card') return certificateCardUxPolicy
  if (id === 'certificate-download-btn') return certificateDownloadButtonUxPolicy
  if (id === 'certificate-card-title' || id === 'certificate-card-date' || id === 'certificate-card-description') return certificateCardTextUxPolicy
  if (section === 'Certificate' && id !== 'certificate-section' && id !== 'certificate-behavior') {
    const certChildMatch = id.match(/^(.+)-(?:date|title|description)$/)
    if (certChildMatch) return certificateCardTextUxPolicy
    if (objectType === 'Container') return certificateCardUxPolicy
  }
  return undefined
}

/** Centralized UX policy for fixed section backgrounds and ContactDetail & Text Me entities. */
export const contactDetailUxPolicies: Record<string, EditorObjectUxMetadata> = {
  'portfolio-section-bg': sectionBackgroundUxPolicy,
  'portfolio-scroll-arrow': accentColorOnlyUxPolicy,
  'about-section-bg': sectionBackgroundUxPolicy,
  'about-p2-accent-bar': accentColorOnlyUxPolicy,
  'about-torn-edge': accentColorOnlyUxPolicy,
  'education-section-bg': sectionBackgroundUxPolicy,
  'education-toga-icon': {
    excludedCapabilities: ['content', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    excludedProperties: ['font.family', 'font.spacing', 'font.shadow', 'runtime.textAlign', 'runtime.fontWeight', 'font.style'],
    disableDelete: true
  },
  'education-scroll-cue': {
    excludedCapabilities: ['content', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    excludedProperties: ['font.spacing', 'font.shadow', 'runtime.textAlign', 'layer.bringFront', 'layer.sendBack'],
    disableDelete: true
  },
  'college-section-bg': sectionBackgroundUxPolicy,
  'college-deco-badge': {
    excludedCapabilities: ['media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    excludedProperties: ['runtime.textAlign'],
    disableDelete: true
  },
  'shs-section-bg': sectionBackgroundUxPolicy,
  'shs-deco-badge': {
    excludedCapabilities: ['media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    excludedProperties: ['runtime.textAlign'],
    disableDelete: true
  },
  'experience-section-bg': sectionBackgroundUxPolicy,
  'experience-timeline': accentColorOnlyUxPolicy,
  'certificate-section-bg': sectionBackgroundUxPolicy,
  'certificate-title-divider': accentColorOnlyUxPolicy,
  'certificate-behavior': {
    excludedCapabilities: ['typography', 'font-hover', 'media-insert', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    disableDelete: true
  },
  'contact-section-bg': sectionBackgroundUxPolicy,
  'contact-detail-section': {
    excludedCapabilities: ['position', 'rotate', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    visibleProperties: ['runtime.backgroundColor'],
    disableDelete: true
  },
  'contact-detail-photo-main': {
    excludedCapabilities: ['media-insert', 'media-dimensions', 'media-hover', 'media-outline', 'layout', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation'],
    excludedProperties: ['media.duplicateReference'],
    disableDelete: true
  },
  'contact-detail-welcome-group': {
    excludedCapabilities: ['container', 'background', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation'],
    excludedProperties: ['position.width', 'position.height'],
    disableDelete: true
  },
  'contact-detail-title': {
    excludedCapabilities: ['position', 'media-insert', 'font-hover', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    dragGroupEntityId: 'contact-detail-welcome-group',
    rotateGroupEntityId: 'contact-detail-welcome-group',
    disableDelete: true
  },
  'contact-detail-subtitle': {
    excludedCapabilities: ['position', 'media-insert', 'font-hover', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    dragGroupEntityId: 'contact-detail-welcome-group',
    rotateGroupEntityId: 'contact-detail-welcome-group',
    disableDelete: true
  },
  'contact-detail-description': {
    excludedCapabilities: ['position', 'media-insert', 'font-hover', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    dragGroupEntityId: 'contact-detail-welcome-group',
    rotateGroupEntityId: 'contact-detail-welcome-group',
    disableDelete: true
  },
  'contact-detail-wa': {
    excludedCapabilities: ['position', 'rotate', 'media-insert', 'typography', 'font-hover', 'button', 'button-background', 'button-border', 'button-radius', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    dragGroupEntityId: 'contact-detail-welcome-group',
    disableDelete: true
  },
  'contact-detail-linkedin': {
    excludedCapabilities: ['position', 'rotate', 'media-insert', 'typography', 'font-hover', 'button', 'button-background', 'button-border', 'button-radius', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    dragGroupEntityId: 'contact-detail-welcome-group',
    disableDelete: true
  },
  'contact-detail-cv': {
    excludedCapabilities: ['position', 'rotate', 'media-insert', 'typography', 'font-hover', 'button', 'button-background', 'button-border', 'button-radius', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    dragGroupEntityId: 'contact-detail-welcome-group',
    disableDelete: true
  },
  'contact-message-section': {
    excludedCapabilities: ['position', 'rotate', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    visibleProperties: ['runtime.backgroundColor'],
    disableDelete: true
  },
  'contact-detail-message-card': {
    excludedCapabilities: ['container', 'position', 'rotate', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation'],
    visibleProperties: ['runtime.backgroundColor'],
    disableDelete: true
  },
  'contact-detail-message-title': {
    excludedCapabilities: ['content', 'position', 'rotate', 'media-insert', 'font-hover', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    excludedProperties: ['font.size'],
    disableDelete: true
  },
  'contact-detail-message-fields': {
    excludedCapabilities: ['container', 'position', 'rotate', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation'],
    visibleProperties: ['runtime.backgroundColor'],
    disableDelete: true
  },
  'contact-detail-submit-btn': {
    excludedCapabilities: ['content', 'position', 'rotate', 'media-insert', 'font-hover', 'button', 'button-border', 'button-radius', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
    excludedProperties: ['font.size', 'runtime.buttonTextColor', 'runtime.buttonBorderColor', 'runtime.buttonRadius'],
    disableDelete: true
  },
  'contact-detail-photo-message': {
    excludedCapabilities: ['position', 'media-insert', 'media-dimensions', 'media-hover', 'media-outline', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation'],
    excludedProperties: ['media.duplicateReference'],
    disableDelete: true
  }
}

const builtInRegistrations: EditorObjectTypeRegistration[] = [
  {
    type: 'Text',
    label: 'Text',
    capabilities: ['content', 'typography', 'font-hover', 'media-insert', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation', 'advanced'],
    compatibleStyleCapabilities: ['typography', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation']
  },
  {
    type: 'Image',
    label: 'Image',
    capabilities: ['media', 'media-insert', 'media-dimensions', 'media-outline', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation', 'advanced'],
    compatibleStyleCapabilities: ['media-dimensions', 'media-outline', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation']
  },
  {
    type: 'Button',
    label: 'Button',
    capabilities: ['content', 'typography', 'font-hover', 'media-insert', 'button', 'button-background', 'button-border', 'button-radius', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation', 'advanced'],
    compatibleStyleCapabilities: ['typography', 'font-hover', 'button', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation']
  },
  {
    type: 'Container',
    label: 'Container',
    capabilities: ['container', 'background', 'media-insert', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation', 'advanced'],
    compatibleStyleCapabilities: ['background', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation']
  },
  {
    type: 'Background',
    label: 'Background',
    capabilities: ['background', 'media-insert', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation', 'advanced'],
    compatibleStyleCapabilities: ['background', 'layout', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation']
  },
  {
    type: 'Divider',
    label: 'Divider',
    capabilities: ['divider', 'background', 'media-insert', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation', 'advanced'],
    compatibleStyleCapabilities: ['background', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation']
  },
  {
    type: 'Icon',
    label: 'Icon',
    capabilities: ['icon', 'color', 'typography', 'font-hover', 'media-insert', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation', 'advanced'],
    compatibleStyleCapabilities: ['color', 'typography', 'font-hover', 'layout', 'position', 'rotate', 'effects', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'timeline-animation']
  }
]

for (const registration of builtInRegistrations) registrations.set(registration.type, registration)

const objectTypeByRuntimeKind: Record<string, EditorObjectType> = {
  text: 'Text',
  content: 'Text',
  navigation: 'Button',
  button: 'Button',
  media: 'Image',
  image: 'Image',
  frame: 'Container',
  container: 'Container',
  background: 'Background',
  divider: 'Divider',
  icon: 'Icon'
}

const snapshotKindByObjectType: Record<string, SnapshotEntityReference['kind']> = {
  Text: 'text',
  Image: 'media',
  Button: 'button',
  Container: 'container',
  Background: 'background',
  Divider: 'divider',
  Icon: 'icon'
}

export function registerEditorObjectType(registration: EditorObjectTypeRegistration): void {
  if (!registration.type.trim()) throw new Error('Editor Object type is required.')
  if (registrations.has(registration.type)) throw new Error(`Duplicate Editor Object type: ${registration.type}`)
  if (!registration.capabilities.length) throw new Error(`Editor Object type ${registration.type} must declare capabilities.`)
  registrations.set(registration.type, {
    ...registration,
    capabilities: [...new Set(registration.capabilities)],
    compatibleStyleCapabilities: [...new Set(registration.compatibleStyleCapabilities)]
  })
}

export function getEditorObjectType(type: EditorObjectType): EditorObjectTypeRegistration {
  const registration = registrations.get(type)
  if (!registration) throw new Error(`Editor Object type is not registered: ${type}`)
  return registration
}

export function listEditorObjectTypes(): EditorObjectTypeRegistration[] {
  return [...registrations.values()].map((registration) => ({
    ...registration,
    capabilities: [...registration.capabilities],
    compatibleStyleCapabilities: [...registration.compatibleStyleCapabilities]
  }))
}

export function createEditorObject(candidate: EditorObjectCandidate, order: number): EditorObject {
  const objectType = candidate.objectType
    ?? (candidate.isMedia ? 'Image' : objectTypeByRuntimeKind[candidate.kind] ?? 'Container')
  const typeRegistration = getEditorObjectType(objectType)
  const photoFrameCapabilities = objectType === 'Image' && isPhotoFrameEntityId(candidate.id) ? ['photo-frame'] : []
  const socialIconCapabilities = isContactSocialIconEntityId(candidate.id) || candidate.id === 'contact-detail-welcome-group' ? ['social-icons'] : []
  const messageFieldCapabilities = isContactMessageFieldEntityId(candidate.id) ? ['message-field'] : []
  const capabilities = [...new Set([...typeRegistration.capabilities, ...photoFrameCapabilities, ...socialIconCapabilities, ...messageFieldCapabilities, ...(candidate.capabilities ?? [])])]
  const fixedPolicy = candidate.kind === 'decoration' || candidate.ux?.dynamicInstance
    ? undefined
    : resolveFixedUxPolicy(candidate.id, candidate.section, objectType)
  const mergedUx: EditorObjectUxMetadata | undefined = fixedPolicy
    ? {
      ...fixedPolicy,
      ...(candidate.ux ?? {}),
      excludedCapabilities: [...new Set([...(fixedPolicy.excludedCapabilities ?? []), ...(candidate.ux?.excludedCapabilities ?? [])])]
    }
    : candidate.ux
  const filteredCapabilities = mergedUx?.excludedCapabilities?.length
    ? capabilities.filter((cap) => !mergedUx.excludedCapabilities!.includes(cap))
    : capabilities
  const parentLayerId = candidate.parentLayerId ?? `section:${candidate.section}`
  const layerId = candidate.layerId ?? `${parentLayerId}/object:${candidate.id}`
  return {
    id: candidate.id,
    entityId: candidate.id,
    name: candidate.label,
    label: candidate.label,
    type: objectType,
    objectType,
    kind: candidate.kind,
    section: candidate.section,
    parentLayerId,
    layerId,
    order,
    capabilities: filteredCapabilities,
    propertyValues: candidate.propertyValues ?? {},
    ux: mergedUx ? structuredClone(mergedUx) : undefined,
    validation: { valid: true, errors: [] }
  }
}

export function toSnapshotEntityReference(object: EditorObject): SnapshotEntityReference {
  return {
    entityId: object.id,
    section: object.section,
    kind: snapshotKindByObjectType[object.type] ?? 'content',
    label: object.name
  }
}
