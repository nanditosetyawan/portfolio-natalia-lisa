import { inject, onUpdated, provide, type InjectionKey } from 'vue'
import { propertyRegistry, readSnapshotPath, resolvePropertyPath } from './propertyRegistry'
import type { EditorSnapshot } from '../types/editorSnapshot'
import { resolveSnapshotObjectDomTargets } from './objectDomTarget'
import { createEditorObject } from './objectRegistry'
import { findSnapshotObjectReference } from './editorInstances'

interface ElementBaseline {
  styles: Map<string, string>
  classes: Map<string, boolean>
}

interface RuntimeScope {
  objects: Map<string, {
    baselines: WeakMap<HTMLElement, ElementBaseline>
    touched: Set<HTMLElement>
  }>
}

const scopes = new WeakMap<HTMLElement, RuntimeScope>()

function scopeFor(root: HTMLElement): RuntimeScope {
  const existing = scopes.get(root)
  if (existing) return existing
  const scope: RuntimeScope = { objects: new Map() }
  scopes.set(root, scope)
  return scope
}

function objectScopeFor(scope: RuntimeScope, objectId: string) {
  const existing = scope.objects.get(objectId)
  if (existing) return existing
  const created = { baselines: new WeakMap<HTMLElement, ElementBaseline>(), touched: new Set<HTMLElement>() }
  scope.objects.set(objectId, created)
  return created
}

function baselineFor(scope: RuntimeScope, objectId: string, element: HTMLElement): ElementBaseline {
  const objectScope = objectScopeFor(scope, objectId)
  const existing = objectScope.baselines.get(element)
  if (existing) return existing
  const baseline: ElementBaseline = { styles: new Map(), classes: new Map() }
  objectScope.baselines.set(element, baseline)
  return baseline
}

function restoreObjectScope(scope: RuntimeScope, objectId: string): void {
  const objectScope = scope.objects.get(objectId)
  if (!objectScope) return
  for (const element of objectScope.touched) {
    if (!element.isConnected) continue
    const baseline = objectScope.baselines.get(element)
    if (!baseline) continue
    for (const [property, value] of baseline.styles) {
      if (value) element.style.setProperty(property, value)
      else element.style.removeProperty(property)
    }
    for (const [className, enabled] of baseline.classes) element.classList.toggle(className, enabled)
    const wrapper = element.parentElement?.classList.contains('profile-image-wrapper') ? element.parentElement : null
    if (wrapper && wrapper.dataset.snapshotZOriginal !== undefined) {
      wrapper.style.zIndex = wrapper.dataset.snapshotZOriginal
      delete wrapper.dataset.snapshotZOriginal
    }
    if (objectId === 'experience-section-bg') {
      const sticky = element.querySelector<HTMLElement>('.exp-sticky-viewport')
      if (sticky && sticky.dataset.snapshotBgOriginal !== undefined) {
        sticky.style.backgroundColor = sticky.dataset.snapshotBgOriginal
        delete sticky.dataset.snapshotBgOriginal
      }
    }
  }
  objectScope.touched.clear()
}

function restoreScope(scope: RuntimeScope): void {
  for (const objectId of scope.objects.keys()) restoreObjectScope(scope, objectId)
}

export function restoreRegisteredSnapshotProperties(root: HTMLElement): void {
  const scope = scopes.get(root)
  if (scope) restoreScope(scope)
}

export function applyRegisteredSnapshotProperties(
  root: HTMLElement,
  snapshot: EditorSnapshot,
  options: { restore?: boolean } = {}
): void {
  const scope = scopeFor(root)
  if (options.restore !== false) restoreScope(scope)

  const objectIds = new Set<string>()
  for (const property of propertyRegistry) {
    const mapping = property.databaseMapping
    if (mapping.kind !== 'snapshot' || !mapping.path.includes('{entityId}')) continue
    const [recordPrefix] = mapping.path.split('{entityId}')
    const record = readSnapshotPath(snapshot, recordPrefix.replace(/\.$/, ''))
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue
    for (const objectId of Object.keys(record as Record<string, unknown>)) objectIds.add(objectId)
  }
  for (const objectId of objectIds) applyRegisteredObjectProperties(root, snapshot, objectId, false)
}

export function applyRegisteredObjectProperties(
  root: HTMLElement,
  snapshot: EditorSnapshot,
  objectId: string,
  restore = true
): void {
  const scope = scopeFor(root)
  if (restore) restoreObjectScope(scope, objectId)
  const targets = resolveSnapshotObjectDomTargets(root, snapshot, objectId)
  if (!targets.length) return
  const reference = findSnapshotObjectReference(snapshot, objectId)
  const editorObject = reference
    ? createEditorObject({
      id: reference.entityId,
      section: reference.section,
      label: reference.label,
      kind: reference.kind,
      isMedia: reference.kind === 'media'
    }, 0)
    : null

  for (const property of propertyRegistry) {
    if (editorObject?.type === 'Button' && (property.propertyKey === 'font.shadow' || property.propertyKey === 'runtime.textAlign')) continue
    if (editorObject?.type === 'Image' && (property.propertyKey === 'effects.shadow' || property.propertyKey === 'media.hover')) continue
    if (editorObject && (!editorObject.capabilities.includes(property.capability) || editorObject.ux?.excludedProperties?.includes(property.propertyKey))) continue
    const mapping = property.databaseMapping
    if (mapping.kind !== 'snapshot' || !mapping.path.includes('{entityId}')) continue
    const path = resolvePropertyPath(property, objectId)
    if (!path) continue
    const rawValue = readSnapshotPath(snapshot, path)
    if (rawValue === undefined) continue
    const value = property.serializer.deserialize(rawValue)
    for (const element of targets) {
      const baseline = baselineFor(scope, objectId, element)
      objectScopeFor(scope, objectId).touched.add(element)
      property.previewUpdater.update({
        element,
        entityId: objectId,
        snapshot,
        setStyle: (styleName, nextValue) => {
          if (!baseline.styles.has(styleName)) baseline.styles.set(styleName, element.style.getPropertyValue(styleName))
          if (nextValue) element.style.setProperty(styleName, nextValue)
          else element.style.removeProperty(styleName)
        },
        toggleClass: (className, enabled) => {
          if (!baseline.classes.has(className)) baseline.classes.set(className, element.classList.contains(className))
          element.classList.toggle(className, enabled)
        }
      }, value)
    }
  }
}

export const SNAPSHOT_DOM_REAPPLY_KEY: InjectionKey<() => void> = Symbol('snapshot-dom-reapply')

export function provideSnapshotDomReapply(reapply: () => void): void {
  provide(SNAPSHOT_DOM_REAPPLY_KEY, reapply)
}

export function useSnapshotDomReapply(): void {
  const reapply = inject(SNAPSHOT_DOM_REAPPLY_KEY, null)
  if (reapply) onUpdated(reapply)
}
