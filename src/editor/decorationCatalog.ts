import stethoscopeSvg from '../assets/decorations/stethoscope.svg?raw'
import syringeIllustratedSvg from '../assets/decorations/syringe-illustrated.svg?raw'
import syringeLineSvg from '../assets/decorations/syringe-line.svg?raw'
import ecgWaveSvg from '../assets/decorations/ecg-wave.svg?raw'
import pillSvg from '../assets/decorations/pill.svg?raw'
import dnaHelixSvg from '../assets/decorations/dna-helix.svg?raw'
import moleculeHexSvg from '../assets/decorations/molecule-hex.svg?raw'
import certificateDocSvg from '../assets/decorations/certificate-doc.svg?raw'
import medalStarSvg from '../assets/decorations/medal-star.svg?raw'
import concentricOrbitSvg from '../assets/decorations/concentric-orbit.svg?raw'
import concentricCrosshairSvg from '../assets/decorations/concentric-crosshair.svg?raw'
import sparklesClusterSvg from '../assets/decorations/sparkles-cluster.svg?raw'
import sparkleStarSvg from '../assets/decorations/sparkle-star.svg?raw'
import plusCrossSvg from '../assets/decorations/plus-cross.svg?raw'
import curvedArrowSvg from '../assets/decorations/curved-arrow.svg?raw'
import botanicalLeafSvg from '../assets/decorations/botanical-leaf.svg?raw'
import titleSwooshSvg from '../assets/decorations/title-swoosh.svg?raw'
import polaroidTapeSvg from '../assets/decorations/polaroid-tape.svg?raw'
import dotGridSvg from '../assets/decorations/dot-grid.svg?raw'
import hexagonSvg from '../assets/decorations/hexagon.svg?raw'
import type { BackgroundSettings, EditorInstance, LayoutSettings } from '../types/editorSnapshot'

export type DecorationCategoryId = 'medical' | 'academic' | 'accents' | 'shapes'

export const DECORATION_MOTIF_IDS = [
  'stethoscope',
  'syringe-illustrated',
  'syringe-line',
  'ecg-wave',
  'pill',
  'dna-helix',
  'molecule-hex',
  'certificate-doc',
  'medal-star',
  'concentric-orbit',
  'concentric-crosshair',
  'sparkles-cluster',
  'sparkle-star',
  'plus-cross',
  'curved-arrow',
  'botanical-leaf',
  'title-swoosh',
  'polaroid-tape',
  'dot-grid',
  'hexagon',
  'blur-blob',
  'thin-ring',
  'soft-circle'
] as const

export type DecorationMotifId = (typeof DECORATION_MOTIF_IDS)[number]

export interface DecorationCategoryMeta {
  id: DecorationCategoryId
  label: string
}

export interface DecorationMotifDefinition {
  id: DecorationMotifId
  label: string
  category: DecorationCategoryId
  renderKind: 'svg' | 'css'
  svgRaw?: string
  defaultWidth: number
  defaultHeight: number
  defaultColor: string
  defaultOpacity: number
  defaultBlur?: number
  defaultRotation?: number
  supportsBlur?: boolean
}

export interface DefaultDecorationSeedSpec {
  instanceId: string
  sectionId: 'portfolio' | 'about' | 'education' | 'college' | 'shs' | 'experience' | 'certificate' | 'contact'
  motifId: DecorationMotifId
  label: string
  x: number
  y: number
  width: number
  height: number
  rotation?: number
  zIndex?: number
  color: string
  opacity: number
  blur?: number
}

export const DECORATION_CATEGORIES: readonly DecorationCategoryMeta[] = Object.freeze([
  { id: 'medical', label: 'Medical & Science' },
  { id: 'academic', label: 'Academic & Award' },
  { id: 'accents', label: 'Sparkles & Accents' },
  { id: 'shapes', label: 'Shapes & Glow' }
])

export const DECORATION_CATALOG: readonly DecorationMotifDefinition[] = Object.freeze([
  // Medical & Science (7 SVG)
  { id: 'stethoscope', label: 'Stethoscope', category: 'medical', renderKind: 'svg', svgRaw: stethoscopeSvg, defaultWidth: 110, defaultHeight: 110, defaultColor: '#FF9A86', defaultOpacity: 0.45 },
  { id: 'syringe-illustrated', label: 'Syringe (Filled)', category: 'medical', renderKind: 'svg', svgRaw: syringeIllustratedSvg, defaultWidth: 80, defaultHeight: 120, defaultColor: '#8D363A', defaultOpacity: 0.7 },
  { id: 'syringe-line', label: 'Syringe (Line)', category: 'medical', renderKind: 'svg', svgRaw: syringeLineSvg, defaultWidth: 72, defaultHeight: 72, defaultColor: '#FF9A86', defaultOpacity: 0.45 },
  { id: 'ecg-wave', label: 'Heartbeat ECG', category: 'medical', renderKind: 'svg', svgRaw: ecgWaveSvg, defaultWidth: 140, defaultHeight: 48, defaultColor: '#D62828', defaultOpacity: 0.65 },
  { id: 'pill', label: 'Capsule Pill', category: 'medical', renderKind: 'svg', svgRaw: pillSvg, defaultWidth: 52, defaultHeight: 52, defaultColor: '#FF9A86', defaultOpacity: 0.45 },
  { id: 'dna-helix', label: 'DNA Helix', category: 'medical', renderKind: 'svg', svgRaw: dnaHelixSvg, defaultWidth: 76, defaultHeight: 240, defaultColor: '#FFFFFF', defaultOpacity: 0.2 },
  { id: 'molecule-hex', label: 'Molecule Ring', category: 'medical', renderKind: 'svg', svgRaw: moleculeHexSvg, defaultWidth: 200, defaultHeight: 150, defaultColor: '#FFFFFF', defaultOpacity: 0.2 },

  // Academic & Award (4 SVG)
  { id: 'certificate-doc', label: 'Diploma Seal', category: 'academic', renderKind: 'svg', svgRaw: certificateDocSvg, defaultWidth: 150, defaultHeight: 150, defaultColor: '#F28C38', defaultOpacity: 0.35 },
  { id: 'medal-star', label: 'Ribbon Medal', category: 'academic', renderKind: 'svg', svgRaw: medalStarSvg, defaultWidth: 150, defaultHeight: 150, defaultColor: '#F28C38', defaultOpacity: 0.35 },
  { id: 'concentric-orbit', label: 'Concentric Orbit', category: 'academic', renderKind: 'svg', svgRaw: concentricOrbitSvg, defaultWidth: 160, defaultHeight: 160, defaultColor: '#F28C38', defaultOpacity: 0.25 },
  { id: 'concentric-crosshair', label: 'Dashed Crosshair', category: 'academic', renderKind: 'svg', svgRaw: concentricCrosshairSvg, defaultWidth: 160, defaultHeight: 160, defaultColor: '#F28C38', defaultOpacity: 0.25 },

  // Sparkles, Accents & Nature (7 SVG)
  { id: 'sparkles-cluster', label: 'Sparkles Cluster', category: 'accents', renderKind: 'svg', svgRaw: sparklesClusterSvg, defaultWidth: 44, defaultHeight: 44, defaultColor: '#FF9A86', defaultOpacity: 0.65 },
  { id: 'sparkle-star', label: 'Four-Point Star', category: 'accents', renderKind: 'svg', svgRaw: sparkleStarSvg, defaultWidth: 28, defaultHeight: 28, defaultColor: '#F28C38', defaultOpacity: 0.9 },
  { id: 'plus-cross', label: 'Plus Cross', category: 'accents', renderKind: 'svg', svgRaw: plusCrossSvg, defaultWidth: 42, defaultHeight: 42, defaultColor: '#FFF0C0', defaultOpacity: 0.45 },
  { id: 'curved-arrow', label: 'Curved Arrow', category: 'accents', renderKind: 'svg', svgRaw: curvedArrowSvg, defaultWidth: 64, defaultHeight: 64, defaultColor: '#FF9A86', defaultOpacity: 0.85 },
  { id: 'botanical-leaf', label: 'Botanical Stem', category: 'accents', renderKind: 'svg', svgRaw: botanicalLeafSvg, defaultWidth: 80, defaultHeight: 90, defaultColor: '#7A8B5C', defaultOpacity: 0.9 },
  { id: 'title-swoosh', label: 'Triple Swoosh', category: 'accents', renderKind: 'svg', svgRaw: titleSwooshSvg, defaultWidth: 124, defaultHeight: 72, defaultColor: '#FF9A86', defaultOpacity: 0.9 },
  { id: 'polaroid-tape', label: 'Masking Tape', category: 'accents', renderKind: 'svg', svgRaw: polaroidTapeSvg, defaultWidth: 96, defaultHeight: 26, defaultColor: '#FFD6A6', defaultOpacity: 0.78 },

  // Shapes & Glow (2 SVG + 3 CSS)
  { id: 'dot-grid', label: 'Dot Grid', category: 'shapes', renderKind: 'svg', svgRaw: dotGridSvg, defaultWidth: 96, defaultHeight: 96, defaultColor: '#FF9A86', defaultOpacity: 0.45 },
  { id: 'hexagon', label: 'Hexagon Outline', category: 'shapes', renderKind: 'svg', svgRaw: hexagonSvg, defaultWidth: 96, defaultHeight: 100, defaultColor: '#FFFFFF', defaultOpacity: 0.25 },
  { id: 'blur-blob', label: 'Soft Glow Brush', category: 'shapes', renderKind: 'css', defaultWidth: 220, defaultHeight: 220, defaultColor: '#FAD6B4', defaultOpacity: 0.55, defaultBlur: 48, supportsBlur: true },
  { id: 'thin-ring', label: 'Thin Ring', category: 'shapes', renderKind: 'css', defaultWidth: 220, defaultHeight: 220, defaultColor: '#DCCAAA', defaultOpacity: 0.25 },
  { id: 'soft-circle', label: 'Soft Circle', category: 'shapes', renderKind: 'css', defaultWidth: 240, defaultHeight: 240, defaultColor: '#FFD6A6', defaultOpacity: 0.4 }
])

export const DECORATION_MOTIF_ID_SET: ReadonlySet<string> = new Set<string>(DECORATION_MOTIF_IDS)

const catalogById = new Map<DecorationMotifId, DecorationMotifDefinition>(
  DECORATION_CATALOG.map((item) => [item.id, item])
)

export function isDecorationMotifId(value: unknown): value is DecorationMotifId {
  return typeof value === 'string' && DECORATION_MOTIF_ID_SET.has(value)
}

export function getDecorationMotif(motifId: DecorationMotifId): DecorationMotifDefinition {
  return catalogById.get(motifId)!
}

export function findDecorationMotif(motifId: string): DecorationMotifDefinition | undefined {
  return isDecorationMotifId(motifId) ? catalogById.get(motifId) : undefined
}

export const DEFAULT_INSERT_DECORATION_COLOR = '#FF9A86'
export const DEFAULT_INSERT_DECORATION_OPACITY = 1
export const DEFAULT_DECORATION_SEED_CREATED_AT = '2026-01-01T00:00:00.000Z'

/**
 * Canonical 69 default decorations across the 8 main home sections, calibrated
 * to the 1440x900 desktop viewport. contact-detail and text-me start at 0.
 */
export const DEFAULT_DECORATION_SEEDS: readonly DefaultDecorationSeedSpec[] = Object.freeze([
  // Portfolio (11)
  { instanceId: 'decor-portfolio-stethoscope', sectionId: 'portfolio', motifId: 'stethoscope', label: 'Stethoscope', x: 115, y: 108, width: 130, height: 130, rotation: 0, color: '#FFF0C0', opacity: 0.15 },
  { instanceId: 'decor-portfolio-ecg', sectionId: 'portfolio', motifId: 'ecg-wave', label: 'Heartbeat ECG', x: 14, y: 414, width: 150, height: 60, rotation: 0, color: '#FFF0C0', opacity: 0.16 },
  { instanceId: 'decor-portfolio-cross-1', sectionId: 'portfolio', motifId: 'plus-cross', label: 'Plus Cross 1', x: 1223, y: 126, width: 44, height: 44, rotation: 0, color: '#FFF0C0', opacity: 0.3 },
  { instanceId: 'decor-portfolio-cross-2', sectionId: 'portfolio', motifId: 'plus-cross', label: 'Plus Cross 2', x: 115, y: 558, width: 40, height: 40, rotation: 0, color: '#FFF0C0', opacity: 0.3 },
  { instanceId: 'decor-portfolio-cross-3', sectionId: 'portfolio', motifId: 'plus-cross', label: 'Plus Cross 3', x: 403, y: 720, width: 36, height: 36, rotation: 0, color: '#FFF0C0', opacity: 0.3 },
  { instanceId: 'decor-portfolio-pill', sectionId: 'portfolio', motifId: 'pill', label: 'Capsule Pill', x: 1228, y: 446, width: 36, height: 36, rotation: 15, color: '#FFF0C0', opacity: 0.3 },
  { instanceId: 'decor-portfolio-circle-1', sectionId: 'portfolio', motifId: 'blur-blob', label: 'Soft Glow 1', x: 838, y: 72, width: 170, height: 170, rotation: 0, color: '#FFF0C0', opacity: 0.16, blur: 60 },
  { instanceId: 'decor-portfolio-circle-2', sectionId: 'portfolio', motifId: 'blur-blob', label: 'Soft Glow 2', x: 1194, y: 270, width: 160, height: 160, rotation: 0, color: '#FFF0C0', opacity: 0.16, blur: 60 },
  { instanceId: 'decor-portfolio-circle-3', sectionId: 'portfolio', motifId: 'blur-blob', label: 'Soft Glow 3', x: 144, y: 678, width: 150, height: 150, rotation: 0, color: '#FFF0C0', opacity: 0.16, blur: 60 },
  { instanceId: 'decor-portfolio-sparkle-1', sectionId: 'portfolio', motifId: 'sparkles-cluster', label: 'Sparkles 1', x: 259, y: 198, width: 36, height: 36, rotation: 0, color: '#FFF0C0', opacity: 0.3 },
  { instanceId: 'decor-portfolio-sparkle-2', sectionId: 'portfolio', motifId: 'sparkles-cluster', label: 'Sparkles 2', x: 288, y: 612, width: 36, height: 36, rotation: 0, color: '#FFF0C0', opacity: 0.3 },

  // About (9)
  { instanceId: 'decor-about-ring-1', sectionId: 'about', motifId: 'thin-ring', label: 'Thin Ring 1', x: -70, y: -70, width: 260, height: 260, rotation: 0, color: '#DCCAAA', opacity: 0.18 },
  { instanceId: 'decor-about-ring-2', sectionId: 'about', motifId: 'thin-ring', label: 'Thin Ring 2', x: 1230, y: 500, width: 320, height: 320, rotation: 0, color: '#DCBEAA', opacity: 0.14 },
  { instanceId: 'decor-about-dots', sectionId: 'about', motifId: 'dot-grid', label: 'Dot Grid', x: 1284, y: 52, width: 84, height: 84, rotation: 0, color: '#FF9A86', opacity: 0.5 },
  { instanceId: 'decor-about-sparkle-1', sectionId: 'about', motifId: 'sparkle-star', label: 'Sparkle Left', x: 72, y: 198, width: 22, height: 22, rotation: 0, color: '#FF9A86', opacity: 0.9 },
  { instanceId: 'decor-about-sparkle-2', sectionId: 'about', motifId: 'sparkle-star', label: 'Sparkle Right', x: 1282, y: 670, width: 14, height: 14, rotation: 0, color: '#D62828', opacity: 0.9 },
  { instanceId: 'decor-about-arrow', sectionId: 'about', motifId: 'curved-arrow', label: 'Curved Arrow', x: 1324, y: 316, width: 64, height: 64, rotation: 0, zIndex: 4, color: '#FF9A86', opacity: 0.85 },
  { instanceId: 'decor-about-plant', sectionId: 'about', motifId: 'botanical-leaf', label: 'Botanical Stem', x: 24, y: 786, width: 80, height: 90, rotation: 0, color: '#7A8B5C', opacity: 0.9 },
  { instanceId: 'decor-about-title-swoosh', sectionId: 'about', motifId: 'title-swoosh', label: 'Title Swoosh', x: 88, y: 360, width: 124, height: 72, rotation: 0, color: '#FF9A86', opacity: 0.9 },
  { instanceId: 'decor-about-polaroid-tape', sectionId: 'about', motifId: 'polaroid-tape', label: 'Polaroid Tape', x: 1140, y: 294, width: 96, height: 26, rotation: -4, zIndex: 4, color: '#FFD6A6', opacity: 0.78 },

  // Education (10)
  { instanceId: 'decor-education-pill', sectionId: 'education', motifId: 'pill', label: 'Capsule Pill', x: 115, y: 378, width: 56, height: 56, rotation: -28, color: '#FFB399', opacity: 0.45 },
  { instanceId: 'decor-education-syringe', sectionId: 'education', motifId: 'syringe-line', label: 'Syringe', x: 1267, y: 342, width: 72, height: 72, rotation: 18, color: '#FFB399', opacity: 0.4 },
  { instanceId: 'decor-education-sparkle-1', sectionId: 'education', motifId: 'sparkles-cluster', label: 'Sparkles 1', x: 317, y: 198, width: 22, height: 22, rotation: 0, color: '#8D363A', opacity: 0.35 },
  { instanceId: 'decor-education-sparkle-2', sectionId: 'education', motifId: 'sparkles-cluster', label: 'Sparkles 2', x: 1140, y: 630, width: 16, height: 16, rotation: 0, color: '#8D363A', opacity: 0.28 },
  { instanceId: 'decor-education-ring-1', sectionId: 'education', motifId: 'thin-ring', label: 'Thin Ring 1', x: 1240, y: -80, width: 280, height: 280, rotation: 0, color: '#DCBEAA', opacity: 0.18 },
  { instanceId: 'decor-education-ring-2', sectionId: 'education', motifId: 'thin-ring', label: 'Thin Ring 2', x: -60, y: 750, width: 200, height: 200, rotation: 0, color: '#DCBEAA', opacity: 0.14 },
  { instanceId: 'decor-education-sparkle-3', sectionId: 'education', motifId: 'sparkles-cluster', label: 'Sparkles 3', x: 115, y: 108, width: 46, height: 46, rotation: 0, color: '#8D363A', opacity: 0.32 },
  { instanceId: 'decor-education-sparkle-4', sectionId: 'education', motifId: 'sparkles-cluster', label: 'Sparkles 4', x: 173, y: 612, width: 42, height: 42, rotation: 0, color: '#8D363A', opacity: 0.3 },
  { instanceId: 'decor-education-ring-3', sectionId: 'education', motifId: 'thin-ring', label: 'Thin Ring 3', x: 403, y: 108, width: 70, height: 70, rotation: 0, color: '#DCBEAA', opacity: 0.24 },
  { instanceId: 'decor-education-ring-4', sectionId: 'education', motifId: 'thin-ring', label: 'Thin Ring 4', x: 1115, y: 700, width: 66, height: 66, rotation: 0, color: '#DCBEAA', opacity: 0.24 },

  // College (8)
  { instanceId: 'decor-college-dots-tl', sectionId: 'college', motifId: 'dot-grid', label: 'Dot Grid Top Left', x: 48, y: 48, width: 80, height: 80, rotation: 0, color: '#FF9A86', opacity: 0.45 },
  { instanceId: 'decor-college-dots-br', sectionId: 'college', motifId: 'dot-grid', label: 'Dot Grid Bottom Right', x: 1312, y: 756, width: 80, height: 80, rotation: 0, color: '#FF9A86', opacity: 0.45 },
  { instanceId: 'decor-college-circle-1', sectionId: 'college', motifId: 'thin-ring', label: 'Thin Ring', x: 1200, y: 680, width: 340, height: 340, rotation: 0, color: '#DCBEAA', opacity: 0.16 },
  { instanceId: 'decor-college-sparkle-left', sectionId: 'college', motifId: 'sparkles-cluster', label: 'Sparkles Left', x: 29, y: 216, width: 46, height: 46, rotation: 0, color: '#FF9A86', opacity: 0.58 },
  { instanceId: 'decor-college-arrow-left', sectionId: 'college', motifId: 'curved-arrow', label: 'Curved Arrow Left', x: 29, y: 288, width: 58, height: 58, rotation: -32, color: '#FF9A86', opacity: 0.68 },
  { instanceId: 'decor-college-arrow-right', sectionId: 'college', motifId: 'curved-arrow', label: 'Curved Arrow Right', x: 1355, y: 198, width: 56, height: 56, rotation: 142, color: '#FF9A86', opacity: 0.66 },
  { instanceId: 'decor-college-polaroid-tape', sectionId: 'college', motifId: 'polaroid-tape', label: 'Polaroid Tape', x: 760, y: 196, width: 80, height: 24, rotation: -5, zIndex: 4, color: '#FFD6A6', opacity: 0.78 },
  { instanceId: 'decor-college-label-sparkles', sectionId: 'college', motifId: 'sparkles-cluster', label: 'College Label Sparkles', x: 93, y: 274, width: 28, height: 28, rotation: 0, color: '#FF9A86', opacity: 0.85 },

  // SHS (6)
  { instanceId: 'decor-shs-dots-tl', sectionId: 'shs', motifId: 'dot-grid', label: 'Dot Grid Top Left', x: 48, y: 48, width: 80, height: 80, rotation: 0, color: '#FF9A86', opacity: 0.45 },
  { instanceId: 'decor-shs-dots-br', sectionId: 'shs', motifId: 'dot-grid', label: 'Dot Grid Bottom Right', x: 1312, y: 756, width: 80, height: 80, rotation: 0, color: '#FF9A86', opacity: 0.45 },
  { instanceId: 'decor-shs-organic', sectionId: 'shs', motifId: 'soft-circle', label: 'Soft Circle', x: 1200, y: -80, width: 300, height: 300, rotation: 0, color: '#FF9A86', opacity: 0.14 },
  { instanceId: 'decor-shs-sparkles-tr', sectionId: 'shs', motifId: 'sparkles-cluster', label: 'Sparkles Top Right', x: 1228, y: 72, width: 36, height: 36, rotation: 0, color: '#FF9A86', opacity: 0.85 },
  { instanceId: 'decor-shs-arrow-right', sectionId: 'shs', motifId: 'curved-arrow', label: 'Curved Arrow Right', x: 1326, y: 492, width: 56, height: 56, rotation: 0, color: '#FF9A86', opacity: 0.85 },
  { instanceId: 'decor-shs-arrow-left', sectionId: 'shs', motifId: 'curved-arrow', label: 'Curved Arrow Left', x: 43, y: 567, width: 58, height: 58, rotation: -118, color: '#FF9A86', opacity: 0.65 },

  // Experience (4)
  { instanceId: 'decor-experience-syringe', sectionId: 'experience', motifId: 'syringe-illustrated', label: 'Syringe', x: 48, y: 48, width: 80, height: 120, rotation: 0, color: '#8D363A', opacity: 0.7 },
  { instanceId: 'decor-experience-ecg', sectionId: 'experience', motifId: 'ecg-wave', label: 'Heartbeat ECG', x: 1256, y: 796, width: 120, height: 40, rotation: 0, color: '#D62828', opacity: 0.8 },
  { instanceId: 'decor-experience-dots', sectionId: 'experience', motifId: 'dot-grid', label: 'Dot Grid', x: 1262, y: 128, width: 100, height: 100, rotation: 0, color: '#FF9A86', opacity: 0.35 },
  { instanceId: 'decor-experience-circle', sectionId: 'experience', motifId: 'soft-circle', label: 'Soft Circle', x: 1260, y: 720, width: 300, height: 300, rotation: 0, color: '#FFD6A6', opacity: 0.5 },

  // Certificate (11)
  { instanceId: 'decor-certificate-blob-tr', sectionId: 'certificate', motifId: 'blur-blob', label: 'Glow Blob Top Right', x: 1192, y: -72, width: 320, height: 320, rotation: 0, color: '#FAD6B4', opacity: 0.65, blur: 48 },
  { instanceId: 'decor-certificate-blob-br', sectionId: 'certificate', motifId: 'blur-blob', label: 'Glow Blob Bottom Right', x: 1304, y: 548, width: 280, height: 280, rotation: 0, color: '#FAD6B4', opacity: 0.65, blur: 48 },
  { instanceId: 'decor-certificate-blob-bl', sectionId: 'certificate', motifId: 'blur-blob', label: 'Glow Blob Bottom Left', x: -115, y: 594, width: 360, height: 360, rotation: 0, color: '#FAD6B4', opacity: 0.65, blur: 48 },
  { instanceId: 'decor-certificate-dots-tr', sectionId: 'certificate', motifId: 'dot-grid', label: 'Dot Grid Top Right', x: 1291, y: 36, width: 120, height: 120, rotation: 0, color: '#F28C38', opacity: 0.3 },
  { instanceId: 'decor-certificate-dots-bl', sectionId: 'certificate', motifId: 'dot-grid', label: 'Dot Grid Bottom Left', x: 29, y: 672, width: 120, height: 120, rotation: 0, color: '#F28C38', opacity: 0.3 },
  { instanceId: 'decor-certificate-doc', sectionId: 'certificate', motifId: 'certificate-doc', label: 'Diploma Seal', x: 86, y: 126, width: 160, height: 160, rotation: -12, color: '#F28C38', opacity: 0.25 },
  { instanceId: 'decor-certificate-medal', sectionId: 'certificate', motifId: 'medal-star', label: 'Ribbon Medal', x: 1194, y: 108, width: 160, height: 160, rotation: 15, color: '#F28C38', opacity: 0.25 },
  { instanceId: 'decor-certificate-orbit', sectionId: 'certificate', motifId: 'concentric-orbit', label: 'Concentric Orbit', x: 43, y: 378, width: 160, height: 160, rotation: 20, color: '#F28C38', opacity: 0.16 },
  { instanceId: 'decor-certificate-crosshair', sectionId: 'certificate', motifId: 'concentric-crosshair', label: 'Dashed Crosshair', x: 1165, y: 632, width: 160, height: 160, rotation: -18, color: '#F28C38', opacity: 0.16 },
  { instanceId: 'decor-certificate-title-sparkle-1', sectionId: 'certificate', motifId: 'sparkle-star', label: 'Title Sparkle 1', x: 988, y: 89, width: 24, height: 24, rotation: 0, zIndex: 6, color: '#F28C38', opacity: 0.95 },
  { instanceId: 'decor-certificate-title-sparkle-2', sectionId: 'certificate', motifId: 'sparkle-star', label: 'Title Sparkle 2', x: 1012, y: 110, width: 14, height: 14, rotation: 0, zIndex: 6, color: '#F28C38', opacity: 0.95 },

  // Contact (10)
  { instanceId: 'decor-contact-stethoscope-1', sectionId: 'contact', motifId: 'stethoscope', label: 'Stethoscope Left', x: 342, y: 410, width: 110, height: 110, rotation: 0, color: '#FFFFFF', opacity: 0.12 },
  { instanceId: 'decor-contact-syringe-top', sectionId: 'contact', motifId: 'syringe-line', label: 'Syringe Top', x: 68, y: 124, width: 96, height: 96, rotation: -30, color: '#FFFFFF', opacity: 0.1 },
  { instanceId: 'decor-contact-molecule', sectionId: 'contact', motifId: 'molecule-hex', label: 'Molecule Ring', x: 144, y: 568, width: 220, height: 165, rotation: 0, color: '#FFFFFF', opacity: 0.09 },
  { instanceId: 'decor-contact-dna', sectionId: 'contact', motifId: 'dna-helix', label: 'DNA Helix', x: 1066, y: 92, width: 76, height: 250, rotation: 0, color: '#FFFFFF', opacity: 0.1 },
  { instanceId: 'decor-contact-hexagon', sectionId: 'contact', motifId: 'hexagon', label: 'Hexagon Outline', x: 1234, y: 88, width: 96, height: 100, rotation: 0, color: '#FFFFFF', opacity: 0.09 },
  { instanceId: 'decor-contact-pill', sectionId: 'contact', motifId: 'pill', label: 'Capsule Pill', x: 1170, y: 494, width: 56, height: 56, rotation: 45, color: '#FFFFFF', opacity: 0.1 },
  { instanceId: 'decor-contact-ecg', sectionId: 'contact', motifId: 'ecg-wave', label: 'Heartbeat ECG', x: 82, y: 780, width: 170, height: 58, rotation: 0, color: '#FFFFFF', opacity: 0.09 },
  { instanceId: 'decor-contact-syringe-bottom', sectionId: 'contact', motifId: 'syringe-line', label: 'Syringe Bottom', x: 1140, y: 790, width: 84, height: 84, rotation: 40, color: '#FFFFFF', opacity: 0.09 },
  { instanceId: 'decor-contact-cross', sectionId: 'contact', motifId: 'plus-cross', label: 'Plus Cross', x: 484, y: 124, width: 62, height: 62, rotation: 0, color: '#FFFFFF', opacity: 0.09 },
  { instanceId: 'decor-contact-stethoscope-2', sectionId: 'contact', motifId: 'stethoscope', label: 'Stethoscope Right', x: 1296, y: 710, width: 90, height: 90, rotation: 0, color: '#FFFFFF', opacity: 0.1 }
])

export interface DefaultDecorationSeedBundle {
  instances: EditorInstance[]
  layout: Record<string, LayoutSettings>
  backgrounds: Record<string, BackgroundSettings>
}

export function buildDefaultDecorationSeeds(
  createdAt = DEFAULT_DECORATION_SEED_CREATED_AT
): DefaultDecorationSeedBundle {
  const perSectionOrder = new Map<string, number>()
  const instances: EditorInstance[] = []
  const layout: Record<string, LayoutSettings> = {}
  const backgrounds: Record<string, BackgroundSettings> = {}

  for (const seed of DEFAULT_DECORATION_SEEDS) {
    const order = perSectionOrder.get(seed.sectionId) ?? 0
    perSectionOrder.set(seed.sectionId, order + 1)
    instances.push({
      instanceId: seed.instanceId,
      type: 'decoration',
      sectionId: seed.sectionId,
      label: seed.label,
      order,
      source: { kind: 'system-decoration', motifId: seed.motifId },
      createdAt
    })
    layout[seed.instanceId] = {
      positionMode: 'absolute',
      x: seed.x,
      y: seed.y,
      width: seed.width,
      height: seed.height,
      rotation: seed.rotation ?? 0,
      zIndex: seed.zIndex ?? 1,
      visibility: 'visible'
    }
    backgrounds[seed.instanceId] = {
      color: seed.color,
      opacity: seed.opacity,
      ...(seed.blur !== undefined ? { blur: seed.blur } : {})
    }
  }

  return { instances, layout, backgrounds }
}

