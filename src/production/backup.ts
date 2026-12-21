import { designTokenRegistry } from '../editor/designSystemRegistry'
import { serializeEditorSnapshot, validateEditorSnapshot } from '../editor/editorSnapshot'
import { isCertificateDocumentAsset, validateMediaUploadFile } from '../lib/mediaUploadRules'
import { supabaseClient } from '../lib/supabaseClient'
import { isSupabaseConfigured, supabasePublicStorageUrl } from '../lib/supabaseRest'
import {
  editorDraftRepository,
  editorPublishRepository,
  favoriteRepository,
  type FavoriteRecord,
  type RevisionRecord
} from '../repositories/editorRevisionRepository'
import {
  deleteLibraryMedia,
  isManagedLibraryPath,
  listMediaAssetMetadata,
  normalizePortfolioMediaPath,
  PORTFOLIO_MEDIA_BUCKET,
  resolveMediaAssetPreview,
  uploadLibraryMedia
} from '../repositories/mediaRepository'
import { useDesignSystemStore } from '../stores/designSystem'
import type { DraftMediaReference } from '../types/editor'
import type { DesignSystemWorkspace, DesignTheme } from '../types/designSystem'
import type { EditorSnapshot } from '../types/editorSnapshot'
import type { MediaAssetRow } from '../types/mediaLibrary'
import { getRuntimeDiagnostics } from './monitoring'

export interface BackupSnapshotChoice {
  id: string
  label: string
  snapshot: EditorSnapshot
}

export const PRODUCTION_BACKUP_FORMAT = 'tali-temali-production-backup' as const
export const SCOPED_BACKUP_FORMAT = 'tali-temali-scoped-archive' as const
export const PRODUCTION_BACKUP_VERSION = 1 as const

const MAX_JSON_BACKUP_BYTES = 25 * 1024 * 1024
const MAX_ZIP_ARCHIVE_BYTES = 150 * 1024 * 1024
const MAX_ZIP_ENTRIES = 500
const DOWNLOAD_CONCURRENCY = 4
const FETCH_TIMEOUT_MS = 15_000
const MEBIBYTE = 1024 * 1024

export interface BackupMediaManifestEntry {
  assetId: string
  bucket: string | null
  storagePath: string | null
  mimeType: string | null
  locations: Array<'draft' | 'published'>
  sourceUrl?: string | null
  isCertificateDocument?: boolean
}

export interface BackupMediaIndexEntry {
  zipPath: string
  sourceKey: string
  assetIds: string[]
  storagePaths: string[]
  sourceUrls: string[]
  mimeType: 'image/webp' | 'image/gif'
  byteLength: number
  crc32: number
  isCertificateDocument: boolean
}

export interface EmbeddedBackupMediaFile {
  zipPath: string
  bytes: Uint8Array
  mimeType: 'image/webp' | 'image/gif'
  fileName: string
  crc32: number
  isCertificateDocument: boolean
}

export interface EmbeddedBackupMediaBundle {
  byZipPath: Map<string, EmbeddedBackupMediaFile>
  byAssetId: Map<string, EmbeddedBackupMediaFile>
  byStoragePath: Map<string, EmbeddedBackupMediaFile>
  bySourceUrl: Map<string, EmbeddedBackupMediaFile>
  count: number
  totalBytes: number
}

export interface ProductionBackup {
  format: typeof PRODUCTION_BACKUP_FORMAT
  version: typeof PRODUCTION_BACKUP_VERSION
  exportedAt: string
  application: { version: string; buildId: string }
  published: RevisionRecord | null
  drafts: RevisionRecord[]
  favorites: FavoriteRecord[]
  designSystem: DesignSystemWorkspace
  activeTheme: DesignTheme
  designTokens: Record<string, unknown>
  mediaManifest: BackupMediaManifestEntry[]
}

export interface ScopedPortfolioArchive {
  format: typeof SCOPED_BACKUP_FORMAT
  version: typeof PRODUCTION_BACKUP_VERSION
  scope: 'drafts' | 'favorites'
  exportedAt: string
  application: { version: string; buildId: string }
  drafts: RevisionRecord[]
  favorites: FavoriteRecord[]
  mediaManifest: BackupMediaManifestEntry[]
}

export interface BackupValidationResult {
  valid: boolean
  kind: 'production-backup' | 'scoped-archive' | 'editor-snapshot' | 'design-system' | 'unknown'
  errors: string[]
  warnings: string[]
  summary: { drafts: number; favorites: number; published: number; themes: number; mediaReferences: number; bundledMedia: number }
  value?: ProductionBackup | ScopedPortfolioArchive | EditorSnapshot | DesignSystemWorkspace
  embeddedMedia?: EmbeddedBackupMediaBundle
}

export interface BackupProgressEvent {
  phase: 'downloading' | 'packing' | 'checking' | 'uploading' | 'saving'
  current: number
  total: number
  label?: string
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function canonicalSourceKey(bucket: string | null | undefined, storagePath: string | null | undefined, rawUri: string | null | undefined): { key: string; normalizedPath: string | null } {
  const fromPath = bucket === PORTFOLIO_MEDIA_BUCKET && storagePath ? normalizePortfolioMediaPath(storagePath) ?? storagePath.replace(/^\/+/, '') : null
  const fromUri = rawUri ? normalizePortfolioMediaPath(rawUri) : null
  const normalizedPath = fromPath ?? fromUri
  if (normalizedPath) return { key: `storage:${normalizedPath}`, normalizedPath }
  return { key: `url:${(rawUri ?? '').trim()}`, normalizedPath: null }
}

function snapshotMediaLocations(revisions: RevisionRecord[]): BackupMediaManifestEntry[] {
  const assets = new Map<string, BackupMediaManifestEntry>()
  for (const revision of revisions) {
    const location = revision.status === 'published' ? 'published' : 'draft'
    for (const reference of revision.snapshot.media.references) {
      const normalizedPath = reference.bucket === PORTFOLIO_MEDIA_BUCKET && reference.storagePath
        ? (normalizePortfolioMediaPath(reference.storagePath) ?? reference.storagePath)
        : normalizePortfolioMediaPath(reference.uri)
      const current = assets.get(reference.assetId) ?? {
        assetId: reference.assetId,
        bucket: reference.bucket ?? (normalizedPath ? PORTFOLIO_MEDIA_BUCKET : null),
        storagePath: normalizedPath ?? reference.storagePath ?? null,
        mimeType: reference.mimeType ?? null,
        locations: [],
        sourceUrl: reference.uri || null,
        isCertificateDocument: isCertificateDocumentAsset({ storagePath: normalizedPath ?? reference.storagePath, mimeType: reference.mimeType })
      }
      if (!current.locations.includes(location)) current.locations.push(location)
      assets.set(reference.assetId, current)
    }
    for (const card of revision.snapshot.certificateCards ?? []) {
      const cardUrls = [card.thumbnail?.source, ...(card.detailImages ?? []).map((item) => item?.source)]
      for (const rawUrl of cardUrls) {
        const source = typeof rawUrl === 'string' ? rawUrl.trim() : ''
        if (!source) continue
        const normalizedPath = normalizePortfolioMediaPath(source)
        const dedupId = `cert:${normalizedPath ?? source}`
        const current = assets.get(dedupId) ?? {
          assetId: dedupId,
          bucket: normalizedPath ? PORTFOLIO_MEDIA_BUCKET : null,
          storagePath: normalizedPath,
          mimeType: source.toLowerCase().endsWith('.gif') ? 'image/gif' : 'image/webp',
          locations: [],
          sourceUrl: source,
          isCertificateDocument: true
        }
        if (!current.locations.includes(location)) current.locations.push(location)
        assets.set(dedupId, current)
      }
    }
  }
  return [...assets.values()].sort((left, right) => left.assetId.localeCompare(right.assetId))
}

export async function createProductionBackup(): Promise<ProductionBackup> {
  const designSystem = useDesignSystemStore()
  designSystem.initialize()
  const [, published, draftResults, favoriteResults] = await Promise.all([
    designSystem.syncFromCloud(),
    editorPublishRepository.getPublishedRevision(),
    editorDraftRepository.listDrafts(),
    favoriteRepository.listFavorites()
  ])
  const drafts = draftResults.map((result) => clone(result.revision))
  const favorites = favoriteResults.map((result) => clone(result.favorite))
  const allRevisions = [...drafts, ...(published ? [published] : [])]
  const activeTheme = clone(designSystem.activeTheme)
  return {
    format: PRODUCTION_BACKUP_FORMAT,
    version: PRODUCTION_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    application: { version: __APP_VERSION__, buildId: __APP_BUILD_ID__ },
    published: published ? clone(published) : null,
    drafts,
    favorites,
    designSystem: clone(designSystem.workspace),
    activeTheme,
    designTokens: Object.fromEntries(designTokenRegistry.map((token) => [token.id, activeTheme.tokens[token.id]])),
    mediaManifest: snapshotMediaLocations(allRevisions)
  }
}

function suspiciousKeyScan(value: unknown, path = '$', errors: string[] = [], depth = 0): string[] {
  if (depth > 64) {
    errors.push(`${path} exceeds maximum nesting depth.`)
    return errors
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => suspiciousKeyScan(item, `${path}[${index}]`, errors, depth + 1))
    return errors
  }
  if (!isRecord(value)) return errors
  for (const key of Object.getOwnPropertyNames(value)) {
    if (/^(?:access_token|refresh_token|service_role|service_role_key|password|apikey|authorization)$/i.test(key)) errors.push(`${path}.${key} must not contain credentials.`)
    else if (/^(?:__proto__|constructor|prototype)$/i.test(key)) errors.push(`${path}.${key} contains a disallowed object key.`)
    const item = Object.getOwnPropertyDescriptor(value, key)?.value
    suspiciousKeyScan(item, `${path}.${key}`, errors, depth + 1)
  }
  return errors
}

function validateSnapshot(snapshot: unknown, path: string, errors: string[], requirePublishedPaths = false): snapshot is EditorSnapshot {
  const result = validateEditorSnapshot(snapshot)
  if (!result.valid || !result.value) {
    errors.push(...result.errors.map((error) => `${path}: ${error}`))
    return false
  }
  for (const [index, reference] of result.value.media.references.entries()) {
    if (/^(?:data|blob):/i.test(reference.uri)) errors.push(`${path}.media.references[${index}] contains an embedded or transient URL.`)
    if (requirePublishedPaths && (reference.bucket !== PORTFOLIO_MEDIA_BUCKET || !reference.storagePath?.startsWith('published/'))) errors.push(`${path}.media.references[${index}] is not a published/* reference.`)
  }
  return true
}

function validThemeWorkspace(value: unknown, errors: string[]): value is DesignSystemWorkspace {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.themes) || !value.themes.length || typeof value.activeThemeId !== 'string') {
    errors.push('designSystem is invalid or uses an unsupported version.')
    return false
  }
  if (!value.themes.some((theme) => isRecord(theme) && theme.id === value.activeThemeId)) errors.push('designSystem.activeThemeId does not reference an exported Theme.')
  if (value.sectionTemplates !== undefined && !Array.isArray(value.sectionTemplates)) errors.push('designSystem.sectionTemplates must be an array.')
  if (value.componentPresets !== undefined && !Array.isArray(value.componentPresets)) errors.push('designSystem.componentPresets must be an array.')
  for (const [index, theme] of value.themes.entries()) {
    if (!isRecord(theme) || typeof theme.id !== 'string' || typeof theme.name !== 'string' || !isRecord(theme.tokens)) {
      errors.push(`designSystem.themes[${index}] is invalid.`)
      continue
    }
    for (const token of designTokenRegistry) {
      const validationError = token.validate(theme.tokens[token.id] as never)
      if (validationError) errors.push(`designSystem.themes[${index}].tokens.${token.id}: ${validationError}`)
    }
  }
  return errors.length === 0
}

function validateRevisionsAndFavorites(
  drafts: unknown,
  favorites: unknown,
  errors: string[]
): { draftCount: number; favoriteCount: number; draftIds: Set<string> } {
  const draftList = Array.isArray(drafts) ? drafts : []
  const favoriteList = Array.isArray(favorites) ? favorites : []
  if (!Array.isArray(drafts)) errors.push('drafts must be an array.')
  if (!Array.isArray(favorites)) errors.push('favorites must be an array.')
  if (draftList.length > 10) errors.push('Backup exceeds the maximum of 10 Drafts.')
  if (favoriteList.length > 8) errors.push('Backup exceeds the maximum of 8 Favorites.')

  const draftIds = new Set<string>()
  draftList.forEach((candidate, index) => {
    if (!isRecord(candidate) || candidate.status !== 'draft' || typeof candidate.id !== 'string') {
      errors.push(`drafts[${index}] is not a Draft revision.`)
      return
    }
    if (draftIds.has(candidate.id)) errors.push(`drafts[${index}] duplicates revision ${candidate.id}.`)
    draftIds.add(candidate.id)
    validateSnapshot(candidate.snapshot, `drafts[${index}].snapshot`, errors)
  })
  favoriteList.forEach((candidate, index) => {
    if (!isRecord(candidate) || typeof candidate.revision_id !== 'string') errors.push(`favorites[${index}] is invalid.`)
    else if (!draftIds.has(candidate.revision_id)) errors.push(`favorites[${index}] references a Draft not included in this archive.`)
  })
  return { draftCount: draftList.length, favoriteCount: favoriteList.length, draftIds }
}

export function validateBackupValue(input: unknown): BackupValidationResult {
  const baseSummary = { drafts: 0, favorites: 0, published: 0, themes: 0, mediaReferences: 0, bundledMedia: 0 }
  if (!isRecord(input)) return { valid: false, kind: 'unknown', errors: ['Imported data must be a JSON object.'], warnings: [], summary: baseSummary }

  const securityErrors = suspiciousKeyScan(input)
  if (input.format === PRODUCTION_BACKUP_FORMAT) {
    const errors = [...securityErrors]
    const warnings: string[] = []
    if (input.version !== PRODUCTION_BACKUP_VERSION) errors.push(`Unsupported backup version: ${String(input.version)}.`)
    if (typeof input.exportedAt !== 'string' || Number.isNaN(Date.parse(input.exportedAt))) errors.push('exportedAt is invalid.')
    const { draftCount, favoriteCount } = validateRevisionsAndFavorites(input.drafts, input.favorites, errors)

    if (input.published !== null) {
      if (!isRecord(input.published) || input.published.status !== 'published') errors.push('published is not a Published revision.')
      else validateSnapshot(input.published.snapshot, 'published.snapshot', errors, true)
    }

    validThemeWorkspace(input.designSystem, errors)
    if (!Array.isArray(input.mediaManifest)) errors.push('mediaManifest must be an array.')
    else if (input.mediaManifest.some((entry) => !isRecord(entry) || typeof entry.assetId !== 'string')) errors.push('mediaManifest contains an invalid asset entry.')
    if (!input.published) warnings.push('No Published Snapshot is included.')
    if (!draftCount) warnings.push('No Draft revisions are included.')
    const summary = {
      drafts: draftCount,
      favorites: favoriteCount,
      published: input.published ? 1 : 0,
      themes: isRecord(input.designSystem) && Array.isArray(input.designSystem.themes) ? input.designSystem.themes.length : 0,
      mediaReferences: Array.isArray(input.mediaManifest) ? input.mediaManifest.length : 0,
      bundledMedia: 0
    }
    return { valid: errors.length === 0, kind: 'production-backup', errors, warnings, summary, value: errors.length ? undefined : clone(input as unknown as ProductionBackup) }
  }

  if (input.format === SCOPED_BACKUP_FORMAT) {
    const errors = [...securityErrors]
    const warnings: string[] = []
    if (input.version !== PRODUCTION_BACKUP_VERSION) errors.push(`Unsupported archive version: ${String(input.version)}.`)
    if (input.scope !== 'drafts' && input.scope !== 'favorites') errors.push('Scoped archive must specify drafts or favorites.')
    if (typeof input.exportedAt !== 'string' || Number.isNaN(Date.parse(input.exportedAt))) errors.push('exportedAt is invalid.')
    const { draftCount, favoriteCount } = validateRevisionsAndFavorites(input.drafts, input.favorites, errors)
    if (!Array.isArray(input.mediaManifest)) errors.push('mediaManifest must be an array.')
    else if (input.mediaManifest.some((entry) => !isRecord(entry) || typeof entry.assetId !== 'string')) errors.push('mediaManifest contains an invalid asset entry.')
    if (!draftCount) warnings.push('No Draft revisions are included.')
    const summary = {
      drafts: draftCount,
      favorites: favoriteCount,
      published: 0,
      themes: 0,
      mediaReferences: Array.isArray(input.mediaManifest) ? input.mediaManifest.length : 0,
      bundledMedia: 0
    }
    return { valid: errors.length === 0, kind: 'scoped-archive', errors, warnings, summary, value: errors.length ? undefined : clone(input as unknown as ScopedPortfolioArchive) }
  }

  const snapshotErrors: string[] = [...securityErrors]
  if (validateSnapshot(input, 'snapshot', snapshotErrors) && snapshotErrors.length === 0) {
    return { valid: true, kind: 'editor-snapshot', errors: [], warnings: ['Snapshot validated only; no data was imported.'], summary: { ...baseSummary, mediaReferences: input.media.references.length }, value: clone(input) }
  }

  const designErrors: string[] = [...securityErrors]
  if (validThemeWorkspace(input, designErrors) && designErrors.length === 0) {
    return { valid: true, kind: 'design-system', errors: [], warnings: ['Design System backup validated only; no data was imported.'], summary: { ...baseSummary, themes: input.themes.length }, value: clone(input) }
  }

  return { valid: false, kind: 'unknown', errors: ['File is not a supported Portfolio Archive, EditorSnapshot, or Design System workspace.', ...snapshotErrors.slice(0, 3), ...designErrors.slice(0, 3)], warnings: [], summary: baseSummary }
}

export function extractBackupDesignSystem(result: BackupValidationResult): DesignSystemWorkspace | null {
  if (!result.valid || !result.value) return null
  if (result.kind === 'production-backup') return clone((result.value as ProductionBackup).designSystem)
  if (result.kind === 'design-system') return clone(result.value as DesignSystemWorkspace)
  return null
}

function formatBackupDate(value: unknown): string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleDateString()
    : 'Saved'
}

export function listBackupSnapshots(result: BackupValidationResult): BackupSnapshotChoice[] {
  if (!result.valid || !result.value) return []
  if (result.kind === 'editor-snapshot') {
    return [{ id: 'snapshot', label: 'Standalone EditorSnapshot', snapshot: clone(result.value as EditorSnapshot) }]
  }
  if (result.kind !== 'production-backup' && result.kind !== 'scoped-archive') return []
  const archive = result.value as ProductionBackup | ScopedPortfolioArchive
  const choices: BackupSnapshotChoice[] = []
  if ('published' in archive && archive.published) {
    choices.push({
      id: `published-${archive.published.id || archive.published.revision_number}`,
      label: `Published #${archive.published.revision_number} · ${formatBackupDate(archive.published.published_at ?? archive.published.updated_at)}`,
      snapshot: clone(archive.published.snapshot)
    })
  }
  for (const draft of archive.drafts) {
    choices.push({
      id: `draft-${draft.id}`,
      label: `Draft #${draft.revision_number} · ${formatBackupDate(draft.updated_at || draft.created_at)}`,
      snapshot: clone(draft.snapshot)
    })
  }
  return choices
}

async function verifyBackupStorageAsset(bucket: string, storagePath: string, assetId: string): Promise<void> {
  const url = supabasePublicStorageUrl(bucket, storagePath)
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), 8000)
  try {
    let response = await fetch(url, { method: 'HEAD', cache: 'no-store', signal: controller.signal })
    if (response.status === 405) {
      await response.body?.cancel?.().catch(() => undefined)
      response = await fetch(url, { method: 'GET', cache: 'no-store', headers: { Range: 'bytes=0-0' }, signal: controller.signal })
    }
    await response.body?.cancel?.().catch(() => undefined)
    if (!response.ok) {
      throw new Error(`Referenced Storage media ${assetId} (${storagePath}) was not found (${response.status}).`)
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Referenced Storage media')) throw error
    throw new Error(`Could not verify referenced Storage media ${assetId} (${storagePath}). Check network or Storage access and retry.`)
  } finally {
    globalThis.clearTimeout(timer)
  }
}

interface SnapshotUploadItem {
  dedupKey: string
  bundled: EmbeddedBackupMediaFile
  assetIds: string[]
  storagePaths: string[]
  sourceUrls: string[]
  isCertificateDocument: boolean
}

function findBundledFileForTarget(
  bundle: EmbeddedBackupMediaBundle,
  assetId: string | null,
  storagePath: string | null,
  sourceUrl: string | null
): EmbeddedBackupMediaFile | null {
  if (storagePath) {
    const normalized = normalizePortfolioMediaPath(storagePath) ?? storagePath.replace(/^\/+/, '')
    const hit = bundle.byStoragePath.get(normalized)
    if (hit) return hit
  }
  if (sourceUrl) {
    const normalizedFromUrl = normalizePortfolioMediaPath(sourceUrl)
    if (normalizedFromUrl) {
      const hit = bundle.byStoragePath.get(normalizedFromUrl)
      if (hit) return hit
    }
    const urlHit = bundle.bySourceUrl.get(sourceUrl.trim())
    if (urlHit) return urlHit
  }
  if (assetId) {
    const idHit = bundle.byAssetId.get(assetId)
    if (idHit) return idHit
  }
  return null
}

function buildSnapshotUploadPlan(
  candidate: EditorSnapshot,
  bundle: EmbeddedBackupMediaBundle | undefined,
  existingLibraryById: Map<string, MediaAssetRow>
): {
  uploadQueue: SnapshotUploadItem[]
  storageChecks: Map<string, () => Promise<void>>
} {
  const queueByZipPath = new Map<string, SnapshotUploadItem>()
  const storageChecks = new Map<string, () => Promise<void>>()

  for (const reference of candidate.media.references) {
    const bundled = bundle
      ? findBundledFileForTarget(bundle, reference.assetId, reference.storagePath ?? null, reference.uri)
      : null

    if (bundled) {
      const existingRow = existingLibraryById.get(reference.assetId)
      const sameAccountReusable = Boolean(
        existingRow
        && existingRow.storage_bucket === PORTFOLIO_MEDIA_BUCKET
        && isManagedLibraryPath(existingRow.storage_path)
      )
      if (sameAccountReusable && existingRow?.storage_path && isSupabaseConfigured()) {
        const key = `${PORTFOLIO_MEDIA_BUCKET}:${existingRow.storage_path}`
        if (!storageChecks.has(key)) {
          storageChecks.set(key, () => verifyBackupStorageAsset(PORTFOLIO_MEDIA_BUCKET, existingRow.storage_path as string, reference.assetId))
        }
        continue
      }

      const item = queueByZipPath.get(bundled.zipPath) ?? {
        dedupKey: bundled.zipPath,
        bundled,
        assetIds: [],
        storagePaths: [],
        sourceUrls: [],
        isCertificateDocument: bundled.isCertificateDocument && bundled.mimeType === 'image/webp'
      }
      if (!item.assetIds.includes(reference.assetId)) item.assetIds.push(reference.assetId)
      const normalizedRefPath = reference.storagePath ? (normalizePortfolioMediaPath(reference.storagePath) ?? reference.storagePath) : normalizePortfolioMediaPath(reference.uri)
      if (normalizedRefPath && !item.storagePaths.includes(normalizedRefPath)) item.storagePaths.push(normalizedRefPath)
      if (reference.uri && !item.sourceUrls.includes(reference.uri)) item.sourceUrls.push(reference.uri)
      if (isCertificateDocumentAsset({ storagePath: reference.storagePath, mimeType: reference.mimeType })) {
        item.isCertificateDocument = bundled.mimeType === 'image/webp'
      }
      queueByZipPath.set(bundled.zipPath, item)
      continue
    }

    if (reference.storagePath && isSupabaseConfigured()) {
      const cacheKey = `${reference.bucket}:${reference.storagePath}`
      if (!storageChecks.has(cacheKey)) {
        storageChecks.set(cacheKey, () => verifyBackupStorageAsset(reference.bucket as string, reference.storagePath as string, reference.assetId))
      }
    }
  }

  for (const card of candidate.certificateCards ?? []) {
    const urls = [card.thumbnail?.source, ...(card.detailImages ?? []).map((entry) => entry?.source)]
    for (const rawUrl of urls) {
      const sourceUrl = typeof rawUrl === 'string' ? rawUrl.trim() : ''
      if (!sourceUrl || /^(?:data|blob):/i.test(sourceUrl)) continue
      const normalizedPath = normalizePortfolioMediaPath(sourceUrl)
      const bundled = bundle ? findBundledFileForTarget(bundle, null, normalizedPath, sourceUrl) : null
      if (!bundled) {
        if (normalizedPath && isSupabaseConfigured()) {
          const cacheKey = `${PORTFOLIO_MEDIA_BUCKET}:${normalizedPath}`
          if (!storageChecks.has(cacheKey)) {
            storageChecks.set(cacheKey, () => verifyBackupStorageAsset(PORTFOLIO_MEDIA_BUCKET, normalizedPath, card.id))
          }
        }
        continue
      }
      const item = queueByZipPath.get(bundled.zipPath) ?? {
        dedupKey: bundled.zipPath,
        bundled,
        assetIds: [],
        storagePaths: [],
        sourceUrls: [],
        isCertificateDocument: bundled.mimeType === 'image/webp'
      }
      if (normalizedPath && !item.storagePaths.includes(normalizedPath)) item.storagePaths.push(normalizedPath)
      if (!item.sourceUrls.includes(sourceUrl)) item.sourceUrls.push(sourceUrl)
      if (bundled.mimeType === 'image/webp') item.isCertificateDocument = true
      queueByZipPath.set(bundled.zipPath, item)
    }
  }

  return { uploadQueue: [...queueByZipPath.values()], storageChecks }
}

function applyRemappedMediaToSnapshot(
  candidate: EditorSnapshot,
  assetIdMap: Map<string, { row: MediaAssetRow; previewUrl: string }>,
  urlMap: Map<string, { row: MediaAssetRow; previewUrl: string }>
): void {
  const seenRefAssetIds = new Set<string>()
  const nextReferences = []
  for (const reference of candidate.media.references) {
    const remapped = assetIdMap.get(reference.assetId)
      ?? (reference.storagePath ? urlMap.get(normalizePortfolioMediaPath(reference.storagePath) ?? reference.storagePath) : undefined)
      ?? (reference.uri ? urlMap.get(normalizePortfolioMediaPath(reference.uri) ?? reference.uri) : undefined)
    const nextAssetId = remapped ? remapped.row.id : reference.assetId
    if (seenRefAssetIds.has(nextAssetId)) continue
    seenRefAssetIds.add(nextAssetId)
    if (remapped) {
      nextReferences.push({
        ...reference,
        assetId: remapped.row.id,
        bucket: PORTFOLIO_MEDIA_BUCKET,
        storagePath: remapped.row.storage_path ?? reference.storagePath,
        uri: remapped.row.storage_path ?? reference.uri,
        mimeType: remapped.row.mime_type || reference.mimeType,
        width: remapped.row.width ?? reference.width,
        height: remapped.row.height ?? reference.height
      })
    } else {
      nextReferences.push(reference)
    }
  }
  candidate.media.references = nextReferences

  for (const assignment of candidate.media.assignments) {
    const remapped = assetIdMap.get(assignment.assetId)
    if (remapped) assignment.assetId = remapped.row.id
  }

  for (const background of Object.values(candidate.backgrounds)) {
    if (background?.imageAssetId) {
      const remapped = assetIdMap.get(background.imageAssetId)
      if (remapped) background.imageAssetId = remapped.row.id
    }
  }

  for (const card of candidate.certificateCards ?? []) {
    if (card.thumbnail?.source) {
      const key = normalizePortfolioMediaPath(card.thumbnail.source) ?? card.thumbnail.source.trim()
      const remapped = urlMap.get(key) ?? urlMap.get(card.thumbnail.source.trim())
      if (remapped) card.thumbnail.source = remapped.previewUrl
    }
    for (const detail of card.detailImages ?? []) {
      if (!detail?.source) continue
      const key = normalizePortfolioMediaPath(detail.source) ?? detail.source.trim()
      const remapped = urlMap.get(key) ?? urlMap.get(detail.source.trim())
      if (remapped) detail.source = remapped.previewUrl
    }
  }
}

export async function importBackupSnapshotAsDraft(
  snapshot: EditorSnapshot,
  options?: {
    embeddedMedia?: EmbeddedBackupMediaBundle
    onProgress?: (progress: BackupProgressEvent) => void
  }
): Promise<{ revisionId: string; revisionNumber: number; uploadedMediaCount: number }> {
  const validation = validateEditorSnapshot(snapshot)
  if (!validation.valid || !validation.value) {
    throw new Error(validation.errors[0] || 'Snapshot failed validation.')
  }
  const candidate = clone(validation.value)
  const seenAssets = new Set<string>()

  for (const reference of candidate.media.references) {
    if (seenAssets.has(reference.assetId)) {
      throw new Error(`Duplicate media reference ${reference.assetId} in snapshot.`)
    }
    seenAssets.add(reference.assetId)
    if (/^(?:data|blob):/i.test(reference.uri)) {
      throw new Error(`Media ${reference.assetId} contains an unsupported embedded or browser-local URL.`)
    }
    if (reference.storagePath && (reference.bucket !== PORTFOLIO_MEDIA_BUCKET || reference.storagePath.startsWith('/') || reference.storagePath.includes('..') || reference.storagePath.includes('\\'))) {
      throw new Error(`Media ${reference.assetId} points to an invalid Storage path.`)
    }
  }

  const currentDraftCount = await editorDraftRepository.countDrafts()
  if (currentDraftCount >= 10) {
    throw new Error('Maximum 10 Drafts reached. Delete an existing Draft in Draft Library before importing.')
  }

  const existingLibraryById = new Map<string, MediaAssetRow>()
  if (options?.embeddedMedia && options.embeddedMedia.count > 0) {
    const rows = await listMediaAssetMetadata().catch(() => [])
    for (const row of rows) existingLibraryById.set(row.id, row)
  }

  const { uploadQueue, storageChecks } = buildSnapshotUploadPlan(candidate, options?.embeddedMedia, existingLibraryById)

  if (uploadQueue.length > 0 && isSupabaseConfigured()) {
    const { data, error } = await supabaseClient.auth.getSession()
    if (error || !data.session?.user?.id) {
      throw new Error('Sign in as Admin before importing and uploading bundled images.')
    }
  }

  options?.onProgress?.({ phase: 'checking', current: 0, total: uploadQueue.length })
  if (storageChecks.size) {
    await Promise.all([...storageChecks.values()].map((check) => check()))
  }

  const uploadedRows: MediaAssetRow[] = []
  const assetIdMap = new Map<string, { row: MediaAssetRow; previewUrl: string }>()
  const urlMap = new Map<string, { row: MediaAssetRow; previewUrl: string }>()

  try {
    for (let index = 0; index < uploadQueue.length; index += 1) {
      const item = uploadQueue[index]!
      options?.onProgress?.({
        phase: 'uploading',
        current: index,
        total: uploadQueue.length,
        label: item.bundled.fileName
      })
      const file = new File([new Uint8Array(item.bundled.bytes)], item.bundled.fileName, { type: item.bundled.mimeType })
      const uploaded = await uploadLibraryMedia(file, {
        category: item.isCertificateDocument && item.bundled.mimeType === 'image/webp' ? 'document' : 'library'
      })
      uploadedRows.push(uploaded.row)
      const mapped = { row: uploaded.row, previewUrl: uploaded.previewUrl }
      for (const oldAssetId of item.assetIds) assetIdMap.set(oldAssetId, mapped)
      for (const oldStoragePath of item.storagePaths) urlMap.set(oldStoragePath, mapped)
      for (const oldSourceUrl of item.sourceUrls) urlMap.set(oldSourceUrl, mapped)
      options?.onProgress?.({
        phase: 'uploading',
        current: index + 1,
        total: uploadQueue.length,
        label: item.bundled.fileName
      })
    }

    if (uploadQueue.length > 0) {
      applyRemappedMediaToSnapshot(candidate, assetIdMap, urlMap)
    }

    const postRemapValidation = validateEditorSnapshot(candidate)
    if (!postRemapValidation.valid || !postRemapValidation.value) {
      throw new Error(postRemapValidation.errors[0] || 'Remapped snapshot failed validation.')
    }

    options?.onProgress?.({ phase: 'saving', current: uploadQueue.length, total: uploadQueue.length })
    const published = await editorPublishRepository.getPublishedRevision().catch(() => null)
    candidate.revision = {
      baseRevisionNumber: published?.revision_number ?? null,
      draftRevisionNumber: null
    }

    const mediaReferences: DraftMediaReference[] = candidate.media.references
      .filter((reference) => Boolean(reference.bucket && reference.storagePath))
      .map((reference) => {
        const uploadedPreview = assetIdMap.get(reference.assetId)?.previewUrl
        return {
          assetId: reference.assetId,
          bucket: reference.bucket as string,
          storagePath: reference.storagePath as string,
          mimeType: reference.mimeType ?? '',
          width: reference.width ?? 0,
          height: reference.height ?? 0,
          ...(uploadedPreview?.startsWith('blob:') ? { previewUrl: uploadedPreview } : {})
        }
      })

    const saved = await editorDraftRepository.saveDraft({
      snapshot: candidate,
      mediaReferences,
      expectedBaseRevision: published?.revision_number ?? null,
      createNew: true
    })
    return { revisionId: saved.revision.id, revisionNumber: saved.revision.revision_number, uploadedMediaCount: uploadedRows.length }
  } catch (error) {
    await Promise.all(uploadedRows.map((row) => deleteLibraryMedia(row).catch(() => undefined)))
    throw error
  }
}

function u16(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff])
}

function u32(value: number): Uint8Array {
  return new Uint8Array([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff])
}

function concat(parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let offset = 0
  for (const part of parts) { output.set(part, offset); offset += part.length }
  return output
}

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = (crc >>> 8) ^ (crcTable[(crc ^ byte) & 0xff] ?? 0)
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(value = new Date()): { date: number; time: number } {
  const year = Math.max(1980, value.getFullYear())
  return {
    date: ((year - 1980) << 9) | ((value.getMonth() + 1) << 5) | value.getDate(),
    time: (value.getHours() << 11) | (value.getMinutes() << 5) | Math.floor(value.getSeconds() / 2)
  }
}

function sanitizeZipEntryPath(rawName: string): string {
  const normalized = rawName.replaceAll('\\', '/').replace(/^\/+/, '').replace(/\/{2,}/g, '/')
  if (!normalized || normalized.includes('\0') || normalized.includes(':') || normalized.endsWith('/')) {
    throw new Error(`Unsafe ZIP entry path: "${rawName}".`)
  }
  const segments = normalized.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`Unsafe ZIP traversal segment in "${rawName}".`)
  }
  return segments.map((segment) => segment.replace(/[^a-zA-Z0-9._-]/g, '-')).join('/')
}

export function createZipArchive(entries: Array<{ name: string; content: string | Uint8Array }>): Blob {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0
  const timestamp = dosDateTime()
  const seenNames = new Set<string>()

  for (const entry of entries) {
    const safePath = sanitizeZipEntryPath(entry.name)
    if (seenNames.has(safePath)) throw new Error(`Duplicate ZIP entry "${safePath}".`)
    seenNames.add(safePath)
    const name = encoder.encode(safePath)
    const content = typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content
    const checksum = crc32(content)
    const local = concat([u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(timestamp.time), u16(timestamp.date), u32(checksum), u32(content.length), u32(content.length), u16(name.length), u16(0), name, content])
    localParts.push(local)
    const central = concat([u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(timestamp.time), u16(timestamp.date), u32(checksum), u32(content.length), u32(content.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name])
    centralParts.push(central)
    offset += local.length
  }
  const central = concat(centralParts)
  const end = concat([u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(central.length), u32(offset), u16(0)])
  const archive = concat([...localParts, central, end])
  const blobBytes = new Uint8Array(archive.length)
  blobBytes.set(archive)
  return new Blob([blobBytes.buffer], { type: 'application/zip' })
}

function readU16(view: DataView, offset: number): number { return view.getUint16(offset, true) }
function readU32(view: DataView, offset: number): number { return view.getUint32(offset, true) }

function assertSafeArchiveEntryName(name: string): string {
  if (!name || name.includes('\0') || name.includes('\\') || name.includes(':') || name.startsWith('/') || name.endsWith('/')) {
    throw new Error(`ZIP contains disallowed path: "${name}".`)
  }
  const segments = name.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`ZIP contains unsafe path traversal: "${name}".`)
  }
  return name
}

function extractBackupEntries(bytes: Uint8Array): Map<string, Uint8Array> {
  if (bytes.length > MAX_ZIP_ARCHIVE_BYTES) throw new Error('ZIP exceeds the 150 MB archive limit.')
  if (bytes.length < 22) throw new Error('ZIP archive is too small or truncated.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let endOffset = -1
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65_557); offset -= 1) {
    if (readU32(view, offset) === 0x06054b50) { endOffset = offset; break }
  }
  if (endOffset < 0) throw new Error('ZIP end record was not found.')
  const diskNumber = readU16(view, endOffset + 4)
  const centralDisk = readU16(view, endOffset + 6)
  const diskEntries = readU16(view, endOffset + 8)
  const count = readU16(view, endOffset + 10)
  const centralSize = readU32(view, endOffset + 12)
  let centralOffset = readU32(view, endOffset + 16)
  if (diskNumber !== 0 || centralDisk !== 0 || diskEntries !== count) {
    throw new Error('Multi-disk ZIP archives are not supported.')
  }
  if (count > MAX_ZIP_ENTRIES) throw new Error(`ZIP contains too many entries (max ${MAX_ZIP_ENTRIES}).`)
  if (centralOffset + centralSize > endOffset) throw new Error('ZIP central directory bounds are invalid.')

  const entries = new Map<string, Uint8Array>()
  for (let index = 0; index < count; index += 1) {
    if (centralOffset + 46 > endOffset || readU32(view, centralOffset) !== 0x02014b50) throw new Error('ZIP central directory is invalid.')
    const method = readU16(view, centralOffset + 10)
    const checksum = readU32(view, centralOffset + 16)
    const compressedSize = readU32(view, centralOffset + 20)
    const size = readU32(view, centralOffset + 24)
    const nameLength = readU16(view, centralOffset + 28)
    const extraLength = readU16(view, centralOffset + 30)
    const commentLength = readU16(view, centralOffset + 32)
    const localOffset = readU32(view, centralOffset + 42)
    if (centralOffset + 46 + nameLength + extraLength + commentLength > endOffset) throw new Error('ZIP central entry exceeds archive bounds.')
    if (method !== 0 || compressedSize !== size) throw new Error('Compressed ZIP imports are not supported; use an app-generated package.')

    const name = assertSafeArchiveEntryName(decoder.decode(bytes.slice(centralOffset + 46, centralOffset + 46 + nameLength)))
    if (entries.has(name)) throw new Error(`ZIP contains duplicate entry "${name}".`)

    if (localOffset + 30 > centralOffset || readU32(view, localOffset) !== 0x04034b50) throw new Error('ZIP local entry is invalid.')
    if (readU16(view, localOffset + 8) !== 0) throw new Error('Compressed ZIP entries are not supported.')
    const localNameLength = readU16(view, localOffset + 26)
    const localExtraLength = readU16(view, localOffset + 28)
    const localName = decoder.decode(bytes.slice(localOffset + 30, localOffset + 30 + localNameLength))
    if (localName !== name) throw new Error(`ZIP header mismatch on entry "${name}".`)

    const start = localOffset + 30 + localNameLength + localExtraLength
    if (start + size > centralOffset) throw new Error(`ZIP entry "${name}" overflows central directory.`)
    const content = bytes.slice(start, start + size)
    if (crc32(content) !== checksum) throw new Error(`ZIP integrity check failed for "${name}".`)
    entries.set(name, content)
    centralOffset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function detectImageMimeFromBytes(bytes: Uint8Array): 'image/webp' | 'image/gif' | null {
  if (
    bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  if (
    bytes.length >= 6
    && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38
    && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
  ) {
    return 'image/gif'
  }
  return null
}

function validateAndDecodeJsonEntry(name: string, bytes: Uint8Array, securityErrors: string[]): unknown {
  if (bytes.byteLength > MAX_JSON_BACKUP_BYTES) throw new Error(`${name} exceeds the 25 MB JSON size limit.`)
  const parsed = JSON.parse(decoder.decode(bytes)) as unknown
  suspiciousKeyScan(parsed, name, securityErrors)
  return parsed
}

function emptyEmbeddedMediaBundle(): EmbeddedBackupMediaBundle {
  return {
    byZipPath: new Map(),
    byAssetId: new Map(),
    byStoragePath: new Map(),
    bySourceUrl: new Map(),
    count: 0,
    totalBytes: 0
  }
}

function buildValidatedEmbeddedMedia(
  entries: Map<string, Uint8Array>,
  mediaIndexRaw: unknown,
  errors: string[]
): EmbeddedBackupMediaBundle {
  const bundle = emptyEmbeddedMediaBundle()
  const indexByZipPath = new Map<string, BackupMediaIndexEntry>()

  if (mediaIndexRaw !== undefined) {
    if (!Array.isArray(mediaIndexRaw)) {
      errors.push('media-index.json must be an array.')
      return bundle
    }
    for (const [idx, item] of mediaIndexRaw.entries()) {
      if (!isRecord(item) || typeof item.zipPath !== 'string' || (item.mimeType !== 'image/webp' && item.mimeType !== 'image/gif')) {
        errors.push(`media-index.json[${idx}] is invalid.`)
        continue
      }
      if (!item.zipPath.startsWith('media/')) {
        errors.push(`media-index.json[${idx}].zipPath must start with "media/".`)
        continue
      }
      indexByZipPath.set(item.zipPath, item as unknown as BackupMediaIndexEntry)
      const entryBytes = entries.get(item.zipPath)
      if (!entryBytes) {
        errors.push(`ZIP is missing bundled media file "${item.zipPath}".`)
        continue
      }
      if (typeof item.byteLength === 'number' && entryBytes.byteLength !== item.byteLength) {
        errors.push(`Bundled media "${item.zipPath}" length mismatch.`)
      }
      if (typeof item.crc32 === 'number' && crc32(entryBytes) !== item.crc32) {
        errors.push(`Bundled media "${item.zipPath}" checksum mismatch.`)
      }
    }
  }

  for (const [entryName, entryBytes] of entries) {
    if (!entryName.startsWith('media/')) continue
    if (!/^media\/[a-zA-Z0-9._/-]+$/.test(entryName)) {
      errors.push(`Bundled media path "${entryName}" contains invalid characters.`)
      continue
    }
    if (entryBytes.byteLength === 0) {
      errors.push(`Bundled media file "${entryName}" is empty.`)
      continue
    }
    const detectedMime = detectImageMimeFromBytes(entryBytes)
    if (!detectedMime) {
      errors.push(`Bundled media file "${entryName}" is not a valid WEBP or GIF image.`)
      continue
    }
    const extension = entryName.split('.').pop()?.toLowerCase() ?? ''
    const expectedExt = detectedMime === 'image/gif' ? 'gif' : 'webp'
    if (extension !== expectedExt) {
      errors.push(`Bundled media file "${entryName}" extension does not match ${detectedMime}.`)
      continue
    }
    const maxBytes = detectedMime === 'image/gif' ? 10 * MEBIBYTE : 2 * MEBIBYTE
    if (entryBytes.byteLength > maxBytes) {
      errors.push(`Bundled media file "${entryName}" exceeds the ${detectedMime === 'image/gif' ? '10MB' : '2MB'} limit.`)
      continue
    }
    const indexMeta = indexByZipPath.get(entryName)
    if (indexMeta && indexMeta.mimeType !== detectedMime) {
      errors.push(`Bundled media file "${entryName}" does not match declared MIME ${indexMeta.mimeType}.`)
      continue
    }

    const fileName = entryName.split('/').pop() || `asset.${expectedExt}`
    const fileRecord: EmbeddedBackupMediaFile = {
      zipPath: entryName,
      bytes: entryBytes,
      mimeType: detectedMime,
      fileName,
      crc32: crc32(entryBytes),
      isCertificateDocument: Boolean(indexMeta?.isCertificateDocument || isCertificateDocumentAsset({
        storagePath: entryName.slice('media/'.length),
        mimeType: detectedMime
      }))
    }
    bundle.byZipPath.set(entryName, fileRecord)
    bundle.count += 1
    bundle.totalBytes += entryBytes.byteLength

    if (indexMeta) {
      for (const id of Array.isArray(indexMeta.assetIds) ? indexMeta.assetIds : []) {
        if (typeof id === 'string' && id) bundle.byAssetId.set(id, fileRecord)
      }
      for (const path of Array.isArray(indexMeta.storagePaths) ? indexMeta.storagePaths : []) {
        if (typeof path === 'string' && path) bundle.byStoragePath.set(path.replace(/^\/+/, ''), fileRecord)
      }
      for (const url of Array.isArray(indexMeta.sourceUrls) ? indexMeta.sourceUrls : []) {
        if (typeof url === 'string' && url) bundle.bySourceUrl.set(url.trim(), fileRecord)
      }
    } else {
      const candidateStoragePath = entryName.slice('media/'.length)
      if (/^(?:draft|published|portfolio)\//i.test(candidateStoragePath)) {
        bundle.byStoragePath.set(candidateStoragePath, fileRecord)
      }
    }
  }

  return bundle
}

export async function validateBackupFile(file: File): Promise<BackupValidationResult> {
  const emptySummary = { drafts: 0, favorites: 0, published: 0, themes: 0, mediaReferences: 0, bundledMedia: 0 }
  try {
    const isLikelyZip = file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed'
    if (!isLikelyZip && file.size > MAX_JSON_BACKUP_BYTES) {
      return { valid: false, kind: 'unknown', errors: ['JSON file exceeds the 25 MB validation limit.'], warnings: [], summary: emptySummary }
    }
    if (file.size > MAX_ZIP_ARCHIVE_BYTES) {
      return { valid: false, kind: 'unknown', errors: ['ZIP archive exceeds the 150 MB validation limit.'], warnings: [], summary: emptySummary }
    }

    const bytes = new Uint8Array(await file.arrayBuffer())
    const isZipBytes = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b
    if (!isZipBytes) {
      if (bytes.byteLength > MAX_JSON_BACKUP_BYTES) {
        return { valid: false, kind: 'unknown', errors: ['JSON file exceeds the 25 MB validation limit.'], warnings: [], summary: emptySummary }
      }
      return validateBackupValue(JSON.parse(decoder.decode(bytes)) as unknown)
    }

    const entries = extractBackupEntries(bytes)
    const manifestEntry = entries.get('backup.json')
    if (!manifestEntry) {
      throw new Error('ZIP does not contain backup.json.')
    }

    const securityErrors: string[] = []
    const parsedManifest = validateAndDecodeJsonEntry('backup.json', manifestEntry, securityErrors)
    for (const auxiliaryJson of ['drafts.json', 'favorites.json', 'media-index.json']) {
      const auxBytes = entries.get(auxiliaryJson)
      if (auxBytes) validateAndDecodeJsonEntry(auxiliaryJson, auxBytes, securityErrors)
    }

    const baseResult = validateBackupValue(parsedManifest)
    if (securityErrors.length) {
      for (const err of securityErrors) if (!baseResult.errors.includes(err)) baseResult.errors.unshift(err)
      baseResult.valid = false
    }

    const mediaIndexBytes = entries.get('media-index.json')
    const mediaIndexParsed = mediaIndexBytes ? (JSON.parse(decoder.decode(mediaIndexBytes)) as unknown) : undefined
    const mediaErrors: string[] = []
    const embeddedMedia = buildValidatedEmbeddedMedia(entries, mediaIndexParsed, mediaErrors)

    if (mediaErrors.length) {
      baseResult.errors.push(...mediaErrors)
      baseResult.valid = false
    }

    baseResult.summary.bundledMedia = embeddedMedia.count
    baseResult.embeddedMedia = embeddedMedia

    if (baseResult.valid && (baseResult.kind === 'production-backup' || baseResult.kind === 'scoped-archive')) {
      const archive = baseResult.value as ProductionBackup | ScopedPortfolioArchive
      const revisions = [...archive.drafts, ...('published' in archive && archive.published ? [archive.published] : [])]
      let missingBundledTargets = 0
      for (const rev of revisions) {
        for (const ref of rev.snapshot.media.references) {
          if (!findBundledFileForTarget(embeddedMedia, ref.assetId, ref.storagePath ?? null, ref.uri)) {
            if (ref.storagePath || ref.uri) missingBundledTargets += 1
          }
        }
        for (const card of rev.snapshot.certificateCards ?? []) {
          for (const raw of [card.thumbnail?.source, ...(card.detailImages ?? []).map((entry) => entry?.source)]) {
            const url = typeof raw === 'string' ? raw.trim() : ''
            if (url && !findBundledFileForTarget(embeddedMedia, null, normalizePortfolioMediaPath(url), url)) {
              missingBundledTargets += 1
            }
          }
        }
      }
      if (mediaIndexBytes && missingBundledTargets > 0) {
        baseResult.errors.push(`ZIP archive is missing ${missingBundledTargets} referenced media binary file(s).`)
        baseResult.valid = false
      } else if (!mediaIndexBytes && missingBundledTargets > 0) {
        baseResult.warnings.push(`Package contains ${missingBundledTargets} external media reference(s) without embedded binaries; Storage must already host them.`)
      }
    }

    return baseResult
  } catch (error) {
    return { valid: false, kind: 'unknown', errors: [error instanceof Error ? error.message : 'Backup file could not be read.'], warnings: [], summary: emptySummary }
  }
}

interface PendingExportMediaTarget {
  sourceKey: string
  zipPath: string
  storagePath: string | null
  sourceUrl: string | null
  assetIds: Set<string>
  storagePaths: Set<string>
  sourceUrls: Set<string>
  declaredMimeType: string | null
  isCertificateDocument: boolean
}

function makeExportZipPath(normalizedPath: string | null, assetId: string, mimeHint: string | null, url: string | null): string {
  const extFromMime = mimeHint?.toLowerCase().includes('gif') ? 'gif' : mimeHint?.toLowerCase().includes('webp') ? 'webp' : null
  const extFromPath = (normalizedPath || url || '').split('?')[0]?.split('.').pop()?.toLowerCase()
  const ext = extFromMime ?? (extFromPath === 'gif' ? 'gif' : 'webp')
  if (normalizedPath) {
    const cleaned = sanitizeZipEntryPath(normalizedPath.replace(/\.[^.]+$/, '') + '.' + ext)
    return `media/${cleaned}`
  }
  const safeStem = assetId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || 'asset'
  return `media/static/${safeStem}.${ext}`
}

function collectMediaTargetsForRevisions(revisions: RevisionRecord[]): PendingExportMediaTarget[] {
  const bySourceKey = new Map<string, PendingExportMediaTarget>()
  const usedZipPaths = new Set<string>()

  const claimZipPath = (candidatePath: string): string => {
    if (!usedZipPaths.has(candidatePath)) {
      usedZipPaths.add(candidatePath)
      return candidatePath
    }
    const dot = candidatePath.lastIndexOf('.')
    const base = dot >= 0 ? candidatePath.slice(0, dot) : candidatePath
    const ext = dot >= 0 ? candidatePath.slice(dot) : '.webp'
    let suffix = 2
    while (usedZipPaths.has(`${base}-${suffix}${ext}`)) suffix += 1
    const next = `${base}-${suffix}${ext}`
    usedZipPaths.add(next)
    return next
  }

  for (const revision of revisions) {
    for (const ref of revision.snapshot.media.references) {
      if (!ref.uri && !ref.storagePath) continue
      const { key, normalizedPath } = canonicalSourceKey(ref.bucket, ref.storagePath, ref.uri)
      const existing = bySourceKey.get(key) ?? {
        sourceKey: key,
        zipPath: claimZipPath(makeExportZipPath(normalizedPath, ref.assetId, ref.mimeType ?? null, ref.uri)),
        storagePath: normalizedPath,
        sourceUrl: ref.uri || null,
        assetIds: new Set<string>(),
        storagePaths: new Set<string>(),
        sourceUrls: new Set<string>(),
        declaredMimeType: ref.mimeType ?? null,
        isCertificateDocument: isCertificateDocumentAsset({ storagePath: normalizedPath ?? ref.storagePath, mimeType: ref.mimeType })
      }
      existing.assetIds.add(ref.assetId)
      if (normalizedPath) existing.storagePaths.add(normalizedPath)
      if (ref.storagePath) existing.storagePaths.add(ref.storagePath.replace(/^\/+/, ''))
      if (ref.uri) existing.sourceUrls.add(ref.uri.trim())
      bySourceKey.set(key, existing)
    }

    for (const card of revision.snapshot.certificateCards ?? []) {
      const urls = [card.thumbnail?.source, ...(card.detailImages ?? []).map((entry) => entry?.source)]
      for (const raw of urls) {
        const url = typeof raw === 'string' ? raw.trim() : ''
        if (!url) continue
        const { key, normalizedPath } = canonicalSourceKey(PORTFOLIO_MEDIA_BUCKET, null, url)
        const mimeHint = url.toLowerCase().includes('.gif') ? 'image/gif' : 'image/webp'
        const existing = bySourceKey.get(key) ?? {
          sourceKey: key,
          zipPath: claimZipPath(makeExportZipPath(normalizedPath, card.id || 'certificate', mimeHint, url)),
          storagePath: normalizedPath,
          sourceUrl: url,
          assetIds: new Set<string>(),
          storagePaths: new Set<string>(),
          sourceUrls: new Set<string>(),
          declaredMimeType: mimeHint,
          isCertificateDocument: true
        }
        if (normalizedPath) existing.storagePaths.add(normalizedPath)
        existing.sourceUrls.add(url)
        existing.isCertificateDocument = true
        bySourceKey.set(key, existing)
      }
    }
  }

  return [...bySourceKey.values()]
}

async function fetchMediaBytesForExport(
  target: PendingExportMediaTarget,
  offlinePreviewUrls: Map<string, string>,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; mimeType: 'image/webp' | 'image/gif' }> {
  const timeoutController = new AbortController()
  const onParentAbort = () => timeoutController.abort()
  signal?.addEventListener('abort', onParentAbort, { once: true })
  const timer = globalThis.setTimeout(() => timeoutController.abort(), FETCH_TIMEOUT_MS)

  const readBlobVerified = async (blob: Blob, label: string): Promise<{ bytes: Uint8Array; mimeType: 'image/webp' | 'image/gif' }> => {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (bytes.byteLength === 0) throw new Error(`Media "${label}" downloaded empty (0 bytes).`)
    const detected = detectImageMimeFromBytes(bytes)
    if (!detected) {
      throw new Error(`Media "${label}" is not a valid WEBP or GIF binary. Only WEBP and GIF assets can be bundled.`)
    }
    const file = new File([bytes], label, { type: detected })
    validateMediaUploadFile(file, target.isCertificateDocument && detected === 'image/webp' ? 'document' : 'library')
    return { bytes, mimeType: detected }
  }

  try {
    if (timeoutController.signal.aborted) throw new Error('Export cancelled.')

    if (target.storagePath && isSupabaseConfigured()) {
      const downloadPromise = supabaseClient.storage.from(PORTFOLIO_MEDIA_BUCKET).download(target.storagePath)
      const abortPromise = new Promise<never>((_, reject) => {
        timeoutController.signal.addEventListener('abort', () => reject(new Error(signal?.aborted ? 'Export cancelled.' : `Timed out downloading "${target.storagePath}".`)), { once: true })
      })
      const { data, error } = await Promise.race([downloadPromise, abortPromise])
      if (error || !data) throw new Error(`Could not fetch "${target.storagePath}": ${error?.message || 'Storage error'}`)
      return await readBlobVerified(data, target.storagePath.split('/').pop() || target.zipPath)
    }

    // Offline / InMemory / static asset resolution
    for (const assetId of target.assetIds) {
      const candidatePreview = offlinePreviewUrls.get(assetId) || await resolveMediaAssetPreview({
        id: assetId,
        storage_bucket: PORTFOLIO_MEDIA_BUCKET,
        storage_path: target.storagePath,
        mime_type: target.declaredMimeType ?? '',
        file_size: null,
        width: null,
        height: null,
        alt_text: '',
        source_url: target.sourceUrl,
        created_at: '',
        updated_at: ''
      }).catch(() => '')
      if (candidatePreview && !candidatePreview.startsWith('draft/') && !candidatePreview.startsWith('published/')) {
        try {
          const res = await fetch(candidatePreview, { cache: 'no-store', signal: timeoutController.signal })
          if (res.ok) return await readBlobVerified(await res.blob(), target.zipPath.split('/').pop() || assetId)
        } catch {
          // Fall back to direct sourceUrl check below
        }
      }
    }

    const fallbackUrl = target.sourceUrl && (/^(?:https?:|blob:|data:)/i.test(target.sourceUrl) || target.sourceUrl.startsWith('/'))
      ? target.sourceUrl
      : (target.storagePath && isSupabaseConfigured() ? supabasePublicStorageUrl(PORTFOLIO_MEDIA_BUCKET, target.storagePath) : '')

    if (!fallbackUrl) {
      throw new Error(`Could not locate source URL for media "${[...target.assetIds][0] || target.storagePath || target.zipPath}".`)
    }
    const response = await fetch(fallbackUrl, { cache: 'no-store', signal: timeoutController.signal })
    if (!response.ok) throw new Error(`Could not download "${fallbackUrl}" (${response.status}).`)
    return await readBlobVerified(await response.blob(), fallbackUrl.split('/').pop()?.split('?')[0] || target.zipPath)
  } finally {
    globalThis.clearTimeout(timer)
    signal?.removeEventListener('abort', onParentAbort)
  }
}

async function bundleMediaEntriesForZip(
  revisions: RevisionRecord[],
  options?: {
    signal?: AbortSignal
    onProgress?: (progress: BackupProgressEvent) => void
  }
): Promise<{ binaryEntries: Array<{ name: string; content: Uint8Array }>; mediaIndex: BackupMediaIndexEntry[] }> {
  const targets = collectMediaTargetsForRevisions(revisions)
  const offlinePreviewUrls = new Map<string, string>()
  if (!isSupabaseConfigured() && targets.length > 0) {
    const draftResults = await editorDraftRepository.listDrafts().catch(() => [])
    for (const item of draftResults) {
      for (const ref of item.mediaReferences) {
        if (ref.previewUrl) offlinePreviewUrls.set(ref.assetId, ref.previewUrl)
      }
    }
  }
  const total = targets.length
  const binaryEntries: Array<{ name: string; content: Uint8Array }> = new Array(total)
  const mediaIndex: BackupMediaIndexEntry[] = new Array(total)
  let nextIndex = 0
  let completed = 0

  options?.onProgress?.({ phase: 'downloading', current: 0, total, label: targets[0]?.zipPath.split('/').pop() })

  const worker = async () => {
    while (true) {
      if (options?.signal?.aborted) throw new Error('Export cancelled.')
      const idx = nextIndex
      nextIndex += 1
      if (idx >= total) return
      const target = targets[idx]!
      const label = target.zipPath.split('/').pop() || target.sourceKey
      const { bytes, mimeType } = await fetchMediaBytesForExport(target, offlinePreviewUrls, options?.signal)
      const expectedExt = mimeType === 'image/gif' ? 'gif' : 'webp'
      const normalizedZipPath = target.zipPath.replace(/\.[^.]+$/, `.${expectedExt}`)
      binaryEntries[idx] = { name: normalizedZipPath, content: bytes }
      mediaIndex[idx] = {
        zipPath: normalizedZipPath,
        sourceKey: target.sourceKey,
        assetIds: [...target.assetIds],
        storagePaths: [...target.storagePaths],
        sourceUrls: [...target.sourceUrls],
        mimeType,
        byteLength: bytes.byteLength,
        crc32: crc32(bytes),
        isCertificateDocument: target.isCertificateDocument && mimeType === 'image/webp'
      }
      completed += 1
      options?.onProgress?.({ phase: 'downloading', current: completed, total, label })
    }
  }

  if (total > 0) {
    const workerCount = Math.min(DOWNLOAD_CONCURRENCY, total)
    await Promise.all(Array.from({ length: workerCount }, () => worker()))
  }

  const totalBytes = binaryEntries.reduce((sum, entry) => sum + entry.content.byteLength, 0)
  if (totalBytes > MAX_ZIP_ARCHIVE_BYTES - 10 * MEBIBYTE) {
    throw new Error('Bundled images exceed the 140 MB uncompressed ZIP media ceiling.')
  }

  return { binaryEntries, mediaIndex }
}

function safeTimestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', '')
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function exportBackupZip(
  backup: ProductionBackup,
  options?: { signal?: AbortSignal; onProgress?: (progress: BackupProgressEvent) => void }
): Promise<{ filename: string; bundledMediaCount: number }> {
  const revisions = [...backup.drafts, ...(backup.published ? [backup.published] : [])]
  const { binaryEntries, mediaIndex } = await bundleMediaEntriesForZip(revisions, options)
  if (options?.signal?.aborted) throw new Error('Export cancelled.')
  options?.onProgress?.({ phase: 'packing', current: mediaIndex.length, total: mediaIndex.length })

  const entries: Array<{ name: string; content: string | Uint8Array }> = [
    { name: 'backup.json', content: JSON.stringify(backup, null, 2) },
    { name: 'published-snapshot.json', content: backup.published ? serializeEditorSnapshot(backup.published.snapshot) : 'null' },
    { name: 'drafts.json', content: JSON.stringify(backup.drafts, null, 2) },
    { name: 'favorites.json', content: JSON.stringify(backup.favorites, null, 2) },
    { name: 'theme.json', content: JSON.stringify(backup.activeTheme, null, 2) },
    { name: 'design-tokens.json', content: JSON.stringify(backup.designTokens, null, 2) },
    { name: 'runtime-diagnostics.json', content: JSON.stringify(getRuntimeDiagnostics(), null, 2) },
    { name: 'media-index.json', content: JSON.stringify(mediaIndex, null, 2) },
    {
      name: 'README.txt',
      content: 'Tali-Temali portable portfolio ZIP archive. Snapshot layouts, styles, and referenced media binaries are bundled inside this package for cross-account Admin Maintenance restore. Passwords, API keys, and auth tokens are never embedded.'
    },
    ...binaryEntries
  ]

  const filename = `portfolio-archive_${safeTimestamp()}.zip`
  downloadBlob(createZipArchive(entries), filename)
  return { filename, bundledMediaCount: mediaIndex.length }
}

export async function exportScopedArchiveZip(
  backup: ProductionBackup,
  scope: 'drafts' | 'favorites',
  options?: { signal?: AbortSignal; onProgress?: (progress: BackupProgressEvent) => void }
): Promise<{ filename: string; bundledMediaCount: number }> {
  const scopedFavorites = scope === 'favorites' ? clone(backup.favorites) : []
  const favoriteIds = new Set(scopedFavorites.map((fav) => fav.revision_id))
  const scopedDrafts = scope === 'favorites'
    ? clone(backup.drafts.filter((draft) => favoriteIds.has(draft.id)))
    : clone(backup.drafts)

  const { binaryEntries, mediaIndex } = await bundleMediaEntriesForZip(scopedDrafts, options)
  if (options?.signal?.aborted) throw new Error('Export cancelled.')
  options?.onProgress?.({ phase: 'packing', current: mediaIndex.length, total: mediaIndex.length })

  const archive: ScopedPortfolioArchive = {
    format: SCOPED_BACKUP_FORMAT,
    version: PRODUCTION_BACKUP_VERSION,
    scope,
    exportedAt: new Date().toISOString(),
    application: { version: __APP_VERSION__, buildId: __APP_BUILD_ID__ },
    drafts: scopedDrafts,
    favorites: scopedFavorites,
    mediaManifest: snapshotMediaLocations(scopedDrafts)
  }

  const entries: Array<{ name: string; content: string | Uint8Array }> = [
    { name: 'backup.json', content: JSON.stringify(archive, null, 2) },
    { name: 'drafts.json', content: JSON.stringify(scopedDrafts, null, 2) },
    ...(scope === 'favorites' ? [{ name: 'favorites.json', content: JSON.stringify(scopedFavorites, null, 2) }] : []),
    { name: 'media-index.json', content: JSON.stringify(mediaIndex, null, 2) },
    {
      name: 'README.txt',
      content: `Tali-Temali scoped ${scope} ZIP archive. Draft snapshots and their referenced media binaries are bundled inside for Admin Maintenance restore.`
    },
    ...binaryEntries
  ]

  const filename = `portfolio-${scope}_${safeTimestamp()}.zip`
  downloadBlob(createZipArchive(entries), filename)
  return { filename, bundledMediaCount: mediaIndex.length }
}
