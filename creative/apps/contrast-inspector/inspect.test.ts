import { describe, expect, it } from 'vitest'
import { gray, loadPicture, picture, SAMPLE, type Rgba } from '../../shared/testing'
import { DEFAULT_LIMITS, DEFAULTS, FAINT_DELTA_E, hexDeltaE, hexRatio, inspectPicture, palettePairs, suggestFix, totals, weakPairs } from './inspect'
import { edgesSvg, pairsCsv, reportHtml, reportJson, segmentPath } from './exports'

const S = { ...DEFAULTS, colors: 3, minAreaShare: 0 }
/** Three vertical stripes: 118, 128 and 250 gray. The outer two never touch. */
const stripes = picture(90, 60, (x) => gray(x < 30 ? 118 : x < 60 ? 128 : 250))

describe('finding weak edges', () => {
  it('compares only areas that touch, at the right place and length', () => {
    const i = inspectPicture(stripes, S)
    expect(i.regions.count).toBe(3)
    expect(i.pairs).toHaveLength(2)
    const weak = weakPairs(i, DEFAULT_LIMITS)
    expect(weak).toHaveLength(1)
    expect(weak[0]).toMatchObject({ rank: 1, colorA: '#767676', colorB: '#808080', anchor: { x: 30 } })
    expect(weak[0].weakLength).toBeCloseTo(60, 0)
    expect(weak[0].contrast).toBeCloseTo(hexRatio('#767676', '#808080'), 6)
    expect(totals(i, DEFAULT_LIMITS).weakShare).toBeCloseTo(0.5, 2)
  })

  it('keeps two places with the same colors apart, and joins them by color', () => {
    // The same dark square twice on one ground.
    const i = inspectPicture(picture(100, 50, (x, y) => gray(y > 10 && y < 40 && (x % 50 > 10 && x % 50 < 40) ? 100 : 120)), { ...S, colors: 2 })
    expect(weakPairs(i, DEFAULT_LIMITS)).toHaveLength(2)
    const groups = palettePairs(i, DEFAULT_LIMITS)
    expect(groups).toHaveLength(1)
    expect(groups[0].places).toBe(2)
  })

  it('judges by the source, so a fade along one edge is weak only where it really is', () => {
    // Left side fades from dark to the right side's gray; simplified to two colors it is one flat area.
    const i = inspectPicture(picture(80, 200, (x, y) => gray(x < 40 ? 20 + y * 0.5 : 160)), { ...S, colors: 2 })
    const [pair] = weakPairs(i, { ...DEFAULT_LIMITS, threshold: 2.5 })
    expect(pair.minContrast).toBeLessThan(2.1)
    expect(pair.maxContrast).toBeGreaterThan(5)
    expect(pair.weakLength).toBeGreaterThan(15)
    expect(pair.weakLength).toBeLessThan(pair.length * 0.4)
    expect(pair.anchor.y).toBeGreaterThan(150)
    expect(totals(i, { ...DEFAULT_LIMITS, threshold: 2.5 }).simplifiedWrongShare).toBeGreaterThan(0.05)
  })

  it('does not report a smooth fade as an edge, but keeps a faint clean step', () => {
    // Fades of several speeds, across and along the pixel grid, plain and grainy.
    const fades: Array<(x: number, y: number) => number> = [(x) => x, (_, y) => 200 - y, (x, y) => (x + y) / 2, (x) => 40 + x * 0.7]
    for (const [k, f] of fades.entries()) for (const grain of [0, 6]) {
      const i = inspectPicture(picture(200, 200, (x, y) => gray(20 + f(x, y) + grain * Math.sin(x * 12.9898 + y * 78.233))), { ...DEFAULTS, colors: 5 })
      const all = weakPairs(i, { ...DEFAULT_LIMITS, fades: true, threshold: 3 }).reduce((s, w) => s + w.weakLength, 0)
      const kept = weakPairs(i, { ...DEFAULT_LIMITS, threshold: 3, minLengthShare: 0 }).reduce((s, w) => s + w.weakLength, 0)
      expect(all, `fade ${k}`).toBeGreaterThan(300)
      expect(kept / all, `fade ${k}, grain ${grain}`).toBeLessThan(0.1)
    }
    // A quick fade: the colors either side of the line clearly differ, and it still is not an edge.
    const quick = inspectPicture(picture(72, 200, (x) => gray(20 + x * 3)), { ...DEFAULTS, colors: 5 })
    const [every, real] = [true, false].map((fades) => weakPairs(quick, { ...DEFAULT_LIMITS, fades, threshold: 3, minLengthShare: 0 }).reduce((n, w) => n + w.weakLength, 0))
    expect(quick.pairs.some((q) => hexDeltaE(q.colorA, q.colorB) > FAINT_DELTA_E)).toBe(true)
    expect(every).toBeGreaterThan(300)
    expect(real / every).toBeLessThan(0.1)
    for (const grain of [0, 3]) {
      const i = inspectPicture(picture(200, 200, (x, y) => gray((x < 100 ? 118 : 128) + grain * Math.sin(x * 12.9898 + y * 78.233))), { ...S, colors: 2 })
      const [w] = weakPairs(i, DEFAULT_LIMITS)
      expect(w.weakLength).toBeGreaterThan(180)
    }
  })

  it('filters by length and sorts both ways', () => {
    const p = picture(200, 100, (x, y): Rgba => (y < 50 ? gray(x < 100 ? 100 : 101 + 12) : gray(x < 100 ? 200 : 208)))
    const i = inspectPicture(p, { ...S, colors: 4 })
    const by = (order: 'length' | 'contrast') => weakPairs(i, { ...DEFAULT_LIMITS, minLengthShare: 0, order })
    const contrast = by('contrast').map((w) => w.contrast)
    expect(contrast).toEqual([...contrast].sort((a, b) => a - b))
    const length = by('length').map((w) => w.weakLength)
    expect(length).toEqual([...length].sort((a, b) => b - a))
    expect(weakPairs(i, { ...DEFAULT_LIMITS, minLengthShare: 0.9 })).toEqual([])
  })

  it('handles flat, empty and see-through pictures', () => {
    for (const p of [picture(20, 20, () => gray(90)), picture(20, 20, () => [0, 0, 0, 0]), picture(1, 1, () => gray(3))]) {
      const i = inspectPicture(p, S)
      expect(i.pairs).toEqual([])
      expect(totals(i, DEFAULT_LIMITS)).toEqual({ edgeLength: 0, fadeShare: 0, weakShare: 0, simplifiedWrongShare: 0 })
    }
    // Nothing is compared across a transparent gap.
    expect(inspectPicture(picture(30, 20, (x) => (x > 10 && x < 20 ? [0, 0, 0, 0] : gray(x < 15 ? 100 : 105))), S).pairs).toEqual([])
  })
})

describe('suggesting a fix', () => {
  it('reaches the limit by moving lightness, smallest move first, and says nothing when none is needed', () => {
    const fixes = suggestFix('#767676', '#808080', 1.5)
    expect(fixes.length).toBeGreaterThan(1)
    for (const f of fixes) {
      expect(f.contrast).toBeGreaterThanOrEqual(1.5)
      expect(f.contrast).toBeLessThan(1.56)
      expect(hexRatio(f.hex, f.side === 'a' ? '#808080' : '#767676')).toBe(f.contrast)
    }
    expect(fixes.map((f) => f.change)).toEqual(fixes.map((f) => f.change).sort((a, b) => a - b))
    expect(suggestFix('#000000', '#FFFFFF', 4.5)).toEqual([])
    expect(suggestFix('#777777', '#777777', 15)).toEqual([])
  })
})

describe('files', () => {
  it('cuts the corners of pixel paths without moving their ends', () => {
    expect(segmentPath([0, 0, 1, 0, 1, 1])).toBe('M0 0L0.5 0L1 0.5L1 1')
  })
  it('is the same every time on a real picture, with the numbers matching across files', async () => {
    const p = await loadPicture(SAMPLE, 400)
    const make = () => {
      const i = inspectPicture(p, DEFAULTS)
      const weak = weakPairs(i, DEFAULT_LIMITS)
      return { i, weak, files: [edgesSvg(i, weak, 'a & b'), pairsCsv(i, weak, DEFAULT_LIMITS), reportJson(i, weak, DEFAULT_LIMITS, DEFAULTS, 'x'), reportHtml(i, weak, DEFAULT_LIMITS, '<x>', { annotated: '', gray: '' })] }
    }
    const { weak, files } = make()
    expect(make().files).toEqual(files)
    expect(weak.length).toBeGreaterThan(5)
    expect(files[1].trim().split('\n')).toHaveLength(weak.length + 1)
    expect(files[0].match(/id="weak-/g)).toHaveLength(weak.length)
    expect(JSON.parse(files[2]).weakPairs).toHaveLength(weak.length)
    expect(files[3]).toContain('&lt;x&gt;')
    expect(files[3]).toContain('not an accessibility check')
    expect(files.join()).not.toMatch(/NaN|Infinity|undefined/)
    for (const w of weak) {
      expect(w.anchor.x >= 0 && w.anchor.x <= p.width && w.anchor.y >= 0 && w.anchor.y <= p.height).toBe(true)
      expect(w.minContrast).toBeLessThan(1.5)
    }
  })
})
