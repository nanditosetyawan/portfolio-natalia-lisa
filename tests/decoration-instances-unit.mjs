import assert from 'node:assert/strict'
import { build } from 'vite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const outDir = await mkdtemp(path.join(tmpdir(), 'decor-unit-'))

function applyChanges(snapshot, changes) {
  for (const change of changes) {
    const parts = change.propertyPath.split('.')
    let parent = snapshot
    for (const part of parts.slice(0, -1)) {
      if (!parent[part] || typeof parent[part] !== 'object' || Array.isArray(parent[part])) {
        parent[part] = {}
      }
      parent = parent[part]
    }
    const leaf = parts.at(-1)
    if (change.nextValue === undefined) delete parent[leaf]
    else parent[leaf] = structuredClone(change.nextValue)
  }
}

try {
  await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      outDir,
      emptyOutDir: true,
      lib: {
        entry: {
          catalog: path.resolve('src/editor/decorationCatalog.ts'),
          instances: path.resolve('src/editor/editorInstances.ts'),
          commands: path.resolve('src/editor/editorInstanceCommands.ts'),
          snapshot: path.resolve('src/editor/editorSnapshot.ts'),
          site: path.resolve('src/data/default/site.ts')
        },
        formats: ['es'],
        fileName: (_format, entryName) => `${entryName}.mjs`
      },
      rollupOptions: { external: [] }
    }
  })

  const catalog = await import(pathToFileURL(path.join(outDir, 'catalog.mjs')).href)
  const instances = await import(pathToFileURL(path.join(outDir, 'instances.mjs')).href)
  const commands = await import(pathToFileURL(path.join(outDir, 'commands.mjs')).href)
  const snapshotMod = await import(pathToFileURL(path.join(outDir, 'snapshot.mjs')).href)
  const siteMod = await import(pathToFileURL(path.join(outDir, 'site.mjs')).href)

  let assertions = 0
  const check = (cond, msg) => {
    assert.ok(cond, msg)
    assertions += 1
  }

  // 1. Catalog & SVG security hygiene (23 motifs = 20 SVG + 3 CSS)
  check(catalog.DECORATION_MOTIF_IDS.length === 23, 'expected 23 built-in motif IDs')
  check(catalog.DECORATION_CATALOG.length === 23, 'expected 23 catalog definitions')
  check(catalog.DECORATION_CATEGORIES.length === 4, 'expected 4 UI categories')
  const svgMotifs = catalog.DECORATION_CATALOG.filter((m) => m.renderKind === 'svg')
  const cssMotifs = catalog.DECORATION_CATALOG.filter((m) => m.renderKind === 'css')
  check(svgMotifs.length === 20, `expected 20 SVG motifs, got ${svgMotifs.length}`)
  check(cssMotifs.length === 3, `expected 3 CSS motifs, got ${cssMotifs.length}`)
  for (const motif of svgMotifs) {
    check(typeof motif.svgRaw === 'string' && motif.svgRaw.trim().startsWith('<svg'), `${motif.id} svgRaw missing`)
    check(motif.svgRaw.includes('currentColor'), `${motif.id} must use currentColor`)
    check(!/(<script|foreignObject|\bon[a-z]+\s*=|href=|javascript:|\bid=)/i.test(motif.svgRaw), `${motif.id} contains unsafe SVG markup`)
  }
  for (const id of catalog.DECORATION_MOTIF_IDS) {
    check(catalog.isDecorationMotifId(id) && catalog.getDecorationMotif(id).id === id, `motif lookup failed for ${id}`)
  }
  check(!catalog.isDecorationMotifId('custom-svg') && !catalog.isDecorationMotifId(''), 'unknown motif IDs must be rejected')

  // 2. Canonical 69 default decoration seeds
  const seedBundle = catalog.buildDefaultDecorationSeeds()
  check(seedBundle.instances.length === 69, `expected 69 default decorations, got ${seedBundle.instances.length}`)
  const expectedCounts = {
    portfolio: 11,
    about: 9,
    education: 10,
    college: 8,
    shs: 6,
    experience: 4,
    certificate: 11,
    contact: 10
  }
  for (const [sectionId, expected] of Object.entries(expectedCounts)) {
    const actual = seedBundle.instances.filter((item) => item.sectionId === sectionId).length
    check(actual === expected, `section ${sectionId} expected ${expected} seeds, got ${actual}`)
  }
  const seedIds = new Set(seedBundle.instances.map((item) => item.instanceId))
  check(seedIds.size === 69, 'all 69 default seed IDs must be unique')

  // 3. Schema v1 / v2 backwards compatibility preservation
  const baseV2 = snapshotMod.createEditorSnapshot(siteMod.createDefaultSiteSnapshot())
  baseV2.media.references.forEach((ref, i) => {
    if (typeof ref.uri === 'string' && ref.uri.length > 256) ref.uri = `/assets/test-media-${i}.png`
  })
  check(baseV2.compatibility.schemaVersion === 2, 'default createEditorSnapshot stays v2 before Phase 4 cutover')
  const v2Validated = snapshotMod.validateEditorSnapshot(baseV2)
  check(v2Validated.valid && v2Validated.value.compatibility.schemaVersion === 2, `v2 snapshot must preserve schemaVersion 2 (valid=${v2Validated.valid}, errors=${v2Validated.errors.join('; ')})`)

  const legacyV1 = structuredClone(baseV2)
  delete legacyV1.instances
  legacyV1.compatibility = { schemaVersion: 1, minimumReaderVersion: 1, maximumWriterVersion: 1 }
  const v1Restored = snapshotMod.deserializeEditorSnapshot(JSON.stringify(legacyV1))
  check(v1Restored.compatibility.schemaVersion === 2 && v1Restored.instances.length === 0, 'v1 normalizes to v2 with [] instances')

  // v2 snapshot must REJECT decoration instances
  const v2WithDecor = structuredClone(baseV2)
  v2WithDecor.instances.push(seedBundle.instances[0])
  v2WithDecor.layout[seedBundle.instances[0].instanceId] = seedBundle.layout[seedBundle.instances[0].instanceId]
  v2WithDecor.backgrounds[seedBundle.instances[0].instanceId] = seedBundle.backgrounds[seedBundle.instances[0].instanceId]
  check(!snapshotMod.validateEditorSnapshot(v2WithDecor).valid, 'schemaVersion 2 must reject decoration instances')

  // 4. Non-destructive upgrade to Schema v3 & idempotency
  const v3 = snapshotMod.upgradeSnapshotToManagedDecorations(baseV2)
  check(v3.compatibility.schemaVersion === 3, 'upgraded snapshot must be schemaVersion 3')
  check(v3.instances.length === 69, 'upgraded v3 snapshot must contain 69 default decorations')
  const v3Validated = snapshotMod.validateEditorSnapshot(v3)
  check(v3Validated.valid, `upgraded v3 snapshot failed validation: ${v3Validated.errors.join('; ')}`)
  check(v3Validated.value.compatibility.schemaVersion === 3, 'v3 validation must preserve schemaVersion 3')

  // Idempotent on second upgrade & never resurrects when user deletes all down to 0
  const v3Twice = snapshotMod.upgradeSnapshotToManagedDecorations(v3)
  check(v3Twice.instances.length === 69, 'second upgrade must not duplicate decorations')
  const v3Zero = structuredClone(v3)
  for (const inst of [...v3Zero.instances]) {
    applyChanges(v3Zero, commands.deleteEditorInstanceChanges(v3Zero, inst.instanceId))
  }
  check(v3Zero.instances.length === 0, 'deleting all 69 decorations leaves 0 instances')
  check(snapshotMod.validateEditorSnapshot(v3Zero).valid, 'v3 snapshot with 0 decorations must stay valid')
  const v3ZeroAgain = snapshotMod.upgradeSnapshotToManagedDecorations(v3Zero)
  check(v3ZeroAgain.instances.length === 0 && v3ZeroAgain.compatibility.schemaVersion === 3, 'v3 with 0 decorations must NOT re-seed defaults')

  // 5. CRUD on Home + Contact Detail + Text Me with ZERO media side-effects
  const working = structuredClone(v3)
  const initialRefsCount = working.media.references.length
  const initialAssignmentsCount = working.media.assignments.length
  for (const motifId of catalog.DECORATION_MOTIF_IDS) {
    const insertedDefault = commands.insertDecorationInstanceChanges(working, {
      section: 'Experience',
      motifId
    })
    const bgDefault = insertedDefault.changes.find((c) => c.propertyPath === `backgrounds.${insertedDefault.instance.instanceId}`)?.nextValue
    check(bgDefault?.color === '#FF9A86' && bgDefault?.opacity === 1, `${motifId} default insert must be #FF9A86 at 100% opacity`)
    if (motifId === 'blur-blob') check(bgDefault?.blur === 48, 'blur-blob default insert must keep blur 48')
  }
  const insertDetail = commands.insertDecorationInstanceChanges(working, {
    section: 'Contact Detail',
    motifId: 'blur-blob',
    layout: { x: 80, y: 90, width: 200, height: 200 },
    background: { color: '#FAD6B4', opacity: 0.5, blur: 40 }
  })
  applyChanges(working, insertDetail.changes)
  const insertTextMe = commands.insertDecorationInstanceChanges(working, {
    section: 'Text Me',
    motifId: 'sparkle-star',
    layout: { x: 40, y: 60, width: 32, height: 32 },
    background: { color: '#F28C38', opacity: 0.9 }
  })
  applyChanges(working, insertTextMe.changes)
  check(insertDetail.instance.sectionId === 'contact-detail', 'Contact Detail maps to contact-detail')
  check(insertTextMe.instance.sectionId === 'text-me', 'Text Me maps to text-me')
  check(working.media.references.length === initialRefsCount, 'decoration insert must not touch media.references')
  check(working.media.assignments.length === initialAssignmentsCount, 'decoration insert must not touch media.assignments')
  check(snapshotMod.validateEditorSnapshot(working).valid, `v3 with contact-detail & text-me decorations invalid: ${snapshotMod.validateEditorSnapshot(working).errors.join('; ')}`)

  // Duplicate decoration
  const dup = commands.duplicateDecorationInstanceChanges(working, insertDetail.instance.instanceId, 30)
  check(dup !== null, 'duplicateDecorationInstanceChanges must succeed')
  applyChanges(working, dup.changes)
  check(working.layout[dup.instance.instanceId].x === 110 && working.layout[dup.instance.instanceId].y === 120, 'duplicate offset X/Y must shift by +30')
  check(working.backgrounds[dup.instance.instanceId].blur === 40, 'duplicate must preserve blur')
  check(working.media.assignments.length === initialAssignmentsCount, 'duplicate decoration must not touch media.assignments')

  // Delete decoration leaves media untouched
  applyChanges(working, commands.deleteEditorInstanceChanges(working, dup.instance.instanceId))
  check(!instances.findEditorInstance(working, dup.instance.instanceId), 'deleted decoration must be removed')
  check(working.layout[dup.instance.instanceId] === undefined && working.backgrounds[dup.instance.instanceId] === undefined, 'deleted decoration layout/background cleaned')
  check(working.media.assignments.length === initialAssignmentsCount, 'deleting decoration must never remove media assignments')

  // Reorder decoration within same section & refuse cross-type reorder
  const portfolioDecors = working.instances.filter((item) => item.sectionId === 'portfolio' && item.type === 'decoration')
  const reorderChanges = commands.reorderEditorInstanceChanges(working, portfolioDecors[0].instanceId, portfolioDecors[2].instanceId)
  check(reorderChanges.length === 1, 'same-section decoration reorder should return 1 change')
  applyChanges(working, reorderChanges)
  check(snapshotMod.validateEditorSnapshot(working).valid, 'reordered v3 snapshot must stay valid')

  // 6. Quota Separation (30 decorations + 50 images in the SAME section)
  const quotaSnap = structuredClone(v3Zero)
  const profileRef = quotaSnap.media.references[0]
  for (let i = 0; i < instances.MAX_DECORATION_INSTANCES_PER_SECTION; i += 1) {
    const res = commands.insertDecorationInstanceChanges(quotaSnap, {
      section: 'Portfolio',
      motifId: catalog.DECORATION_MOTIF_IDS[i % catalog.DECORATION_MOTIF_IDS.length],
      instanceId: `quota-decor-${i}`,
      createdAt: new Date(1000 + i).toISOString()
    })
    applyChanges(quotaSnap, res.changes)
  }
  check(instances.sectionDecorationCount(quotaSnap, 'portfolio') === 30, 'sectionDecorationCount must equal 30')
  assert.throws(() => commands.insertDecorationInstanceChanges(quotaSnap, { section: 'Portfolio', motifId: 'pill' }), /Maximum 30/)
  assertions += 1

  for (let i = 0; i < instances.MAX_DYNAMIC_INSTANCES_PER_SECTION; i += 1) {
    const res = commands.insertImageInstanceChanges(quotaSnap, {
      section: 'Portfolio',
      reference: profileRef,
      instanceId: `quota-img-${i}`,
      createdAt: new Date(2000 + i).toISOString(),
      layout: { positionMode: 'absolute', x: i, y: i, width: 100, height: 100 }
    })
    applyChanges(quotaSnap, res.changes)
  }
  check(instances.sectionInstanceCount(quotaSnap, 'portfolio') === 50, '50 images must fit alongside 30 decorations in same section')
  check(snapshotMod.validateEditorSnapshot(quotaSnap).valid, `30 decorations + 50 images in same section must pass validation: ${snapshotMod.validateEditorSnapshot(quotaSnap).errors.join('; ')}`)
  assert.throws(() => commands.insertImageInstanceChanges(quotaSnap, { section: 'Portfolio', reference: profileRef, layout: { positionMode: 'absolute', x: 0, y: 0, width: 50, height: 50 } }), /Maximum 50/)
  assertions += 1

  // Cross-type reorder refused
  const crossTypeReorder = commands.reorderEditorInstanceChanges(quotaSnap, 'quota-decor-0', 'quota-img-0')
  check(crossTypeReorder.length === 0, 'cross-type reorder between decoration and image must be rejected')

  // Deleting an image still works cleanly alongside decorations
  applyChanges(quotaSnap, commands.deleteEditorInstanceChanges(quotaSnap, 'quota-img-49'))
  check(instances.sectionInstanceCount(quotaSnap, 'portfolio') === 49 && instances.sectionDecorationCount(quotaSnap, 'portfolio') === 30, 'deleting image must not affect decorations')

  // Global 300 decoration cap across all 10 sections (30 * 10 = 300)
  const globalSnap = structuredClone(v3Zero)
  const all10Sections = ['Portfolio', 'About', 'Education', 'College', 'SHS', 'Experience', 'Certificate', 'Contact', 'Contact Detail', 'Text Me']
  for (const sec of all10Sections) {
    for (let i = 0; i < 30; i += 1) {
      const res = commands.insertDecorationInstanceChanges(globalSnap, {
        section: sec,
        motifId: 'pill',
        instanceId: `cap-${instances.normalizeEditorSectionId(sec)}-${i}`,
        createdAt: new Date(3000 + i).toISOString()
      })
      applyChanges(globalSnap, res.changes)
    }
  }
  check(instances.totalDecorationInstanceCount(globalSnap) === 300, 'global decoration count must reach 300')
  check(snapshotMod.validateEditorSnapshot(globalSnap).valid, `300 decorations across 10 sections must be valid: ${snapshotMod.validateEditorSnapshot(globalSnap).errors.join('; ')}`)
  assert.throws(() => commands.insertDecorationInstanceChanges(globalSnap, { section: 'Portfolio', motifId: 'pill' }), /Maximum 300/)
  assertions += 1

  // 7. Security & Boundary Rejection Tests (including S035 NaN opacity!)
  const makeBad = (mutator) => {
    const copy = structuredClone(working)
    mutator(copy)
    return snapshotMod.validateEditorSnapshot(copy)
  }

  // S035: NaN / Infinity / out-of-range opacity & blur
  const targetId = insertDetail.instance.instanceId
  check(!makeBad((s) => { s.backgrounds[targetId].opacity = Number.NaN }).valid, 'NaN opacity must be rejected (S035)')
  check(!makeBad((s) => { s.backgrounds[targetId].opacity = Number.POSITIVE_INFINITY }).valid, 'Infinity opacity must be rejected')
  check(!makeBad((s) => { s.backgrounds[targetId].opacity = -0.01 }).valid, 'negative opacity must be rejected')
  check(!makeBad((s) => { s.backgrounds[targetId].opacity = 1.01 }).valid, '>1 opacity must be rejected')
  check(!makeBad((s) => { s.backgrounds[targetId].blur = Number.NaN }).valid, 'NaN blur must be rejected')
  check(!makeBad((s) => { s.backgrounds[targetId].blur = -1 }).valid, 'negative blur must be rejected')
  check(!makeBad((s) => { s.backgrounds[targetId].blur = 101 }).valid, '>100 blur must be rejected')
  check(!makeBad((s) => { s.backgrounds[targetId].color = 'url(javascript:alert(1))' }).valid, 'CSS injection color must be rejected')

  // Unknown motif & injected source fields
  check(!makeBad((s) => { s.instances.find((i) => i.instanceId === targetId).source.motifId = 'evil-custom' }).valid, 'unknown motifId must be rejected')
  check(!makeBad((s) => { s.instances.find((i) => i.instanceId === targetId).source.svg = '<script>alert(1)</script>' }).valid, 'extra source key svg must be rejected')
  check(!makeBad((s) => { s.instances.find((i) => i.instanceId === targetId).source.kind = 'media-assignment' }).valid, 'wrong source.kind for decoration must be rejected')

  // Fixed entity collision & unknown section & non-absolute layout
  check(!makeBad((s) => { s.instances.find((i) => i.instanceId === targetId).instanceId = 'portfolio-section-bg' }).valid, 'collision with fixed entityId must be rejected')
  check(!makeBad((s) => { s.instances.find((i) => i.instanceId === targetId).sectionId = 'ghost-section' }).valid, 'unknown sectionId must be rejected')
  check(!makeBad((s) => { s.layout[targetId].positionMode = 'flow' }).valid, 'non-absolute decoration layout must be rejected')
  check(!makeBad((s) => { delete s.layout[targetId] }).valid, 'missing decoration layout must be rejected')

  // 8. Round-trip serialize/deserialize + editorSnapshotToSiteSnapshot compatibility
  const roundTripped = snapshotMod.deserializeEditorSnapshot(snapshotMod.serializeEditorSnapshot(working))
  check(roundTripped.compatibility.schemaVersion === 3 && roundTripped.instances.length === working.instances.length, 'v3 round-trip serialization preserves schema & instances')
  const hydratedV2 = snapshotMod.editorSnapshotToSiteSnapshot(baseV2)
  const hydratedV3 = snapshotMod.editorSnapshotToSiteSnapshot(roundTripped)
  check(hydratedV2.content.portfolio.title === hydratedV3.content.portfolio.title, 'editorSnapshotToSiteSnapshot works identically on v2 & v3')

  console.log(`PASS decoration-instances-unit (${assertions} assertions passed)`)
} finally {
  await rm(outDir, { recursive: true, force: true })
}
