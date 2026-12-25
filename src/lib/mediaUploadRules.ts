export type MediaUploadPurpose = 'library' | 'image' | 'document' | 'video'

export interface ValidatedMediaUpload {
  extension: 'webp' | 'gif' | 'mp4' | 'webm' | 'mov'
  mimeType: 'image/webp' | 'image/gif' | 'video/mp4' | 'video/webm' | 'video/quicktime'
  kind: 'image' | 'video'
  maximumBytes: number
}

interface MediaUploadRule extends ValidatedMediaUpload {
  acceptedMimeTypes: readonly string[]
}

const MEBIBYTE = 1024 * 1024

const MEDIA_UPLOAD_RULES: Record<ValidatedMediaUpload['extension'], MediaUploadRule> = {
  webp: {
    extension: 'webp',
    mimeType: 'image/webp',
    kind: 'image',
    maximumBytes: 2 * MEBIBYTE,
    acceptedMimeTypes: ['image/webp']
  },
  gif: {
    extension: 'gif',
    mimeType: 'image/gif',
    kind: 'image',
    maximumBytes: 10 * MEBIBYTE,
    acceptedMimeTypes: ['image/gif']
  },
  mp4: {
    extension: 'mp4',
    mimeType: 'video/mp4',
    kind: 'video',
    maximumBytes: 40 * MEBIBYTE,
    acceptedMimeTypes: ['video/mp4']
  },
  webm: {
    extension: 'webm',
    mimeType: 'video/webm',
    kind: 'video',
    maximumBytes: 40 * MEBIBYTE,
    acceptedMimeTypes: ['video/webm']
  },
  mov: {
    extension: 'mov',
    mimeType: 'video/quicktime',
    kind: 'video',
    maximumBytes: 40 * MEBIBYTE,
    acceptedMimeTypes: ['video/quicktime']
  }
}

export const MAX_VIDEO_ASSETS = 6

export const MEDIA_LIBRARY_FILE_ACCEPT = '.webp,.gif,image/webp,image/gif'
export const EDITOR_IMAGE_FILE_ACCEPT = '.webp,.gif,image/webp,image/gif'
export const CERTIFICATE_DOCUMENT_FILE_ACCEPT = '.webp,image/webp'
export const VIDEO_MEDIA_FILE_ACCEPT = '.mp4,.webm,.mov,video/mp4,video/webm,video/quicktime'

/** Returns true when a Media Library asset belongs to the Dokumen (WEBP sertifikat) category. */
export function isCertificateDocumentAsset(asset: { storagePath?: string | null; mimeType?: string | null }): boolean {
  const path = asset.storagePath ?? ''
  const mime = (asset.mimeType ?? '').toLowerCase()
  return mime === 'image/webp' && (
    path.startsWith('draft/library/documents/')
    || path.startsWith('published/certificates/')
  )
}

function extensionFromFileName(name: string): string {
  return name.split('.').pop()?.trim().toLocaleLowerCase() ?? ''
}

function supportedFormats(purpose: MediaUploadPurpose): string {
  if (purpose === 'document') return 'WEBP (khusus dokumen sertifikat)'
  if (purpose === 'video') return 'MP4, WEBM, dan MOV'
  return 'WEBP dan GIF'
}

function limitLabel(bytes: number): string {
  return `${bytes / MEBIBYTE}MB`
}

/**
 * The single product-level validation boundary shared by Manage Media,
 * Editor uploads, and the Media Repository. Storage and persistence remain
 * owned by the repository; this helper only validates the incoming File.
 */
export function validateMediaUploadFile(
  file: File,
  purpose: MediaUploadPurpose = 'library'
): ValidatedMediaUpload {
  const extension = extensionFromFileName(file.name)
  const rule = MEDIA_UPLOAD_RULES[extension as ValidatedMediaUpload['extension']]
  const matchesPurpose = Boolean(
    rule && (
      purpose === 'document'
        ? rule.extension === 'webp'
        : purpose === 'video'
          ? rule.kind === 'video'
          : rule.kind === 'image'
    )
  )
  if (!matchesPurpose) {
    const displayExtension = extension || 'tanpa ekstensi'
    throw new Error(`Format file .${displayExtension} tidak didukung. Hanya ${supportedFormats(purpose)}.`)
  }
  if (file.type && !rule.acceptedMimeTypes.includes(file.type.toLocaleLowerCase())) {
    throw new Error(`Tipe file "${file.type}" tidak sesuai dengan format .${rule.extension}.`)
  }
  if (file.size > rule.maximumBytes) {
    throw new Error(`File "${file.name}" melebihi batas ${limitLabel(rule.maximumBytes)}.`)
  }
  return {
    extension: rule.extension,
    mimeType: rule.mimeType,
    kind: rule.kind,
    maximumBytes: rule.maximumBytes
  }
}
