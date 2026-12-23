import { describe, expect, it } from 'vitest'
import type { PixelBuffer } from '../../../lib/creative-engine/types'
import { gray, loadPicture, picture, SAMPLE } from '../../shared/testing'
import { similarity, warp } from '../../../lib/creative-engine/transform'
import { compareFrames, DEFAULT_TOLERANCES as T, measure, NO_MOVE, parseSetup, placedCorners, refineAlignment, setupJson, type Alignment } from './continuity'
import { headline, regionsCsv, reportHtml } from './exports'
import { paintOverlay } from './overlay'

const shade = (p: PixelBuffer, add: number, inside: (x: number, y: number) => boolean = () => true): PixelBuffer => ({ ...p, data: p.data.map((v, i) => (i % 4 === 3 || !inside((i >> 2) % p.width, Math.floor((i >> 2) / p.width)) ? v : v + add)) })
const scene = picture(120, 80, (x, y) => gray(60 + ((x * 7 + y * 3) % 90)))

describe('comparing frames', () => {
  it('finds nothing between a frame and itself', () => {
    const s = measure(scene, compareFrames(scene, scene, NO_MOVE), T)
    expect(s).toMatchObject({ validShare: 1, meanDeltaL: 0, meanDeltaE: 0, lightRatio: 0, overLightness: 0, overColor: 0 })
    expect(headline(s)).toBe('Overall brightness matches.')
  })

  it('gets the direction right, and measures a region apart from the frame', () => {
    const lighter = compareFrames(scene, shade(scene, 25, (x) => x < 60), NO_MOVE)
    const left = measure(scene, lighter, T, { x: 0, y: 0, width: 0.5, height: 1 })
    const right = measure(scene, lighter, T, { x: 0.5, y: 0, width: 0.5, height: 1 })
    expect(left.meanDeltaL).toBeGreaterThan(8)
    expect(left.lightnessB - left.lightnessA).toBeCloseTo(left.meanDeltaL, 3)
    expect(left.overLightness).toBe(1)
    expect(right.meanDeltaL).toBe(0)
    expect(headline(measure(scene, compareFrames(scene, shade(scene, -25), NO_MOVE), T))).toMatch(/darker overall/)
  })

  it('sees a change of color that leaves brightness alone', () => {
    // Two colors of nearly equal luminance.
    const a = picture(20, 20, () => [200, 60, 60])
    const b = picture(20, 20, () => [30, 127, 60])
    const s = measure(a, compareFrames(a, b, NO_MOVE), T)
    expect(Math.abs(s.meanDeltaL)).toBeLessThan(2)
    expect(s.meanDeltaE).toBeGreaterThan(40)
  })

  it('never counts the empty border around a smaller or moved frame', () => {
    const tall = picture(40, 80, (x, y) => gray(60 + (((x + 40) * 7 + y * 3) % 90)))
    const s = measure(scene, compareFrames(scene, tall, NO_MOVE), T)
    expect(s.validShare).toBeCloseTo(40 / 120)
    expect(s.meanDeltaE).toBe(0) // the tall strip is the middle of the scene, exactly
    const gone = measure(scene, compareFrames(scene, scene, { ...NO_MOVE, dx: 1.5 }), T)
    expect(gone.validShare).toBe(0)
    expect(headline(gone)).toBe('The frames do not overlap.')
  })

  it('leaves clipped and near-black pixels out of the light ratio and says how many', () => {
    const a = picture(10, 10, (x) => gray(x < 5 ? 255 : 100))
    const s = measure(a, compareFrames(a, a, NO_MOVE), T)
    expect(s.ratioSkipped).toBe(0.5)
    expect(s.lightRatio).toBe(0)
  })

  it('moves by whole pixels exactly, and shrinks a larger frame without inventing differences', () => {
    const moved = picture(120, 80, (x, y) => (x >= 6 ? gray(60 + (((x - 6) * 7 + y * 3) % 90)) : gray(0)))
    expect(measure(scene, compareFrames(scene, moved, { ...NO_MOVE, dx: -6 / 120 }), T).meanDeltaE).toBe(0)
    const flat = picture(50, 50, () => gray(140))
    const big = compareFrames(flat, picture(400, 400, () => gray(140)), NO_MOVE)
    expect(big.enlarged).toBe(1)
    expect(measure(flat, big, T).meanDeltaE).toBeLessThan(0.3)
    expect(compareFrames(scene, picture(12, 8, () => gray(9)), NO_MOVE).enlarged).toBeCloseTo(10)
  })

  it('follows four corners, and refuses corners that cross', () => {
    const corners = [{ x: 0.1, y: 0 }, { x: 0.9, y: 0.1 }, { x: 1, y: 1 }, { x: 0, y: 0.9 }] as const
    const a: Alignment = { ...NO_MOVE, mode: 'corners', corners }
    placedCorners(scene, { width: 77, height: 33 }, a)!.forEach((p, i) => {
      expect(p.x).toBeCloseTo(corners[i].x)
      expect(p.y).toBeCloseTo(corners[i].y)
    })
    expect(() => compareFrames(scene, scene, { ...a, corners: [corners[0], corners[2], corners[1], corners[3]] })).toThrow(/corners cross/)
  })
})

describe('refining', () => {
  it('recovers a small move, turn and scale on a real picture, even when it is darker', async () => {
    const a = await loadPicture(SAMPLE, 512)
    const taken = shade(warp(a, similarity({ dx: 11, dy: -7, degrees: 1.4, scale: 1.03, center: { x: a.width / 2, y: a.height / 2 } }), a.width, a.height).picture, -20)
    const off = measure(a, compareFrames(a, taken, NO_MOVE), T)
    const { alignment, before, after } = refineAlignment(a, taken, NO_MOVE)
    expect(after).toBeGreaterThan(before)
    expect(after).toBeGreaterThan(0.95)
    expect(alignment.degrees).toBeCloseTo(-1.4, 0)
    expect(alignment.scale).toBeCloseTo(1 / 1.03, 2)
    const on = measure(a, compareFrames(a, taken, alignment), T)
    expect(on.meanDeltaE).toBeLessThan(off.meanDeltaE * 0.75)
    expect(refineAlignment(a, taken, NO_MOVE).alignment).toEqual(alignment)
  })
})

describe('overlays and files', () => {
  const aligned = compareFrames(scene, shade(scene, 30, (x) => x < 60), { ...NO_MOVE, dy: 0.25 })
  it('paints direction in two colors and hatches what was not compared', () => {
    const same = compareFrames(scene, shade(scene, 30, (x) => x < 60), NO_MOVE)
    const o = paintOverlay(scene, same, 'direction', T, 5)
    expect([...o.data.slice(0, 3)]).toEqual([226, 98, 0])
    const right = o.data.slice(100 * 4, 100 * 4 + 3)
    expect(right[0]).toBe(right[2]) // plain gray where nothing changed
    const top = paintOverlay(scene, aligned, 'direction', T, 5).data.slice(0, 120 * 4)
    expect(top.every((v, i) => i % 4 === 3 || v === 150 || v === 225)).toBe(true)
  })
  it('stripes only what is over the limit', () => {
    const small = compareFrames(scene, shade(scene, 2), NO_MOVE)
    const o = paintOverlay(scene, small, 'zebra', { lightness: 3, color: 5 }, 5)
    for (let i = 0; i < o.data.length; i += 4) expect(o.data[i]).toBe(o.data[i + 2])
  })
  it('writes a table that marks unmeasurable regions instead of filling them in', () => {
    const regions = [{ id: 1, name: 'Face, left', x: 0, y: 0.5, width: 0.2, height: 0.2 }, { id: 2, name: 'Sky', x: 0, y: 0, width: 1, height: 0.2 }]
    const rows = regions.map((region) => ({ region, stats: measure(scene, aligned, T, region) }))
    const csv = regionsCsv(rows, T).trim().split('\n')
    expect(csv[1]).toMatch(/^"Face, left",.*,yes,/)
    expect(csv[2]).toMatch(/^Sky,0,0,1,0.2,0,no,,,,,,,,,,$/)
    const html = reportHtml({ reference: '<a>', comparison: 'b', whole: measure(scene, aligned, T), rows, tolerances: T, images: { sideBySide: 'x', annotated: 'y' }, overlay: 'o', working: '1' })
    expect(html).toContain('Not measured: only 0%')
    expect(html).toContain('&lt;a&gt;')
    expect(csv.join() + html).not.toMatch(/NaN|Infinity|undefined/)
  })
  it('reads back its own setups and refuses anything else', () => {
    const setup = { alignment: { ...NO_MOVE, dx: 0.1 }, tolerances: T, regions: [{ id: 1, name: 'Sky', x: 0, y: 0, width: 0.5, height: 0.5 }] }
    expect(parseSetup(setupJson(setup, { note: 'x' }))).toEqual(setup)
    for (const text of ['nope', '{}', setupJson(setup).replace('"formatVersion": 1', '"formatVersion": 2'), setupJson(setup).replace('"dx": 0.1', '"dx": "a"'), setupJson({ ...setup, regions: [{ ...setup.regions[0], x: 7 }] })]) expect(() => parseSetup(text)).toThrow()
  })
})
