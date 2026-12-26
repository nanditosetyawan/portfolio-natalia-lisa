<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Award, ClipboardCopy, ClipboardPaste, ExternalLink, Eye, EyeOff, Layers, Lock, Palette, RotateCw, Sparkles, Unlock } from 'lucide-vue-next'
import HomePage from '../guest/HomePage.vue'
import ContactDetail from '../guest/ContactDetail.vue'
import type { RuntimeAdminProperty } from '../../composables/useAdminEntityRegistry'
import { useEditorObjectRegistry, type EditorRuntimeObject } from '../../composables/useEditorObjectRegistry'
import { usePhotoAreaRegistry } from '../../composables/usePhotoAreaRegistry'
import { useCertificatesStore } from '../../stores/certificates'
import { useSiteStore } from '../../stores/site'
import {
  editorDraftRepository,
  editorPublishRepository,
  guestPublishedRepository,
  PublishConflictError,
  PublishValidationError,
  RevisionConflictError
} from '../../repositories/editorRevisionRepository'
import {
  editorHasChanges,
  editorSaveStatus,
  markEditorChanged,
  registerEditorSave,
  saveEditor
} from '../../composables/useEditorSession'
import { productFeedback } from '../../composables/useProductFeedback'
import PropertyControl from './components/PropertyControl.vue'
import PropertyInputControl from './components/property-controls/PropertyInputControl.vue'
import EditorObjectNavigator from './components/EditorObjectNavigator.vue'
import AssetPickerModal from './components/AssetPickerModal.vue'
import FramePickerModal, { type FrameApplyPayload } from './components/FramePickerModal.vue'
import DesignSystemPanel from './components/DesignSystemPanel.vue'
import ElementsPickerPanel, { type ElementsSectionOption } from './components/ElementsPickerPanel.vue'
import { useEditorStore } from '../../stores/editor'
import { useMediaLibraryStore } from '../../stores/mediaLibrary'
import { useDesignSystemStore } from '../../stores/designSystem'
import { useAuthStore } from '../../stores/auth'
import { loadDefaultRuntimeTemplate } from '../../runtime/defaultRuntimeSnapshot'
import { isVideoMediaSource } from '../../utils/videoMediaPlayer'
import {
  editorPublishErrors,
  editorPublishStatus,
  registerEditorPublish,
  resetEditorPublishFeedback
} from '../../composables/useEditorPublish'
import { invalidatePublishedRuntimeCache } from '../../runtime/publishedRuntime'
import {
  isPropertyEnabled,
  propertyRegistry,
  readSnapshotPath,
  resolveProperties,
  resolvePropertyPath
} from '../../editor/propertyRegistry'
import {
  buttonSizeRegistry,
  buttonStyleRegistry,
  designTokenRegistry,
  propertyTokenMetadata,
  reusableComponentRegistry
} from '../../editor/designSystemRegistry'
import {
  applyRegisteredObjectProperties,
  applyRegisteredSnapshotProperties,
  provideSnapshotDomReapply,
  restoreRegisteredSnapshotProperties
} from '../../editor/propertyRuntime'
import {
  buildSemanticTargetIndex,
  pickObjectDomTarget,
  resolveObjectDomTarget,
  resolveObjectDomTargets,
  SHARED_CERTIFICATE_STYLE_IDS
} from '../../editor/objectDomTarget'
import {
  deleteEditorInstanceChanges,
  deleteEditorInstancesChanges,
  duplicateDecorationInstanceChanges,
  duplicateImageInstancesChanges,
  insertDecorationInstanceChanges,
  insertImageInstanceChanges,
  reorderEditorInstanceChanges,
  type DuplicateImageInstanceInput
} from '../../editor/editorInstanceCommands'
import {
  assertCanInsertEditorInstance,
  findEditorInstance,
  findSnapshotObjectReference,
  isDynamicInstance,
  MAX_DECORATION_INSTANCES_PER_SECTION,
  MAX_DYNAMIC_INSTANCES_PER_SECTION,
  normalizeEditorSectionId,
  sectionDecorationCount
} from '../../editor/editorInstances'
import { EDITOR_SNAPSHOT_SCHEMA_VERSION } from '../../types/editorSnapshot'
import {
  DEFAULT_INSERT_DECORATION_COLOR,
  DEFAULT_INSERT_DECORATION_OPACITY,
  getDecorationMotif,
  type DecorationMotifId
} from '../../editor/decorationCatalog'
import { upgradeSnapshotToManagedDecorations } from '../../editor/editorSnapshot'
import {
  formatInspectorValue,
  inspectorFontOptions,
  inspectorFontWeightOptions,
  inspectorValueIsComplex,
  normalizeInspectorCategory,
  parseInspectorValue,
  resolveInspectorPresentation,
  type ResolvedInspectorPresentation
} from '../../editor/inspectorPresentation'
import {
  hasAnimation,
  readAnimationInspectorValue,
  updateAnimationConfiguration,
  type AnimationPropertyField
} from '../../editor/animationRegistry'
import {
  applyAnimationObject,
  applyAnimationRuntime,
  prefersReducedMotion,
  previewAnimation,
  restoreAnimationRuntime
} from '../../runtime/animationRuntime'
import { renderDynamicInstances } from '../../runtime/dynamicInstanceRuntime'
import {
  applyResponsiveObjectProperties,
  cloneResponsiveObjectChanges,
  defaultResponsiveCanvasPresetId,
  effectiveResponsiveLayout,
  isResponsiveLayoutPropertyEnabled,
  materializeResponsiveObjectSnapshot,
  objectHasResponsiveData,
  readResponsiveLayoutPropertyState,
  removeResponsiveObjectChanges,
  resolveResponsiveLayoutProperties,
  resolveResponsiveSnapshotProperty,
  responsiveCanvasPresets,
  responsiveLayoutFieldPath,
  responsiveLayoutPropertyChanges,
  responsiveLayoutResetChanges,
  responsiveLayoutValues,
  responsiveSnapshotResetChange,
  responsiveSnapshotEntityId,
  responsiveSnapshotWritePath,
  restoreResponsiveObjectProperties,
  restoreResponsiveSnapshotProperties,
  type ResponsiveBreakpoint,
  type ResponsiveCanvasPresetId,
  type ResponsiveLayoutProperty,
  type ResponsiveLayoutPropertyState,
  type ResponsiveSnapshotPropertyState
} from '../../editor/responsiveLayout'
import type {
  DraftMediaReference,
  EditorCommand,
  EditorCommandType,
  EditorObjectType,
  EditorObjectUxMetadata,
  EditorValue,
  EntityDescriptor,
  EditorObject,
  PropertyRegistryEntry,
  PropertyVisibilityContext
} from '../../types/editor'
import type { AnimationSettings, EditorSnapshot, LayoutSettings, SnapshotMediaModel, SnapshotMediaReference } from '../../types/editorSnapshot'
import type { MediaLibraryAsset } from '../../types/mediaLibrary'
import { validateMediaUploadFile } from '../../lib/mediaUploadRules'
import { sanitizeLegacyMediaOutlines } from '../../editor/editorSnapshot'
import { resolveMediaSource } from '../../repositories/mediaRepository'
import type {
  ButtonSizeId,
  ButtonVariantId,
  DesignReferenceContext,
  DesignScope,
  SavedComponentPreset,
  SavedSectionTemplate,
  TypographyRoleId
} from '../../types/designSystem'

interface PanelProperty {
  key: string
  metadata: PropertyRegistryEntry
  runtimeProperty?: RuntimeAdminProperty
  responsiveProperty?: ResponsiveLayoutProperty
}

interface InspectorPanelProperty extends PanelProperty {
  inspectorKey: string
  presentation: ResolvedInspectorPresentation
  advancedRaw: boolean
}

interface PanelRow {
  key: string
  properties: InspectorPanelProperty[]
}

interface PanelGroup {
  key: string
  label: string
  presentation: 'inline' | 'accordion'
  rows: PanelRow[]
}

type SelectionMode = 'replace' | 'additive' | 'range'
type AlignmentMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'

interface InlineTextEdit {
  entity: EditorRuntimeObject
  property: RuntimeAdminProperty
  element: HTMLElement
  originalValue: string
}

interface SelectionBoxState {
  active: boolean
  startX: number
  startY: number
  currentX: number
  currentY: number
}

interface ContextMenuState {
  open: boolean
  x: number
  y: number
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se'

interface ResizeOverlayBox {
  left: number
  top: number
  width: number
  height: number
  angleDeg: number
  scale: number
}

interface SelectionOverlayBox extends ResizeOverlayBox {
  key: string
  primary: boolean
  locked: boolean
  hidden: boolean
  background: boolean
}

interface CornerResizeState {
  pointerId: number
  objectId: string
  element: HTMLElement
  corner: ResizeCorner
  sx: -1 | 1
  sy: -1 | 1
  startClientX: number
  startClientY: number
  startWidth: number
  startHeight: number
  aspectRatio: number
  angleRad: number
  oppViewportX: number
  oppViewportY: number
  startLayoutX: EditorValue
  startLayoutY: EditorValue
  originalWidth: string
  originalHeight: string
  originalTranslate: string
  canReposition: boolean
  moved: boolean
  lastWidth: number
  lastHeight: number
  lastDriftX: number
  lastDriftY: number
}

interface HandleRotateState {
  pointerId: number
  objectId: string
  element: HTMLElement
  centerX: number
  centerY: number
  startRotationDeg: number
  lastPointerAngleDeg: number
  cumulativeDeltaDeg: number
  originalRotate: string
  moved: boolean
  lastDeg: number
}

interface PreviewDragState {
  pointerId: number
  startX: number
  startY: number
  moved: boolean
  elements: Array<{
    objectId: string
    sectionId: string
    element: HTMLElement
    host: HTMLElement
    originalTranslate: string
    originalZIndex: string
    baseZ: number
  }>
}

interface MediaInsertionContext {
  section: string
  sectionId: string
  anchorObjectId: string | null
  layout: LayoutSettings
}

type AssetPickerMode = 'insert' | 'replace'

type LibraryRouteName = 'admin-drafts' | 'admin-favorites' | 'admin-certificates'

const site = useSiteStore()
const route = useRoute()
const router = useRouter()
const editor = useEditorStore()
const auth = useAuthStore()
const certificates = useCertificatesStore()
const editorEntities = useEditorObjectRegistry(computed(() => editor.draftSnapshot))
const photoRegistry = usePhotoAreaRegistry()
const mediaLibrary = useMediaLibraryStore()
const designSystem = useDesignSystemStore()
designSystem.initialize()

const saveStatus = ref('')
const initializationError = ref('')
const editorReady = ref(false)
const showOpenModal = ref(false)
const showUnsavedModal = ref(false)
const showAssetPicker = ref(false)
const showMediaKindChoice = ref(false)
const assetPickerCategory = ref<'image' | 'video'>('image')
const showFramePicker = ref(false)
const assetPickerMode = ref<AssetPickerMode>('insert')
const assetPickerTargetObjectId = ref<string | null>(null)
const assetPickerInsertionContext = ref<MediaInsertionContext | null>(null)
const showDesignSystem = ref(false)
const showElementsPanel = ref(false)
const animationClipboard = ref<AnimationSettings | null>(null)
const reducedMotionActive = ref(false)
const pendingLibrary = ref<LibraryRouteName | null>(null)
const canvasScroll = ref<HTMLElement | null>(null)
const canvasContainer = ref<HTMLElement | null>(null)
const controlPanel = ref<HTMLElement | null>(null)
const previewStage = ref<HTMLElement | null>(null)
const previewRuntime = ref<HTMLElement | null>(null)
const fitScale = ref(0.6)
const userZoom = ref<number | null>(null)
const previewHeight = ref(760)
const activeCanvasPresetId = ref<ResponsiveCanvasPresetId>(defaultResponsiveCanvasPresetId)
const draftScope = ref(`editor-session-${crypto.randomUUID()}`)
const mediaInputVersion = ref(0)
const inlineTextEdit = ref<InlineTextEdit | null>(null)
const selectionBox = ref<SelectionBoxState>({ active: false, startX: 0, startY: 0, currentX: 0, currentY: 0 })
const contextMenu = ref<ContextMenuState>({ open: false, x: 0, y: 0 })
const selectionGap = ref(16)
const previewUpdateDuration = ref(0)
const previewUpdateCount = ref(0)
const mediaDropTargetId = ref<string | null>(null)
const designLinkScopes = ref<Record<string, DesignScope>>({})
const isPanning = ref(false)
const mediaPreviewUrls = new Map<string, string>()
const managedMediaAreaIds = new Set<string>()
const pendingPreviewObjectIds = new Set<string>()
let selectedPreviewElement: HTMLElement | null = null
let previewObserver: ResizeObserver | null = null
let previewMetricsFrameRequest = 0
let previewFrameRequest = 0
let previewHeightTimer: number | null = null
let previewHeightFrameRequest = 0
let selectObjectRetryTimer: number | null = null
let panPointerId: number | null = null
let panStartX = 0
let panStartY = 0
let panScrollLeft = 0
let panScrollTop = 0
let selectionBoxMoved = false
let selectionBoxAdditive = false
let previewDrag: PreviewDragState | null = null
const resizeOverlayBox = ref<ResizeOverlayBox | null>(null)
const selectionOverlayBoxes = ref<SelectionOverlayBox[]>([])
interface MediaPanEditState {
  objectId: string
  photoAreaId: string
  element: HTMLElement
  mediaEl: HTMLImageElement | HTMLVideoElement
  naturalWidth: number
  naturalHeight: number
  objectFit: 'cover' | 'contain' | 'scale-down'
  angleRad: number
  startPosX: number
  startPosY: number
  currentPosX: number
  currentPosY: number
  originalObjectPosition: string
}
interface MediaPanPointerDrag {
  pointerId: number
  startClientX: number
  startClientY: number
}
const mediaPanEdit = ref<MediaPanEditState | null>(null)
const mediaPanDragging = ref(false)
const mediaPanOverlayBox = ref<ResizeOverlayBox | null>(null)
let mediaPanDrag: MediaPanPointerDrag | null = null
let cornerResize: CornerResizeState | null = null
let handleRotate: HandleRotateState | null = null
const liveRotateDraft = ref<{ objectId: string; deg: number } | null>(null)
let unregisterSave: (() => void) | null = null
let unregisterPublish: (() => void) | null = null
let reducedMotionQuery: MediaQueryList | null = null

const offlineBlobDataUrls = new Map<string, string>()
const PERSISTED_WORKSPACE_KEY = 'portfolio:editor-unsaved-workspace:v1'
const AUTO_SAVE_DELAY_MS = 4500
let persistWorkspaceTimer: number | null = null
let autoSaveTimer: number | null = null
let inFlightSavePromise: Promise<void> | null = null
let autoSavePausedForConflict = false

function clearAutoSaveTimer(): void {
  if (autoSaveTimer !== null) {
    window.clearTimeout(autoSaveTimer)
    autoSaveTimer = null
  }
}

function canRunAutoSave(): boolean {
  return editorReady.value
    && !editor.isSavingDraft
    && !editor.isPublishing
    && !inFlightSavePromise
    && !autoSavePausedForConflict
    && (editor.hasUnsavedChanges || editorHasChanges.value)
    && editor.registeredPropertyErrors.length === 0
    && !inlineTextEdit.value
    && !mediaPanEdit.value
    && !previewDrag?.moved
    && !cornerResize?.moved
    && !handleRotate?.moved
}

function scheduleAutoSaveDraft(): void {
  if (typeof window === 'undefined' || !editorReady.value) return
  clearAutoSaveTimer()
  if (autoSavePausedForConflict || (!editor.hasUnsavedChanges && !editorHasChanges.value)) return
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = null
    void runAutoSaveDraft()
  }, AUTO_SAVE_DELAY_MS)
}

async function runAutoSaveDraft(): Promise<void> {
  if (!canRunAutoSave()) {
    if (editorReady.value && (editor.hasUnsavedChanges || editorHasChanges.value) && !autoSavePausedForConflict) {
      scheduleAutoSaveDraft()
    }
    return
  }
  try {
    await saveDraft()
  } catch {
    // Non-fatal: saveDraft updates status/conflict state and preserves sessionStorage backup.
  }
}

interface PersistedUnsavedWorkspace {
  version: 1
  userId: string | null
  draftRevisionId: string | null
  draftRevisionNumber: number | null
  draftName?: string | null
  draftLockVersion: number | null
  baseRevisionNumber: number | null
  publishedRevisionNumber: number | null
  savedContentSignature: string
  activeCanvasPresetId: ResponsiveCanvasPresetId
  snapshot: EditorSnapshot
  mediaReferences: DraftMediaReference[]
  transientPreviews?: Record<string, string>
  commandHistory?: EditorCommand[]
  redoHistory?: EditorCommand[]
}

function clearPersistedUnsavedWorkspace(): void {
  if (typeof window === 'undefined') return
  if (persistWorkspaceTimer !== null) {
    window.clearTimeout(persistWorkspaceTimer)
    persistWorkspaceTimer = null
  }
  try { window.sessionStorage.removeItem(PERSISTED_WORKSPACE_KEY) } catch { /* storage is optional */ }
}

function readPersistedUnsavedWorkspace(): PersistedUnsavedWorkspace | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(PERSISTED_WORKSPACE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedUnsavedWorkspace> | null
    const userId = auth.session?.user?.id ?? null
    if (!parsed || parsed.version !== 1 || parsed.userId !== userId) return null
    if (typeof parsed.savedContentSignature !== 'string' || !parsed.snapshot || typeof parsed.snapshot !== 'object') return null
    if (!parsed.snapshot.content || !parsed.snapshot.session) return null
    return parsed as PersistedUnsavedWorkspace
  } catch {
    return null
  }
}

function collectTransientPreviews(snapshot: EditorSnapshot): Record<string, string> {
  const previews: Record<string, string> = {}
  for (const reference of snapshot.media.references) {
    const fallback = offlineBlobDataUrls.get(reference.assetId)
    if (fallback && reference.uri.startsWith('blob:')) previews[reference.assetId] = fallback
  }
  return previews
}

function flushPersistedUnsavedWorkspace(): void {
  if (typeof window === 'undefined' || !editorReady.value || editor.isSavingDraft) return
  if (persistWorkspaceTimer !== null) {
    window.clearTimeout(persistWorkspaceTimer)
    persistWorkspaceTimer = null
  }
  if (!editor.hasUnsavedChanges && !editorHasChanges.value) {
    clearPersistedUnsavedWorkspace()
    return
  }
  editor.setViewport({
    selectedEntityId: editor.selectedObjectId,
    selectedSection: editor.selectedSection,
    activeAccordion: editor.activeAccordion,
    previewScrollTop: canvasScroll.value?.scrollTop ?? editor.draftSnapshot.session.previewScrollTop,
    previewScrollLeft: canvasScroll.value?.scrollLeft ?? editor.draftSnapshot.session.previewScrollLeft,
    zoom: previewScale.value,
    userZoom: userZoom.value
  }, false)
  const snapshot = cloneEditorData(editor.draftSnapshot)
  const payload: PersistedUnsavedWorkspace = {
    version: 1,
    userId: auth.session?.user?.id ?? null,
    draftRevisionId: editor.draftRevisionId,
    draftRevisionNumber: editor.draftRevisionNumber,
    draftName: editor.draftName,
    draftLockVersion: editor.draftLockVersion,
    baseRevisionNumber: editor.baseRevisionNumber,
    publishedRevisionNumber: editor.publishedRevisionNumber,
    savedContentSignature: editor.savedContentSignature,
    activeCanvasPresetId: activeCanvasPresetId.value,
    snapshot,
    mediaReferences: cloneEditorData(editor.draftMediaReferences),
    transientPreviews: collectTransientPreviews(snapshot),
    commandHistory: cloneEditorData(editor.commandHistory),
    redoHistory: cloneEditorData(editor.redoHistory)
  }
  try {
    window.sessionStorage.setItem(PERSISTED_WORKSPACE_KEY, JSON.stringify(payload))
  } catch {
    try {
      window.sessionStorage.setItem(PERSISTED_WORKSPACE_KEY, JSON.stringify({ ...payload, commandHistory: [], redoHistory: [] }))
    } catch {
      try {
        // Drop only offline data-URL blobs on extreme uploads so core edits never lose persistence.
        window.sessionStorage.setItem(PERSISTED_WORKSPACE_KEY, JSON.stringify({ ...payload, transientPreviews: {}, commandHistory: [], redoHistory: [] }))
      } catch {
        // Storage quota exceeded on very large snapshots; keep in-memory state active.
      }
    }
  }
}

function schedulePersistedUnsavedWorkspace(): void {
  if (typeof window === 'undefined' || !editorReady.value) return
  if (persistWorkspaceTimer !== null) window.clearTimeout(persistWorkspaceTimer)
  persistWorkspaceTimer = window.setTimeout(() => {
    persistWorkspaceTimer = null
    flushPersistedUnsavedWorkspace()
  }, 60)
}

function workspaceMatchesRequestedDraft(
  requestedDraftId: string | undefined,
  candidateDraftId: string | null,
  activeDraftId: string | null
): boolean {
  if (requestedDraftId === 'new') return candidateDraftId === null
  if (requestedDraftId) return candidateDraftId === requestedDraftId
  return candidateDraftId === null || candidateDraftId === activeDraftId
}

function cloneEditorData<T>(value: T): T {
  const raw = value && typeof value === 'object' ? toRaw(value as object) : value
  if (Array.isArray(raw)) return raw.map((item) => cloneEditorData(item)) as T
  if (raw && typeof raw === 'object') {
    return Object.fromEntries(Object.entries(raw).map(([key, item]) => [key, cloneEditorData(item)])) as T
  }
  return raw as T
}

const sections = computed(() => [...new Set(editorEntities.value.map((entity) => entity.section))])
const selectedSection = computed({
  get: () => editor.selectedSection,
  set: (section: string) => {
    const first = editorEntities.value.find((entity) => entity.section === section)
    if (first) selectEntity(first.id)
  }
})
const sectionEntities = computed(() => editorEntities.value.filter((entity) => entity.section === selectedSection.value))
const selectedEntityId = computed({
  get: () => editor.selectedObjectId,
  set: (entityId: string) => { selectEntity(entityId) }
})
const selectedEntity = computed(() => editorEntities.value.find((entity) => entity.id === editor.selectedObjectId))
const isCertificateStyleSelected = computed(() => Boolean(
  selectedEntity.value && SHARED_CERTIFICATE_STYLE_IDS.has(selectedEntity.value.id)
))
const certificateStyleTargets = computed(() => {
  if (!isCertificateStyleSelected.value) return []
  return [
    { id: 'certificate-card', label: 'Kartu' },
    { id: 'certificate-card-title', label: 'Judul' },
    { id: 'certificate-card-date', label: 'Tanggal' },
    { id: 'certificate-card-description', label: 'Deskripsi' },
    { id: 'certificate-download-btn', label: 'Tombol Download' }
  ].filter((item) => editorEntities.value.some((entity) => entity.id === item.id))
})
const isFontSelected = computed(() => {
  const entity = selectedEntity.value
  if (!entity) return false
  return entity.type === 'Text' || entity.kind === 'text' || Boolean(entity.capabilities?.includes('typography'))
})
const CATEGORY_DISABLED_NOTICE = 'Deselect Font to Use Media Feature'
function isCategoryDisabled(category: string): boolean {
  return category === 'media' && isFontSelected.value
}
watch(
  [isFontSelected, () => editor.activeAccordion],
  ([isFont, currentAccordion]) => {
    if (isFont && currentAccordion === 'media') {
      editor.setAccordion('font')
    }
  },
  { immediate: true }
)
function photoAreaForEntity(entity: EditorRuntimeObject | undefined) {
  if (!entity?.photoAreaId) return undefined
  const fixed = photoRegistry.find(entity.photoAreaId)
  if (fixed) return fixed
  const instance = findEditorInstance(editor.draftSnapshot, entity.id)
  if (!instance || instance.source.kind !== 'media-assignment') return undefined
  const { assignmentEntityId } = instance.source
  const assignment = editor.draftSnapshot.media.assignments.find((candidate) => candidate.entityId === assignmentEntityId)
  const reference = assignment ? editor.draftSnapshot.media.references.find((candidate) => candidate.assetId === assignment.assetId) : undefined
  return {
    id: instance.instanceId,
    role: assignment?.role ?? 'dynamic-image',
    section: entity.section,
    label: instance.label,
    source: reference?.uri ?? '',
    objectPosition: assignment?.objectPosition ?? '50% 50%'
  }
}
const selectedPhotoArea = computed(() => photoAreaForEntity(selectedEntity.value))
const selectedMediaAssignment = computed(() => selectedPhotoArea.value
  ? editor.draftSnapshot.media.assignments.find((assignment) => assignment.entityId === selectedPhotoArea.value?.id) ?? null
  : null)
const selectedObjectLocked = computed(() => editor.selectedObjectState.locked)
const selectedObjectHidden = computed(() => editor.selectedObjectState.hidden)
const selectedObjectCount = computed(() => editor.selectedObjectIds.length)
const selectedRuntimeObjects = computed(() => editor.selectedObjectIds.flatMap((objectId) => {
  const object = editorEntities.value.find((candidate) => candidate.id === objectId)
  return object ? [object] : []
}))
const activeCanvasPreset = computed(() => responsiveCanvasPresets.find((preset) => preset.id === activeCanvasPresetId.value) ?? responsiveCanvasPresets[0])
const activeBreakpoint = computed<ResponsiveBreakpoint>(() => activeCanvasPreset.value.breakpoint)
const activeCanvasWidth = computed(() => activeCanvasPreset.value.width)
const activeViewportLabel = 'Desktop'
const previewScale = computed(() => userZoom.value ?? fitScale.value)
const sourceLabel = computed(() => editor.draftRevisionId
  ? `Editing: ${route.query.source === 'favorite' ? 'Favorite - ' : ''}${editor.draftName?.trim() || `Draft #${editor.draftRevisionNumber ?? '-'}`}`
  : 'Editing: New draft from Published')
const canAlignSelection = computed(() => editor.selectedObjectIds.length > 1)
const canDistributeSelection = computed(() => editor.selectedObjectIds.length > 2)
const canDuplicateSelection = computed(() => selectedRuntimeObjects.value.some((object) => (
  !object.ux?.excludedProperties?.includes('media.duplicateReference')
  && (
    Boolean(object.ux?.collectionPath)
    || object.kind === 'decoration'
    || (object.type === 'Image' && editor.draftSnapshot.media.assignments.some((assignment) => assignment.entityId === object.photoAreaId))
  )
  && !editor.objectState(object.id).locked
)))

const DECORATION_TARGET_SECTIONS: ReadonlyArray<readonly [string, string]> = [
  ['portfolio', 'Portfolio'],
  ['about', 'About'],
  ['education', 'Education'],
  ['college', 'College'],
  ['shs', 'SHS'],
  ['experience', 'Experience'],
  ['certificate', 'Certificate'],
  ['contact', 'Contact'],
  ['contact-detail', 'Contact Detail'],
  ['text-me', 'Text Me']
]
const DECORATION_TARGET_SECTION_IDS = new Set(DECORATION_TARGET_SECTIONS.map(([id]) => id))
const visiblePreviewSectionId = ref<string>('portfolio')
let visibleSectionFrameRequest: number | null = null

function syncVisiblePreviewSection(): void {
  const scroller = canvasScroll.value
  const stage = previewStage.value
  if (!scroller || !stage) return
  const vp = scroller.getBoundingClientRect()
  if (vp.height <= 0) return
  const probeY = vp.top + vp.height * 0.42
  let bestId = ''
  let bestOverlap = 0
  for (const section of stage.querySelectorAll<HTMLElement>('[data-editor-section-id]')) {
    const id = section.dataset.editorSectionId ?? ''
    if (!DECORATION_TARGET_SECTION_IDS.has(id)) continue
    const rect = section.getBoundingClientRect()
    if (rect.top <= probeY && rect.bottom >= probeY) {
      bestId = id
      break
    }
    const overlap = Math.max(0, Math.min(rect.bottom, vp.bottom) - Math.max(rect.top, vp.top))
    if (overlap > bestOverlap) {
      bestOverlap = overlap
      bestId = id
    }
  }
  if (bestId && visiblePreviewSectionId.value !== bestId) {
    visiblePreviewSectionId.value = bestId
  }
}

function scheduleVisiblePreviewSectionSync(): void {
  if (typeof window === 'undefined' || visibleSectionFrameRequest !== null) return
  visibleSectionFrameRequest = window.requestAnimationFrame(() => {
    visibleSectionFrameRequest = null
    syncVisiblePreviewSection()
  })
}

const elementsSectionOptions = computed<ElementsSectionOption[]>(() => (
  DECORATION_TARGET_SECTIONS.map(([id, label]) => ({
    id,
    label,
    count: sectionDecorationCount(editor.draftSnapshot, id)
  }))
))

const activeElementsSectionId = computed(() => {
  if (DECORATION_TARGET_SECTION_IDS.has(visiblePreviewSectionId.value)) return visiblePreviewSectionId.value
  const selectedSec = selectedEntity.value ? normalizeEditorSectionId(selectedEntity.value.section) : ''
  if (DECORATION_TARGET_SECTION_IDS.has(selectedSec)) return selectedSec
  return 'portfolio'
})

function toggleElementsPanel(): void {
  if (!showElementsPanel.value) syncVisiblePreviewSection()
  showElementsPanel.value = !showElementsPanel.value
  if (showElementsPanel.value) showDesignSystem.value = false
}

function openDesignSystemPanel(): void {
  showDesignSystem.value = true
  showElementsPanel.value = false
}

async function insertDecorationFromPicker(payload: { sectionId: string; motifId: DecorationMotifId; panelCenterX?: number }): Promise<void> {
  const { sectionId, motifId, panelCenterX } = payload
  const count = sectionDecorationCount(editor.draftSnapshot, sectionId)
  if (count >= MAX_DECORATION_INSTANCES_PER_SECTION) {
    saveStatus.value = `Maximum ${MAX_DECORATION_INSTANCES_PER_SECTION} decorative elements reached in this section.`
    return
  }
  const motif = getDecorationMotif(motifId)
  const canvasRect = canvasContainer.value?.getBoundingClientRect()
  const canvasMidX = canvasRect
    ? canvasRect.left + canvasRect.width / 2
    : (typeof window !== 'undefined' ? window.innerWidth / 2 : 720)
  // Spawn on the side opposite the floating Elements window so the new item is immediately visible.
  const spawnOnRight = typeof panelCenterX === 'number' ? panelCenterX <= canvasMidX : true
  const targetSectionEl = previewStage.value?.querySelector<HTMLElement>(`[data-editor-section-id="${sectionId}"]`) ?? null
  const layerHostEl = sectionId === 'experience'
    ? (targetSectionEl?.querySelector<HTMLElement>('.exp-sticky-viewport') ?? targetSectionEl)
    : targetSectionEl
  const sectionWidth = layerHostEl?.offsetWidth || activeCanvasWidth.value || 1440
  const sectionHeight = layerHostEl?.offsetHeight || 760
  const spawnSlot = count % 15
  const spawnCol = spawnSlot % 5
  const spawnRow = Math.floor(spawnSlot / 5)
  const marginX = 48
  const maxX = Math.max(marginX, sectionWidth - motif.defaultWidth - marginX)
  const rawX = spawnOnRight
    ? Math.round(sectionWidth * 0.78 - motif.defaultWidth / 2) - spawnCol * 56 - (spawnRow % 2) * 28
    : Math.round(sectionWidth * 0.18 - motif.defaultWidth / 2) + spawnCol * 56 + (spawnRow % 2) * 28
  const x = Math.min(Math.max(rawX, marginX), maxX)
  const marginY = 64
  const maxY = Math.max(marginY, sectionHeight - motif.defaultHeight - 48)
  let rawY = Math.round(Math.min(sectionHeight * 0.34, 240)) + (spawnRow - 1) * 72 + (spawnCol % 2) * 28
  const vpRect = canvasScroll.value?.getBoundingClientRect()
  const hostRect = layerHostEl?.getBoundingClientRect()
  const scale = previewScale.value || 1
  if (vpRect && hostRect && hostRect.height > 0) {
    // Place inside the currently visible vertical slice (critical for tall sections like Experience).
    const visTop = Math.max(vpRect.top + 60, hostRect.top)
    const visBottom = Math.min(vpRect.bottom - 36, hostRect.bottom)
    if (visBottom - visTop > 20) {
      const visMidY = (visTop + visBottom) / 2
      const localMidY = Math.round((visMidY - hostRect.top) / scale - motif.defaultHeight / 2)
      const localMinY = Math.max(marginY, Math.round((visTop - hostRect.top) / scale) + 16)
      const localMaxY = Math.max(localMinY, Math.min(maxY, Math.round((visBottom - hostRect.top) / scale) - motif.defaultHeight - 16))
      const cascadeY = (spawnRow - 1) * 72 + (spawnCol % 2) * 28
      rawY = Math.min(Math.max(localMidY + cascadeY, localMinY), localMaxY)
    }
  }
  const y = Math.min(Math.max(rawY, marginY), maxY)
  let sectionMaxZ = sectionZIndexBounds(sectionId).max
  if (targetSectionEl) {
    for (const child of targetSectionEl.querySelectorAll<HTMLElement>('*')) {
      const parsedZ = Number.parseInt(window.getComputedStyle(child).zIndex, 10)
      if (Number.isFinite(parsedZ) && parsedZ < 1000) sectionMaxZ = Math.max(sectionMaxZ, parsedZ)
    }
  }
  const topZ = clampZIndex(Math.max(1, sectionMaxZ) + 1)
  try {
    const result = insertDecorationInstanceChanges(editor.draftSnapshot, {
      section: sectionId,
      motifId,
      layout: { x, y, width: motif.defaultWidth, height: motif.defaultHeight, rotation: motif.defaultRotation ?? 0, zIndex: topZ },
      background: {
        color: DEFAULT_INSERT_DECORATION_COLOR,
        opacity: DEFAULT_INSERT_DECORATION_OPACITY,
        ...(motif.defaultBlur !== undefined ? { blur: motif.defaultBlur } : {})
      }
    })
    if (!editor.setProperties(result.instance.instanceId, result.changes, {
      objectIds: [result.instance.instanceId],
      interaction: 'insert-decoration'
    }, 'INSERT_INSTANCE')) return
    markEditorChanged()
    await nextTick()
    editor.registerObjects(editorEntities.value)
    reconcileEditorInstances([result.instance.instanceId])
    selectRegisteredObject(result.instance.instanceId)
    saveStatus.value = `Added ${result.instance.label} (${count + 1}/${MAX_DECORATION_INSTANCES_PER_SECTION}).`
  } catch (error) {
    saveStatus.value = error instanceof Error ? error.message : 'Decorative element could not be added.'
  }
}
const canDeleteSelection = computed(() => selectedRuntimeObjects.value.some((object) => !editor.objectState(object.id).locked && !object.ux?.disableDelete))
const canReorderSelectionLayer = computed(() => selectedRuntimeObjects.value.some((object) => (
  object.capabilities.includes('position') && !editor.objectState(object.id).locked
)))
const propertySearch = computed({
  get: () => editor.draftSnapshot.session.propertySearch,
  set: (value: string) => {
    editor.setPropertySearch(value)
    markSessionChanged()
  }
})
const primaryLayout = computed(() => effectiveResponsiveLayout(editor.draftSnapshot, editor.selectedObjectId, activeBreakpoint.value))
const statusPosition = computed(() => `${formatStatusValue(primaryLayout.value.x, 0)}, ${formatStatusValue(primaryLayout.value.y, 0)}`)
const statusSize = computed(() => `${formatStatusValue(primaryLayout.value.width, 'auto')} × ${formatStatusValue(primaryLayout.value.height, 'auto')}`)
const statusDraft = computed(() => editorSaveStatus.value || (editor.hasUnsavedChanges || editorHasChanges.value ? 'Unsaved' : 'Saved'))
const previewFps = computed(() => previewUpdateDuration.value > 0 ? Math.min(60, Math.round(1000 / Math.max(16.67, previewUpdateDuration.value))) : 60)
const selectionBoxStyle = computed(() => {
  const state = selectionBox.value
  return {
    left: `${Math.min(state.startX, state.currentX)}px`,
    top: `${Math.min(state.startY, state.currentY)}px`,
    width: `${Math.abs(state.currentX - state.startX)}px`,
    height: `${Math.abs(state.currentY - state.startY)}px`
  }
})

function formatStatusValue(value: EditorValue, fallback: string | number): string {
  return value === undefined || value === null || value === '' ? String(fallback) : String(value)
}

const previewFrameStyle = computed(() => ({
  width: `${activeCanvasWidth.value * previewScale.value}px`,
  height: `${previewHeight.value * previewScale.value + 48}px`
}))

const previewStageStyle = computed(() => ({
  width: `${activeCanvasWidth.value}px`,
  transform: `scale(${previewScale.value})`,
  '--guest-vw-unit': `${activeCanvasWidth.value / 100}px`,
  ...(activeBreakpoint.value === 'desktop'
    ? { '--guest-vh': '760px', '--guest-vh-unit': '7.6px' }
    : {})
}))

function descriptorFor(entity: EditorRuntimeObject): EntityDescriptor {
  return {
    entityId: entity.id,
    section: entity.section,
    label: entity.label,
    kind: entity.kind,
    objectType: entity.type,
    layerId: entity.layerId,
    parentLayerId: entity.parentLayerId,
    capabilities: entity.capabilities,
    propertyValues: Object.fromEntries(entity.properties.map((property) => [property.metadata.propertyKey, property.read()])),
    ux: entity.ux
  }
}

const selectedDescriptor = computed(() => selectedEntity.value ? descriptorFor(selectedEntity.value) : null)
function resolveRuntimeMetadata(metadata: PropertyRegistryEntry): PropertyRegistryEntry {
  return metadata
}

const registryPanelProperties = computed<PanelProperty[]>(() => {
  const descriptor = selectedDescriptor.value
  if (!descriptor) return []
  const runtimeKeys = new Set((selectedEntity.value?.properties ?? []).map((property) => property.metadata.propertyKey))
  const visible = resolveProperties(descriptor, editor.draftSnapshot).filter((metadata) => (
    metadata.category !== 'content'
    && (metadata.databaseMapping.kind !== 'runtime' || runtimeKeys.has(metadata.propertyKey))
  ))
  const visibleKeys = new Set(visible.map((metadata) => metadata.propertyKey))
  const advancedRuntime = propertyRegistry.filter((metadata) => (
    metadata.propertyKey.startsWith('runtime.')
    && metadata.databaseMapping.kind === 'snapshot'
    && descriptor.capabilities.includes(metadata.capability)
    && !descriptor.ux?.excludedProperties?.includes(metadata.propertyKey)
    && !visibleKeys.has(metadata.propertyKey)
  ))
  return [...visible, ...advancedRuntime].map((metadata) => {
    const resolved = resolveRuntimeMetadata(metadata)
    const runtimeProperty = resolved.databaseMapping.kind === 'runtime'
      ? selectedEntity.value?.properties.find((property) => property.metadata.propertyKey === resolved.propertyKey)
      : undefined
    return { key: resolved.propertyKey, metadata: resolved, runtimeProperty }
  })
})
const runtimeContentProperties = computed<PanelProperty[]>(() => (selectedEntity.value?.properties ?? [])
  .filter((property) => property.metadata.category === 'content' || property.metadata.capability === 'content')
  .map((runtimeProperty, index) => ({
    key: `runtime.${selectedEntity.value?.id}.${runtimeProperty.key}`,
    runtimeProperty,
    metadata: {
      ...runtimeProperty.metadata,
      propertyKey: `runtime.${selectedEntity.value?.id}.${runtimeProperty.key}`,
      category: 'content',
      categoryLabel: 'CONTENT',
      categoryOrder: 0,
      presentation: 'inline',
      order: index,
      databaseMapping: { kind: 'runtime', path: runtimeProperty.path },
      binding: { kind: 'runtime', path: runtimeProperty.path }
    }
  })))
const responsivePanelProperties = computed<PanelProperty[]>(() => {
  const descriptor = selectedDescriptor.value
  if (!descriptor) return []
  return resolveResponsiveLayoutProperties(descriptor, activeBreakpoint.value).map((responsiveProperty) => ({
    key: responsiveProperty.metadata.propertyKey,
    metadata: responsiveProperty.metadata,
    responsiveProperty
  }))
})
const responsivePreviewObjectIds = computed(() => editorEntities.value
  .filter((object) => objectHasResponsiveData(editor.draftSnapshot, object.id))
  .map((object) => object.id))
const selectedPanelProperties = computed(() => [...runtimeContentProperties.value, ...registryPanelProperties.value, ...responsivePanelProperties.value]
  .sort((left, right) => (left.metadata.categoryOrder ?? 100) - (right.metadata.categoryOrder ?? 100) || left.metadata.order - right.metadata.order))
const canCopyStyle = computed(() => registryPanelProperties.value.some((property) => property.metadata.copyable && property.metadata.styleKey))
const canPasteStyle = computed(() => {
  if (!editor.styleClipboard || selectedObjectLocked.value) return false
  const styleKeys = new Set(registryPanelProperties.value.filter((property) => property.metadata.copyable).map((property) => property.metadata.styleKey))
  return editor.styleClipboard.entries.some((entry) => styleKeys.has(entry.styleKey))
})
const selectedPropertyValues = computed(() => Object.fromEntries(selectedPanelProperties.value.map((property) => [property.metadata.propertyKey, readPanelValue(property)])))
function inspectorMetadata(property: PanelProperty, presentation: ResolvedInspectorPresentation, advancedRaw = false): PropertyRegistryEntry {
  return {
    ...property.metadata,
    label: advancedRaw ? `${presentation.label} details` : presentation.label,
    category: advancedRaw ? 'advanced' : presentation.category,
    categoryLabel: advancedRaw ? 'ADVANCED' : presentation.categoryLabel,
    categoryOrder: advancedRaw ? 90 : presentation.categoryOrder,
    presentation: advancedRaw ? 'accordion' : property.metadata.presentation,
    order: advancedRaw ? 1000 + presentation.categoryOrder + presentation.order : presentation.order,
    rowKey: advancedRaw ? `advanced-${property.key}` : presentation.rowKey,
    control: advancedRaw
      ? (presentation.advancedEditable ? property.metadata.control : 'readonly')
      : presentation.control,
    unit: advancedRaw ? property.metadata.unit : presentation.unit,
    minimum: advancedRaw ? property.metadata.minimum : presentation.minimum,
    maximum: advancedRaw ? property.metadata.maximum : presentation.maximum,
    step: advancedRaw ? property.metadata.step : presentation.step,
    options: advancedRaw ? property.metadata.options : presentation.options,
    controlOptions: advancedRaw ? property.metadata.controlOptions : presentation.controlOptions,
    helperText: presentation.helperText
  }
}

const DECORATION_HIDDEN_INSPECTOR_KEYS = new Set([
  'position.x',
  'position.y',
  'position.width',
  'position.height',
  'position.rotation'
])

function presentationForProperty(
  metadata: PropertyRegistryEntry,
  objectType: EditorObjectType,
  ux?: EditorObjectUxMetadata,
  isDecoration = false
): ResolvedInspectorPresentation {
  const presentation = resolveInspectorPresentation(metadata, objectType)
  if (isDecoration && DECORATION_HIDDEN_INSPECTOR_KEYS.has(metadata.propertyKey)) {
    return { ...presentation, mode: 'hidden' }
  }
  if (metadata.propertyKey === 'runtime.backgroundColor' && ux?.visibleProperties?.includes('runtime.backgroundColor')) {
    return {
      ...presentation,
      mode: 'simple',
      category: 'color',
      categoryLabel: 'COLOUR',
      categoryOrder: 40,
      order: 60,
      label: 'Background color',
      classification: 'USER-FRIENDLY',
      friendlyUi: 'Background fill color.',
      advancedRaw: false,
      advancedEditable: false
    }
  }
  return presentation
}

const VIDEO_CANVAS_PROPERTY_KEYS = new Set([
  'media.preview',
  'media.replace',
  'media.remove',
  'media.width',
  'media.height',
  'media.aspectRatioLocked',
  'media.positionX',
  'media.positionY',
  'media.rotate',
  'layer.bringFront',
  'layer.sendBack',
  'animation.type',
  'animation.duration',
  'animation.delay',
  'animation.ease',
  'animation.playOnce',
  'animation.preview',
  'animation.globalDisabled'
])

const isSelectedCanvasVideo = computed(() => {
  const entity = selectedEntity.value
  if (!entity || !entity.ux?.dynamicInstance || entity.type !== 'Image') return false
  const assignment = selectedMediaAssignment.value
  const reference = assignment ? editor.draftSnapshot.media.references.find((candidate) => candidate.assetId === assignment.assetId) : undefined
  return isVideoMediaSource(selectedPhotoArea.value?.source, reference?.mimeType)
})

const inspectorPanelProperties = computed<InspectorPanelProperty[]>(() => {
  const objectType = selectedEntity.value?.type
  if (!objectType) return []
  const ux = selectedEntity.value?.ux
  const fontProperty = selectedPanelProperties.value.find((property) => property.metadata.propertyKey === 'font.family')
  const activeFontFamily = (() => {
    const explicit = fontProperty ? readPanelValue(fontProperty, false) : null
    if (typeof explicit === 'string' && explicit.trim()) return explicit
    if (selectedEntity.value && typeof window !== 'undefined') {
      const element = preferredPreviewElement(selectedEntity.value.id)
      const computedFamily = element ? window.getComputedStyle(element).getPropertyValue('font-family') : ''
      if (computedFamily.trim()) return computedFamily
    }
    return fontProperty ? readPanelValue(fontProperty) : ''
  })()
  const isDecoration = selectedEntity.value?.kind === 'decoration'
  const restrictVideo = isSelectedCanvasVideo.value
  const result: InspectorPanelProperty[] = []
  for (const property of selectedPanelProperties.value) {
    if (restrictVideo && !VIDEO_CANVAS_PROPERTY_KEYS.has(property.metadata.propertyKey)) continue
    const resolvedPresentation = presentationForProperty(property.metadata, objectType, ux, isDecoration)
    const presentation = resolvedPresentation.adapter === 'font-family'
      ? { ...resolvedPresentation, options: inspectorFontOptions(readPanelValue(property)) }
      : resolvedPresentation.adapter === 'font-weight'
        ? { ...resolvedPresentation, options: inspectorFontWeightOptions(activeFontFamily) }
        : resolvedPresentation
    if (presentation.mode === 'hidden') continue
    if (presentation.hideWhenUnavailable && !isPanelPropertyApplicable(property)) continue
    const advancedOnly = presentation.mode === 'advanced'
    result.push({
      ...property,
      inspectorKey: `${advancedOnly ? 'advanced' : 'simple'}:${property.key}`,
      metadata: inspectorMetadata(property, presentation),
      presentation,
      advancedRaw: false
    })
    if (!advancedOnly && (presentation.advancedRaw || property.metadata.designToken)) {
      result.push({
        ...property,
        inspectorKey: `details:${property.key}`,
        metadata: inspectorMetadata(property, presentation, true),
        presentation,
        advancedRaw: true
      })
    }
  }
  return result.sort((left, right) => (
    (left.metadata.categoryOrder ?? 100) - (right.metadata.categoryOrder ?? 100)
    || left.metadata.order - right.metadata.order
  ))
})

const INDONESIAN_SYNONYMS: Record<string, string[]> = {
  warna: ['color', 'hex', 'rgb'],
  bayangan: ['shadow'],
  ukuran: ['size', 'width', 'height', 'w', 'h'],
  jarak: ['spacing', 'letter spacing', 'gap'],
  huruf: ['font', 'typography', 'family'],
  tulisan: ['font', 'typography', 'text'],
  teks: ['font', 'typography', 'text'],
  posisi: ['position', 'x', 'y'],
  lebar: ['width', 'w'],
  tinggi: ['height', 'h'],
  putar: ['rotate', 'rotation'],
  buram: ['blur', 'opacity'],
  transparan: ['opacity', 'transparent'],
  tebal: ['weight', 'bold'],
  miring: ['italic', 'style'],
  box: ['width', 'height', 'box paragraf'],
  paragraf: ['width', 'height', 'box paragraf', 'text']
}

function propertyMatchesQuery(property: InspectorPanelProperty, rawQuery: string): boolean {
  if (!rawQuery) return true
  const q = rawQuery.trim().toLowerCase()
  if (!q) return true
  const label = property.metadata.label.toLowerCase()
  if (label.includes(q)) return true
  const category = (property.metadata.categoryLabel ?? property.metadata.category).toLowerCase()
  if (category.includes(q)) return true
  const propKey = property.metadata.propertyKey.toLowerCase()
  const key = property.key.toLowerCase()
  if (propKey.includes(q) || key.includes(q)) return true
  if (property.metadata.searchTerms?.some((term) => term.toLowerCase().includes(q))) return true
  for (const [synonym, targets] of Object.entries(INDONESIAN_SYNONYMS)) {
    if (q.includes(synonym) || synonym.includes(q)) {
      if (targets.some((target) => label.includes(target) || category.includes(target) || propKey.includes(target))) {
        return true
      }
    }
  }
  return false
}

function isPropertySearchMatch(property: InspectorPanelProperty): boolean {
  return Boolean(propertySearch.value.trim()) && propertyMatchesQuery(property, propertySearch.value)
}

const searchMatchCount = computed(() => {
  const query = propertySearch.value.trim().toLowerCase()
  if (!query) return 0
  return inspectorPanelProperties.value.filter((property) => propertyMatchesQuery(property, query)).length
})

const searchMatchBadge = computed(() => {
  if (!propertySearch.value.trim()) return ''
  return `${searchMatchCount.value} found`
})

const selectedPanelGroups = computed<PanelGroup[]>(() => {
  const query = propertySearch.value.trim().toLowerCase()
  const groups = new Map<string, { label: string; order: number; presentation: 'inline' | 'accordion'; properties: InspectorPanelProperty[] }>()
  for (const property of inspectorPanelProperties.value) {
    const category = property.metadata.category
    const current = groups.get(category) ?? {
      label: property.metadata.categoryLabel ?? category.toUpperCase(),
      order: property.metadata.categoryOrder ?? 100,
      presentation: (selectedEntity.value?.type === 'Background' && category === 'media') ? 'inline' : (property.metadata.presentation ?? 'accordion'),
      properties: []
    }
    if (!query || propertyMatchesQuery(property, query)) {
      current.properties.push(property)
    }
    groups.set(category, current)
  }
  return [...groups.entries()]
    .sort((left, right) => left[1].order - right[1].order)
    .map(([key, group]) => {
      const rows = new Map<string, InspectorPanelProperty[]>()
      for (const property of group.properties.sort((left, right) => left.metadata.order - right.metadata.order)) {
        const rowKey = property.metadata.rowKey ?? property.inspectorKey
        rows.set(rowKey, [...(rows.get(rowKey) ?? []), property])
      }
      return { key, label: group.label, presentation: group.presentation, rows: [...rows.entries()].map(([rowKey, properties]) => ({ key: rowKey, properties })) }
    })
})
const inspectorCategoryGroups = computed(() => selectedPanelGroups.value.filter((group) => (
  group.presentation === 'accordion' && group.key !== 'advanced'
)))

function designReferenceContext(object: Pick<EditorObject, 'id' | 'section' | 'type'>): DesignReferenceContext {
  return { objectId: object.id, section: object.section, component: object.type }
}

function designScopeFor(property: PanelProperty): DesignScope {
  return designLinkScopes.value[property.key] ?? 'object'
}

function designReferenceFor(property: PanelProperty) {
  const entity = selectedEntity.value
  const styleKey = property.metadata.styleKey
  return entity && styleKey ? designSystem.resolveReference(designReferenceContext(entity), styleKey) : null
}

function designReferenceLabel(property: PanelProperty): string {
  const reference = designReferenceFor(property)
  const assignment = selectedEntity.value ? designSystem.workspace.typographyAssignments[selectedEntity.value.id] : undefined
  const styleKey = property.metadata.styleKey
  const roleValue = assignment && styleKey ? typographyRoleValues(assignment.roleId)[styleKey] : undefined
  if (!reference && assignment && styleKey && roleValue !== undefined) {
    return assignment.overriddenStyleKeys.includes(styleKey) ? 'Overridden' : 'Inherited · Typography Role'
  }
  if (!reference) return 'Direct value'
  if (reference.overridden) return 'Overridden'
  if (reference.scope === 'theme') return 'Global Token'
  return `Inherited · ${reference.scope === 'component' ? 'Component' : reference.scope === 'section' ? 'Section' : 'Object'}`
}

function designReferenceTokenLabel(property: PanelProperty): string {
  const tokenId = designReferenceFor(property)?.tokenId
  if (tokenId) return designTokenRegistry.find((token) => token.id === tokenId)?.label ?? ''
  const assignment = selectedEntity.value ? designSystem.workspace.typographyAssignments[selectedEntity.value.id] : undefined
  return assignment && property.metadata.styleKey && typographyRoleValues(assignment.roleId)[property.metadata.styleKey] !== undefined ? assignment.roleId : ''
}

function canResetDesignOverride(property: PanelProperty): boolean {
  if (designReferenceFor(property)?.overridden) return true
  const entity = selectedEntity.value
  const styleKey = property.metadata.styleKey
  const assignment = entity ? designSystem.workspace.typographyAssignments[entity.id] : undefined
  return Boolean(styleKey && assignment?.overriddenStyleKeys.includes(styleKey))
}

function markDesignPropertyOverride(entity: EditorRuntimeObject, property: PanelProperty): void {
  const styleKey = property.metadata.styleKey
  if (!styleKey || property.responsiveProperty || property.metadata.databaseMapping.kind !== 'snapshot') return
  designSystem.markOverride(designReferenceContext(entity), styleKey)
  designSystem.markTypographyOverride(entity.id, styleKey)
}

function compatibleDesignTokens(property: PanelProperty) {
  const kinds = property.metadata.designToken?.kinds ?? []
  return designTokenRegistry.filter((token) => kinds.includes(token.kind))
}

function inspectorThemeColors(property: PanelProperty): string[] {
  return compatibleDesignTokens(property)
    .map((token) => tokenValue(token.id))
    .filter((value): value is string => typeof value === 'string')
}

function friendlyDesignStyleLabel(property: PanelProperty): string {
  if (!property.metadata.designToken || !property.metadata.styleKey) return ''
  if (canResetDesignOverride(property)) return 'Custom style'
  const entity = selectedEntity.value
  const assignment = entity ? designSystem.workspace.typographyAssignments[entity.id] : undefined
  return designReferenceFor(property) || assignment ? 'Global style' : ''
}

function stylePropertyForObject(object: EditorObject, styleKey: string): PropertyRegistryEntry | null {
  return propertyRegistry.find((property) => (
    property.styleKey === styleKey
    && property.databaseMapping.kind === 'snapshot'
    && property.databaseMapping.path.includes('{entityId}')
    && object.capabilities.includes(property.capability)
    && !object.ux?.excludedProperties?.includes(property.propertyKey)
  )) ?? null
}

function tokenValue(tokenId: string): EditorValue {
  return designSystem.previewTheme.tokens[tokenId]
}

function tokenReference(value: EditorValue | { tokenId: string }): value is { tokenId: string } {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && 'tokenId' in value
}

function setDesignThemeVariables(): void {
  const root = previewStage.value
  if (!root) return
  for (const token of designTokenRegistry) {
    const value = designSystem.previewTheme.tokens[token.id]
    root.style.setProperty(token.cssVariable, token.kind === 'duration' && typeof value === 'number' ? `${value}ms` : String(value ?? ''))
  }
  root.dataset.designThemeId = designSystem.previewTheme.id
}

function applyCanonicalStyleValues(
  objects: EditorObject[],
  values: Record<string, EditorValue | { tokenId: string }>,
  interaction: string,
  registerTokenReferences = true
): boolean {
  const changes = new Map<string, EditorValue>()
  const objectIds = new Set<string>()
  for (const object of objects) {
    if (editor.objectState(object.id).locked) continue
    const context = designReferenceContext(object)
    for (const [styleKey, rawValue] of Object.entries(values)) {
      const property = stylePropertyForObject(object, styleKey)
      if (!property) continue
      const value = tokenReference(rawValue) ? tokenValue(rawValue.tokenId) : rawValue
      const serialized = property.serializer.serialize(value)
      const validation = property.validation.validate(serialized, { entity: object, snapshot: editor.draftSnapshot, values: {} })
      if (validation) continue
      const path = resolvePropertyPath(property, object.id)
      if (!path) continue
      changes.set(path, serialized)
      objectIds.add(object.id)
      if (registerTokenReferences && tokenReference(rawValue)) designSystem.setReference('object', context, styleKey, rawValue.tokenId)
    }
  }
  const primary = objects[0]
  if (!primary || !changes.size) return false
  const applied = editor.setProperties(primary.id, [...changes].map(([propertyPath, nextValue]) => ({ propertyPath, nextValue })), {
    interaction,
    objectIds: [...objectIds]
  }, 'SET_PROPERTY')
  if (applied) {
    markEditorChanged()
    saveStatus.value = `${interaction} applied to ${objectIds.size} object${objectIds.size === 1 ? '' : 's'}.`
  }
  return applied
}

function linkedDesignValues(tokenId?: string): { objects: EditorObject[]; valuesByObject: Map<string, Record<string, EditorValue | { tokenId: string }>> } {
  const valuesByObject = new Map<string, Record<string, EditorValue | { tokenId: string }>>()
  const styleKeys = Object.keys(propertyTokenMetadata)
  for (const object of editor.objects) {
    for (const styleKey of styleKeys) {
      const reference = designSystem.resolveReference(designReferenceContext(object), styleKey)
      if (!reference || reference.overridden || (tokenId && reference.tokenId !== tokenId) || !stylePropertyForObject(object, styleKey)) continue
      valuesByObject.set(object.id, { ...(valuesByObject.get(object.id) ?? {}), [styleKey]: { tokenId: reference.tokenId } })
    }
  }
  return { objects: editor.objects.filter((object) => valuesByObject.has(object.id)), valuesByObject }
}

function applyLinkedDesignValues(tokenId?: string, interaction = 'Design Token'): boolean {
  const linked = linkedDesignValues(tokenId)
  const changes = new Map<string, EditorValue>()
  const objectIds: string[] = []
  for (const object of linked.objects) {
    const values = linked.valuesByObject.get(object.id) ?? {}
    let changed = false
    for (const [styleKey, rawValue] of Object.entries(values)) {
      const property = stylePropertyForObject(object, styleKey)
      if (!property || !tokenReference(rawValue)) continue
      const path = resolvePropertyPath(property, object.id)
      if (!path) continue
      const serialized = property.serializer.serialize(tokenValue(rawValue.tokenId))
      if (property.validation.validate(serialized, { entity: object, snapshot: editor.draftSnapshot, values: {} })) continue
      changes.set(path, serialized)
      changed = true
    }
    if (changed) objectIds.push(object.id)
  }
  if (!changes.size) return false
  const applied = editor.setProperties(objectIds[0] ?? editor.selectedObjectId, [...changes].map(([propertyPath, nextValue]) => ({ propertyPath, nextValue })), { interaction, objectIds }, 'SET_PROPERTY')
  if (applied) markEditorChanged()
  return applied
}

function scaledTypeSize(value: EditorValue): EditorValue {
  if (typeof value !== 'string') return value
  const match = /^(\d+(?:\.\d+)?)(rem|em|px)$/.exec(value.trim())
  const scale = designSystem.previewTheme.tokens['typography-scale']
  if (!match || typeof scale !== 'number') return value
  return `${Number((Number(match[1]) * scale).toFixed(4))}${match[2]}`
}

function typographyRoleValues(roleId: TypographyRoleId): Record<string, EditorValue | { tokenId: string }> {
  const role = designSystem.previewTheme.typography[roleId]
  return {
    'typography.fontFamily': { tokenId: String(role.fontTokenId) },
    'typography.fontSize': scaledTypeSize(role.fontSize),
    'typography.fontWeight': role.fontWeight,
    'typography.lineHeight': role.lineHeight,
    'typography.letterSpacing': role.letterSpacing,
    'typography.color': { tokenId: String(role.colorTokenId) }
  }
}

function applyTypographyRole(roleId: TypographyRoleId): void {
  const object = editor.selectedObject
  if (!object || !object.capabilities.includes('typography')) return
  designSystem.assignTypography(object.id, roleId)
  applyCanonicalStyleValues([object], typographyRoleValues(roleId), `Typography ${roleId}`)
}

function reapplyAssignedTypography(roleId?: TypographyRoleId, styleKey?: string): void {
  const changes = new Map<string, EditorValue>()
  const objectIds: string[] = []
  for (const object of editor.objects) {
    const assignment = designSystem.workspace.typographyAssignments[object.id]
    if (!assignment || (roleId && assignment.roleId !== roleId)) continue
    const values = typographyRoleValues(assignment.roleId)
    let touched = false
    for (const [candidateStyleKey, rawValue] of Object.entries(values)) {
      const roleField = candidateStyleKey.replace('typography.', '')
      if ((styleKey && roleField !== styleKey) || assignment.overriddenStyleKeys.includes(candidateStyleKey)) continue
      const property = stylePropertyForObject(object, candidateStyleKey)
      if (!property) continue
      const path = resolvePropertyPath(property, object.id)
      if (!path) continue
      const value = tokenReference(rawValue) ? tokenValue(rawValue.tokenId) : rawValue
      changes.set(path, property.serializer.serialize(value))
      touched = true
    }
    if (touched) objectIds.push(object.id)
  }
  if (changes.size && editor.setProperties(objectIds[0] ?? editor.selectedObjectId, [...changes].map(([propertyPath, nextValue]) => ({ propertyPath, nextValue })), { interaction: 'Global Typography', objectIds }, 'SET_PROPERTY')) markEditorChanged()
}

function buttonRecipeValues(variantId: ButtonVariantId, sizeId: ButtonSizeId): Record<string, EditorValue | { tokenId: string }> {
  const variant = buttonStyleRegistry.find((candidate) => candidate.id === variantId)
  const size = buttonSizeRegistry.find((candidate) => candidate.id === sizeId)
  return { ...(variant?.values ?? {}), ...(size?.values ?? {}) }
}

function applyButtonStyle(payload: { variantId: ButtonVariantId; sizeId: ButtonSizeId }): void {
  const object = editor.selectedObject
  if (!object || (!object.capabilities.includes('button') && object.type !== 'Button')) return
  designSystem.assignButton(object.id, payload.variantId, payload.sizeId)
  applyCanonicalStyleValues([object], buttonRecipeValues(payload.variantId, payload.sizeId), `Button ${payload.variantId}`)
}

function applyComponentRecipe(componentId: string): void {
  const object = editor.selectedObject
  const component = reusableComponentRegistry.find((candidate) => candidate.id === componentId)
  if (!object || !component || component.insertMode === 'unavailable-fixed-template' || !component.requiredCapabilities.every((capability) => object.capabilities.includes(capability))) return
  applyCanonicalStyleValues([object], component.styleValues, `Component ${component.label}`)
}

function handleDesignTokenChange(payload: { tokenId: string; value: EditorValue }): void {
  setDesignThemeVariables()
  applyLinkedDesignValues(payload.tokenId, `Token ${payload.tokenId}`)
  if (payload.tokenId === 'typography-scale' || ['font-body', 'font-heading', 'color-heading', 'color-text-primary', 'color-text-secondary'].includes(payload.tokenId)) reapplyAssignedTypography()
}

function applyDesignTheme(themeId: string): void {
  setDesignThemeVariables()
  applyLinkedDesignValues(undefined, `Theme ${themeId}`)
  reapplyAssignedTypography()
}

function updateDesignScope(property: PanelProperty, event: Event): void {
  designLinkScopes.value[property.key] = (event.target as HTMLSelectElement).value as DesignScope
}

function updateDesignReference(property: PanelProperty, event: Event): void {
  const entity = selectedEntity.value
  const styleKey = property.metadata.styleKey
  if (!entity || !styleKey) return
  const context = designReferenceContext(entity)
  const scope = designScopeFor(property)
  const tokenId = (event.target as HTMLSelectElement).value
  if (!tokenId) {
    designSystem.removeReference(scope, context, styleKey)
    return
  }
  const token = designTokenRegistry.find((candidate) => candidate.id === tokenId)
  if (!token || !property.metadata.designToken?.kinds.includes(token.kind)) return
  designSystem.setReference(scope, context, styleKey, tokenId)
  const targets = scope === 'theme' ? editor.objects
    : scope === 'section' ? editor.objects.filter((object) => object.section === entity.section)
      : scope === 'component' ? editor.objects.filter((object) => object.type === entity.type)
        : editor.objects.filter((object) => object.id === entity.id)
  applyCanonicalStyleValues(targets, { [styleKey]: { tokenId } }, `Link ${token.label}`, false)
}

function resetDesignOverride(property: PanelProperty): void {
  const entity = selectedEntity.value
  const styleKey = property.metadata.styleKey
  if (!entity || !styleKey) return
  const context = designReferenceContext(entity)
  const assignment = designSystem.workspace.typographyAssignments[entity.id]
  const inherited = designSystem.resetObjectOverride(context, styleKey)
  designSystem.resetTypographyOverride(entity.id, styleKey)
  if (inherited) {
    applyCanonicalStyleValues([editor.selectedObject!], { [styleKey]: { tokenId: inherited.tokenId } }, `Reset ${property.metadata.label}`, false)
    return
  }
  if (assignment && styleKey.startsWith('typography.')) {
    const value = typographyRoleValues(assignment.roleId)[styleKey]
    if (value !== undefined) applyCanonicalStyleValues([editor.selectedObject!], { [styleKey]: value }, `Reset ${property.metadata.label}`, false)
  }
}

function saveSelectedSectionTemplate(): void {
  const section = editor.selectedSection
  if (!section) return
  const styleValues: SavedSectionTemplate['styleValues'] = {}
  for (const object of editor.objects.filter((candidate) => candidate.section === section)) {
    const values: Record<string, EditorValue> = {}
    for (const property of propertyRegistry) {
      if (!property.styleKey || property.databaseMapping.kind !== 'snapshot' || !object.capabilities.includes(property.capability) || object.ux?.excludedProperties?.includes(property.propertyKey) || values[property.styleKey] !== undefined) continue
      const path = resolvePropertyPath(property, object.id)
      const value = path ? readSnapshotPath(editor.draftSnapshot, path) : undefined
      if (value !== undefined) values[property.styleKey] = cloneEditorData(value)
    }
    if (Object.keys(values).length) styleValues[object.id] = values
  }
  const template: SavedSectionTemplate = { id: `section-template-${crypto.randomUUID()}`, name: `${section} Style`, sourceSection: section, createdAt: new Date().toISOString(), styleValues }
  designSystem.saveSectionTemplate(template)
  saveStatus.value = `${section} saved to the Template Library.`
}

function applySectionTemplate(templateId: string): void {
  const template = designSystem.workspace.sectionTemplates.find((candidate) => candidate.id === templateId)
  if (!template) return
  const objects = editor.objects.filter((object) => object.section === template.sourceSection && template.styleValues[object.id])
  const changes = new Map<string, EditorValue>()
  for (const object of objects) {
    for (const [styleKey, value] of Object.entries(template.styleValues[object.id] ?? {})) {
      const property = stylePropertyForObject(object, styleKey)
      const path = property ? resolvePropertyPath(property, object.id) : null
      if (property && path) changes.set(path, property.serializer.serialize(value))
    }
  }
  if (changes.size && editor.setProperties(objects[0]?.id ?? editor.selectedObjectId, [...changes].map(([propertyPath, nextValue]) => ({ propertyPath, nextValue })), { interaction: 'Section Template', objectIds: objects.map((object) => object.id) }, 'PASTE_STYLE')) {
    markEditorChanged()
    saveStatus.value = `${template.name} applied.`
  }
}

function saveSelectedComponentPreset(): void {
  const object = editor.selectedObject
  if (!object) return
  const styleValues: Record<string, EditorValue> = {}
  for (const property of propertyRegistry) {
    if (!property.styleKey || property.databaseMapping.kind !== 'snapshot' || !object.capabilities.includes(property.capability) || object.ux?.excludedProperties?.includes(property.propertyKey) || styleValues[property.styleKey] !== undefined) continue
    const path = resolvePropertyPath(property, object.id)
    const value = path ? readSnapshotPath(editor.draftSnapshot, path) : undefined
    if (value !== undefined) styleValues[property.styleKey] = cloneEditorData(value)
  }
  const preset: SavedComponentPreset = { id: `component-preset-${crypto.randomUUID()}`, name: `${object.name} Style`, sourceType: object.type, createdAt: new Date().toISOString(), styleValues }
  designSystem.saveComponentPreset(preset)
  saveStatus.value = `${preset.name} saved.`
}

function applyComponentPreset(presetId: string): void {
  const object = editor.selectedObject
  const preset = designSystem.workspace.componentPresets.find((candidate) => candidate.id === presetId)
  if (!object || !preset || object.type !== preset.sourceType) {
    saveStatus.value = 'Select a compatible object before applying this preset.'
    return
  }
  applyCanonicalStyleValues([object], preset.styleValues, `Preset ${preset.name}`, false)
}

function deleteSavedComponentPreset(presetId: string): void {
  designSystem.deleteComponentPreset(presetId)
  saveStatus.value = 'Component preset deleted.'
}

function selectDesignSection(section: string): void {
  const object = editor.objects.find((candidate) => candidate.section === section)
  if (!object) return
  selectNavigatorObject(object.id, true)
  showDesignSystem.value = false
}

watch(() => editor.previewMutation.version, async () => {
  const mutation = editor.previewMutation
  const sitePaths = mutation.propertyPaths.filter((path) => /^(content|visual|behavior)(\.|$)/.test(path))
  if (mutation.propertyPaths.includes('*')) hydrateEditorPreviewSnapshot()
  else {
    if (sitePaths.length) site.hydrateEditorPreviewPaths({
      content: toRaw(editor.draftSnapshot.content),
      visual: toRaw(editor.draftSnapshot.visual),
      behavior: toRaw(editor.draftSnapshot.behavior)
    }, sitePaths)
    if (mutation.propertyPaths.some((path) => /^certificateCards(\.|$)/.test(path))) certificates.hydrateEditorCards(editor.draftSnapshot.certificateCards)
  }
  if (mutation.propertyPaths.some((path) => path === '*' || /^media(\.|$)/.test(path))) {
    site.hydrateContactDetailMedia(cloneEditorData(editor.draftSnapshot.media))
    await syncSnapshotMediaToPreview()
  }
  await nextTick()
  if (mutation.propertyPaths.some((path) => path === '*' || path === 'media' || /^instances(?:\.|$)/.test(path) || /^media\.(?:references|assignments)(?:\.|$)/.test(path))) {
    reconcileEditorInstances()
  }
  schedulePreviewObjects(mutation.objectIds)
  if (editorReady.value) {
    if (editor.hasUnsavedChanges || editorHasChanges.value) {
      if (editor.hasUnsavedChanges && !editorHasChanges.value) markEditorChanged()
      schedulePersistedUnsavedWorkspace()
      scheduleAutoSaveDraft()
    } else {
      clearPersistedUnsavedWorkspace()
      clearAutoSaveTimer()
    }
  }
})

watch(editorHasChanges, (dirty) => {
  if (!editorReady.value) return
  if (dirty) scheduleAutoSaveDraft()
  else clearAutoSaveTimer()
})

watch([previewScale, userZoom], ([zoom, nextUserZoom]) => {
  if (!editorReady.value) return
  const userZoomChanged = editor.draftSnapshot.session.userZoom !== nextUserZoom
  editor.setViewport({ zoom, userZoom: nextUserZoom })
  if (userZoomChanged) markSessionChanged()
})

watch(activeCanvasPresetId, async (nextPresetId, previousPresetId) => {
  const started = performance.now()
  updatePreviewMetrics()
  schedulePreviewHeightMeasurement()
  const nextBreakpoint = responsiveCanvasPresets.find((preset) => preset.id === nextPresetId)?.breakpoint
  const previousBreakpoint = responsiveCanvasPresets.find((preset) => preset.id === previousPresetId)?.breakpoint
  if (nextBreakpoint === previousBreakpoint) {
    previewUpdateDuration.value = performance.now() - started
    previewUpdateCount.value += 1
    return
  }
  await nextTick()
  const root = previewStage.value
  if (root) {
    for (const objectId of responsivePreviewObjectIds.value) applyEditorPreviewObject(root, objectId)
  }
  previewUpdateDuration.value = performance.now() - started
  previewUpdateCount.value += 1
})

watch(() => editor.selectedObjectIds.join('|'), () => void nextTick(updateSelectedOutline))

watch(editorEntities, (objects) => {
  if (!editorReady.value) return
  editor.registerObjects(objects)
  void nextTick(() => {
    decoratePreviewEntities()
    applyEditorPreviewStyles()
    setDesignThemeVariables()
  })
}, { deep: false })

function hydrateEditorPreviewSnapshot(): void {
  const snapshot = editor.draftSnapshot
  site.hydrateEditorPreview({
    content: toRaw(snapshot.content),
    visual: toRaw(snapshot.visual),
    behavior: toRaw(snapshot.behavior)
  })
  site.hydrateContactDetailMedia(cloneEditorData(snapshot.media))
  if (snapshot.certificateCards.length) certificates.hydrateEditorCards(snapshot.certificateCards)
}

function schedulePreviewObjects(objectIds: string[]): void {
  for (const objectId of objectIds) pendingPreviewObjectIds.add(objectId)
  if (previewFrameRequest) return
  previewFrameRequest = requestAnimationFrame(() => {
    previewFrameRequest = 0
    const started = performance.now()
    const root = previewStage.value
    if (root) {
      if (!pendingPreviewObjectIds.size) applyEditorPreviewSnapshot(root)
      else for (const objectId of pendingPreviewObjectIds) applyEditorPreviewObject(root, objectId)
    }
    pendingPreviewObjectIds.clear()
    decoratePreviewEntities()
    updateSelectedOutline()
    schedulePreviewHeightMeasurement()
    previewUpdateDuration.value = performance.now() - started
    previewUpdateCount.value += 1
  })
}

function applyEditorPreviewObject(root: HTMLElement, objectId: string): void {
  restoreResponsiveObjectProperties(root, objectId)
  applyRegisteredObjectProperties(root, editor.draftSnapshot, objectId)
  const object = editorEntities.value.find((candidate) => candidate.id === objectId)
  if (object) applyResponsiveObjectProperties(root, editor.draftSnapshot, descriptorFor(object), activeBreakpoint.value)
  applyAnimationObject(root, editor.draftSnapshot, objectId, { breakpoint: activeBreakpoint.value, autoplayEntrance: false, respectReducedMotion: true })
}

function editorMediaUrl(assetId: string, reference: SnapshotMediaReference): string {
  return resolveMediaSource(reference, mediaPreviewUrls.get(assetId))
}

function reconcileEditorInstances(projectObjectIds: string[] = []): void {
  const root = previewStage.value
  if (!root) return
  const result = renderDynamicInstances(root, editor.draftSnapshot, { resolveMediaUrl: editorMediaUrl })
  // A newly inserted IMG can be rendered before the async media watcher has
  // finished. Project its canonical geometry/effects immediately so intrinsic
  // width/height attributes never become the visible insertion state.
  for (const objectId of new Set([...result.created, ...projectObjectIds])) applyEditorPreviewObject(root, objectId)
}

function applyEditorPreviewSnapshot(root: HTMLElement, options: { autoplayEntrance?: boolean } = {}): void {
  restoreRegisteredSnapshotProperties(root)
  restoreResponsiveSnapshotProperties(root)
  renderDynamicInstances(root, editor.draftSnapshot, { resolveMediaUrl: editorMediaUrl })
  applyRegisteredSnapshotProperties(root, editor.draftSnapshot, { restore: false })
  for (const object of editorEntities.value) {
    if (objectHasResponsiveData(editor.draftSnapshot, object.id)) {
      applyResponsiveObjectProperties(root, editor.draftSnapshot, descriptorFor(object), activeBreakpoint.value)
    }
  }
  applyAnimationRuntime(root, editor.draftSnapshot, {
    breakpoint: activeBreakpoint.value,
    autoplayEntrance: options.autoplayEntrance ?? true,
    respectReducedMotion: true
  })
}

let reapplyingPreviewDom = false
let previewDomReapplyQueued = false

function reapplyPreviewSnapshotDom(): void {
  if (reapplyingPreviewDom || previewDrag?.moved || cornerResize?.moved || !editorReady.value || !previewStage.value) return
  reapplyingPreviewDom = true
  try {
    applyEditorPreviewSnapshot(previewStage.value, { autoplayEntrance: false })
    setDesignThemeVariables()
    decoratePreviewEntities()
  } finally {
    reapplyingPreviewDom = false
  }
}

function schedulePreviewDomReapply(): void {
  if (reapplyingPreviewDom || previewDomReapplyQueued || previewDrag?.moved || cornerResize?.moved || !editorReady.value || !previewStage.value) return
  previewDomReapplyQueued = true
  queueMicrotask(() => {
    previewDomReapplyQueued = false
    reapplyPreviewSnapshotDom()
  })
}

provideSnapshotDomReapply(schedulePreviewDomReapply)

async function initializeEditor(): Promise<void> {
  clearAutoSaveTimer()
  autoSavePausedForConflict = false
  initializationError.value = ''
  editorReady.value = false
  previewObserver?.disconnect()
  if (previewMetricsFrameRequest) cancelAnimationFrame(previewMetricsFrameRequest)
  previewMetricsFrameRequest = 0
  if (selectObjectRetryTimer !== null) {
    window.clearTimeout(selectObjectRetryTimer)
    selectObjectRetryTimer = null
  }
  unregisterSave?.()
  unregisterPublish?.()
  previewObserver = null
  unregisterSave = null
  unregisterPublish = null
  try {
    await certificates.loadInitial()
    const requestedDraftId = typeof route.query.draft === 'string' ? route.query.draft : undefined
    const inMemoryDirty = editor.savedContentSignature !== '' && (editor.hasUnsavedChanges || editorHasChanges.value)
    const persistedBackup = readPersistedUnsavedWorkspace()

    let savedDraft: Awaited<ReturnType<typeof editorDraftRepository.loadDraft>> = null
    let restoredUnsaved = false
    let restoredFromStorage = false
    let upgradedLegacySavedDraft = false

    const inMemoryLookupId = requestedDraftId === 'new' ? undefined : (requestedDraftId ?? editor.draftRevisionId ?? undefined)
    const canCheckInMemoryDraft = inMemoryDirty
      && (requestedDraftId === undefined || requestedDraftId === 'new' || requestedDraftId === editor.draftRevisionId)
    const activeInMemoryDraft = canCheckInMemoryDraft && editor.draftRevisionId && requestedDraftId !== 'new'
      ? await editorDraftRepository.loadDraft(inMemoryLookupId)
      : null

    if (canCheckInMemoryDraft && workspaceMatchesRequestedDraft(requestedDraftId, editor.draftRevisionId, activeInMemoryDraft?.revision.id ?? null)) {
      savedDraft = activeInMemoryDraft
      restoredUnsaved = true
      draftScope.value = editor.draftRevisionId ?? draftScope.value
    } else {
      const storageLookupId = requestedDraftId === 'new'
        ? undefined
        : (requestedDraftId ?? persistedBackup?.draftRevisionId ?? undefined)
      savedDraft = requestedDraftId === 'new' ? null : await editorDraftRepository.loadDraft(storageLookupId)
      if (!savedDraft && requestedDraftId === undefined && persistedBackup?.draftRevisionId) {
        savedDraft = await editorDraftRepository.loadDraft()
      }
      if (requestedDraftId && requestedDraftId !== 'new' && !savedDraft) {
        if (persistedBackup && persistedBackup.draftRevisionId === requestedDraftId) clearPersistedUnsavedWorkspace()
        throw new Error('The requested Draft could not be found. Retry or return to the Draft Library.')
      }
      const published = await guestPublishedRepository.loadPublishedSnapshot()
      if (!published) site.resetToSeed()
      const publishedSnapshot = published
        ? await guestPublishedRepository.resolvePublishedMedia(published.snapshot)
        : loadDefaultRuntimeTemplate().snapshot

      const canRestoreFromStorage = persistedBackup !== null
        && workspaceMatchesRequestedDraft(requestedDraftId, persistedBackup.draftRevisionId, savedDraft?.revision.id ?? null)

      if (canRestoreFromStorage && persistedBackup) {
        mediaPreviewUrls.clear()
        for (const [assetId, dataUrl] of Object.entries(persistedBackup.transientPreviews ?? {})) {
          mediaPreviewUrls.set(assetId, dataUrl)
          offlineBlobDataUrls.set(assetId, dataUrl)
        }
        editor.restoreWorkspace({
          snapshot: upgradeSnapshotToManagedDecorations(persistedBackup.snapshot),
          revision: {
            draftRevisionId: persistedBackup.draftRevisionId,
            draftRevisionNumber: persistedBackup.draftRevisionNumber,
            draftName: persistedBackup.draftName ?? savedDraft?.revision.draft_name ?? null,
            draftLockVersion: persistedBackup.draftLockVersion,
            baseRevisionNumber: published ? persistedBackup.baseRevisionNumber : (savedDraft?.revision.base_revision_number ?? null),
            publishedRevisionNumber: published?.revision.revision_number ?? null
          },
          savedContentSignature: persistedBackup.savedContentSignature,
          commandHistory: persistedBackup.commandHistory ?? [],
          redoHistory: persistedBackup.redoHistory ?? [],
          draftMediaReferences: persistedBackup.mediaReferences
        })
        activeCanvasPresetId.value = defaultResponsiveCanvasPresetId
        draftScope.value = persistedBackup.draftRevisionId ?? draftScope.value
        restoredUnsaved = true
        restoredFromStorage = true
      } else {
        if (persistedBackup) clearPersistedUnsavedWorkspace()
        if (savedDraft) {
          upgradedLegacySavedDraft = savedDraft.revision.snapshot.compatibility.schemaVersion < EDITOR_SNAPSHOT_SCHEMA_VERSION
          editor.restoreWorkspace({
            snapshot: upgradeSnapshotToManagedDecorations(savedDraft.revision.snapshot),
            revision: {
              draftRevisionId: savedDraft.revision.id,
              draftRevisionNumber: savedDraft.revision.revision_number,
              draftName: savedDraft.revision.draft_name ?? null,
              draftLockVersion: savedDraft.revision.lock_version,
              baseRevisionNumber: published?.revision.source_draft_revision_id === savedDraft.revision.id
                ? published.revision.revision_number
                : savedDraft.revision.base_revision_number,
              publishedRevisionNumber: published?.revision.revision_number ?? null
            },
            ...(upgradedLegacySavedDraft ? { savedContentSignature: '__legacy_v2_upgraded__' } : {})
          })
          editor.draftMediaReferences = savedDraft.mediaReferences
          draftScope.value = savedDraft.revision.id
        } else {
          editor.initialize(upgradeSnapshotToManagedDecorations(publishedSnapshot), {
            publishedRevisionNumber: published?.revision.revision_number ?? null,
            baseRevisionNumber: published?.revision.revision_number ?? null
          })
          editor.draftSnapshot.certificateCards = certificates.editableCards.map(({ origin: _origin, ...card }) => card)
          editor.draftMediaReferences = []
        }
      }
    }

    hydrateEditorPreviewSnapshot()
    await nextTick()
    editor.registerObjects(editorEntities.value)
    const repairedLegacyOutline = sanitizeDraftMediaOutlines()

    managedMediaAreaIds.clear()
    for (const assignment of editor.draftSnapshot.media.assignments) {
      if (photoRegistry.find(assignment.entityId)) managedMediaAreaIds.add(assignment.entityId)
    }
    if (restoredUnsaved || repairedLegacyOutline || upgradedLegacySavedDraft) {
      await restoreDraftMedia(editor.draftMediaReferences)
      editor.refreshDirtyState()
      if (upgradedLegacySavedDraft) markEditorChanged()
    } else if (savedDraft) {
      await restoreDraftMedia(savedDraft.mediaReferences)
      editor.syncSavedBaseline()
    }
    restoreSelectionFromSession()
    const requestedObjectId = typeof route.query.object === 'string' ? route.query.object : ''
    userZoom.value = editor.draftSnapshot.session.userZoom ?? null
    await nextTick()
    if (!requestedObjectId && canvasScroll.value) {
      canvasScroll.value.scrollTop = editor.draftSnapshot.session.previewScrollTop
      canvasScroll.value.scrollLeft = editor.draftSnapshot.session.previewScrollLeft
    }

    editorHasChanges.value = (restoredUnsaved || repairedLegacyOutline) ? editor.hasUnsavedChanges : false
    editorSaveStatus.value = editorHasChanges.value ? 'Unsaved Changes' : ''
    saveStatus.value = restoredFromStorage && editor.hasUnsavedChanges
      ? 'Restored unsaved edits from this browser tab session.'
      : ''
    editorReady.value = true
    unregisterSave = registerEditorSave(saveDraft)
    unregisterPublish = registerEditorPublish(publishCurrentDraft)
    previewObserver = new ResizeObserver(() => {
      schedulePreviewMetrics()
      schedulePreviewHeightMeasurement(0)
    })
    if (canvasScroll.value) previewObserver.observe(canvasScroll.value)
    if (previewStage.value) previewObserver.observe(previewStage.value)
    updatePreviewMetrics()
    schedulePreviewHeightMeasurement(0)
    scheduleVisiblePreviewSectionSync()
    decoratePreviewEntities()
    applyEditorPreviewStyles()
    if (requestedObjectId) selectRegisteredObject(requestedObjectId, 0, true)
  } catch (error) {
    initializationError.value = error instanceof Error ? error.message : 'Editor data could not be loaded.'
    editorSaveStatus.value = 'Error'
    saveStatus.value = 'Editor could not load. Local editor state was kept. Retry to continue.'
  }
}

function handleDesignSystemPageHide(): void {
  if (designSystem.hasPendingCloudSave) void designSystem.flushCloudSync()
}

function handleEditorPageHide(): void {
  handleDesignSystemPageHide()
  flushPersistedUnsavedWorkspace()
}

function handleEditorVisibilityChange(): void {
  if (document.visibilityState === 'hidden') flushPersistedUnsavedWorkspace()
}

watch(
  [() => auth.isAdmin, () => auth.session?.user?.id],
  ([isAdmin]) => {
    if (isAdmin) void designSystem.syncFromCloud()
  },
  { immediate: true }
)

onMounted(() => {
  window.addEventListener('keydown', handleEditorKeydown)
  window.addEventListener('pagehide', handleEditorPageHide)
  window.addEventListener('beforeunload', flushPersistedUnsavedWorkspace)
  document.addEventListener('visibilitychange', handleEditorVisibilityChange)
  document.addEventListener('pointerdown', closeContextMenuOnOutside)
  reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  reducedMotionActive.value = prefersReducedMotion()
  reducedMotionQuery.addEventListener('change', handleReducedMotionChange)
  void initializeEditor()
})

watch(() => route.query.draft, (nextDraft, prevDraft) => {
  if (nextDraft === prevDraft) return
  if (typeof nextDraft === 'string' && nextDraft !== 'new' && nextDraft === editor.draftRevisionId) return
  if (inlineTextEdit.value) cancelInlineTextEdit()
  void initializeEditor()
})

watch(() => route.query.object, (nextObject, prevObject) => {
  if (!editorReady.value || typeof nextObject !== 'string' || !nextObject || nextObject === prevObject) return
  if (inlineTextEdit.value) cancelInlineTextEdit()
  selectRegisteredObject(nextObject, 0, true)
})

onBeforeUnmount(() => {
  clearAutoSaveTimer()
  flushPersistedUnsavedWorkspace()
  window.removeEventListener('keydown', handleEditorKeydown)
  window.removeEventListener('pagehide', handleEditorPageHide)
  window.removeEventListener('beforeunload', flushPersistedUnsavedWorkspace)
  document.removeEventListener('visibilitychange', handleEditorVisibilityChange)
  void designSystem.flushCloudSync()
  document.removeEventListener('pointerdown', closeContextMenuOnOutside)
  reducedMotionQuery?.removeEventListener('change', handleReducedMotionChange)
  reducedMotionQuery = null
  endCanvasPan()
  endPreviewObjectDrag()
  endCornerResize()
  endHandleRotate()
  endSelectionBox()
  clearMediaDropTarget()
  if (previewFrameRequest) cancelAnimationFrame(previewFrameRequest)
  if (previewMetricsFrameRequest) cancelAnimationFrame(previewMetricsFrameRequest)
  if (previewHeightFrameRequest) cancelAnimationFrame(previewHeightFrameRequest)
  if (visibleSectionFrameRequest !== null) cancelAnimationFrame(visibleSectionFrameRequest)
  if (previewHeightTimer !== null) window.clearTimeout(previewHeightTimer)
  if (selectObjectRetryTimer !== null) {
    window.clearTimeout(selectObjectRetryTimer)
    selectObjectRetryTimer = null
  }
  if (inlineTextEdit.value) cancelInlineTextEdit()
  previewObserver?.disconnect()
  unregisterSave?.()
  unregisterPublish?.()
  resetEditorPublishFeedback()
  if (previewStage.value) {
    restoreAnimationRuntime(previewStage.value)
    restoreResponsiveSnapshotProperties(previewStage.value)
    restoreRegisteredSnapshotProperties(previewStage.value)
  }
})

function handleReducedMotionChange(event: MediaQueryListEvent): void {
  reducedMotionActive.value = event.matches
  if (previewStage.value) applyAnimationRuntime(previewStage.value, editor.draftSnapshot, {
    breakpoint: activeBreakpoint.value,
    autoplayEntrance: false,
    respectReducedMotion: true
  })
}

function restoreSelectionFromSession(): void {
  const session = editor.draftSnapshot.session
  const legacyProfileId = editor.draftSnapshot.content.profile.id
  const profileMediaId = editor.draftSnapshot.content.profile.mediaUsageId
  const selectedId = legacyProfileId && profileMediaId && session.selectedEntityId === legacyProfileId
    ? profileMediaId
    : session.selectedEntityId
  const exact = editorEntities.value.find((entity) => entity.id === selectedId)
  const sectionFallback = editorEntities.value.find((entity) => entity.section === session.selectedSection)
  const fallback = editorEntities.value.find((entity) => entity.section === 'Portfolio') ?? editorEntities.value[0]
  const entity = exact ?? sectionFallback ?? fallback
  if (!entity) return
  setSelection(entity, session.activeAccordion, false)
}

function availableGroups(entity: EditorRuntimeObject): string[] {
  const descriptor = descriptorFor(entity)
  const properties = [
    ...resolveProperties(descriptor, editor.draftSnapshot),
    ...resolveResponsiveLayoutProperties(descriptor, activeBreakpoint.value).map((property) => property.metadata)
  ]
  const groups = properties.flatMap((property) => {
    const presentation = presentationForProperty(property, entity.type, entity.ux)
    return presentation.mode === 'hidden' ? [] : [normalizeInspectorCategory(presentation.category)]
  })
  if (entity.properties.some((property) => property.metadata.category === 'content' || property.metadata.capability === 'content')) groups.push('content')
  return [...new Set(groups)]
}

function defaultAccordion(entity: EditorRuntimeObject): string {
  const groups = availableGroups(entity).filter((category) => category !== 'content' && category !== 'advanced')
  if (entity.type === 'Background' && groups.includes('color')) return 'color'
  if (entity.type === 'Button' && groups.includes('button')) return 'button'
  if (entity.type === 'Text' && groups.includes('font')) return 'font'
  if (entity.type === 'Image' && groups.includes('media')) return 'media'
  return groups[0] ?? (availableGroups(entity).includes('advanced') ? 'advanced' : '')
}

function setSelection(entity: EditorRuntimeObject, preferredAccordion?: string, markSession = true, mode: SelectionMode = 'replace', scrollInspector = true): void {
  const descriptor = descriptorFor(entity)
  if (mode === 'additive') editor.selectObjectAdditive(descriptor, markSession)
  else if (mode === 'range') editor.selectObjectRange(descriptor, editor.objects.map((object) => object.id), markSession)
  else editor.selectObject(descriptor, markSession)
  const primary = editorEntities.value.find((candidate) => candidate.id === editor.selectedObjectId) ?? entity
  const objectQuery = editor.objectSearch.trim().toLocaleLowerCase()
  if (objectQuery && ![primary.label, primary.id, primary.type].some((value) => value.toLocaleLowerCase().includes(objectQuery))) editor.setObjectSearch('')
  const groups = availableGroups(primary)
  const normalizedPreferred = preferredAccordion ? normalizeInspectorCategory(preferredAccordion) : ''
  const accordion = normalizedPreferred && groups.includes(normalizedPreferred) ? normalizedPreferred : defaultAccordion(primary)
  if (markSession) editor.setAccordion(accordion)
  else {
    editor.activeAccordion = accordion
    editor.draftSnapshot.session.activeAccordion = accordion
  }
  if (markSession) markSessionChanged()
  void nextTick(() => {
    const selected = selectedPreviewElement?.isConnected && selectedPreviewElement.dataset.editorObjectId === editor.selectedObjectId
      ? selectedPreviewElement
      : preferredPreviewElement(editor.selectedObjectId)
    if (selected && !selected.dataset.editorObjectId) decoratePreviewEntities()
    else updateSelectedOutline()
    if (scrollInspector) scrollInspectorToActive(undefined, false)
  })
}

function selectEntity(entityId: string, previewElement?: HTMLElement, mode: SelectionMode = 'replace', scrollInspector = true): void {
  const entity = editorEntities.value.find((candidate) => candidate.id === entityId)
  if (!entity) return
  selectedPreviewElement = previewElement ?? null
  setSelection(entity, undefined, true, mode, scrollInspector)
}

function findObjectPath(root: Record<string, unknown>, target: Record<string, unknown>): string | null {
  const visited = new WeakSet<object>()
  function visit(value: unknown, path: string): string | null {
    if (!value || typeof value !== 'object' || visited.has(value as object)) return null
    if (toRaw(value) === toRaw(target)) return path
    visited.add(value as object)
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const result = visit(child, path ? `${path}.${key}` : key)
      if (result) return result
    }
    return null
  }
  return visit(root, '')
}

function bindingPath(metadata: PropertyRegistryEntry, entityId: string): string {
  return responsiveSnapshotWritePath(metadata, entityId, activeBreakpoint.value)
}

function fallbackRuntimeValue(metadata: PropertyRegistryEntry): EditorValue {
  const property = selectedEntity.value?.properties.find((candidate) => candidate.path === metadata.propertyPath || candidate.key === metadata.propertyPath)
  return property?.read()
}

function readPanelValue(property: PanelProperty, useDefaultFallback = true): string | number | boolean | null {
  if (property.responsiveProperty && selectedEntity.value) {
    return primitiveValue(readResponsiveLayoutPropertyState(
      property.responsiveProperty,
      editor.draftSnapshot,
      selectedEntity.value.id,
      activeBreakpoint.value
    ).value)
  }
  if (property.runtimeProperty) return property.runtimeProperty.read()
  const metadata = property.metadata
  if (metadata.databaseMapping.kind === 'metadata') {
    const valueByField: Record<string, string> = {
      objectId: selectedEntity.value?.id ?? '',
      objectType: selectedEntity.value?.type ?? '',
      capabilities: selectedEntity.value?.capabilities.join(', ') ?? '',
      validationStatus: editor.selectedPropertyErrors.length ? `${editor.selectedPropertyErrors.length} error(s)` : 'Valid',
      section: selectedEntity.value?.section ?? '',
      layer: selectedEntity.value?.layerId ?? ''
    }
    return valueByField[metadata.databaseMapping.field]
  }
  if (metadata.databaseMapping.kind === 'action') {
    if (metadata.animationField && selectedEntity.value) {
      return primitiveValue(readAnimationInspectorValue(
        metadata.animationField,
        effectiveAnimationSettings(selectedEntity.value.id),
        editor.draftSnapshot.animations.__global__
      ))
    }
    const targetId = selectedPhotoArea.value?.id
    const assignment = targetId ? editor.draftSnapshot.media.assignments.find((candidate) => candidate.entityId === targetId) : undefined
    if (metadata.databaseMapping.action === 'choose-media') return assignment?.assetId ?? ''
    if (metadata.databaseMapping.action === 'set-media-crop') return assignment?.objectPosition ?? selectedPhotoArea.value?.objectPosition ?? '50% 50%'
    if (metadata.databaseMapping.action === 'set-media-fit') {
      const path = selectedEntity.value?.ux?.mediaFitPath
      return path ? primitiveValue(readSnapshotPath(editor.draftSnapshot, path) ?? metadata.defaultValue) : primitiveValue(metadata.defaultValue)
    }
    if (metadata.databaseMapping.action === 'preview-media') {
      const reference = assignment ? editor.draftSnapshot.media.references.find((candidate) => candidate.assetId === assignment.assetId) : undefined
      if (reference) return editorMediaUrl(reference.assetId, reference)
      return selectedPhotoArea.value?.source ?? ''
    }
    return primitiveValue(metadata.defaultValue)
  }
  if (metadata.databaseMapping.kind !== 'snapshot' || !selectedEntity.value) return primitiveValue(metadata.defaultValue)
  const targetId = snapshotPropertyTargetId(selectedEntity.value, metadata.propertyKey)
  const state = resolveResponsiveSnapshotProperty(
    metadata,
    editor.draftSnapshot,
    targetId,
    activeBreakpoint.value,
    fallbackRuntimeValue(metadata) ?? (useDefaultFallback ? metadata.defaultValue : '')
  )
  return primitiveValue(metadata.serializer.deserialize(state.value))
}

function primitiveValue(value: EditorValue): string | number | boolean | null {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null ? value : ''
}

type PropertyAction = Extract<PropertyRegistryEntry['databaseMapping'], { kind: 'action' }>['action']
const propertyActionHandlers: Partial<Record<PropertyAction, (value: string | number | boolean, property: PanelProperty) => Promise<void>>> = {
  'choose-media': async (value, property) => assignMediaReferenceToSelected(String(value), property.metadata.commandType),
  'set-media-crop': async (value, property) => setMediaCrop(String(value), property.metadata.commandType),
  'set-media-fit': async (value, property) => setMediaFit(String(value), property.metadata.commandType),
  'set-animation-config': async (value, property) => updateSelectedAnimationConfig(property.metadata.animationField, value)
}

function animationRecordChanges(objectId: string, settings: AnimationSettings): Array<{ propertyPath: string; nextValue: EditorValue }> {
  const targetId = animationTargetId(objectId)
  return (['name', 'durationMs', 'delayMs', 'easing', 'enabled'] as const).map((field) => ({
    propertyPath: `animations.${targetId}.${field}`,
    nextValue: settings[field]
  }))
}

function animationTargetId(objectId: string): string {
  return activeBreakpoint.value === 'desktop'
    ? objectId
    : responsiveSnapshotEntityId(activeBreakpoint.value, objectId)
}

function effectiveAnimationSettings(objectId: string): AnimationSettings | undefined {
  return materializeResponsiveObjectSnapshot(editor.draftSnapshot, objectId, activeBreakpoint.value).animations[objectId]
}

function commitAnimationSettings(
  objectIds: string[],
  settings: AnimationSettings,
  interaction: string,
  commandType: EditorCommandType = 'SET_PROPERTY'
): boolean {
  const editableIds = [...new Set(objectIds)].filter((objectId) => !editor.objectState(objectId).locked)
  if (!editableIds.length) return false
  const changes = editableIds.flatMap((objectId) => animationRecordChanges(objectId, settings))
  const applied = editor.setProperties(editableIds[0] ?? editor.selectedObjectId, changes, { interaction, objectIds: editableIds }, commandType)
  if (applied) markEditorChanged()
  return applied
}

function updateSelectedAnimationConfig(field: AnimationPropertyField | undefined, value: EditorValue): void {
  const entity = selectedEntity.value
  if (!entity || !field) return
  if (field === 'globalDisabled') {
    const objectIds = editor.objects.map((object) => object.id)
    if (editor.setProperties(entity.id, [{ propertyPath: 'animations.__global__.enabled', nextValue: !Boolean(value) }], {
      interaction: 'Disable All Animations',
      objectIds
    }, 'SET_PROPERTY')) {
      markEditorChanged()
      saveStatus.value = value ? 'All animations are disabled for Preview and Guest Runtime.' : 'Animations are enabled.'
    }
    return
  }
  if (['preset', 'preview', 'timelineSummary', 'copy', 'paste', 'duplicate', 'reset'].includes(field)) return
  const current = effectiveAnimationSettings(entity.id)
  const next = updateAnimationConfiguration(current, field as Parameters<typeof updateAnimationConfiguration>[1], value)
  if (commitAnimationSettings([entity.id], next, `Animation ${field}`)) saveStatus.value = `${entity.label} animation updated.`
}

function previewSelectedAnimation(timeline = false): void {
  const root = previewStage.value
  const entity = selectedEntity.value
  if (!root || !entity) return
  const result = previewAnimation(root, editor.draftSnapshot, entity.id, timeline ? 'timeline' : 'animation', activeBreakpoint.value)
  saveStatus.value = result.played
    ? `${timeline ? 'Timeline' : 'Animation'} preview: ${result.tracks.join(', ')}.`
    : result.reason === 'reduced-motion'
      ? 'Preview is disabled because reduced motion is active.'
      : result.reason === 'disabled'
        ? 'Preview is disabled by the global animation setting.'
        : 'Configure at least one animation track before previewing.'
}

function copySelectedAnimation(): void {
  const entity = selectedEntity.value
  const settings = entity ? effectiveAnimationSettings(entity.id) : undefined
  if (!entity || !hasAnimation(settings)) return
  animationClipboard.value = cloneEditorData(settings ?? {})
  saveStatus.value = `${entity.label} animation copied.`
}

function pasteSelectedAnimation(): void {
  const entity = selectedEntity.value
  if (!entity || !animationClipboard.value) return
  if (commitAnimationSettings([entity.id], cloneEditorData(animationClipboard.value), 'Paste Animation', 'PASTE_STYLE')) saveStatus.value = `Animation pasted to ${entity.label}.`
}

function numericCssLength(value: EditorValue): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)(?:px)?$/i)
  return match ? Number(match[1]) : null
}

function currentImageAspectRatio(entityId: string): number | null {
  const effective = materializeResponsiveObjectSnapshot(editor.draftSnapshot, entityId, activeBreakpoint.value)
  const configured = effective.media.styles[entityId]?.aspectRatio
  if (configured && Number.isFinite(configured) && configured > 0) return configured
  const layout = effective.layout[entityId]
  const width = numericCssLength(layout?.width)
  const height = numericCssLength(layout?.height)
  if (width && height && width > 0 && height > 0) return width / height
  const element = preferredPreviewElement(entityId)
  const rect = element?.getBoundingClientRect()
  return rect && rect.width > 0 && rect.height > 0 ? rect.width / rect.height : null
}

function responsiveMediaStylePath(entityId: string, field: 'aspectRatio' | 'aspectRatioLocked'): string {
  const targetId = activeBreakpoint.value === 'desktop' ? entityId : responsiveSnapshotEntityId(activeBreakpoint.value, entityId)
  return `media.styles.${targetId}.${field}`
}

function proportionalDimensionValue(value: EditorValue, ratio: number, changingWidth: boolean): EditorValue {
  const numeric = numericCssLength(value)
  if (numeric === null || ratio <= 0) return value
  const next = changingWidth ? numeric / ratio : numeric * ratio
  return `${Number(next.toFixed(3))}px`
}

async function updatePanelProperty(property: PanelProperty, value: string | number | boolean): Promise<void> {
  const entity = selectedEntity.value
  if (!entity || !isPanelPropertyEnabled(property)) return
  if (property.responsiveProperty) {
    const serialized = property.metadata.serializer.serialize(value)
    if (Object.is(readPanelValue(property), serialized)) return
    const validation = property.metadata.validation.validate(serialized, {
      entity: descriptorFor(entity),
      snapshot: editor.draftSnapshot,
      values: selectedPropertyValues.value
    })
    if (validation) {
      saveStatus.value = validation
      return
    }
    const changes = responsiveLayoutPropertyChanges(
      property.responsiveProperty,
      entity.id,
      activeBreakpoint.value,
      serialized
    )
    if (!editor.setProperties(entity.id, changes, {
      objectIds: [entity.id],
      breakpoint: activeBreakpoint.value,
      responsiveProperty: property.metadata.propertyKey
    }, 'SET_PROPERTY')) return
    markEditorChanged()
    await nextTick()
    updateSelectedOutline()
    return
  }
  if (property.metadata.databaseMapping.kind === 'action') {
    const handler = propertyActionHandlers[property.metadata.databaseMapping.action]
    if (handler) {
      const serialized = property.metadata.serializer.serialize(value)
      const validation = property.metadata.validation.validate(serialized, {
        entity: descriptorFor(entity),
        snapshot: editor.draftSnapshot,
        values: selectedPropertyValues.value
      })
      if (validation) {
        saveStatus.value = validation
        return
      }
      await handler(primitiveValue(serialized) ?? '', property)
    }
    return
  }
  if (property.runtimeProperty) {
    await writeRuntimeProperty(entity, property.runtimeProperty, value)
    return
  }
  if (property.metadata.databaseMapping.kind !== 'snapshot') return
  const targetEntityId = snapshotPropertyTargetId(entity, property.metadata.propertyKey)
  const path = bindingPath(property.metadata, targetEntityId)
  const serialized = property.metadata.serializer.serialize(value)
  if (property.metadata.propertyKey === 'media.aspectRatioLocked') {
    const changes: Array<{ propertyPath: string; nextValue: EditorValue }> = [{ propertyPath: path, nextValue: serialized }]
    if (Boolean(serialized)) {
      const ratio = currentImageAspectRatio(entity.id)
      if (ratio) changes.push({ propertyPath: responsiveMediaStylePath(entity.id, 'aspectRatio'), nextValue: ratio })
    }
    if (!editor.setProperties(entity.id, changes, {
      objectIds: [entity.id],
      breakpoint: activeBreakpoint.value,
      interaction: 'aspect-ratio-lock'
    }, property.metadata.commandType)) return
    markEditorChanged()
    return
  }
  if (property.metadata.propertyKey === 'media.width' || property.metadata.propertyKey === 'media.height') {
    const effective = materializeResponsiveObjectSnapshot(editor.draftSnapshot, entity.id, activeBreakpoint.value)
    const mediaStyle = effective.media.styles[entity.id]
    const ratio = mediaStyle?.aspectRatio ?? currentImageAspectRatio(entity.id)
    if (mediaStyle?.aspectRatioLocked && ratio) {
      const pairedKey = property.metadata.propertyKey === 'media.width' ? 'media.height' : 'media.width'
      const paired = propertyRegistry.find((candidate) => candidate.propertyKey === pairedKey)
      const pairedPath = paired ? responsiveSnapshotWritePath(paired, entity.id, activeBreakpoint.value) : null
      const changes = [
        { propertyPath: path, nextValue: serialized },
        ...(pairedPath ? [{ propertyPath: pairedPath, nextValue: proportionalDimensionValue(serialized, ratio, property.metadata.propertyKey === 'media.width') }] : [])
      ]
      if (!editor.setProperties(entity.id, changes, {
        objectIds: [entity.id],
        breakpoint: activeBreakpoint.value,
        interaction: 'proportional-image-size'
      }, property.metadata.commandType)) return
      markDesignPropertyOverride(entity, property)
      markEditorChanged()
      await nextTick()
      updateSelectedOutline()
      return
    }
  }
  if (property.metadata.propertyKey === 'media.outlineEnabled' && Boolean(serialized)) {
    const effective = materializeResponsiveObjectSnapshot(editor.draftSnapshot, entity.id, activeBreakpoint.value)
    if ((effective.media.styles[entity.id]?.outlineWidth ?? 1) <= 0) {
      const widthProperty = propertyRegistry.find((candidate) => candidate.propertyKey === 'media.outlineWidth')
      const widthPath = widthProperty ? responsiveSnapshotWritePath(widthProperty, entity.id, activeBreakpoint.value) : null
      const changes = [
        { propertyPath: path, nextValue: serialized },
        ...(widthPath ? [{ propertyPath: widthPath, nextValue: widthProperty?.defaultValue ?? 1 }] : [])
      ]
      if (!editor.setProperties(entity.id, changes, {
        objectIds: [entity.id],
        breakpoint: activeBreakpoint.value,
        interaction: 'media-outline-enable'
      }, property.metadata.commandType)) return
      markDesignPropertyOverride(entity, property)
      markEditorChanged()
      await nextTick()
      updateSelectedOutline()
      return
    }
  }
  const applied = editor.setProperty(targetEntityId, path, serialized, property.metadata.commandType, { coalesceKey: `${targetEntityId}:${path}` })
  if (!applied) return
  if (targetEntityId !== entity.id && previewStage.value) applyEditorPreviewObject(previewStage.value, targetEntityId)
  markDesignPropertyOverride(entity, property)
  markEditorChanged()
  await nextTick()
  updateSelectedOutline()
}

async function writeRuntimeProperty(entity: EditorRuntimeObject, property: RuntimeAdminProperty, value: string | number | boolean): Promise<void> {
  const previousValue = property.read()
  if (Object.is(previousValue, value)) return
  let path = property.target ? findObjectPath(site.current as unknown as Record<string, unknown>, property.target) : null
  if (!path) {
    const certificateOwnerId = entity.ux?.dragGroupEntityId ?? entity.id
    const certificateIndex = editor.draftSnapshot.certificateCards.findIndex((card) => card.id === certificateOwnerId)
    if (certificateIndex >= 0) path = `certificateCards.${certificateIndex}`
  }
  if (!path) throw new Error(`Snapshot binding was not found for ${entity.id}.${property.path}.`)
  const snapshotPath = `${path}.${property.path}`
  const applied = editor.setProperty(entity.id, snapshotPath, property.metadata.serializer.serialize(value), property.metadata.commandType, { coalesceKey: `${entity.id}:${snapshotPath}` })
  if (!applied) return
  markEditorChanged()
}

function isPanelPropertyApplicable(property: PanelProperty): boolean {
  const descriptor = selectedDescriptor.value
  if (!descriptor) return false
  if (property.responsiveProperty) {
    const responsiveProperties = responsivePanelProperties.value.flatMap((candidate) => candidate.responsiveProperty ? [candidate.responsiveProperty] : [])
    const values = responsiveLayoutValues(responsiveProperties, editor.draftSnapshot, descriptor.entityId, activeBreakpoint.value)
    return isResponsiveLayoutPropertyEnabled(
      property.responsiveProperty,
      descriptor,
      editor.draftSnapshot,
      activeBreakpoint.value,
      values
    )
  }
  if (property.metadata.databaseMapping.kind === 'action'
    && ['duplicate-media-reference', 'reveal-media-library'].includes(property.metadata.databaseMapping.action)
    && !selectedMediaAssignment.value) return false
  if (property.metadata.databaseMapping.kind === 'action'
    && property.metadata.databaseMapping.action === 'remove-media'
    && !selectedMediaAssignment.value && !selectedPhotoArea.value) return false
  if (property.metadata.databaseMapping.kind === 'action'
    && ['upload-media', 'choose-media'].includes(property.metadata.databaseMapping.action)
    && mediaInsertionAvailabilityError()) return false
  if (property.metadata.databaseMapping.kind === 'action'
    && property.metadata.databaseMapping.action === 'replace-media'
    && !selectedPhotoArea.value) return false
  if (property.metadata.databaseMapping.kind === 'action') {
    const actionName = property.metadata.databaseMapping.action
    const settings = effectiveAnimationSettings(descriptor.entityId)
    if (['preview-animation', 'preview-animation-timeline'].includes(actionName) && reducedMotionActive.value) return false
    if (actionName === 'copy-animation' && !hasAnimation(settings)) return false
    if (actionName === 'paste-animation' && !animationClipboard.value) return false
  }
  const context: PropertyVisibilityContext = {
    entity: descriptor,
    snapshot: editor.draftSnapshot,
    values: selectedPropertyValues.value
  }
  return isPropertyEnabled(property.metadata, context)
}

function isPanelPropertyEnabled(property: PanelProperty): boolean {
  return isPanelPropertyApplicable(property) && (property.metadata.readOnly || !selectedObjectLocked.value)
}

function panelPropertyHelperText(property: PanelProperty): string {
  if (property.metadata.propertyKey === 'animation.text' && !isFontSelected.value) {
    return 'Deselect Image to Use Text Animation Feature'
  }
  if (property.metadata.databaseMapping.kind === 'action'
    && ['upload-media', 'choose-media'].includes(property.metadata.databaseMapping.action)) {
    return mediaInsertionAvailabilityError() || property.metadata.helperText || ''
  }
  return property.metadata.helperText || ''
}

function resolvedInspectorStyle(property: InspectorPanelProperty): string | undefined {
  if (!property.presentation.resolvedStyle || !selectedEntity.value || typeof window === 'undefined') return undefined
  const element = preferredPreviewElement(selectedEntity.value.id)
  return element ? window.getComputedStyle(element).getPropertyValue(property.presentation.resolvedStyle) : undefined
}

const resolvedFallbackAdapters = new Set(['font-weight', 'font-family', 'color'])

function readInspectorValue(property: InspectorPanelProperty): string | number | boolean | null {
  if (
    liveRotateDraft.value
    && rotationTargetId(selectedEntity.value) === liveRotateDraft.value.objectId
    && isRotationPropertyKey(property.metadata.propertyKey)
  ) {
    return liveRotateDraft.value.deg
  }
  const useDefaultFallback = !resolvedFallbackAdapters.has(property.presentation.adapter) || property.advancedRaw
  const canonicalValue = readPanelValue(property, useDefaultFallback)
  if (property.advancedRaw) return canonicalValue
  return formatInspectorValue(property.presentation, canonicalValue, resolvedInspectorStyle(property))
}

async function updateInspectorProperty(property: InspectorPanelProperty, value: string | number | boolean): Promise<void> {
  const canonicalValue = property.advancedRaw ? value : parseInspectorValue(property.presentation, value)
  await updatePanelProperty(property, canonicalValue)
}

function inspectorComplexValueNote(property: InspectorPanelProperty): string {
  if (property.advancedRaw || !inspectorValueIsComplex(property.presentation, readPanelValue(property))) return ''
  return 'Fluid sizing is preserved. This number shows the current visual size; editing it sets a fixed px value.'
}

function panelPropertyError(property: PanelProperty): string {
  if (!selectedEntity.value) return ''
  if (property.responsiveProperty) {
    return property.metadata.validation.validate(readResponsiveLayoutPropertyState(
      property.responsiveProperty,
      editor.draftSnapshot,
      selectedEntity.value.id,
      activeBreakpoint.value
    ).value, {
      entity: descriptorFor(selectedEntity.value),
      snapshot: editor.draftSnapshot,
      values: selectedPropertyValues.value
    }) ?? ''
  }
  if (property.metadata.databaseMapping.kind !== 'snapshot') return ''
  const targetId = snapshotPropertyTargetId(selectedEntity.value, property.metadata.propertyKey)
  const state = resolveResponsiveSnapshotProperty(property.metadata, editor.draftSnapshot, targetId, activeBreakpoint.value)
  return editor.registeredPropertyErrors.find((error) => error.propertyPath === state.path)?.message ?? ''
}

function panelResponsiveState(property: PanelProperty): ResponsiveLayoutPropertyState | ResponsiveSnapshotPropertyState | null {
  const entity = selectedEntity.value
  if (!entity) return null
  if (property.responsiveProperty) {
    return readResponsiveLayoutPropertyState(property.responsiveProperty, editor.draftSnapshot, entity.id, activeBreakpoint.value)
  }
  if (property.metadata.databaseMapping.kind !== 'snapshot' || !property.metadata.databaseMapping.path.includes('{entityId}')) return null
  const targetId = snapshotPropertyTargetId(entity, property.metadata.propertyKey)
  return resolveResponsiveSnapshotProperty(
    property.metadata,
    editor.draftSnapshot,
    targetId,
    activeBreakpoint.value,
    fallbackRuntimeValue(property.metadata) ?? property.metadata.defaultValue
  )
}

function panelResponsiveLabel(property: PanelProperty): string {
  const state = panelResponsiveState(property)
  if (!state) return ''
  if (activeBreakpoint.value === 'desktop') return 'Desktop value'
  return state.overridden ? 'Tablet value' : 'Using Desktop value'
}

function panelResponsiveVisibleLabel(property: PanelProperty): string {
  const label = panelResponsiveLabel(property)
  if (label === 'Desktop value' || label === 'Using Desktop value') return ''
  return label
}

function resetPanelOverrideLabel(): string {
  return activeBreakpoint.value === 'desktop' ? 'Reset' : 'Use Desktop value'
}

function canResetPanelOverride(property: PanelProperty): boolean {
  const state = panelResponsiveState(property)
  if (!state?.overridden) return false
  return Boolean(property.responsiveProperty) || activeBreakpoint.value !== 'desktop'
}

function resetPanelOverride(property: PanelProperty): void {
  const entity = selectedEntity.value
  if (!entity || !canResetPanelOverride(property)) return
  const targetId = property.responsiveProperty ? entity.id : snapshotPropertyTargetId(entity, property.metadata.propertyKey)
  const changes = property.responsiveProperty
    ? responsiveLayoutResetChanges(property.responsiveProperty, entity.id, activeBreakpoint.value)
    : (() => {
        const change = responsiveSnapshotResetChange(property.metadata, editor.draftSnapshot, targetId, activeBreakpoint.value)
        return change ? [change] : []
      })()
  if (!changes.length || !editor.setProperties(targetId, changes, {
    objectIds: [targetId],
    breakpoint: activeBreakpoint.value,
    responsiveReset: property.metadata.propertyKey
  }, 'SET_PROPERTY')) return
  markEditorChanged()
}

async function handlePropertyFile(property: PanelProperty, file: File): Promise<void> {
  const action = property.metadata.databaseMapping.kind === 'action' ? property.metadata.databaseMapping.action : undefined
  if (action === 'upload-media') await uploadNewMediaAsset(file)
  else if (action === 'upload-slot-media') {
    const asset = await uploadMediaAssetToLibrary(file)
    if (asset) await assignMediaReferenceToSelected(asset, 'REPLACE_MEDIA')
  }
}

const propertyButtonActionHandlers: Partial<Record<PropertyAction, (property: PanelProperty) => void | Promise<void>>> = {
  'choose-media': () => openMediaAssetPicker('insert'),
  'replace-media': () => openMediaAssetPicker('replace'),
  'remove-media': (property) => removeSelectedMedia(property.metadata.commandType),
  'choose-frame': () => { showFramePicker.value = true },
  'duplicate-media-reference': (property) => duplicateSelectedMediaReference(property.metadata.commandType),
  'reveal-media-library': () => revealSelectedMedia(),
  'preview-animation': () => previewSelectedAnimation(false),
  'preview-animation-timeline': () => previewSelectedAnimation(true),
  'copy-animation': () => copySelectedAnimation(),
  'paste-animation': () => pasteSelectedAnimation(),
  'bring-front': () => moveSelectionLayer('front'),
  'send-back': () => moveSelectionLayer('back')
}

function handlePropertyAction(property: PanelProperty): void {
  if (property.metadata.databaseMapping.kind !== 'action' || !isPanelPropertyEnabled(property)) return
  const handler = propertyButtonActionHandlers[property.metadata.databaseMapping.action]
  if (handler) void handler(property)
}

async function setMediaCrop(objectPosition: string, commandType: EditorCommandType, objectIdOverride?: string): Promise<void> {
  const entity = objectIdOverride
    ? editorEntities.value.find((candidate) => candidate.id === objectIdOverride)
    : selectedEntity.value
  const target = objectIdOverride ? photoAreaForEntity(entity) : selectedPhotoArea.value
  if (!entity || !target) return
  const currentMedia = cloneEditorData(editor.draftSnapshot.media)
  const assignment = currentMedia.assignments.find((candidate) => candidate.entityId === target.id)
  if (!assignment || assignment.objectPosition === objectPosition) return
  const nextMedia: SnapshotMediaModel = {
    ...currentMedia,
    assignments: currentMedia.assignments.map((candidate) => candidate.entityId === target.id ? { ...candidate, objectPosition } : candidate)
  }
  editor.apply({
    type: commandType,
    entityId: entity.id,
    propertyPath: 'media',
    previousValue: currentMedia as unknown as EditorValue,
    nextValue: nextMedia as unknown as EditorValue,
    timestamp: Date.now(),
    metadata: { objectIds: [entity.id], photoAreaId: target.id, interaction: 'media-crop' }
  })
  await photoRegistry.updateObjectPosition(target.id, objectPosition)
  markEditorChanged()
}

async function setMediaFit(objectFit: string, commandType: EditorCommandType): Promise<void> {
  const entity = selectedEntity.value
  const path = entity?.ux?.mediaFitPath
  if (!entity || !path) return
  if (!editor.setProperty(entity.id, path, objectFit, commandType, { objectIds: [entity.id], interaction: 'media-fit' })) return
  markEditorChanged()
}

function mediaAssetSource(asset: MediaLibraryAsset): string {
  return resolveMediaSource({
    uri: asset.sourceUrl,
    bucket: asset.bucket,
    storagePath: asset.storagePath
  })
}

function snapshotReferenceForAsset(asset: MediaLibraryAsset): SnapshotMediaReference {
  return {
    assetId: asset.id,
    uri: mediaAssetSource(asset) || asset.storagePath || asset.sourceUrl,
    bucket: asset.bucket ?? undefined,
    storagePath: asset.storagePath ?? undefined,
    mimeType: asset.mimeType,
    width: asset.width ?? undefined,
    height: asset.height ?? undefined,
    alt: asset.name
  }
}

function rememberDraftMediaAsset(asset: MediaLibraryAsset): void {
  if (!asset.bucket || !asset.storagePath?.startsWith('draft/')) return
  editor.draftMediaReferences = [
    ...editor.draftMediaReferences.filter((reference) => reference.assetId !== asset.id),
    {
      assetId: asset.id,
      bucket: asset.bucket,
      storagePath: asset.storagePath,
      mimeType: asset.mimeType,
      width: asset.width ?? 0,
      height: asset.height ?? 0,
      previewUrl: mediaAssetSource(asset) || undefined
    }
  ]
}

function imageObjectLayout(entity: EditorRuntimeObject, addInstanceOffset: boolean): LayoutSettings | null {
  if (!entity || entity.type !== 'Image') return null
  const source = editor.draftSnapshot.layout[entity.id] ?? {}
  const root = previewStage.value
  const element = root ? resolveObjectDomTarget(root, entity.id, entity.type) : null
  const style = element ? getComputedStyle(element) : null
  const width = source.width ?? (style && Number.isFinite(Number.parseFloat(style.width)) ? Number.parseFloat(style.width) : 320)
  const height = source.height ?? (style && Number.isFinite(Number.parseFloat(style.height)) ? Number.parseFloat(style.height) : 240)
  const highestZ = sectionZIndexBounds(normalizeEditorSectionId(entity.section)).max
  const offset = addInstanceOffset
    ? 24 * (editor.draftSnapshot.instances.filter((instance) => instance.sectionId === normalizeEditorSectionId(entity.section)).length + 1)
    : 0
  const nextX = offset ? offsetValue(source.x, offset) : source.x ?? 0
  const nextY = offset ? offsetValue(source.y, offset) : source.y ?? 0
  return {
    ...cloneEditorData(source),
    positionMode: 'absolute',
    x: typeof nextX === 'number' || typeof nextX === 'string' ? nextX : 0,
    y: typeof nextY === 'number' || typeof nextY === 'string' ? nextY : 0,
    width,
    height,
    rotation: source.rotation ?? 0,
    display: 'block',
    visibility: 'visible',
    zIndex: highestZ + 1
  }
}

function renderedSectionExists(sectionId: string): boolean {
  const root = previewStage.value
  if (!root) return false
  if (root.dataset.editorSectionId === sectionId) return true
  return [...root.querySelectorAll<HTMLElement>('[data-editor-section-id]')]
    .some((element) => element.dataset.editorSectionId === sectionId)
}

function resolveMediaInsertionSection(entity = selectedEntity.value): { section: string; sectionId: string } | null {
  if (!entity) return null
  const reference = findSnapshotObjectReference(editor.draftSnapshot, entity.id)
  const section = (reference?.section || entity.section).trim()
  const sectionId = normalizeEditorSectionId(section)
  const knownSection = editor.draftSnapshot.entities.some((candidate) => normalizeEditorSectionId(candidate.section) === sectionId)
    || editor.draftSnapshot.instances.some((instance) => instance.sectionId === sectionId)
  if (!section || !knownSection || !renderedSectionExists(sectionId)) return null
  return { section, sectionId }
}

function mediaInsertionAvailabilityError(): string {
  const target = resolveMediaInsertionSection()
  if (!target) return 'Select a page section first.'
  try {
    assertCanInsertEditorInstance(editor.draftSnapshot, target.section)
    return ''
  } catch (error) {
    return error instanceof Error ? error.message : `Maximum ${MAX_DYNAMIC_INSTANCES_PER_SECTION} images reached in this part of the page.`
  }
}

function imageInsertionFallbackLayout(sectionId: string): LayoutSettings {
  const highestZ = sectionZIndexBounds(sectionId).max
  const offset = 24 * (editor.draftSnapshot.instances.filter((instance) => instance.type === 'image' && instance.sectionId === sectionId).length + 1)
  return {
    positionMode: 'absolute',
    x: offset,
    y: offset,
    width: 320,
    height: 240,
    rotation: 0,
    display: 'block',
    visibility: 'visible',
    zIndex: highestZ + 1
  }
}

function createMediaInsertionContext(entity = selectedEntity.value): MediaInsertionContext | null {
  const target = resolveMediaInsertionSection(entity)
  if (!target) return null
  const anchor = entity?.type === 'Image'
    ? entity
    : editorEntities.value.find((candidate) => candidate.type === 'Image'
      && normalizeEditorSectionId(candidate.section) === target.sectionId)
  const layout = anchor ? imageObjectLayout(anchor, true) : imageInsertionFallbackLayout(target.sectionId)
  return layout ? {
    ...target,
    anchorObjectId: anchor?.id ?? null,
    layout
  } : null
}

async function insertMediaAssetInstance(asset: MediaLibraryAsset, context = createMediaInsertionContext()): Promise<string | null> {
  if (!context) {
    saveStatus.value = 'Select a page section first.'
    return null
  }
  try {
    assertCanInsertEditorInstance(editor.draftSnapshot, context.section)
    const result = insertImageInstanceChanges(editor.draftSnapshot, {
      section: context.section,
      reference: snapshotReferenceForAsset(asset),
      label: asset.name,
      layout: context.layout,
      objectPosition: '50% 50%'
    })
    if (!editor.setProperties(result.instance.instanceId, result.changes, {
      interaction: 'insert-image-instance',
      objectIds: [result.instance.instanceId],
      assetId: asset.id,
      instanceId: result.instance.instanceId
    }, 'INSERT_INSTANCE')) return null
    rememberDraftMediaAsset(asset)
    const source = mediaAssetSource(asset)
    if (source) mediaPreviewUrls.set(asset.id, source)
    markEditorChanged()
    await nextTick()
    editor.registerObjects(editorEntities.value)
    reconcileEditorInstances([result.instance.instanceId])
    selectRegisteredObject(result.instance.instanceId)
    saveStatus.value = `${asset.name} added as ${result.instance.label}. Save Draft to persist it.`
    productFeedback.success('Image added', `${asset.name} is now an independent image in ${context.section}.`)
    return result.instance.instanceId
  } catch (error) {
    saveStatus.value = error instanceof Error ? error.message : 'The image instance could not be added.'
    productFeedback.error('Image could not be added', saveStatus.value)
    return null
  }
}

async function assignMediaReferenceToObject(
  objectId: string,
  assetInput: string | MediaLibraryAsset,
  commandType: EditorCommandType,
  announce = true
): Promise<void> {
  const entity = editorEntities.value.find((candidate) => candidate.id === objectId)
  const target = photoAreaForEntity(entity)
  const assetId = typeof assetInput === 'string' ? assetInput : assetInput.id
  const libraryAsset = typeof assetInput === 'string' ? mediaLibrary.assets.find((candidate) => candidate.id === assetInput) : assetInput
  const legacyAsset = site.current.mediaAssets.find((candidate) => candidate.id === assetId)
  const source = libraryAsset ? mediaAssetSource(libraryAsset) : legacyAsset?.source || ''
  if (!entity?.photoAreaId || !target || !source) return

  const currentMedia = cloneEditorData(editor.draftSnapshot.media)
  const currentAssignment = currentMedia.assignments.find((assignment) => assignment.entityId === target.id)
  const currentReference = currentMedia.references.find((reference) => reference.assetId === assetId)
  if (currentAssignment?.assetId === assetId && currentReference?.uri === source) return

  const nextAssignments = [
    ...currentMedia.assignments.filter((assignment) => assignment.entityId !== target.id),
    { entityId: target.id, role: target.role, assetId, objectPosition: target.objectPosition }
  ]
  const oldAssetStillUsed = currentAssignment?.assetId
    ? nextAssignments.some((assignment) => assignment.assetId === currentAssignment.assetId)
      || Object.values(editor.draftSnapshot.backgrounds).some((background) => background.imageAssetId === currentAssignment.assetId)
    : true
  const retainedReferences = currentMedia.references.filter((reference) => (
    reference.assetId !== assetId
    && (reference.assetId !== currentAssignment?.assetId || oldAssetStillUsed)
  ))

  const nextMedia: SnapshotMediaModel = {
    ...currentMedia,
    references: [
      ...retainedReferences,
      {
        assetId,
        uri: source,
        bucket: libraryAsset?.bucket ?? undefined,
        storagePath: libraryAsset?.storagePath ?? undefined,
        mimeType: libraryAsset?.mimeType || legacyAsset?.mimeType,
        width: libraryAsset?.width ?? undefined,
        height: libraryAsset?.height ?? undefined,
        alt: libraryAsset?.name || legacyAsset?.alt
      }
    ],
    assignments: nextAssignments
  }
  editor.apply({
    type: commandType,
    entityId: entity.id,
    propertyPath: 'media',
    previousValue: currentMedia as unknown as EditorValue,
    nextValue: nextMedia as unknown as EditorValue,
    timestamp: Date.now(),
    metadata: { assetId, photoAreaId: target.id, source: 'media-library' }
  })
  if (libraryAsset) rememberDraftMediaAsset(libraryAsset)
  if (source) mediaPreviewUrls.set(assetId, source)
  managedMediaAreaIds.add(target.id)
  await photoRegistry.updateSource(target.id, source)
  markEditorChanged()
  saveStatus.value = 'Selected image reference updated. Save Draft to persist it.'
  if (announce) productFeedback.success('Media updated', `${libraryAsset?.name || legacyAsset?.alt || 'The selected asset'} is now used by ${entity.label}.`)
  await nextTick()
  reconcileEditorInstances([entity.id])
  schedulePreviewObjects([entity.id])
  updateSelectedOutline()
}

async function assignMediaReferenceToSelected(
  assetInput: string | MediaLibraryAsset,
  commandType: EditorCommandType,
  announce = true
): Promise<void> {
  const entity = selectedEntity.value
  if (entity) await assignMediaReferenceToObject(entity.id, assetInput, commandType, announce)
}

function closeMediaAssetPicker(): void {
  showAssetPicker.value = false
  assetPickerTargetObjectId.value = null
  assetPickerInsertionContext.value = null
}

function refreshMediaLibraryForPicker(): void {
  if (!mediaLibrary.lastLoadedAt && !mediaLibrary.loading) void mediaLibrary.refresh().catch((error) => {
    saveStatus.value = error instanceof Error ? error.message : 'Asset Library could not be loaded.'
  })
}

function openMediaAssetPicker(mode: AssetPickerMode): void {
  if (mode === 'insert') {
    const error = mediaInsertionAvailabilityError()
    const context = createMediaInsertionContext()
    if (error || !context) {
      saveStatus.value = error || 'Select a page section first.'
      productFeedback.error('Image cannot be added', saveStatus.value)
      return
    }
    assetPickerInsertionContext.value = context
    assetPickerTargetObjectId.value = null
  } else {
    const entity = selectedEntity.value
    if (!entity || entity.type !== 'Image' || !selectedPhotoArea.value) {
      saveStatus.value = 'Select a photo area first.'
      return
    }
    assetPickerTargetObjectId.value = entity.id
    assetPickerInsertionContext.value = null
  }
  assetPickerMode.value = mode
  showMediaKindChoice.value = true
}

function chooseMediaKind(kind: 'image' | 'video'): void {
  showMediaKindChoice.value = false
  assetPickerCategory.value = kind
  showAssetPicker.value = true
  refreshMediaLibraryForPicker()
}

async function applyPickerAsset(asset: MediaLibraryAsset): Promise<void> {
  const mode = assetPickerMode.value
  const targetObjectId = assetPickerTargetObjectId.value
  const insertionContext = assetPickerInsertionContext.value
  closeMediaAssetPicker()
  if (mode === 'replace' && targetObjectId) {
    const oldAssetId = editor.draftSnapshot.media.assignments.find((assignment) => assignment.entityId === targetObjectId)?.assetId
    await assignMediaReferenceToObject(targetObjectId, asset, 'REPLACE_MEDIA', false)
    saveStatus.value = 'Selected image replaced. The previous Media Library asset remains available.'
    productFeedback.success('Image replaced', `${asset.name} is now used by the selected image.${oldAssetId ? ` Asset ${oldAssetId} was not deleted.` : ''}`)
    return
  }
  await insertMediaAssetInstance(asset, insertionContext)
}

async function removeSelectedMedia(commandType: EditorCommandType): Promise<void> {
  const entity = selectedEntity.value
  const target = selectedPhotoArea.value
  const assignment = selectedMediaAssignment.value
  if (!entity || !target) return
  if (!assignment) {
    if (isDynamicInstance(editor.draftSnapshot, entity.id)) {
      const changes = deleteEditorInstanceChanges(editor.draftSnapshot, entity.id)
      if (!changes.length || !editor.setProperties(entity.id, changes, {
        objectIds: [entity.id],
        interaction: 'delete-empty-frame-instance'
      }, 'DELETE_INSTANCE')) return
      markEditorChanged()
      await nextTick()
      reconcileEditorInstances()
      selectAfterObjectRemoval([entity.id])
      saveStatus.value = `Frame ${entity.label} dihapus dari halaman.`
      productFeedback.success('Frame dihapus', `Frame ${entity.label} berhasil dihapus dari halaman.`)
      return
    }
    if (!editor.setProperties(entity.id, [
      ...removeResponsiveObjectChanges(editor.draftSnapshot, entity.id),
      { propertyPath: `layout.${entity.id}.display`, nextValue: 'none' },
      { propertyPath: `session.objectStates.${entity.id}`, nextValue: undefined }
    ], { objectIds: [entity.id], interaction: 'delete-empty-frame' }, 'SET_PROPERTY')) return
    if (editor.objectState(entity.id).hidden) setObjectHidden(entity.id, false)
    markEditorChanged()
    clearSelection()
    saveStatus.value = `Frame ${entity.label} dihapus dari halaman (ikut terhapus saat Publish).`
    productFeedback.success('Frame dihapus dari halaman', 'Frame disembunyikan di draf dan akan ikut terhapus pada halaman Publish.')
    return
  }
  if (isDynamicInstance(editor.draftSnapshot, entity.id)) {
    const accepted = await productFeedback.confirm({
      title: 'Remove this image?',
      message: 'The page image instance will be removed. Its Media Library asset will remain available.',
      confirmLabel: 'Remove Image',
      cancelLabel: 'Keep Image',
      tone: 'danger'
    })
    if (!accepted) return
    const changes = deleteEditorInstanceChanges(editor.draftSnapshot, entity.id)
    if (!changes.length || !editor.setProperties(entity.id, changes, {
      objectIds: [entity.id],
      assetId: assignment.assetId,
      interaction: 'delete-image-instance'
    }, 'DELETE_INSTANCE')) return
    markEditorChanged()
    await nextTick()
    reconcileEditorInstances()
    selectAfterObjectRemoval([entity.id])
    saveStatus.value = 'Image instance removed. The Media Library asset was not deleted.'
    productFeedback.success('Image removed', 'Only the page instance was removed; the reusable asset remains available.')
    return
  }
  const isFrameSlot = !site.current.mediaUsages.some((usage) => usage.id === target.id)
  const currentMedia = cloneEditorData(editor.draftSnapshot.media)
  const remainingAssignments = currentMedia.assignments.filter((candidate) => candidate.entityId !== target.id)
  const assetStillAssigned = remainingAssignments.some((candidate) => candidate.assetId === assignment.assetId)
  const assetStillUsedAsBackground = Object.values(editor.draftSnapshot.backgrounds)
    .some((background) => background.imageAssetId === assignment.assetId)
  const nextMedia: SnapshotMediaModel = {
    ...currentMedia,
    references: assetStillAssigned || assetStillUsedAsBackground
      ? currentMedia.references
      : currentMedia.references.filter((reference) => reference.assetId !== assignment.assetId),
    assignments: remainingAssignments
  }
  const changes: Array<{ propertyPath: string; nextValue: EditorValue }> = [
    { propertyPath: 'media', nextValue: nextMedia as unknown as EditorValue },
    ...(!isFrameSlot
      ? [
          ...removeResponsiveObjectChanges(editor.draftSnapshot, entity.id),
          { propertyPath: `layout.${entity.id}`, nextValue: undefined },
          { propertyPath: `media.styles.${entity.id}`, nextValue: undefined },
          { propertyPath: `backgrounds.${entity.id}`, nextValue: undefined }
        ]
      : [])
  ]
  editor.setProperties(entity.id, changes, {
    assetId: assignment.assetId,
    photoAreaId: target.id,
    interaction: 'remove-reference'
  }, commandType)
  if (!assetStillAssigned && !assetStillUsedAsBackground) mediaPreviewUrls.delete(assignment.assetId)
  managedMediaAreaIds.add(target.id)
  await photoRegistry.updateSource(target.id, '')
  markEditorChanged()
  await nextTick()
  applyEditorPreviewStyles()
  if (!isFrameSlot && entity.id !== editor.draftSnapshot.content.profile.mediaUsageId) {
    clearSelection()
  }
  saveStatus.value = 'Media reference removed from this object. The Asset Library item was not deleted.'
  productFeedback.success('Media removed', `The reference was removed from ${entity.label}. The library asset remains available.`)
}

async function duplicateSelectedMediaReference(commandType: EditorCommandType): Promise<void> {
  void commandType
  await duplicateSelectedObjects()
}

async function applyFramePreset({ preset }: FrameApplyPayload): Promise<void> {
  const context = createMediaInsertionContext()
  if (!context) {
    saveStatus.value = mediaInsertionAvailabilityError() || 'Select a page section first.'
    showFramePicker.value = false
    return
  }
  try {
    assertCanInsertEditorInstance(editor.draftSnapshot, context.section)
    const placeholderAssetId = `frame-placeholder-${preset.id}`
    const result = insertImageInstanceChanges(editor.draftSnapshot, {
      section: context.section,
      reference: {
        assetId: placeholderAssetId,
        bucket: 'public',
        storagePath: '',
        uri: '/social-preview.webp',
        mimeType: 'image/webp',
        width: 600,
        height: 450,
        alt: `Frame ${preset.label}`
      },
      label: `Frame ${preset.label}`,
      layout: context.layout,
      objectPosition: '50% 50%'
    })
    const changes = [
      ...result.changes,
      { propertyPath: `media.styles.${result.instance.instanceId}.outlineEnabled`, nextValue: false },
      { propertyPath: `media.styles.${result.instance.instanceId}.outlineWidth`, nextValue: 0 },
      { propertyPath: `media.styles.${result.instance.instanceId}.borderRadius`, nextValue: preset.borderRadius },
      { propertyPath: `backgrounds.${result.instance.instanceId}.boxShadow`, nextValue: '' }
    ]
    if (!editor.setProperties(result.instance.instanceId, changes, {
      interaction: `Tambah Frame ${preset.label}`,
      objectIds: [result.instance.instanceId],
      instanceId: result.instance.instanceId
    }, 'INSERT_INSTANCE')) return
    mediaPreviewUrls.set(placeholderAssetId, '/social-preview.webp')
    markEditorChanged()
    await nextTick()
    editor.registerObjects(editorEntities.value)
    reconcileEditorInstances([result.instance.instanceId])
    const el = preferredPreviewElement(result.instance.instanceId)
    if (el) {
      el.style.borderRadius = preset.borderRadius
      el.style.clipPath = preset.clipPath
    }
    selectRegisteredObject(result.instance.instanceId)
    saveStatus.value = `Frame "${preset.label}" ditambahkan ke ${context.section}.`
    productFeedback.success('Frame ditambahkan', `Frame ${preset.label} berhasil ditambahkan ke ${context.section}.`)
  } catch (error) {
    saveStatus.value = error instanceof Error ? error.message : 'Frame gagal ditambahkan.'
    productFeedback.error('Frame gagal ditambahkan', saveStatus.value)
  } finally {
    showFramePicker.value = false
  }
}

function revealSelectedMedia(): void {
  const assetId = selectedMediaAssignment.value?.assetId
  if (!assetId) return
  revealMediaAsset(assetId)
}

function revealMediaAsset(assetId: string): void {
  const href = router.resolve({ name: 'admin-asset-library', query: { asset: assetId } }).href
  window.open(href, '_blank', 'noopener,noreferrer')
}

function clearMediaDropTarget(): void {
  previewStage.value?.querySelectorAll<HTMLElement>('.editor-media-drop-target').forEach((element) => element.classList.remove('editor-media-drop-target'))
  mediaDropTargetId.value = null
}

type MediaDropAction = 
  | { action: 'replace'; entity: EditorRuntimeObject; element: HTMLElement | null }
  | { action: 'insert'; sectionId: string; element: HTMLElement | null }

function mediaDropTarget(event: DragEvent): MediaDropAction | null {
  const element = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-editor-object-id]') ?? null
  const objectId = element?.dataset.editorObjectId
  const direct = objectId ? editorEntities.value.find((candidate) => candidate.id === objectId && candidate.photoAreaId) : undefined
  if (direct) return { action: 'replace', entity: direct, element }
  
  const sectionElement = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-editor-section-id]')
  const sectionId = sectionElement?.dataset.editorSectionId
  if (sectionId) return { action: 'insert', sectionId, element: sectionElement }
  
  return null
}

function handleAssetDragOver(event: DragEvent): void {
  if (![...(event.dataTransfer?.types ?? [])].includes('application/x-portfolio-asset')) return
  const target = mediaDropTarget(event)
  if (!target) return
  if (target.action === 'replace' && editor.objectState(target.entity.id).locked) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  const targetId = target.action === 'replace' ? target.entity.id : target.sectionId
  if (mediaDropTargetId.value !== targetId) {
    clearMediaDropTarget()
    mediaDropTargetId.value = targetId
    target.element?.classList.add('editor-media-drop-target')
  }
}

function handleAssetDragLeave(event: DragEvent): void {
  const bounds = canvasContainer.value?.getBoundingClientRect()
  if (!bounds || event.clientX <= bounds.left || event.clientX >= bounds.right || event.clientY <= bounds.top || event.clientY >= bounds.bottom) clearMediaDropTarget()
}

async function handleAssetDrop(event: DragEvent): Promise<void> {
  const assetId = event.dataTransfer?.getData('application/x-portfolio-asset') || event.dataTransfer?.getData('text/plain')
  const target = mediaDropTarget(event)
  clearMediaDropTarget()
  if (!assetId || !target) return
  if (target.action === 'replace' && editor.objectState(target.entity.id).locked) return
  const asset = mediaLibrary.assets.find((candidate) => candidate.id === assetId)
  if (!asset) return
  event.preventDefault()
  if (target.action === 'replace') {
    selectEntity(target.entity.id, target.element ?? undefined)
    await nextTick()
    await assignMediaReferenceToSelected(asset, 'SET_IMAGE_REFERENCE')
    saveStatus.value = `${asset.name} applied to ${target.entity.label}. Save Draft to persist it.`
  } else {
    let sectionLabel = target.sectionId
    const fixedSection = editor.draftSnapshot.entities.find((candidate) => normalizeEditorSectionId(candidate.section) === target.sectionId)
    if (fixedSection) sectionLabel = fixedSection.section
    const context: MediaInsertionContext = {
      section: sectionLabel,
      sectionId: target.sectionId,
      anchorObjectId: null,
      layout: imageInsertionFallbackLayout(target.sectionId)
    }
    await insertMediaAssetInstance(asset, context)
  }
}

async function uploadMediaAssetToLibrary(file: File): Promise<MediaLibraryAsset | null> {
  saveStatus.value = 'Uploading image to Media Library...'
  try {
    validateMediaUploadFile(file, 'image')
    const asset = await mediaLibrary.upload(file)
    if (asset.sourceUrl.startsWith('blob:') && file.size <= 1_500_000 && typeof FileReader !== 'undefined') {
      const reader = new FileReader()
      reader.onload = () => {
        if (typeof reader.result !== 'string') return
        offlineBlobDataUrls.set(asset.id, reader.result)
        if (editorReady.value && (editor.hasUnsavedChanges || editorHasChanges.value)) schedulePersistedUnsavedWorkspace()
      }
      reader.readAsDataURL(file)
    }
    mediaInputVersion.value += 1
    return asset
  } catch (error) {
    saveStatus.value = error instanceof Error ? error.message : 'Image upload failed.'
    productFeedback.error('Upload failed', saveStatus.value)
    return null
  }
}

async function uploadNewMediaAsset(file: File): Promise<void> {
  const availabilityError = mediaInsertionAvailabilityError()
  const context = createMediaInsertionContext()
  if (availabilityError || !context) {
    saveStatus.value = availabilityError || 'Select a page section first.'
    productFeedback.error('Image cannot be added', saveStatus.value)
    return
  }
  const asset = await uploadMediaAssetToLibrary(file)
  if (!asset) return
  await insertMediaAssetInstance(asset, context)
}

function sanitizeDraftMediaOutlines(): boolean {
  const unsupported = new Set<string>()
  for (const entity of editor.objects) {
    if (entity.capabilities.includes('media-outline')) continue
    unsupported.add(entity.id)
    for (const bp of ['laptop', 'tablet', 'mobile'] as const) {
      unsupported.add(responsiveSnapshotEntityId(bp, entity.id))
    }
  }
  return sanitizeLegacyMediaOutlines(editor.draftSnapshot, unsupported)
}

async function saveDraft(): Promise<void> {
  clearAutoSaveTimer()
  if (inFlightSavePromise) return inFlightSavePromise
  const task = performSaveDraft()
  inFlightSavePromise = task
  try {
    await task
  } finally {
    if (inFlightSavePromise === task) inFlightSavePromise = null
  }
}

async function performSaveDraft(): Promise<void> {
  autoSavePausedForConflict = false
  editor.isSavingDraft = true
  editorSaveStatus.value = 'Saving...'
  const mutationVersionAtStart = editor.previewMutation.version
  try {
    sanitizeDraftMediaOutlines()
    editor.setViewport({
      selectedEntityId: editor.selectedObjectId,
      selectedSection: editor.selectedSection,
      activeAccordion: editor.activeAccordion,
      previewScrollTop: canvasScroll.value?.scrollTop ?? 0,
      previewScrollLeft: canvasScroll.value?.scrollLeft ?? 0,
      zoom: previewScale.value,
      userZoom: userZoom.value
    })
    const result = await editorDraftRepository.saveDraft({
      snapshot: cloneEditorData(editor.draftSnapshot),
      mediaReferences: cloneEditorData(editor.draftMediaReferences),
      expectedBaseRevision: editor.baseRevisionNumber,
      expectedDraftLockVersion: editor.draftLockVersion,
      draftRevisionId: editor.draftRevisionId,
      createNew: !editor.draftRevisionId
    })
    const editedWhileSaving = editor.previewMutation.version !== mutationVersionAtStart
    if (!editedWhileSaving) {
      editor.draftSnapshot = cloneEditorData(result.revision.snapshot)
      editor.draftMediaReferences = result.mediaReferences
      editor.markDraftSaved({
        draftRevisionId: result.revision.id,
        draftRevisionNumber: result.revision.revision_number,
        draftName: result.revision.draft_name ?? null,
        draftLockVersion: result.revision.lock_version,
        baseRevisionNumber: result.revision.base_revision_number
      })
      clearPersistedUnsavedWorkspace()
      editorHasChanges.value = false
      editorSaveStatus.value = 'Saved'
      saveStatus.value = 'Saved'
      await restoreDraftMedia(result.mediaReferences)
    } else {
      // Preserve edits typed/dragged while DB RPC was in flight and schedule next auto-save.
      editor.draftRevisionId = result.revision.id
      editor.draftRevisionNumber = result.revision.revision_number
      editor.draftName = result.revision.draft_name ?? null
      editor.draftLockVersion = result.revision.lock_version
      editor.baseRevisionNumber = result.revision.base_revision_number
      editor.hasUnsavedChanges = true
      editorHasChanges.value = true
      editorSaveStatus.value = 'Unsaved Changes'
      schedulePersistedUnsavedWorkspace()
      scheduleAutoSaveDraft()
    }
    draftScope.value = result.revision.id
    if (route.query.draft === 'new') {
      void router.replace({ query: { draft: result.revision.id } })
    }
  } catch (error) {
    editorHasChanges.value = true
    if (error instanceof RevisionConflictError) {
      autoSavePausedForConflict = true
      editorSaveStatus.value = 'Conflict'
      saveStatus.value = error.message || 'This draft is outdated. Reload latest draft.'
    } else {
      editorSaveStatus.value = 'Error / Unsaved'
      saveStatus.value = error instanceof Error ? error.message : 'Draft save failed.'
    }
    throw error
  } finally {
    editor.isSavingDraft = false
  }
}

async function publishCurrentDraft(note: string): Promise<void> {
  editorPublishErrors.value = []
  if (editor.registeredPropertyErrors.length) {
    const error = new PublishValidationError(editor.registeredPropertyErrors.map((item) => `${item.entityId} · ${item.message}`))
    editorPublishStatus.value = 'Failed'
    editorPublishErrors.value = error.errors
    throw error
  }

  clearAutoSaveTimer()
  if (inlineTextEdit.value) await commitInlineTextEdit()

  editor.isPublishing = true
  try {
    if (inFlightSavePromise) {
      editorPublishStatus.value = 'Saving...'
      await inFlightSavePromise
    }
    if (!editor.draftRevisionId || editor.draftLockVersion === null || editorHasChanges.value || editor.hasUnsavedChanges) {
      editorPublishStatus.value = 'Saving...'
      await saveDraft()
    }
    if (editorHasChanges.value || editor.hasUnsavedChanges) {
      editorPublishStatus.value = 'Saving...'
      await saveDraft()
    }
    if (!editor.draftRevisionId || editor.draftLockVersion === null) {
      throw new PublishValidationError(['Save this workspace as a Draft before publishing.'])
    }
    if (editorHasChanges.value || editor.hasUnsavedChanges) {
      throw new PublishValidationError(['Draft still has unsaved changes. Please retry Publish.'])
    }

    editorPublishStatus.value = 'Publishing...'
    const validation = await editorPublishRepository.validateDraft(editor.draftRevisionId)
    if (!validation.valid) throw new PublishValidationError(validation.errors)
    const published = await editorPublishRepository.publishDraft({
      draftRevisionId: editor.draftRevisionId,
      expectedPublishedRevision: editor.publishedRevisionNumber,
      expectedDraftLockVersion: editor.draftLockVersion,
      note
    })
    editor.publishedRevisionNumber = published.revision_number
    editor.baseRevisionNumber = published.revision_number
    editorPublishStatus.value = 'Published'
    saveStatus.value = `Published revision #${published.revision_number}. You are still editing Draft #${editor.draftRevisionNumber ?? '-'}.`
    invalidatePublishedRuntimeCache(published.revision_number)
  } catch (error) {
    editorPublishStatus.value = 'Failed'
    if (error instanceof PublishValidationError) editorPublishErrors.value = error.errors
    else if (error instanceof PublishConflictError) editorPublishErrors.value = [error.message]
    else editorPublishErrors.value = [error instanceof Error ? error.message : 'Publish failed.']
    throw error
  } finally {
    editor.isPublishing = false
  }
}

async function discardDraft(): Promise<void> {
  clearAutoSaveTimer()
  autoSavePausedForConflict = false
  if (editor.draftRevisionId) {
    const accepted = await productFeedback.confirm({
      title: 'Discard this Draft?',
      message: 'Unsaved editor changes and this Draft revision will be discarded. The Published site will not be changed.',
      confirmLabel: 'Discard Draft',
      cancelLabel: 'Keep editing',
      tone: 'danger'
    })
    if (!accepted) return
  }
  try {
    await editorDraftRepository.discardDraft(editor.draftRevisionId ?? undefined)
    const published = await guestPublishedRepository.loadPublishedSnapshot()
    if (!published) site.resetToSeed()
    const snapshot = published
      ? await guestPublishedRepository.resolvePublishedMedia(published.snapshot)
      : loadDefaultRuntimeTemplate().snapshot
    editor.initialize(snapshot, {
      publishedRevisionNumber: published?.revision.revision_number ?? null,
      baseRevisionNumber: published?.revision.revision_number ?? null
    })
    editor.draftMediaReferences = []
    mediaPreviewUrls.clear()
    hydrateEditorPreviewSnapshot()
    await nextTick()
    editor.registerObjects(editorEntities.value)
    restoreSelectionFromSession()
    userZoom.value = editor.draftSnapshot.session.userZoom ?? null
    editor.syncSavedBaseline()
    clearPersistedUnsavedWorkspace()
    editorHasChanges.value = false
    editorSaveStatus.value = 'Saved'
    saveStatus.value = 'Draft discarded. Published-derived workspace restored.'
    productFeedback.success('Draft discarded', 'The Published-derived workspace has been restored.')
  } catch (error) {
    editorSaveStatus.value = 'Error / Unsaved'
    saveStatus.value = error instanceof Error ? error.message : 'Draft could not be discarded.'
    productFeedback.error('Draft could not be discarded', saveStatus.value)
  }
}

async function restoreDraftMedia(references: DraftMediaReference[]): Promise<void> {
  for (const reference of references) {
    try {
      const previewUrl = await editorDraftRepository.getDraftMediaUrl(reference)
      if (previewUrl.startsWith('blob:') && mediaPreviewUrls.get(reference.assetId)?.startsWith('data:')) continue
      mediaPreviewUrls.set(reference.assetId, previewUrl)
    } catch {
      saveStatus.value = 'One or more Draft media previews could not be restored.'
    }
  }
  await syncSnapshotMediaToPreview()
  reconcileEditorInstances()
}

async function syncSnapshotMediaToPreview(): Promise<void> {
  const assignedIds = new Set(editor.draftSnapshot.media.assignments.map((assignment) => assignment.entityId))
  for (const areaId of managedMediaAreaIds) {
    if (!assignedIds.has(areaId) && photoRegistry.find(areaId)) await photoRegistry.updateSource(areaId, '')
  }
  for (const assignment of editor.draftSnapshot.media.assignments) {
    const reference = editor.draftSnapshot.media.references.find((candidate) => candidate.assetId === assignment.assetId)
    if (!reference || !photoRegistry.find(assignment.entityId)) continue
    managedMediaAreaIds.add(assignment.entityId)
    let previewUrl = editorMediaUrl(reference.assetId, reference)
    if (!previewUrl && reference.bucket && reference.storagePath) {
      try {
        previewUrl = await editorDraftRepository.getDraftMediaUrl({
          assetId: reference.assetId,
          bucket: reference.bucket,
          storagePath: reference.storagePath,
          mimeType: reference.mimeType ?? '',
          width: reference.width ?? 0,
          height: reference.height ?? 0
        })
        mediaPreviewUrls.set(reference.assetId, previewUrl)
      } catch {
        continue
      }
    }
    if (previewUrl) await photoRegistry.updateSource(assignment.entityId, previewUrl)
    if (assignment.objectPosition) await photoRegistry.updateObjectPosition(assignment.entityId, assignment.objectPosition)
  }
}

function updatePreviewMetrics(): void {
  const viewportWidth = canvasScroll.value?.clientWidth ?? 900
  const nextScale = Math.min(1, Math.max(0.18, (viewportWidth - 48) / activeCanvasWidth.value))
  if (fitScale.value !== nextScale) fitScale.value = nextScale
  updateResizeOverlay()
}

function schedulePreviewMetrics(): void {
  if (previewMetricsFrameRequest) return
  previewMetricsFrameRequest = requestAnimationFrame(() => {
    previewMetricsFrameRequest = 0
    updatePreviewMetrics()
  })
}

function schedulePreviewHeightMeasurement(delay = 90): void {
  if (previewHeightTimer !== null) window.clearTimeout(previewHeightTimer)
  previewHeightTimer = window.setTimeout(() => {
    previewHeightTimer = null
    previewHeightFrameRequest = requestAnimationFrame(() => {
      previewHeightFrameRequest = 0
      previewHeight.value = previewStage.value?.scrollHeight ?? previewHeight.value
    })
  }, delay)
}

function setPreviewZoom(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  setZoom(value === 'fit' ? null : Number(value))
}

function setZoom(zoom: number | null, focalX?: number, focalY?: number): void {
  const viewport = canvasScroll.value
  const oldScale = previewScale.value
  const localX = focalX ?? (viewport?.clientWidth ?? 0) / 2
  const localY = focalY ?? (viewport?.clientHeight ?? 0) / 2
  const contentX = ((viewport?.scrollLeft ?? 0) + localX) / oldScale
  const contentY = ((viewport?.scrollTop ?? 0) + localY) / oldScale
  userZoom.value = zoom === null ? null : Math.min(2, Math.max(.25, Number(zoom.toFixed(2))))
  void nextTick(() => {
    if (!viewport) return
    viewport.scrollLeft = contentX * previewScale.value - localX
    viewport.scrollTop = contentY * previewScale.value - localY
    updateSelectedOutline()
  })
}

function handleCanvasWheel(event: WheelEvent): void {
  if (!event.ctrlKey) return
  event.preventDefault()
  const bounds = canvasScroll.value?.getBoundingClientRect()
  const current = previewScale.value
  setZoom(current + (event.deltaY < 0 ? .05 : -.05), bounds ? event.clientX - bounds.left : undefined, bounds ? event.clientY - bounds.top : undefined)
}

function beginCanvasPan(event: PointerEvent): void {
  if (event.button !== 1 || !canvasScroll.value) return
  event.preventDefault()
  panPointerId = event.pointerId
  panStartX = event.clientX
  panStartY = event.clientY
  panScrollLeft = canvasScroll.value.scrollLeft
  panScrollTop = canvasScroll.value.scrollTop
  isPanning.value = true
  window.addEventListener('pointermove', moveCanvasPan)
  window.addEventListener('pointerup', endCanvasPan, { once: true })
}

const canResizeSelectedMedia = computed(() => {
  if (!editorReady.value || editor.selectedObjectIds.length !== 1 || !selectedEntity.value || selectedObjectLocked.value || selectedObjectHidden.value) return false
  const entity = selectedEntity.value
  const isMediaOrFrame = entity.type === 'Image' || entity.kind === 'frame' || entity.kind === 'decoration'
  return isMediaOrFrame && entity.capabilities.includes('media-dimensions')
})

function isRotationPropertyKey(propertyKey: string): boolean {
  return propertyKey === 'font.rotate' || propertyKey === 'media.rotate' || propertyKey === 'position.rotation'
}

function snapshotPropertyTargetId(entity: EditorRuntimeObject, propertyKey: string): string {
  if (isRotationPropertyKey(propertyKey)) return rotationTargetId(entity)
  if (propertyKey === 'social.color' || propertyKey === 'social.size') return 'contact-detail-welcome-group'
  return entity.id
}

function rotationTargetId(entity: EditorRuntimeObject | null | undefined): string {
  return entity?.ux?.rotateGroupEntityId ?? entity?.id ?? ''
}

const canRotateSelected = computed(() => {
  if (!editorReady.value || editor.selectedObjectIds.length !== 1 || !selectedEntity.value || selectedObjectLocked.value || selectedObjectHidden.value) return false
  const targetId = rotationTargetId(selectedEntity.value)
  if (targetId && targetId !== selectedEntity.value.id && editor.objectState(targetId).locked) return false
  return selectedEntity.value.capabilities.includes('rotate')
})

function parseCssRotateDeg(raw: string): number {
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'none') return 0
  const degMatch = trimmed.match(/(-?\d+(?:\.\d+)?)deg\s*$/i)
  if (degMatch) return Number(degMatch[1])
  const radMatch = trimmed.match(/(-?\d+(?:\.\d+)?)rad\s*$/i)
  if (radMatch) return (Number(radMatch[1]) * 180) / Math.PI
  const turnMatch = trimmed.match(/(-?\d+(?:\.\d+)?)turn\s*$/i)
  return turnMatch ? Number(turnMatch[1]) * 360 : 0
}

function elementVisualAngleDeg(element: HTMLElement): number {
  const cs = getComputedStyle(element)
  const matrix = new DOMMatrix()
  const rotateDeg = parseCssRotateDeg(cs.rotate)
  if (rotateDeg) matrix.rotateSelf(rotateDeg)
  if (cs.transform && cs.transform !== 'none') matrix.multiplySelf(new DOMMatrix(cs.transform))
  const angle = (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI
  return Number.isFinite(angle) ? angle : 0
}

function measureStageOverlayBox(element: HTMLElement | null, stage: HTMLElement, scale: number): ResizeOverlayBox | null {
  if (!element || !element.isConnected || !element.getClientRects().length) return null
  const stageRect = stage.getBoundingClientRect()
  const rect = element.getBoundingClientRect()
  const width = element.offsetWidth || (rect.width / scale)
  const height = element.offsetHeight || (rect.height / scale)
  if (width <= 0 || height <= 0) return null
  const centerX = ((rect.left + rect.right) / 2 - stageRect.left) / scale
  const centerY = ((rect.top + rect.bottom) / 2 - stageRect.top) / scale
  return {
    left: centerX - width / 2,
    top: centerY - height / 2,
    width,
    height,
    angleDeg: elementVisualAngleDeg(element),
    scale
  }
}

function sameOverlayBoxes(left: ResizeOverlayBox, right: ResizeOverlayBox): boolean {
  return left.left === right.left
    && left.top === right.top
    && left.width === right.width
    && left.height === right.height
    && left.angleDeg === right.angleDeg
    && left.scale === right.scale
}

function updateSelectionOverlayBoxes(stage: HTMLElement | null, scale: number): void {
  if (!stage || !editorReady.value || !editor.selectedObjectIds.length) {
    if (selectionOverlayBoxes.value.length) selectionOverlayBoxes.value = []
    return
  }
  const next: SelectionOverlayBox[] = []
  stage.querySelectorAll<HTMLElement>('.editor-preview-selected').forEach((element, index) => {
    const box = measureStageOverlayBox(element, stage, scale)
    if (!box) return
    const id = element.dataset.editorObjectId || `sel-${index}`
    next.push({
      ...box,
      key: `${id}:${index}`,
      primary: element.classList.contains('editor-preview-selected--primary'),
      locked: element.classList.contains('editor-preview-locked') || Boolean(element.dataset.editorObjectId && editor.objectState(element.dataset.editorObjectId).locked),
      hidden: element.classList.contains('editor-preview-hidden') || Boolean(element.dataset.editorObjectId && editor.objectState(element.dataset.editorObjectId).hidden),
      background: element.dataset.editorObjectType === 'Background'
    })
  })
  const prev = selectionOverlayBoxes.value
  if (
    prev.length === next.length
    && prev.every((item, idx) => {
      const candidate = next[idx]!
      return item.key === candidate.key
        && item.primary === candidate.primary
        && item.locked === candidate.locked
        && item.hidden === candidate.hidden
        && item.background === candidate.background
        && sameOverlayBoxes(item, candidate)
    })
  ) return
  selectionOverlayBoxes.value = next
}

function updateResizeOverlay(): void {
  const stage = previewStage.value
  const scale = previewScale.value || 1
  updateSelectionOverlayBoxes(stage ?? null, scale)
  mediaPanOverlayBox.value = mediaPanEdit.value && stage
    ? measureStageOverlayBox(mediaPanEdit.value.element, stage, scale)
    : null
  if (mediaPanEdit.value || (!canResizeSelectedMedia.value && !canRotateSelected.value) || !stage) {
    resizeOverlayBox.value = null
    return
  }
  const overlayTargetId = canResizeSelectedMedia.value
    ? editor.selectedObjectId
    : rotationTargetId(selectedEntity.value)
  const next = measureStageOverlayBox(preferredPreviewElement(overlayTargetId), stage, scale)
  if (!next) {
    resizeOverlayBox.value = null
    return
  }
  const prev = resizeOverlayBox.value
  if (prev && sameOverlayBoxes(prev, next)) return
  resizeOverlayBox.value = next
}

function beginCornerResize(event: PointerEvent, corner: ResizeCorner): void {
  if (event.button !== 0 || !canResizeSelectedMedia.value || !selectedEntity.value) return
  const element = preferredPreviewElement(selectedEntity.value.id)
  if (!element || !element.isConnected) return
  event.preventDefault()
  event.stopPropagation()
  if (inlineTextEdit.value) void commitInlineTextEdit()

  const cs = getComputedStyle(element)
  const scale = previewScale.value || 1
  const rect = element.getBoundingClientRect()
  const startWidth = element.offsetWidth || Number.parseFloat(cs.width) || (rect.width / scale)
  const startHeight = element.offsetHeight || Number.parseFloat(cs.height) || (rect.height / scale)
  if (startWidth <= 0 || startHeight <= 0) return

  const sx: -1 | 1 = corner.includes('e') ? 1 : -1
  const sy: -1 | 1 = corner.includes('s') ? 1 : -1
  const angleRad = (elementVisualAngleDeg(element) * Math.PI) / 180
  const cosA = Math.cos(angleRad)
  const sinA = Math.sin(angleRad)
  const cx = (rect.left + rect.right) / 2
  const cy = (rect.top + rect.bottom) / 2
  const oppLx = -sx * (startWidth / 2)
  const oppLy = -sy * (startHeight / 2)
  const oppViewportX = cx + (oppLx * cosA - oppLy * sinA) * scale
  const oppViewportY = cy + (oppLx * sinA + oppLy * cosA) * scale
  const layout = effectiveResponsiveLayout(editor.draftSnapshot, selectedEntity.value.id, activeBreakpoint.value)

  cornerResize = {
    pointerId: event.pointerId,
    objectId: selectedEntity.value.id,
    element,
    corner,
    sx,
    sy,
    startClientX: event.clientX,
    startClientY: event.clientY,
    startWidth,
    startHeight,
    aspectRatio: startWidth / Math.max(1, startHeight),
    angleRad,
    oppViewportX,
    oppViewportY,
    startLayoutX: layout.x,
    startLayoutY: layout.y,
    originalWidth: element.style.width,
    originalHeight: element.style.height,
    originalTranslate: element.style.translate,
    canReposition: selectedEntity.value.capabilities.includes('position'),
    moved: false,
    lastWidth: Math.round(startWidth),
    lastHeight: Math.round(startHeight),
    lastDriftX: 0,
    lastDriftY: 0
  }
  window.addEventListener('pointermove', moveCornerResize)
  window.addEventListener('pointerup', endCornerResize, { once: true })
  window.addEventListener('pointercancel', cancelCornerResize, { once: true })
}

function moveCornerResize(event: PointerEvent): void {
  const resize = cornerResize
  if (!resize || resize.pointerId !== event.pointerId) return
  const rawDx = event.clientX - resize.startClientX
  const rawDy = event.clientY - resize.startClientY
  if (!resize.moved && Math.hypot(rawDx, rawDy) < 2) return
  event.preventDefault()
  resize.moved = true

  const scale = previewScale.value || 1
  const stageDx = rawDx / scale
  const stageDy = rawDy / scale
  const cosNeg = Math.cos(-resize.angleRad)
  const sinNeg = Math.sin(-resize.angleRad)
  const localDx = stageDx * cosNeg - stageDy * sinNeg
  const localDy = stageDx * sinNeg + stageDy * cosNeg

  const fw = (resize.startWidth + resize.sx * localDx) / resize.startWidth
  const fh = (resize.startHeight + resize.sy * localDy) / resize.startHeight
  const factor = Math.abs(fw - 1) >= Math.abs(fh - 1) ? fw : fh
  const minW = Math.max(24, Math.round(24 * resize.aspectRatio))
  const nextW = Math.max(minW, Math.min(4000, Math.round(resize.startWidth * factor)))
  const nextH = Math.max(24, Math.round(nextW / resize.aspectRatio))

  resize.element.style.width = `${nextW}px`
  resize.element.style.height = `${nextH}px`
  resize.lastWidth = nextW
  resize.lastHeight = nextH

  if (resize.canReposition) {
    resize.element.style.translate = resize.originalTranslate
    const rect = resize.element.getBoundingClientRect()
    const bw = resize.element.offsetWidth || nextW
    const bh = resize.element.offsetHeight || nextH
    const cosA = Math.cos(resize.angleRad)
    const sinA = Math.sin(resize.angleRad)
    const cx = (rect.left + rect.right) / 2
    const cy = (rect.top + rect.bottom) / 2
    const oppLx = -resize.sx * (bw / 2)
    const oppLy = -resize.sy * (bh / 2)
    const curOppX = cx + (oppLx * cosA - oppLy * sinA) * scale
    const curOppY = cy + (oppLx * sinA + oppLy * cosA) * scale
    const driftX = (resize.oppViewportX - curOppX) / scale
    const driftY = (resize.oppViewportY - curOppY) / scale
    resize.lastDriftX = Number.isFinite(driftX) ? driftX : 0
    resize.lastDriftY = Number.isFinite(driftY) ? driftY : 0
    resize.element.style.translate = offsetCssTranslate(resize.originalTranslate, resize.lastDriftX, resize.lastDriftY)
  }
  updateResizeOverlay()
}

function cancelCornerResize(): void {
  if (cornerResize) cornerResize.moved = false
  endCornerResize()
}

function endCornerResize(): void {
  window.removeEventListener('pointermove', moveCornerResize)
  window.removeEventListener('pointerup', endCornerResize)
  window.removeEventListener('pointercancel', cancelCornerResize)
  const resize = cornerResize
  if (!resize) return
  cornerResize = null
  selectionBoxMoved = true
  window.setTimeout(() => { selectionBoxMoved = false }, 0)
  resize.element.style.width = resize.originalWidth
  resize.element.style.height = resize.originalHeight
  resize.element.style.translate = resize.originalTranslate
  if (!resize.moved) {
    updateResizeOverlay()
    return
  }
  const round2 = (v: number) => Math.round(v * 100) / 100
  const changes: Array<{ propertyPath: string; nextValue: EditorValue }> = [
    { propertyPath: responsiveLayoutFieldPath(resize.objectId, 'width', activeBreakpoint.value), nextValue: `${resize.lastWidth}px` },
    { propertyPath: responsiveLayoutFieldPath(resize.objectId, 'height', activeBreakpoint.value), nextValue: `${resize.lastHeight}px` }
  ]
  if (resize.canReposition && Math.abs(resize.lastDriftX) >= 0.5) {
    changes.push({ propertyPath: responsiveLayoutFieldPath(resize.objectId, 'x', activeBreakpoint.value), nextValue: offsetValue(resize.startLayoutX, round2(resize.lastDriftX)) })
  }
  if (resize.canReposition && Math.abs(resize.lastDriftY) >= 0.5) {
    changes.push({ propertyPath: responsiveLayoutFieldPath(resize.objectId, 'y', activeBreakpoint.value), nextValue: offsetValue(resize.startLayoutY, round2(resize.lastDriftY)) })
  }
  if (editor.setProperties(resize.objectId, changes, {
    objectIds: [resize.objectId],
    breakpoint: activeBreakpoint.value,
    interaction: 'corner-resize'
  }, 'SET_PROPERTY')) {
    markEditorChanged()
    if (previewStage.value) applyEditorPreviewObject(previewStage.value, resize.objectId)
    saveStatus.value = `Resized to ${resize.lastWidth} × ${resize.lastHeight}px.`
  }
  reapplyPreviewSnapshotDom()
  updateSelectedOutline()
}

function normalizeRotationDeg(deg: number): number {
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180
  if (wrapped === -180 && deg > 0) return 180
  return Object.is(wrapped, -0) ? 0 : wrapped
}

function beginHandleRotate(event: PointerEvent): void {
  if (event.button !== 0 || !canRotateSelected.value || !selectedEntity.value) return
  const targetId = rotationTargetId(selectedEntity.value)
  const element = preferredPreviewElement(targetId)
  if (!element || !element.isConnected) return
  event.preventDefault()
  event.stopPropagation()
  if (inlineTextEdit.value) void commitInlineTextEdit()

  const rect = element.getBoundingClientRect()
  const centerX = (rect.left + rect.right) / 2
  const centerY = (rect.top + rect.bottom) / 2
  const layout = effectiveResponsiveLayout(editor.draftSnapshot, targetId, activeBreakpoint.value)
  const storedRotation = layout.rotation
  let startRotationDeg = 0
  if (typeof storedRotation === 'number' && Number.isFinite(storedRotation)) startRotationDeg = storedRotation
  else if (typeof storedRotation === 'string' && storedRotation.trim()) startRotationDeg = parseCssRotateDeg(storedRotation) || Number.parseFloat(storedRotation) || 0
  else if (element.style.rotate) startRotationDeg = parseCssRotateDeg(element.style.rotate)
  const startPointerAngleDeg = (Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180) / Math.PI

  handleRotate = {
    pointerId: event.pointerId,
    objectId: targetId,
    element,
    centerX,
    centerY,
    startRotationDeg,
    lastPointerAngleDeg: startPointerAngleDeg,
    cumulativeDeltaDeg: 0,
    originalRotate: element.style.rotate,
    moved: false,
    lastDeg: Math.round(startRotationDeg)
  }
  liveRotateDraft.value = { objectId: targetId, deg: Math.round(startRotationDeg) }
  window.addEventListener('pointermove', moveHandleRotate)
  window.addEventListener('pointerup', endHandleRotate, { once: true })
  window.addEventListener('pointercancel', cancelHandleRotate, { once: true })
}

function moveHandleRotate(event: PointerEvent): void {
  const rot = handleRotate
  if (!rot || rot.pointerId !== event.pointerId) return
  event.preventDefault()
  const currentAngleDeg = (Math.atan2(event.clientY - rot.centerY, event.clientX - rot.centerX) * 180) / Math.PI
  let step = currentAngleDeg - rot.lastPointerAngleDeg
  if (step > 180) step -= 360
  if (step < -180) step += 360
  rot.lastPointerAngleDeg = currentAngleDeg
  rot.cumulativeDeltaDeg += step
  if (!rot.moved && Math.abs(rot.cumulativeDeltaDeg) < 0.5) return
  rot.moved = true

  const rawNext = rot.startRotationDeg + rot.cumulativeDeltaDeg
  const snapped = event.shiftKey ? Math.round(rawNext / 15) * 15 : Math.round(rawNext)
  const nextDeg = normalizeRotationDeg(snapped)
  rot.lastDeg = nextDeg
  rot.element.style.rotate = `${nextDeg}deg`
  liveRotateDraft.value = { objectId: rot.objectId, deg: nextDeg }
  updateResizeOverlay()
}

function cancelHandleRotate(): void {
  if (handleRotate) handleRotate.moved = false
  endHandleRotate()
}

function endHandleRotate(): void {
  window.removeEventListener('pointermove', moveHandleRotate)
  window.removeEventListener('pointerup', endHandleRotate)
  window.removeEventListener('pointercancel', cancelHandleRotate)
  const rot = handleRotate
  if (!rot) return
  handleRotate = null
  liveRotateDraft.value = null
  selectionBoxMoved = true
  window.setTimeout(() => { selectionBoxMoved = false }, 0)
  rot.element.style.rotate = rot.originalRotate
  if (!rot.moved) {
    updateResizeOverlay()
    return
  }
  const path = responsiveLayoutFieldPath(rot.objectId, 'rotation', activeBreakpoint.value)
  if (editor.setProperties(rot.objectId, [{ propertyPath: path, nextValue: rot.lastDeg }], {
    objectIds: [rot.objectId],
    breakpoint: activeBreakpoint.value,
    interaction: 'handle-rotate'
  }, 'SET_PROPERTY')) {
    markEditorChanged()
    if (previewStage.value) applyEditorPreviewObject(previewStage.value, rot.objectId)
    saveStatus.value = `Rotated to ${rot.lastDeg} deg.`
  }
  reapplyPreviewSnapshotDom()
  updateSelectedOutline()
}

function resolvePreviewHitTarget(event: { target: EventTarget | null; clientX: number; clientY: number }): HTMLElement | null {
  const direct = (event.target as Element | null)?.closest<HTMLElement>('[data-editor-object-id]') ?? null
  const directId = direct?.dataset.editorObjectId
  const directObj = directId ? editor.objects.find((candidate) => candidate.id === directId) : undefined
  // Foreground elements always retain click/drag priority over background decorations.
  if (direct && directObj && directObj.type !== 'Background') return direct
  if (typeof document.elementsFromPoint === 'function') {
    for (const candidate of document.elementsFromPoint(event.clientX, event.clientY)) {
      if (!(candidate instanceof Element)) continue
      const decorEl = candidate.closest<HTMLElement>('[data-snapshot-instance-type="decoration"][data-editor-object-id]')
      if (decorEl && previewRuntime.value?.contains(decorEl)) return decorEl
    }
  }
  return direct
}

function beginPreviewPointer(event: PointerEvent): void {
  if ((event.target as HTMLElement).closest('[contenteditable="true"]')) return
  if (mediaPanEdit.value) {
    const pan = mediaPanEdit.value
    const targetEl = event.target as HTMLElement | null
    if (targetEl?.closest('.editor-media-pan-toolbar')) return
    const clickedInside = pan.element.contains(targetEl)
      || (targetEl?.closest<HTMLElement>('[data-editor-object-id]')?.dataset.editorObjectId === pan.objectId)
    if (clickedInside && event.button === 0) {
      beginMediaPanDrag(event)
      return
    }
    void commitMediaPanEdit()
    return
  }
  const target = resolvePreviewHitTarget(event)
  const objectId = target?.dataset.editorObjectId
  if (!target || !objectId) {
    beginSelectionBox(event)
    return
  }
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) return
  const object = editor.objects.find((candidate) => candidate.id === objectId)
  if (!object || editor.objectState(object.id).locked) return
  const dragTargetId = object.ux?.dragGroupEntityId ?? object.id
  const dragTarget = editor.objects.find((candidate) => candidate.id === dragTargetId)
  if (!dragTarget || editor.objectState(dragTarget.id).locked || !dragTarget.capabilities.includes('position')) return
  if (!editor.selectedObjectIds.includes(objectId)) selectEntity(objectId, target)
  const uniqueTargetIds = [...new Set(editor.selectedObjects.map((selected) => selected.ux?.dragGroupEntityId ?? selected.id))]
  const elements = uniqueTargetIds.flatMap((targetId) => {
    const candidate = editor.objects.find((item) => item.id === targetId)
    if (!candidate || !candidate.capabilities.includes('position') || editor.objectState(candidate.id).locked) return []
    const element = preferredPreviewElement(candidate.id)
    if (!element) return []
    const host = element.parentElement?.classList.contains('profile-image-wrapper') ? element.parentElement : element
    return [{
      objectId: candidate.id,
      sectionId: normalizeEditorSectionId(candidate.section),
      element,
      host,
      originalTranslate: element.style.translate,
      originalZIndex: host.style.zIndex,
      baseZ: effectiveDomZIndex(candidate)
    }]
  })
  if (!elements.length) return
  previewDrag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false, elements }
  window.addEventListener('pointermove', movePreviewObjectDrag)
  window.addEventListener('pointerup', endPreviewObjectDrag, { once: true })
  window.addEventListener('pointercancel', cancelPreviewObjectDrag, { once: true })
}

function offsetCssTranslate(base: string, dx: number, dy: number): string {
  const parts = base.trim().split(/\s+/).filter(Boolean)
  const bx = !parts.length || parts[0] === 'none' ? '0px' : parts[0]!
  const by = !parts.length || parts[0] === 'none' ? '0px' : (parts[1] ?? '0px')
  const shift = (token: string, delta: number) => {
    const match = token.match(/^(-?\d+(?:\.\d+)?)px$/i)
    if (match) return `${Number((Number(match[1]) + delta).toFixed(3))}px`
    if (token === '0') return `${Number(delta.toFixed(3))}px`
    return `calc(${token} + ${Number(delta.toFixed(3))}px)`
  }
  return `${shift(bx, dx)} ${shift(by, dy)}`
}

function movePreviewObjectDrag(event: PointerEvent): void {
  const drag = previewDrag
  if (!drag || drag.pointerId !== event.pointerId) return
  const clientX = event.clientX - drag.startX
  const clientY = event.clientY - drag.startY
  if (!drag.moved && Math.hypot(clientX, clientY) < 3) return
  event.preventDefault()
  drag.moved = true
  selectionBoxMoved = true
  const x = clientX / (previewScale.value || 1)
  const y = clientY / (previewScale.value || 1)
  for (const item of drag.elements) {
    item.element.classList.add('editor-preview-dragging')
    item.element.style.translate = offsetCssTranslate(item.originalTranslate, x, y)
  }
  if (drag.elements.length === 1) {
    const active = drag.elements[0]!
    const draggedRect = active.host.getBoundingClientRect()
    const stationary = sectionLayerItems(active.sectionId).filter((s) => (
      s.object.id !== active.objectId && !isNestedDomPair(active.host, s.host) && rectsOverlap(draggedRect, s.rect)
    ))
    const hasTie = stationary.some((s) => s.z === active.baseZ)
    const hasBlockingNext = stationary.some((s) => s.z === active.baseZ + 1)
    active.host.style.zIndex = hasTie && !hasBlockingNext && active.baseZ < Z_INDEX_MAX
      ? String(active.baseZ + 1)
      : active.originalZIndex
  }
  updateResizeOverlay()
}

function cancelPreviewObjectDrag(): void {
  if (previewDrag) previewDrag.moved = false
  endPreviewObjectDrag()
}

function endPreviewObjectDrag(event?: PointerEvent): void {
  window.removeEventListener('pointermove', movePreviewObjectDrag)
  window.removeEventListener('pointerup', endPreviewObjectDrag)
  window.removeEventListener('pointercancel', cancelPreviewObjectDrag)
  const drag = previewDrag
  if (!drag) return
  previewDrag = null
  const x = ((event?.clientX ?? drag.startX) - drag.startX) / (previewScale.value || 1)
  const y = ((event?.clientY ?? drag.startY) - drag.startY) / (previewScale.value || 1)
  const finalRects = drag.moved
    ? new Map(drag.elements.map((item) => [item.objectId, item.host.getBoundingClientRect()]))
    : null
  for (const item of drag.elements) {
    item.element.style.translate = item.originalTranslate
    item.host.style.zIndex = item.originalZIndex
    item.element.classList.remove('editor-preview-dragging')
  }
  if (!drag.moved) return
  window.setTimeout(() => { selectionBoxMoved = false }, 0)
  const offsets = new Map(drag.elements.map((item) => [item.objectId, { x, y }]))
  const equalZResolution = finalRects
    ? resolveEqualZOverlapChanges(drag.elements.map((item) => item.objectId), finalRects)
    : { changes: [], touchedIds: [] }
  if (applySelectionOffsets(offsets, 'NUDGE', equalZResolution.changes, equalZResolution.touchedIds) && previewStage.value) {
    const refreshIds = new Set([...drag.elements.map((item) => item.objectId), ...equalZResolution.touchedIds])
    for (const id of refreshIds) applyEditorPreviewObject(previewStage.value, id)
    reapplyPreviewSnapshotDom()
    updateSelectedOutline()
    saveStatus.value = `Moved ${drag.elements.length} object${drag.elements.length === 1 ? '' : 's'}.`
  }
}

function moveCanvasPan(event: PointerEvent): void {
  if (panPointerId !== event.pointerId || !canvasScroll.value) return
  canvasScroll.value.scrollLeft = panScrollLeft - (event.clientX - panStartX)
  canvasScroll.value.scrollTop = panScrollTop - (event.clientY - panStartY)
}

function endCanvasPan(): void {
  window.removeEventListener('pointermove', moveCanvasPan)
  panPointerId = null
  isPanning.value = false
}

function persistPreviewScroll(event: Event): void {
  scheduleVisiblePreviewSectionSync()
  if (!editorReady.value || editor.isSavingDraft) return
  const element = event.currentTarget as HTMLElement
  const session = editor.draftSnapshot.session
  if (Math.round(element.scrollTop) === Math.round(session.previewScrollTop) && Math.round(element.scrollLeft) === Math.round(session.previewScrollLeft)) return
  editor.setViewport({ previewScrollTop: element.scrollTop, previewScrollLeft: element.scrollLeft }, false)
}

function markSessionChanged(): void {
  if (!editorReady.value) return
  if (!editorHasChanges.value && !editor.hasUnsavedChanges && !['Saving...', 'Conflict', 'Error / Unsaved'].includes(editorSaveStatus.value)) {
    editorSaveStatus.value = 'Unsaved session'
  }
}

function clearSelection(): void {
  if (inlineTextEdit.value) void commitInlineTextEdit()
  if (!editor.selectedObjectId && !editor.selectedObjectIds.length) return
  editor.clearSelection()
  selectedPreviewElement = null
  updateSelectedOutline()
  markSessionChanged()
}

function selectPreviewEntity(event: MouseEvent): void {
  if (selectionBoxMoved) return
  const target = resolvePreviewHitTarget(event)
  const entityId = target?.dataset.editorObjectId
  if (!entityId || !target) {
    clearSelection()
    return
  }
  event.preventDefault()
  if ((event.target as HTMLElement).closest('a')) event.stopPropagation()
  const mode = event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'additive' : 'replace'
  if (inlineTextEdit.value && (mode !== 'replace' || inlineTextEdit.value.entity.id !== entityId)) {
    void commitInlineTextEdit()
  }
  const alreadySelected = mode === 'replace'
    && editor.selectedObjectId === entityId
    && editor.selectedObjectIds.length === 1
  if (!alreadySelected) selectEntity(entityId, target, mode)
  else selectedPreviewElement = target
  if (mode === 'replace') {
    const entity = editorEntities.value.find((candidate) => candidate.id === entityId)
    if (entity?.type === 'Text' && !editor.objectState(entityId).locked) {
      void beginInlineTextEdit(event, { placeCaretAtPoint: true })
    }
  }
}

function handleCanvasScrollClick(event: MouseEvent): void {
  if (selectionBoxMoved || isPanning.value || event.button !== 0) return
  if (canvasScroll.value && event.target === canvasScroll.value) {
    if (event.offsetX > canvasScroll.value.clientWidth || event.offsetY > canvasScroll.value.clientHeight) return
  }
  const target = resolvePreviewHitTarget(event)
  if (!target) clearSelection()
}

function decoratePreviewEntitiesDom(root: HTMLElement): void {
  const semanticIndex = buildSemanticTargetIndex(root)
  const ownership = new Map<HTMLElement, EditorRuntimeObject>()
  for (const object of editorEntities.value) {
    if (SHARED_CERTIFICATE_STYLE_IDS.has(object.id)) {
      for (const element of semanticIndex.get(object.id) ?? []) ownership.set(element, object)
      continue
    }
    const element = pickObjectDomTarget(semanticIndex.get(object.id), object.id, object.type)
    if (element) ownership.set(element, object)
  }
  root.querySelectorAll<HTMLElement>('[data-editor-object-id], [data-editor-entity-id]').forEach((element) => {
    if (ownership.has(element)) return
    delete element.dataset.editorEntityId
    delete element.dataset.editorObjectId
    delete element.dataset.editorObjectType
    delete element.dataset.editorCapabilities
    element.classList.remove('editor-preview-locked', 'editor-preview-hidden')
  })
  for (const [element, object] of ownership) {
    const state = editor.objectState(object.id)
    const capabilities = object.capabilities.join(' ')
    if (element.dataset.editorEntityId !== object.id) element.dataset.editorEntityId = object.id
    if (element.dataset.editorObjectId !== object.id) element.dataset.editorObjectId = object.id
    if (element.dataset.editorObjectType !== object.type) element.dataset.editorObjectType = object.type
    if (element.dataset.editorCapabilities !== capabilities) element.dataset.editorCapabilities = capabilities
    element.classList.toggle('editor-preview-locked', state.locked)
    element.classList.toggle('editor-preview-hidden', state.hidden)
  }
}

function decoratePreviewEntities(): void {
  const root = previewStage.value
  if (!root) return
  decoratePreviewEntitiesDom(root)
  updateSelectedOutline()
}

function preferredPreviewElement(entityId: string): HTMLElement | null {
  const root = previewStage.value
  const object = editorEntities.value.find((candidate) => candidate.id === entityId)
  return root ? resolveObjectDomTarget(root, entityId, object?.type) : null
}

function updateSelectedOutline(): void {
  const root = previewStage.value
  root?.querySelectorAll<HTMLElement>('.editor-preview-selected').forEach((element) => element.classList.remove('editor-preview-selected'))
  root?.querySelectorAll<HTMLElement>('.editor-preview-selected--primary').forEach((element) => element.classList.remove('editor-preview-selected--primary'))
  for (const objectId of editor.selectedObjectIds) {
    if (root && SHARED_CERTIFICATE_STYLE_IDS.has(objectId)) {
      const object = editorEntities.value.find((candidate) => candidate.id === objectId)
      for (const element of resolveObjectDomTargets(root, objectId, object?.type)) element.classList.add('editor-preview-selected')
    } else {
      preferredPreviewElement(objectId)?.classList.add('editor-preview-selected')
    }
  }
  const selected = selectedPreviewElement?.isConnected && selectedPreviewElement.dataset.editorObjectId === editor.selectedObjectId
    ? selectedPreviewElement
    : preferredPreviewElement(editor.selectedObjectId)
  selected?.classList.add('editor-preview-selected', 'editor-preview-selected--primary')
  selectedPreviewElement = selected ?? null
  updateResizeOverlay()
}

function applyEditorPreviewStyles(): void {
  if (previewStage.value) applyEditorPreviewSnapshot(previewStage.value)
  setDesignThemeVariables()
  decoratePreviewEntities()
}

function focusPreviewObject(objectId: string): void {
  void nextTick(() => {
    const element = preferredPreviewElement(objectId)
    element?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
    selectedPreviewElement = element
    updateSelectedOutline()
  })
}

function selectNavigatorObject(objectId: string, focusPreview: boolean, additive = false, range = false): void {
  selectEntity(objectId, undefined, range ? 'range' : additive ? 'additive' : 'replace')
  if (focusPreview) focusPreviewObject(objectId)
}

function setObjectSearch(value: string): void {
  editor.setObjectSearch(value)
}

function setLayerExpanded(layerId: string, expanded: boolean): void {
  editor.setLayerExpanded(layerId, expanded)
  markSessionChanged()
}

function reorderLayerObject(objectId: string, targetObjectId: string): void {
  const source = editor.objects.find((object) => object.id === objectId)
  const target = editor.objects.find((object) => object.id === targetObjectId)
  if (!source || !target || source.section !== target.section || !editor.reorderObject(objectId, targetObjectId)) return
  const layerObjects = editor.objects.filter((object) => object.section === source.section && object.capabilities.includes('position') && !editor.objectState(object.id).locked)
  const instanceChanges = reorderEditorInstanceChanges(editor.draftSnapshot, objectId, targetObjectId)
  const changes = [
    ...instanceChanges,
    ...layerObjects.map((object, index) => ({ propertyPath: responsiveLayoutFieldPath(object.id, 'zIndex', activeBreakpoint.value), nextValue: index }))
  ]
  if (changes.length) {
    editor.setProperties(objectId, changes, { objectIds: layerObjects.map((object) => object.id), interaction: 'layer-reorder' }, instanceChanges.length ? 'REORDER_INSTANCE' : 'REORDER')
    markEditorChanged()
  }
}

function renameLayerObject(objectId: string, name: string): void {
  if (!editor.renameObject(objectId, name)) return
  markEditorChanged()
  saveStatus.value = `Layer renamed to “${name.trim()}”.`
}

function setObjectLocked(objectId: string, locked: boolean): void {
  editor.setObjectState(objectId, { locked })
  markSessionChanged()
  decoratePreviewEntities()
}

function setObjectHidden(objectId: string, hidden: boolean): void {
  editor.setObjectState(objectId, { hidden })
  markSessionChanged()
  decoratePreviewEntities()
}

function copySelectedStyle(): void {
  const object = selectedEntity.value
  if (!object) return
  const copied = new Set<string>()
  const previewEl = typeof window !== 'undefined' ? preferredPreviewElement(object.id) : null
  const entries = registryPanelProperties.value.flatMap((property) => {
    const styleKey = property.metadata.styleKey
    if (!styleKey || !property.metadata.copyable || property.metadata.databaseMapping.kind !== 'snapshot' || copied.has(styleKey)) return []
    const presentation = presentationForProperty(property.metadata, object.type, object.ux)
    const resolvedStyle = presentation.resolvedStyle && previewEl
      ? window.getComputedStyle(previewEl).getPropertyValue(presentation.resolvedStyle)
      : undefined
    const rawValue = resolvedFallbackAdapters.has(presentation.adapter) && resolvedStyle !== undefined
      ? parseInspectorValue(presentation, formatInspectorValue(presentation, readPanelValue(property, false), resolvedStyle) ?? '')
      : readPanelValue(property)
    const value = property.metadata.serializer.serialize(rawValue)
    if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) return []
    copied.add(styleKey)
    return [{ styleKey, capability: property.metadata.capability, value }]
  })
  editor.setStyleClipboard({ sourceObjectId: object.id, sourceObjectType: object.type, entries })
  saveStatus.value = entries.length ? `Copied ${entries.length} compatible style properties.` : 'No copyable styles are available.'
}

function pasteSelectedStyle(): void {
  const object = editor.selectedObject
  const clipboard = editor.styleClipboard
  if (!object || !clipboard || selectedObjectLocked.value) return
  const targetObjects = editor.selectedObjects.filter((target) => !editor.objectState(target.id).locked)
  const changes = targetObjects.flatMap((target) => {
    const properties = resolveProperties(target, editor.draftSnapshot)
    const targetByStyle = new Map<string, PropertyRegistryEntry>()
    for (const property of properties) {
      const styleKey = property.styleKey
      if (styleKey && property.copyable && property.databaseMapping.kind === 'snapshot' && !targetByStyle.has(styleKey)) targetByStyle.set(styleKey, property)
    }
    const values = Object.fromEntries(properties.map((property) => {
      const path = resolvePropertyPath(property, target.id)
      return [property.propertyKey, path ? readSnapshotPath(editor.draftSnapshot, path) : property.defaultValue]
    }))
    return clipboard.entries.flatMap((entry) => {
      const property = targetByStyle.get(entry.styleKey)
      if (!property) return []
      const context: PropertyVisibilityContext = { entity: target, snapshot: editor.draftSnapshot, values }
      if (!isPropertyEnabled(property, context)) return []
      return [{ propertyPath: bindingPath(property, target.id), nextValue: property.serializer.serialize(entry.value) }]
    })
  })
  if (!editor.setProperties(object.id, changes, { sourceObjectId: clipboard.sourceObjectId, objectIds: targetObjects.map((target) => target.id) }, 'PASTE_STYLE')) {
    saveStatus.value = 'No compatible style changes were available.'
    return
  }
  markEditorChanged()
  saveStatus.value = `Pasted ${changes.length} compatible style properties.`
}

function offsetValue(value: EditorValue, delta: number): EditorValue {
  if (typeof value === 'number') return Number((value + delta).toFixed(3))
  if (typeof value === 'string') {
    const match = value.trim().match(/^(-?\d+(?:\.\d+)?)([a-z%]*)$/i)
    if (match) return `${Number((Number(match[1]) + delta).toFixed(3))}${match[2]}`
  }
  return Number(delta.toFixed(3))
}

function applySelectionOffsets(
  offsets: Map<string, { x: number; y: number }>,
  type: EditorCommandType,
  extraChanges: Array<{ propertyPath: string; nextValue: EditorValue }> = [],
  extraObjectIds: string[] = []
): boolean {
  const editableObjects = editor.objects.filter((object) => object.capabilities.includes('position') && !editor.objectState(object.id).locked && offsets.has(object.id))
  const changes = [
    ...editableObjects.flatMap((object) => {
      const offset = offsets.get(object.id) ?? { x: 0, y: 0 }
      const layout = effectiveResponsiveLayout(editor.draftSnapshot, object.id, activeBreakpoint.value)
      return [
        ...(offset.x ? [{ propertyPath: responsiveLayoutFieldPath(object.id, 'x', activeBreakpoint.value), nextValue: offsetValue(layout.x, offset.x) }] : []),
        ...(offset.y ? [{ propertyPath: responsiveLayoutFieldPath(object.id, 'y', activeBreakpoint.value), nextValue: offsetValue(layout.y, offset.y) }] : [])
      ]
    }),
    ...extraChanges
  ]
  const primaryId = editableObjects[0]?.id ?? editor.selectedObjectId
  if (!changes.length || !primaryId) return false
  const applied = editor.setProperties(primaryId, changes, {
    objectIds: [...new Set([...editableObjects.map((object) => object.id), ...extraObjectIds])],
    interaction: type.toLowerCase()
  }, type)
  if (applied) markEditorChanged()
  return applied
}

function nudgeSelection(x: number, y: number): void {
  const targetIds = [...new Set(editor.selectedObjects.map((object) => object.ux?.dragGroupEntityId ?? object.id))]
    .filter((id) => {
      const object = editor.objects.find((candidate) => candidate.id === id)
      return Boolean(object && object.capabilities.includes('position') && !editor.objectState(object.id).locked)
    })
  if (!targetIds.length) return
  const offsets = new Map(targetIds.map((objectId) => [objectId, { x, y }]))
  const scale = previewScale.value || 1
  const projectedRects = new Map<string, DOMRect>()
  for (const id of targetIds) {
    const object = editor.objects.find((candidate) => candidate.id === id)
    const host = object ? layerHostElement(object) : null
    if (!host) continue
    const rect = host.getBoundingClientRect()
    projectedRects.set(id, new DOMRect(rect.x + x * scale, rect.y + y * scale, rect.width, rect.height))
  }
  const equalZ = resolveEqualZOverlapChanges(targetIds, projectedRects)
  if (applySelectionOffsets(offsets, 'NUDGE', equalZ.changes, equalZ.touchedIds)) {
    if (previewStage.value) {
      for (const id of equalZ.touchedIds) applyEditorPreviewObject(previewStage.value, id)
    }
    saveStatus.value = `Moved ${targetIds.length} object${targetIds.length === 1 ? '' : 's'}.`
  }
}

function selectedElementRects(): Array<{ object: EditorObject; element: HTMLElement; rect: DOMRect }> {
  return editor.selectedObjects.flatMap((object) => {
    const element = preferredPreviewElement(object.id)
    if (!element || !element.getClientRects().length) return []
    return [{ object, element, rect: element.getBoundingClientRect() }]
  })
}

function alignSelection(mode: AlignmentMode): void {
  const items = selectedElementRects().filter((item) => item.object.capabilities.includes('position') && !editor.objectState(item.object.id).locked)
  if (items.length < 2) return
  const bounds = {
    left: Math.min(...items.map((item) => item.rect.left)),
    right: Math.max(...items.map((item) => item.rect.right)),
    top: Math.min(...items.map((item) => item.rect.top)),
    bottom: Math.max(...items.map((item) => item.rect.bottom))
  }
  const centerX = (bounds.left + bounds.right) / 2
  const centerY = (bounds.top + bounds.bottom) / 2
  const scale = previewScale.value || 1
  const offsets = new Map<string, { x: number; y: number }>()
  for (const item of items) {
    let x = 0
    let y = 0
    if (mode === 'left') x = bounds.left - item.rect.left
    else if (mode === 'center') x = centerX - (item.rect.left + item.rect.right) / 2
    else if (mode === 'right') x = bounds.right - item.rect.right
    else if (mode === 'top') y = bounds.top - item.rect.top
    else if (mode === 'middle') y = centerY - (item.rect.top + item.rect.bottom) / 2
    else if (mode === 'bottom') y = bounds.bottom - item.rect.bottom
    offsets.set(item.object.id, { x: x / scale, y: y / scale })
  }
  if (applySelectionOffsets(offsets, 'ALIGN')) saveStatus.value = `Aligned ${items.length} objects ${mode}.`
}

function distributeSelection(axis: 'horizontal' | 'vertical', explicitSpacing = false): void {
  const items = selectedElementRects()
    .filter((item) => item.object.capabilities.includes('position') && !editor.objectState(item.object.id).locked)
    .sort((left, right) => axis === 'horizontal' ? left.rect.left - right.rect.left : left.rect.top - right.rect.top)
  if (items.length < 3) return
  const first = items[0]
  const last = items[items.length - 1]
  if (!first || !last) return
  const scale = previewScale.value || 1
  const totalSize = items.reduce((sum, item) => sum + (axis === 'horizontal' ? item.rect.width : item.rect.height), 0)
  const span = axis === 'horizontal' ? last.rect.right - first.rect.left : last.rect.bottom - first.rect.top
  const gap = explicitSpacing ? selectionGap.value * scale : (span - totalSize) / (items.length - 1)
  let cursor = axis === 'horizontal' ? first.rect.left : first.rect.top
  const offsets = new Map<string, { x: number; y: number }>()
  for (const item of items) {
    const current = axis === 'horizontal' ? item.rect.left : item.rect.top
    const delta = (cursor - current) / scale
    offsets.set(item.object.id, axis === 'horizontal' ? { x: delta, y: 0 } : { x: 0, y: delta })
    cursor += (axis === 'horizontal' ? item.rect.width : item.rect.height) + gap
  }
  if (applySelectionOffsets(offsets, 'DISTRIBUTE')) saveStatus.value = `${explicitSpacing ? 'Spaced' : 'Distributed'} ${items.length} objects ${axis === 'horizontal' ? 'horizontally' : 'vertically'}.`
}

function updateSelectionGap(value: string | number): void {
  const normalized = Number(value)
  selectionGap.value = Number.isFinite(normalized) ? Math.max(0, normalized) : 0
}

function uniqueCopyId(sourceId: string, reserved: Set<string>): string {
  const base = `${sourceId}-copy`.slice(0, 116)
  let candidate = `${base}-${Date.now().toString(36)}`
  let suffix = 1
  while (reserved.has(candidate)) candidate = `${base}-${Date.now().toString(36)}-${suffix++}`
  reserved.add(candidate)
  return candidate
}

function selectRegisteredObject(objectId: string, attempt = 0, focusPreview = false): void {
  if (selectObjectRetryTimer !== null) {
    window.clearTimeout(selectObjectRetryTimer)
    selectObjectRetryTimer = null
  }
  const object = editorEntities.value.find((candidate) => candidate.id === objectId)
  if (object) {
    setSelection(object)
    if (focusPreview) focusPreviewObject(objectId)
    return
  }
  if (attempt < 40) selectObjectRetryTimer = window.setTimeout(() => selectRegisteredObject(objectId, attempt + 1, focusPreview), 25)
}

function selectAfterObjectRemoval(removedIds: string[], attempt = 0): void {
  const validIds = new Set([
    ...editor.draftSnapshot.entities.map((entity) => entity.entityId),
    ...editor.draftSnapshot.instances.map((instance) => instance.instanceId)
  ])
  const next = editorEntities.value.find((object) => !removedIds.includes(object.id) && validIds.has(object.id))
  if (next) {
    setSelection(next)
    return
  }
  if (attempt < 40) setTimeout(() => selectAfterObjectRemoval(removedIds, attempt + 1), 25)
}

async function duplicateSelectedObjects(): Promise<void> {
  saveStatus.value = 'Duplicating selected objects...'
  const sources = selectedRuntimeObjects.value.filter((object) => {
    if (editor.objectState(object.id).locked || object.ux?.excludedProperties?.includes('media.duplicateReference')) return false
    if (object.ux?.collectionPath || object.kind === 'decoration') return true
    return object.type === 'Image'
      && Boolean(object.photoAreaId)
      && editor.draftSnapshot.media.assignments.some((assignment) => assignment.entityId === object.photoAreaId)
  })
  if (!sources.length || !editor.selectedObjectId) {
    saveStatus.value = 'Duplicate is available for media instances, decorative elements, and repeatable objects.'
    return
  }
  const imageInputs = sources.flatMap<DuplicateImageInstanceInput>((object) => {
    if (object.type !== 'Image' || !object.photoAreaId) return []
    const fallbackLayout = imageObjectLayout(object, false)
    return fallbackLayout ? [{
      sourceObjectId: object.id,
      sourceAssignmentEntityId: object.photoAreaId,
      sourceSection: object.section,
      sourceLabel: object.label,
      fallbackLayout
    }] : []
  })
  const decorationSourceIds = sources.filter((object) => object.kind === 'decoration').map((object) => object.id)
  let instanceDuplicates: ReturnType<typeof duplicateImageInstancesChanges>
  const decorationDuplicateIds: string[] = []
  const decorationChangesMap = new Map<string, EditorValue>()
  try {
    instanceDuplicates = duplicateImageInstancesChanges(editor.draftSnapshot, imageInputs)
    if (decorationSourceIds.length) {
      const working = cloneEditorData(editor.draftSnapshot)
      const applyLocal = (path: string, val: EditorValue) => {
        const parts = path.split('.')
        let parent = working as unknown as Record<string, unknown>
        for (const part of parts.slice(0, -1)) {
          if (!parent[part] || typeof parent[part] !== 'object' || Array.isArray(parent[part])) parent[part] = {}
          parent = parent[part] as Record<string, unknown>
        }
        const leaf = parts.at(-1)
        if (!leaf) return
        if (val === undefined) delete parent[leaf]
        else parent[leaf] = cloneEditorData(val)
      }
      for (const ch of instanceDuplicates.changes) applyLocal(ch.propertyPath, ch.nextValue)
      for (const sourceId of decorationSourceIds) {
        const dup = duplicateDecorationInstanceChanges(working, sourceId, 24)
        if (!dup) continue
        decorationDuplicateIds.push(dup.instance.instanceId)
        for (const ch of dup.changes) {
          applyLocal(ch.propertyPath, ch.nextValue)
          decorationChangesMap.set(ch.propertyPath, cloneEditorData(ch.nextValue))
        }
      }
    }
  } catch (error) {
    saveStatus.value = error instanceof Error ? error.message : 'The selected object could not be duplicated.'
    return
  }
  const reserved = new Set(editor.objects.map((object) => object.id))
  const pairs: Array<{ sourceId: string; duplicateId: string }> = []
  const mergedInstanceChanges = new Map<string, EditorValue>()
  for (const ch of instanceDuplicates.changes) mergedInstanceChanges.set(ch.propertyPath, ch.nextValue)
  for (const [path, val] of decorationChangesMap) mergedInstanceChanges.set(path, val)
  const changes: Array<{ propertyPath: string; nextValue: EditorValue }> = [...mergedInstanceChanges].map(([propertyPath, nextValue]) => ({ propertyPath, nextValue }))
  const byPath = new Map<string, EditorObject[]>()
  for (const source of sources.filter((object) => object.type !== 'Image' && object.kind !== 'decoration')) {
    const path = source.ux?.collectionPath
    if (path) byPath.set(path, [...(byPath.get(path) ?? []), source])
  }
  for (const [path, objects] of byPath) {
    const current = readSnapshotPath(editor.draftSnapshot, path)
    if (!Array.isArray(current)) continue
    const sourceItems = cloneEditorData(current) as Array<Record<string, unknown>>
    const next = cloneEditorData(sourceItems)
    for (const object of objects) {
      const source = sourceItems.find((item) => item && typeof item === 'object' && item.id === object.id)
      if (!source || typeof source !== 'object') continue
      const duplicate = cloneEditorData(source) as Record<string, unknown>
      const duplicateId = uniqueCopyId(object.id, reserved)
      duplicate.id = duplicateId
      if (typeof duplicate.order === 'number') duplicate.order = next.length
      next.push(duplicate)
      pairs.push({ sourceId: object.id, duplicateId })
    }
    changes.push({ propertyPath: path, nextValue: next as unknown as EditorValue })
  }
  for (const domain of ['typography', 'layout', 'backgrounds', 'buttons', 'animations'] as const) {
    for (const pair of pairs) {
      const value = editor.draftSnapshot[domain][pair.sourceId]
      if (value !== undefined) changes.push({ propertyPath: `${domain}.${pair.duplicateId}`, nextValue: cloneEditorData(value) as unknown as EditorValue })
    }
  }
  for (const pair of pairs) changes.push(...cloneResponsiveObjectChanges(editor.draftSnapshot, pair.sourceId, pair.duplicateId))
  const duplicateIds = [...instanceDuplicates.instances.map((instance) => instance.instanceId), ...decorationDuplicateIds, ...pairs.map((pair) => pair.duplicateId)]
  const hasInstanceDuplicates = instanceDuplicates.instances.length > 0 || decorationDuplicateIds.length > 0
  if (!duplicateIds.length || !editor.setProperties(editor.selectedObjectId, changes, {
    objectIds: [...sources.map((object) => object.id), ...duplicateIds],
    duplicatedObjectIds: duplicateIds,
    interaction: hasInstanceDuplicates ? 'duplicate-instance' : 'duplicate-object'
  }, hasInstanceDuplicates ? 'DUPLICATE_INSTANCE' : 'DUPLICATE_OBJECT')) {
    saveStatus.value = 'No metadata-declared object could be duplicated.'
    return
  }
  markEditorChanged()
  site.hydrateEditorPreviewPaths({
    content: toRaw(editor.draftSnapshot.content),
    visual: toRaw(editor.draftSnapshot.visual),
    behavior: toRaw(editor.draftSnapshot.behavior)
  }, [...byPath.keys()])
  await nextTick()
  editor.registerObjects(editorEntities.value)
  reconcileEditorInstances(duplicateIds)
  const duplicateId = duplicateIds[0]
  if (duplicateId) selectRegisteredObject(duplicateId)
  saveStatus.value = `Duplicated ${duplicateIds.length} object${duplicateIds.length === 1 ? '' : 's'}.`
}

async function deleteSelectedObjects(): Promise<void> {
  const sources = selectedRuntimeObjects.value.filter((object) => !editor.objectState(object.id).locked && !object.ux?.disableDelete)
  if (!sources.length || !editor.selectedObjectId) return
  const dynamicSources = sources.filter((object) => object.ux?.dynamicInstance)
  const dynamicDeleteIds = dynamicSources.map((object) => object.id)
  if (dynamicDeleteIds.length) {
    const onlyDecorations = dynamicSources.every((object) => object.kind === 'decoration')
    const accepted = await productFeedback.confirm({
      title: onlyDecorations
        ? `Delete ${dynamicDeleteIds.length === 1 ? 'this element' : 'these elements'}?`
        : `Delete ${dynamicDeleteIds.length === 1 ? 'this image' : 'these images'}?`,
      message: onlyDecorations
        ? 'The decorative element will be removed from this section. You can undo with Ctrl+Z or re-add it anytime from Elements.'
        : 'Only the page instance will be deleted. Media Library assets remain available.',
      confirmLabel: onlyDecorations
        ? (dynamicDeleteIds.length === 1 ? 'Delete Element' : 'Delete Elements')
        : (dynamicDeleteIds.length === 1 ? 'Delete Image' : 'Delete Images'),
      cancelLabel: 'Cancel',
      tone: 'danger'
    })
    if (!accepted) return
  }
  const hardDeleteIds = new Set(sources.filter((object) => object.ux?.collectionPath || object.ux?.dynamicInstance).map((object) => object.id))
  const changes: Array<{ propertyPath: string; nextValue: EditorValue }> = []
  const paths = [...new Set(sources.map((object) => object.ux?.collectionPath).filter((path): path is string => Boolean(path)))]
  for (const path of paths) {
    const current = readSnapshotPath(editor.draftSnapshot, path)
    if (Array.isArray(current)) changes.push({
      propertyPath: path,
      nextValue: cloneEditorData(current).filter((item) => !(item && typeof item === 'object' && hardDeleteIds.has(String((item as Record<string, unknown>).id)))) as unknown as EditorValue
    })
  }
  for (const source of sources.filter((object) => !hardDeleteIds.has(object.id))) {
    changes.push(
      ...removeResponsiveObjectChanges(editor.draftSnapshot, source.id),
      { propertyPath: `layout.${source.id}.display`, nextValue: 'none' },
      { propertyPath: `session.objectStates.${source.id}`, nextValue: undefined }
    )
  }
  if (hardDeleteIds.size) {
    const fixedHardDeleteIds = new Set([...hardDeleteIds].filter((objectId) => !isDynamicInstance(editor.draftSnapshot, objectId)))
    if (fixedHardDeleteIds.size) {
      changes.push({ propertyPath: 'entities', nextValue: cloneEditorData(editor.draftSnapshot.entities).filter((entity) => !fixedHardDeleteIds.has(entity.entityId)) as unknown as EditorValue })
      for (const domain of ['typography', 'layout', 'backgrounds', 'buttons', 'animations'] as const) {
        const record = cloneEditorData(editor.draftSnapshot[domain]) as Record<string, EditorValue>
        for (const objectId of fixedHardDeleteIds) delete record[objectId]
        changes.push({ propertyPath: domain, nextValue: record })
      }
      for (const objectId of fixedHardDeleteIds) changes.push(...removeResponsiveObjectChanges(editor.draftSnapshot, objectId))
    }
    changes.push(...deleteEditorInstancesChanges(editor.draftSnapshot, dynamicDeleteIds))
  }
  const removedIds = sources.map((object) => object.id)
  if (!editor.setProperties(editor.selectedObjectId, changes, { objectIds: removedIds }, dynamicDeleteIds.length ? 'DELETE_INSTANCE' : 'DELETE_OBJECT')) return
  markEditorChanged()
  if (paths.length) site.hydrateEditorPreviewPaths({
    content: toRaw(editor.draftSnapshot.content),
    visual: toRaw(editor.draftSnapshot.visual),
    behavior: toRaw(editor.draftSnapshot.behavior)
  }, paths)
  selectAfterObjectRemoval(removedIds)
  saveStatus.value = `Deleted ${sources.length} object${sources.length === 1 ? '' : 's'}${hardDeleteIds.size < sources.length ? ' (fixed template objects use reversible display removal)' : ''}.`
}

const Z_INDEX_MIN = -10000
const Z_INDEX_MAX = 10000

interface SectionLayerItem {
  object: EditorObject
  host: HTMLElement | null
  rect: DOMRect | null
  z: number
  positioned: boolean
  locked: boolean
}

function clampZIndex(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(Z_INDEX_MIN, Math.min(Z_INDEX_MAX, Math.trunc(value)))
}

function layerHostElement(object: EditorObject): HTMLElement | null {
  const root = previewStage.value
  const element = root ? resolveObjectDomTarget(root, object.id, object.type) : null
  if (!element) return null
  return element.parentElement?.classList.contains('profile-image-wrapper') ? element.parentElement : element
}

function rectsOverlap(a: DOMRect | null, b: DOMRect | null): boolean {
  if (!a || !b || a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false
  return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
    && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
}

function isNestedDomPair(a: HTMLElement | null, b: HTMLElement | null): boolean {
  return Boolean(a && b && (a.contains(b) || b.contains(a)))
}

function compareLayerItems(a: SectionLayerItem, b: SectionLayerItem): number {
  if (a.z !== b.z) return a.z - b.z
  if (a.z === 0 && a.positioned !== b.positioned) return a.positioned ? 1 : -1
  if (!a.host || !b.host || a.host === b.host) return 0
  const rel = a.host.compareDocumentPosition(b.host)
  if (rel & Node.DOCUMENT_POSITION_FOLLOWING) return -1
  if (rel & Node.DOCUMENT_POSITION_PRECEDING) return 1
  return 0
}

function effectiveDomZIndex(object: EditorObject): number {
  const saved = effectiveResponsiveLayout(editor.draftSnapshot, object.id, activeBreakpoint.value).zIndex
  if (typeof saved === 'number' && Number.isFinite(saved)) return clampZIndex(saved)
  const host = layerHostElement(object)
  if (!host) return 0
  const parsed = Number.parseInt(window.getComputedStyle(host).zIndex, 10)
  if (Number.isFinite(parsed)) return clampZIndex(parsed)
  // Resolve stacking-context z-index from positioned section wrappers (e.g. .college-content, .exp-stage).
  for (let parent = host.parentElement; parent && !parent.hasAttribute('data-editor-section-id'); parent = parent.parentElement) {
    const parentStyle = window.getComputedStyle(parent)
    if (parentStyle.position === 'static') continue
    const parentZ = Number.parseInt(parentStyle.zIndex, 10)
    if (Number.isFinite(parentZ)) return clampZIndex(parentZ)
  }
  return 0
}

function sectionLayerItems(
  sectionId: string,
  rectOverrides?: ReadonlyMap<string, DOMRect>
): SectionLayerItem[] {
  const candidates = editor.objects
    .filter((object) => (
      normalizeEditorSectionId(object.section) === sectionId
      && object.type !== 'Background'
      && !editor.objectState(object.id).hidden
    ))
    .map((object) => {
      const host = layerHostElement(object)
      const rect = rectOverrides?.get(object.id) ?? (host ? host.getBoundingClientRect() : null)
      return {
        object,
        host,
        rect,
        z: effectiveDomZIndex(object),
        positioned: host ? window.getComputedStyle(host).position !== 'static' : false,
        // Fixed non-positionable hosts (e.g. locked Certificate cards) act as immovable layer obstacles.
        locked: Boolean(editor.objectState(object.id).locked) || !object.capabilities.includes('position')
      }
    })
    .filter((item) => Boolean(item.host))
  return candidates.filter((item) => !candidates.some((other) => other.host !== item.host && other.host!.contains(item.host!)))
}

function sectionZIndexBounds(sectionId: string, excludeIds?: ReadonlySet<string>): { min: number; max: number } {
  const siblings = editor.objects.filter((object) => (
    normalizeEditorSectionId(object.section) === sectionId
    && object.type !== 'Background'
    && !excludeIds?.has(object.id)
  ))
  const values = siblings.map((object) => effectiveDomZIndex(object))
  return {
    min: values.length ? Math.min(...values) : 0,
    max: values.length ? Math.max(0, ...values) : 0
  }
}

function tryRippleUpward(ordered: SectionLayerItem[], startIndex: number, count: number, anchorZ: number): number[] | null {
  if (anchorZ < Z_INDEX_MIN || anchorZ + count - 1 > Z_INDEX_MAX) return null
  const values = ordered.map((item) => item.z)
  for (let offset = 0; offset < count; offset += 1) values[startIndex + offset] = anchorZ + offset
  for (let index = startIndex + count; index < ordered.length; index += 1) {
    const minAllowed = values[index - 1]! + 1
    if (values[index]! >= minAllowed) break
    if (ordered[index]!.locked || minAllowed > Z_INDEX_MAX) return null
    values[index] = minAllowed
  }
  return values
}

function tryRippleDownward(ordered: SectionLayerItem[], startIndex: number, count: number, topZ: number): number[] | null {
  const bottomZ = topZ - count + 1
  if (topZ > Z_INDEX_MAX || bottomZ < Z_INDEX_MIN) return null
  const values = ordered.map((item) => item.z)
  for (let offset = 0; offset < count; offset += 1) values[startIndex + offset] = bottomZ + offset
  for (let index = startIndex - 1; index >= 0; index -= 1) {
    const maxAllowed = values[index + 1]! - 1
    if (values[index]! <= maxAllowed) break
    if (ordered[index]!.locked || maxAllowed < Z_INDEX_MIN) return null
    values[index] = maxAllowed
  }
  return values
}

function resolveEqualZOverlapChanges(
  movedIds: string[],
  finalRects: ReadonlyMap<string, DOMRect>
): { changes: Array<{ propertyPath: string; nextValue: EditorValue }>; touchedIds: string[] } {
  const movedSet = new Set(movedIds)
  const sections = new Set(
    movedIds
      .map((id) => editor.objects.find((candidate) => candidate.id === id))
      .filter((object): object is EditorObject => Boolean(object))
      .map((object) => normalizeEditorSectionId(object.section))
  )
  const nextById = new Map<string, number>()

  for (const sectionId of sections) {
    const items = sectionLayerItems(sectionId, finalRects)
    const movedItems = items.filter((item) => movedSet.has(item.object.id) && !item.locked).sort(compareLayerItems)
    const stationaryItems = items.filter((item) => !movedSet.has(item.object.id))
    if (!movedItems.length || !stationaryItems.length) continue

    const readZ = (item: SectionLayerItem) => nextById.get(item.object.id) ?? item.z
    const byZGroup = new Map<number, SectionLayerItem[]>()
    for (const item of movedItems) {
      const z = readZ(item)
      const list = byZGroup.get(z) ?? []
      list.push(item)
      byZGroup.set(z, list)
    }

    for (const [groupZ, groupMoved] of byZGroup) {
      const overlappingStationary = stationaryItems.filter((s) => (
        groupMoved.some((m) => !isNestedDomPair(m.host, s.host) && rectsOverlap(m.rect, s.rect))
      ))
      const tiedStationary = overlappingStationary.filter((s) => readZ(s) === groupZ)
      if (!tiedStationary.length) continue

      const lower = overlappingStationary.filter((s) => readZ(s) < groupZ).sort(compareLayerItems)
      const higher = overlappingStationary.filter((s) => readZ(s) > groupZ).sort(compareLayerItems)
      const ordered = [...lower, ...tiedStationary.sort(compareLayerItems), ...groupMoved, ...higher]
        .map((item) => ({ ...item, z: readZ(item) }))
      const startIndex = lower.length + tiedStationary.length
      const resolved = tryRippleUpward(ordered, startIndex, groupMoved.length, groupZ + 1)
        ?? tryRippleDownward(ordered, startIndex, groupMoved.length, Math.min(Z_INDEX_MAX, groupZ))

      if (resolved) {
        ordered.forEach((item, index) => {
          const next = clampZIndex(resolved[index]!)
          if (next !== item.z && !item.locked) nextById.set(item.object.id, next)
        })
      }
    }
  }

  const changes: Array<{ propertyPath: string; nextValue: EditorValue }> = []
  const touchedIds: string[] = []
  for (const [id, nextZ] of nextById) {
    changes.push({ propertyPath: responsiveLayoutFieldPath(id, 'zIndex', activeBreakpoint.value), nextValue: nextZ })
    touchedIds.push(id)
  }
  return { changes, touchedIds }
}

function moveSelectionLayer(direction: 'front' | 'back'): void {
  const editable = editor.selectedObjects.filter((object) => object.capabilities.includes('position') && !editor.objectState(object.id).locked)
  if (!editable.length || !editor.selectedObjectId) return
  const selectedSet = new Set(editable.map((object) => object.id))
  const sectionId = normalizeEditorSectionId(editable[0]!.section)
  const allItems = sectionLayerItems(sectionId)
  const selectedItems = allItems.filter((item) => selectedSet.has(item.object.id)).sort(compareLayerItems)
  if (!selectedItems.length) return

  const overlappingSiblings = allItems.filter((item) => (
    !selectedSet.has(item.object.id)
    && selectedItems.some((sel) => !isNestedDomPair(sel.host, item.host) && rectsOverlap(sel.rect, item.rect))
  ))
  const pool = (overlappingSiblings.length ? [...selectedItems, ...overlappingSiblings] : allItems).sort(compareLayerItems)
  const count = selectedItems.length
  let changes: Array<{ propertyPath: string; nextValue: EditorValue }> = []
  const touchedIds = new Set(editable.map((object) => object.id))

  if (direction === 'back') {
    const firstIdx = pool.findIndex((item) => selectedSet.has(item.object.id))
    if (firstIdx <= 0) {
      saveStatus.value = 'Already at back.'
      contextMenu.value.open = false
      return
    }
    let neighborIdx = firstIdx - 1
    if (pool.some((item) => item.z === pool[neighborIdx]!.z && item.locked)) {
      while (neighborIdx > 0 && pool[neighborIdx - 1]!.z === pool[neighborIdx]!.z) neighborIdx -= 1
    }
    const neighbor = pool[neighborIdx]!
    const beyond = pool[neighborIdx - 1]
    const fastBottom = neighbor.z - count
    if (fastBottom >= Z_INDEX_MIN && (!beyond || fastBottom > beyond.z)) {
      changes = selectedItems.map((item, offset) => ({
        propertyPath: responsiveLayoutFieldPath(item.object.id, 'zIndex', activeBreakpoint.value),
        nextValue: clampZIndex(fastBottom + offset)
      }))
    } else {
      const rest = pool.filter((item) => !selectedSet.has(item.object.id))
      const neighborRestIdx = rest.findIndex((item) => item.object.id === neighbor.object.id)
      const reordered = [...rest.slice(0, neighborRestIdx), ...selectedItems, ...rest.slice(neighborRestIdx)]
      const anchorZ = beyond ? beyond.z + 1 : Math.max(Z_INDEX_MIN, neighbor.z - count)
      const resolved = tryRippleDownward(reordered, neighborRestIdx, count, neighbor.z - 1)
        ?? tryRippleUpward(reordered, neighborRestIdx, count, anchorZ)
      if (resolved) {
        changes = reordered.flatMap((item, index) => {
          if (resolved[index]! === item.z || item.locked) return []
          touchedIds.add(item.object.id)
          return [{ propertyPath: responsiveLayoutFieldPath(item.object.id, 'zIndex', activeBreakpoint.value), nextValue: clampZIndex(resolved[index]!) }]
        })
      }
    }
  } else {
    let lastIdx = -1
    for (let index = pool.length - 1; index >= 0; index -= 1) {
      if (selectedSet.has(pool[index]!.object.id)) { lastIdx = index; break }
    }
    if (lastIdx < 0 || lastIdx >= pool.length - 1) {
      saveStatus.value = 'Already at front.'
      contextMenu.value.open = false
      return
    }
    let neighborIdx = lastIdx + 1
    if (pool.some((item) => item.z === pool[neighborIdx]!.z && item.locked)) {
      while (neighborIdx < pool.length - 1 && pool[neighborIdx + 1]!.z === pool[neighborIdx]!.z) neighborIdx += 1
    }
    const neighbor = pool[neighborIdx]!
    const beyond = pool[neighborIdx + 1]
    const fastTop = neighbor.z + count
    if (fastTop <= Z_INDEX_MAX && (!beyond || fastTop < beyond.z)) {
      changes = selectedItems.map((item, offset) => ({
        propertyPath: responsiveLayoutFieldPath(item.object.id, 'zIndex', activeBreakpoint.value),
        nextValue: clampZIndex(neighbor.z + 1 + offset)
      }))
    } else {
      const rest = pool.filter((item) => !selectedSet.has(item.object.id))
      const neighborRestIdx = rest.findIndex((item) => item.object.id === neighbor.object.id)
      const insertIdx = neighborRestIdx + 1
      const reordered = [...rest.slice(0, insertIdx), ...selectedItems, ...rest.slice(insertIdx)]
      const resolved = tryRippleUpward(reordered, insertIdx, count, neighbor.z + 1)
        ?? tryRippleDownward(reordered, insertIdx, count, beyond ? beyond.z - 1 : Z_INDEX_MAX)
      if (resolved) {
        changes = reordered.flatMap((item, index) => {
          if (resolved[index]! === item.z || item.locked) return []
          touchedIds.add(item.object.id)
          return [{ propertyPath: responsiveLayoutFieldPath(item.object.id, 'zIndex', activeBreakpoint.value), nextValue: clampZIndex(resolved[index]!) }]
        })
      }
    }
  }

  if (changes.length && editor.setProperties(editor.selectedObjectId, changes, { objectIds: [...touchedIds], interaction: direction }, 'REORDER')) {
    markEditorChanged()
    saveStatus.value = direction === 'front' ? 'Moved forward one layer.' : 'Moved back one layer.'
  } else {
    saveStatus.value = direction === 'front' ? 'Already at front.' : 'Already at back.'
  }
  contextMenu.value.open = false
}

function openPreviewContextMenu(event: MouseEvent): void {
  const target = resolvePreviewHitTarget(event)
  const entityId = target?.dataset.editorObjectId
  if (entityId && !editor.selectedObjectIds.includes(entityId)) selectEntity(entityId, target)
  const bounds = canvasContainer.value?.getBoundingClientRect()
  if (!bounds) return
  contextMenu.value = { open: true, x: event.clientX - bounds.left, y: event.clientY - bounds.top }
}

function closeContextMenuOnOutside(event: PointerEvent): void {
  if (contextMenu.value.open && !(event.target as HTMLElement | null)?.closest('.editor-context-menu')) contextMenu.value.open = false
}

function editableTextTarget(target: HTMLElement, boundary: HTMLElement): HTMLElement | null {
  const explicit = boundary.querySelector<HTMLElement>('[data-inline-editable-text]')
  if (explicit) return explicit
  if (!['IMG', 'SVG', 'PATH', 'INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) && !target.querySelector('svg') && target.textContent?.trim()) return target
  return boundary.querySelector<HTMLElement>('h1,h2,h3,h4,h5,h6,p,a,button,span')
}

function placeInlineCaret(element: HTMLElement, event: MouseEvent, selectAll: boolean): void {
  const selection = window.getSelection()
  if (!selection) return
  if (!selectAll) {
    const caretDoc = document as Document & {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
      caretRangeFromPoint?: (x: number, y: number) => Range | null
    }
    let pointRange: Range | null = null
    if (event.clientX || event.clientY) {
      if (typeof caretDoc.caretPositionFromPoint === 'function') {
        const pos = caretDoc.caretPositionFromPoint(event.clientX, event.clientY)
        if (pos && element.contains(pos.offsetNode)) {
          pointRange = document.createRange()
          pointRange.setStart(pos.offsetNode, pos.offset)
          pointRange.collapse(true)
        }
      } else if (typeof caretDoc.caretRangeFromPoint === 'function') {
        const candidate = caretDoc.caretRangeFromPoint(event.clientX, event.clientY)
        if (candidate && element.contains(candidate.startContainer)) {
          candidate.collapse(true)
          pointRange = candidate
        }
      }
    }
    if (!pointRange) {
      pointRange = document.createRange()
      pointRange.selectNodeContents(element)
      pointRange.collapse(false)
    }
    selection.removeAllRanges()
    selection.addRange(pointRange)
    return
  }
  const range = document.createRange()
  range.selectNodeContents(element)
  selection.removeAllRanges()
  selection.addRange(range)
}

function parseObjectPositionPercent(raw: string): [number, number] {
  const tokens = raw.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const parseToken = (token: string | undefined, fallback: number): number => {
    if (!token || token === 'center') return 50
    if (token === 'left' || token === 'top') return 0
    if (token === 'right' || token === 'bottom') return 100
    const pct = token.match(/^(-?\d+(?:\.\d+)?)%$/)
    if (pct) return Math.min(100, Math.max(0, Number(pct[1])))
    return fallback
  }
  if (tokens.length === 1 && (tokens[0] === 'top' || tokens[0] === 'bottom')) {
    return [50, parseToken(tokens[0], 50)]
  }
  return [parseToken(tokens[0], 50), parseToken(tokens[1], 50)]
}

function resolvePanTargetMedia(boundary: HTMLElement): { mediaEl: HTMLImageElement | HTMLVideoElement; naturalWidth: number; naturalHeight: number } | null {
  const video = boundary.matches('video')
    ? boundary as HTMLVideoElement
    : boundary.querySelector<HTMLVideoElement>('video.video-media-el, video')
  if (video && (video.dataset.rawSrc || video.currentSrc || video.src)) {
    const nw = video.videoWidth || Number(video.dataset.naturalWidth) || 0
    const nh = video.videoHeight || Number(video.dataset.naturalHeight) || 0
    return { mediaEl: video, naturalWidth: nw, naturalHeight: nh }
  }
  const img = boundary.matches('img')
    ? boundary as HTMLImageElement
    : boundary.querySelector<HTMLImageElement>('img.photo-area-image, img')
  if (img && img.getAttribute('src')) {
    return { mediaEl: img, naturalWidth: img.naturalWidth || 0, naturalHeight: img.naturalHeight || 0 }
  }
  return null
}

function handlePreviewDoubleClick(event: MouseEvent): void {
  const target = resolvePreviewHitTarget(event) ?? (event.target as HTMLElement).closest<HTMLElement>('[data-editor-object-id]')
  const entityId = target?.dataset.editorObjectId
  const entity = entityId ? editorEntities.value.find((candidate) => candidate.id === entityId) : undefined
  if (target && entity && !editor.objectState(entity.id).locked) {
    const photoArea = photoAreaForEntity(entity)
    const assignment = photoArea
      ? editor.draftSnapshot.media.assignments.find((candidate) => candidate.entityId === photoArea.id)
      : undefined
    const resolved = photoArea && assignment ? resolvePanTargetMedia(target) : null
    if (photoArea && resolved) {
      event.preventDefault()
      event.stopPropagation()
      void beginMediaPanEdit(entity, photoArea, target, resolved.mediaEl, resolved.naturalWidth, resolved.naturalHeight)
      return
    }
  }
  void beginInlineTextEdit(event)
}

async function beginMediaPanEdit(
  entity: EditorRuntimeObject,
  photoArea: { id: string; objectPosition: string },
  element: HTMLElement,
  mediaEl: HTMLImageElement | HTMLVideoElement,
  naturalWidth: number,
  naturalHeight: number
): Promise<void> {
  if (inlineTextEdit.value) await commitInlineTextEdit()
  if (mediaPanEdit.value) await commitMediaPanEdit()
  if (editor.selectedObjectId !== entity.id) selectEntity(entity.id, element)
  const cs = getComputedStyle(mediaEl)
  const rawFit = cs.objectFit
  const objectFit: 'cover' | 'contain' | 'scale-down' =
    rawFit === 'contain' || rawFit === 'scale-down' ? rawFit : 'cover'
  const originalObjectPosition = photoArea.objectPosition || cs.objectPosition || '50% 50%'
  const [startPosX, startPosY] = parseObjectPositionPercent(originalObjectPosition)
  element.classList.add('editor-media-pan-active')
  mediaPanEdit.value = {
    objectId: entity.id,
    photoAreaId: photoArea.id,
    element,
    mediaEl,
    naturalWidth,
    naturalHeight,
    objectFit,
    angleRad: (elementVisualAngleDeg(element) * Math.PI) / 180,
    startPosX,
    startPosY,
    currentPosX: startPosX,
    currentPosY: startPosY,
    originalObjectPosition
  }
  updateResizeOverlay()
}

function beginMediaPanDrag(event: PointerEvent): void {
  const pan = mediaPanEdit.value
  if (!pan) return
  event.preventDefault()
  event.stopPropagation()
  pan.startPosX = pan.currentPosX
  pan.startPosY = pan.currentPosY
  mediaPanDrag = { pointerId: event.pointerId, startClientX: event.clientX, startClientY: event.clientY }
  mediaPanDragging.value = true
  pan.element.classList.add('is-panning')
  window.addEventListener('pointermove', moveMediaPanDrag)
  window.addEventListener('pointerup', endMediaPanDrag, { once: true })
  window.addEventListener('pointercancel', endMediaPanDrag, { once: true })
}

function moveMediaPanDrag(event: PointerEvent): void {
  const pan = mediaPanEdit.value
  const drag = mediaPanDrag
  if (!pan || !drag || drag.pointerId !== event.pointerId) return
  event.preventDefault()
  const scale = previewScale.value || 1
  const dxStage = (event.clientX - drag.startClientX) / scale
  const dyStage = (event.clientY - drag.startClientY) / scale
  const boxW = pan.mediaEl.clientWidth || pan.element.clientWidth || 1
  const boxH = pan.mediaEl.clientHeight || pan.element.clientHeight || 1
  const natW = pan.naturalWidth || (pan.mediaEl instanceof HTMLVideoElement ? pan.mediaEl.videoWidth : pan.mediaEl.naturalWidth)
  const natH = pan.naturalHeight || (pan.mediaEl instanceof HTMLVideoElement ? pan.mediaEl.videoHeight : pan.mediaEl.naturalHeight)
  if (!natW || !natH) return
  const cosA = Math.cos(pan.angleRad)
  const sinA = Math.sin(pan.angleRad)
  const dxLocal = dxStage * cosA + dyStage * sinA
  const dyLocal = -dxStage * sinA + dyStage * cosA
  let fitScale = Math.max(boxW / natW, boxH / natH)
  if (pan.objectFit === 'contain') fitScale = Math.min(boxW / natW, boxH / natH)
  else if (pan.objectFit === 'scale-down') fitScale = Math.min(1, boxW / natW, boxH / natH)
  const slackX = boxW - natW * fitScale
  const slackY = boxH - natH * fitScale
  const nextX = Math.abs(slackX) >= 1
    ? Math.min(100, Math.max(0, Number((pan.startPosX + (dxLocal / slackX) * 100).toFixed(1))))
    : pan.startPosX
  const nextY = Math.abs(slackY) >= 1
    ? Math.min(100, Math.max(0, Number((pan.startPosY + (dyLocal / slackY) * 100).toFixed(1))))
    : pan.startPosY
  pan.currentPosX = nextX
  pan.currentPosY = nextY
  pan.mediaEl.style.objectPosition = `${nextX}% ${nextY}%`
}

function endMediaPanDrag(): void {
  window.removeEventListener('pointermove', moveMediaPanDrag)
  window.removeEventListener('pointerup', endMediaPanDrag)
  window.removeEventListener('pointercancel', endMediaPanDrag)
  mediaPanDrag = null
  mediaPanDragging.value = false
  mediaPanEdit.value?.element.classList.remove('is-panning')
}

function finishMediaPanElement(pan: MediaPanEditState): void {
  endMediaPanDrag()
  pan.element.classList.remove('editor-media-pan-active', 'is-panning')
  mediaPanEdit.value = null
  mediaPanOverlayBox.value = null
  updateResizeOverlay()
}

function resetMediaPanEdit(): void {
  const pan = mediaPanEdit.value
  if (!pan) return
  pan.startPosX = 50
  pan.startPosY = 50
  pan.currentPosX = 50
  pan.currentPosY = 50
  pan.mediaEl.style.objectPosition = '50% 50%'
}

async function commitMediaPanEdit(): Promise<void> {
  const pan = mediaPanEdit.value
  if (!pan) return
  const nextPos = `${pan.currentPosX}% ${pan.currentPosY}%`
  finishMediaPanElement(pan)
  if (nextPos !== pan.originalObjectPosition) {
    await setMediaCrop(nextPos, 'SET_PROPERTY', pan.objectId)
  }
}

function cancelMediaPanEdit(): void {
  const pan = mediaPanEdit.value
  if (!pan) return
  pan.mediaEl.style.objectPosition = pan.originalObjectPosition
  finishMediaPanElement(pan)
}

async function beginInlineTextEdit(event: MouseEvent, options: { placeCaretAtPoint?: boolean } = {}): Promise<void> {
  const boundary = (event.target as HTMLElement).closest<HTMLElement>('[data-editor-object-id]')
  const entityId = boundary?.dataset.editorObjectId
  const entity = entityId ? editorEntities.value.find((candidate) => candidate.id === entityId) : undefined
  const contentProperties = entity?.properties.filter((candidate) => (
    candidate.metadata.category === 'content'
    && ['text', 'textarea'].includes(candidate.metadata.control)
    && candidate.path !== 'href'
  )) ?? []
  if (!boundary || !entity || entity.type === 'Image' || !contentProperties.length || editor.objectState(entity.id).locked) return
  const element = editableTextTarget(event.target as HTMLElement, boundary)
  if (!element) return
  if (inlineTextEdit.value?.element === element && element.isContentEditable) {
    if (!options.placeCaretAtPoint) {
      event.preventDefault()
      event.stopPropagation()
      placeInlineCaret(element, event, true)
    }
    return
  }
  const visibleText = element.innerText.trim().replace(/\s+/g, ' ')
  const property = contentProperties.find((candidate) => String(candidate.read()).trim().replace(/\s+/g, ' ') === visibleText)
    ?? (contentProperties.length === 1 ? contentProperties[0] : undefined)
  if (!property) return
  event.preventDefault()
  event.stopPropagation()
  if (inlineTextEdit.value) await commitInlineTextEdit()
  if (editor.selectedObjectId !== entity.id) selectEntity(entity.id, boundary)
  const originalValue = String(property.read())
  inlineTextEdit.value = { entity, property, element, originalValue }
  element.classList.add('editor-inline-text-edit')
  element.setAttribute('contenteditable', 'true')
  element.setAttribute('role', 'textbox')
  element.setAttribute('aria-label', `Edit ${entity.label}`)
  element.focus({ preventScroll: true })
  placeInlineCaret(element, event, !options.placeCaretAtPoint)
  element.addEventListener('blur', handleInlineBlur, { once: true })
}

function finishInlineElement(edit: InlineTextEdit): void {
  edit.element.removeEventListener('blur', handleInlineBlur)
  edit.element.removeAttribute('contenteditable')
  edit.element.removeAttribute('role')
  edit.element.removeAttribute('aria-label')
  edit.element.classList.remove('editor-inline-text-edit')
  window.getSelection()?.removeAllRanges()
}

async function commitInlineTextEdit(): Promise<void> {
  const edit = inlineTextEdit.value
  if (!edit) return
  inlineTextEdit.value = null
  const value = edit.property.metadata.control === 'textarea' ? edit.element.innerText.trimEnd() : edit.element.innerText.trim()
  finishInlineElement(edit)
  if (value === edit.originalValue) return
  await writeRuntimeProperty(edit.entity, edit.property, value)
  saveStatus.value = `Updated ${edit.entity.label}.`
}

function cancelInlineTextEdit(): void {
  const edit = inlineTextEdit.value
  if (!edit) return
  inlineTextEdit.value = null
  edit.element.innerText = edit.originalValue
  finishInlineElement(edit)
  edit.element.blur()
  updateResizeOverlay()
  saveStatus.value = 'Inline text edit cancelled.'
}

function handleInlineBlur(): void {
  void commitInlineTextEdit()
}

function cycleEditableObject(direction: 1 | -1): void {
  const editable = editor.objects.filter((object) => !editor.objectState(object.id).hidden)
  if (!editable.length) return
  const current = editable.findIndex((object) => object.id === editor.selectedObjectId)
  const next = editable[(current + direction + editable.length) % editable.length]
  if (next) selectNavigatorObject(next.id, true)
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  const element = target instanceof HTMLElement ? target : null
  return Boolean(element?.closest('input,textarea,select,[contenteditable="true"]'))
}

function handleEditorKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    if (mediaPanEdit.value) {
      event.preventDefault()
      cancelMediaPanEdit()
      return
    }
    if (inlineTextEdit.value) {
      event.preventDefault()
      cancelInlineTextEdit()
    }
    contextMenu.value.open = false
    return
  }
  if (mediaPanEdit.value && event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    void commitMediaPanEdit()
    return
  }
  if (inlineTextEdit.value && event.key === 'Enter' && !event.shiftKey && inlineTextEdit.value.property.metadata.control !== 'textarea') {
    event.preventDefault()
    void commitInlineTextEdit()
    return
  }
  if (isTextEntryTarget(event.target)) return
  const modifier = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (modifier && key === 'c') {
    event.preventDefault()
    copySelectedStyle()
  } else if (modifier && key === 'v') {
    event.preventDefault()
    pasteSelectedStyle()
  } else if (modifier && key === 'd') {
    event.preventDefault()
    void duplicateSelectedObjects()
  } else if (!modifier && event.key === 'Delete') {
    event.preventDefault()
    void deleteSelectedObjects()
  } else if (!modifier && event.key === 'Tab') {
    event.preventDefault()
    cycleEditableObject(event.shiftKey ? -1 : 1)
  } else if (!modifier && !event.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault()
    const amount = event.shiftKey ? 10 : 1
    nudgeSelection(event.key === 'ArrowLeft' ? -amount : event.key === 'ArrowRight' ? amount : 0, event.key === 'ArrowUp' ? -amount : event.key === 'ArrowDown' ? amount : 0)
  }
}

function searchInspector(value: string): void {
  const query = value.trim().toLocaleLowerCase()
  if (!query) return
  const ranked = inspectorPanelProperties.value.map((property) => {
    const exactSearchTerm = property.metadata.searchTerms?.some((term) => term.toLocaleLowerCase() === query)
    const label = property.metadata.label.toLocaleLowerCase()
    const category = (property.metadata.categoryLabel ?? property.metadata.category).toLocaleLowerCase()
    const matches = propertyMatchesQuery(property, query)
    const score = exactSearchTerm ? 0 : label === query ? 1 : label.includes(query) ? 2 : matches ? 3 : category.includes(query) ? 4 : 99
    return { property, score }
  }).filter((item) => item.score < 99).sort((left, right) => left.score - right.score || left.property.metadata.order - right.property.metadata.order)
  const match = ranked[0]?.property
  if (!match) return
  if (match.metadata.presentation !== 'inline' && !isCategoryDisabled(match.metadata.category)) {
    editor.setAccordion(match.metadata.category)
  }
  void nextTick(() => scrollInspectorToActive(match.inspectorKey))
}

function scrollInspectorToActive(propertyKey?: string, smooth = true): void {
  const panel = controlPanel.value
  if (!panel) return
  const selector = propertyKey
    ? `[data-inspector-key="${CSS.escape(propertyKey)}"]`
    : `[data-property-category="${CSS.escape(editor.activeAccordion)}"]`
  const target = panel.querySelector<HTMLElement>(selector)
  if (!target) return
  const panelRect = panel.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()
  if (targetRect.top >= panelRect.top && targetRect.bottom <= panelRect.bottom) return
  target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'nearest' })
}

watch(propertySearch, (value) => searchInspector(value))

function beginSelectionBox(event: PointerEvent): void {
  if (
    event.button !== 0
    || !previewRuntime.value?.contains(event.target as Node)
    || (event.target as HTMLElement).closest('[data-editor-object-id]')
  ) return
  const bounds = canvasContainer.value?.getBoundingClientRect()
  if (!bounds) return
  selectionBoxAdditive = event.ctrlKey || event.metaKey || event.shiftKey
  selectionBoxMoved = false
  selectionBox.value = {
    active: true,
    startX: event.clientX - bounds.left,
    startY: event.clientY - bounds.top,
    currentX: event.clientX - bounds.left,
    currentY: event.clientY - bounds.top
  }
  window.addEventListener('pointermove', moveSelectionBox)
  window.addEventListener('pointerup', endSelectionBox, { once: true })
}

function moveSelectionBox(event: PointerEvent): void {
  const bounds = canvasContainer.value?.getBoundingClientRect()
  if (!bounds || !selectionBox.value.active) return
  selectionBox.value.currentX = event.clientX - bounds.left
  selectionBox.value.currentY = event.clientY - bounds.top
  selectionBoxMoved = Math.abs(selectionBox.value.currentX - selectionBox.value.startX) > 4 || Math.abs(selectionBox.value.currentY - selectionBox.value.startY) > 4
}

function endSelectionBox(): void {
  window.removeEventListener('pointermove', moveSelectionBox)
  if (!selectionBox.value.active) return
  const bounds = canvasContainer.value?.getBoundingClientRect()
  if (bounds && selectionBoxMoved) {
    const left = bounds.left + Math.min(selectionBox.value.startX, selectionBox.value.currentX)
    const top = bounds.top + Math.min(selectionBox.value.startY, selectionBox.value.currentY)
    const right = bounds.left + Math.max(selectionBox.value.startX, selectionBox.value.currentX)
    const bottom = bounds.top + Math.max(selectionBox.value.startY, selectionBox.value.currentY)
    const selectedIds = editor.objects.flatMap((object) => {
      const element = preferredPreviewElement(object.id)
      if (!element || !element.getClientRects().length) return []
      const rect = element.getBoundingClientRect()
      return rect.right >= left && rect.left <= right && rect.bottom >= top && rect.top <= bottom ? [object.id] : []
    })
    const nextIds = selectionBoxAdditive ? [...new Set([...editor.selectedObjectIds, ...selectedIds])] : selectedIds
    editor.setObjectSelection(nextIds, selectedIds.at(-1) ?? editor.selectedObjectId)
    const primary = editorEntities.value.find((entity) => entity.id === editor.selectedObjectId)
    if (primary) editor.setAccordion(defaultAccordion(primary))
    markSessionChanged()
    void nextTick(updateSelectedOutline)
  }
  selectionBox.value.active = false
  setTimeout(() => { selectionBoxMoved = false }, 0)
}

function toggleAccordion(category: string): void {
  if (isCategoryDisabled(category)) return
  editor.setAccordion(editor.activeAccordion === category ? '' : category)
  markSessionChanged()
}

function focusInspectorCategory(category: string): void {
  if (isCategoryDisabled(category)) return
  editor.setAccordion(category)
  markSessionChanged()
  void nextTick(() => scrollInspectorToActive())
}

function requestOpenLibrary(name: LibraryRouteName): void {
  showOpenModal.value = false
  if (editorHasChanges.value) {
    pendingLibrary.value = name
    showUnsavedModal.value = true
    return
  }
  void router.push({ name })
}

async function saveAndContinue(): Promise<void> {
  const destination = pendingLibrary.value
  if (!destination) return
  try {
    await saveEditor()
    showUnsavedModal.value = false
    pendingLibrary.value = null
    await router.push({ name: destination })
  } catch {
    // The save flow owns the visible error and switching remains blocked.
  }
}

async function discardAndContinue(): Promise<void> {
  const destination = pendingLibrary.value
  if (!destination) return
  showUnsavedModal.value = false
  pendingLibrary.value = null
  clearPersistedUnsavedWorkspace()
  editor.syncSavedBaseline()
  editorHasChanges.value = false
  await router.push({ name: destination })
}

function cancelLibrarySwitch(): void {
  showUnsavedModal.value = false
  pendingLibrary.value = null
}
</script>

<template>
  <div class="edit-page" :class="{ 'navigator-collapsed': !editor.navigatorOpen }">
    <div
      id="editor-object-navigator"
      class="navigator-column"
      data-lenis-prevent
      :aria-hidden="!editor.navigatorOpen"
      :inert="!editor.navigatorOpen"
    >
      <EditorObjectNavigator
        :objects="editor.objects"
        :selected-object-id="editor.selectedObjectId"
        :selected-object-ids="editor.selectedObjectIds"
        :search="editor.objectSearch"
        :expanded-layers="editor.draftSnapshot.session.expandedLayers"
        :object-states="editor.draftSnapshot.session.objectStates"
        @select="selectNavigatorObject"
        @search="setObjectSearch"
        @expand="setLayerExpanded"
        @lock="setObjectLocked"
        @hide="setObjectHidden"
        @reorder="reorderLayerObject"
        @rename="renameLayerObject"
      />
    </div>
    <aside ref="controlPanel" class="control-panel" data-lenis-prevent aria-label="Editor property panel">
      <button
        type="button"
        class="navigator-toggle"
        :aria-expanded="editor.navigatorOpen"
        aria-controls="editor-object-navigator"
        @click="editor.toggleNavigator()"
      >
        <Layers :size="17" aria-hidden="true" />
        <span>{{ editor.navigatorOpen ? 'Close Navigator' : 'Open Navigator' }}</span>
      </button>

      <div class="panel-heading">
        <div>
          <h1>Inspector</h1>
          <span class="panel-hint">Design controls</span>
        </div>
        <div class="panel-heading-actions">
          <span v-if="selectedEntity" class="selected-kind">{{ selectedEntity.type }}</span>
          <button type="button" class="design-system-button" @click="showDesignSystem = true"><Palette :size="14" />Design</button>
        </div>
      </div>

      <label class="field-label" for="section-select">Page area</label>
      <select id="section-select" v-model="selectedSection" class="input-field">
        <option v-for="section in sections" :key="section" :value="section">{{ section }}</option>
      </select>

      <label class="field-label" for="entity-select">Element</label>
      <select id="entity-select" v-model="selectedEntityId" class="input-field" data-admin-entity-select>
        <option v-for="entity in sectionEntities" :key="entity.id" :value="entity.id">{{ entity.label }}</option>
      </select>

      <p v-if="selectedEntity" class="selection-summary" :data-selected-entity-id="selectedEntity.id">
        Editing <strong>{{ selectedEntity.label }}</strong>
        <em v-if="selectedObjectCount > 1">+ {{ selectedObjectCount - 1 }} selected</em>
        <span>{{ selectedEntity.section }}</span>
      </p>

      <div class="property-search-wrap">
        <label class="property-search" for="property-search-input">
          <div class="property-search-label">
            <span>Search settings</span>
            <span v-if="searchMatchBadge" class="search-match-badge">{{ searchMatchBadge }}</span>
          </div>
          <div class="property-search-input-shell">
            <input
              id="property-search-input"
              v-model="propertySearch"
              type="search"
              placeholder="Color, shadow, spacing…"
              data-property-search
            />
            <button
              v-if="propertySearch.trim()"
              type="button"
              class="search-clear-button"
              aria-label="Clear search"
              title="Clear search"
              @click="propertySearch = ''"
            >✕</button>
          </div>
        </label>
      </div>

      <nav v-if="inspectorCategoryGroups.length" class="inspector-category-nav" aria-label="Design setting categories">
        <div
          v-for="group in inspectorCategoryGroups"
          :key="group.key"
          class="inspector-nav-item"
          :class="{ 'inspector-nav-item--disabled': isCategoryDisabled(group.key) }"
        >
          <button
            type="button"
            :class="{ active: editor.activeAccordion === group.key, 'nav-btn--disabled': isCategoryDisabled(group.key) }"
            :aria-pressed="editor.activeAccordion === group.key"
            :aria-disabled="isCategoryDisabled(group.key) ? 'true' : undefined"
            :title="isCategoryDisabled(group.key) ? CATEGORY_DISABLED_NOTICE : undefined"
            @click="focusInspectorCategory(group.key)"
          >{{ group.label }}</button>
          <span
            v-if="isCategoryDisabled(group.key)"
            class="category-disabled-tooltip"
            role="tooltip"
          >{{ CATEGORY_DISABLED_NOTICE }}</span>
        </div>
      </nav>

      <div v-if="selectedEntity" class="object-actions" aria-label="Selected element actions">
        <button type="button" :aria-pressed="selectedObjectLocked" @click="setObjectLocked(selectedEntity.id, !selectedObjectLocked)">
          <Unlock v-if="selectedObjectLocked" :size="15" />
          <Lock v-else :size="15" />
          {{ selectedObjectLocked ? 'Unlock' : 'Lock' }}
        </button>
        <button type="button" :aria-pressed="selectedObjectHidden" @click="setObjectHidden(selectedEntity.id, !selectedObjectHidden)">
          <Eye v-if="selectedObjectHidden" :size="15" />
          <EyeOff v-else :size="15" />
          {{ selectedObjectHidden ? 'Show' : 'Hide' }}
        </button>
        <button type="button" :disabled="!canCopyStyle" @click="copySelectedStyle"><ClipboardCopy :size="15" />Copy Style</button>
        <button type="button" :disabled="!canPasteStyle" @click="pasteSelectedStyle"><ClipboardPaste :size="15" />Paste Style</button>
      </div>

      <p v-if="selectedObjectLocked" class="object-state-notice">This element is locked. Unlock it to change its design.</p>
      <p v-if="selectedObjectHidden" class="object-state-notice">Hidden only in the editor preview. Your live site is unchanged.</p>

      <div v-if="isCertificateStyleSelected" class="cert-editor-guide" data-cert-editor-guide="true">
        <div class="cert-guide-head">
          <Award :size="15" aria-hidden="true" />
          <strong>Kelola Data Sertifikat</strong>
        </div>
        <p>
          Atur di halaman khusus <strong>Manage Certifikat</strong> untuk menambah data, mengedit teks/tanggal, atau mengubah thumbnail &amp; gambar sertifikat, lalu klik <strong>Update</strong> ke draf.
        </p>
        <button
          type="button"
          class="cert-guide-btn"
          data-open-cert-manager="true"
          @click="requestOpenLibrary('admin-certificates')"
        >
          <span>Buka Halaman Sertifikat</span>
          <ExternalLink :size="13" aria-hidden="true" />
        </button>
        <div v-if="certificateStyleTargets.length" class="cert-style-switcher">
          <span class="cert-style-label">Style Edit semua sertifikat (font, ukuran, warna):</span>
          <div class="cert-style-pills" role="group" aria-label="Bagian style kartu sertifikat">
            <button
              v-for="target in certificateStyleTargets"
              :key="target.id"
              type="button"
              class="cert-style-pill"
              :class="{ active: selectedEntity?.id === target.id }"
              :aria-pressed="selectedEntity?.id === target.id"
              :data-cert-style-target="target.id"
              @click="selectEntity(target.id, undefined, 'replace', false)"
            >{{ target.label }}</button>
          </div>
        </div>
      </div>

      <section v-if="selectedEntity" class="property-editor">
        <div
          v-for="group in selectedPanelGroups"
          :key="group.key"
          class="property-group"
          :class="{
            'property-group--inline': group.presentation === 'inline',
            'property-group--disabled': isCategoryDisabled(group.key)
          }"
          :data-property-category="group.key"
        >
          <div v-if="group.presentation === 'accordion'" class="accordion-header-wrap">
            <button
              type="button"
              class="accordion-toggle"
              :class="{ 'accordion-toggle--disabled': isCategoryDisabled(group.key) }"
              :aria-expanded="editor.activeAccordion === group.key"
              :aria-disabled="isCategoryDisabled(group.key) ? 'true' : undefined"
              :title="isCategoryDisabled(group.key) ? CATEGORY_DISABLED_NOTICE : undefined"
              @click="toggleAccordion(group.key)"
            >
              <span>{{ group.label }}</span>
              <span aria-hidden="true">{{ editor.activeAccordion === group.key ? '-' : '+' }}</span>
            </button>
            <span
              v-if="isCategoryDisabled(group.key)"
              class="category-disabled-tooltip"
              role="tooltip"
            >{{ CATEGORY_DISABLED_NOTICE }}</span>
          </div>
          <Transition name="accordion-panel">
          <div v-if="(group.presentation === 'inline' || editor.activeAccordion === group.key) && !isCategoryDisabled(group.key)" class="accordion-content">
            <p v-if="propertySearch.trim() && !group.rows.length" class="empty-group-search">Tidak ada pengaturan di kategori ini yang cocok.</p>
            <div
              v-for="row in group.rows"
              :key="row.key"
              class="property-row"
              :class="{ 'property-row--paired': row.properties.length > 1 }"
            >
              <div
                v-for="property in row.properties"
                :key="property.inspectorKey"
                class="property-field"
                :class="{
                  'property-field--disabled': !isPanelPropertyEnabled(property),
                  'property-field--error': Boolean(panelPropertyError(property)),
                  'property-field--match': isPropertySearchMatch(property)
                }"
                :title="!isPanelPropertyEnabled(property) ? panelPropertyHelperText(property) : undefined"
                :data-responsive-source="panelResponsiveLabel(property) || undefined"
              >
                <span>{{ property.metadata.label }}</span>
                <span
                  v-if="!isPanelPropertyEnabled(property) && panelPropertyHelperText(property)"
                  class="property-field-disabled-tooltip"
                  role="tooltip"
                >{{ panelPropertyHelperText(property) }}</span>
                <div v-if="panelResponsiveVisibleLabel(property) || canResetPanelOverride(property)" class="property-field-meta">
                  <span v-if="panelResponsiveVisibleLabel(property)" class="responsive-property-state" :class="{ 'is-override': panelResponsiveState(property)?.overridden }">{{ panelResponsiveVisibleLabel(property) }}</span>
                  <button
                    v-if="canResetPanelOverride(property)"
                    type="button"
                    class="reset-override-button"
                    :aria-label="`Use Desktop value for ${property.metadata.label}`"
                    @click="resetPanelOverride(property)"
                  >{{ resetPanelOverrideLabel() }}</button>
                </div>
                <div v-if="group.key !== 'advanced' && (friendlyDesignStyleLabel(property) || canResetDesignOverride(property))" class="friendly-style-state">
                  <span v-if="friendlyDesignStyleLabel(property)">{{ friendlyDesignStyleLabel(property) }}</span>
                  <button v-if="canResetDesignOverride(property)" type="button" @click="resetDesignOverride(property)">Use global style</button>
                </div>
                <div v-if="group.key === 'advanced' && property.metadata.designToken && property.metadata.styleKey && !property.responsiveProperty" class="design-reference-control" :data-design-reference="designReferenceLabel(property)">
                  <div>
                    <span class="design-reference-state" :class="{ 'is-override': designReferenceLabel(property) === 'Overridden' }">{{ designReferenceLabel(property) }}</span>
                    <small v-if="designReferenceTokenLabel(property)">Referenced Token · {{ designReferenceTokenLabel(property) }}</small>
                  </div>
                  <select :value="designScopeFor(property)" :aria-label="`${property.metadata.label} token scope`" @change="updateDesignScope(property, $event)">
                    <option value="theme">Theme</option><option value="section">Section</option><option value="component">Component</option><option value="object">Object</option>
                  </select>
                  <select :value="designReferenceFor(property)?.tokenId ?? ''" :aria-label="`${property.metadata.label} referenced token`" @change="updateDesignReference(property, $event)">
                    <option value="">Direct</option>
                    <option v-for="token in compatibleDesignTokens(property)" :key="token.id" :value="token.id">{{ token.label }}</option>
                  </select>
                  <button v-if="canResetDesignOverride(property)" type="button" @click="resetDesignOverride(property)">Reset</button>
                </div>
                <PropertyControl
                  :key="`${selectedEntity.id}-${property.inspectorKey}-${property.metadata.control === 'file' ? mediaInputVersion : 0}`"
                  :property="property.metadata"
                  :value="readInspectorValue(property)"
                  :disabled="!isPanelPropertyEnabled(property)"
                  :theme-colors="inspectorThemeColors(property)"
                  :data-property-key="property.key"
                  :data-inspector-key="property.inspectorKey"
                  @change="updateInspectorProperty(property, $event)"
                  @file="handlePropertyFile(property, $event)"
                  @action="handlePropertyAction(property)"
                />
                <small v-if="inspectorComplexValueNote(property)" class="friendly-value-note">{{ inspectorComplexValueNote(property) }}</small>
                <small v-if="!isPanelPropertyEnabled(property) && panelPropertyHelperText(property)">{{ panelPropertyHelperText(property) }}</small>
                <small v-if="panelPropertyError(property)" class="property-error" role="alert">{{ panelPropertyError(property) }}</small>
              </div>
            </div>
          </div>
          </Transition>
        </div>
        <div v-if="!selectedPanelGroups.length" class="empty-properties">
          <p v-if="propertySearch.trim()">Tidak ada pengaturan yang cocok dengan "<strong>{{ propertySearch }}</strong>".</p>
          <p v-else>No design settings are available for this element.</p>
          <button v-if="propertySearch.trim()" type="button" class="reset-search-btn" @click="propertySearch = ''">Tampilkan Semua Pengaturan</button>
        </div>
      </section>

      <div v-if="editor.selectedPropertyErrors.length" class="validation-summary" role="status">
        {{ editor.selectedPropertyErrors.length }} invalid {{ editor.selectedPropertyErrors.length === 1 ? 'setting' : 'settings' }}. Fix them before publishing.
      </div>
      <button type="button" class="discard-draft-button" :disabled="editor.isSavingDraft" @click="discardDraft">Discard Draft</button>
      <p class="save-status" aria-live="polite">{{ saveStatus }}</p>
    </aside>

    <main
      ref="canvasContainer"
      class="canvas-container"
      aria-label="Live editor preview"
      tabindex="0"
      @contextmenu.prevent="openPreviewContextMenu"
      @dragover="handleAssetDragOver"
      @dragleave="handleAssetDragLeave"
      @drop="void handleAssetDrop($event)"
    >
      <div class="preview-toolbar">
        <span class="source-indicator">{{ sourceLabel }}</span>
        <label class="zoom-control">
          <span>Zoom</span>
          <select :value="userZoom === null ? 'fit' : String(userZoom)" @change="setPreviewZoom">
            <option value="fit">Fit</option>
            <option value="0.25">25%</option>
            <option value="0.5">50%</option>
            <option value="0.75">75%</option>
            <option value="1">100%</option>
            <option value="1.25">125%</option>
            <option value="1.5">150%</option>
            <option value="2">200%</option>
          </select>
        </label>
        <button type="button" class="open-source-button" aria-label="Open draft or favorite" @click="showOpenModal = true">+</button>
        <button type="button" class="open-design-button" aria-label="Open Design System" title="Design System" @click="openDesignSystemPanel"><Palette :size="15" /></button>
        <button type="button" class="open-elements-button" :class="{ active: showElementsPanel }" aria-label="Open Decorative Elements" title="Decorative Elements" data-open-elements-button="true" @click="toggleElementsPanel"><Sparkles :size="15" /><span>Elements</span></button>
      </div>
      <div v-if="selectedObjectCount > 1" class="selection-toolbar" role="toolbar" aria-label="Multi-selection alignment">
        <span>{{ selectedObjectCount }} objects</span>
        <button type="button" aria-label="Align left" title="Align left" :disabled="!canAlignSelection" @click="alignSelection('left')">L</button>
        <button type="button" aria-label="Align horizontal center" title="Align center" :disabled="!canAlignSelection" @click="alignSelection('center')">C</button>
        <button type="button" aria-label="Align right" title="Align right" :disabled="!canAlignSelection" @click="alignSelection('right')">R</button>
        <button type="button" aria-label="Align top" title="Align top" :disabled="!canAlignSelection" @click="alignSelection('top')">T</button>
        <button type="button" aria-label="Align vertical middle" title="Align middle" :disabled="!canAlignSelection" @click="alignSelection('middle')">M</button>
        <button type="button" aria-label="Align bottom" title="Align bottom" :disabled="!canAlignSelection" @click="alignSelection('bottom')">B</button>
        <button type="button" aria-label="Distribute horizontally" title="Distribute horizontally" :disabled="!canDistributeSelection" @click="distributeSelection('horizontal')">H↔</button>
        <button type="button" aria-label="Distribute vertically" title="Distribute vertically" :disabled="!canDistributeSelection" @click="distributeSelection('vertical')">V↕</button>
        <label class="selection-spacing"><span>Gap</span><PropertyInputControl control="number" label="Distribution spacing" :model-value="selectionGap" :step="1" :minimum="0" @update:model-value="updateSelectionGap" /></label>
        <button type="button" aria-label="Apply horizontal spacing" title="Apply horizontal spacing" :disabled="!canDistributeSelection" @click="distributeSelection('horizontal', true)">Space H</button>
        <button type="button" aria-label="Apply vertical spacing" title="Apply vertical spacing" :disabled="!canDistributeSelection" @click="distributeSelection('vertical', true)">Space V</button>
      </div>
      <div v-if="initializationError" class="editor-recovery" role="alert">
        <p>{{ saveStatus }}</p>
        <small>{{ initializationError }}</small>
        <button type="button" @click="void initializeEditor()">Retry</button>
      </div>
      <div class="canvas-label">LIVE EDITOR PREVIEW</div>
      <div ref="canvasScroll" class="canvas-scroll" data-lenis-prevent :class="{ 'is-panning': isPanning }" @scroll="persistPreviewScroll" @wheel="handleCanvasWheel" @pointerdown="beginCanvasPan" @click="handleCanvasScrollClick">
        <div class="preview-frame" :style="previewFrameStyle">
          <div ref="previewStage" class="preview-stage" :style="previewStageStyle" :data-canvas-width="activeCanvasWidth" :data-responsive-breakpoint="activeBreakpoint">
            <div ref="previewRuntime" class="editor-preview-runtime" data-editor-mode="true" :data-responsive-breakpoint="activeBreakpoint" @dragstart.prevent @pointerdown.capture="beginPreviewPointer" @click.capture="selectPreviewEntity" @dblclick.capture="handlePreviewDoubleClick" @input.capture="inlineTextEdit ? updateResizeOverlay() : undefined">
              <HomePage editor-preview />
              <ContactDetail editor-preview />
            </div>
            <div
              v-for="box in selectionOverlayBoxes"
              :key="box.key"
              class="editor-selection-box"
              :class="{ 'is-primary': box.primary, 'is-locked': box.locked, 'is-hidden': box.hidden, 'is-background': box.background }"
              aria-hidden="true"
              :style="{
                left: `${box.left}px`,
                top: `${box.top}px`,
                width: `${box.width}px`,
                height: `${box.height}px`,
                transform: `rotate(${box.angleDeg}deg)`,
                '--selection-scale': String(box.scale),
                '--selection-border': `${Math.max(1.5, 2 / box.scale)}px`,
                '--selection-primary-border': `${Math.max(2, 2.8 / box.scale)}px`
              }"
            />
            <div
              v-if="mediaPanOverlayBox && mediaPanEdit"
              class="editor-media-pan-overlay"
              :class="{ 'is-panning': mediaPanDragging }"
              :style="{
                left: `${mediaPanOverlayBox.left}px`,
                top: `${mediaPanOverlayBox.top}px`,
                width: `${mediaPanOverlayBox.width}px`,
                height: `${mediaPanOverlayBox.height}px`,
                transform: `rotate(${mediaPanOverlayBox.angleDeg}deg)`,
                '--pan-inv-scale': String(1 / Math.max(0.25, mediaPanOverlayBox.scale))
              }"
            >
              <div class="editor-media-pan-grid" aria-hidden="true">
                <span /><span /><span /><span />
              </div>
              <div class="editor-media-pan-toolbar" @pointerdown.stop @click.stop>
                <span class="pan-pos-readout">{{ Math.round(mediaPanEdit.currentPosX) }}% · {{ Math.round(mediaPanEdit.currentPosY) }}%</span>
                <button type="button" @click="resetMediaPanEdit">Reset</button>
                <button type="button" class="is-done" @click="void commitMediaPanEdit()">Selesai</button>
              </div>
            </div>
            <div
              v-if="resizeOverlayBox"
              class="editor-resize-overlay"
              :style="{
                left: `${resizeOverlayBox.left}px`,
                top: `${resizeOverlayBox.top}px`,
                width: `${resizeOverlayBox.width}px`,
                height: `${resizeOverlayBox.height}px`,
                transform: `rotate(${resizeOverlayBox.angleDeg}deg)`,
                '--resize-handle-size': `${Math.max(8, 11 / resizeOverlayBox.scale)}px`,
                '--resize-handle-border': `${Math.max(1.5, 2.2 / resizeOverlayBox.scale)}px`,
                '--rotate-handle-size': `${Math.max(22, 28 / resizeOverlayBox.scale)}px`,
                '--rotate-handle-offset': `${Math.max(22, 28 / resizeOverlayBox.scale)}px`,
                '--rotate-icon-size': `${Math.max(12, 15 / resizeOverlayBox.scale)}px`
              }"
            >
              <template v-if="canResizeSelectedMedia">
                <button
                  v-for="corner in (['nw', 'ne', 'sw', 'se'] as const)"
                  :key="corner"
                  type="button"
                  tabindex="-1"
                  class="editor-resize-handle"
                  :class="`editor-resize-handle--${corner}`"
                  :aria-label="`Resize ${corner.toUpperCase()} corner`"
                  :data-resize-corner="corner"
                  @pointerdown.stop="beginCornerResize($event, corner)"
                  @click.stop
                />
              </template>
              <template v-if="canRotateSelected">
                <span class="editor-rotate-stem" aria-hidden="true" />
                <button
                  type="button"
                  tabindex="-1"
                  class="editor-rotate-handle"
                  :class="{ 'is-rotating': liveRotateDraft?.objectId === rotationTargetId(selectedEntity) }"
                  aria-label="Rotate selected element"
                  title="Drag to rotate (Shift: snap 15°)"
                  data-rotate-handle="true"
                  @pointerdown.stop="beginHandleRotate($event)"
                  @click.stop
                >
                  <RotateCw class="editor-rotate-icon" :stroke-width="2.2" aria-hidden="true" />
                </button>
                <span
                  v-if="liveRotateDraft && liveRotateDraft.objectId === rotationTargetId(selectedEntity)"
                  class="editor-rotate-badge"
                  aria-hidden="true"
                >{{ liveRotateDraft.deg }}°</span>
              </template>
            </div>
          </div>
        </div>
      </div>
      <div v-if="selectionBox.active" class="selection-box" :style="selectionBoxStyle" aria-hidden="true" />
      <menu v-if="contextMenu.open" class="editor-context-menu" :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }" aria-label="Object context menu">
        <button type="button" :disabled="!canDuplicateSelection" @click="void duplicateSelectedObjects(); contextMenu.open = false">Duplicate <kbd>Ctrl+D</kbd></button>
        <button type="button" :disabled="!canCopyStyle" @click="copySelectedStyle(); contextMenu.open = false">Copy Style <kbd>Ctrl+C</kbd></button>
        <button type="button" :disabled="!canPasteStyle" @click="pasteSelectedStyle(); contextMenu.open = false">Paste Style <kbd>Ctrl+V</kbd></button>
        <button type="button" :disabled="!canReorderSelectionLayer" @click="moveSelectionLayer('front')">Bring Front</button>
        <button type="button" :disabled="!canReorderSelectionLayer" @click="moveSelectionLayer('back')">Send Back</button>
        <button type="button" class="danger" :disabled="!canDeleteSelection" @click="void deleteSelectedObjects(); contextMenu.open = false">Delete <kbd>Del</kbd></button>
      </menu>
      <footer class="editor-status-bar" aria-label="Editor status">
        <span><strong>Selection</strong>{{ selectedObjectCount ? `${selectedObjectCount} · ${editor.selectedObject?.name ?? editor.selectedObjectId}` : 'None' }}</span>
        <span><strong>Position</strong>{{ statusPosition }}</span>
        <span><strong>Size</strong>{{ statusSize }}</span>
        <span><strong>Draft</strong>{{ statusDraft }}</span>
        <span><strong>Revision</strong>{{ editor.draftRevisionNumber ?? 'New' }}</span>
        <span><strong>View</strong>{{ activeViewportLabel }}</span>
        <span><strong>Zoom</strong>{{ Math.round(previewScale * 100) }}%</span>
        <span class="performance-status" :data-preview-update-count="previewUpdateCount" :title="`${previewUpdateCount} targeted preview updates`"><strong>Preview</strong>{{ previewFps }} FPS</span>
      </footer>
    </main>

    <div v-if="showMediaKindChoice" class="modal-backdrop" role="presentation" @click.self="showMediaKindChoice = false">
      <section class="media-kind-modal" role="dialog" aria-modal="true" aria-label="Pilih Jenis Media">
        <header class="media-kind-header">
          <div>
            <span class="media-kind-eyebrow">Media Library</span>
            <h2>Pilih Jenis Media</h2>
            <p>Pilih format media yang ingin dimasukkan atau diunggah.</p>
          </div>
          <button type="button" class="media-kind-close" aria-label="Tutup" @click="showMediaKindChoice = false">✕</button>
        </header>
        <div class="media-kind-options">
          <button type="button" class="media-kind-card" @click="chooseMediaKind('image')">
            <span class="media-kind-badge">Gambar / GIF</span>
            <strong>Foto, Ilustrasi &amp; Animasi</strong>
            <small>WEBP (maks 2 MB) · GIF (maks 10 MB)</small>
          </button>
          <button type="button" class="media-kind-card" @click="chooseMediaKind('video')">
            <span class="media-kind-badge">Video</span>
            <strong>Klip Video Portofolio</strong>
            <small>MP4, WEBM, MOV · Maks 6 video (40 MB)</small>
          </button>
        </div>
      </section>
    </div>

    <AssetPickerModal
      :open="showAssetPicker"
      :mode="assetPickerMode"
      :category="assetPickerCategory"
      :target-label="assetPickerMode === 'replace' ? selectedEntity?.label : assetPickerInsertionContext?.section"
      :current-asset-id="assetPickerMode === 'replace' ? selectedMediaAssignment?.assetId : null"
      @close="closeMediaAssetPicker"
      @apply="void applyPickerAsset($event)"
    />

    <FramePickerModal
      :open="showFramePicker"
      :target-label="selectedEntity?.label"
      @close="showFramePicker = false"
      @apply="applyFramePreset"
    />

    <ElementsPickerPanel
      :open="showElementsPanel"
      :active-section-id="activeElementsSectionId"
      :sections="elementsSectionOptions"
      @close="showElementsPanel = false"
      @insert="void insertDecorationFromPicker($event)"
    />

    <DesignSystemPanel
      :open="showDesignSystem"
      :selected-object-id="editor.selectedObjectId"
      :selected-object-type="editor.selectedObject?.type ?? ''"
      :selected-section="editor.selectedSection"
      :selected-capabilities="editor.selectedCapabilities"
      :available-sections="sections"
      @close="showDesignSystem = false"
      @token-change="handleDesignTokenChange"
      @theme-preview="applyDesignTheme"
      @theme-activate="applyDesignTheme"
      @typography-change="reapplyAssignedTypography($event.roleId, $event.styleKey)"
      @typography-apply="applyTypographyRole"
      @button-apply="applyButtonStyle"
      @component-apply="applyComponentRecipe"
      @section-select="selectDesignSection"
      @section-template-save="saveSelectedSectionTemplate"
      @section-template-apply="applySectionTemplate"
      @section-template-delete="designSystem.deleteSectionTemplate($event)"
      @component-preset-save="saveSelectedComponentPreset"
      @component-preset-apply="applyComponentPreset"
      @component-preset-delete="deleteSavedComponentPreset"
    />

    <div v-if="showOpenModal" class="modal-backdrop" role="presentation" @click.self="showOpenModal = false">
      <section class="source-modal" role="dialog" aria-modal="true" aria-labelledby="source-modal-title">
        <button class="modal-close" type="button" aria-label="Close" @click="showOpenModal = false">x</button>
        <h2 id="source-modal-title">Open workspace</h2>
        <p>Choose a saved editor source.</p>
        <div class="source-options">
          <button type="button" @click="requestOpenLibrary('admin-drafts')">
            <strong>Open from Draft</strong>
            <span>Continue editing one of your saved drafts.</span>
          </button>
          <button type="button" @click="requestOpenLibrary('admin-favorites')">
            <strong>Open from Favorite</strong>
            <span>Open one of your favorite drafts.</span>
          </button>
        </div>
      </section>
    </div>

    <div v-if="showUnsavedModal" class="modal-backdrop" role="presentation">
      <section class="source-modal unsaved-modal" role="dialog" aria-modal="true" aria-labelledby="unsaved-modal-title">
        <h2 id="unsaved-modal-title">You have unsaved changes.</h2>
        <p>Choose what to do before opening another workspace.</p>
        <div class="unsaved-actions">
          <button type="button" class="primary-action" :disabled="editor.isSavingDraft" @click="saveAndContinue">Save Draft &amp; Continue</button>
          <button type="button" @click="discardAndContinue">Discard Changes &amp; Continue</button>
          <button type="button" @click="cancelLibrarySwitch">Cancel</button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.edit-page { --navigator-expanded-width: clamp(220px, 17vw, 270px); --inspector-expanded-width: clamp(330px, 24vw, 390px); --navigator-column-width: var(--navigator-expanded-width); --inspector-column-width: var(--inspector-expanded-width); display: grid; grid-template-columns: var(--navigator-column-width) var(--inspector-column-width) minmax(0, 1fr); height: 100%; min-height: 0; overflow: hidden; background: #f6f4e8; color: #49362f; transition: grid-template-columns .2s ease; }
.edit-page.navigator-collapsed { --navigator-column-width: 0px; }
.navigator-column { width: 100%; min-width: 0; min-height: 0; overflow: hidden; opacity: 1; visibility: visible; transition: opacity .14s ease, visibility 0s linear; }
.navigator-column :deep(.object-navigator) { width: var(--navigator-expanded-width); height: 100%; box-sizing: border-box; }
.navigator-collapsed .navigator-column { pointer-events: none; opacity: 0; visibility: hidden; transition: opacity .12s ease, visibility 0s linear .2s; }
.control-panel { min-width: 0; min-height: 0; overflow-x: hidden; overflow-y: auto; overflow-anchor: none; touch-action: pan-y; padding: 1.5rem 1.25rem 6rem; border-right: 1px solid rgba(73,54,47,.16); scrollbar-gutter: stable; }
.navigator-toggle { display: inline-flex; align-items: center; justify-content: center; gap: .55rem; width: 11.5rem; height: 42px; margin: 0 0 1rem; border: 1px solid rgba(184,91,105,.24); border-radius: 999px; background: #fff1e8; color: #944853; font: 800 .72rem/1 system-ui; cursor: pointer; transition: border-color .2s ease, background-color .2s ease, box-shadow .2s ease, transform .2s ease; }
.navigator-toggle:hover { border-color: rgba(184,91,105,.48); background: #fff5eb; box-shadow: 0 .3rem .75rem rgba(73,54,47,.08); transform: translateY(-1px); }
.navigator-toggle:active { transform: translateY(0); }
.panel-heading { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding-bottom: .9rem; border-bottom: 1px solid rgba(73,54,47,.13); }
.panel-heading h1 { margin: 0; font-size: 1.5rem; }
.panel-hint, .selected-kind { color: #9a806f; font-size: .68rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.selected-kind { padding: .3rem .55rem; border: 1px solid #e8ded0; border-radius: 999px; background: #fffaf4; }
.field-label, .property-field { display: grid; gap: .35rem; margin-top: 1rem; font-size: .76rem; font-weight: 700; }
.input-field, .property-field :deep(input:not([type='checkbox'])), .property-field :deep(textarea), .property-field :deep(select) { width: 100%; min-height: 40px; border: 1.5px solid #c6b4a3; border-radius: 9px; padding: .58rem .68rem; background: #fffdf8; color: #3f2d27; box-sizing: border-box; box-shadow: 0 1px 2px rgba(73,54,47,.06); transition: border-color .16s ease, background-color .16s ease, box-shadow .16s ease; }
.input-field:hover, .property-field :deep(select:hover:not(:disabled)) { border-color: #a44955; background: #fff9f2; }
.input-field:focus-visible, .property-field :deep(select:focus-visible) { border-color: #8d363a; outline: none; box-shadow: 0 0 0 3px rgba(141,54,58,.15); }
.property-field :deep(select) { cursor: pointer; font-weight: 600; }
.property-field :deep(textarea) { min-height: 72px; resize: vertical; }
.property-field :deep(input[type='color']) { min-height: 42px; padding: .2rem; }
.property-field :deep(input[type='checkbox']) { width: 1.1rem; height: 1.1rem; accent-color: #b85b69; }
.property-field :deep(button) { width: 100%; border: 1px solid #e8ded0; border-radius: 9px; padding: .68rem; background: #fff5eb; color: #5a3e35; font-weight: 700; cursor: pointer; }
.property-field :deep(:disabled) { cursor: not-allowed; }
.property-field small { color: #9a806f; font-size: .65rem; font-weight: 500; line-height: 1.35; }
.property-field :deep(.property-readonly) { display: block; width: 100%; overflow-wrap: anywhere; padding: .62rem; border: 1px dashed rgba(73,54,47,.18); border-radius: 8px; background: rgba(246,244,232,.75); color: #78645b; font: 500 .7rem/1.45 system-ui; }
.selection-summary { display: grid; gap: .18rem; margin: .9rem 0 0; padding: .65rem .75rem; border-radius: 10px; background: rgba(255,245,235,.8); color: #7b5f3b; font-size: .72rem; }.selection-summary span { color: #a18b80; font-size: .58rem; overflow-wrap: anywhere; }.selection-summary em { color: #a44955; font-size: .66rem; font-style: normal; font-weight: 800; }

.property-search-wrap { margin-top: .85rem; }
.property-search { display: grid; gap: .35rem; color: #765f55; font-size: .7rem; font-weight: 800; }
.property-search-label { display: flex; align-items: center; justify-content: space-between; }
.search-match-badge { font-size: .62rem; font-weight: 700; color: #8d363a; background: #fdf0f0; border: 1px solid rgba(123, 35, 41, 0.18); border-radius: 999px; padding: .1rem .45rem; }
.property-search-input-shell { position: relative; display: flex; align-items: center; width: 100%; }
.property-search-input-shell input { width: 100%; box-sizing: border-box; border: 1px solid rgba(73,54,47,.19); border-radius: 10px; padding: .62rem 2.2rem .62rem .7rem; background: #fffdf7; color: inherit; font: 500 .74rem/1.2 system-ui; }
.property-search-input-shell input:focus { border-color: #b85b69; outline: 2px solid rgba(184,91,105,.18); outline-offset: 1px; }
.search-clear-button { position: absolute; right: .55rem; width: 1.25rem; height: 1.25rem; display: flex; align-items: center; justify-content: center; border: none; background: rgba(123, 35, 41, 0.1); color: #7b2329; border-radius: 999px; font-size: .65rem; font-weight: 800; cursor: pointer; transition: background-color .18s; }
.search-clear-button:hover { background: rgba(123, 35, 41, 0.22); color: #5a191e; }
.property-field--match { background: rgba(184, 91, 105, 0.07); border-radius: 8px; padding: 0.35rem 0.5rem; margin: -0.35rem -0.5rem; box-shadow: 0 0 0 1.5px rgba(184, 91, 105, 0.45); transition: box-shadow .2s ease, background-color .2s ease; }
.reset-search-btn { margin-top: .6rem; padding: .4rem .8rem; font-size: .68rem; font-weight: 700; color: #7b2329; background: #fdf0f0; border: 1px solid rgba(123, 35, 41, 0.2); border-radius: 8px; cursor: pointer; }
.reset-search-btn:hover { background: #fce6e8; }
.empty-group-search { padding: .75rem; color: #92796d; font-size: .68rem; font-style: italic; }
.inspector-category-nav { display: flex; gap: .35rem; margin-top: .7rem; padding-bottom: .15rem; overflow-x: auto; scrollbar-width: thin; }
.inspector-nav-item { position: relative; display: flex; flex: 0 0 auto; }
.inspector-category-nav button { flex: 0 0 auto; min-height: 30px; border: 1px solid rgba(73,54,47,.13); border-radius: 999px; padding: .36rem .55rem; background: #fffaf4; color: #80675d; font: 800 .55rem/1 system-ui; letter-spacing: .035em; cursor: pointer; transition: border-color .18s ease,background-color .18s ease,color .18s ease; }
.inspector-category-nav button:hover,.inspector-category-nav button.active { border-color: rgba(184,91,105,.42); background: #fff0ea; color: #944853; }
.inspector-nav-item--disabled button, .nav-btn--disabled { opacity: .45; cursor: not-allowed; border-color: rgba(73,54,47,.1); background: #f5efe8; color: #a48c82; }
.inspector-nav-item--disabled button:hover { border-color: rgba(73,54,47,.1); background: #f5efe8; color: #a48c82; }
.accordion-header-wrap { position: relative; width: 100%; }
.accordion-toggle--disabled { opacity: .55; cursor: not-allowed !important; }
.category-disabled-tooltip { position: absolute; z-index: 1200; pointer-events: none; opacity: 0; visibility: hidden; transition: opacity .15s ease, transform .15s ease; white-space: nowrap; font-size: .65rem; font-weight: 600; line-height: 1.25; color: #fff; background: rgba(45, 32, 28, 0.94); padding: .35rem .65rem; border-radius: 6px; border: none; box-shadow: none; }
.inspector-nav-item .category-disabled-tooltip { bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%) translateY(2px); }
.inspector-nav-item--disabled:hover .category-disabled-tooltip { opacity: 1; visibility: visible; transform: translateX(-50%) translateY(0); }
.accordion-header-wrap .category-disabled-tooltip { top: 50%; left: 50%; transform: translate(-50%, -50%); }
.accordion-header-wrap:hover .category-disabled-tooltip, .property-group--disabled:hover .category-disabled-tooltip { opacity: 1; visibility: visible; }
.object-actions { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .4rem; margin-top: .65rem; }.object-actions button { display: inline-flex; align-items: center; justify-content: center; gap: .35rem; min-width: 0; padding: .5rem .35rem; border: 1px solid #e4d4ca; border-radius: 9px; background: #fffaf4; color: #684e45; font-size: .65rem; font-weight: 800; cursor: pointer; }.object-actions button:hover:not(:disabled) { border-color: #c98a8f; color: #8d363a; }.object-actions button:disabled { cursor: not-allowed; opacity: .42; }
.object-state-notice { margin: .55rem 0 0; padding: .55rem .65rem; border-left: 3px solid #c98a8f; border-radius: 0 8px 8px 0; background: rgba(255,245,235,.72); color: #80675d; font-size: .66rem; line-height: 1.45; }
.cert-editor-guide { display: grid; gap: .55rem; margin-top: .85rem; padding: .8rem .85rem; border: 1px solid rgba(141,54,58,.24); border-radius: 12px; background: #fff9f4; color: #4e3932; box-shadow: 0 2px 8px rgba(73,54,47,.04); }
.cert-guide-head { display: flex; align-items: center; gap: .4rem; color: #7b2329; font-size: .74rem; }
.cert-editor-guide p { margin: 0; color: #6c554c; font-size: .66rem; line-height: 1.45; }
.cert-guide-btn { display: inline-flex; align-items: center; justify-content: center; gap: .4rem; width: 100%; min-height: 36px; padding: .48rem .75rem; border: 1px solid #7b2329; border-radius: 9px; background: #8d363a; color: #fffaf5; font: 700 .7rem/1 system-ui; cursor: pointer; transition: background-color .16s ease, box-shadow .16s ease; }
.cert-guide-btn:hover { background: #74272b; box-shadow: 0 3px 10px rgba(123,35,41,.22); }
.cert-guide-btn:focus-visible { outline: 3px solid rgba(141,54,58,.32); outline-offset: 2px; }
.cert-style-switcher { display: grid; gap: .4rem; padding-top: .5rem; border-top: 1px solid rgba(141,54,58,.14); }
.cert-style-label { color: #765f55; font-size: .64rem; font-weight: 800; }
.cert-style-pills { display: flex; flex-wrap: wrap; gap: .32rem; }
.cert-style-pill { flex: 1 0 auto; min-height: 30px; padding: .35rem .58rem; white-space: nowrap; border: 1px solid #dfc9be; border-radius: 8px; background: #fffdf8; color: #5a3e35; font: 700 .64rem/1 system-ui; cursor: pointer; transition: border-color .15s ease, background-color .15s ease, color .15s ease; }
.cert-style-pill:hover { border-color: #a44955; color: #8d363a; background: #fff3ee; }
.cert-style-pill.active { border-color: #8d363a; background: #8d363a; color: #fffaf5; }
.cert-style-pill:focus-visible { outline: 2px solid rgba(141,54,58,.35); outline-offset: 1px; }
.property-group { margin-top: 1.1rem; border: 1px solid rgba(73,54,47,.13); border-radius: 13px; overflow: visible; background: rgba(255,255,255,.35); box-shadow: 0 4px 14px rgba(73,54,47,.025); }
.property-group--inline { border: 0; border-radius: 0; overflow: visible; background: transparent; }
.property-group--inline .accordion-content { padding: 0; }
.accordion-toggle { width: 100%; display: flex; justify-content: space-between; align-items: center; border: 0; border-left: 3px solid transparent; padding: .85rem .9rem .85rem .78rem; background: #fff8ef; color: #5a3e35; font: inherit; font-size: .78rem; font-weight: 850; letter-spacing: .1em; text-align: left; cursor: pointer; transition: background-color .18s ease,border-color .18s ease,color .18s ease; border-top-left-radius: 12px; border-top-right-radius: 12px; }
.accordion-toggle[aria-expanded='false'] { border-bottom-left-radius: 12px; border-bottom-right-radius: 12px; }
.property-group[data-property-category='button'] .accordion-toggle,.property-group[data-property-category='font'] .accordion-toggle,.property-group[data-property-category='media'] .accordion-toggle { background: #fff5eb; border-left-color: #c98a8f; }
.property-group[data-property-category='layout'] .accordion-toggle,.property-group[data-property-category='visibility'] .accordion-toggle { background: #f7f0e7; border-left-color: #bba694; }
.property-group[data-property-category='effects'] .accordion-toggle,.property-group[data-property-category='interaction'] .accordion-toggle,.property-group[data-property-category='color'] .accordion-toggle { background: #fff8ef; border-left-color: #d9b6b6; }
.property-group[data-property-category='animation'] .accordion-toggle { background: #fff0ed; border-left-color: #b85b69; }
.property-group[data-property-category='advanced'] { display: none !important; }
.property-group[data-property-category='advanced'] .accordion-toggle { background: #f6f4e8; border-left-color: #8a756b; color: #684e45; }
.accordion-toggle[aria-expanded='true'] { color: #8d363a; box-shadow: inset 0 -1px rgba(73,54,47,.08); }
.accordion-content { display: grid; gap: .2rem; padding: .15rem .85rem 1rem; transition: opacity .18s ease, transform .18s ease; }
.accordion-panel-enter-active,.accordion-panel-leave-active { overflow: hidden; transition: opacity .18s ease, transform .18s ease; }.accordion-panel-enter-from,.accordion-panel-leave-to { opacity: 0; transform: translateY(-4px); }
.property-row { display: grid; gap: .72rem; align-items: start; }
.property-row--paired { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.accordion-content .property-field { min-width: 0; margin-top: .78rem; gap: .42rem; }
.accordion-content .property-field > span:first-child { line-height: 1.25; color: #684e45; }
.property-field-meta { display: flex; align-items: center; justify-content: flex-end; gap: .3rem; min-width: 0; margin-top: -.15rem; }.responsive-property-state { flex: 0 0 auto; padding: .16rem .32rem; border: 1px solid rgba(73,54,47,.12); border-radius: 999px; background: #f5eee5; color: #8a756b; font-size: .5rem; font-weight: 800; letter-spacing: .02em; white-space: nowrap; }.responsive-property-state.is-override { border-color: rgba(184,91,105,.28); background: #fff0ed; color: #a44955; }.property-field .reset-override-button { width: auto; min-width: 0; border: 0; border-radius: 5px; padding: .16rem .3rem; background: transparent; color: #a44955; font-size: .5rem; line-height: 1; text-decoration: underline; cursor: pointer; }.property-field .reset-override-button:hover { background: #fff0ed; }
.friendly-style-state { display: flex; align-items: center; justify-content: flex-end; gap: .35rem; margin-top: -.12rem; }.friendly-style-state span { padding: .15rem .34rem; border-radius: 999px; background: #f3ece4; color: #826d63; font-size: .5rem; font-weight: 800; }.friendly-style-state button { width: auto !important; min-height: 24px; border: 0 !important; padding: .15rem .3rem !important; background: transparent !important; color: #a44955 !important; font-size: .5rem; text-decoration: underline; }.friendly-value-note { padding: .38rem .45rem; border-radius: 7px; background: #f7f0e7; color: #806b62 !important; }
.property-field--disabled { opacity: .48; filter: grayscale(.2); position: relative; }
.property-field-disabled-tooltip { position: absolute; z-index: 1200; pointer-events: none; opacity: 0; visibility: hidden; transition: opacity .15s ease, transform .15s ease; white-space: nowrap; font-size: .65rem; font-weight: 600; line-height: 1.25; color: #fff; background: rgba(45, 32, 28, 0.94); padding: .35rem .65rem; border-radius: 6px; border: none; box-shadow: none; top: 50%; left: 50%; transform: translate(-50%, -50%); }
.property-field--disabled:hover .property-field-disabled-tooltip { opacity: 1; visibility: visible; }
.property-field--error :deep(input),.property-field--error :deep(select),.property-field--error :deep(textarea) { border-color: #bd4c4c !important; box-shadow: 0 0 0 2px rgba(189,76,76,.1); }.property-field .property-error { color: #a53f32; }.validation-summary { margin-top: 1rem; padding: .7rem .75rem; border: 1px solid rgba(165,63,50,.22); border-radius: 10px; background: #fff0eb; color: #8d363a; font-size: .7rem; font-weight: 700; line-height: 1.45; }
.empty-properties { color: #8c7568; font-size: .75rem; }
.discard-draft-button { width: 100%; margin-top: 1.25rem; border: 1px solid #d9b6b6; border-radius: 10px; padding: .7rem; background: #fffaf4; color: #8d363a; font-weight: 700; cursor: pointer; }
.save-status { min-height: 1.2em; color: #7b5f3b; font-size: .75rem; }
.canvas-container { min-width: 0; min-height: 0; position: relative; overflow: hidden; background: #ddd6c9; }.canvas-container:focus-visible { outline: 3px solid rgba(184,91,105,.52); outline-offset: -3px; }
.preview-toolbar { position: absolute; z-index: 1001; top: .65rem; left: .75rem; display: flex; align-items: center; gap: .55rem; max-width: calc(100% - 1.5rem); }
.source-indicator, .zoom-control { padding: .35rem .6rem; border: 1px solid rgba(232,222,208,.9); border-radius: 999px; background: rgba(255,255,255,.92); color: #5a3e35; font-size: .68rem; font-weight: 700; }
.zoom-control { display: flex; align-items: center; gap: .35rem; }
.zoom-control select { border: 0; background: transparent; color: inherit; font: inherit; }
.open-source-button { display: inline-flex; align-items: center; justify-content: center; width: 2rem; height: 2rem; padding: 0 0 .12rem; border: 1px solid #e8ded0; border-radius: 50%; background: #fff5eb; color: #8d363a; font-size: 1.4rem; line-height: 1; cursor: pointer; }
.open-design-button { display: grid; place-items: center; width: 2rem; height: 2rem; border: 1px solid #e8ded0; border-radius: 50%; background: #fff5eb; color: #8d363a; cursor: pointer; }
.open-elements-button { display: inline-flex; align-items: center; gap: .32rem; height: 2rem; padding: 0 .68rem; border: 1px solid #e8ded0; border-radius: 999px; background: #fff5eb; color: #8d363a; font-size: .72rem; font-weight: 700; cursor: pointer; transition: background-color .15s ease, color .15s ease, border-color .15s ease; }.open-elements-button:hover { background: #f9eadb; border-color: #d6b69d; }.open-elements-button.active { background: #8d363a; border-color: #8d363a; color: #fffaf4; }
.selection-toolbar { position: absolute; z-index: 1001; top: 3.15rem; left: .75rem; right: .75rem; display: flex; align-items: center; gap: .3rem; width: max-content; max-width: calc(100% - 1.5rem); padding: .38rem .45rem; overflow-x: auto; border: 1px solid rgba(232,222,208,.96); border-radius: 12px; background: rgba(255,253,247,.96); box-shadow: 0 .45rem 1.25rem rgba(73,54,47,.11); color: #5a3e35; scrollbar-width: thin; }.selection-toolbar > span { padding: 0 .35rem; white-space: nowrap; color: #8d5960; font-size: .68rem; font-weight: 800; }.selection-toolbar button { flex: 0 0 auto; min-width: 1.85rem; height: 1.85rem; border: 1px solid rgba(73,54,47,.13); border-radius: 7px; background: #fff8ef; color: #684e45; font-size: .62rem; font-weight: 900; cursor: pointer; }.selection-toolbar button:hover:not(:disabled) { border-color: #c98a8f; background: #fff1e8; color: #8d363a; }.selection-toolbar button:disabled { cursor: not-allowed; opacity: .4; }.selection-spacing { display: flex; align-items: center; gap: .3rem; padding-left: .3rem; color: #80675d; font-size: .6rem; font-weight: 800; }.selection-spacing :deep(.property-input) { width: 4.8rem; }.selection-spacing :deep(input) { border-color: rgba(73,54,47,.17); padding: .34rem .4rem; background: #fff; color: inherit; font: 700 .65rem system-ui; }.selection-spacing :deep(.numeric-scrub) { width: 1.4rem; }
.editor-recovery { position: absolute; z-index: 1002; inset: 4rem auto auto 50%; transform: translateX(-50%); width: min(90%,440px); padding: 1rem; border: 1px solid #d99898; border-radius: 16px; background: #fffaf4; color: #8d363a; box-shadow: 0 1rem 2rem rgba(73,54,47,.15); }
.editor-recovery p { margin: 0 0 .35rem; }.editor-recovery small { display: block; margin-bottom: .75rem; }.editor-recovery button { border: 1px solid #e8ded0; border-radius: 10px; padding: .6rem 1rem; background: #fff5eb; color: #5a3e35; cursor: pointer; }
.canvas-label { position: absolute; z-index: 1000; top: .75rem; right: 1rem; padding: .35rem .55rem; border-radius: 999px; background: rgba(35,28,25,.78); color: #fff; font: 600 .68rem/1 system-ui; letter-spacing: .08em; }
.canvas-scroll { width: 100%; height: calc(100% - 2.2rem); min-width: 0; min-height: 0; overflow-x: auto; overflow-y: auto; touch-action: pan-x pan-y; background: #fff; scrollbar-gutter: stable; }.canvas-scroll.is-panning,.canvas-scroll.is-panning :deep(*) { cursor: grabbing !important; user-select: none !important; }
.preview-frame { position: relative; margin: 3.35rem auto 7rem; background: #fff; box-shadow: 0 1rem 2rem rgba(73,54,47,.12); }
.preview-stage { position: relative; transform-origin: top left; }
.editor-selection-box { position: absolute; z-index: 1499; pointer-events: none; box-sizing: border-box; outline: var(--selection-border, 2px) solid rgba(184,91,105,.78); outline-offset: 0; }
.editor-selection-box.is-primary { outline-width: var(--selection-primary-border, 2.8px); outline-color: rgba(184,91,105,.98); }
.editor-selection-box.is-locked { outline-style: dashed; outline-color: rgba(139,100,65,.95); }
.editor-selection-box.is-hidden { outline-style: dotted; }
.editor-selection-box.is-background { outline-offset: calc(-3px / var(--selection-scale, 1)); }
.editor-resize-overlay { position: absolute; z-index: 1500; pointer-events: none; box-sizing: border-box; }
.editor-resize-handle { position: absolute; width: var(--resize-handle-size, 12px); height: var(--resize-handle-size, 12px); padding: 0; border: var(--resize-handle-border, 2px) solid #b85b69; border-radius: 999px; background: #fff; box-shadow: 0 1px 4px rgba(45,32,28,.28); pointer-events: auto; transform: translate(-50%, -50%); transition: transform .1s ease, background-color .1s ease; }
.editor-resize-handle:hover { background: #fff0ed; transform: translate(-50%, -50%) scale(1.18); }
.editor-resize-handle--nw { top: 0; left: 0; cursor: nwse-resize; }
.editor-resize-handle--ne { top: 0; left: 100%; cursor: nesw-resize; }
.editor-resize-handle--sw { top: 100%; left: 0; cursor: nesw-resize; }
.editor-resize-handle--se { top: 100%; left: 100%; cursor: nwse-resize; }
.editor-rotate-stem { position: absolute; top: 100%; left: 50%; width: var(--resize-handle-border, 2px); height: var(--rotate-handle-offset, 26px); background: rgba(184,91,105,.82); transform: translateX(-50%); pointer-events: none; }
.editor-rotate-handle { position: absolute; top: calc(100% + var(--rotate-handle-offset, 26px)); left: 50%; display: grid; place-items: center; width: var(--rotate-handle-size, 28px); height: var(--rotate-handle-size, 28px); padding: 0; border: var(--resize-handle-border, 2px) solid #b85b69; border-radius: 999px; background: #fff; color: #8d363a; box-shadow: 0 2px 8px rgba(45,32,28,.24); pointer-events: auto; cursor: grab; transform: translate(-50%, 0); transition: transform .1s ease, background-color .1s ease; }
.editor-rotate-handle:hover { background: #fff0ed; transform: translate(-50%, 0) scale(1.1); }
.editor-rotate-handle.is-rotating { cursor: grabbing; background: #8d363a; color: #fff; }
.editor-rotate-icon { width: var(--rotate-icon-size, 15px); height: var(--rotate-icon-size, 15px); }
.editor-rotate-badge { position: absolute; top: calc(100% + var(--rotate-handle-offset, 26px) + var(--rotate-handle-size, 28px) + 6px); left: 50%; padding: 2px 7px; border-radius: 999px; background: #3f2b25; color: #fffaf4; font: 700 12px/1.2 system-ui,sans-serif; white-space: nowrap; transform: translateX(-50%); pointer-events: none; }
.editor-media-pan-overlay { position: absolute; z-index: 1510; pointer-events: none; box-sizing: border-box; outline: 2.5px solid #8d363a; box-shadow: 0 0 0 9999px rgba(32, 22, 18, 0.08); }
.editor-media-pan-grid { position: absolute; inset: 0; pointer-events: none; opacity: 0.45; }
.editor-media-pan-grid span { position: absolute; background: rgba(255, 255, 255, 0.85); box-shadow: 0 0 1px rgba(45, 32, 28, 0.45); }
.editor-media-pan-grid span:nth-child(1) { top: 33.333%; left: 0; right: 0; height: 1px; }
.editor-media-pan-grid span:nth-child(2) { top: 66.666%; left: 0; right: 0; height: 1px; }
.editor-media-pan-grid span:nth-child(3) { left: 33.333%; top: 0; bottom: 0; width: 1px; }
.editor-media-pan-grid span:nth-child(4) { left: 66.666%; top: 0; bottom: 0; width: 1px; }
.editor-media-pan-toolbar { position: absolute; left: 50%; bottom: calc(100% + 10px); transform: translateX(-50%) scale(var(--pan-inv-scale, 1)); transform-origin: bottom center; display: inline-flex; align-items: center; gap: 6px; padding: 5px 8px; border: 1px solid rgba(73, 54, 47, 0.18); border-radius: 999px; background: rgba(255, 253, 247, 0.98); box-shadow: 0 8px 20px rgba(45, 32, 28, 0.18); pointer-events: auto; white-space: nowrap; }
.editor-media-pan-toolbar .pan-pos-readout { padding: 0 4px; color: #7a6056; font: 700 11px/1.1 system-ui, sans-serif; font-variant-numeric: tabular-nums; }
.editor-media-pan-toolbar button { border: 1px solid rgba(73, 54, 47, 0.16); border-radius: 999px; padding: 4px 10px; background: #fff8ef; color: #5a3e35; font: 700 11px/1.1 system-ui, sans-serif; cursor: pointer; }
.editor-media-pan-toolbar button:hover { background: #fff0e5; color: #8d363a; }
.editor-media-pan-toolbar button.is-done { border-color: #8d363a; background: #8d363a; color: #fffaf4; }
.editor-preview-runtime :deep(.editor-media-pan-active) { cursor: grab !important; }
.editor-preview-runtime :deep(.editor-media-pan-active.is-panning) { cursor: grabbing !important; }
.editor-preview-runtime :deep([data-editor-object-id]) { cursor: pointer; outline-offset: 3px; user-select: none; }
.editor-preview-runtime :deep(.snapshot-dynamic-decoration) { pointer-events: auto !important; cursor: pointer; }
.editor-preview-runtime :deep([data-editor-object-id]:not(.editor-preview-selected):hover) { outline: 1px dashed rgba(184,91,105,.55); }
.editor-preview-runtime :deep(.editor-preview-selected) { outline: none; }.editor-preview-runtime :deep(.editor-preview-selected--primary) { outline: none; }
.editor-preview-runtime :deep(.editor-media-drop-target) { outline: 4px solid rgba(172,78,94,.98) !important; outline-offset: 6px !important; border-radius: 9px; background: rgba(255,244,236,.12) !important; box-shadow: 0 0 0 5px rgba(255,255,255,.72),0 0 0 9px rgba(172,78,94,.18); }
.editor-preview-runtime :deep(.editor-preview-locked) { cursor: default; }
.editor-preview-runtime :deep(.editor-preview-hidden) { opacity: 0 !important; visibility: hidden !important; pointer-events: none; }.editor-preview-runtime :deep(.editor-preview-hidden.editor-preview-selected) { opacity: .2 !important; visibility: visible !important; }
.editor-preview-runtime :deep(.editor-inline-text-edit) { min-width: 1ch; cursor: text !important; user-select: text !important; outline: none !important; caret-color: #8d363a; background: transparent !important; }
.editor-preview-runtime :deep(img), .editor-preview-runtime :deep(a) { -webkit-user-drag: none; user-select: none; }
.editor-preview-runtime :deep(.editor-preview-dragging) { cursor: move !important; will-change: translate; }
.editor-preview-runtime :deep(.editor-responsive-stack > *) { grid-area: 1 / 1; }
.editor-preview-runtime :deep(.editor-constraint-x-right) { margin-left: auto; transform-origin: right center; }.editor-preview-runtime :deep(.editor-constraint-x-center) { margin-inline: auto; transform-origin: center center; }.editor-preview-runtime :deep(.editor-constraint-x-stretch) { width: auto; align-self: stretch; }.editor-preview-runtime :deep(.editor-constraint-x-scale) { max-width: 100%; transform-origin: left center; }
.editor-preview-runtime :deep(.editor-constraint-y-bottom) { margin-top: auto; transform-origin: center bottom; }.editor-preview-runtime :deep(.editor-constraint-y-center) { margin-block: auto; transform-origin: center center; }.editor-preview-runtime :deep(.editor-constraint-y-stretch) { height: auto; align-self: stretch; }.editor-preview-runtime :deep(.editor-constraint-y-scale) { max-height: 100%; transform-origin: center top; }
.editor-preview-runtime :deep(.editor-mobile-safe-area) { box-sizing: border-box; max-width: 100%; padding-top: max(env(safe-area-inset-top),0px); padding-right: max(env(safe-area-inset-right),0px); padding-bottom: max(env(safe-area-inset-bottom),0px); padding-left: max(env(safe-area-inset-left),0px); overflow-x: clip; }
.selection-box { position: absolute; z-index: 1100; pointer-events: none; border: 1.5px solid rgba(184,91,105,.92); border-radius: 4px; background: rgba(184,91,105,.035); box-shadow: 0 0 0 1px rgba(255,255,255,.75) inset; }
.editor-context-menu { position: absolute; z-index: 1300; display: grid; width: 215px; margin: 0; padding: .42rem; border: 1px solid rgba(73,54,47,.16); border-radius: 12px; background: rgba(255,253,247,.98); box-shadow: 0 .85rem 2.2rem rgba(73,54,47,.2); list-style: none; }.editor-context-menu button { display: flex; align-items: center; justify-content: space-between; gap: .75rem; width: 100%; border: 0; border-radius: 8px; padding: .55rem .62rem; background: transparent; color: #5a3e35; text-align: left; font: 700 .7rem system-ui; cursor: pointer; }.editor-context-menu button:hover:not(:disabled),.editor-context-menu button:focus-visible { outline: 0; background: #fff1e8; color: #8d363a; }.editor-context-menu button:disabled { cursor: not-allowed; opacity: .4; }.editor-context-menu button.danger { color: #9b3f3f; }.editor-context-menu kbd { color: #a18b80; font: 600 .58rem system-ui; }
.editor-status-bar { position: absolute; z-index: 1003; inset: auto 0 0; display: flex; align-items: stretch; gap: 0; height: 2.2rem; overflow-x: auto; border-top: 1px solid rgba(73,54,47,.14); background: rgba(246,244,232,.98); color: #765f55; scrollbar-width: thin; }.editor-status-bar span { display: flex; align-items: center; gap: .35rem; flex: 0 0 auto; min-width: 82px; padding: 0 .7rem; border-right: 1px solid rgba(73,54,47,.1); white-space: nowrap; font-size: .61rem; }.editor-status-bar strong { color: #9a806f; font-size: .55rem; letter-spacing: .04em; text-transform: uppercase; }.editor-status-bar .performance-status { margin-left: auto; color: #55725d; }
.canvas-container button:focus-visible,.canvas-container select:focus-visible,.canvas-container input:focus-visible,.navigator-toggle:focus-visible,.object-actions button:focus-visible,.accordion-toggle:focus-visible,.inspector-category-nav button:focus-visible,.discard-draft-button:focus-visible,.reset-override-button:focus-visible,.design-system-button:focus-visible,.design-reference-control button:focus-visible,.design-reference-control select:focus-visible { outline: 2px solid #b85b69; outline-offset: 2px; }
.modal-backdrop { position: fixed; z-index: 2000; inset: 0; display: grid; place-items: center; padding: 1rem; background: rgba(73,54,47,.35); }
.media-kind-modal { position: relative; width: min(100%, 580px); min-height: 310px; display: flex; flex-direction: column; justify-content: space-between; gap: 1.35rem; padding: 1.75rem 1.85rem; border: 1px solid rgba(91,67,57,.16); border-radius: 24px; background: #f8f4eb; color: #4e3932; box-shadow: 0 1.5rem 4rem rgba(49,37,32,.26); }
.media-kind-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
.media-kind-eyebrow { color: #b05b68; font-size: .6rem; font-weight: 900; letter-spacing: .14em; text-transform: uppercase; }
.media-kind-header h2 { margin: .18rem 0 .28rem; font: 700 1.45rem/1.12 Georgia, serif; color: #4e3932; }
.media-kind-header p { margin: 0; color: #836d61; font-size: .78rem; line-height: 1.4; }
.media-kind-close { display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border: 1px solid rgba(91,67,57,.14); border-radius: 50%; background: #fffdf8; color: #5a3e35; font-size: .95rem; cursor: pointer; flex: 0 0 auto; }
.media-kind-close:hover { border-color: #b85b69; color: #8f3e4c; }
.media-kind-options { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
.media-kind-card { display: flex; flex-direction: column; align-items: flex-start; gap: .45rem; min-height: 138px; padding: 1.15rem 1.2rem; border: 1px solid rgba(91,67,57,.14); border-radius: 16px; background: #fffdf8; color: #4e3932; text-align: left; cursor: pointer; transition: border-color .15s ease, background-color .15s ease, transform .12s ease, box-shadow .15s ease; }
.media-kind-card:hover { border-color: #b85b69; background: #fff; transform: translateY(-2px); box-shadow: 0 10px 24px rgba(73,54,47,.1); }
.media-kind-badge { display: inline-flex; padding: .24rem .6rem; border-radius: 999px; background: #f4dfe0; color: #8f3e4c; font-size: .64rem; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; }
.media-kind-card strong { font-size: .92rem; font-weight: 800; color: #4e3932; margin-top: .15rem; }
.media-kind-card small { color: #836d61; font-size: .72rem; line-height: 1.35; }
.source-modal { position: relative; width: min(100%,620px); padding: 2rem; border-radius: 24px; background: #f6f4e8; color: #49362f; box-shadow: 0 1.5rem 4rem rgba(73,54,47,.25); }
.source-modal h2 { margin: 0; color: #5a3e35; }.source-modal p { color: #7b5f3b; }.modal-close { position: absolute; top: 1rem; right: 1rem; border: 0; background: transparent; font-size: 1.25rem; color: #7b5f3b; cursor: pointer; }
.source-options { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }.source-options button { display: grid; gap: .55rem; min-height: 140px; border: 1px solid #e8ded0; border-radius: 16px; padding: 1.2rem; background: #fff5eb; color: #5a3e35; text-align: left; cursor: pointer; }.source-options span { color: #7b5f3b; font-size: .85rem; font-weight: 400; }
.unsaved-actions { display: grid; gap: .65rem; }.unsaved-actions button { border: 1px solid #e8ded0; border-radius: 11px; padding: .75rem 1rem; background: #fffaf4; color: #5a3e35; cursor: pointer; font-weight: 700; }.unsaved-actions .primary-action { background: #8d363a; color: #fff; }
.panel-heading-actions { display: flex; align-items: center; gap: .35rem; }.design-system-button { display: inline-flex; align-items: center; gap: .25rem; border: 1px solid rgba(184,91,105,.22); border-radius: 999px; padding: .38rem .5rem; background: #fff1e8; color: #944853; font-size: .58rem; font-weight: 850; cursor: pointer; }.design-reference-control { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: .3rem; align-items: center; margin-bottom: .25rem; padding: .45rem; border: 1px solid rgba(184,91,105,.14); border-radius: 8px; background: #fffaf4; }.design-reference-control > div { min-width: 0; display: grid; gap: .1rem; }.design-reference-control > div small { overflow: hidden; color: #9a786f; font-size: .47rem; text-overflow: ellipsis; white-space: nowrap; }.design-reference-state { width: max-content; max-width: 100%; overflow: hidden; border-radius: 999px; padding: .14rem .3rem; background: #eee6dd; color: #7f6a60; font-size: .48rem; font-weight: 850; text-overflow: ellipsis; white-space: nowrap; }.design-reference-state.is-override { background: #ffe6df; color: #9c4653; }.design-reference-control select { min-width: 0; max-width: 7rem; border: 1px solid rgba(73,54,47,.15); border-radius: 6px; padding: .3rem; background: #fff; color: #684e45; font-size: .5rem; }.design-reference-control select:nth-of-type(2) { grid-column: 1 / -1; max-width: none; }.design-reference-control button { grid-column: 1 / -1; justify-self: end; border: 0; background: transparent; color: #a44955; font-size: .5rem; font-weight: 800; text-decoration: underline; cursor: pointer; }
@media (max-width: 1100px) { .edit-page { --navigator-expanded-width: 210px; --inspector-expanded-width: 330px; }.control-panel { padding-left: 1rem; padding-right: 1rem; } }
@media (max-width: 760px) { .edit-page { --navigator-expanded-height: 28%; --inspector-expanded-height: 40%; display: flex; flex-direction: column; height: 100%; }.navigator-column { flex: 0 0 var(--navigator-expanded-height); width: 100%; max-height: var(--navigator-expanded-height); transition: flex-basis .2s ease, max-height .2s ease, opacity .14s ease, visibility 0s linear; }.navigator-column :deep(.object-navigator) { width: 100%; height: 100%; border-right: 0; border-bottom: 1px solid rgba(73,54,47,.16); }.navigator-collapsed .navigator-column { flex-basis: 0; max-height: 0; transition: flex-basis .2s ease, max-height .2s ease, opacity .12s ease, visibility 0s linear .2s; }.control-panel { flex: 0 0 var(--inspector-expanded-height); max-height: var(--inspector-expanded-height); border-right: 0; border-bottom: 1px solid rgba(73,54,47,.16); transition: flex-basis .2s ease, max-height .2s ease; }.canvas-container { flex: 1 1 32%; min-height: 0; }.canvas-label { display: none; }.preview-toolbar { overflow-x: auto; scrollbar-width: thin; }.source-indicator { max-width: 30vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }.selection-toolbar { top: 3rem; }.editor-status-bar span { min-width: auto; }.editor-status-bar .performance-status { margin-left: 0; }.source-options { grid-template-columns: 1fr; }.property-row--paired { grid-template-columns: 1fr 1fr; } }
</style>
