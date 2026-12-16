import type {
  EditorControl,
  EditorObjectType,
  EditorValue,
  PropertyRegistryEntry
} from '../types/editor'

export type InspectorPropertyClassification =
  | 'USER-FRIENDLY'
  | 'NEEDS FRIENDLY ADAPTER'
  | 'ADVANCED ONLY'
  | 'BROKEN'
  | 'DUPLICATE / REDUNDANT'
  | 'NOT APPLICABLE TO CURRENT OBJECT'

export type InspectorPresentationMode = 'simple' | 'advanced' | 'hidden'
export type InspectorValueAdapterId = 'identity' | 'css-pixels' | 'rotation-degrees' | 'opacity-percent' | 'font-family' | 'font-weight' | 'color'

export interface InspectorPresentationDefinition {
  label?: string
  category?: string
  categoryLabel?: string
  categoryOrder?: number
  order?: number
  rowKey?: string
  mode?: InspectorPresentationMode
  control?: EditorControl
  adapter?: InspectorValueAdapterId
  unit?: string
  minimum?: number
  maximum?: number
  step?: number
  options?: Array<{ label: string; value: string }>
  controlOptions?: Record<string, EditorValue>
  resolvedStyle?: string
  classification?: InspectorPropertyClassification
  problem?: string
  friendlyUi?: string
  advancedRaw?: boolean
  advancedEditable?: boolean
  hideWhenUnavailable?: boolean
  hiddenForTypes?: EditorObjectType[]
  advancedForTypes?: EditorObjectType[]
  typeOverrides?: Array<{
    objectTypes: EditorObjectType[]
    label?: string
    category?: string
    categoryLabel?: string
    categoryOrder?: number
    order?: number
    rowKey?: string
    mode?: InspectorPresentationMode
    advancedRaw?: boolean
    advancedEditable?: boolean
    controlOptions?: Record<string, EditorValue>
    problem?: string
    friendlyUi?: string
  }>
  helperText?: string
}

export interface ResolvedInspectorPresentation extends Required<Pick<InspectorPresentationDefinition,
  'category' | 'categoryLabel' | 'categoryOrder' | 'order' | 'rowKey' | 'mode' | 'control' | 'adapter'
  | 'classification' | 'problem' | 'friendlyUi' | 'advancedRaw' | 'advancedEditable' | 'hideWhenUnavailable'
>> {
  label: string
  unit?: string
  minimum?: number
  maximum?: number
  step?: number
  options?: Array<{ label: string; value: string }>
  controlOptions?: Record<string, EditorValue>
  resolvedStyle?: string
  helperText?: string
}

interface CategoryPresentation {
  category: string
  categoryLabel: string
  categoryOrder: number
}

const categoryPresentation: Record<string, CategoryPresentation> = {
  content: { category: 'content', categoryLabel: 'CONTENT', categoryOrder: 0 },
  button: { category: 'button', categoryLabel: 'BUTTON', categoryOrder: 10 },
  font: { category: 'font', categoryLabel: 'TYPOGRAPHY', categoryOrder: 10 },
  media: { category: 'media', categoryLabel: 'MEDIA', categoryOrder: 20 },
  layout: { category: 'layout', categoryLabel: 'BOX PARAGRAF', categoryOrder: 30 },
  position: { category: 'layout', categoryLabel: 'BOX PARAGRAF', categoryOrder: 30 },
  responsive: { category: 'layout', categoryLabel: 'BOX PARAGRAF', categoryOrder: 30 },
  effects: { category: 'effects', categoryLabel: 'EFFECTS', categoryOrder: 40 },
  animation: { category: 'animation', categoryLabel: 'ANIMATION', categoryOrder: 50 },
  visibility: { category: 'visibility', categoryLabel: 'VISIBILITY', categoryOrder: 60 },
  interaction: { category: 'interaction', categoryLabel: 'INTERACTION', categoryOrder: 70 },
  behavior: { category: 'advanced', categoryLabel: 'ADVANCED', categoryOrder: 90 },
  advanced: { category: 'advanced', categoryLabel: 'ADVANCED', categoryOrder: 90 }
}

const definitions = new Map<string, InspectorPresentationDefinition>()

export function registerInspectorPresentation(propertyKey: string, definition: InspectorPresentationDefinition): void {
  if (!propertyKey.trim()) throw new Error('Inspector presentation property key is required.')
  definitions.set(propertyKey, { ...definition })
}

function registerMany(entries: Array<[string, InspectorPresentationDefinition]>): void {
  for (const [propertyKey, definition] of entries) registerInspectorPresentation(propertyKey, definition)
}

const pxAdapter = (label?: string, overrides: InspectorPresentationDefinition = {}): InspectorPresentationDefinition => ({
  label,
  control: 'number',
  adapter: 'css-pixels',
  unit: 'px',
  step: 1,
  classification: 'NEEDS FRIENDLY ADAPTER',
  problem: 'The canonical CSS length is not appropriate for the default user interface.',
  friendlyUi: 'A unit-labelled numeric value resolved for the active canvas.',
  advancedRaw: true,
  advancedEditable: true,
  ...overrides
})

const advanced = (label?: string, overrides: InspectorPresentationDefinition = {}): InspectorPresentationDefinition => ({
  label,
  mode: 'advanced',
  category: 'advanced',
  categoryLabel: 'ADVANCED',
  categoryOrder: 90,
  classification: 'ADVANCED ONLY',
  problem: 'The setting exposes implementation detail or is intended for expert control.',
  friendlyUi: 'Available in the collapsed Advanced section.',
  ...overrides
})

const buttonOverride = (
  order: number,
  extra: Partial<Omit<NonNullable<InspectorPresentationDefinition['typeOverrides']>[number], 'objectTypes' | 'category' | 'categoryLabel' | 'categoryOrder' | 'order'>> = {}
) => [{
  objectTypes: ['Button'] as EditorObjectType[],
  category: 'button',
  categoryLabel: 'BUTTON',
  categoryOrder: 10,
  order,
  ...extra
}]
const iconOverride = (
  order: number,
  extra: Partial<Omit<NonNullable<InspectorPresentationDefinition['typeOverrides']>[number], 'objectTypes' | 'category' | 'categoryLabel' | 'categoryOrder' | 'order'>> = {}
) => [{
  objectTypes: ['Icon'] as EditorObjectType[],
  category: 'icon',
  categoryLabel: 'ICON',
  categoryOrder: 10,
  order,
  ...extra
}]

registerMany([
  ['font.family', {
    control: 'select', adapter: 'font-family', resolvedStyle: 'font-family', classification: 'NEEDS FRIENDLY ADAPTER', advancedRaw: true,
    controlOptions: { fontPicker: true },
    problem: 'The current text field exposes a raw font-family stack.', friendlyUi: 'A dropdown of classic fonts plus a floating Font Library window for added fonts.',
    typeOverrides: buttonOverride(20)
  }],
  ['font.size', pxAdapter('Size', { minimum: 1, maximum: 500, rowKey: 'font-size-spacing', resolvedStyle: 'font-size', typeOverrides: [...buttonOverride(25, { label: 'Font size', rowKey: 'font-size-spacing' }), ...iconOverride(10, { label: 'Size', rowKey: 'icon-size' })] })],
  ['font.spacing', pxAdapter('Letter spacing', { minimum: -100, maximum: 200, rowKey: 'font-size-spacing', resolvedStyle: 'letter-spacing', typeOverrides: buttonOverride(26, { rowKey: 'font-size-spacing' }) })],
  ['font.color', { adapter: 'color', resolvedStyle: 'color', friendlyUi: 'Color swatch, global colors, recent colors, custom picker, and opacity.', typeOverrides: [...buttonOverride(12, { label: 'Font color', rowKey: 'button-colors' }), ...iconOverride(20, { label: 'Color', rowKey: 'icon-color' })] }],
  ['font.shadow', {
    label: 'Shadow', control: 'shadow', classification: 'NEEDS FRIENDLY ADAPTER', advancedRaw: true, advancedEditable: true,
    controlOptions: { allowSpread: false, maxBlur: 100 }, problem: 'A raw CSS text-shadow string is exposed.', friendlyUi: 'On/off with X, Y, Blur, Color, and Opacity.',
    hiddenForTypes: ['Button']
  }],
  ['font.hover', { category: 'interaction', categoryLabel: 'INTERACTION', categoryOrder: 70, label: 'Hover style', order: 105, hideWhenUnavailable: true, typeOverrides: [...buttonOverride(16, { label: 'Font hover color' }), ...iconOverride(25, { label: 'Hover color', rowKey: 'icon-color' })] }],
  ['font.positionX', { label: 'X', unit: 'px', rowKey: 'font-position', hideWhenUnavailable: true, typeOverrides: [...buttonOverride(60, { rowKey: 'font-position' }), ...iconOverride(30, { rowKey: 'font-position' })] }],
  ['font.positionY', { label: 'Y', unit: 'px', rowKey: 'font-position', hideWhenUnavailable: true, typeOverrides: [...buttonOverride(61, { rowKey: 'font-position' }), ...iconOverride(31, { rowKey: 'font-position' })] }],
  ['font.rotate', { label: 'Rotate', unit: '°', typeOverrides: [...buttonOverride(65), ...iconOverride(40)] }],

  ['media.preview', { order: 5 }],
  ['media.upload', { label: 'Upload New Image', order: 10, mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', helperText: 'Upload inside Choose from Media so assets are added to the library first.' }],
  ['media.choose', { label: 'Choose from Media', order: 20, helperText: 'Open Media Library to pick or upload an image for this part of the page.' }],
  ['media.replace', { label: 'Replace Selected Image', order: 30, helperText: 'Choose an existing Media Library asset. The selected image keeps its size and styling.' }],
  ['media.remove', { label: 'Remove Selected Image', order: 40, helperText: 'Unassign this instance without deleting its Media Library asset.' }],
  ['media.duplicateReference', { label: 'Duplicate Image', order: 41, helperText: 'Create an independently editable copy with the same asset and style.' }],
  ['media.reveal', { label: 'Show in Media Library', order: 42, helperText: 'Choose an image before opening it in the Media Library.' }],
  ['media.width', pxAdapter('W', { minimum: 0, maximum: 10000, order: 50, rowKey: 'media-size', resolvedStyle: 'width', hideWhenUnavailable: true })],
  ['media.height', pxAdapter('H', { minimum: 0, maximum: 10000, order: 51, rowKey: 'media-size', resolvedStyle: 'height', hideWhenUnavailable: true })],
  ['media.aspectRatioLocked', { label: 'Lock proportions', order: 52, hideWhenUnavailable: true }],
  ['media.fit', { label: 'Fit', order: 60, hideWhenUnavailable: true }],
  ['media.crop', { label: 'Image focus', order: 61 }],
  ['media.hover', { label: 'Hover Style', order: 70, hiddenForTypes: ['Image'], hideWhenUnavailable: true, helperText: 'A subtle image emphasis on pointer hover. Motion remains in Animation.' }],
  ['media.positionX', { label: 'X', unit: 'px', order: 80, rowKey: 'media-position', hideWhenUnavailable: true }],
  ['media.positionY', { label: 'Y', unit: 'px', order: 81, rowKey: 'media-position', hideWhenUnavailable: true }],
  ['media.outlineEnabled', { order: 90, hideWhenUnavailable: true }],
  ['media.outlineWidth', { label: 'Thickness', order: 91, unit: 'px', hideWhenUnavailable: true }],
  ['media.border', { label: 'Outline Color', control: 'color', order: 92, hideWhenUnavailable: true }],
  ['media.radius', pxAdapter('Radius', { minimum: 0, maximum: 5000, order: 100, resolvedStyle: 'border-radius' })],
  ['media.opacity', {
    adapter: 'opacity-percent', unit: '%', minimum: 0, maximum: 100, step: 1, order: 110,
    classification: 'NEEDS FRIENDLY ADAPTER', problem: 'Opacity is stored as a 0–1 implementation value.', friendlyUi: 'A 0–100 percent control.'
  }],
  ['media.rotate', { label: 'Rotate', order: 120, unit: '°' }],

  ['layout.margin', pxAdapter('Outer spacing', { minimum: -10000, maximum: 10000, rowKey: 'layout-spacing', resolvedStyle: 'margin-top', advancedForTypes: ['Text', 'Image'] })],
  ['layout.padding', pxAdapter('Inner spacing', { minimum: 0, maximum: 10000, rowKey: 'layout-spacing', resolvedStyle: 'padding-top', advancedForTypes: ['Text', 'Image'], typeOverrides: buttonOverride(45, { label: 'Button padding', rowKey: 'button-box' }) })],
  ['layout.alignment', {
    label: 'Legacy alignment', mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', options: [
      { label: 'Start', value: 'start' }, { label: 'Center', value: 'center' }, { label: 'End', value: 'end' },
      { label: 'Stretch', value: 'stretch' }, { label: 'Space between', value: 'space-between' }, { label: 'Even spacing', value: 'space-around' }
    ], problem: 'justify-content is inactive without a compatible container mode.', friendlyUi: 'Container Alignment is exposed through dependency-aware Layout controls.'
  }],
  ['layout.display', advanced('Display mode', { options: [
    { label: 'Normal', value: 'block' }, { label: 'Inline', value: 'inline' }, { label: 'Inline block', value: 'inline-block' },
    { label: 'Flexible', value: 'flex' }, { label: 'Grid', value: 'grid' }, { label: 'Hidden', value: 'none' }
  ] })],
  ['layout.visibility', {
    category: 'visibility', categoryLabel: 'VISIBILITY', categoryOrder: 60, label: 'Show on site',
    options: [{ label: 'Shown', value: 'visible' }, { label: 'Hidden', value: 'hidden' }]
  }],
  ['position.x', { label: 'X', unit: 'px', rowKey: 'position-xy', hiddenForTypes: ['Text', 'Button', 'Image', 'Icon'], classification: 'DUPLICATE / REDUNDANT' }],
  ['position.y', { label: 'Y', unit: 'px', rowKey: 'position-xy', hiddenForTypes: ['Text', 'Button', 'Image', 'Icon'], classification: 'DUPLICATE / REDUNDANT' }],
  ['position.width', pxAdapter('Width', { minimum: 0, maximum: 10000, rowKey: 'position-size', hiddenForTypes: ['Image', 'Icon'], resolvedStyle: 'width', typeOverrides: buttonOverride(40, { label: 'Button width', rowKey: 'position-size' }) })],
  ['position.height', pxAdapter('Height', { minimum: 0, maximum: 10000, rowKey: 'position-size', hiddenForTypes: ['Image', 'Icon'], resolvedStyle: 'height', typeOverrides: buttonOverride(41, { label: 'Button height', rowKey: 'position-size' }) })],
  ['position.rotation', { label: 'Rotate', unit: '°', hiddenForTypes: ['Text', 'Button', 'Image', 'Icon'], classification: 'DUPLICATE / REDUNDANT' }],

  ['effects.opacity', {
    adapter: 'opacity-percent', unit: '%', minimum: 0, maximum: 100, step: 1,
    classification: 'NEEDS FRIENDLY ADAPTER', hiddenForTypes: ['Image'], problem: 'Opacity is stored as a 0–1 implementation value.', friendlyUi: 'A 0–100 percent control.'
  }],
  ['effects.shadow', {
    control: 'shadow', classification: 'NEEDS FRIENDLY ADAPTER', advancedRaw: true, advancedEditable: true,
    controlOptions: { allowSpread: true }, advancedForTypes: ['Text'], hiddenForTypes: ['Image'], label: 'Element shadow',
    problem: 'Text already owns its normal Shadow control; box shadow is an expert bounding-box effect.',
    friendlyUi: 'On/off with X, Y, Blur, Spread, Color, and Opacity.',
    typeOverrides: [
      ...buttonOverride(55, {
        label: 'Button shadow', mode: 'simple', advancedRaw: false, advancedEditable: false,
        friendlyUi: 'On/off with X, Y, Blur, Spread, Color, and Opacity.'
      })
    ]
  }],
  ['effects.blur', { unit: 'px', minimum: 0, maximum: 100, step: 1 }],
  ['effects.border', {
    control: 'border', classification: 'NEEDS FRIENDLY ADAPTER', advancedRaw: true, advancedEditable: true,
    hiddenForTypes: ['Image'], problem: 'A raw CSS border shorthand is exposed.', friendlyUi: 'On/off with Thickness, Style, and Color.',
    typeOverrides: [
      {
        objectTypes: ['Text'],
        label: 'Text Outline',
        controlOptions: { textOutline: true },
        problem: 'Text needs a glyph stroke rather than a rectangular element border.',
        friendlyUi: 'On/off with glyph-outline Thickness and Color.'
      },
      ...buttonOverride(50, { label: 'Border' })
    ]
  }],
  ['effects.radius', pxAdapter('Corner radius', { minimum: 0, maximum: 5000, hiddenForTypes: ['Image'], resolvedStyle: 'border-radius', typeOverrides: buttonOverride(46, { rowKey: 'button-box' }) })],
  ['effects.background', {
    label: 'Background color', adapter: 'color', resolvedStyle: 'background-color',
    typeOverrides: buttonOverride(10, { label: 'Button color', rowKey: 'button-colors', friendlyUi: 'Button background fill color.' })
  }],
  ['button.hoverBackground', {
    category: 'button', categoryLabel: 'BUTTON', categoryOrder: 10, label: 'Button hover color', order: 15,
    hideWhenUnavailable: true, friendlyUi: 'Color shown when pointing at the button.'
  }],

  ['animation.fillMode', advanced('Fill behavior')],
  ['animation.hover', { category: 'interaction', categoryLabel: 'INTERACTION', categoryOrder: 70, label: 'Hover motion' }],
  ['animation.click', { category: 'interaction', categoryLabel: 'INTERACTION', categoryOrder: 70, label: 'Click effect' }],
  ['animation.duration', { unit: 'ms', hideWhenUnavailable: true }],
  ['animation.delay', { unit: 'ms', hideWhenUnavailable: true }],
  ['animation.ease', { label: 'Speed curve', hideWhenUnavailable: true }],
  ['animation.loop', { hideWhenUnavailable: true }],
  ['animation.direction', { label: 'Playback direction', hideWhenUnavailable: true }],
  ['animation.playOnce', { hideWhenUnavailable: true }],
  ['animation.preview', { hideWhenUnavailable: true }],
  ['animation.scrollPlayback', { hideWhenUnavailable: true }],
  ['animation.scrollOffset', { label: 'Start offset', hideWhenUnavailable: true }],
  ['animation.scrollThreshold', { label: 'Visible amount', hideWhenUnavailable: true }],
  ['animation.timelineMode', { label: 'Play together or in order', hideWhenUnavailable: true }],
  ['animation.timelineDelay', { label: 'Time between animations', hideWhenUnavailable: true }],
  ['animation.timelinePreview', { hideWhenUnavailable: true }],
  ['animation.globalDisabled', { label: 'Turn off all animations' }],

  ['advanced.objectId', advanced('Element ID')],
  ['advanced.capabilities', advanced('Available controls')],
  ['advanced.validation', advanced('Validation status')],
  ['advanced.section', advanced('Page area')],
  ['advanced.layer', advanced('Layer path')],
  ['runtime.fontWeight', {
    label: 'Weight',
    category: 'font',
    categoryLabel: 'TYPOGRAPHY',
    categoryOrder: 10,
    order: 66,
    rowKey: 'font-weight-style',
    control: 'select',
    adapter: 'font-weight',
    resolvedStyle: 'font-weight',
    options: [
      { label: 'Light', value: '300' },
      { label: 'Regular', value: '400' },
      { label: 'Medium', value: '500' },
      { label: 'Semi-bold', value: '600' },
      { label: 'Bold', value: '700' },
      { label: 'Extra-bold', value: '800' },
      { label: 'Black', value: '900' }
    ],
    classification: 'USER-FRIENDLY',
    friendlyUi: 'Font weight thickness preset.',
    typeOverrides: buttonOverride(30, { rowKey: 'font-weight-style' })
  }],
  ['font.style', {
    label: 'Style',
    category: 'font',
    categoryLabel: 'TYPOGRAPHY',
    categoryOrder: 10,
    order: 67,
    rowKey: 'font-weight-style',
    control: 'segmented',
    resolvedStyle: 'font-style',
    classification: 'USER-FRIENDLY',
    friendlyUi: 'Normal or italic text style.',
    typeOverrides: buttonOverride(31, { rowKey: 'font-weight-style' })
  }],
  ['media.slotUpload', {
    label: 'Choose from Media',
    category: 'media',
    categoryLabel: 'MEDIA',
    categoryOrder: 20,
    order: 25,
    helperText: 'Open Media Library to pick or upload an image for this slot.',
    classification: 'USER-FRIENDLY',
    friendlyUi: 'Open Media Library to pick or upload a photo for this slot.'
  }],
  ['frame.color', {
    label: 'Frame color',
    category: 'media',
    categoryLabel: 'MEDIA',
    categoryOrder: 20,
    order: 94,
    adapter: 'color',
    resolvedStyle: 'background-color',
    classification: 'USER-FRIENDLY',
    friendlyUi: 'Photo frame background fill color.'
  }],
  ['frame.hover', {
    label: 'Frame hover color',
    category: 'media',
    categoryLabel: 'MEDIA',
    categoryOrder: 20,
    order: 95,
    classification: 'USER-FRIENDLY',
    friendlyUi: 'Photo frame background color on pointer hover.'
  }],
  ['frame.shadow', {
    label: 'Frame shadow',
    category: 'media',
    categoryLabel: 'MEDIA',
    categoryOrder: 20,
    order: 96,
    control: 'shadow',
    controlOptions: { allowSpread: true },
    classification: 'NEEDS FRIENDLY ADAPTER',
    friendlyUi: 'Photo frame box shadow (On/off with X, Y, Blur, Spread, Color, and Opacity).'
  }],
  ['runtime.lineHeight', advanced('Line height', { advancedEditable: true })],
  ['runtime.textAlign', {
    label: 'Text alignment', category: 'font', categoryLabel: 'TYPOGRAPHY', categoryOrder: 10, order: 65,
    options: [
      { label: 'Left', value: 'left' }, { label: 'Center', value: 'center' },
      { label: 'Right', value: 'right' }, { label: 'Justify', value: 'justify' }
    ], classification: 'USER-FRIENDLY', friendlyUi: 'Left, center, right, or justified text alignment.',
    hiddenForTypes: ['Button']
  }],
  ['runtime.positionMode', advanced('Position behavior')],
  ['runtime.zIndex', advanced('Layer order')],
  ['layer.bringFront', {
    label: 'Bring Front', rowKey: 'layer-order', classification: 'USER-FRIENDLY',
    friendlyUi: 'Move one layer forward.',
    hiddenForTypes: ['Background', 'Divider'],
    typeOverrides: [
      { objectTypes: ['Text'], category: 'font', categoryLabel: 'TYPOGRAPHY', categoryOrder: 10, order: 95, rowKey: 'layer-order' },
      { objectTypes: ['Button'], category: 'button', categoryLabel: 'BUTTON', categoryOrder: 10, order: 115, rowKey: 'layer-order' },
      { objectTypes: ['Icon'], category: 'icon', categoryLabel: 'ICON', categoryOrder: 10, order: 50, rowKey: 'layer-order' },
      { objectTypes: ['Image'], category: 'media', categoryLabel: 'MEDIA', categoryOrder: 20, order: 125, rowKey: 'layer-order' },
      { objectTypes: ['Container'], category: 'effects', categoryLabel: 'EFFECTS', categoryOrder: 40, order: 95, rowKey: 'layer-order' }
    ]
  }],
  ['layer.sendBack', {
    label: 'Send Back', rowKey: 'layer-order', classification: 'USER-FRIENDLY',
    friendlyUi: 'Move one layer back.',
    hiddenForTypes: ['Background', 'Divider'],
    typeOverrides: [
      { objectTypes: ['Text'], category: 'font', categoryLabel: 'TYPOGRAPHY', categoryOrder: 10, order: 96, rowKey: 'layer-order' },
      { objectTypes: ['Button'], category: 'button', categoryLabel: 'BUTTON', categoryOrder: 10, order: 116, rowKey: 'layer-order' },
      { objectTypes: ['Icon'], category: 'icon', categoryLabel: 'ICON', categoryOrder: 10, order: 51, rowKey: 'layer-order' },
      { objectTypes: ['Image'], category: 'media', categoryLabel: 'MEDIA', categoryOrder: 20, order: 126, rowKey: 'layer-order' },
      { objectTypes: ['Container'], category: 'effects', categoryLabel: 'EFFECTS', categoryOrder: 40, order: 96, rowKey: 'layer-order' }
    ]
  }],
  ['social.color', {
    label: 'Icon color', category: 'icon', categoryLabel: 'ICON', categoryOrder: 10, order: 10,
    adapter: 'color', classification: 'USER-FRIENDLY',
    friendlyUi: 'Shared circle color for all 3 social icons.'
  }],
  ['social.size', pxAdapter('Icon size', {
    minimum: 24, maximum: 96, category: 'icon', categoryLabel: 'ICON', categoryOrder: 10, order: 20,
    friendlyUi: 'Shared diameter for all 3 social icons.'
  })],
  ['field.backgroundColor', {
    label: 'Field color', category: 'font', categoryLabel: 'TYPOGRAPHY', categoryOrder: 10, order: 75, rowKey: 'field-colors',
    adapter: 'color', classification: 'USER-FRIENDLY',
    friendlyUi: 'Background color of this input field.'
  }],
  ['field.placeholderColor', {
    label: 'Placeholder color', category: 'font', categoryLabel: 'TYPOGRAPHY', categoryOrder: 10, order: 80, rowKey: 'field-colors',
    adapter: 'color', classification: 'USER-FRIENDLY',
    friendlyUi: 'Text color of this field placeholder.'
  }],
  ['field.placeholderSize', pxAdapter('Placeholder size', {
    minimum: 8, maximum: 64, category: 'font', categoryLabel: 'TYPOGRAPHY', categoryOrder: 10, order: 85, rowKey: 'field-placeholder-typo',
    friendlyUi: 'Font size of this field placeholder.'
  })],
  ['field.placeholderStyle', {
    label: 'Placeholder style', category: 'font', categoryLabel: 'TYPOGRAPHY', categoryOrder: 10, order: 90, rowKey: 'field-placeholder-typo',
    control: 'segmented', classification: 'USER-FRIENDLY',
    options: [{ label: 'Normal', value: 'normal' }, { label: 'Italic', value: 'italic' }],
    friendlyUi: 'Normal or italic style for this field placeholder.'
  }],
  ['runtime.backgroundColor', advanced('Background color')],
  ['runtime.backgroundGradient', advanced('Background gradient', { advancedEditable: true })],
  ['runtime.backgroundImage', advanced('Background image reference')],
  ['runtime.buttonTextColor', advanced('Button text color')],
  ['runtime.buttonBorderColor', advanced('Button border color')],
  ['runtime.buttonRadius', advanced('Button corner radius', { advancedEditable: true })],

  ['responsive.container.mode', {
    label: 'Layout style', order: 300, options: [
      { label: 'Normal', value: 'none' }, { label: 'Horizontal', value: 'row' }, { label: 'Vertical', value: 'column' },
      { label: 'Stack', value: 'stack' }, { label: 'Grid', value: 'grid' }
    ]
  }],
  ['responsive.container.wrap', { label: 'Wrap items', order: 310, hideWhenUnavailable: true }],
  ['responsive.container.gap', { label: 'Item spacing', order: 320, unit: 'px', hideWhenUnavailable: true }],
  ['responsive.container.justify', { label: 'Distribution', order: 330, hideWhenUnavailable: true }],
  ['responsive.grid.columns', { label: 'Columns', order: 340, rowKey: 'responsive-grid-count', hideWhenUnavailable: true }],
  ['responsive.grid.rows', { label: 'Rows', order: 341, rowKey: 'responsive-grid-count', hideWhenUnavailable: true }],
  ['responsive.grid.gap', { label: 'Grid spacing', order: 350, unit: 'px', hideWhenUnavailable: true }],
  ['responsive.grid.alignment', { label: 'Grid alignment', order: 360, hideWhenUnavailable: true }],
  ['responsive.grid.collapse', { label: 'One column on smaller screens', order: 370, hideWhenUnavailable: true }],
  ['responsive.visibility', advanced('Screen-specific visibility')],
  ['responsive.container.padding', advanced('Container padding', { advancedEditable: true })],
  ['responsive.container.margin', advanced('Container margin', { advancedEditable: true })],
  ['responsive.container.align', { label: 'Alignment', order: 331, hideWhenUnavailable: true }],
  ['responsive.grid.columnSpan', advanced('Column span')],
  ['responsive.grid.rowSpan', advanced('Row span')],
  ['responsive.flex.grow', advanced('Flexible growth')],
  ['responsive.flex.shrink', advanced('Flexible shrink')],
  ['responsive.flex.basis', advanced('Starting width', { advancedEditable: true })],
  ['responsive.flex.alignSelf', advanced('Individual alignment')],
  ['responsive.flex.justifySelf', advanced('Individual distribution')],
  ['responsive.constraint.horizontal', advanced('Horizontal constraint')],
  ['responsive.constraint.vertical', advanced('Vertical constraint')],
  ['responsive.safeArea', advanced('Mobile safe area')]
])

const dynamicPathDefinitions: Record<string, InspectorPresentationDefinition> = {
  targetSectionId: { label: 'Destination area' },
  href: { label: 'Link' },
  name: { label: 'Name or image description' },
  left: { mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', problem: 'Legacy left is superseded by the selected-object X control.', friendlyUi: 'Use X in Typography, Media, or Layout.' },
  top: { mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', problem: 'Legacy top is superseded by the selected-object Y control.', friendlyUi: 'Use Y in Typography, Media, or Layout.' },
  width: { mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', problem: 'Legacy width is superseded by the selected-object dimension control.', friendlyUi: 'Use W in Media or Width in Layout.' },
  height: { mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', problem: 'Legacy height is superseded by the selected-object dimension control.', friendlyUi: 'Use H in Media or Height in Layout.' },
  maxWidth: { mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', problem: 'Legacy maximum width overlaps the selected-object dimension control.', friendlyUi: 'Use W in Media or Width in Layout.' },
  transformRotate: { mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', problem: 'Legacy transform rotation is superseded by Rotate.', friendlyUi: 'Use Rotate in Typography, Media, or Layout.' },
  borderRadius: { mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', problem: 'Legacy radius is superseded by the selected-object Radius control.', friendlyUi: 'Use Radius in Media or Effects.' },
  boxShadow: { mode: 'hidden', classification: 'DUPLICATE / REDUNDANT', problem: 'Legacy shadow is superseded by the selected-object Shadow control.', friendlyUi: 'Use Shadow in Typography or Effects.' },
  backgroundColor: advanced('Original frame background', { control: 'color' }),
  autoplay: advanced('Play automatically'),
  slideshowIntervalMs: advanced('Time between slides', { unit: 'ms' })
}

export interface ShippedFontOption {
  label: string
  value: string
  weights: readonly number[]
}

export interface LibraryFontOption {
  id: string
  label: string
  value: string
  category: 'Display' | 'Script' | 'Handwriting' | 'Monospace' | 'Pixel'
  variable: boolean
  sample: string
  weights: readonly number[]
}

export const allFontWeightOptions = [
  { label: 'Light', value: '300' },
  { label: 'Regular', value: '400' },
  { label: 'Medium', value: '500' },
  { label: 'Semi-bold', value: '600' },
  { label: 'Bold', value: '700' },
  { label: 'Extra-bold', value: '800' },
  { label: 'Black', value: '900' }
] as const

const fullVariableWeights = [300, 400, 500, 600, 700, 800, 900] as const
const jetBrainsWeights = [300, 400, 500, 600, 700, 800] as const
const singleFaceWeights = [400, 700] as const

export const shippedFontOptions: ShippedFontOption[] = [
  { label: 'Inter', value: "'Inter', system-ui, sans-serif", weights: fullVariableWeights },
  { label: 'Georgia', value: "Georgia, 'Times New Roman', serif", weights: fullVariableWeights },
  { label: 'Impact', value: "'Impact', 'Arial Black', 'Franklin Gothic Heavy', sans-serif", weights: fullVariableWeights },
  { label: 'Arial', value: "'Arial', sans-serif", weights: fullVariableWeights }
]

export const libraryFontOptions: LibraryFontOption[] = [
  { id: 'bangers', label: 'Bangers', value: "'Bangers', cursive", category: 'Display', variable: false, sample: 'Aa Bb', weights: singleFaceWeights },
  { id: 'great-vibes', label: 'Great Vibes', value: "'Great Vibes', cursive", category: 'Script', variable: false, sample: 'Aa Bb', weights: singleFaceWeights },
  { id: 'jetbrains-mono', label: 'JetBrains Mono', value: "'JetBrains Mono', monospace", category: 'Monospace', variable: true, sample: 'Aa 01', weights: jetBrainsWeights },
  { id: 'marck-script', label: 'Marck Script', value: "'Marck Script', cursive", category: 'Script', variable: false, sample: 'Aa Bb', weights: singleFaceWeights },
  { id: 'nanum-pen-script', label: 'Nanum Pen Script', value: "'Nanum Pen Script', cursive", category: 'Handwriting', variable: false, sample: 'Aa Bb', weights: singleFaceWeights },
  { id: 'permanent-marker', label: 'Permanent Marker', value: "'Permanent Marker', cursive", category: 'Display', variable: false, sample: 'Aa Bb', weights: singleFaceWeights },
  { id: 'press-start-2p', label: 'Press Start 2P', value: "'Press Start 2P', monospace", category: 'Pixel', variable: false, sample: 'Aa 12', weights: singleFaceWeights },
  { id: 'rancho', label: 'Rancho', value: "'Rancho', cursive", category: 'Handwriting', variable: false, sample: 'Aa Bb', weights: singleFaceWeights }
]

const allAvailableFontOptions = [...shippedFontOptions, ...libraryFontOptions]

function firstFontName(value: string): string {
  return value.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '') || 'Current font'
}

export function inspectorFontWeightOptions(fontFamily: EditorValue): Array<{ label: string; value: string }> {
  const raw = typeof fontFamily === 'string' ? fontFamily.trim() : ''
  const primary = raw ? firstFontName(raw).toLocaleLowerCase() : ''
  const matched = primary
    ? allAvailableFontOptions.find((option) => option.label.toLocaleLowerCase() === primary)
    : undefined
  const allowed = matched?.weights
  if (!allowed) return allFontWeightOptions.map((option) => ({ ...option }))
  return allFontWeightOptions
    .filter((option) => allowed.includes(Number(option.value)))
    .map((option) => ({ ...option }))
}

export function inspectorFontOptions(currentValue: EditorValue): Array<{ label: string; value: string }> {
  const current = typeof currentValue === 'string' ? currentValue.trim() : ''
  const options = shippedFontOptions.map(({ label, value }) => ({ label, value }))
  if (current && !options.some((option) => option.value === current)) {
    const currentLabel = firstFontName(current)
    const duplicateLabel = options.findIndex((option) => option.label.toLocaleLowerCase() === currentLabel.toLocaleLowerCase())
    if (duplicateLabel >= 0) options.splice(duplicateLabel, 1)
    options.unshift({ label: currentLabel, value: current })
  }
  return options
}

function fallbackDefinition(property: PropertyRegistryEntry): InspectorPresentationDefinition {
  if (property.propertyKey.startsWith('runtime.') && property.databaseMapping.kind === 'snapshot') return advanced(property.label)
  if (property.propertyKey.startsWith('advanced.')) return advanced(property.label)
  if (property.propertyKey.startsWith('runtime:') || property.databaseMapping.kind === 'runtime') {
    return dynamicPathDefinitions[property.propertyPath] ?? {}
  }
  return {}
}

function defaultClassification(property: PropertyRegistryEntry, definition: InspectorPresentationDefinition): InspectorPropertyClassification {
  if (definition.classification) return definition.classification
  if (definition.mode === 'advanced' || property.category === 'behavior') return 'ADVANCED ONLY'
  return 'USER-FRIENDLY'
}

export function resolveInspectorPresentation(
  property: PropertyRegistryEntry,
  objectType?: EditorObjectType
): ResolvedInspectorPresentation {
  const baseDefinition = { ...fallbackDefinition(property), ...(definitions.get(property.propertyKey) ?? {}) }
  const typeOverride = objectType
    ? baseDefinition.typeOverrides?.find((candidate) => candidate.objectTypes.includes(objectType))
    : undefined
  const definition = {
    ...baseDefinition,
    ...typeOverride,
    controlOptions: typeOverride?.controlOptions
      ? { ...baseDefinition.controlOptions, ...typeOverride.controlOptions }
      : baseDefinition.controlOptions
  }
  const sourceCategory = definition.category ?? property.category
  const category = categoryPresentation[sourceCategory] ?? {
    category: sourceCategory,
    categoryLabel: property.categoryLabel ?? sourceCategory.toUpperCase(),
    categoryOrder: property.categoryOrder ?? 80
  }
  const hiddenByType = Boolean(objectType && definition.hiddenForTypes?.includes(objectType))
  const advancedByType = Boolean(objectType && definition.advancedForTypes?.includes(objectType))
  const classification = hiddenByType
    ? 'DUPLICATE / REDUNDANT'
    : advancedByType
      ? 'ADVANCED ONLY'
      : defaultClassification(property, definition)
  return {
    label: definition.label ?? property.label,
    category: advancedByType ? 'advanced' : category.category,
    categoryLabel: advancedByType ? 'ADVANCED' : definition.categoryLabel ?? category.categoryLabel,
    categoryOrder: advancedByType ? 90 : definition.categoryOrder ?? category.categoryOrder,
    order: definition.order ?? property.order,
    rowKey: definition.rowKey ?? property.rowKey ?? property.propertyKey,
    mode: hiddenByType ? 'hidden' : advancedByType ? 'advanced' : definition.mode ?? 'simple',
    control: definition.control ?? property.control,
    adapter: definition.adapter ?? 'identity',
    unit: definition.unit ?? property.unit,
    minimum: definition.minimum ?? property.minimum,
    maximum: definition.maximum ?? property.maximum,
    step: definition.step ?? property.step,
    options: definition.options ?? property.options,
    controlOptions: definition.controlOptions ?? property.controlOptions,
    resolvedStyle: definition.resolvedStyle,
    classification,
    problem: definition.problem ?? (classification === 'USER-FRIENDLY' ? 'No default-mode usability issue.' : 'Presented according to its Inspector classification.'),
    friendlyUi: definition.friendlyUi ?? (definition.mode === 'advanced' ? 'Available in Advanced.' : definition.label ?? property.label),
    advancedRaw: definition.advancedRaw ?? false,
    advancedEditable: definition.advancedEditable ?? false,
    hideWhenUnavailable: definition.hideWhenUnavailable ?? false,
    helperText: definition.helperText ?? property.helperText
  }
}

function finiteNumber(value: EditorValue): number | null {
  const number = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  return Number.isFinite(number) ? number : null
}

function rounded(value: number): number {
  return Number(value.toFixed(2))
}

function simplePixelValue(value: EditorValue): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const match = String(value ?? '').trim().match(/^(-?\d+(?:\.\d+)?)(?:px)?$/i)
  return match ? Number(match[1]) : null
}

function degreeValue(value: EditorValue): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const match = String(value ?? '').trim().match(/^(-?\d+(?:\.\d+)?)(?:deg)?$/i)
  return match ? Number(match[1]) : null
}

const fontWeightPresets = [300, 400, 500, 600, 700, 800, 900] as const

function fontWeightOptionValue(value: EditorValue, allowedWeights?: number[]): string | null {
  const candidates = allowedWeights && allowedWeights.length > 0 ? allowedWeights : [...fontWeightPresets]
  let numeric: number | null = null
  if (typeof value === 'string') {
    const normalized = value.trim().toLocaleLowerCase()
    if (!normalized) return null
    if (normalized === 'normal') numeric = 400
    else if (normalized === 'bold' || normalized === 'bolder') numeric = 700
    else if (normalized === 'lighter') numeric = 300
  }
  if (numeric === null) numeric = finiteNumber(value)
  if (numeric === null) return null
  const nearest = candidates.reduce((best, candidate) => (
    Math.abs(candidate - numeric) < Math.abs(best - numeric) ? candidate : best
  ), candidates[0] ?? 400)
  return String(nearest)
}

function cssColorToHex(value: EditorValue): string | null {
  if (typeof value !== 'string') return null
  const input = value.trim()
  if (!input) return null
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(input) || input.toLowerCase() === 'transparent') return input.toLowerCase()
  const match = input.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i)
  if (!match) return null
  const alpha = match[4] === undefined ? 1 : Number(match[4])
  if (Number.isFinite(alpha) && alpha <= 0) return 'transparent'
  const hex = (raw: string | undefined) => Math.min(255, Math.max(0, Math.round(Number(raw ?? 0)))).toString(16).padStart(2, '0')
  const base = `#${hex(match[1])}${hex(match[2])}${hex(match[3])}`
  return alpha < 0.999 ? `${base}${Math.min(255, Math.max(0, Math.round(alpha * 255))).toString(16).padStart(2, '0')}` : base
}

export function formatInspectorValue(
  presentation: ResolvedInspectorPresentation,
  canonicalValue: EditorValue,
  resolvedValue?: string
): string | number | boolean | null {
  if (presentation.adapter === 'css-pixels') {
    const direct = simplePixelValue(canonicalValue)
    const resolved = simplePixelValue(resolvedValue)
    return rounded(direct ?? resolved ?? 0)
  }
  if (presentation.adapter === 'rotation-degrees') return rounded(degreeValue(canonicalValue) ?? 0)
  if (presentation.adapter === 'opacity-percent') return rounded((finiteNumber(canonicalValue) ?? 1) * 100)
  if (presentation.adapter === 'font-family') {
    if (typeof canonicalValue === 'string' && canonicalValue.trim()) return canonicalValue
    const resolvedName = typeof resolvedValue === 'string' ? firstFontName(resolvedValue) : ''
    const matched = resolvedName
      ? allAvailableFontOptions.find((option) => option.label.toLocaleLowerCase() === resolvedName.toLocaleLowerCase())
      : undefined
    return matched?.value ?? (typeof resolvedValue === 'string' && resolvedValue.trim() ? resolvedValue : '')
  }
  if (presentation.adapter === 'color') {
    if (typeof canonicalValue === 'string' && canonicalValue.trim()) return canonicalValue
    return cssColorToHex(resolvedValue) ?? '#49362f'
  }
  if (presentation.adapter === 'font-weight') {
    const allowed = presentation.options?.map((option) => Number(option.value)).filter((n) => Number.isFinite(n))
    return fontWeightOptionValue(canonicalValue, allowed) ?? fontWeightOptionValue(resolvedValue, allowed) ?? '400'
  }
  if (presentation.control === 'select' && typeof canonicalValue === 'number') return String(canonicalValue)
  return typeof canonicalValue === 'string' || typeof canonicalValue === 'number' || typeof canonicalValue === 'boolean' || canonicalValue === null
    ? canonicalValue
    : ''
}

export function parseInspectorValue(
  presentation: ResolvedInspectorPresentation,
  friendlyValue: string | number | boolean
): string | number | boolean {
  if (presentation.adapter === 'css-pixels') return `${finiteNumber(friendlyValue) ?? 0}px`
  if (presentation.adapter === 'rotation-degrees') return `${finiteNumber(friendlyValue) ?? 0}deg`
  if (presentation.adapter === 'opacity-percent') return Math.min(1, Math.max(0, (finiteNumber(friendlyValue) ?? 0) / 100))
  if (presentation.adapter === 'font-weight') return finiteNumber(friendlyValue) ?? 400
  return friendlyValue
}

export function inspectorValueIsComplex(presentation: ResolvedInspectorPresentation, canonicalValue: EditorValue): boolean {
  if (presentation.adapter === 'css-pixels') return canonicalValue !== '' && canonicalValue !== null && canonicalValue !== undefined && simplePixelValue(canonicalValue) === null
  if (presentation.adapter === 'rotation-degrees') return canonicalValue !== '' && canonicalValue !== null && canonicalValue !== undefined && degreeValue(canonicalValue) === null
  return false
}

export function normalizeInspectorCategory(category: string): string {
  if (category === 'behavior') return 'advanced'
  if (category === 'responsive' || category === 'position') return 'layout'
  return category
}

export function listInspectorPresentationMetadata(): Array<{ propertyKey: string; definition: InspectorPresentationDefinition }> {
  return [...definitions.entries()].map(([propertyKey, definition]) => ({ propertyKey, definition: { ...definition } }))
}
