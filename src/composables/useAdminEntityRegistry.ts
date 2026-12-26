import { computed, reactive, type ComputedRef } from 'vue'
import { useSiteStore } from '../stores/site'
import type { AdminPropertyDefinition } from '../types/site'
import { defaultContact } from '../data/default/contact'
import { ensurePropertyMetadata } from '../editor/propertyRegistry'
import type { EditorObjectType, EditorObjectUxMetadata, PropertyRegistryEntry } from '../types/editor'

export interface RuntimeAdminProperty extends AdminPropertyDefinition {
  read(): string | number | boolean
  write(value: string | number | boolean): void | Promise<unknown>
  target?: Record<string, unknown>
  metadata: PropertyRegistryEntry
}

export interface RuntimeAdminEntity {
  id: string
  section: string
  label: string
  kind: 'content' | 'text' | 'frame' | 'media' | 'navigation' | 'button' | 'container' | 'background' | 'divider' | 'icon'
  objectType?: EditorObjectType
  properties: RuntimeAdminProperty[]
  capabilities?: string[]
  photoAreaId?: string
  ux?: EditorObjectUxMetadata
}

function property(
  definition: Omit<AdminPropertyDefinition, 'path'>,
  owner: Record<string, unknown>,
  key: string
): RuntimeAdminProperty {
  const reactiveOwner = reactive(owner)
  return {
    ...definition,
    path: key,
    target: reactiveOwner,
    metadata: ensurePropertyMetadata({ propertyKey: definition.key, category: definition.group, label: definition.label, control: definition.control, propertyPath: key }),
    read: () => reactiveOwner[key] as string | number | boolean,
    write: (value) => { reactiveOwner[key] = value }
  }
}

function contentProperties(owner: Record<string, unknown>, keys: Array<[string, string, 'text' | 'textarea']>) {
  return keys.map(([key, label, control]) => property({ key, label, group: 'Content', control }, owner, key))
}

export function useAdminEntityRegistry(): ComputedRef<RuntimeAdminEntity[]> {
  const site = useSiteStore()

  return computed(() => {
    const current = site.current
    const entities: RuntimeAdminEntity[] = []
    entities.push({ id: 'portfolio-section-bg', section: 'Portfolio', label: 'Portfolio Background', kind: 'background', objectType: 'Background', properties: [] })
    const portfolio = current.content.portfolio as unknown as Record<string, unknown>
    entities.push({
      id: current.content.portfolio.id, section: 'Portfolio', label: 'Portfolio hero', kind: 'text',
      properties: [
        ...contentProperties(portfolio, [['title', 'Title', 'text']]),
        property({ key: 'fontFamily', label: 'Font family', group: 'Typography', control: 'text' }, current.visual.portfolio.title as unknown as Record<string, unknown>, 'fontFamily'),
        property({ key: 'fontSize', label: 'Font size', group: 'Typography', control: 'text' }, current.visual.portfolio.title as unknown as Record<string, unknown>, 'fontSize'),
        property({ key: 'color', label: 'Color', group: 'Typography', control: 'color' }, current.visual.portfolio.title as unknown as Record<string, unknown>, 'color')
      ]
    })
    entities.push({
      id: current.content.profile.mediaUsageId,
      section: 'Portfolio',
      label: 'Profile',
      kind: 'media',
      photoAreaId: current.content.profile.mediaUsageId,
      properties: contentProperties(current.content.profile as unknown as Record<string, unknown>, [['name', 'Name / alt', 'text']])
    })
    entities.push({ id: 'portfolio-scroll-arrow', section: 'Portfolio', label: 'Scroll arrow', kind: 'divider', objectType: 'Divider', properties: [] })

    const about = current.content.about as unknown as Record<string, unknown>
    entities.push({ id: 'about-section-bg', section: 'About', label: 'About Background', kind: 'background', objectType: 'Background', properties: [] })
    entities.push({
      id: current.content.about.id, section: 'About', label: 'About title', kind: 'text',
      properties: [
        ...contentProperties(about, [['title', 'Title', 'text']]),
        property({ key: 'fontFamily', label: 'Font family', group: 'Typography', control: 'text' }, current.visual.about.title as unknown as Record<string, unknown>, 'fontFamily'),
        property({ key: 'fontSize', label: 'Font size', group: 'Typography', control: 'text' }, current.visual.about.title as unknown as Record<string, unknown>, 'fontSize'),
        property({ key: 'color', label: 'Color', group: 'Typography', control: 'color' }, current.visual.about.title as unknown as Record<string, unknown>, 'color')
      ]
    })
    current.content.about.paragraphs.forEach((paragraph) => entities.push({
      id: paragraph.id, section: 'About', label: `Paragraph ${paragraph.order + 1}`, kind: 'content',
      properties: contentProperties(paragraph as unknown as Record<string, unknown>, [['body', 'Paragraph', 'textarea']]),
      ux: { collectionPath: 'content.about.paragraphs' }
    }))
    entities.push({ id: current.content.about.cta.id, section: 'About', label: 'About CTA', kind: 'navigation', properties: contentProperties(current.content.about.cta as unknown as Record<string, unknown>, [['text', 'Text', 'text'], ['targetSectionId', 'Target section ID', 'text']]) })
    entities.push({ id: 'about-p2-accent-bar', section: 'About', label: 'Paragraph 2 accent bar', kind: 'divider', objectType: 'Divider', properties: [] })
    entities.push({ id: 'about-torn-edge', section: 'About', label: 'Torn paper edge', kind: 'divider', objectType: 'Divider', properties: [] })

    const aboutFrame = current.visual.about.frameMain as unknown as Record<string, unknown>
    entities.push({
      id: 'about-frame-main', section: 'About', label: 'Main frame', kind: 'frame', properties: [
        property({ key: 'left', label: 'X / left', group: 'Layout', control: 'text' }, aboutFrame, 'left'),
        property({ key: 'top', label: 'Y / top', group: 'Layout', control: 'text' }, aboutFrame, 'top'),
        property({ key: 'width', label: 'Width', group: 'Layout', control: 'text' }, aboutFrame, 'width'),
        property({ key: 'height', label: 'Height', group: 'Layout', control: 'text' }, aboutFrame, 'height'),
        property({ key: 'transformRotate', label: 'Rotation', group: 'Layout', control: 'text' }, aboutFrame, 'transformRotate'),
        property({ key: 'backgroundColor', label: 'Background', group: 'Appearance', control: 'color' }, aboutFrame, 'backgroundColor'),
        property({ key: 'borderRadius', label: 'Radius', group: 'Appearance', control: 'text' }, aboutFrame, 'borderRadius'),
        property({ key: 'boxShadow', label: 'Shadow', group: 'Appearance', control: 'text' }, aboutFrame, 'boxShadow')
      ]
    })

    const education = current.content.education as unknown as Record<string, unknown>
    entities.push({ id: 'education-section-bg', section: 'Education', label: 'Education Background', kind: 'background', objectType: 'Background', properties: [] })
    entities.push({ id: 'education-toga-icon', section: 'Education', label: 'Toga icon', kind: 'icon', objectType: 'Icon', properties: [] })
    entities.push({ id: current.content.education.id, section: 'Education', label: 'Education title', kind: 'text', properties: contentProperties(education, [['title', 'Title', 'text']]) })
    entities.push({ id: 'education-scroll-cue', section: 'Education', label: 'Scroll Down', kind: 'text', objectType: 'Text', properties: [] })
    entities.push({ id: 'college-section-bg', section: 'College', label: 'College Background', kind: 'background', objectType: 'Background', properties: [] })
    const collegeContent = current.content.college as unknown as Record<string, unknown>
    if (collegeContent.badgeText === undefined) collegeContent.badgeText = 'COLLEGE'
    entities.push({
      id: 'college-deco-badge',
      section: 'College',
      label: 'College badge',
      kind: 'text',
      objectType: 'Text',
      properties: contentProperties(collegeContent, [['badgeText', 'Text', 'text']])
    })
    current.content.college.items.forEach((item) => {
      const owner = item as unknown as Record<string, unknown>
      entities.push({ id: item.id, section: 'College', label: `${item.school} group`, kind: 'container', objectType: 'Container', capabilities: ['position'], properties: [] })
      entities.push({ id: `${item.id}-label`, section: 'College', label: `${item.school} label`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['label', 'Label', 'text']]) })
      entities.push({ id: `${item.id}-school`, section: 'College', label: `${item.school} title`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['school', 'School', 'text']]) })
      entities.push({ id: `${item.id}-period`, section: 'College', label: `${item.school} period`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['period', 'Period', 'text']]) })
      entities.push({ id: `${item.id}-description`, section: 'College', label: `${item.school} description`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['description', 'Description', 'textarea']]) })
    })
    entities.push({ id: 'shs-section-bg', section: 'SHS', label: 'SHS Background', kind: 'background', objectType: 'Background', properties: [] })
    const shsContent = current.content.shs as unknown as Record<string, unknown>
    if (shsContent.badgeText === undefined) shsContent.badgeText = 'SHS'
    entities.push({
      id: 'shs-deco-badge',
      section: 'SHS',
      label: 'SHS badge',
      kind: 'text',
      objectType: 'Text',
      properties: contentProperties(shsContent, [['badgeText', 'Text', 'text']])
    })
    current.content.shs.items.forEach((item) => {
      const owner = item as unknown as Record<string, unknown>
      entities.push({ id: item.id, section: 'SHS', label: `${item.school} group`, kind: 'container', objectType: 'Container', capabilities: ['position'], properties: [] })
      entities.push({ id: `${item.id}-label`, section: 'SHS', label: `${item.school} label`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['label', 'Label', 'text']]) })
      entities.push({ id: `${item.id}-school`, section: 'SHS', label: `${item.school} title`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['school', 'School', 'text']]) })
      entities.push({ id: `${item.id}-period`, section: 'SHS', label: `${item.school} period`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['period', 'Period', 'text']]) })
      entities.push({ id: `${item.id}-description`, section: 'SHS', label: `${item.school} description`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['description', 'Description', 'textarea']]) })
    })
    entities.push({ id: 'experience-section-bg', section: 'Experience', label: 'Experience Background', kind: 'background', objectType: 'Background', properties: [] })
    entities.push({ id: 'experience-timeline', section: 'Experience', label: 'Timeline rail & dot', kind: 'divider', objectType: 'Divider', properties: [] })
    entities.push({ id: current.content.experience.id, section: 'Experience', label: 'Experience section title', kind: 'text', properties: contentProperties(current.content.experience as unknown as Record<string, unknown>, [['title', 'Title', 'text']]) })
    current.content.experience.items.forEach((item) => {
      const owner = item as unknown as Record<string, unknown>
      entities.push({ id: item.id, section: 'Experience', label: `${item.title} text group`, kind: 'container', objectType: 'Container', capabilities: ['position'], properties: [] })
      entities.push({ id: `${item.id}-title`, section: 'Experience', label: `${item.title} title`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['title', 'Title', 'text']]) })
      entities.push({ id: `${item.id}-date`, section: 'Experience', label: `${item.title} date`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['date', 'Date', 'text']]) })
      entities.push({ id: `${item.id}-description`, section: 'Experience', label: `${item.title} description`, kind: 'text', objectType: 'Text', properties: contentProperties(owner, [['description', 'Description', 'textarea']]) })
      const frame = current.visual.experience.imageFrames[item.frameId] as unknown as Record<string, unknown>
      entities.push({ id: item.frameId, section: 'Experience', label: `${item.title} frame`, kind: 'frame', properties: [
        property({ key: 'maxWidth', label: 'Width', group: 'Layout', control: 'text' }, frame, 'maxWidth'),
        property({ key: 'transformRotate', label: 'Rotation', group: 'Layout', control: 'text' }, frame, 'transformRotate'),
        property({ key: 'backgroundColor', label: 'Background', group: 'Appearance', control: 'color' }, frame, 'backgroundColor'),
        property({ key: 'borderRadius', label: 'Radius', group: 'Appearance', control: 'text' }, frame, 'borderRadius'),
        property({ key: 'boxShadow', label: 'Shadow', group: 'Appearance', control: 'text' }, frame, 'boxShadow')
      ] })
    })

    entities.push({ id: 'certificate-section-bg', section: 'Certificate', label: 'Certificate Background', kind: 'background', objectType: 'Background', properties: [] })
    entities.push({ id: current.content.certificate.id, section: 'Certificate', label: 'Certificate section title', kind: 'text', properties: contentProperties(current.content.certificate as unknown as Record<string, unknown>, [['title', 'Title', 'text']]) })
    entities.push({ id: 'certificate-title-divider', section: 'Certificate', label: 'Title divider line', kind: 'divider', objectType: 'Divider', properties: [] })
    const contact = current.content.contact as unknown as Record<string, unknown>
    entities.push({ id: 'contact-section-bg', section: 'Contact', label: 'Contact Background', kind: 'background', objectType: 'Background', properties: [] })
    entities.push({ id: current.content.contact.id, section: 'Contact', label: 'Contact', kind: 'content', properties: contentProperties(contact, [['line1', 'Line 1', 'text'], ['line2', 'Line 2', 'text']]) })
    entities.push({ id: current.content.contact.cta.id, section: 'Contact', label: 'Contact CTA', kind: 'navigation', properties: contentProperties(current.content.contact.cta as unknown as Record<string, unknown>, [['text', 'Text', 'text'], ['href', 'Href', 'text']]) })

    const detail = current.content.contact.detail ?? defaultContact.detail
    entities.push({ id: detail.sectionId, section: 'Contact Detail', label: 'Contact Detail Section', kind: 'background', objectType: 'Background', properties: [] })
    entities.push({ id: detail.mainPhotoId, section: 'Contact Detail', label: 'Main Photo', kind: 'media', objectType: 'Image', photoAreaId: detail.mainPhotoId, capabilities: ['media', 'media-slot-upload', 'media-fit', 'position'], properties: [] })
    entities.push({ id: detail.welcomeGroupId, section: 'Contact Detail', label: 'Welcome Group', kind: 'container', objectType: 'Container', capabilities: ['position'], properties: [] })
    entities.push({ id: detail.title.id, section: 'Contact Detail', label: 'Name', kind: 'text', objectType: 'Text', properties: contentProperties(detail.title as unknown as Record<string, unknown>, [['text', 'Text', 'text']]) })
    entities.push({ id: detail.subtitle.id, section: 'Contact Detail', label: 'Role', kind: 'text', objectType: 'Text', properties: contentProperties(detail.subtitle as unknown as Record<string, unknown>, [['text', 'Text', 'text']]) })
    entities.push({ id: detail.description.id, section: 'Contact Detail', label: 'Description', kind: 'text', objectType: 'Text', properties: contentProperties(detail.description as unknown as Record<string, unknown>, [['text', 'Text', 'textarea']]) })
    entities.push({ id: detail.socialLinks.whatsapp.id, section: 'Contact Detail', label: 'WhatsApp', kind: 'button', objectType: 'Button', properties: contentProperties(detail.socialLinks.whatsapp as unknown as Record<string, unknown>, [['href', 'Link', 'text']]) })
    entities.push({ id: detail.socialLinks.linkedin.id, section: 'Contact Detail', label: 'LinkedIn', kind: 'button', objectType: 'Button', properties: contentProperties(detail.socialLinks.linkedin as unknown as Record<string, unknown>, [['href', 'Link', 'text']]) })
    entities.push({ id: detail.socialLinks.cv.id, section: 'Contact Detail', label: 'CV', kind: 'button', objectType: 'Button', properties: contentProperties(detail.socialLinks.cv as unknown as Record<string, unknown>, [['href', 'Link', 'text']]) })

    entities.push({ id: detail.messageSectionId, section: 'Text Me', label: 'Text Me Section', kind: 'background', objectType: 'Background', properties: [] })
    entities.push({ id: detail.messageCardId, section: 'Text Me', label: 'Message Card', kind: 'container', objectType: 'Container', properties: [] })
    entities.push({ id: detail.message.title.id, section: 'Text Me', label: 'Text Me Title', kind: 'text', objectType: 'Text', properties: [] })
    entities.push({ id: detail.messageFieldsId, section: 'Text Me', label: 'Message Fields', kind: 'container', objectType: 'Container', properties: [] })
    entities.push({ id: 'contact-detail-field-name', section: 'Text Me', label: 'Name Field', kind: 'text', objectType: 'Text', properties: [] })
    entities.push({ id: 'contact-detail-field-email', section: 'Text Me', label: 'Email Field', kind: 'text', objectType: 'Text', properties: [] })
    entities.push({ id: 'contact-detail-field-message', section: 'Text Me', label: 'Message Field', kind: 'text', objectType: 'Text', properties: [] })
    entities.push({ id: detail.message.submitButton.id, section: 'Text Me', label: 'Submit Button', kind: 'button', objectType: 'Button', capabilities: ['typography', 'button-background', 'advanced'], properties: [] })
    entities.push({ id: detail.messagePhotoId, section: 'Text Me', label: 'Message Photo', kind: 'media', objectType: 'Image', photoAreaId: detail.messagePhotoId, capabilities: ['media', 'media-slot-upload', 'media-fit'], properties: [] })

    entities.push({ id: 'navigation-brand', section: 'Navigation', label: 'Lisa name (navigation brand)', kind: 'text', properties: contentProperties(current.content.navigation as unknown as Record<string, unknown>, [['brand', 'Name', 'text']]) })
    current.content.navigation.navItems.forEach((item) => entities.push({ id: item.id, section: 'Navigation', label: item.label, kind: 'navigation', properties: contentProperties(item as unknown as Record<string, unknown>, [['label', 'Label', 'text'], ['targetSectionId', 'Target section ID', 'text']]), ux: { collectionPath: 'content.navigation.navItems' } }))

    entities.push({ id: 'certificate-card', section: 'Certificate', label: 'Certificate Card', kind: 'container', objectType: 'Container', properties: [] })
    entities.push({ id: 'certificate-card-title', section: 'Certificate', label: 'Certificate Title', kind: 'text', objectType: 'Text', properties: [] })
    entities.push({ id: 'certificate-card-date', section: 'Certificate', label: 'Certificate Date', kind: 'text', objectType: 'Text', properties: [] })
    entities.push({ id: 'certificate-card-description', section: 'Certificate', label: 'Certificate Description', kind: 'text', objectType: 'Text', properties: [] })
    entities.push({ id: 'certificate-download-btn', section: 'Certificate', label: 'Certificate Download Button', kind: 'button', objectType: 'Button', properties: [] })

    entities.push({ id: 'certificate-behavior', section: 'Certificate', label: 'Slideshow behavior', kind: 'content', properties: [
      property({ key: 'autoplay', label: 'Autoplay', group: 'Behavior', control: 'checkbox' }, current.behavior.certificate as unknown as Record<string, unknown>, 'autoplay'),
      property({ key: 'slideshowIntervalMs', label: 'Interval (ms)', group: 'Behavior', control: 'number' }, current.behavior.certificate as unknown as Record<string, unknown>, 'slideshowIntervalMs')
    ] })
    return entities
  })
}
