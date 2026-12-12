import assert from 'node:assert/strict'
import { build } from 'vite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const outDir = await mkdtemp(path.join(tmpdir(), 'mobile-dyn-unit-'))
try {
  await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      outDir,
      emptyOutDir: true,
      lib: {
        entry: path.resolve('src/runtime/mobileDynamicLayout.ts'),
        formats: ['es'],
        fileName: () => 'mobileDynamicLayout.mjs'
      },
      rollupOptions: { external: [] }
    }
  })

  const mod = await import(pathToFileURL(path.join(outDir, 'mobileDynamicLayout.mjs')).href)
  const { makeRect, planMobileSectionDynamicLayout, MOBILE_HIDDEN_DYNAMIC_SECTIONS, resolveExperienceCardIndex } = mod
  assert.equal(MOBILE_HIDDEN_DYNAMIC_SECTIONS.has('certificate'), true, 'certificate must hide extra dynamic media on native mobile')

  const widths = [320, 344, 360, 375, 390, 412, 430, 440]

  // 1. About live case: flop_gif sticks 50px left of about-frame-back-2 -> overflows left edge -> queued cleanly below frames
  for (const vw of widths) {
    const res = planMobileSectionDynamicLayout({
      viewportWidth: vw,
      anchorDesktopRect: makeRect(714, 101, 767, 517),
      anchorMobileRect: makeRect(16, 420, vw - 32, 320),
      items: [{ id: 'about-flop', rect: makeRect(664, 167, 377, 352), zIndex: -1, order: 0 }]
    })
    assert.equal(res.overlaid.length, 0, `about flop should queue when sticking past left edge (${vw}px)`)
    assert.equal(res.queuedClusters.length, 1)
    assert.ok(res.queuedClusters[0].width <= vw - 32, `about queued width must fit ${vw}px`)
    // Aspect ratio preserved (377/352 = 1.071)
    const ratio = res.queuedClusters[0].items[0].width / res.queuedClusters[0].items[0].height
    assert.ok(Math.abs(ratio - 377 / 352) < 0.05, `about ratio preserved (${ratio})`)
  }

  // 2. College live case: fire (259..739) + flop (420..900) overlap each other; flop overflows left of frames -> both queued as 1 scaled overlap cluster!
  for (const vw of widths) {
    const res = planMobileSectionDynamicLayout({
      viewportWidth: vw,
      anchorDesktopRect: makeRect(773, 220, 567, 572),
      anchorMobileRect: makeRect(16, 360, vw - 32, 330),
      items: [
        { id: 'college-fire', rect: makeRect(259, 248, 480, 360), zIndex: -1, order: 0 },
        { id: 'college-flop', rect: makeRect(420, 234, 480, 360), zIndex: 0, order: 1 }
      ]
    })
    assert.equal(res.overlaid.length, 0, `college images must not float over heading (${vw}px)`)
    assert.equal(res.queuedClusters.length, 1, `overlapping fire+flop must stay in 1 cluster (${vw}px)`)
    const c = res.queuedClusters[0]
    assert.ok(c.width <= vw - 32, `college cluster width fits ${vw}px`)
    assert.equal(c.items.length, 2)
    // Verify z-order preserved (fire z=1 behind flop z=2) and horizontal overlap preserved
    const fire = c.items.find((x) => x.id === 'college-fire')
    const flop = c.items.find((x) => x.id === 'college-flop')
    assert.equal(fire.zIndex, 1)
    assert.equal(flop.zIndex, 2)
    assert.ok(fire.left < flop.left && fire.left + fire.width > flop.left, `fire & flop must remain overlapping (${vw}px)`)
  }

  // 3. SHS Scenario A: Extra image overlapping SHS frames INSIDE bounds -> stays overlaid & proportionally scaled!
  for (const vw of widths) {
    const res = planMobileSectionDynamicLayout({
      viewportWidth: vw,
      anchorDesktopRect: makeRect(104, 242, 567, 523),
      anchorMobileRect: makeRect(20, 360, vw - 40, 320),
      items: [{ id: 'shs-inside', rect: makeRect(220, 340, 240, 200), zIndex: 10, order: 0 }]
    })
    assert.equal(res.overlaid.length, 1, `SHS in-bounds overlap must stay overlaid (${vw}px)`)
    assert.equal(res.queuedClusters.length, 0)
    const p = res.overlaid[0]
    assert.ok(p.left >= 8 && p.left + p.width <= vw - 8, `SHS overlaid image stays inside screen (${vw}px)`)
    assert.ok(Math.abs(p.width / p.height - 240 / 200) < 0.06, `SHS overlaid ratio preserved`)
  }

  // 4. SHS Scenario B: Extra image overlapping SHS frame edge so it sticks OUTSIDE mobile viewport -> auto-shifts to queue below!
  for (const vw of widths) {
    const res = planMobileSectionDynamicLayout({
      viewportWidth: vw,
      anchorDesktopRect: makeRect(104, 242, 567, 523),
      anchorMobileRect: makeRect(20, 360, vw - 40, 320),
      items: [{ id: 'shs-overflow', rect: makeRect(20, 300, 260, 220), zIndex: 10, order: 0 }]
    })
    assert.equal(res.overlaid.length, 0, `SHS off-screen overlap must move to queue (${vw}px)`)
    assert.equal(res.queuedClusters.length, 1)
    assert.ok(res.queuedClusters[0].width <= vw - 32)
  }

  // 5. SHS Scenario C: 2 non-overlapping extra images -> queue vertically one below another (2 separate clusters)
  const shsTwo = planMobileSectionDynamicLayout({
    viewportWidth: 390,
    anchorDesktopRect: makeRect(104, 242, 567, 523),
    anchorMobileRect: makeRect(20, 360, 350, 320),
    items: [
      { id: 'shs-free-1', rect: makeRect(850, 200, 300, 200), zIndex: 2, order: 0 },
      { id: 'shs-free-2', rect: makeRect(850, 520, 260, 260), zIndex: 3, order: 1 }
    ]
  })
  assert.equal(shsTwo.overlaid.length, 0)
  assert.equal(shsTwo.queuedClusters.length, 2)
  assert.equal(shsTwo.queuedClusters[0].items[0].id, 'shs-free-1')
  assert.equal(shsTwo.queuedClusters[1].items[0].id, 'shs-free-2')

  // 6. Phone Landscape (844x390) 2-column text collision: flop would collide with left text column -> moves to queue with fire
  const landscapeCol = planMobileSectionDynamicLayout({
    viewportWidth: 844,
    queueContainerWidth: 760,
    anchorDesktopRect: makeRect(773, 220, 567, 572),
    anchorMobileRect: makeRect(420, 80, 380, 340),
    textMobileRect: makeRect(40, 80, 350, 320),
    items: [
      { id: 'college-fire', rect: makeRect(259, 248, 480, 360), zIndex: -1, order: 0 },
      { id: 'college-flop', rect: makeRect(420, 234, 480, 360), zIndex: 0, order: 1 }
    ]
  })
  assert.equal(landscapeCol.overlaid.length, 0, 'landscape college flop must not collide with left text column')
  assert.equal(landscapeCol.queuedClusters.length, 1)
  assert.equal(landscapeCol.queuedClusters[0].items.length, 2)

  // 7. Main / Portfolio sequentialRows: all extra elements stack cleanly 1-per-row downward below hero image (never overlaid)
  const mainRows = planMobileSectionDynamicLayout({
    viewportWidth: 390,
    queueContainerWidth: 358,
    anchorDesktopRect: null,
    anchorMobileRect: null,
    sequentialRows: true,
    items: [
      { id: 'main-extra-2', rect: makeRect(500, 420, 320, 200), zIndex: 2, order: 1 },
      { id: 'main-extra-1', rect: makeRect(420, 360, 320, 200), zIndex: 1, order: 0 }
    ]
  })
  assert.equal(mainRows.overlaid.length, 0, 'Main must never overlay extra elements on mobile')
  assert.equal(mainRows.queuedClusters.length, 2, 'Main extra elements must stack sequentially 1 per row')
  assert.equal(mainRows.queuedClusters[0].items[0].id, 'main-extra-1')
  assert.equal(mainRows.queuedClusters[1].items[0].id, 'main-extra-2')

  // 8. About multi-image non-overlapping queue: adding 2nd & 3rd image queues sequentially below previous ones
  const aboutMulti = planMobileSectionDynamicLayout({
    viewportWidth: 390,
    queueContainerWidth: 350,
    anchorDesktopRect: makeRect(714, 101, 767, 517),
    anchorMobileRect: makeRect(20, 420, 350, 320),
    items: [
      { id: 'about-extra-2', rect: makeRect(120, 620, 280, 200), zIndex: 2, order: 1 },
      { id: 'about-extra-1', rect: makeRect(120, 240, 280, 200), zIndex: 1, order: 0 }
    ]
  })
  assert.equal(aboutMulti.overlaid.length, 0)
  assert.equal(aboutMulti.queuedClusters.length, 2)
  assert.equal(aboutMulti.queuedClusters[0].items[0].id, 'about-extra-1')
  assert.equal(aboutMulti.queuedClusters[1].items[0].id, 'about-extra-2')

  // 9. Experience per-entry card index mapping (Entries 1..4)
  assert.equal(resolveExperienceCardIndex(makeRect(615, 285, 380, 285), 4), 0, 'Experience 1 image maps to entry 0')
  assert.equal(resolveExperienceCardIndex(makeRect(615, 860, 320, 240), 4), 1, 'Experience 2 image maps to entry 1')
  assert.equal(resolveExperienceCardIndex(makeRect(615, 1390, 320, 240), 4), 2, 'Experience 3 image maps to entry 2')
  assert.equal(resolveExperienceCardIndex(makeRect(615, 1950, 320, 240), 4), 3, 'Experience 4 image maps to entry 3')

  console.log(JSON.stringify({ status: 'PASS', widthsTested: widths.length, scenarios: 9 }))
} finally {
  await rm(outDir, { recursive: true, force: true })
}

