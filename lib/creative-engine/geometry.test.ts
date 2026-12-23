import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { analyzeBoundaries } from './boundaries'
import { absorbSmallRegions, cleanupLabels } from './cleanup'
import { arcPolylineLength, CONTOUR_PROFILES, extractLabelGeometry, slotLoopsToSvgPath, unionLoops } from './contours'
import { comparePictures } from './compare'
import { formatLength, toMm } from './physical'
import { findCrossings, flattenLoops, signedArea } from './polygon'
import { seededRandom } from '../paint/plan/rng'
import { connectedRegions } from './regions'
import { escapeXml, markCenters, registrationMarks, svgDocument } from './svg'
import { homographyFromQuads, IDENTITY, invert, isConvexQuad, multiply, similarity, transformPoint, warp, type Quad } from './transform'
import { NO_LABEL, type PixelBuffer } from './types'

/** Fills a path with librsvg, not our own code, and reads the samples back. */
async function rasterize(d: string, width: number, height: number, scale = 4): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * scale}" height="${height * scale}"><rect width="${width}" height="${height}" fill="#000"/><path d="${d}" fill="#fff" fill-rule="evenodd" shape-rendering="crispEdges"/></svg>`
  const { data, info } = await sharp(Buffer.from(svg)).greyscale().raw().toBuffer({ resolveWithObject: true })
  return Uint8Array.from({ length: info.width * info.height }, (_, i) => (data[i * info.channels] >= 128 ? 1 : 0))
}

type Shape = (x: number, y: number) => number
const map = (w: number, h: number, shape: Shape) => Uint8Array.from({ length: w * h }, (_, i) => shape((i % w) + 0.5, Math.floor(i / w) + 0.5))
const N = 48
const ring = (x: number, y: number, r: number) => Math.hypot(x - N / 2, y - N / 2) < r

/** Tonal levels 0..top; NO_LABEL is nothing. */
const shapes: Record<string, Shape> = {
  square: (x, y) => (x > 10 && x < 38 && y > 10 && y < 38 ? 1 : 0),
  'nested squares': (x, y) => (Math.max(Math.abs(x - 24), Math.abs(y - 24)) < 8 ? 2 : Math.max(Math.abs(x - 24), Math.abs(y - 24)) < 16 ? 1 : 0),
  circle: (x, y) => Number(ring(x, y, 18)),
  donut: (x, y) => Number(ring(x, y, 20) && !ring(x, y, 9)),
  'three holes': (x, y) => Number(x > 4 && x < 44 && y > 4 && y < 44 && !(y > 20 && y < 28 && (x % 14) > 6)),
  'separate islands': (x, y) => Number(Math.hypot(x - 12, y - 12) < 7 || Math.hypot(x - 36, y - 34) < 9),
  'touching corners': (x, y) => Number((x < 24 && y < 24) || (x > 24 && y > 24)),
  'one-pixel bridge': (x, y) => Number(x < 16 || x > 32 || (y > 24 && y < 25)),
  'narrow channel': (x, y) => Number(!(y > 24 && y < 25)),
  'transparent border': (x, y) => (ring(x, y, 20) ? Number(ring(x, y, 10)) : NO_LABEL),
  checkerboard: (x, y) => (Math.floor(x) + Math.floor(y)) % 2,
  steps: (x) => Math.floor(x / 12),
  noise: (() => {
    const rand = seededRandom(5)
    const v = Uint8Array.from({ length: N * N }, () => Math.floor(rand() * 5))
    return (x: number, y: number) => v[Math.floor(y) * N + Math.floor(x)]
  })(),
}

describe('outlines of nested levels', () => {
  for (const [name, shape] of Object.entries(shapes)) for (const detail of ['crisp', 'painterly', 'broad'] as const) {
    it(`${name}, ${detail}: finite, closed, nested, and where the pixels are`, async () => {
      const labels = map(N, N, shape)
      const top = Math.max(...labels.filter((v) => v !== NO_LABEL))
      const geometry = extractLabelGeometry(labels, N, N, top + 1, CONTOUR_PROFILES[detail])
      let below: Uint8Array | null = null
      for (let level = 0; level <= top; level++) {
        const loops = unionLoops(geometry, (s) => s >= level)
        const d = slotLoopsToSvgPath(loops, geometry.arcs, { decimals: 3 })
        expect(d).not.toMatch(/NaN|Infinity|e-/)
        expect(d.split('M').length).toBe(d.split('Z').length)
        for (const loop of loops) {
          // Every loop ends where it began.
          const ends = loop.arcs.map(({ arcIndex, forward }) => {
            const arc = geometry.arcs[arcIndex]
            return forward ? [arc.startVertex, arc.endVertex] : [arc.endVertex, arc.startVertex]
          })
          ends.forEach(([, end], i) => expect(end).toBe(ends[(i + 1) % ends.length][0]))
        }
        const fill = await rasterize(d, N, N)
        let wrong = 0
        for (let i = 0; i < fill.length; i++) {
          const x = Math.floor((i % (N * 4)) / 4)
          const y = Math.floor(i / (N * 4) / 4)
          const v = labels[y * N + x]
          if (fill[i] !== Number(v !== NO_LABEL && v >= level)) wrong++
          if (below && fill[i]) expect(below[i]).toBe(1)
        }
        // Area on the wrong side per pixel of outline: the average distance the curve strays.
        const outline = loops.reduce((sum, l) => sum + l.arcs.reduce((n, a) => n + arcPolylineLength(geometry.arcs[a.arcIndex].points, geometry.arcs[a.arcIndex].isClosed), 0), 0)
        if (outline) expect(wrong / 16 / outline).toBeLessThan(0.25)
        else expect(wrong).toBe(0)
        below = fill
      }
      expect(findCrossings(geometry)).toEqual([])
    })
  }

  it('uses every slot as its own union, and nothing for an empty one', () => {
    const labels = map(N, N, shapes.steps)
    const geometry = extractLabelGeometry(labels, N, N, 6)
    for (let s = 0; s < 4; s++) expect(unionLoops(geometry, (v) => v === s)).toEqual(geometry.slotLoops[s])
    expect(unionLoops(geometry, (v) => v === 5)).toEqual([])
    expect(unionLoops(geometry, () => false)).toEqual([])
  })

  it('draws holes the other way round', () => {
    const geometry = extractLabelGeometry(map(N, N, shapes.donut), N, N, 2)
    const areas = flattenLoops(unionLoops(geometry, (s) => s === 1), geometry.arcs).map(signedArea).sort((a, b) => a - b)
    expect(areas).toHaveLength(2)
    expect(areas[0]).toBeLessThan(0)
    expect(areas[0]).toBeCloseTo(-Math.PI * 81, -1)
    expect(areas[1]).toBeCloseTo(Math.PI * 400, -2)
  })

  it('finds outlines that cross each other or themselves, but not ones that only meet', () => {
    const geometry = extractLabelGeometry(map(N, N, shapes.donut), N, N, 2)
    expect(findCrossings(geometry)).toEqual([])
    const closed = geometry.arcs.findIndex((a) => a.isClosed)
    const shifted = { ...geometry, arcs: [...geometry.arcs, { ...geometry.arcs[closed], points: geometry.arcs[closed].points.map((v, i) => (i % 2 ? v + 1.7 : v + 5.3)) }] }
    expect(findCrossings(shifted).length).toBeGreaterThanOrEqual(2)
    const eight = { ...geometry.arcs[closed], isClosed: false, points: Float32Array.from([4, 4, 20, 20, 20, 4, 4, 20]) }
    expect(findCrossings({ ...geometry, arcs: [eight] })).toHaveLength(1)
  })

  it('scales a path into physical units', () => {
    const geometry = extractLabelGeometry(map(4, 4, () => 0), 4, 4, 1)
    expect(slotLoopsToSvgPath(geometry.slotLoops[0], geometry.arcs, { scaleX: 25, scaleY: 25, offsetX: 10, offsetY: 10, decimals: 3 }))
      .toBe('M10 10L110 10L110 110L10 110L10 10Z')
  })
})

describe('cleanup', () => {
  const palette = [0, 0.5, 1].map((L) => ({ oklab: { L, a: 0, b: 0 } }))
  it('absorbs small regions, says how much it changed, and leaves islands in transparency', () => {
    const labels = map(20, 20, (x) => (x > 15 ? NO_LABEL : 0))
    labels[5 * 20 + 5] = 1
    labels[8 * 20 + 8] = labels[8 * 20 + 9] = 2
    labels[18 * 20 + 18] = 1
    const rgba = new Uint8ClampedArray(1600).fill(128)
    const before = labels.slice()
    expect(cleanupLabels(labels, rgba, 20, 20, palette)).not.toBe(labels)
    expect(labels).toEqual(before)
    expect(absorbSmallRegions(labels, rgba, 20, 20, palette, { minArea: 2 })).toEqual({ regions: 1, pixels: 1 })
    expect(absorbSmallRegions(labels, rgba, 20, 20, palette, { minArea: 3 })).toEqual({ regions: 1, pixels: 2 })
    expect(labels[18 * 20 + 18]).toBe(1)
    expect(new Set(labels)).toEqual(new Set([0, 1, NO_LABEL]))
  })
})

const flat = (w: number, h: number, paint: (x: number, y: number) => readonly number[]): PixelBuffer => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a = 255] = paint(x, y)
    data.set([r, g, b, a], (y * w + x) * 4)
  }
  return { width: w, height: h, data }
}
const textured = (w: number, h: number) => flat(w, h, (x, y) => [128 + 90 * Math.sin(x / 9), 128 + 90 * Math.cos(y / 7), 128 + 60 * Math.sin((x + y) / 13)])

describe('transforms', () => {
  it('maps corners to corners and back', () => {
    const from: Quad = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 150 }, { x: 0, y: 150 }]
    const to: Quad = [{ x: 12, y: 8 }, { x: 190, y: -5 }, { x: 214, y: 160 }, { x: -9, y: 141 }]
    const h = homographyFromQuads(from, to)!
    from.forEach((p, i) => {
      const q = transformPoint(h, p.x, p.y)
      expect(q.x).toBeCloseTo(to[i].x, 8)
      expect(q.y).toBeCloseTo(to[i].y, 8)
    })
    const back = multiply(invert(h)!, h).map((v, _, m) => v / m[8])
    back.forEach((v, i) => expect(v).toBeCloseTo(IDENTITY[i], 8))
  })

  it('refuses crossed, folded and collapsed corners', () => {
    const ok: Quad = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
    const crossed: Quad = [ok[0], ok[2], ok[1], ok[3]]
    const line: Quad = [ok[0], { x: 5, y: 0 }, ok[1], ok[3]]
    expect(isConvexQuad(ok)).toBe(true)
    for (const bad of [crossed, line, [ok[0], ok[0], ok[0], ok[0]] as Quad]) {
      expect(isConvexQuad(bad)).toBe(false)
      expect(homographyFromQuads(ok, bad)).toBeNull()
    }
    expect(() => warp(flat(4, 4, () => [0, 0, 0]), [1, 0, 0, 0, 0, 0, 0, 0, 1], 4, 4)).toThrow(RangeError)
  })

  it('returns the very same pixels for no move, and shifted ones for a whole-pixel move', () => {
    const source = textured(60, 40)
    const same = warp(source, IDENTITY, 60, 40)
    expect(same.picture.data).toEqual(source.data)
    expect(same.valid.every(Boolean)).toBe(true)
    // Transparent parts of the source are no more valid than the border around it.
    const holed = { ...source, data: source.data.slice() }
    holed.data[(5 * 60 + 9) * 4 + 3] = 0
    const gap = warp(holed, IDENTITY, 60, 40)
    expect(gap.valid[5 * 60 + 9]).toBe(0)
    expect(gap.valid.reduce((n, v) => n + v, 0)).toBe(60 * 40 - 1)
    const moved = warp(source, similarity({ dx: 7, dy: -3 }), 60, 40)
    expect([...moved.picture.data.slice((10 * 60 + 20) * 4, (10 * 60 + 20) * 4 + 4)]).toEqual([...source.data.slice((13 * 60 + 13) * 4, (13 * 60 + 13) * 4 + 4)])
    let invalid = 0
    for (const v of moved.valid) if (!v) invalid++
    expect(invalid).toBe(7 * 40 + 53 * 3)
  })

  it('undoes a perspective distortion to within resampling error', () => {
    const source = textured(240, 180)
    const from: Quad = [{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 180 }, { x: 0, y: 180 }]
    const to: Quad = [{ x: 14, y: 10 }, { x: 231, y: 4 }, { x: 236, y: 172 }, { x: 5, y: 176 }]
    const h = homographyFromQuads(from, to)!
    const bent = warp(source, h, 240, 180)
    const straight = warp(bent.picture, invert(h)!, 240, 180)
    const c = comparePictures(source, straight.picture, { mask: straight.valid })
    let worst = 0
    let compared = 0
    c.deltaE.forEach((v) => {
      if (Number.isFinite(v)) {
        worst = Math.max(worst, v)
        compared++
      }
    })
    expect(compared / (240 * 180)).toBeGreaterThan(0.97)
    expect(worst).toBeLessThan(3)
  })
})

describe('comparison', () => {
  it('is zero for the same picture and signed for a brighter one', () => {
    const a = textured(40, 30)
    const same = comparePictures(a, a)
    expect(same.deltaL.every((v) => v === 0) && same.deltaE.every((v) => v === 0)).toBe(true)
    const b = flat(40, 30, () => [100, 100, 100])
    const c = flat(40, 30, () => [140, 140, 140])
    expect(comparePictures(b, c).deltaL[0]).toBeGreaterThan(10)
    expect(comparePictures(c, b).deltaL[0]).toBeCloseTo(-comparePictures(b, c).deltaL[0], 5)
  })

  it('sees a pure hue change that has no lightness difference', () => {
    const red = flat(2, 2, () => [200, 60, 60])
    // Same L*, other hue.
    const c = comparePictures(red, flat(2, 2, () => [60, 121, 60]))
    expect(Math.abs(c.deltaL[0])).toBeLessThan(1.5)
    expect(c.deltaE[0]).toBeGreaterThan(40)
  })

  it('leaves the light ratio undefined where it would be meaningless', () => {
    const gray = flat(1, 1, () => [128, 128, 128])
    expect(comparePictures(gray, flat(1, 1, () => [128, 128, 128])).lightRatio[0]).toBe(0)
    expect(comparePictures(gray, flat(1, 1, () => [176, 176, 176])).lightRatio[0]).toBeCloseTo(1, 1)
    expect(comparePictures(gray, flat(1, 1, () => [255, 200, 200])).lightRatio[0]).toBeNaN()
    expect(comparePictures(flat(1, 1, () => [2, 2, 2]), gray).lightRatio[0]).toBeNaN()
    expect(comparePictures(gray, flat(1, 1, () => [10, 10, 10, 0])).deltaL[0]).toBeNaN()
    expect(() => comparePictures(gray, flat(2, 1, () => [0, 0, 0]))).toThrow(RangeError)
  })
})

describe('contrast at boundaries', () => {
  // Left and right halves carry the same two palette colors but different source colors.
  const w = 80
  const h = 40
  const inBox = (x: number, y: number, x0: number) => x >= x0 && x < x0 + 20 && y >= 10 && y < 30
  const source = flat(w, h, (x, y) => (inBox(x, y, 10) ? [200, 200, 200] : inBox(x, y, 50) ? [120, 120, 120] : [100, 100, 100]))
  const labels = map(w, h, (x, y) => Number(inBox(Math.floor(x), Math.floor(y), 10) || inBox(Math.floor(x), Math.floor(y), 50)))
  const regions = connectedRegions(labels, w, h)
  const result = analyzeBoundaries(source, labels, 2, regions, { threshold: 1.5 })

  it('tells two objects of the same palette color apart', () => {
    expect(regions.count).toBe(3)
    expect(result.pairs).toHaveLength(2)
    const [weak, strong] = result.pairs
    expect(weak.contrast).toBeCloseTo((0.1878 + 0.05) / (0.1274 + 0.05), 2)
    expect(strong.contrast).toBeGreaterThan(3)
    expect([weak.colorA, weak.colorB]).toEqual(['#646464', '#787878'])
    expect(weak.weakLength).toBeCloseTo(weak.length, 6)
    expect(strong.weakLength).toBe(0)
  })

  it('measures length along the outline, once', () => {
    for (const pair of result.pairs) {
      expect(pair.length).toBeGreaterThan(74)
      expect(pair.length).toBeLessThan(80.5)
      expect(pair.segments.reduce((sum, i) => sum + result.segments[i].length, 0)).toBeCloseTo(pair.length, 6)
    }
    const disc = map(N, N, shapes.circle)
    const round = analyzeBoundaries(flat(N, N, () => [9, 9, 9]), disc, 2, connectedRegions(disc, N, N))
    expect(round.pairs[0].length / (2 * Math.PI * 18)).toBeGreaterThan(0.96)
    expect(round.pairs[0].length / (2 * Math.PI * 18)).toBeLessThan(1.06)
    expect(round.pairs[0].contrast).toBe(1)
    expect(arcPolylineLength(Float32Array.from([0, 0, 3, 4]), false)).toBe(5)
  })

  it('gives the same answer walking either way: transposed picture, same numbers', () => {
    const t = flat(h, w, (x, y) => [...source.data.slice((x * w + y) * 4, (x * w + y) * 4 + 3)])
    const tl = map(h, w, (x, y) => labels[Math.floor(x) * w + Math.floor(y)])
    const flipped = analyzeBoundaries(t, tl, 2, connectedRegions(tl, h, w))
    expect(flipped.pairs.map((p) => p.contrast)).toEqual(result.pairs.map((p) => expect.closeTo(p.contrast, 9)))
  })

  it('tells a clean step from an even fade, and says when it cannot look inside', () => {
    const halves = map(80, 40, (x) => (x < 40 ? 0 : 1))
    const sharpness = (value: (x: number) => number, labels = halves, count = 2) => {
      const { segments } = analyzeBoundaries(flat(80, 40, (x) => { const v = Math.round(value(x)); return [v, v, v] }), labels, count, connectedRegions(labels, 80, 40))
      return segments.map((s) => s.sharpness)
    }
    for (const v of sharpness((x) => (x < 40 ? 118 : 128))) expect(v).toBe(1)
    for (const v of sharpness((x) => 60 + x)) { expect(v).toBeGreaterThan(0.4); expect(v).toBeLessThan(0.6) }
    // A step on top of a fade lands in between.
    for (const v of sharpness((x) => (x < 40 ? 60 : 110) + x / 2)) expect(v).toBeGreaterThan(0.8)
    const thin = map(80, 40, (x) => (Math.floor(x) === 40 ? 1 : 0))
    for (const v of sharpness((x) => (x === 40 ? 200 : 20), thin)) expect(v).toBeNaN()
  })

  it('counts no edge against the frame or transparency', () => {
    const island = map(N, N, (x, y) => (ring(x, y, 12) ? 0 : NO_LABEL))
    expect(analyzeBoundaries(flat(N, N, () => [0, 0, 0]), island, 1, connectedRegions(island, N, N)).pairs).toEqual([])
  })
})

describe('physical pages', () => {
  it('writes real sizes, one unit per millimeter, and identical marks on identical pages', () => {
    const page = { widthMm: 120, heightMm: 80.5 }
    const svg = svgDocument(page, 'A & <B>', '')
    expect(svg).toContain('width="120mm" height="80.5mm" viewBox="0 0 120 80.5"')
    expect(svg).toContain('<title>A &amp; &lt;B&gt;</title>')
    expect(registrationMarks(page, 10, { sizeMm: 6, strokeMm: 0.1 })).toBe(registrationMarks({ ...page }, 10, { sizeMm: 6, strokeMm: 0.1 }))
    expect(markCenters(page, 10)).toEqual([{ x: 5, y: 5 }, { x: 115, y: 5 }, { x: 115, y: 75.5 }, { x: 5, y: 75.5 }])
    expect(escapeXml(`"'`)).toBe('&quot;&#39;')
    expect(toMm(2, 'in')).toBe(50.8)
    expect(formatLength(120, 'in')).toBe('4.724 in')
    expect(formatLength(12.5, 'mm')).toBe('12.5 mm')
  })
})
