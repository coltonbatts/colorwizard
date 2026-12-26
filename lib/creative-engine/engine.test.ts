import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { differenceCiede2000, lab65, oklab as culoriOklab, wcagContrast } from 'culori'
import { describe, expect, it } from 'vitest'
import * as threadContours from '../dmc/map/contours'
import { srgb8ToLab65 as threadLab } from '../dmc/map/engine'
import * as threadSmooth from '../dmc/map/smooth'
import { NO_THREAD } from '../dmc/map/types'
import * as planColor from '../paint/plan/color'
import * as planDelta from '../paint/plan/deltaE'
import * as planHistogram from '../paint/plan/histogram'
import * as planLabels from '../paint/plan/labels'
import * as planSelect from '../paint/plan/select'
import * as processStages from '../paint/process/stages'
import * as valueScale from '../valueScale'
import * as cleanup from './cleanup'
import * as color from './color'
import * as contours from './contours'
import { ciede2000 } from './deltaE'
import { distanceInside, distanceToOtherLabels, thinSpots } from './distance'
import { bandsFromThresholds, bandThresholds, blurMasked, valueBands, valueMap } from './field'
import * as field from './field'
import * as histogram from './histogram'
import { selectMedoids } from './medoids'
import { assignPixels, fitPalette, labelError, matchHistogram, mergeHistograms, paintLabels, paletteColor, parseHex } from './palette'
import { seededRandom } from '../paint/plan/rng'
import { downscale, encodeLinear, fitWithin, opaqueMask } from './raster'
import { connectedRegions, countNestedPieces } from './regions'
import { summarize, summarizeWeighted } from './stats'
import { NO_LABEL, type PixelBuffer } from './types'

const picture = (width: number, height: number, paint: (x: number, y: number) => readonly number[]): PixelBuffer => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b, a = 255] = paint(x, y)
    data.set([r, g, b, a], (y * width + x) * 4)
  }
  return { width, height, data }
}

describe('the engine stands alone', () => {
  const files = readdirSync(__dirname).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))

  it('imports nothing outside its own folder', () => {
    for (const file of files) {
      const source = readFileSync(join(__dirname, file), 'utf8')
      const imports = [...source.matchAll(/from '([^']+)'/g)].map((m) => m[1])
      expect(imports.filter((i) => !i.startsWith('./')), file).toEqual([])
    }
  })

  it('touches no browser, storage, clock or random source', () => {
    for (const file of files) {
      const code = readFileSync(join(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      expect(code, file).not.toMatch(/\b(window|document|localStorage|navigator|fetch|HTMLElement|ImageData)\b|Math\.random|Date\.now|new Date/)
    }
  })
})

describe('ColorWizard uses the engine, not a second copy', () => {
  it('re-exports the very same functions from the old paths', () => {
    expect(planColor.srgb8ToOklab).toBe(color.srgb8ToOklab)
    expect(planColor.oklabToHex).toBe(color.oklabToHex)
    expect(planDelta.ciede2000).toBe(ciede2000)
    expect(planHistogram.buildHistogram).toBe(histogram.buildHistogram)
    expect(planHistogram.coarsenHistogram).toBe(histogram.coarsenHistogram)
    expect(planSelect.selectPiles).toBe(selectMedoids)
    expect(planLabels.distanceToOtherPiles).toBe(distanceToOtherLabels)
    expect(processStages.valueMap).toBe(field.valueMap)
    expect(processStages.blur).toBe(field.blur)
    expect(processStages.valueBands).toBe(field.valueBands)
    expect(threadContours.traceArc).toBe(contours.traceArc)
    expect(threadContours.getSlotNeighbors).toBe(contours.getSlotNeighbors)
    expect(threadSmooth.countSlotRegions).toBe(cleanup.countSlotRegions)
    expect(threadLab).toBe(color.srgb8ToLab65)
    expect(valueScale.getPerceptualValue).toBe(color.getPerceptualValue)
    expect(NO_THREAD).toBe(NO_LABEL)
  })
})

describe('color', () => {
  it('agrees with culori for Lab, OKLab, ΔE00 and contrast', () => {
    const diff = differenceCiede2000()
    const rand = seededRandom(11)
    const pick = () => [0, 0, 0].map(() => Math.floor(rand() * 256)) as [number, number, number]
    for (let i = 0; i < 400; i++) {
      const p = pick()
      const q = pick()
      const [hp, hq] = [color.rgbToHex(...p), color.rgbToHex(...q)]
      const lp = color.srgb8ToLab65(...p)
      const lq = color.srgb8ToLab65(...q)
      const ref = lab65(hp)!
      expect(lp[0]).toBeCloseTo(ref.l, 6)
      expect(lp[1]).toBeCloseTo(ref.a, 6)
      expect(lp[2]).toBeCloseTo(ref.b, 6)
      expect(color.srgb8ToOklab(...p)[0]).toBeCloseTo(culoriOklab(hp)!.l, 5)
      expect(ciede2000(...lp, ...lq)).toBeCloseTo(diff(hp, hq), 5)
      expect(color.contrastRatio(color.luminance8(...p), color.luminance8(...q))).toBeCloseTo(wcagContrast(hp, hq), 3)
      expect(color.luminance8(...p)).toBe(color.getRelativeLuminance(...p))
    }
  })

  it('reproduces published CIEDE2000 pairs (Sharma, Wu and Dalal)', () => {
    const pairs: Array<[number[], number[], number]> = [
      [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
      [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
      [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
      [[50, 0, 0], [50, -1, 2], 2.3669],
      [[50, 2.5, 0], [73, 25, -18], 27.1492],
      [[50, 2.5, 0], [58, 24, 15], 19.4535],
      [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
      [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
      [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
    ]
    for (const [a, b, expected] of pairs) expect(ciede2000(a[0], a[1], a[2], b[0], b[1], b[2])).toBeCloseTo(expected, 4)
  })

  it('round trips every gray through linear light, L* and OKLab', () => {
    for (let v = 0; v < 256; v++) {
      expect(encodeLinear(color.SRGB_TO_LINEAR[v])).toBe(v)
      expect(color.value01ToGrayByte(color.getPerceptualValue(v, v, v))).toBe(v)
      expect(color.oklabToSrgb8(...color.srgb8ToOklab(v, v, v))).toEqual([v, v, v])
    }
  })
})

describe('raster', () => {
  it('averages as light, weights by alpha, and never enlarges', () => {
    const checker = picture(8, 8, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0]))
    const small = downscale(checker, 4, 4)
    // Half the light of white is code 188, not 128.
    expect([...small.data.slice(0, 4)]).toEqual([188, 188, 188, 255])
    const half = downscale(picture(2, 1, (x) => (x ? [255, 0, 0, 255] : [0, 255, 0, 0])), 1, 1)
    expect([...half.data]).toEqual([255, 0, 0, 128])
    expect(() => downscale(checker, 9, 8)).toThrow(RangeError)
    expect(downscale(checker, 8, 8)).toBe(checker)
    expect(fitWithin(6000, 4000, 1024)).toEqual({ width: 1024, height: 683 })
    expect(fitWithin(100, 50, 1024)).toEqual({ width: 100, height: 50 })
    expect(fitWithin(9000, 2, 512)).toEqual({ width: 512, height: 1 })
  })

  it('keeps a flat picture flat at awkward ratios', () => {
    const flat = downscale(picture(97, 53, () => [13, 120, 201]), 31, 17)
    for (let i = 0; i < flat.data.length; i += 4) expect([...flat.data.slice(i, i + 4)]).toEqual([13, 120, 201, 255])
  })
})

describe('tonal bands', () => {
  const ramp = Float32Array.from({ length: 1000 }, (_, i) => i / 999)

  it('cuts where asked by every method, strictly increasing', () => {
    for (const method of ['natural', 'even', 'area'] as const) for (const count of [2, 5, 12]) {
      const cuts = bandThresholds(ramp, count, method)
      expect(cuts).toHaveLength(count - 1)
      cuts.forEach((c, i) => expect(c).toBeGreaterThan(i ? cuts[i - 1] : 0))
      const bands = bandsFromThresholds(ramp, cuts)
      expect(new Set(bands).size).toBe(count)
      for (let i = 1; i < bands.length; i++) expect(bands[i]).toBeGreaterThanOrEqual(bands[i - 1])
    }
    const area = bandsFromThresholds(ramp, bandThresholds(ramp, 4, 'area'))
    for (let b = 0; b < 4; b++) expect(area.filter((v) => v === b).length).toBeGreaterThan(240)
  })

  it('returns fewer cuts for a flat picture instead of inventing tones', () => {
    const flat = new Float32Array(100).fill(0.5)
    const two = Float32Array.from({ length: 100 }, (_, i) => (i < 30 ? 0.2 : 0.8))
    for (const method of ['natural', 'even', 'area'] as const) expect(bandThresholds(flat, 6, method)).toEqual([])
    expect(bandThresholds(two, 6, 'natural')).toHaveLength(1)
    expect(bandThresholds(two, 6, 'area')).toHaveLength(1)
    expect(bandThresholds(new Float32Array(0), 4, 'natural')).toEqual([])
  })

  it('gives the same bands as valueBands when cut naturally', () => {
    const p = picture(64, 64, (x, y) => [x * 4, y * 4, 90])
    const values = valueMap(p.data, 64, 64)
    const old = valueBands(values, 6)
    expect(bandsFromThresholds(values, bandThresholds(values, 6, 'natural'))).toEqual(old.band)
  })

  it('ignores masked pixels when cutting, blurring and labeling', () => {
    const values = Float32Array.from([0, 0, 0.5, 0.6, 0.9, 1])
    const mask = Uint8Array.from([0, 0, 1, 1, 1, 0])
    const cuts = bandThresholds(values, 2, 'even', mask)
    expect(cuts[0]).toBeCloseTo(0.7)
    expect([...bandsFromThresholds(values, cuts, mask)]).toEqual([NO_LABEL, NO_LABEL, 0, 0, 1, NO_LABEL])
    // A black, transparent surround must not darken the edge of an opaque patch.
    const w = 20
    const field2 = new Float32Array(w * w).fill(0)
    const inside = new Uint8Array(w * w)
    for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) {
      field2[y * w + x] = 0.8
      inside[y * w + x] = 1
    }
    const soft = blurMasked(field2, inside, w, w, 3)
    for (let i = 0; i < soft.length; i++) expect(soft[i]).toBeCloseTo(inside[i] ? 0.8 : 0, 5)
  })
})

describe('regions and distances', () => {
  it('matches exhaustive nearest-outside distances on small masks with both frame rules', () => {
    for (const [w, h] of [[1, 4], [4, 1], [3, 3]]) {
      for (let mask = 0; mask < 2 ** (w * h); mask++) {
        const inside = (i: number) => Boolean(mask & (1 << i))
        for (const open of [false, true]) {
          const expected = Float32Array.from({ length: w * h }, (_, i) => {
            const x = i % w
            const y = Math.floor(i / w)
            let nearest = open ? Math.sqrt(1e9) : Math.min(x + 1, w - x, y + 1, h - y)
            for (let j = 0; j < w * h; j++) {
              if (!inside(j)) nearest = Math.min(nearest, Math.hypot(x - j % w, y - Math.floor(j / w)))
            }
            return nearest
          })
          expect(distanceInside(inside, w, h, open)).toEqual(expected)
        }
      }
    }
  })

  it('numbers connected regions, apart from transparency and corner touches', () => {
    const labels = Uint8Array.from([
      0, 0, 1, 1,
      0, 1, 0, 1,
      NO_LABEL, 1, 1, 1,
    ])
    const four = connectedRegions(labels, 4, 3)
    expect(four.count).toBe(3)
    expect([...four.label]).toEqual([0, 1, 0])
    expect([...four.area]).toEqual([3, 7, 1])
    expect(four.id[8]).toBe(-1)
    expect([...four.bounds.slice(8)]).toEqual([2, 1, 2, 1])
    expect(connectedRegions(labels, 4, 3, 8).count).toBe(2)
  })

  it('counts pieces and holes of nested levels exactly as a per-level search does', () => {
    const rand = seededRandom(3)
    for (const [w, h] of [[30, 20], [17, 17], [1, 9], [12, 1]]) for (let trial = 0; trial < 20; trial++) {
      const labels = Uint8Array.from({ length: w * h }, () => (rand() < 0.1 ? NO_LABEL : Math.floor(rand() * 4)))
      const fast = countNestedPieces(labels, w, h, 5)
      for (let level = 0; level < 5; level++) {
        const on = labels.map((l) => (l !== NO_LABEL && l >= level ? 0 : NO_LABEL))
        const off = on.map((l) => (l === 0 ? NO_LABEL : 0))
        const space = connectedRegions(off, w, h, 8)
        let holes = 0
        for (let r = 0; r < space.count; r++) {
          const [x0, y0, x1, y1] = space.bounds.slice(r * 4, r * 4 + 4)
          if (x0 > 0 && y0 > 0 && x1 < w - 1 && y1 < h - 1) holes++
        }
        expect(fast.pieces[level]).toBe(connectedRegions(on, w, h).count)
        expect(fast.holes[level]).toBe(holes)
      }
    }
  })

  const mask = (rows: string[]) => ({ w: rows[0].length, h: rows.length, at: (i: number) => rows[Math.floor(i / rows[0].length)][i % rows[0].length] === '#' })

  it('finds a bridge between two bodies and measures its width', () => {
    const rows = Array.from({ length: 40 }, (_, y) => Array.from({ length: 70 }, (_, x) => {
      const body = y > 8 && y < 32 && ((x > 4 && x < 26) || (x > 44 && x < 66))
      return body || (y >= 18 && y < 21 && x > 20 && x < 50) ? '#' : '.'
    }).join(''))
    const { w, h, at } = mask(rows)
    const spots = thinSpots(at, w, h, 6)
    expect(spots).toHaveLength(1)
    expect(spots[0].kind).toBe('bridge')
    expect(spots[0].width).toBeCloseTo(3, 0)
    expect(thinSpots(at, w, h, 3)).toHaveLength(0)
  })

  it('does not call square corners or discs thin', () => {
    const square = (i: number) => i % 50 > 5 && i % 50 < 40 && i > 50 * 6 && i < 50 * 42
    const disc = (i: number) => Math.hypot((i % 50) - 25, Math.floor(i / 50) - 25) < 18
    for (const width of [4, 8, 14]) {
      expect(thinSpots(square, 50, 50, width)).toEqual([])
      expect(thinSpots(disc, 50, 50, width)).toEqual([])
    }
  })

  it('reports a hairline standing alone as a piece, and a spur as a tip', () => {
    const lone = thinSpots((i) => i % 60 > 10 && i % 60 < 40 && Math.floor(i / 60) === 12, 60, 30, 5)
    expect(lone.map((s) => s.kind)).toEqual(['piece'])
    const spur = thinSpots((i) => {
      const x = i % 60
      const y = Math.floor(i / 60)
      return (x < 25 && y > 4 && y < 26) || (x < 50 && y >= 14 && y < 16)
    }, 60, 30, 6)
    expect(spur.map((s) => s.kind)).toEqual(['tip'])
  })
})

describe('palettes', () => {
  const flag = picture(40, 30, (x) => (x < 20 ? [200, 30, 40] : x < 36 ? [20, 60, 160] : [240, 240, 235]))

  it('reads hex the way people type it', () => {
    expect(parseHex(' abc ')).toBe('#AABBCC')
    expect(parseHex('#1a2B3c')).toBe('#1A2B3C')
    for (const bad of ['', '#12', '#12345', 'red', '#GGGGGG']) expect(parseHex(bad)).toBeNull()
  })

  it('discovers the flat colors of a picture and stops when there is nothing more to gain', () => {
    const palette = fitPalette(histogram.buildHistogram(flag.data), { size: 8 })
    expect(palette.map((p) => p.hex)).toEqual(['#143CA0', '#C81E28', '#F0F0EB'])
  })

  it('keeps locked colors first and unchanged, and picks only from a given list', () => {
    const hist = histogram.buildHistogram(flag.data)
    const locked = fitPalette(hist, { size: 3, locked: ['#00ff00', '#123456'] })
    expect(locked.slice(0, 2).map((p) => p.hex)).toEqual(['#00FF00', '#123456'])
    expect(locked).toHaveLength(3)
    const list = ['#CC2222', '#2244AA', '#FFFFFF', '#00FFFF', '#884400']
    const chosen = fitPalette(hist, { size: 3, candidates: list })
    expect(chosen.map((p) => p.hex).sort()).toEqual(['#2244AA', '#CC2222', '#FFFFFF'])
    expect(fitPalette(hist, { size: 1, locked: ['#111111', '#222222'] }).map((p) => p.hex)).toEqual(['#111111', '#222222'])
  })

  it('assigns every opaque pixel and nothing else, consistently with the histogram match', () => {
    const p = picture(16, 16, (x, y) => [x * 16, y * 16, 128, x === 0 ? 0 : 255])
    const palette = ['#000080', '#FF0080', '#00FF80', '#FFFF80'].map(paletteColor)
    const labels = assignPixels(p.data, palette)
    for (let i = 0; i < labels.length; i++) expect(labels[i] === NO_LABEL).toBe(i % 16 === 0)
    const hist = histogram.buildHistogram(p.data)
    const match = matchHistogram(hist, palette)
    const error = labelError(p.data, labels, palette)
    const a = summarizeWeighted(match.deltaE, hist.count)
    const b = summarize(error)
    expect(a.mean).toBeCloseTo(b.mean, 4)
    expect(a.p95).toBeCloseTo(b.p95, 4)
    const painted = paintLabels(labels, palette)
    expect(painted[3]).toBe(0)
    expect(assignPixels(painted, palette)).toEqual(labels)
    expect(() => assignPixels(p.data, [])).toThrow(RangeError)
  })

  it('weights pictures as told, whatever their size', () => {
    const big = histogram.buildHistogram(picture(100, 100, () => [255, 0, 0]).data)
    const small = histogram.buildHistogram(picture(2, 2, () => [0, 0, 255]).data)
    const merged = mergeHistograms([big, small], [1, 1])
    expect([...merged.count]).toEqual([1, 1])
    expect(mergeHistograms([big, small], [1, 0]).size).toBe(1)
  })
})

describe('medoids', () => {
  it('never moves a fixed candidate', () => {
    const cost = Float32Array.from([0, 9, 9, 9, 0, 9, 9, 9, 0])
    const input = { n: 3, m: 3, weight: Float64Array.from([0.1, 0.45, 0.45]), cost, budget: 2 }
    expect(selectMedoids(input).chosen.sort()).toEqual([1, 2])
    expect(selectMedoids({ ...input, fixed: [0] }).chosen[0]).toBe(0)
  })
})

describe('summaries', () => {
  it('uses nearest rank, skips what is not a number, and admits to empty selections', () => {
    const s = summarize([4, NaN, 1, 3, 2])
    expect([s.count, s.skipped, s.mean, s.median, s.p95]).toEqual([4, 1, 2.5, 2, 4])
    expect(summarize([1, 2], [0, 0]).mean).toBeNaN()
    expect(opaqueMask([0, 0, 0, 127, 0, 0, 0, 128])).toEqual(Uint8Array.from([0, 1]))
  })
})
