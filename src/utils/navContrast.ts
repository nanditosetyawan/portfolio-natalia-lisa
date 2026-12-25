export interface RgbaColor {
  r: number
  g: number
  b: number
  a: number
}

export type NavGlassMode = 'light' | 'dark'
export type NavAdaptPolarity = 'light' | 'dark'

export interface NavContrastProbeItem {
  color: string | null | undefined
  ownBgColor?: string | null | undefined
}

export const WHITE_RGBA: RgbaColor = { r: 255, g: 255, b: 255, a: 1 }
export const SCROLLED_LIGHT_TEXT_HEX = '#FFFFFF'
export const SCROLLED_CHARCOAL_TEXT_HEX = '#343837'
export const NEAR_WHITE_BG_LUMINANCE_THRESHOLD = 0.44

// Tuned translucent glass presets: opaque enough to preserve >= 4.5:1 contrast over opposite section backgrounds,
// while keeping frosted backdrop-filter depth intact.
export const PILL_LIGHT_GLASS_RGBA: RgbaColor = { r: 255, g: 252, b: 246, a: 0.82 }
export const PILL_BRIGHT_FROST_RGBA: RgbaColor = { r: 255, g: 254, b: 251, a: 0.14 }
export const PILL_DARK_GLASS_RGBA: RgbaColor = { r: 22, g: 13, b: 11, a: 0.80 }
export const DRAWER_LIGHT_GLASS_RGBA: RgbaColor = { r: 255, g: 254, b: 250, a: 0.84 }
export const DRAWER_DARK_GLASS_RGBA: RgbaColor = { r: 26, g: 18, b: 16, a: 0.80 }
export const DRAWER_OVERLAY_SCRIM_RGBA: RgbaColor = { r: 12, g: 8, b: 6, a: 0.34 }

export interface SpatialBackdropSample {
  rect: { left: number; top: number; right: number; bottom: number }
  rgb: RgbaColor
  priority?: number
}

export interface NormalizedBoxRect {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface NavbarSpatialFillResult {
  active: boolean
  overlapRatio: number
  mode: 'none' | 'partial' | 'full'
  maskImage: string
  darkRects: NormalizedBoxRect[]
}

export const WCAG_TEXT_MIN_CONTRAST = 4.5

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function clampUnit(n: number): number {
  return Math.max(0, Math.min(1, n))
}

function parseAlphaToken(token: string | undefined): number | null {
  if (!token) return 1
  const trimmed = token.trim()
  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1))
    return Number.isFinite(pct) ? clampUnit(pct / 100) : null
  }
  const num = Number.parseFloat(trimmed)
  return Number.isFinite(num) ? clampUnit(num) : null
}

function parseRgbChannel(token: string): number | null {
  const trimmed = token.trim()
  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1))
    return Number.isFinite(pct) ? clampByte((pct / 100) * 255) : null
  }
  const num = Number.parseFloat(trimmed)
  return Number.isFinite(num) ? clampByte(num) : null
}

function hslToRgb(hDeg: number, sPct: number, lPct: number): { r: number; g: number; b: number } {
  const h = (((hDeg % 360) + 360) % 360) / 360
  const s = clampUnit(sPct / 100)
  const l = clampUnit(lPct / 100)
  if (s === 0) {
    const gray = clampByte(l * 255)
    return { r: gray, g: gray, b: gray }
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const hue2rgb = (t: number) => {
    let wrapped = t
    if (wrapped < 0) wrapped += 1
    if (wrapped > 1) wrapped -= 1
    if (wrapped < 1 / 6) return p + (q - p) * 6 * wrapped
    if (wrapped < 1 / 2) return q
    if (wrapped < 2 / 3) return p + (q - p) * (2 / 3 - wrapped) * 6
    return p
  }
  return {
    r: clampByte(hue2rgb(h + 1 / 3) * 255),
    g: clampByte(hue2rgb(h) * 255),
    b: clampByte(hue2rgb(h - 1 / 3) * 255)
  }
}

const NAMED_CSS_COLORS: Record<string, RgbaColor> = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  snow: { r: 255, g: 250, b: 250, a: 1 },
  ivory: { r: 255, g: 255, b: 240, a: 1 },
  whitesmoke: { r: 245, g: 245, b: 245, a: 1 },
  ghostwhite: { r: 248, g: 248, b: 255, a: 1 },
  aliceblue: { r: 240, g: 248, b: 255, a: 1 },
  mintcream: { r: 245, g: 255, b: 250, a: 1 },
  honeydew: { r: 240, g: 255, b: 240, a: 1 },
  azure: { r: 240, g: 255, b: 255, a: 1 },
  floralwhite: { r: 255, g: 250, b: 240, a: 1 },
  seashell: { r: 255, g: 245, b: 238, a: 1 },
  oldlace: { r: 253, g: 245, b: 230, a: 1 },
  linen: { r: 250, g: 240, b: 230, a: 1 },
  beige: { r: 245, g: 245, b: 220, a: 1 },
  cornsilk: { r: 255, g: 248, b: 220, a: 1 },
  antiquewhite: { r: 250, g: 235, b: 215, a: 1 },
  papayawhip: { r: 255, g: 239, b: 213, a: 1 },
  blanchedalmond: { r: 255, g: 235, b: 205, a: 1 },
  bisque: { r: 255, g: 228, b: 196, a: 1 },
  lemonchiffon: { r: 255, g: 250, b: 205, a: 1 },
  lightyellow: { r: 255, g: 255, b: 224, a: 1 },
  lavender: { r: 230, g: 230, b: 250, a: 1 },
  lavenderblush: { r: 255, g: 240, b: 245, a: 1 },
  mistyrose: { r: 255, g: 228, b: 225, a: 1 },
  gainsboro: { r: 220, g: 220, b: 220, a: 1 },
  lightgray: { r: 211, g: 211, b: 211, a: 1 },
  lightgrey: { r: 211, g: 211, b: 211, a: 1 },
  silver: { r: 192, g: 192, b: 192, a: 1 },
  gray: { r: 128, g: 128, b: 128, a: 1 },
  grey: { r: 128, g: 128, b: 128, a: 1 }
}

function oklabToSrgb(L: number, a: number, b: number): { r: number; g: number; b: number } {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b
  const l = l_ * l_ * l_
  const m = m_ * m_ * m_
  const s = s_ * s_ * s_
  const toByte = (lin: number) => {
    const c = clampUnit(lin)
    return clampByte((c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255)
  }
  return {
    r: toByte(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: toByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: toByte(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
  }
}

export function parseCssColor(raw: string | null | undefined): RgbaColor | null {
  if (!raw) return null
  const value = raw.trim().toLowerCase()
  if (!value || value === 'inherit' || value === 'initial' || value === 'unset' || value === 'currentcolor') {
    return null
  }
  if (value in NAMED_CSS_COLORS) return { ...NAMED_CSS_COLORS[value] }

  if (value.startsWith('#')) {
    const hex = value.slice(1)
    if (!/^[0-9a-f]+$/i.test(hex)) return null
    if (hex.length === 3 || hex.length === 4) {
      const r = Number.parseInt(hex[0] + hex[0], 16)
      const g = Number.parseInt(hex[1] + hex[1], 16)
      const b = Number.parseInt(hex[2] + hex[2], 16)
      const a = hex.length === 4 ? Number.parseInt(hex[3] + hex[3], 16) / 255 : 1
      return [r, g, b, a].every(Number.isFinite) ? { r, g, b, a } : null
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = Number.parseInt(hex.slice(0, 2), 16)
      const g = Number.parseInt(hex.slice(2, 4), 16)
      const b = Number.parseInt(hex.slice(4, 6), 16)
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1
      return [r, g, b, a].every(Number.isFinite) ? { r, g, b, a } : null
    }
    return null
  }

  const rgbMatch = value.match(/^rgba?\(\s*([^)]+)\s*\)$/)
  if (rgbMatch) {
    const [colorPart, alphaPart] = rgbMatch[1].split('/')
    const channels = colorPart.includes(',')
      ? colorPart.split(',').map((part) => part.trim())
      : colorPart.trim().split(/\s+/)
    if (channels.length < 3) return null
    const r = parseRgbChannel(channels[0])
    const g = parseRgbChannel(channels[1])
    const b = parseRgbChannel(channels[2])
    const a = alphaPart !== undefined ? parseAlphaToken(alphaPart) : parseAlphaToken(channels[3])
    if (r === null || g === null || b === null || a === null) return null
    return { r, g, b, a }
  }

  const hslMatch = value.match(/^hsla?\(\s*([^)]+)\s*\)$/)
  if (hslMatch) {
    const [colorPart, alphaPart] = hslMatch[1].split('/')
    const parts = colorPart.includes(',')
      ? colorPart.split(',').map((part) => part.trim())
      : colorPart.trim().split(/\s+/)
    if (parts.length < 3) return null
    const h = Number.parseFloat(parts[0])
    const s = Number.parseFloat(parts[1].replace('%', ''))
    const l = Number.parseFloat(parts[2].replace('%', ''))
    const a = alphaPart !== undefined ? parseAlphaToken(alphaPart) : parseAlphaToken(parts[3])
    if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(l) || a === null) return null
    return { ...hslToRgb(h, s, l), a }
  }

  const oklabMatch = value.match(/^(oklab|oklch)\(\s*([^)]+)\s*\)$/)
  if (oklabMatch) {
    const fn = oklabMatch[1]
    const [coordPart, alphaPart] = oklabMatch[2].split('/')
    const parts = coordPart.trim().split(/\s+/)
    if (parts.length < 3) return null
    const rawL = parts[0].endsWith('%') ? Number.parseFloat(parts[0]) / 100 : Number.parseFloat(parts[0])
    const p1 = Number.parseFloat(parts[1])
    const p2 = Number.parseFloat(parts[2])
    const a = alphaPart !== undefined ? parseAlphaToken(alphaPart) : 1
    if (!Number.isFinite(rawL) || !Number.isFinite(p1) || !Number.isFinite(p2) || a === null) return null
    if (fn === 'oklch') {
      const rad = (p2 * Math.PI) / 180
      return { ...oklabToSrgb(rawL, p1 * Math.cos(rad), p1 * Math.sin(rad)), a }
    }
    return { ...oklabToSrgb(rawL, p1, p2), a }
  }

  return null
}

export function rgbaToCss(c: RgbaColor): string {
  return c.a >= 0.999
    ? `rgb(${clampByte(c.r)}, ${clampByte(c.g)}, ${clampByte(c.b)})`
    : `rgba(${clampByte(c.r)}, ${clampByte(c.g)}, ${clampByte(c.b)}, ${Number(clampUnit(c.a).toFixed(3))})`
}

export function alphaBlend(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const outA = fg.a + bg.a * (1 - fg.a)
  if (outA <= 0.0001) return { r: 0, g: 0, b: 0, a: 0 }
  return {
    r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / outA,
    g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / outA,
    b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / outA,
    a: outA
  }
}

export function relativeLuminance(color: RgbaColor): number {
  const opaque = color.a >= 0.999 ? color : alphaBlend(color, WHITE_RGBA)
  const toLinear = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * toLinear(opaque.r) + 0.7152 * toLinear(opaque.g) + 0.0722 * toLinear(opaque.b)
}

export function contrastRatio(fg: RgbaColor, bg: RgbaColor): number {
  const bgOpaque = bg.a >= 0.999 ? bg : alphaBlend(bg, WHITE_RGBA)
  const fgOpaque = fg.a >= 0.999 ? fg : alphaBlend(fg, bgOpaque)
  const l1 = relativeLuminance(fgOpaque)
  const l2 = relativeLuminance(bgOpaque)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

export function resolveCompositeSectionColor(
  layers: Array<string | null | undefined>,
  backgroundImage?: string | null,
  fallback: RgbaColor = WHITE_RGBA
): { rgb: RgbaColor; hasGradient: boolean; hasImageUrl: boolean } {
  let acc: RgbaColor = { ...fallback }
  // `layers` are passed innermost -> outermost; composite outermost -> innermost onto fallback.
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const parsed = parseCssColor(layers[i])
    if (parsed && parsed.a > 0) acc = alphaBlend(parsed, acc)
  }

  const bgImage = backgroundImage?.trim() ?? ''
  const hasImageUrl = /url\s*\(/i.test(bgImage)
  const hasGradient = /gradient\s*\(/i.test(bgImage)
  if (hasGradient) {
    const matches = bgImage.match(/(?:rgba?|hsla?|oklch|oklab)\([^)]+\)|#[0-9a-f]{3,8}|\b[a-z]{3,20}\b/gi) ?? []
    const effectiveStops: RgbaColor[] = []
    for (const token of matches) {
      const parsed = parseCssColor(token)
      if (!parsed) continue
      effectiveStops.push(parsed.a > 0.01 ? alphaBlend(parsed, acc) : acc)
    }
    if (effectiveStops.length) {
      const avg = effectiveStops.reduce(
        (sum, stop) => ({ r: sum.r + stop.r, g: sum.g + stop.g, b: sum.b + stop.b, a: 1 }),
        { r: 0, g: 0, b: 0, a: 1 }
      )
      const count = effectiveStops.length
      acc = { r: avg.r / count, g: avg.g / count, b: avg.b / count, a: 1 }
    }
  }

  return { rgb: acc, hasGradient, hasImageUrl }
}

/**
 * Detects whether a resolved section background approaches white / bright cream
 * (never reading foreground elements inside the section).
 */
export function isNearWhiteBackground(color: RgbaColor): boolean {
  return relativeLuminance(color) >= NEAR_WHITE_BG_LUMINANCE_THRESHOLD
}

/**
 * Chooses scrolled navbar font polarity: #343837 charcoal on near-white backgrounds,
 * or #FFFFFF crisp white otherwise.
 */
export function resolveScrolledNavbarInk(sectionBg: RgbaColor): {
  isNearWhite: boolean
  adapt: NavAdaptPolarity
  inkColor: string
} {
  const isNearWhite = isNearWhiteBackground(sectionBg)
  return {
    isNearWhite,
    adapt: isNearWhite ? 'dark' : 'light',
    inkColor: isNearWhite ? SCROLLED_CHARCOAL_TEXT_HEX : SCROLLED_LIGHT_TEXT_HEX
  }
}

export function pickSafeInkByPolarity(
  polarity: NavAdaptPolarity,
  surfaceOrSurfaces: RgbaColor | RgbaColor[],
  preferredTokens: Array<string | null | undefined>,
  minContrast = WCAG_TEXT_MIN_CONTRAST
): string {
  const surfaces = Array.isArray(surfaceOrSurfaces) ? surfaceOrSurfaces : [surfaceOrSurfaces]
  const fallbackHex = polarity === 'light' ? '#FFFFFF' : '#1E1410'
  for (const token of preferredTokens) {
    const parsed = parseCssColor(token)
    if (!parsed || parsed.a < 0.85) continue
    const lum = relativeLuminance(parsed)
    const matchesPolarity = polarity === 'light' ? lum >= 0.45 : lum <= 0.25
    if (matchesPolarity && surfaces.every((s) => contrastRatio(parsed, s) >= minContrast)) {
      return token!.trim()
    }
  }
  // Never force a wrong-polarity color; use guaranteed extreme ink for this polarity.
  return fallbackHex
}

export function chooseGlassMode(
  items: NavContrastProbeItem[],
  sectionBg: RgbaColor,
  glassPresets: { light: RgbaColor; dark: RgbaColor } = {
    light: PILL_LIGHT_GLASS_RGBA,
    dark: PILL_DARK_GLASS_RGBA
  }
): NavGlassMode {
  const surfaceLight = alphaBlend(glassPresets.light, sectionBg)
  const surfaceDark = alphaBlend(glassPresets.dark, sectionBg)
  const sectionIsDark = relativeLuminance(sectionBg) < 0.36

  const glassDependentItems = items
    .map((item) => {
      const color = parseCssColor(item.color)
      if (!color || color.a < 0.05) return null
      const ownBg = parseCssColor(item.ownBgColor)
      if (ownBg && ownBg.a >= 0.85) return null
      return color
    })
    .filter((color): color is RgbaColor => color !== null)

  if (!glassDependentItems.length) {
    return sectionIsDark ? 'dark' : 'light'
  }

  let lightPass = 0
  let darkPass = 0
  let lightScore = 0
  let darkScore = 0

  for (const color of glassDependentItems) {
    const crLight = contrastRatio(color, surfaceLight)
    const crDark = contrastRatio(color, surfaceDark)
    if (crLight >= WCAG_TEXT_MIN_CONTRAST) lightPass += 1
    if (crDark >= WCAG_TEXT_MIN_CONTRAST) darkPass += 1
    lightScore += Math.min(crLight, 7)
    darkScore += Math.min(crDark, 7)
  }

  if (lightPass !== darkPass) return lightPass > darkPass ? 'light' : 'dark'
  if (Math.abs(lightScore - darkScore) >= 0.25) return lightScore > darkScore ? 'light' : 'dark'
  return sectionIsDark ? 'dark' : 'light'
}

export function resolveElementAdaptPolarity(
  rawColor: string | null | undefined,
  effectiveSurfaces: RgbaColor[],
  safeLightInk: RgbaColor,
  safeDarkInk: RgbaColor,
  minContrast = WCAG_TEXT_MIN_CONTRAST
): NavAdaptPolarity | undefined {
  const parsed = parseCssColor(rawColor)
  if (!parsed) return undefined
  const worstContrast = Math.min(...effectiveSurfaces.map((surface) => contrastRatio(parsed, surface)))
  if (worstContrast >= minContrast) return undefined

  const primarySurface = effectiveSurfaces[0] ?? WHITE_RGBA
  const lightMin = Math.min(...effectiveSurfaces.map((surface) => contrastRatio(safeLightInk, surface)))
  const darkMin = Math.min(...effectiveSurfaces.map((surface) => contrastRatio(safeDarkInk, surface)))
  if (Math.abs(lightMin - darkMin) >= 0.15) return lightMin >= darkMin ? 'light' : 'dark'
  return relativeLuminance(primarySurface) < 0.36 ? 'light' : 'dark'
}

function dedupeSortedCoords(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b)
  const out: number[] = []
  for (const v of sorted) {
    if (!out.length || v - out[out.length - 1] > 0.002) out.push(v)
  }
  if (out[0] !== 0) out.unshift(0)
  if (out[out.length - 1] !== 1) out.push(1)
  return out
}

function mergeNormalizedRects(rects: NormalizedBoxRect[]): NormalizedBoxRect[] {
  if (rects.length <= 1) return rects
  const horiz: NormalizedBoxRect[] = []
  const byRow = [...rects].sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1)
  for (const r of byRow) {
    const prev = horiz[horiz.length - 1]
    if (
      prev
      && Math.abs(prev.y1 - r.y1) < 0.003
      && Math.abs(prev.y2 - r.y2) < 0.003
      && Math.abs(prev.x2 - r.x1) < 0.003
    ) {
      prev.x2 = r.x2
    } else {
      horiz.push({ ...r })
    }
  }
  const merged: NormalizedBoxRect[] = []
  const byCol = horiz.sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1)
  for (const r of byCol) {
    const prev = merged[merged.length - 1]
    if (
      prev
      && Math.abs(prev.x1 - r.x1) < 0.003
      && Math.abs(prev.x2 - r.x2) < 0.003
      && Math.abs(prev.y2 - r.y1) < 0.003
    ) {
      prev.y2 = r.y2
    } else {
      merged.push({ ...r })
    }
  }
  return merged
}

function clampPct(value: number): string {
  return `${Math.max(0, Math.min(100, Number(value.toFixed(2))))}%`
}

/**
 * Evaluates spatial pixel coverage behind the navbar pill and builds a continuous
 * liquid feather mask (`0%` to `100%`) so ONLY low-contrast overlap zones darken.
 */
export function computeNavbarSpatialFill(
  navRect: { left: number; top: number; right: number; bottom: number },
  samples: SpatialBackdropSample[],
  lightGlassPreset: RgbaColor = PILL_BRIGHT_FROST_RGBA,
  minContrast = WCAG_TEXT_MIN_CONTRAST
): NavbarSpatialFillResult {
  const navW = navRect.right - navRect.left
  const navH = navRect.bottom - navRect.top
  if (navW <= 1 || navH <= 1 || !samples.length) {
    return { active: false, overlapRatio: 0, mode: 'none', maskImage: 'none', darkRects: [] }
  }

  const normalized = samples
    .map((sample, index) => {
      const x1 = clampUnit((sample.rect.left - navRect.left) / navW)
      const y1 = clampUnit((sample.rect.top - navRect.top) / navH)
      const x2 = clampUnit((sample.rect.right - navRect.left) / navW)
      const y2 = clampUnit((sample.rect.bottom - navRect.top) / navH)
      return {
        x1,
        y1,
        x2,
        y2,
        rgb: sample.rgb,
        order: (sample.priority ?? 0) * 10000 + index
      }
    })
    .filter((item) => item.x2 - item.x1 > 0.002 && item.y2 - item.y1 > 0.002)
    .sort((a, b) => a.order - b.order)

  if (!normalized.length) {
    return { active: false, overlapRatio: 0, mode: 'none', maskImage: 'none', darkRects: [] }
  }

  const xs = dedupeSortedCoords(normalized.flatMap((item) => [item.x1, item.x2]))
  const ys = dedupeSortedCoords(normalized.flatMap((item) => [item.y1, item.y2]))
  const rawDarkCells: NormalizedBoxRect[] = []
  let darkArea = 0

  for (let xi = 0; xi < xs.length - 1; xi += 1) {
    const cx1 = xs[xi]
    const cx2 = xs[xi + 1]
    if (cx2 - cx1 <= 0.002) continue
    const mx = (cx1 + cx2) * 0.5
    for (let yi = 0; yi < ys.length - 1; yi += 1) {
      const cy1 = ys[yi]
      const cy2 = ys[yi + 1]
      if (cy2 - cy1 <= 0.002) continue
      const my = (cy1 + cy2) * 0.5
      let winner: (typeof normalized)[number] | null = null
      for (let k = normalized.length - 1; k >= 0; k -= 1) {
        const candidate = normalized[k]
        if (mx >= candidate.x1 && mx <= candidate.x2 && my >= candidate.y1 && my <= candidate.y2) {
          winner = candidate
          break
        }
      }
      if (!winner) continue
      const frostedSurface = alphaBlend(lightGlassPreset, winner.rgb)
      if (contrastRatio(WHITE_RGBA, frostedSurface) < minContrast) {
        rawDarkCells.push({ x1: cx1, y1: cy1, x2: cx2, y2: cy2 })
        darkArea += (cx2 - cx1) * (cy2 - cy1)
      }
    }
  }

  const overlapRatio = clampUnit(darkArea)
  if (overlapRatio <= 0.004 || !rawDarkCells.length) {
    return { active: false, overlapRatio: 0, mode: 'none', maskImage: 'none', darkRects: [] }
  }
  const darkRects = mergeNormalizedRects(rawDarkCells)
  if (overlapRatio >= 0.996) {
    return {
      active: true,
      overlapRatio: 1,
      mode: 'full',
      maskImage: 'none',
      darkRects: [{ x1: 0, y1: 0, x2: 1, y2: 1 }]
    }
  }

  if (darkRects.length === 1) {
    const r = darkRects[0]
    if (r.x1 <= 0.01 && r.x2 >= 0.99) {
      const feather = Math.max(4, Math.min(18, (8 / navH) * 100))
      const y1 = r.y1 * 100
      const y2 = r.y2 * 100
      if (r.y1 <= 0.01) {
        return {
          active: true,
          overlapRatio,
          mode: 'partial',
          maskImage: `linear-gradient(to bottom, #000 0%, #000 ${clampPct(y2 - feather * 0.4)}, transparent ${clampPct(y2 + feather)})`,
          darkRects
        }
      }
      if (r.y2 >= 0.99) {
        return {
          active: true,
          overlapRatio,
          mode: 'partial',
          maskImage: `linear-gradient(to bottom, transparent ${clampPct(y1 - feather)}, #000 ${clampPct(y1 + feather * 0.4)}, #000 100%)`,
          darkRects
        }
      }
      return {
        active: true,
        overlapRatio,
        mode: 'partial',
        maskImage: `linear-gradient(to bottom, transparent ${clampPct(y1 - feather)}, #000 ${clampPct(y1 + feather * 0.4)}, #000 ${clampPct(y2 - feather * 0.4)}, transparent ${clampPct(y2 + feather)})`,
        darkRects
      }
    }

    if (r.y1 <= 0.01 && r.y2 >= 0.99) {
      const feather = Math.max(1.5, Math.min(8, (18 / navW) * 100))
      const x1 = r.x1 * 100
      const x2 = r.x2 * 100
      if (r.x1 <= 0.01) {
        return {
          active: true,
          overlapRatio,
          mode: 'partial',
          maskImage: `linear-gradient(to right, #000 0%, #000 ${clampPct(x2 - feather * 0.4)}, transparent ${clampPct(x2 + feather)})`,
          darkRects
        }
      }
      if (r.x2 >= 0.99) {
        return {
          active: true,
          overlapRatio,
          mode: 'partial',
          maskImage: `linear-gradient(to right, transparent ${clampPct(x1 - feather)}, #000 ${clampPct(x1 + feather * 0.4)}, #000 100%)`,
          darkRects
        }
      }
      return {
        active: true,
        overlapRatio,
        mode: 'partial',
        maskImage: `linear-gradient(to right, transparent ${clampPct(x1 - feather)}, #000 ${clampPct(x1 + feather * 0.4)}, #000 ${clampPct(x2 - feather * 0.4)}, transparent ${clampPct(x2 + feather)})`,
        darkRects
      }
    }
  }

  const w = Math.max(200, Math.round(navW))
  const h = Math.max(40, Math.round(navH))
  const rectsSvg = darkRects.map((r) => {
    const x = r.x1 <= 0.01 ? -24 : r.x1 * w
    const y = r.y1 <= 0.01 ? -24 : r.y1 * h
    const right = r.x2 >= 0.99 ? w + 24 : r.x2 * w
    const bottom = r.y2 >= 0.99 ? h + 24 : r.y2 * h
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, right - x).toFixed(1)}" height="${Math.max(0, bottom - y).toFixed(1)}" fill="#fff"/>`
  }).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs><filter id="navf" filterUnits="userSpaceOnUse" x="-40" y="-40" width="${w + 80}" height="${h + 80}"><feGaussianBlur stdDeviation="5"/></filter></defs><g filter="url(#navf)">${rectsSvg}</g></svg>`
  return {
    active: true,
    overlapRatio,
    mode: 'partial',
    maskImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`,
    darkRects
  }
}
