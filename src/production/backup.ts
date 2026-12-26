import { createDefaultSiteSnapshot } from '../data/default/site'
import { designTokenRegistry } from '../editor/designSystemRegistry'
import { serializeEditorSnapshot, validateEditorSnapshot } from '../editor/editorSnapshot'
import { isCertificateDocumentAsset, validateMediaUploadFile } from '../lib/mediaUploadRules'
import { supabaseClient } from '../lib/supabaseClient'
import { isSupabaseConfigured, supabasePublicStorageUrl, supabaseRestRequest, supabaseRpc, supabaseTableRows, supabaseUpsert } from '../lib/supabaseRest'
import { certificateRepository } from '../repositories/certificateRepository'
import {
  contactLinksRepository,
  validateContactLinkInput,
  validateEmailInput,
  type ContactSocialLinks
} from '../repositories/contactLinksRepository'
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
  renameMediaAssetMetadata,
  resolveMediaAssetPreview,
  uploadLibraryMedia
} from '../repositories/mediaRepository'
import { messageRepository } from '../repositories/messageRepository'
import { useDesignSystemStore } from '../stores/designSystem'
import type { Tables } from '../types/database.generated'
import type { DraftMediaReference } from '../types/editor'
import type { DesignSystemWorkspace, DesignTheme } from '../types/designSystem'
import type { EditorSnapshot } from '../types/editorSnapshot'
import type { MediaAssetRow } from '../types/mediaLibrary'
import { getRuntimeDiagnostics } from './monitoring'

export interface BackupSnapshotChoice {
  id: string
  label: string
  draftName?: string | null
  snapshot: EditorSnapshot
}

export const PRODUCTION_BACKUP_FORMAT = 'tali-temali-production-backup' as const
export const SCOPED_BACKUP_FORMAT = 'tali-temali-scoped-archive' as const
export const PRODUCTION_BACKUP_VERSION = 1 as const

const DOWNLOAD_CONCURRENCY = 4
const FETCH_TIMEOUT_MS = 15_000
const VIDEO_FETCH_TIMEOUT_MS = 60_000
const MEBIBYTE = 1024 * 1024
const STREAM_CHUNK_BYTES = 512 * 1024
const MAX_JSON_ENTRY_BYTES = 64 * MEBIBYTE
const MAX_ZIP32_BYTES = 0xffffffff
const MAX_ZIP16_ENTRIES = 0xffff
const MEDIA_FAVORITES_STORAGE_KEY = 'portfolio:media-favorites:v1'

export interface BackupMediaManifestEntry {
  assetId: string
  bucket: string | null
  storagePath: string | null
  mimeType: string | null
  locations: Array<'draft' | 'published' | 'library'>
  sourceUrl?: string | null
  isCertificateDocument?: boolean
}

export interface BackupLibraryAsset {
  id: string
  storageBucket: string | null
  storagePath: string | null
  mimeType: string
  fileSize: number | null
  width: number | null
  height: number | null
  altText: string
  sourceUrl: string | null
  createdAt: string
  updatedAt: string
  isCertificateDocument: boolean
  isFavorite?: boolean
}

export interface BackupMessageEntry {
  id: string
  name: string
  email: string | null
  message: string
  created_at: string
  updated_at: string
  expires_at: string | null
  is_saved: boolean
  read_at: string | null
  status: 'new' | 'read'
  ip_hash?: string
  user_agent?: string | null
}

export interface BackupCertificateImageEntry {
  id: string
  role: 'thumbnail' | 'detail'
  orderIndex: number
  mediaAssetId: string | null
  sourceUrl: string | null
  storagePath: string | null
  objectPosition: string
  placeholderConfig: Record<string, unknown>
}

export interface BackupCertificateEntry {
  id: string
  title: string
  date: string
  description: string
  orderIndex: number
  active: boolean
  images: BackupCertificateImageEntry[]
}

export type BackupBundledMime = 'image/webp' | 'image/gif' | 'video/mp4' | 'video/webm' | 'video/quicktime'

const BUNDLED_MEDIA_RULE_BY_MIME: Record<BackupBundledMime, { ext: 'webp' | 'gif' | 'mp4' | 'webm' | 'mov'; maxBytes: number; isVideo: boolean }> = {
  'image/webp': { ext: 'webp', maxBytes: 2 * MEBIBYTE, isVideo: false },
  'image/gif': { ext: 'gif', maxBytes: 10 * MEBIBYTE, isVideo: false },
  'video/mp4': { ext: 'mp4', maxBytes: 40 * MEBIBYTE, isVideo: true },
  'video/webm': { ext: 'webm', maxBytes: 40 * MEBIBYTE, isVideo: true },
  'video/quicktime': { ext: 'mov', maxBytes: 40 * MEBIBYTE, isVideo: true }
}

function isSupportedBundledMime(value: unknown): value is BackupBundledMime {
  return typeof value === 'string' && value in BUNDLED_MEDIA_RULE_BY_MIME
}

function inferBundledMediaMime(mimeHint: string | null | undefined, pathOrUrl: string | null | undefined): BackupBundledMime {
  const hint = (mimeHint ?? '').trim().toLowerCase()
  if (isSupportedBundledMime(hint)) return hint
  const ext = (pathOrUrl ?? '').split(/[?#]/)[0]?.split('.').pop()?.toLowerCase()
  if (ext === 'gif') return 'image/gif'
  if (ext === 'mp4') return 'video/mp4'
  if (ext === 'webm') return 'video/webm'
  if (ext === 'mov') return 'video/quicktime'
  return 'image/webp'
}

export interface BackupMediaIndexEntry {
  zipPath: string
  sourceKey: string
  assetIds: string[]
  storagePaths: string[]
  sourceUrls: string[]
  mimeType: BackupBundledMime
  byteLength: number
  crc32: number
  isCertificateDocument: boolean
}

export interface EmbeddedBackupMediaFile {
  zipPath: string
  sourceBlob: Blob
  byteLength: number
  mimeType: BackupBundledMime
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
  libraryAssets?: BackupLibraryAsset[]
  messages?: BackupMessageEntry[]
  certificates?: BackupCertificateEntry[]
  contactLinks?: ContactSocialLinks | null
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

export interface BackupValidationSummary {
  drafts: number
  favorites: number
  published: number
  themes: number
  mediaReferences: number
  bundledMedia: number
  libraryAssets: number
  unusedLibraryAssets: number
  messages: number
  savedMessages: number
  certificates: number
  hasContactLinks: boolean
}

export interface BackupValidationResult {
  valid: boolean
  kind: 'production-backup' | 'scoped-archive' | 'editor-snapshot' | 'design-system' | 'unknown'
  errors: string[]
  warnings: string[]
  summary: BackupValidationSummary
  value?: ProductionBackup | ScopedPortfolioArchive | EditorSnapshot | DesignSystemWorkspace
  embeddedMedia?: EmbeddedBackupMediaBundle
}

export interface FullBackupRestoreResult {
  draftsRestored: number
  favoritesRestored: number
  publishedRestored: boolean
  mediaUploadedCount: number
  mediaReusedCount: number
  certificatesRestored: number
  contactRestored: boolean
  messagesRestored: number
  messagesSkippedExpired: number
  warnings: string[]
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

function readLocalMediaFavoriteIds(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set()
  try {
    const raw = JSON.parse(localStorage.getItem(MEDIA_FAVORITES_STORAGE_KEY) ?? '[]') as unknown
    return new Set(Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeLocalMediaFavoriteIds(ids: Set<string>): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(MEDIA_FAVORITES_STORAGE_KEY, JSON.stringify([...ids]))
}

function snapshotMediaLocations(
  revisions: RevisionRecord[],
  libraryAssets: BackupLibraryAsset[] = [],
  certificates: BackupCertificateEntry[] = []
): BackupMediaManifestEntry[] {
  const assets = new Map<string, BackupMediaManifestEntry>()
  const byNormalizedPath = new Map<string, BackupMediaManifestEntry>()

  const mergeEntry = (entry: BackupMediaManifestEntry) => {
    const existing = assets.get(entry.assetId) ?? (entry.storagePath ? byNormalizedPath.get(entry.storagePath) : undefined)
    if (existing) {
      for (const loc of entry.locations) {
        if (!existing.locations.includes(loc)) existing.locations.push(loc)
      }
      if (!existing.storagePath && entry.storagePath) existing.storagePath = entry.storagePath
      if (!existing.sourceUrl && entry.sourceUrl) existing.sourceUrl = entry.sourceUrl
      if (!existing.mimeType && entry.mimeType) existing.mimeType = entry.mimeType
      existing.isCertificateDocument ||= entry.isCertificateDocument
      assets.set(existing.assetId, existing)
      if (existing.storagePath) byNormalizedPath.set(existing.storagePath, existing)
      return
    }
    assets.set(entry.assetId, entry)
    if (entry.storagePath) byNormalizedPath.set(entry.storagePath, entry)
  }

  for (const revision of revisions) {
    const location = revision.status === 'published' ? 'published' : 'draft'
    for (const reference of revision.snapshot.media.references) {
      const normalizedPath = reference.bucket === PORTFOLIO_MEDIA_BUCKET && reference.storagePath
        ? (normalizePortfolioMediaPath(reference.storagePath) ?? reference.storagePath)
        : normalizePortfolioMediaPath(reference.uri)
      mergeEntry({
        assetId: reference.assetId,
        bucket: reference.bucket ?? (normalizedPath ? PORTFOLIO_MEDIA_BUCKET : null),
        storagePath: normalizedPath ?? reference.storagePath ?? null,
        mimeType: reference.mimeType ?? null,
        locations: [location],
        sourceUrl: reference.uri || null,
        isCertificateDocument: isCertificateDocumentAsset({ storagePath: normalizedPath ?? reference.storagePath, mimeType: reference.mimeType })
      })
    }
    for (const card of revision.snapshot.certificateCards ?? []) {
      const cardUrls = [card.thumbnail?.source, ...(card.detailImages ?? []).map((item) => item?.source)]
      for (const rawUrl of cardUrls) {
        const source = typeof rawUrl === 'string' ? rawUrl.trim() : ''
        if (!source) continue
        const normalizedPath = normalizePortfolioMediaPath(source)
        mergeEntry({
          assetId: `cert:${normalizedPath ?? source}`,
          bucket: normalizedPath ? PORTFOLIO_MEDIA_BUCKET : null,
          storagePath: normalizedPath,
          mimeType: inferBundledMediaMime(null, source),
          locations: [location],
          sourceUrl: source,
          isCertificateDocument: true
        })
      }
    }
  }

  for (const lib of libraryAssets) {
    const normalizedPath = lib.storagePath ? (normalizePortfolioMediaPath(lib.storagePath) ?? lib.storagePath) : normalizePortfolioMediaPath(lib.sourceUrl)
    mergeEntry({
      assetId: lib.id,
      bucket: lib.storageBucket ?? (normalizedPath ? PORTFOLIO_MEDIA_BUCKET : null),
      storagePath: normalizedPath ?? lib.storagePath,
      mimeType: lib.mimeType || null,
      locations: ['library'],
      sourceUrl: lib.sourceUrl,
      isCertificateDocument: lib.isCertificateDocument
    })
  }

  for (const cert of certificates) {
    for (const img of cert.images) {
      const normalizedPath = img.storagePath
        ? (normalizePortfolioMediaPath(img.storagePath) ?? img.storagePath)
        : normalizePortfolioMediaPath(img.sourceUrl)
      if (!normalizedPath && !img.sourceUrl) continue
      mergeEntry({
        assetId: img.mediaAssetId || `cert:${cert.id}:${img.id}`,
        bucket: normalizedPath ? PORTFOLIO_MEDIA_BUCKET : null,
        storagePath: normalizedPath ?? img.storagePath,
        mimeType: inferBundledMediaMime(null, img.sourceUrl ?? img.storagePath),
        locations: ['library'],
        sourceUrl: img.sourceUrl,
        isCertificateDocument: true
      })
    }
  }

  return [...assets.values()].sort((left, right) => left.assetId.localeCompare(right.assetId))
}

function collectExportLibraryAssets(rows: MediaAssetRow[]): BackupLibraryAsset[] {
  const favorites = readLocalMediaFavoriteIds()
  return rows
    .filter((row) => !(row.id.endsWith('-media') && !row.storage_bucket && !row.storage_path))
    .filter((row) => Boolean(row.storage_path || (row.source_url && !/^(?:data|blob):/i.test(row.source_url))))
    .map((row) => ({
      id: row.id,
      storageBucket: row.storage_bucket ?? null,
      storagePath: row.storage_path ?? null,
      mimeType: row.mime_type || inferBundledMediaMime(null, row.storage_path ?? row.source_url),
      fileSize: row.file_size === null || row.file_size === '' ? null : (Number.isFinite(Number(row.file_size)) ? Number(row.file_size) : null),
      width: row.width ?? null,
      height: row.height ?? null,
      altText: row.alt_text || '',
      sourceUrl: row.source_url ?? null,
      createdAt: row.created_at || '',
      updatedAt: row.updated_at || '',
      isCertificateDocument: isCertificateDocumentAsset({ storagePath: row.storage_path, mimeType: row.mime_type }),
      isFavorite: favorites.has(row.id)
    }))
}

async function fetchExportCertificates(assetRows: MediaAssetRow[]): Promise<BackupCertificateEntry[]> {
  if (!isSupabaseConfigured()) {
    const cards = await certificateRepository.list().catch(() => [])
    return (Array.isArray(cards) ? cards : []).flatMap((item, idx) => {
      if (!isRecord(item) || typeof item.id !== 'string') return []
      const thumb = isRecord(item.thumbnail) ? item.thumbnail : null
      const details = Array.isArray(item.detailImages) ? item.detailImages : []
      const images: BackupCertificateImageEntry[] = []
      if (thumb && typeof thumb.id === 'string') {
        const src = typeof thumb.source === 'string' ? thumb.source : null
        images.push({
          id: thumb.id,
          role: 'thumbnail',
          orderIndex: 0,
          mediaAssetId: null,
          sourceUrl: src,
          storagePath: normalizePortfolioMediaPath(src),
          objectPosition: isRecord(thumb.image) && typeof thumb.image.objectPosition === 'string' ? thumb.image.objectPosition : 'center center',
          placeholderConfig: isRecord(thumb.placeholder) ? clone(thumb.placeholder) : {}
        })
      }
      details.forEach((d, dIdx) => {
        if (!isRecord(d) || typeof d.id !== 'string') return
        const src = typeof d.source === 'string' ? d.source : null
        images.push({
          id: d.id,
          role: 'detail',
          orderIndex: dIdx,
          mediaAssetId: null,
          sourceUrl: src,
          storagePath: normalizePortfolioMediaPath(src),
          objectPosition: isRecord(d.image) && typeof d.image.objectPosition === 'string' ? d.image.objectPosition : 'center center',
          placeholderConfig: isRecord(d.placeholder) ? clone(d.placeholder) : {}
        })
      })
      return [{
        id: item.id,
        title: typeof item.title === 'string' ? item.title : '',
        date: typeof item.date === 'string' ? item.date : '',
        description: typeof item.description === 'string' ? item.description : '',
        orderIndex: typeof item.order === 'number' ? item.order : idx,
        active: item.active !== false,
        images
      }]
    })
  }

  const [certs, certImages] = await Promise.all([
    supabaseTableRows<Tables<'certificates'>>('certificates', '?select=*&order=order_index.asc'),
    supabaseTableRows<Tables<'certificate_images'>>('certificate_images', '?select=*&order=order_index.asc')
  ])
  const assetById = new Map(assetRows.map((row) => [row.id, row]))
  return certs.map((cert) => ({
    id: cert.id,
    title: cert.title,
    date: cert.date,
    description: cert.description,
    orderIndex: cert.order_index,
    active: cert.active,
    images: certImages
      .filter((img) => img.certificate_id === cert.id)
      .sort((a, b) => a.order_index - b.order_index)
      .map((img) => {
        const asset = img.media_asset_id ? assetById.get(img.media_asset_id) : undefined
        const storagePath = asset?.storage_path
          ?? (img.media_asset_id && !asset?.source_url ? `published/certificates/${img.media_asset_id}.webp` : null)
        const sourceUrl = asset?.source_url
          ?? (storagePath ? supabasePublicStorageUrl(asset?.storage_bucket || PORTFOLIO_MEDIA_BUCKET, storagePath) : null)
        return {
          id: img.id,
          role: img.role === 'thumbnail' ? 'thumbnail' : 'detail',
          orderIndex: img.order_index,
          mediaAssetId: img.media_asset_id,
          sourceUrl,
          storagePath,
          objectPosition: img.object_position || 'center center',
          placeholderConfig: isRecord(img.placeholder_config) ? clone(img.placeholder_config) : {}
        }
      })
  }))
}

export async function createProductionBackup(): Promise<ProductionBackup> {
  const designSystem = useDesignSystemStore()
  designSystem.initialize()
  const [, published, draftResults, favoriteResults, rawAssetRows, messageRows, contactLinks] = await Promise.all([
    designSystem.syncFromCloud(),
    editorPublishRepository.getPublishedRevision(),
    editorDraftRepository.listDrafts(),
    favoriteRepository.listFavorites(),
    listMediaAssetMetadata().catch((err) => {
      if (!isSupabaseConfigured()) return []
      throw err
    }),
    isSupabaseConfigured()
      ? messageRepository.list().catch((err) => {
        if (err instanceof Error && /\b(?:401|403)\b|Admin|required/i.test(err.message)) return []
        throw err
      })
      : Promise.resolve([]),
    contactLinksRepository.loadConfigured().catch(() => null)
  ])
  const drafts = draftResults.map((result) => clone(result.revision))
  const favorites = favoriteResults.map((result) => clone(result.favorite))
  const libraryAssets = collectExportLibraryAssets(rawAssetRows)
  const certificates = await fetchExportCertificates(rawAssetRows)
  const messages: BackupMessageEntry[] = messageRows.map((msg) => ({
    id: msg.id,
    name: msg.name,
    email: msg.email ?? null,
    message: msg.message,
    created_at: msg.created_at,
    updated_at: msg.updated_at,
    expires_at: msg.expires_at ?? null,
    is_saved: Boolean(msg.is_saved),
    read_at: msg.read_at ?? null,
    status: msg.status === 'read' ? 'read' : 'new',
    ip_hash: msg.ip_hash,
    user_agent: msg.user_agent ?? null
  }))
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
    mediaManifest: snapshotMediaLocations(allRevisions, libraryAssets, certificates),
    libraryAssets,
    messages,
    certificates,
    contactLinks: contactLinks ? clone(contactLinks) : null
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
    if (candidate.draft_name !== undefined && candidate.draft_name !== null && (typeof candidate.draft_name !== 'string' || /[\u0000-\u001F\u007F]/.test(candidate.draft_name) || candidate.draft_name.trim().length > 80)) {
      errors.push(`drafts[${index}].draft_name must be null or <= 80 characters without control characters.`)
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

function validateExtendedBackupFields(
  input: Record<string, unknown>,
  revisionMediaManifest: BackupMediaManifestEntry[],
  errors: string[]
): {
  libraryAssets: number
  unusedLibraryAssets: number
  messages: number
  savedMessages: number
  certificates: number
  hasContactLinks: boolean
} {
  let libraryAssets = 0
  let unusedLibraryAssets = 0
  let messages = 0
  let savedMessages = 0
  let certificates = 0
  let hasContactLinks = false

  if (input.libraryAssets !== undefined) {
    if (!Array.isArray(input.libraryAssets)) {
      errors.push('libraryAssets must be an array.')
    } else {
      libraryAssets = input.libraryAssets.length
      const referencedKeys = new Set<string>()
      for (const entry of revisionMediaManifest) {
        if (entry.locations.some((loc) => loc === 'draft' || loc === 'published')) {
          referencedKeys.add(entry.assetId)
          if (entry.storagePath) referencedKeys.add(entry.storagePath)
          if (entry.sourceUrl) referencedKeys.add(entry.sourceUrl.trim())
        }
      }
      for (const [idx, item] of input.libraryAssets.entries()) {
        if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim()) {
          errors.push(`libraryAssets[${idx}] is invalid.`)
          continue
        }
        const sourceUrl = typeof item.sourceUrl === 'string' ? item.sourceUrl : ''
        const storagePath = typeof item.storagePath === 'string' ? item.storagePath : ''
        if (/^(?:data|blob):/i.test(sourceUrl)) {
          errors.push(`libraryAssets[${idx}] contains a transient data/blob URL.`)
        }
        if (storagePath && (storagePath.startsWith('/') || storagePath.includes('..') || storagePath.includes('\\'))) {
          errors.push(`libraryAssets[${idx}] has an invalid storagePath.`)
        }
        const norm = storagePath ? (normalizePortfolioMediaPath(storagePath) ?? storagePath) : normalizePortfolioMediaPath(sourceUrl)
        const isUsed = referencedKeys.has(item.id)
          || (Boolean(norm) && referencedKeys.has(norm as string))
          || (Boolean(sourceUrl.trim()) && referencedKeys.has(sourceUrl.trim()))
        if (!isUsed) unusedLibraryAssets += 1
      }
    }
  }

  if (input.messages !== undefined) {
    if (!Array.isArray(input.messages)) {
      errors.push('messages must be an array.')
    } else if (input.messages.length > 1000) {
      errors.push('Backup exceeds the maximum of 1000 messages.')
    } else {
      messages = input.messages.length
      for (const [idx, item] of input.messages.entries()) {
        if (!isRecord(item) || typeof item.name !== 'string' || !item.name.trim() || typeof item.message !== 'string' || !item.message.trim()) {
          errors.push(`messages[${idx}] is missing sender name or body.`)
          continue
        }
        if (typeof item.is_saved !== 'boolean') {
          errors.push(`messages[${idx}].is_saved must be a boolean.`)
        } else if (item.is_saved) {
          savedMessages += 1
        }
        if (typeof item.created_at !== 'string' || Number.isNaN(Date.parse(item.created_at))) {
          errors.push(`messages[${idx}].created_at is invalid.`)
        }
        if (item.expires_at !== null && item.expires_at !== undefined && (typeof item.expires_at !== 'string' || Number.isNaN(Date.parse(item.expires_at)))) {
          errors.push(`messages[${idx}].expires_at is invalid.`)
        }
      }
    }
  }

  if (input.certificates !== undefined) {
    if (!Array.isArray(input.certificates)) {
      errors.push('certificates must be an array.')
    } else if (input.certificates.length > 20) {
      errors.push('Backup exceeds the maximum of 20 certificates.')
    } else {
      certificates = input.certificates.length
      for (const [idx, item] of input.certificates.entries()) {
        if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim() || !Array.isArray(item.images)) {
          errors.push(`certificates[${idx}] is invalid.`)
        }
      }
    }
  }

  if (input.contactLinks !== undefined && input.contactLinks !== null) {
    if (!isRecord(input.contactLinks)) {
      errors.push('contactLinks must be an object or null.')
    } else {
      const waRaw = typeof input.contactLinks.whatsapp === 'string' ? input.contactLinks.whatsapp : ''
      const liRaw = typeof input.contactLinks.linkedin === 'string' ? input.contactLinks.linkedin : ''
      const cvRaw = typeof input.contactLinks.cv === 'string' ? input.contactLinks.cv : ''
      const emRaw = typeof input.contactLinks.recipientEmail === 'string' ? input.contactLinks.recipientEmail : ''
      const checks = [
        validateContactLinkInput(waRaw, 'WhatsApp'),
        validateContactLinkInput(liRaw, 'LinkedIn'),
        validateContactLinkInput(cvRaw, 'CV'),
        validateEmailInput(emRaw)
      ]
      for (const check of checks) {
        if (check.error) errors.push(`contactLinks: ${check.error}`)
      }
      hasContactLinks = Boolean(waRaw.trim() || liRaw.trim() || cvRaw.trim() || emRaw.trim())
    }
  }

  return { libraryAssets, unusedLibraryAssets, messages, savedMessages, certificates, hasContactLinks }
}

export function validateBackupValue(input: unknown): BackupValidationResult {
  const baseSummary: BackupValidationSummary = {
    drafts: 0,
    favorites: 0,
    published: 0,
    themes: 0,
    mediaReferences: 0,
    bundledMedia: 0,
    libraryAssets: 0,
    unusedLibraryAssets: 0,
    messages: 0,
    savedMessages: 0,
    certificates: 0,
    hasContactLinks: false
  }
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

    const manifestEntries = Array.isArray(input.mediaManifest) ? input.mediaManifest as BackupMediaManifestEntry[] : []
    const extSummary = validateExtendedBackupFields(input, manifestEntries, errors)

    if (!input.published) warnings.push('No Published Snapshot is included.')
    if (!draftCount) warnings.push('No Draft revisions are included.')
    const summary: BackupValidationSummary = {
      drafts: draftCount,
      favorites: favoriteCount,
      published: input.published ? 1 : 0,
      themes: isRecord(input.designSystem) && Array.isArray(input.designSystem.themes) ? input.designSystem.themes.length : 0,
      mediaReferences: manifestEntries.length,
      bundledMedia: 0,
      ...extSummary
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
    const summary: BackupValidationSummary = {
      ...baseSummary,
      drafts: draftCount,
      favorites: favoriteCount,
      mediaReferences: Array.isArray(input.mediaManifest) ? input.mediaManifest.length : 0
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
      label: `${draft.draft_name?.trim() ? `${draft.draft_name.trim()} · ` : ''}Draft #${draft.revision_number} · ${formatBackupDate(draft.updated_at || draft.created_at)}`,
      draftName: draft.draft_name ?? null,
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

interface MediaUploadPlan {
  uploadQueue: Array<SnapshotUploadItem & { preferredAltText?: string }>
  storageChecks: Map<string, () => Promise<void>>
  reusedAssetMap: Map<string, { row: MediaAssetRow; previewUrl: string }>
  reusedUrlMap: Map<string, { row: MediaAssetRow; previewUrl: string }>
}

function appendMediaUploadPlanForSnapshot(
  plan: MediaUploadPlan,
  candidate: EditorSnapshot,
  bundle: EmbeddedBackupMediaBundle | undefined,
  existingLibraryById: Map<string, MediaAssetRow>,
  existingLibraryByPath: Map<string, MediaAssetRow>,
  queueByZipPath: Map<string, SnapshotUploadItem & { preferredAltText?: string }>,
  reusedZipPaths: Set<string>
): void {
  const reusableMappedEntry = (row: MediaAssetRow): { row: MediaAssetRow; previewUrl: string } => ({
    row,
    previewUrl: row.storage_bucket && row.storage_path
      ? supabasePublicStorageUrl(row.storage_bucket, row.storage_path)
      : (row.source_url ?? '')
  })

  for (const reference of candidate.media.references) {
    const bundled = bundle
      ? findBundledFileForTarget(bundle, reference.assetId, reference.storagePath ?? null, reference.uri)
      : null

    if (bundled) {
      if (reusedZipPaths.has(bundled.zipPath)) continue
      const normalizedRefPath = reference.storagePath ? (normalizePortfolioMediaPath(reference.storagePath) ?? reference.storagePath) : normalizePortfolioMediaPath(reference.uri)
      const existingRow = existingLibraryById.get(reference.assetId)
        ?? (normalizedRefPath ? existingLibraryByPath.get(normalizedRefPath) : undefined)
      const sameAccountReusable = Boolean(
        existingRow
        && existingRow.storage_bucket === PORTFOLIO_MEDIA_BUCKET
        && isManagedLibraryPath(existingRow.storage_path)
      )
      if (sameAccountReusable && existingRow?.storage_path && isSupabaseConfigured()) {
        const key = `${PORTFOLIO_MEDIA_BUCKET}:${existingRow.storage_path}`
        if (!plan.storageChecks.has(key)) {
          plan.storageChecks.set(key, () => verifyBackupStorageAsset(PORTFOLIO_MEDIA_BUCKET, existingRow.storage_path as string, reference.assetId))
        }
        const entry = reusableMappedEntry(existingRow)
        plan.reusedAssetMap.set(reference.assetId, entry)
        if (normalizedRefPath) plan.reusedUrlMap.set(normalizedRefPath, entry)
        if (reference.uri) plan.reusedUrlMap.set(reference.uri.trim(), entry)
        reusedZipPaths.add(bundled.zipPath)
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
      if (!plan.storageChecks.has(cacheKey)) {
        plan.storageChecks.set(cacheKey, () => verifyBackupStorageAsset(reference.bucket as string, reference.storagePath as string, reference.assetId))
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
          if (!plan.storageChecks.has(cacheKey)) {
            plan.storageChecks.set(cacheKey, () => verifyBackupStorageAsset(PORTFOLIO_MEDIA_BUCKET, normalizedPath, card.id))
          }
        }
        continue
      }
      if (reusedZipPaths.has(bundled.zipPath)) continue
      const existingByPath = normalizedPath ? existingLibraryByPath.get(normalizedPath) : undefined
      if (existingByPath && existingByPath.storage_bucket === PORTFOLIO_MEDIA_BUCKET && isManagedLibraryPath(existingByPath.storage_path) && isSupabaseConfigured()) {
        const cacheKey = `${PORTFOLIO_MEDIA_BUCKET}:${existingByPath.storage_path}`
        if (!plan.storageChecks.has(cacheKey)) {
          plan.storageChecks.set(cacheKey, () => verifyBackupStorageAsset(PORTFOLIO_MEDIA_BUCKET, existingByPath.storage_path as string, card.id))
        }
        const entry = reusableMappedEntry(existingByPath)
        if (normalizedPath) plan.reusedUrlMap.set(normalizedPath, entry)
        plan.reusedUrlMap.set(sourceUrl, entry)
        reusedZipPaths.add(bundled.zipPath)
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
}

function buildSnapshotUploadPlan(
  candidate: EditorSnapshot,
  bundle: EmbeddedBackupMediaBundle | undefined,
  existingLibraryById: Map<string, MediaAssetRow>,
  existingLibraryByPath: Map<string, MediaAssetRow>
): MediaUploadPlan {
  const queueByZipPath = new Map<string, SnapshotUploadItem & { preferredAltText?: string }>()
  const reusedZipPaths = new Set<string>()
  const plan: MediaUploadPlan = {
    uploadQueue: [],
    storageChecks: new Map(),
    reusedAssetMap: new Map(),
    reusedUrlMap: new Map()
  }
  appendMediaUploadPlanForSnapshot(plan, candidate, bundle, existingLibraryById, existingLibraryByPath, queueByZipPath, reusedZipPaths)
  plan.uploadQueue = [...queueByZipPath.values()]
  return plan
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
      if (!assetIdMap.has(reference.assetId)) assetIdMap.set(reference.assetId, remapped)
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

function buildDraftMediaReferences(
  snapshot: EditorSnapshot,
  assetIdMap: Map<string, { row: MediaAssetRow; previewUrl: string }>
): DraftMediaReference[] {
  return snapshot.media.references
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
}

async function uploadMediaBatch(
  plan: MediaUploadPlan,
  onProgress?: (progress: BackupProgressEvent) => void
): Promise<{
  uploadedRows: MediaAssetRow[]
  assetIdMap: Map<string, { row: MediaAssetRow; previewUrl: string }>
  urlMap: Map<string, { row: MediaAssetRow; previewUrl: string }>
}> {
  if (plan.uploadQueue.length > 0 && isSupabaseConfigured()) {
    const { data, error } = await supabaseClient.auth.getSession()
    if (error || !data.session?.user?.id) {
      throw new Error('Sign in as Admin before importing and uploading bundled images.')
    }
  }

  onProgress?.({ phase: 'checking', current: 0, total: plan.uploadQueue.length })
  if (plan.storageChecks.size) {
    await Promise.all([...plan.storageChecks.values()].map((check) => check()))
  }

  const uploadedRows: MediaAssetRow[] = []
  const assetIdMap = new Map<string, { row: MediaAssetRow; previewUrl: string }>(plan.reusedAssetMap)
  const urlMap = new Map<string, { row: MediaAssetRow; previewUrl: string }>(plan.reusedUrlMap)

  try {
    for (let index = 0; index < plan.uploadQueue.length; index += 1) {
      const item = plan.uploadQueue[index]!
      onProgress?.({
        phase: 'uploading',
        current: index,
        total: plan.uploadQueue.length,
        label: item.bundled.fileName
      })
      const file = new File([item.bundled.sourceBlob], item.bundled.fileName, { type: item.bundled.mimeType })
      const uploadCategory = item.bundled.mimeType.startsWith('video/')
        ? 'video'
        : (item.isCertificateDocument && item.bundled.mimeType === 'image/webp' ? 'document' : 'library')
      const uploaded = await uploadLibraryMedia(file, {
        category: uploadCategory
      })
      uploadedRows.push(uploaded.row)
      const mapped = { row: uploaded.row, previewUrl: uploaded.previewUrl }
      for (const oldAssetId of item.assetIds) assetIdMap.set(oldAssetId, mapped)
      for (const oldStoragePath of item.storagePaths) urlMap.set(oldStoragePath, mapped)
      for (const oldSourceUrl of item.sourceUrls) urlMap.set(oldSourceUrl, mapped)
      onProgress?.({
        phase: 'uploading',
        current: index + 1,
        total: plan.uploadQueue.length,
        label: item.bundled.fileName
      })
      if (index + 1 < plan.uploadQueue.length) await yieldToMain()
    }
    return { uploadedRows, assetIdMap, urlMap }
  } catch (error) {
    await Promise.all(uploadedRows.map((row) => deleteLibraryMedia(row).catch(() => undefined)))
    throw error
  }
}

export async function importBackupSnapshotAsDraft(
  snapshot: EditorSnapshot,
  options?: {
    embeddedMedia?: EmbeddedBackupMediaBundle
    draftName?: string | null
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
  const existingLibraryByPath = new Map<string, MediaAssetRow>()
  if (options?.embeddedMedia && options.embeddedMedia.count > 0) {
    const rows = await listMediaAssetMetadata().catch(() => [])
    for (const row of rows) {
      existingLibraryById.set(row.id, row)
      if (row.storage_path) existingLibraryByPath.set(row.storage_path.replace(/^\/+/, ''), row)
    }
  }

  const plan = buildSnapshotUploadPlan(candidate, options?.embeddedMedia, existingLibraryById, existingLibraryByPath)
  const { uploadedRows, assetIdMap, urlMap } = await uploadMediaBatch(plan, options?.onProgress)

  try {
    if (assetIdMap.size > 0 || urlMap.size > 0) {
      applyRemappedMediaToSnapshot(candidate, assetIdMap, urlMap)
    }

    const postRemapValidation = validateEditorSnapshot(candidate)
    if (!postRemapValidation.valid || !postRemapValidation.value) {
      throw new Error(postRemapValidation.errors[0] || 'Remapped snapshot failed validation.')
    }

    options?.onProgress?.({ phase: 'saving', current: plan.uploadQueue.length, total: plan.uploadQueue.length })
    const published = await editorPublishRepository.getPublishedRevision().catch(() => null)
    candidate.revision = {
      baseRevisionNumber: published?.revision_number ?? null,
      draftRevisionNumber: null
    }

    const saved = await editorDraftRepository.saveDraft({
      snapshot: candidate,
      mediaReferences: buildDraftMediaReferences(candidate, assetIdMap),
      expectedBaseRevision: published?.revision_number ?? null,
      createNew: true
    })
    const normalizedDraftName = options?.draftName?.trim().slice(0, 80) || null
    let revision = saved.revision
    if (normalizedDraftName) {
      try {
        revision = (await editorDraftRepository.renameDraft({
          draftRevisionId: saved.revision.id,
          draftName: normalizedDraftName,
          expectedDraftLockVersion: saved.revision.lock_version
        })).revision
      } catch {
        // Keep imported Draft if optional custom name rename fails cleanly
      }
    }
    return { revisionId: revision.id, revisionNumber: revision.revision_number, uploadedMediaCount: uploadedRows.length }
  } catch (error) {
    await Promise.all(uploadedRows.map((row) => deleteLibraryMedia(row).catch(() => undefined)))
    throw error
  }
}

export async function restoreFullBackup(
  validationResult: BackupValidationResult,
  options?: {
    includePublished?: boolean
    onProgress?: (progress: BackupProgressEvent) => void
  }
): Promise<FullBackupRestoreResult> {
  if (!validationResult.valid || validationResult.kind !== 'production-backup' || !validationResult.value) {
    throw new Error('Full restore requires a valid Full Portfolio Archive.')
  }
  const archive = clone(validationResult.value as ProductionBackup)
  const bundle = validationResult.embeddedMedia
  const warnings: string[] = []
  const includePublished = Boolean(options?.includePublished && archive.published)

  const existingDraftCount = await editorDraftRepository.countDrafts()
  if (existingDraftCount + archive.drafts.length > 10) {
    throw new Error(
      `Destination already has ${existingDraftCount} Draft(s). Restoring ${archive.drafts.length} archived Draft(s) would exceed the maximum of 10 Drafts.`
    )
  }

  const certificatesToRestore = archive.certificates ?? []
  const preExistingCertIds = new Set<string>()
  if (certificatesToRestore.length > 0 && isSupabaseConfigured()) {
    const existingCerts = await supabaseTableRows<Pick<Tables<'certificates'>, 'id'>>('certificates', '?select=id')
    for (const row of existingCerts) preExistingCertIds.add(row.id)
    const combinedCertIds = new Set([...preExistingCertIds, ...certificatesToRestore.map((c) => c.id)])
    if (combinedCertIds.size > 20) {
      throw new Error(`Restoring ${certificatesToRestore.length} certificate(s) would exceed the maximum of 20 certificates on this account.`)
    }
  }

  const existingLibraryRows = await listMediaAssetMetadata().catch(() => [])
  const existingLibraryById = new Map<string, MediaAssetRow>()
  const existingLibraryByPath = new Map<string, MediaAssetRow>()
  for (const row of existingLibraryRows) {
    existingLibraryById.set(row.id, row)
    if (row.storage_path) existingLibraryByPath.set(row.storage_path.replace(/^\/+/, ''), row)
  }

  const queueByZipPath = new Map<string, SnapshotUploadItem & { preferredAltText?: string }>()
  const reusedZipPaths = new Set<string>()
  const plan: MediaUploadPlan = {
    uploadQueue: [],
    storageChecks: new Map(),
    reusedAssetMap: new Map(),
    reusedUrlMap: new Map()
  }

  const registerLooseMediaTarget = (
    assetId: string | null,
    storagePath: string | null,
    sourceUrl: string | null,
    isDoc: boolean,
    preferredAltText?: string
  ) => {
    const normalizedPath = storagePath ? (normalizePortfolioMediaPath(storagePath) ?? storagePath) : normalizePortfolioMediaPath(sourceUrl)
    const bundled = bundle ? findBundledFileForTarget(bundle, assetId, normalizedPath ?? storagePath, sourceUrl) : null
    if (!bundled) {
      if (normalizedPath && isSupabaseConfigured()) {
        const key = `${PORTFOLIO_MEDIA_BUCKET}:${normalizedPath}`
        if (!plan.storageChecks.has(key)) {
          plan.storageChecks.set(key, () => verifyBackupStorageAsset(PORTFOLIO_MEDIA_BUCKET, normalizedPath, assetId || normalizedPath))
        }
      }
      return
    }
    const existingRow = (assetId ? existingLibraryById.get(assetId) : undefined)
      ?? (normalizedPath ? existingLibraryByPath.get(normalizedPath) : undefined)
    if (existingRow && existingRow.storage_bucket === PORTFOLIO_MEDIA_BUCKET && existingRow.storage_path && isManagedLibraryPath(existingRow.storage_path) && isSupabaseConfigured()) {
      const storagePath = existingRow.storage_path
      const key = `${PORTFOLIO_MEDIA_BUCKET}:${storagePath}`
      if (!plan.storageChecks.has(key)) {
        plan.storageChecks.set(key, () => verifyBackupStorageAsset(PORTFOLIO_MEDIA_BUCKET, storagePath, assetId || existingRow.id))
      }
      const entry = { row: existingRow, previewUrl: supabasePublicStorageUrl(existingRow.storage_bucket, storagePath) }
      if (assetId) plan.reusedAssetMap.set(assetId, entry)
      if (normalizedPath) plan.reusedUrlMap.set(normalizedPath, entry)
      if (sourceUrl) plan.reusedUrlMap.set(sourceUrl.trim(), entry)
      reusedZipPaths.add(bundled.zipPath)
      return
    }
    if (reusedZipPaths.has(bundled.zipPath)) return

    const item = queueByZipPath.get(bundled.zipPath) ?? {
      dedupKey: bundled.zipPath,
      bundled,
      assetIds: [],
      storagePaths: [],
      sourceUrls: [],
      isCertificateDocument: isDoc && bundled.mimeType === 'image/webp',
      preferredAltText
    }
    if (assetId && !item.assetIds.includes(assetId)) item.assetIds.push(assetId)
    if (normalizedPath && !item.storagePaths.includes(normalizedPath)) item.storagePaths.push(normalizedPath)
    if (sourceUrl && !item.sourceUrls.includes(sourceUrl.trim())) item.sourceUrls.push(sourceUrl.trim())
    if (isDoc && bundled.mimeType === 'image/webp') item.isCertificateDocument = true
    if (preferredAltText && !item.preferredAltText) item.preferredAltText = preferredAltText
    queueByZipPath.set(bundled.zipPath, item)
  }

  for (const lib of archive.libraryAssets ?? []) {
    registerLooseMediaTarget(lib.id, lib.storagePath, lib.sourceUrl, lib.isCertificateDocument, lib.altText)
  }
  if (includePublished && archive.published) {
    appendMediaUploadPlanForSnapshot(plan, archive.published.snapshot, bundle, existingLibraryById, existingLibraryByPath, queueByZipPath, reusedZipPaths)
  }
  for (const draft of archive.drafts) {
    appendMediaUploadPlanForSnapshot(plan, draft.snapshot, bundle, existingLibraryById, existingLibraryByPath, queueByZipPath, reusedZipPaths)
  }
  for (const cert of certificatesToRestore) {
    for (const img of cert.images) {
      registerLooseMediaTarget(img.mediaAssetId, img.storagePath, img.sourceUrl, true)
    }
  }
  if (archive.contactLinks?.cv) {
    const cvPath = normalizePortfolioMediaPath(archive.contactLinks.cv)
    if (cvPath) registerLooseMediaTarget(null, cvPath, archive.contactLinks.cv, false)
  }
  plan.uploadQueue = [...queueByZipPath.values()]

  const { uploadedRows, assetIdMap, urlMap } = await uploadMediaBatch(plan, options?.onProgress)
  options?.onProgress?.({ phase: 'saving', current: plan.uploadQueue.length, total: plan.uploadQueue.length, label: 'Restoring workspace data...' })

  const createdDraftIds: string[] = []
  const createdCertIds: string[] = []
  let mediaFavoritesBeforeRestore: string[] | null = null

  try {
    // Preserve custom alt_text names and local Media Favorites for all library assets
    const nextMediaFavorites = readLocalMediaFavoriteIds()
    mediaFavoritesBeforeRestore = [...nextMediaFavorites]
    for (const lib of archive.libraryAssets ?? []) {
      const mapped = assetIdMap.get(lib.id)
        ?? (lib.storagePath ? urlMap.get(normalizePortfolioMediaPath(lib.storagePath) ?? lib.storagePath) : undefined)
        ?? (lib.sourceUrl ? urlMap.get(normalizePortfolioMediaPath(lib.sourceUrl) ?? lib.sourceUrl) : undefined)
      if (!mapped) continue
      if (lib.isFavorite) nextMediaFavorites.add(mapped.row.id)
      if (lib.altText.trim() && uploadedRows.some((r) => r.id === mapped.row.id) && lib.altText.trim() !== mapped.row.alt_text) {
        await renameMediaAssetMetadata({ id: mapped.row.id, name: lib.altText.trim(), existing: mapped.row }).catch(() => undefined)
      }
    }
    writeLocalMediaFavoriteIds(nextMediaFavorites)

    // Publish exported live snapshot first (using a temporary draft that is immediately discarded) so <=10 drafts still fit cleanly
    let publishedRestored = false
    let currentPublishedNumber = (await editorPublishRepository.getPublishedRevision().catch(() => null))?.revision_number ?? null
    if (includePublished && archive.published) {
      const pubCandidate = clone(archive.published.snapshot)
      applyRemappedMediaToSnapshot(pubCandidate, assetIdMap, urlMap)
      pubCandidate.revision = { baseRevisionNumber: currentPublishedNumber, draftRevisionNumber: null }
      const tempDraft = await editorDraftRepository.saveDraft({
        snapshot: pubCandidate,
        mediaReferences: buildDraftMediaReferences(pubCandidate, assetIdMap),
        expectedBaseRevision: currentPublishedNumber,
        createNew: true
      })
      try {
        const activated = await editorPublishRepository.publishDraft({
          draftRevisionId: tempDraft.revision.id,
          expectedPublishedRevision: currentPublishedNumber,
          expectedDraftLockVersion: tempDraft.revision.lock_version,
          note: archive.published.publish_note || 'Restored from ZIP archive'
        })
        currentPublishedNumber = activated.revision_number
        publishedRestored = true
      } finally {
        await editorDraftRepository.discardDraft(tempDraft.revision.id).catch(() => undefined)
      }
    }

    // Restore all Drafts in ascending revision order + re-link Draft Favorites
    const sortedDrafts = [...archive.drafts].sort((a, b) => a.revision_number - b.revision_number)
    const draftIdMap = new Map<string, string>()
    for (const draft of sortedDrafts) {
      const candidate = clone(draft.snapshot)
      applyRemappedMediaToSnapshot(candidate, assetIdMap, urlMap)
      const validatedDraft = validateEditorSnapshot(candidate)
      if (!validatedDraft.valid || !validatedDraft.value) {
        throw new Error(validatedDraft.errors[0] || `Draft #${draft.revision_number} failed post-remap validation.`)
      }
      validatedDraft.value.revision = { baseRevisionNumber: currentPublishedNumber, draftRevisionNumber: null }
      const savedDraft = await editorDraftRepository.saveDraft({
        snapshot: validatedDraft.value,
        mediaReferences: buildDraftMediaReferences(validatedDraft.value, assetIdMap),
        expectedBaseRevision: currentPublishedNumber,
        createNew: true
      })
      createdDraftIds.push(savedDraft.revision.id)
      const restoredName = draft.draft_name?.trim().slice(0, 80) || null
      if (restoredName) {
        await editorDraftRepository.renameDraft({
          draftRevisionId: savedDraft.revision.id,
          draftName: restoredName,
          expectedDraftLockVersion: savedDraft.revision.lock_version
        })
      }
      draftIdMap.set(draft.id, savedDraft.revision.id)
    }

    let favoritesRestored = 0
    if (archive.favorites.length > 0) {
      const existingFavorites = await favoriteRepository.listFavorites().catch(() => [])
      const alreadyFavoritedIds = new Set(existingFavorites.map((entry) => entry.revision.id))
      let remainingFavSlots = Math.max(0, 8 - existingFavorites.length)
      for (const fav of archive.favorites) {
        if (remainingFavSlots <= 0) {
          warnings.push('Some Draft Favorites were skipped because the destination account reached the 8-favorite limit.')
          break
        }
        const nextDraftId = draftIdMap.get(fav.revision_id)
        if (!nextDraftId || alreadyFavoritedIds.has(nextDraftId)) continue
        await favoriteRepository.addFavorite(nextDraftId)
        alreadyFavoritedIds.add(nextDraftId)
        favoritesRestored += 1
        remainingFavSlots -= 1
      }
    }

    // Restore Design System Workspace (themes, templates, component presets)
    const designSystem = useDesignSystemStore()
    const dsOutcome = await designSystem.replaceWorkspace(archive.designSystem)
    if (!dsOutcome.localSaved) {
      throw new Error(dsOutcome.message || 'Design System restore failed.')
    }

    // Restore Certificates CRUD table (certificates + certificate_images)
    let certificatesRestored = 0
    if (certificatesToRestore.length > 0) {
      const validDestinationAssetIds = new Set<string>([
        ...existingLibraryById.keys(),
        ...uploadedRows.map((row) => row.id)
      ])
      const resolveCertImageMap = (img: BackupCertificateImageEntry) => (
        (img.mediaAssetId ? assetIdMap.get(img.mediaAssetId) : undefined)
        ?? (img.storagePath ? urlMap.get(normalizePortfolioMediaPath(img.storagePath) ?? img.storagePath) : undefined)
        ?? (img.sourceUrl ? (urlMap.get(normalizePortfolioMediaPath(img.sourceUrl) ?? img.sourceUrl) ?? urlMap.get(img.sourceUrl.trim())) : undefined)
      )

      if (isSupabaseConfigured()) {
        const certRows = certificatesToRestore.map((cert) => ({
          id: cert.id,
          title: cert.title,
          date: cert.date,
          description: cert.description,
          order_index: cert.orderIndex,
          active: cert.active
        }))
        await supabaseUpsert('certificates', certRows)
        for (const cert of certificatesToRestore) {
          if (!preExistingCertIds.has(cert.id)) createdCertIds.push(cert.id)
          await supabaseRestRequest('certificate_images', {
            method: 'DELETE',
            query: `?certificate_id=eq.${encodeURIComponent(cert.id)}`,
            prefer: 'return=minimal'
          })
          const imageRows = cert.images.map((img) => {
            const mapped = resolveCertImageMap(img)
            const candidateAssetId = mapped?.row.id ?? (img.mediaAssetId && validDestinationAssetIds.has(img.mediaAssetId) ? img.mediaAssetId : null)
            return {
              id: img.id || crypto.randomUUID(),
              certificate_id: cert.id,
              role: img.role,
              order_index: img.orderIndex,
              media_asset_id: candidateAssetId,
              object_position: img.objectPosition || 'center center',
              placeholder_config: img.placeholderConfig ?? {}
            }
          })
          if (imageRows.length > 0) {
            await supabaseUpsert('certificate_images', imageRows)
          }
        }
        certificatesRestored = certificatesToRestore.length
      } else {
        const cards = certificatesToRestore.map((cert) => {
          const thumbImg = cert.images.find((img) => img.role === 'thumbnail')
          const detailImgs = cert.images.filter((img) => img.role === 'detail').sort((a, b) => a.orderIndex - b.orderIndex)
          const toPhotoArea = (img: BackupCertificateImageEntry | undefined, fallbackId: string, fallbackLabel: string) => {
            const mapped = img ? resolveCertImageMap(img) : undefined
            const ph = img?.placeholderConfig ?? {}
            return {
              id: img?.id || fallbackId,
              source: mapped?.previewUrl ?? img?.sourceUrl ?? '',
              placeholder: {
                label: typeof ph.label === 'string' ? ph.label : fallbackLabel,
                hint: typeof ph.hint === 'string' ? ph.hint : 'Pilih gambar di Admin',
                color: typeof ph.color === 'string' ? ph.color : 'rgba(54, 45, 37, 0.45)',
                opacity: typeof ph.opacity === 'number' ? ph.opacity : 1
              },
              image: { objectPosition: img?.objectPosition || 'center center' }
            }
          }
          return {
            id: cert.id,
            title: cert.title,
            date: cert.date,
            description: cert.description,
            order: cert.orderIndex,
            active: cert.active,
            thumbnail: toPhotoArea(thumbImg, `${cert.id}-thumbnail`, 'Thumbnail sertif'),
            detailImages: detailImgs.map((d, dIdx) => toPhotoArea(d, `${cert.id}-detail-${dIdx + 1}`, `Foto Sertifikat ${dIdx + 1}`))
          }
        })
        await certificateRepository.replaceAll(cards)
        certificatesRestored = cards.length
      }
    }

    // Restore Admin Contact Auto-Fill (WhatsApp, LinkedIn, CV, Recipient Email)
    let contactRestored = false
    if (archive.contactLinks) {
      const rawCv = (archive.contactLinks.cv ?? '').trim()
      const cvNorm = rawCv ? normalizePortfolioMediaPath(rawCv) : null
      const mappedCv = (cvNorm ? urlMap.get(cvNorm)?.previewUrl : undefined) ?? (rawCv ? urlMap.get(rawCv)?.previewUrl : undefined)
      await contactLinksRepository.save({
        whatsapp: archive.contactLinks.whatsapp ?? '',
        linkedin: archive.contactLinks.linkedin ?? '',
        cv: mappedCv ?? rawCv,
        recipientEmail: archive.contactLinks.recipientEmail ?? ''
      })
      contactRestored = true
    }

    // Restore Messages (loved & unloved with original created_at + auto-destroy expires_at)
    let messagesRestored = 0
    let messagesSkippedExpired = 0
    if (archive.messages && archive.messages.length > 0) {
      if (isSupabaseConfigured()) {
        const rpcOutcome = await supabaseRpc<{ restored?: number; skipped_expired?: number }>('restore_archived_messages', {
          p_messages: archive.messages
        })
        messagesRestored = Number(rpcOutcome?.restored ?? 0)
        messagesSkippedExpired = Number(rpcOutcome?.skipped_expired ?? 0)
      } else {
        warnings.push('Inbox messages were skipped because Supabase is not configured in offline mode.')
      }
    }

    return {
      draftsRestored: sortedDrafts.length,
      favoritesRestored,
      publishedRestored,
      mediaUploadedCount: uploadedRows.length,
      mediaReusedCount: reusedZipPaths.size,
      certificatesRestored,
      contactRestored,
      messagesRestored,
      messagesSkippedExpired,
      warnings
    }
  } catch (error) {
    if (mediaFavoritesBeforeRestore) {
      try { writeLocalMediaFavoriteIds(new Set(mediaFavoritesBeforeRestore)) } catch { /* ignore storage fallback */ }
    }
    await Promise.allSettled([
      ...createdDraftIds.map((draftId) => editorDraftRepository.discardDraft(draftId)),
      ...createdCertIds.map((certId) => certificateRepository.delete(certId)),
      ...uploadedRows.map((row) => deleteLibraryMedia(row))
    ])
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

function updateCrc32(runningCrc: number, bytes: Uint8Array): number {
  let crc = runningCrc ^ 0xffffffff
  for (let index = 0; index < bytes.length; index += 1) {
    crc = (crc >>> 8) ^ (crcTable[(crc ^ bytes[index]!) & 0xff] ?? 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function crc32(bytes: Uint8Array): number {
  return updateCrc32(0, bytes)
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, 0))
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
  if (entries.length > MAX_ZIP16_ENTRIES) {
    throw new Error(`ZIP format supports at most ${MAX_ZIP16_ENTRIES} entries.`)
  }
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
  const totalArchiveBytes = offset + central.length + end.length
  if (totalArchiveBytes > MAX_ZIP32_BYTES) {
    throw new Error('ZIP archive exceeds standard 32-bit ZIP size bounds (4 GiB).')
  }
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

interface IndexedZipEntry {
  name: string
  crc32: number
  size: number
  slice: Blob
}

async function readBlobHeadAndCrc32(blob: Blob): Promise<{ head: Uint8Array; crc32: number }> {
  let runningCrc = 0
  let head = new Uint8Array(0)
  for (let offset = 0; offset < blob.size; offset += STREAM_CHUNK_BYTES) {
    const end = Math.min(blob.size, offset + STREAM_CHUNK_BYTES)
    const chunk = new Uint8Array(await blob.slice(offset, end).arrayBuffer())
    if (head.length < 16) {
      const take = Math.min(16 - head.length, chunk.length)
      const merged = new Uint8Array(head.length + take)
      merged.set(head, 0)
      merged.set(chunk.subarray(0, take), head.length)
      head = merged
    }
    runningCrc = updateCrc32(runningCrc, chunk)
    if (end < blob.size) await yieldToMain()
  }
  return { head, crc32: runningCrc }
}

async function indexBackupZipEntries(blob: Blob): Promise<Map<string, IndexedZipEntry>> {
  if (blob.size > MAX_ZIP32_BYTES) throw new Error('ZIP exceeds standard 32-bit archive bounds.')
  if (blob.size < 22) throw new Error('ZIP archive is too small or truncated.')

  const tailStart = Math.max(0, blob.size - 65_557)
  const tailBytes = new Uint8Array(await blob.slice(tailStart, blob.size).arrayBuffer())
  const tailView = new DataView(tailBytes.buffer, tailBytes.byteOffset, tailBytes.byteLength)
  let localEndOffset = -1
  for (let offset = tailBytes.length - 22; offset >= 0; offset -= 1) {
    if (readU32(tailView, offset) === 0x06054b50) { localEndOffset = offset; break }
  }
  if (localEndOffset < 0) throw new Error('ZIP end record was not found.')

  const endOffset = tailStart + localEndOffset
  const diskNumber = readU16(tailView, localEndOffset + 4)
  const centralDisk = readU16(tailView, localEndOffset + 6)
  const diskEntries = readU16(tailView, localEndOffset + 8)
  const count = readU16(tailView, localEndOffset + 10)
  const centralSize = readU32(tailView, localEndOffset + 12)
  const centralOffset = readU32(tailView, localEndOffset + 16)
  if (diskNumber !== 0 || centralDisk !== 0 || diskEntries !== count) {
    throw new Error('Multi-disk ZIP archives are not supported.')
  }
  if (centralOffset + centralSize > endOffset || centralSize > MAX_JSON_ENTRY_BYTES) {
    throw new Error('ZIP central directory bounds are invalid.')
  }

  const centralBytes = new Uint8Array(await blob.slice(centralOffset, centralOffset + centralSize).arrayBuffer())
  const centralView = new DataView(centralBytes.buffer, centralBytes.byteOffset, centralBytes.byteLength)
  const entries = new Map<string, IndexedZipEntry>()
  let cursor = 0

  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > centralBytes.length || readU32(centralView, cursor) !== 0x02014b50) {
      throw new Error('ZIP central directory is invalid.')
    }
    const method = readU16(centralView, cursor + 10)
    const checksum = readU32(centralView, cursor + 16)
    const compressedSize = readU32(centralView, cursor + 20)
    const size = readU32(centralView, cursor + 24)
    const nameLength = readU16(centralView, cursor + 28)
    const extraLength = readU16(centralView, cursor + 30)
    const commentLength = readU16(centralView, cursor + 32)
    const localOffset = readU32(centralView, cursor + 42)
    if (cursor + 46 + nameLength + extraLength + commentLength > centralBytes.length) {
      throw new Error('ZIP central entry exceeds archive bounds.')
    }
    if (method !== 0 || compressedSize !== size) {
      throw new Error('Compressed ZIP imports are not supported; use an app-generated package.')
    }

    const name = assertSafeArchiveEntryName(decoder.decode(centralBytes.subarray(cursor + 46, cursor + 46 + nameLength)))
    if (entries.has(name)) throw new Error(`ZIP contains duplicate entry "${name}".`)

    if (localOffset + 30 > centralOffset) throw new Error('ZIP local entry is invalid.')
    const localHeader = new Uint8Array(await blob.slice(localOffset, localOffset + 30).arrayBuffer())
    const localView = new DataView(localHeader.buffer, localHeader.byteOffset, localHeader.byteLength)
    if (readU32(localView, 0) !== 0x04034b50) throw new Error('ZIP local entry is invalid.')
    if (readU16(localView, 8) !== 0) throw new Error('Compressed ZIP entries are not supported.')

    const localNameLength = readU16(localView, 26)
    const localExtraLength = readU16(localView, 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    if (dataStart + size > centralOffset) throw new Error(`ZIP entry "${name}" overflows central directory.`)

    const localNameBytes = new Uint8Array(await blob.slice(localOffset + 30, localOffset + 30 + localNameLength).arrayBuffer())
    if (decoder.decode(localNameBytes) !== name) throw new Error(`ZIP header mismatch on entry "${name}".`)

    entries.set(name, {
      name,
      crc32: checksum,
      size,
      slice: blob.slice(dataStart, dataStart + size)
    })
    cursor += 46 + nameLength + extraLength + commentLength
    if ((index & 63) === 63) await yieldToMain()
  }

  return entries
}

function detectBundledMediaMimeFromBytes(
  bytes: Uint8Array,
  mimeHint?: string | null,
  pathHint?: string | null
): BackupBundledMime | null {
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
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm'
  }
  if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!)
    if (brand === 'qt  ' || mimeHint?.toLowerCase() === 'video/quicktime' || pathHint?.toLowerCase().endsWith('.mov')) {
      return 'video/quicktime'
    }
    return 'video/mp4'
  }
  return null
}

function validateAndDecodeJsonEntry(_name: string, bytes: Uint8Array, securityErrors: string[]): unknown {
  const parsed = JSON.parse(decoder.decode(bytes)) as unknown
  suspiciousKeyScan(parsed, _name, securityErrors)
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

async function readIndexedJsonEntry(entry: IndexedZipEntry, securityErrors: string[]): Promise<unknown> {
  if (entry.size > MAX_JSON_ENTRY_BYTES) {
    throw new Error(`ZIP JSON entry "${entry.name}" exceeds maximum metadata size.`)
  }
  const bytes = new Uint8Array(await entry.slice.arrayBuffer())
  if (crc32(bytes) !== entry.crc32) {
    throw new Error(`ZIP integrity check failed for "${entry.name}".`)
  }
  return validateAndDecodeJsonEntry(entry.name, bytes, securityErrors)
}

async function buildValidatedEmbeddedMedia(
  entries: Map<string, IndexedZipEntry>,
  mediaIndexRaw: unknown,
  errors: string[]
): Promise<EmbeddedBackupMediaBundle> {
  const bundle = emptyEmbeddedMediaBundle()
  const indexByZipPath = new Map<string, BackupMediaIndexEntry>()

  if (mediaIndexRaw !== undefined) {
    if (!Array.isArray(mediaIndexRaw)) {
      errors.push('media-index.json must be an array.')
      return bundle
    }
    for (const [idx, item] of mediaIndexRaw.entries()) {
      if (!isRecord(item) || typeof item.zipPath !== 'string' || !isSupportedBundledMime(item.mimeType)) {
        errors.push(`media-index.json[${idx}] is invalid.`)
        continue
      }
      if (!item.zipPath.startsWith('media/')) {
        errors.push(`media-index.json[${idx}].zipPath must start with "media/".`)
        continue
      }
      indexByZipPath.set(item.zipPath, item as unknown as BackupMediaIndexEntry)
      const indexed = entries.get(item.zipPath)
      if (!indexed) {
        errors.push(`ZIP is missing bundled media file "${item.zipPath}".`)
        continue
      }
      if (typeof item.byteLength === 'number' && indexed.size !== item.byteLength) {
        errors.push(`Bundled media "${item.zipPath}" length mismatch.`)
      }
    }
  }

  for (const [entryName, indexed] of entries) {
    if (!entryName.startsWith('media/')) continue
    if (!/^media\/[a-zA-Z0-9._/-]+$/.test(entryName)) {
      errors.push(`Bundled media path "${entryName}" contains invalid characters.`)
      continue
    }
    if (indexed.size === 0) {
      errors.push(`Bundled media file "${entryName}" is empty.`)
      continue
    }
    const { head, crc32: actualCrc } = await readBlobHeadAndCrc32(indexed.slice)
    if (actualCrc !== indexed.crc32) {
      throw new Error(`ZIP integrity check failed for "${entryName}".`)
    }
    const indexMeta = indexByZipPath.get(entryName)
    const detectedMime = detectBundledMediaMimeFromBytes(head, indexMeta?.mimeType, entryName)
    if (!detectedMime) {
      errors.push(`Bundled media file "${entryName}" is not a valid WEBP, GIF, MP4, WEBM, or MOV file.`)
      continue
    }
    const rule = BUNDLED_MEDIA_RULE_BY_MIME[detectedMime]
    const extension = entryName.split('.').pop()?.toLowerCase() ?? ''
    const expectedExt = rule.ext
    if (extension !== expectedExt) {
      errors.push(`Bundled media file "${entryName}" extension does not match ${detectedMime}.`)
      continue
    }
    if (indexed.size > rule.maxBytes) {
      errors.push(`Bundled media file "${entryName}" exceeds the ${rule.maxBytes / MEBIBYTE}MB limit.`)
      continue
    }
    if (indexMeta && typeof indexMeta.crc32 === 'number' && actualCrc !== indexMeta.crc32) {
      errors.push(`Bundled media "${entryName}" checksum mismatch.`)
      continue
    }
    if (indexMeta && indexMeta.mimeType !== detectedMime) {
      errors.push(`Bundled media file "${entryName}" does not match declared MIME ${indexMeta.mimeType}.`)
      continue
    }

    const fileName = entryName.split('/').pop() || `asset.${expectedExt}`
    const fileRecord: EmbeddedBackupMediaFile = {
      zipPath: entryName,
      sourceBlob: indexed.slice,
      byteLength: indexed.size,
      mimeType: detectedMime,
      fileName,
      crc32: actualCrc,
      isCertificateDocument: Boolean(indexMeta?.isCertificateDocument || isCertificateDocumentAsset({
        storagePath: entryName.slice('media/'.length),
        mimeType: detectedMime
      }))
    }
    bundle.byZipPath.set(entryName, fileRecord)
    bundle.count += 1
    bundle.totalBytes += indexed.size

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
  const emptySummary: BackupValidationSummary = {
    drafts: 0,
    favorites: 0,
    published: 0,
    themes: 0,
    mediaReferences: 0,
    bundledMedia: 0,
    libraryAssets: 0,
    unusedLibraryAssets: 0,
    messages: 0,
    savedMessages: 0,
    certificates: 0,
    hasContactLinks: false
  }
  try {
    const headerBytes = new Uint8Array(await file.slice(0, Math.min(file.size, 4)).arrayBuffer())
    const isZipBytes = headerBytes.length >= 2 && headerBytes[0] === 0x50 && headerBytes[1] === 0x4b
    if (!isZipBytes) {
      return validateBackupValue(JSON.parse(await file.text()) as unknown)
    }

    const entries = await indexBackupZipEntries(file)
    const manifestEntry = entries.get('backup.json')
    if (!manifestEntry) {
      throw new Error('ZIP does not contain backup.json.')
    }

    const securityErrors: string[] = []
    const verifiedJsonEntries = new Set<string>(['backup.json'])
    const parsedManifest = await readIndexedJsonEntry(manifestEntry, securityErrors)
    let mediaIndexParsed: unknown
    for (const auxiliaryJson of ['drafts.json', 'favorites.json', 'library-assets.json', 'messages.json', 'certificates.json', 'contact-links.json', 'media-index.json']) {
      const auxEntry = entries.get(auxiliaryJson)
      if (!auxEntry) continue
      verifiedJsonEntries.add(auxiliaryJson)
      const parsedAux = await readIndexedJsonEntry(auxEntry, securityErrors)
      if (auxiliaryJson === 'media-index.json') mediaIndexParsed = parsedAux
    }

    for (const [entryName, indexed] of entries) {
      if (entryName.startsWith('media/') || verifiedJsonEntries.has(entryName)) continue
      const { crc32: actualCrc } = await readBlobHeadAndCrc32(indexed.slice)
      if (actualCrc !== indexed.crc32) {
        throw new Error(`ZIP integrity check failed for "${entryName}".`)
      }
    }

    const baseResult = validateBackupValue(parsedManifest)
    if (securityErrors.length) {
      for (const err of securityErrors) if (!baseResult.errors.includes(err)) baseResult.errors.unshift(err)
      baseResult.valid = false
    }

    const mediaErrors: string[] = []
    const embeddedMedia = await buildValidatedEmbeddedMedia(entries, mediaIndexParsed, mediaErrors)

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
      if ('libraryAssets' in archive && Array.isArray(archive.libraryAssets)) {
        for (const lib of archive.libraryAssets) {
          if ((lib.storagePath || lib.sourceUrl) && !findBundledFileForTarget(embeddedMedia, lib.id, lib.storagePath, lib.sourceUrl)) {
            missingBundledTargets += 1
          }
        }
      }
      if ('certificates' in archive && Array.isArray(archive.certificates)) {
        for (const cert of archive.certificates) {
          for (const img of cert.images) {
            if ((img.storagePath || img.sourceUrl) && !findBundledFileForTarget(embeddedMedia, img.mediaAssetId, img.storagePath, img.sourceUrl)) {
              missingBundledTargets += 1
            }
          }
        }
      }
      if (entries.has('media-index.json') && missingBundledTargets > 0) {
        baseResult.errors.push(`ZIP archive is missing ${missingBundledTargets} referenced media binary file(s).`)
        baseResult.valid = false
      } else if (!entries.has('media-index.json') && missingBundledTargets > 0) {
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
  const mime = inferBundledMediaMime(mimeHint, normalizedPath || url)
  const ext = BUNDLED_MEDIA_RULE_BY_MIME[mime].ext
  if (normalizedPath) {
    const cleaned = sanitizeZipEntryPath(normalizedPath.replace(/\.[^.]+$/, '') + '.' + ext)
    return `media/${cleaned}`
  }
  const safeStem = assetId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || 'asset'
  return `media/static/${safeStem}.${ext}`
}

function collectMediaTargetsForRevisions(
  revisions: RevisionRecord[],
  extras?: {
    libraryAssets?: BackupLibraryAsset[]
    certificates?: BackupCertificateEntry[]
    contactLinks?: ContactSocialLinks | null
  }
): PendingExportMediaTarget[] {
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

  const registerTarget = (input: {
    bucket: string | null | undefined
    storagePath: string | null | undefined
    uri: string | null | undefined
    assetId: string
    mimeHint: string | null
    isCertDoc: boolean
  }) => {
    if (!input.uri && !input.storagePath) return
    const { key, normalizedPath } = canonicalSourceKey(input.bucket, input.storagePath, input.uri)
    const existing = bySourceKey.get(key) ?? {
      sourceKey: key,
      zipPath: claimZipPath(makeExportZipPath(normalizedPath, input.assetId, input.mimeHint, input.uri ?? null)),
      storagePath: normalizedPath,
      sourceUrl: input.uri || null,
      assetIds: new Set<string>(),
      storagePaths: new Set<string>(),
      sourceUrls: new Set<string>(),
      declaredMimeType: input.mimeHint,
      isCertificateDocument: input.isCertDoc
    }
    if (input.assetId) existing.assetIds.add(input.assetId)
    if (normalizedPath) existing.storagePaths.add(normalizedPath)
    if (input.storagePath) existing.storagePaths.add(input.storagePath.replace(/^\/+/, ''))
    if (input.uri) existing.sourceUrls.add(input.uri.trim())
    if (input.isCertDoc) existing.isCertificateDocument = true
    bySourceKey.set(key, existing)
  }

  for (const revision of revisions) {
    for (const ref of revision.snapshot.media.references) {
      registerTarget({
        bucket: ref.bucket,
        storagePath: ref.storagePath,
        uri: ref.uri,
        assetId: ref.assetId,
        mimeHint: ref.mimeType ?? null,
        isCertDoc: isCertificateDocumentAsset({ storagePath: ref.storagePath, mimeType: ref.mimeType })
      })
    }

    for (const card of revision.snapshot.certificateCards ?? []) {
      const urls = [card.thumbnail?.source, ...(card.detailImages ?? []).map((entry) => entry?.source)]
      for (const raw of urls) {
        const url = typeof raw === 'string' ? raw.trim() : ''
        if (!url) continue
        registerTarget({
          bucket: PORTFOLIO_MEDIA_BUCKET,
          storagePath: null,
          uri: url,
          assetId: '',
          mimeHint: url.toLowerCase().includes('.gif') ? 'image/gif' : 'image/webp',
          isCertDoc: true
        })
      }
    }
  }

  for (const lib of extras?.libraryAssets ?? []) {
    registerTarget({
      bucket: lib.storageBucket,
      storagePath: lib.storagePath,
      uri: lib.sourceUrl,
      assetId: lib.id,
      mimeHint: lib.mimeType || null,
      isCertDoc: lib.isCertificateDocument
    })
  }

  for (const cert of extras?.certificates ?? []) {
    for (const img of cert.images) {
      const url = img.sourceUrl?.trim() || null
      if (!img.storagePath && !url) continue
      registerTarget({
        bucket: PORTFOLIO_MEDIA_BUCKET,
        storagePath: img.storagePath,
        uri: url,
        assetId: img.mediaAssetId ?? '',
        mimeHint: (url || img.storagePath || '').toLowerCase().includes('.gif') ? 'image/gif' : 'image/webp',
        isCertDoc: true
      })
    }
  }

  if (extras?.contactLinks?.cv) {
    const cvPath = normalizePortfolioMediaPath(extras.contactLinks.cv)
    if (cvPath && /\.(?:webp|gif)$/i.test(cvPath)) {
      registerTarget({
        bucket: PORTFOLIO_MEDIA_BUCKET,
        storagePath: cvPath,
        uri: extras.contactLinks.cv,
        assetId: '',
        mimeHint: cvPath.toLowerCase().endsWith('.gif') ? 'image/gif' : 'image/webp',
        isCertDoc: false
      })
    }
  }

  return [...bySourceKey.values()]
}

async function fetchMediaBytesForExport(
  target: PendingExportMediaTarget,
  offlinePreviewUrls: Map<string, string>,
  signal?: AbortSignal
): Promise<{ bytes: Uint8Array; mimeType: BackupBundledMime }> {
  const timeoutController = new AbortController()
  const onParentAbort = () => timeoutController.abort()
  signal?.addEventListener('abort', onParentAbort, { once: true })
  const timeoutMs = BUNDLED_MEDIA_RULE_BY_MIME[inferBundledMediaMime(target.declaredMimeType, target.storagePath || target.sourceUrl)].isVideo
    ? VIDEO_FETCH_TIMEOUT_MS
    : FETCH_TIMEOUT_MS
  const timer = globalThis.setTimeout(() => timeoutController.abort(), timeoutMs)

  const readBlobVerified = async (blob: Blob, label: string): Promise<{ bytes: Uint8Array; mimeType: BackupBundledMime }> => {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (bytes.byteLength === 0) throw new Error(`Media "${label}" downloaded empty (0 bytes).`)
    const detected = detectBundledMediaMimeFromBytes(bytes, target.declaredMimeType, target.storagePath || label)
    if (!detected) {
      throw new Error(`Media "${label}" is not a valid WEBP, GIF, MP4, WEBM, or MOV file.`)
    }
    const file = new File([bytes], label, { type: detected })
    const purpose = BUNDLED_MEDIA_RULE_BY_MIME[detected].isVideo
      ? 'video'
      : (target.isCertificateDocument && detected === 'image/webp' ? 'document' : 'library')
    validateMediaUploadFile(file, purpose)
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

    if (fallbackUrl) {
      try {
        const response = await fetch(fallbackUrl, { cache: 'no-store', signal: timeoutController.signal })
        if (response.ok) return await readBlobVerified(await response.blob(), fallbackUrl.split('/').pop()?.split('?')[0] || target.zipPath)
      } catch (err) {
        if (signal?.aborted) throw new Error('Export cancelled.')
        if (!target.assetIds.has('media-profile-primary')) throw err
      }
    }

    // Fallback for stale Vite hashed path on the built-in primary portrait across builds
    if (target.assetIds.has('media-profile-primary')) {
      const builtInSource = createDefaultSiteSnapshot().mediaAssets[0]?.source
      if (builtInSource) {
        const builtInResponse = await fetch(builtInSource, { cache: 'no-store', signal: timeoutController.signal })
        if (builtInResponse.ok) return await readBlobVerified(await builtInResponse.blob(), 'media-profile-primary.webp')
      }
    }

    if (!fallbackUrl) {
      throw new Error(`Could not locate source URL for media "${[...target.assetIds][0] || target.storagePath || target.zipPath}".`)
    }
    throw new Error(`Could not download "${fallbackUrl}".`)
  } catch (error) {
    if (signal?.aborted) throw new Error('Export cancelled.')
    throw error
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
    libraryAssets?: BackupLibraryAsset[]
    certificates?: BackupCertificateEntry[]
    contactLinks?: ContactSocialLinks | null
  }
): Promise<{ binaryEntries: Array<{ name: string; content: Uint8Array }>; mediaIndex: BackupMediaIndexEntry[] }> {
  const targets = collectMediaTargetsForRevisions(revisions, {
    libraryAssets: options?.libraryAssets,
    certificates: options?.certificates,
    contactLinks: options?.contactLinks
  })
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
      const expectedExt = BUNDLED_MEDIA_RULE_BY_MIME[mimeType].ext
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
  const { binaryEntries, mediaIndex } = await bundleMediaEntriesForZip(revisions, {
    ...options,
    libraryAssets: backup.libraryAssets,
    certificates: backup.certificates,
    contactLinks: backup.contactLinks
  })
  if (options?.signal?.aborted) throw new Error('Export cancelled.')
  options?.onProgress?.({ phase: 'packing', current: mediaIndex.length, total: mediaIndex.length })

  const entries: Array<{ name: string; content: string | Uint8Array }> = [
    { name: 'backup.json', content: JSON.stringify(backup, null, 2) },
    { name: 'published-snapshot.json', content: backup.published ? serializeEditorSnapshot(backup.published.snapshot) : 'null' },
    { name: 'drafts.json', content: JSON.stringify(backup.drafts, null, 2) },
    { name: 'favorites.json', content: JSON.stringify(backup.favorites, null, 2) },
    { name: 'library-assets.json', content: JSON.stringify(backup.libraryAssets ?? [], null, 2) },
    { name: 'messages.json', content: JSON.stringify(backup.messages ?? [], null, 2) },
    { name: 'certificates.json', content: JSON.stringify(backup.certificates ?? [], null, 2) },
    { name: 'contact-links.json', content: JSON.stringify(backup.contactLinks ?? null, null, 2) },
    { name: 'theme.json', content: JSON.stringify(backup.activeTheme, null, 2) },
    { name: 'design-tokens.json', content: JSON.stringify(backup.designTokens, null, 2) },
    { name: 'runtime-diagnostics.json', content: JSON.stringify(getRuntimeDiagnostics(), null, 2) },
    { name: 'media-index.json', content: JSON.stringify(mediaIndex, null, 2) },
    {
      name: 'README.txt',
      content: 'Tali-Temali portable portfolio ZIP archive. All drafts, favorites, published snapshots, gallery assets, messages (with auto-destroy timestamps), certificates, contact links, styles, and media binaries are bundled inside this package for cross-account Admin Maintenance restore. Passwords, API keys, and auth tokens are never embedded.'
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
  const rawFavorites = scope === 'favorites' ? clone(backup.favorites) : []
  const favoriteIds = new Set(rawFavorites.map((fav) => fav.revision_id))
  const scopedDrafts = scope === 'favorites'
    ? clone(backup.drafts.filter((draft) => favoriteIds.has(draft.id)))
    : clone(backup.drafts)
  const includedDraftIds = new Set(scopedDrafts.map((draft) => draft.id))
  const scopedFavorites = rawFavorites.filter((fav) => includedDraftIds.has(fav.revision_id))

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
