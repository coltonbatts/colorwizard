import { describe, expect, it } from 'vitest'
import { buildHistogram } from '../../../lib/creative-engine/histogram'
import { gray, loadPicture, picture, SAMPLE, type Rgba } from '../../shared/testing'
import { analyzeSet, choosePalette, DEFAULTS, layoutSheet, pullOnOthers, shareOfSay, type DirectorSettings, type PictureInput } from './director'
import { paletteCss, paletteJson, paletteSvg, reportCsv } from './exports'

const input = (id: number, w: number, h: number, paint: (x: number, y: number) => Rgba): PictureInput => ({ id, area: w * h, histogram: buildHistogram(picture(w, h, paint).data) })
const RED: Rgba = [200, 30, 30]
const BLUE: Rgba = [30, 60, 200]
const GREEN: Rgba = [30, 160, 60]
const set = (s: Partial<DirectorSettings>): DirectorSettings => ({ ...DEFAULTS, ...s })

describe('weighting', () => {
  const big = input(1, 100, 100, () => RED)
  const small = input(2, 10, 10, () => BLUE)
  it('lets a small picture count as much as a large one, unless told otherwise', () => {
    expect(shareOfSay([big, small], set({}))).toEqual([0.5, 0.5])
    expect(shareOfSay([big, small], set({ weighting: 'area' }))[1]).toBeCloseTo(100 / 10100)
    expect(shareOfSay([big, small], set({ weighting: 'manual', weights: { 1: 1, 2: 3 } }))).toEqual([0.25, 0.75])
  })
  it('ignores a picture with nothing visible, and survives a set with nothing at all', () => {
    const empty = input(3, 5, 5, () => [0, 0, 0, 0])
    expect(shareOfSay([big, empty], set({}))).toEqual([1, 0])
    const report = analyzeSet([empty], set({}))
    expect(report.palette).toEqual([])
    expect(report.all.mean).toBe(0)
  })
  it('really changes the palette: the heavier picture wins the only color', () => {
    const one = (weights: Record<number, number>) => choosePalette([big, small], set({ size: 1, weighting: 'manual', weights }))[0].hex
    expect(one({ 1: 5, 2: 1 })).toBe('#C81E1E')
    expect(one({ 1: 1, 2: 5 })).toBe('#1E3CC8')
  })
})

describe('the palette', () => {
  const pictures = [input(1, 20, 20, (x) => (x < 10 ? RED : BLUE)), input(2, 20, 20, (x) => (x < 10 ? GREEN : BLUE))]
  it('keeps locked colors exactly and picks only from a list when given one', () => {
    const shelf = [{ hex: '#c01818', name: 'Brick' }, { hex: '#2040c0', name: 'Navy' }, { hex: '#ffffff', name: 'White' }]
    const report = analyzeSet(pictures, set({ size: 3, shelf, locked: [{ hex: '#123123', name: 'House green' }] }))
    expect(report.palette.map((c) => [c.name, c.locked])).toEqual([['House green', true], ['Navy', false], ['Brick', false]])
    expect(() => analyzeSet(pictures, set({ shelf: [{ hex: 'not-hex', name: 'Bad' }] }))).toThrow(RangeError)
  })
  it('is perfect when there is room for every color, and says what sharing costs when there is not', () => {
    const full = analyzeSet(pictures, set({ size: 3 }))
    expect(full.all.mean).toBe(0)
    const tight = analyzeSet(pictures, set({ size: 2 }))
    expect(tight.own.mean).toBe(0)
    expect(tight.all.mean).toBeGreaterThan(5)
    const lost = tight.pictures.flatMap((p) => p.lost)
    expect(lost.length).toBeGreaterThan(0)
    expect(lost[0].share).toBeCloseTo(0.5)
  })
  it('reports shares that add up', () => {
    const report = analyzeSet(pictures, set({ size: 2 }))
    for (const p of report.pictures) for (const parts of [p.usage, p.lightness, p.chroma]) expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(1)
    expect(report.palette.reduce((a, c) => a + c.usage, 0)).toBeCloseTo(1)
  })
})

describe('pull on the others', () => {
  it('finds the outlier that per-picture error hides', () => {
    // Four pictures of close grays and one flat neon square, sharing three colors.
    const grays = [0, 1, 2, 3].map((k) => input(k, 30, 30, (x, y) => gray(40 + ((x * 5 + y * 3 + k * 10) % 160))))
    const neon = input(9, 8, 8, () => [255, 0, 220])
    const all = [...grays, neon]
    const s = set({ size: 3 })
    const report = analyzeSet(all, s)
    const pull = pullOnOthers(all, s)
    expect(report.pictures[4].shared.mean).toBeLessThan(1) // looks like the best fit of all
    expect(pull[4]).toBeGreaterThan(1) // and costs everyone else the most
    expect(Math.max(...pull)).toBe(pull[4])
  })
  it('is zero for a lone picture', () => expect(pullOnOthers([input(1, 5, 5, () => RED)], set({}))).toEqual([0]))
})

describe('contact sheet', () => {
  it('keeps every picture in order, in proportion, inside the sheet and apart', () => {
    for (const aspects of [[1.5], [0.7, 0.7, 1.5], [10, 0.1, 1, 1, 1], Array.from({ length: 23 }, (_, i) => 0.5 + (i % 5) * 0.4)]) {
      const { cells, height } = layoutSheet(aspects, 1000, 10, 18)
      expect(cells).toHaveLength(aspects.length)
      cells.forEach((c, i) => {
        expect(c.width / c.height).toBeCloseTo(aspects[i])
        expect(c.x + c.width).toBeLessThanOrEqual(1000.001)
        expect(c.y + c.height + 18).toBeLessThanOrEqual(height + 0.001)
        for (const o of cells.slice(0, i)) expect(o.y + o.height <= c.y || o.x + o.width + 9.99 <= c.x).toBe(true)
      })
    }
  })
})

describe('files', () => {
  it('writes the same palette, CSS, SVG and report every time, from a real picture', async () => {
    const p = await loadPicture(SAMPLE, 300)
    const pictures = [{ id: 1, area: 9, histogram: buildHistogram(p.data) }, input(2, 9, 9, () => GREEN)]
    const s = set({ size: 5, locked: [{ hex: '#ff0000', name: '9 Red!' }, { hex: '#fe0000', name: '9 red' }] })
    const names = new Map([[1, '=cmd, "x"'], [2, 'b.png']])
    const write = () => {
      const report = analyzeSet(pictures, s)
      const pull = pullOnOthers(pictures, s)
      return [paletteCss(report), paletteSvg(report, '<t>'), reportCsv(report, names, pull), paletteJson(report, names, pull, s)]
    }
    const [css, svg, csv, json] = write()
    expect(write()).toEqual([css, svg, csv, json])
    expect(css).toMatch(/--color-9-red: #f[ef]0000;/)
    expect(css).toContain('--color-9-red-2:')
    expect(css.match(/^ {2}--[a-z][a-z0-9-]*: #[0-9a-f]{6};$/gm)).toHaveLength(5)
    expect(svg).toContain('&lt;t&gt;')
    const lines = csv.trim().split('\n')
    expect(lines).toHaveLength(4)
    expect(lines[1].startsWith(`"'=cmd, ""x"""`)).toBe(true) // quoted, and not a formula
    expect(JSON.parse(json).palette).toHaveLength(5)
    expect([css, svg, csv, json].join()).not.toMatch(/NaN|Infinity|undefined/)
  })
})
