export interface CertificatePhotoPlaceholder {
  label: string
  hint: string
  color: string
  opacity: number
}

export const CERT_SUMMARY_MAX_LENGTH = 80
export const CERT_DETAIL_MAX_LENGTH = 210
const CERT_DESCRIPTION_PREFIX = '__CERT_DESC_V1__:'

export interface DecodedCertificateDescription {
  summary: string
  detail: string
}

export function encodeCertificateDescription(summary: string, detail = ''): string {
  const normalizedSummary = summary.trim().slice(0, CERT_SUMMARY_MAX_LENGTH)
  const normalizedDetail = detail.trim().slice(0, CERT_DETAIL_MAX_LENGTH)
  if (!normalizedDetail && !normalizedSummary.startsWith(CERT_DESCRIPTION_PREFIX)) {
    return normalizedSummary
  }
  return `${CERT_DESCRIPTION_PREFIX}${JSON.stringify({
    summary: normalizedSummary,
    detail: normalizedDetail
  })}`
}

export function decodeCertificateDescription(raw: string | null | undefined): DecodedCertificateDescription {
  const text = typeof raw === 'string' ? raw : ''
  if (!text.startsWith(CERT_DESCRIPTION_PREFIX)) {
    return { summary: text, detail: '' }
  }
  try {
    const parsed = JSON.parse(text.slice(CERT_DESCRIPTION_PREFIX.length)) as unknown
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>
      return {
        summary: typeof record.summary === 'string' ? record.summary : '',
        detail: typeof record.detail === 'string' ? record.detail : ''
      }
    }
  } catch {
    // Fallback safely on legacy/corrupted payloads
  }
  return { summary: text, detail: '' }
}

export interface CertificatePhotoArea {
  id: string
  source: string
  placeholder: CertificatePhotoPlaceholder
  image: {
    objectPosition: string
  }
}

export interface CertificateCard {
  id: string
  title: string
  date: string
  description: string
  thumbnail: CertificatePhotoArea
  detailImages: CertificatePhotoArea[]
  order?: number
  active?: boolean
}

export interface DefaultCertificates {
  title: string
  cards: CertificateCard[]
}

export const defaultCertificates: DefaultCertificates = {
  title: 'CERTIFIKAT',
  cards: [
    {
      id: 'cert-a',
      title: 'SERTIF A',
      date: '2025 - Now',
      description: encodeCertificateDescription(
        'Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do eiusmod.',
        'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco.'
      ),
      thumbnail: createCertificatePhotoArea('cert-a-thumbnail', 'Thumbnail sertif'),
      detailImages: [
        createCertificatePhotoArea('cert-a-detail-1', 'Foto Sertifikat 1'),
        createCertificatePhotoArea('cert-a-detail-2', 'Foto Sertifikat 2'),
        createCertificatePhotoArea('cert-a-detail-3', 'Foto Sertifikat 3')
      ]
    },
    {
      id: 'cert-b',
      title: 'SERTIF B',
      date: '2025 - Now',
      description: encodeCertificateDescription(
        'Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do eiusmod.',
        'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco.'
      ),
      thumbnail: createCertificatePhotoArea('cert-b-thumbnail', 'Thumbnail sertif'),
      detailImages: [
        createCertificatePhotoArea('cert-b-detail-1', 'Foto Sertifikat 1'),
        createCertificatePhotoArea('cert-b-detail-2', 'Foto Sertifikat 2')
      ]
    }
  ]
}

export function createCertificatePhotoArea(id: string, label: string): CertificatePhotoArea {
  return {
    id,
    source: '',
    placeholder: {
      label,
      hint: '420 × 297 px',
      color: 'rgba(54, 45, 37, 0.45)',
      opacity: 1
    },
    image: {
      objectPosition: 'center center'
    }
  }
}

export function cloneCertificateCard(card: CertificateCard): CertificateCard {
  return {
    ...card,
    thumbnail: {
      ...card.thumbnail,
      placeholder: { ...card.thumbnail.placeholder },
      image: { ...card.thumbnail.image }
    },
    detailImages: card.detailImages.map((image) => ({
      ...image,
      placeholder: { ...image.placeholder },
      image: { ...image.image }
    }))
  }
}

export default defaultCertificates
