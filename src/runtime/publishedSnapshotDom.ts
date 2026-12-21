import { applyRegisteredSnapshotProperties, restoreRegisteredSnapshotProperties } from '../editor/propertyRuntime'
import type { EditorSnapshot } from '../types/editorSnapshot'
import { applyAnimationRuntime } from './animationRuntime'
import { renderDynamicInstances, syncDecorationLayers } from './dynamicInstanceRuntime'
import { createEditorObject } from '../editor/objectRegistry'
import { applyResponsiveObjectProperties, materializeResponsiveObjectSnapshot, responsiveBreakpointForWidth, restoreResponsiveSnapshotProperties } from '../editor/responsiveLayout'
import { editorSectionLabel } from '../editor/editorInstances'
import { resolveBreakpointWidth } from '../composables/useTouchDesktopMode'

/**
 * Guest styling deliberately delegates to the same metadata registry used by
 * the Editor preview. Adding a registered snapshot property therefore does
 * not require a second Guest-specific mapper.
 */
export function applyPublishedSnapshotDom(root: HTMLElement, snapshot: EditorSnapshot): void {
  restoreRegisteredSnapshotProperties(root)
  restoreResponsiveSnapshotProperties(root)
  renderDynamicInstances(root, snapshot)
  applyRegisteredSnapshotProperties(root, snapshot, { restore: false })
  const breakpoint = responsiveBreakpointForWidth(resolveBreakpointWidth(root))
  for (const [order, entity] of (snapshot.entities ?? []).entries()) {
    const object = createEditorObject({
      id: entity.entityId,
      section: entity.section,
      label: entity.label,
      kind: entity.kind,
      isMedia: entity.kind === 'media'
    }, order)
    applyResponsiveObjectProperties(root, snapshot, object, breakpoint)
  }
  for (const [order, instance] of (snapshot.instances ?? []).entries()) {
    const isDecoration = instance.type === 'decoration'
    const object = createEditorObject({
      id: instance.instanceId,
      section: editorSectionLabel(snapshot, instance.sectionId),
      label: instance.label,
      kind: isDecoration ? 'decoration' : 'media',
      objectType: isDecoration ? 'Container' : 'Image',
      ...(isDecoration
        ? {
          capabilities: ['background', 'position', 'rotate', 'effects', 'media-dimensions', 'advanced'],
          ux: {
            dynamicInstance: true,
            excludedCapabilities: ['container', 'media-insert', 'layout', 'animation', 'hover-animation', 'click-animation', 'scroll-animation', 'text-animation', 'timeline-animation'],
            excludedProperties: ['effects.shadow', 'effects.border', 'effects.radius', 'media.width', 'media.height', 'media.lockAspectRatio'],
            visibleProperties: ['runtime.backgroundColor']
          }
        }
        : {
          ux: { dynamicInstance: true }
        }),
      isMedia: !isDecoration
    }, order)
    applyResponsiveObjectProperties(root, snapshot, object, breakpoint)
    if (isDecoration && breakpoint !== 'desktop') {
      const decorNode = root.querySelector<HTMLElement>(`[data-snapshot-instance-id="${instance.instanceId}"]`)
      const effectiveLayout = materializeResponsiveObjectSnapshot(snapshot, instance.instanceId, breakpoint).layout[instance.instanceId]
      if (decorNode && effectiveLayout) {
        if (typeof effectiveLayout.x === 'number' && Number.isFinite(effectiveLayout.x)) decorNode.dataset.decorBaseX = String(effectiveLayout.x)
        if (typeof effectiveLayout.y === 'number' && Number.isFinite(effectiveLayout.y)) decorNode.dataset.decorBaseY = String(effectiveLayout.y)
        if (typeof effectiveLayout.width === 'number' && Number.isFinite(effectiveLayout.width)) decorNode.dataset.decorBaseW = String(effectiveLayout.width)
        if (typeof effectiveLayout.height === 'number' && Number.isFinite(effectiveLayout.height)) decorNode.dataset.decorBaseH = String(effectiveLayout.height)
      }
    }
  }
  syncDecorationLayers(root)
  applyAnimationRuntime(root, snapshot, { autoplayEntrance: true, respectReducedMotion: true })
}
