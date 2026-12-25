import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  root: process.cwd(),
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false },
  appType: 'custom'
})

try {
  const {
    PILL_BRIGHT_FROST_RGBA,
    PILL_DARK_GLASS_RGBA,
    PILL_LIGHT_GLASS_RGBA,
    SCROLLED_CHARCOAL_TEXT_HEX,
    SCROLLED_LIGHT_TEXT_HEX,
    alphaBlend,
    chooseGlassMode,
    computeNavbarSpatialFill,
    contrastRatio,
    isNearWhiteBackground,
    parseCssColor,
    pickSafeInkByPolarity,
    relativeLuminance,
    resolveCompositeSectionColor,
    resolveElementAdaptPolarity,
    resolveScrolledNavbarInk
  } = await server.ssrLoadModule('/src/utils/navContrast.ts')

  // 1. Color parser covers all standard & edge formats
  assert.deepEqual(parseCssColor('#FFF0BE'), { r: 255, g: 240, b: 190, a: 1 })
  assert.deepEqual(parseCssColor('#fff'), { r: 255, g: 255, b: 255, a: 1 })
  assert.equal(parseCssColor('#ffffff00')?.a, 0)
  assert.deepEqual(parseCssColor('rgb(90, 62, 53)'), { r: 90, g: 62, b: 53, a: 1 })
  assert.equal(parseCssColor('rgb(255 240 190 / 50%)')?.a, 0.5)
  assert.deepEqual(parseCssColor('hsl(148, 33%, 26%)'), { r: 44, g: 88, b: 65, a: 1 })
  assert.equal(parseCssColor('transparent')?.a, 0)
  assert.equal(parseCssColor('#12345z'), null)
  assert.equal(parseCssColor('inherit'), null)

  // 2. Default Hero gradient + #8D363A remains dark; opaque bright gradient turns light
  const defaultHeroBg = resolveCompositeSectionColor(
    ['#8D363A'],
    'radial-gradient(circle at 80% 40%, rgba(180, 60, 60, 0.25) 0%, transparent 50%), radial-gradient(circle at 18% 80%, rgba(140, 40, 40, 0.2) 0%, transparent 45%)'
  )
  assert.ok(relativeLuminance(defaultHeroBg.rgb) < 0.15, `Hero should stay dark: ${relativeLuminance(defaultHeroBg.rgb)}`)
  assert.equal(defaultHeroBg.hasGradient, true)
  assert.equal(defaultHeroBg.hasImageUrl, false)

  const brightGradientHero = resolveCompositeSectionColor(
    ['#8D363A'],
    'linear-gradient(135deg, rgb(255, 255, 255), rgb(255, 244, 210))'
  )
  assert.ok(relativeLuminance(brightGradientHero.rgb) > 0.75, 'Opaque bright gradient should resolve light')

  const semiTransparentOverWhite = resolveCompositeSectionColor(['rgba(0, 0, 0, 0.25)', 'rgb(255, 255, 255)'])
  assert.ok(relativeLuminance(semiTransparentOverWhite.rgb) > 0.45, '25% black over white yields light gray')

  const transparentStopGrad = resolveCompositeSectionColor(
    ['#8D363A'],
    'linear-gradient(180deg, transparent, rgba(0, 0, 0, 0))'
  )
  assert.ok(relativeLuminance(transparentStopGrad.rgb) < 0.15, 'Transparent gradient stops preserve dark base')

  // 3. Screenshot scenario A: Brand dark green + Main maroon + 3 uncustomized items over Contact #7B2329
  const contactBg = parseCssColor('#7B2329')
  const modeA = chooseGlassMode([{ color: '#2d5a42' }, { color: '#7b2329' }], contactBg)
  assert.equal(modeA, 'light', 'Two dark custom items must pick light frosted pill')
  const lightGlassSurface = alphaBlend(PILL_LIGHT_GLASS_RGBA, contactBg)
  const safeLight = parseCssColor('#FFF0BE')
  const safeDark = parseCssColor('#5A3E35')
  assert.equal(resolveElementAdaptPolarity('#2d5a42', [lightGlassSurface], safeLight, safeDark), undefined)
  assert.equal(resolveElementAdaptPolarity('#7b2329', [lightGlassSurface], safeLight, safeDark), undefined)
  assert.ok(contrastRatio(parseCssColor('#2d5a42'), lightGlassSurface) >= 4.5, 'Dark green clears AA on light glass')
  assert.ok(contrastRatio(parseCssColor('#7b2329'), lightGlassSurface) >= 4.5, 'Maroon clears AA on light glass')

  // 4. Screenshot scenario B: Mixed 2 dark + 3 explicit white items -> Dark frosted glass + adapt only 2 dark items
  const mixedItems = [
    { color: '#2d5a42' },
    { color: '#7b2329' },
    { color: '#ffffff' },
    { color: '#ffffff' },
    { color: '#ffffff' }
  ]
  const modeB = chooseGlassMode(mixedItems, contactBg)
  assert.equal(modeB, 'dark', '3 light > 2 dark must choose dark frosted pill')
  const darkGlassSurface = alphaBlend(PILL_DARK_GLASS_RGBA, contactBg)
  assert.equal(resolveElementAdaptPolarity('#ffffff', [darkGlassSurface], safeLight, safeDark), undefined)
  assert.equal(resolveElementAdaptPolarity('#2d5a42', [darkGlassSurface], safeLight, safeDark), 'light')
  assert.equal(resolveElementAdaptPolarity('#7b2329', [darkGlassSurface], safeLight, safeDark), 'light')

  // 5. Low-alpha invisible text adapts cleanly
  assert.equal(resolveElementAdaptPolarity('rgba(255, 255, 255, 0.2)', [darkGlassSurface], safeLight, safeDark), 'light')

  // 6. Mid-tone olive fallback guarantees safe polarity ink without wrong-polarity leak
  const midSurface = parseCssColor('#888888')
  const chosenLight = pickSafeInkByPolarity('light', midSurface, ['#FFF0BE', '#FFFFFF'])
  const chosenDark = pickSafeInkByPolarity('dark', midSurface, ['#5A3E35', '#1E1410'])
  assert.ok(relativeLuminance(parseCssColor(chosenLight)) > 0.9, 'Mid-tone surface falls back to #FFFFFF for light polarity')
  assert.ok(relativeLuminance(parseCssColor(chosenDark)) < 0.05, 'Mid-tone surface falls back to #1E1410 for dark polarity')

  // 7. Opaque custom button background on light glass pill adapts independently & multi-surface ink picks safe polarity
  const opaqueMaroonBtn = parseCssColor('#7B2329')
  assert.equal(
    resolveElementAdaptPolarity('#5A3E35', [alphaBlend(opaqueMaroonBtn, lightGlassSurface)], safeLight, safeDark),
    'light'
  )
  const aboutCream = parseCssColor('#FFE69D')
  assert.equal(
    resolveElementAdaptPolarity('#8D363A', [parseCssColor('#8D363A'), aboutCream], parseCssColor('#FFFFFF'), parseCssColor('#1E1410')),
    'dark'
  )

  // 8. Mid-taupe hover surface (#968076) selects dark fallback #1E1410 (4.75:1 >= 4.5) rather than white (3.75:1)
  const midTaupe = parseCssColor('#968076')
  const taupeDarkInk = pickSafeInkByPolarity('dark', midTaupe, ['#5A3E35', '#1E1410'])
  assert.equal(taupeDarkInk, '#1E1410')
  assert.ok(contrastRatio(parseCssColor(taupeDarkInk), midTaupe) >= 4.5)

  // 9. Spatial partial water-fill contrast solver (0%, 25% vertical, 50% vertical, 25% horizontal, 100% full)
  const navBox = { left: 260, top: 14, right: 1180, bottom: 78 } // 920 x 64 pill
  const heroBg = parseCssColor('#8D363A')
  const aboutBg = parseCssColor('#F6F4E8')
  const fill0 = computeNavbarSpatialFill(navBox, [{ rect: { left: 0, top: 0, right: 1440, bottom: 900 }, rgb: heroBg }])
  assert.equal(fill0.active, false)
  assert.equal(fill0.mode, 'none')
  assert.equal(fill0.overlapRatio, 0)

  const seam25 = computeNavbarSpatialFill(navBox, [
    { rect: { left: 0, top: 0, right: 1440, bottom: 62 }, rgb: heroBg, priority: 0 },
    { rect: { left: 0, top: 62, right: 1440, bottom: 900 }, rgb: aboutBg, priority: 1 }
  ], PILL_BRIGHT_FROST_RGBA)
  assert.equal(seam25.active, true)
  assert.equal(seam25.mode, 'partial')
  assert.ok(Math.abs(seam25.overlapRatio - 0.25) < 0.02, `Expected ~0.25 overlap, got ${seam25.overlapRatio}`)
  assert.ok(seam25.maskImage.startsWith('linear-gradient(to bottom'), `Expected vertical linear mask: ${seam25.maskImage}`)

  const seam50 = computeNavbarSpatialFill(navBox, [
    { rect: { left: 0, top: 0, right: 1440, bottom: 46 }, rgb: heroBg, priority: 0 },
    { rect: { left: 0, top: 46, right: 1440, bottom: 900 }, rgb: aboutBg, priority: 1 }
  ], PILL_BRIGHT_FROST_RGBA)
  assert.equal(seam50.mode, 'partial')
  assert.ok(Math.abs(seam50.overlapRatio - 0.5) < 0.02, `Expected ~0.50 overlap, got ${seam50.overlapRatio}`)

  const horiz25 = computeNavbarSpatialFill(navBox, [
    { rect: { left: 0, top: 0, right: 1440, bottom: 900 }, rgb: heroBg, priority: 0 },
    { rect: { left: 950, top: 10, right: 1300, bottom: 200 }, rgb: aboutBg, priority: 10 }
  ], PILL_BRIGHT_FROST_RGBA)
  assert.equal(horiz25.mode, 'partial')
  assert.ok(Math.abs(horiz25.overlapRatio - 0.25) < 0.02, `Expected ~0.25 horizontal overlap, got ${horiz25.overlapRatio}`)
  assert.ok(horiz25.maskImage.startsWith('linear-gradient(to right'), `Expected horizontal linear mask: ${horiz25.maskImage}`)

  const fill100 = computeNavbarSpatialFill(navBox, [{ rect: { left: 0, top: 0, right: 1440, bottom: 900 }, rgb: aboutBg }], PILL_BRIGHT_FROST_RGBA)
  assert.equal(fill100.active, true)
  assert.equal(fill100.mode, 'full')
  assert.equal(fill100.overlapRatio, 1)

  const corner2d = computeNavbarSpatialFill(navBox, [
    { rect: { left: 0, top: 0, right: 1440, bottom: 900 }, rgb: heroBg, priority: 0 },
    { rect: { left: 720, top: 46, right: 1180, bottom: 120 }, rgb: aboutBg, priority: 10 }
  ], PILL_BRIGHT_FROST_RGBA)
  assert.equal(corner2d.active, true)
  assert.equal(corner2d.mode, 'partial')
  assert.ok(corner2d.overlapRatio > 0.2 && corner2d.overlapRatio < 0.35, `Expected ~0.25 2D corner overlap, got ${corner2d.overlapRatio}`)
  assert.ok(corner2d.maskImage.includes('data:image/svg+xml'), `Expected feathered SVG mask for 2D zone: ${corner2d.maskImage}`)

  // 10. Near-white section background detection (#343837 vs #FFFFFF) including named CSS colors, oklch, & gradients
  assert.equal(parseCssColor('ivory')?.b, 240)
  assert.equal(parseCssColor('beige')?.r, 245)
  assert.ok(relativeLuminance(parseCssColor('oklch(0.97 0.01 90)')) > 0.85, 'oklch near-white must resolve bright')
  assert.equal(isNearWhiteBackground(parseCssColor('#FFFFFF')), true)
  assert.equal(isNearWhiteBackground(parseCssColor('#FFF0BE')), true)
  assert.equal(isNearWhiteBackground(parseCssColor('#FDEBD6')), true)
  assert.equal(isNearWhiteBackground(parseCssColor('ivory')), true)
  assert.equal(isNearWhiteBackground(resolveCompositeSectionColor(['transparent'], 'linear-gradient(180deg, ivory, seashell)').rgb), true)
  assert.equal(isNearWhiteBackground(parseCssColor('#8D363A')), false)
  assert.equal(isNearWhiteBackground(parseCssColor('#7B2329')), false)
  assert.equal(isNearWhiteBackground(parseCssColor('#2D5A42')), false)
  assert.deepEqual(resolveScrolledNavbarInk(parseCssColor('#FFF0BE')), {
    isNearWhite: true,
    adapt: 'dark',
    inkColor: SCROLLED_CHARCOAL_TEXT_HEX
  })
  assert.deepEqual(resolveScrolledNavbarInk(parseCssColor('#8D363A')), {
    isNearWhite: false,
    adapt: 'light',
    inkColor: SCROLLED_LIGHT_TEXT_HEX
  })

  console.log(JSON.stringify({ status: 'PASS', scope: 'navbar-contrast-unit' }))
} finally {
  await server.close()
}
