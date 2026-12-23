import { describe, expect, it } from 'vitest'
import { valueMap } from '../../../lib/creative-engine/field'
import { NO_LABEL } from '../../../lib/creative-engine/types'
import { gray, loadPicture, picture, renderSvg, SAMPLE, svgSize } from '../../shared/testing'
import { strataFiles } from './exports'
import { buildStrata, DEFAULTS, inspectStrata, stackHeights, type StrataSettings } from './strata'

const info = { pictureName: 'test', fileWidth: 1, fileHeight: 1 }
const plain: StrataSettings = { ...DEFAULTS, smoothing: 0, minAreaMm2: 0, curves: 'crisp', marks: false }
const make = (p: ReturnType<typeof picture>, s: StrataSettings) => {
  const built = buildStrata(p, s)
  const findings = inspectStrata(built, s)
  return { ...built, findings, files: strataFiles(built.model, built.geometry, s, findings, info) }
}
const black = (b: { data: Uint8ClampedArray }, i: number) => b.data[i * 4 + 3] > 127 && b.data[i * 4] < 128

describe('sheets', () => {
  it('cuts a real picture into nested sheets, checked by another SVG renderer', async () => {
    const p = await loadPicture(SAMPLE, 512)
    const s = { ...DEFAULTS, layers: 8, heightMm: (200 * p.height) / p.width, marks: false }
    const { model, files } = make(p, s)
    expect(model.layers).toHaveLength(8)
    const sheets = await Promise.all(model.layers.map((l) => renderSvg(files[`${String(l.number).padStart(2, '0')}-layer.svg`], p.width * 3)))
    for (let l = 1; l < sheets.length; l++) {
      let escapes = 0
      for (let i = 0; i < sheets[l].data.length / 4; i++) if (black(sheets[l], i) && sheets[l - 1].data[i * 4 + 3] === 0) escapes++
      expect(escapes, `sheet ${l + 1} past sheet ${l}`).toBe(0)
    }
    // Stacked back up, the sheets give the tone split they came from.
    let wrong = 0
    for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
      const at = (y * 3 + 1) * sheets[0].width + x * 3 + 1
      const height = sheets.filter((sheet) => black(sheet, at)).length
      if (height !== model.bands[y * p.width + x] + 1) wrong++
    }
    expect(wrong / (p.width * p.height)).toBeLessThan(0.03)
  })

  it('gives every file the same page, in real millimeters, with the same marks', async () => {
    const p = picture(60, 40, (x) => gray(x * 4))
    const s = { ...DEFAULTS, layers: 4, widthMm: 150, heightMm: 100, marginMm: 10 }
    const { files } = make(p, s)
    const svgs = Object.entries(files).filter(([n]) => n.endsWith('.svg'))
    expect(svgs.map(([n]) => n)).toEqual(['00-backing.svg', '01-layer.svg', '02-layer.svg', '03-layer.svg', '04-layer.svg', 'composite.svg'])
    const marks = svgs.map(([, svg]) => /<(?:g|path)[^>]*id="registration[\s\S]*?(?:<\/g>|\/>)/.exec(svg)?.[0])
    expect(marks[0]).toBeTruthy()
    for (const [i, [, svg]] of svgs.entries()) {
      expect(svgSize(svg)).toEqual([170, 120])
      expect(svg).toContain('viewBox="0 0 170 120"')
      expect(marks[i]).toBe(marks[0])
    }
    // The base sheet covers exactly the artwork rectangle.
    const base = await renderSvg(make(p, { ...s, marks: false }).files['01-layer.svg'], 300)
    expect(base.data.filter((v, i) => i % 4 === 3 && v < 250).length).toBe(0)
  })

  it('makes no material where the picture is transparent', async () => {
    const p = picture(80, 80, (x, y) => ((x - 40) ** 2 + (y - 40) ** 2 < 900 ? gray(x * 3) : [255, 0, 0, 0]))
    const { model, files } = make(p, { ...plain, layers: 4, widthMm: 80, heightMm: 80 })
    expect(model.coversRectangle).toBe(false)
    expect(model.bands[0]).toBe(NO_LABEL)
    const base = await renderSvg(files['01-layer.svg'], 80)
    for (const i of [0, 79, 80 * 79, 6399]) expect(base.data[i * 4 + 3]).toBe(0)
    const empty = make(picture(20, 20, () => [9, 9, 9, 0]), plain)
    expect(empty.model.layers.every((l) => l.areaPx === 0 && l.path === '')).toBe(true)
    expect(empty.files['01-layer.svg']).toContain('This sheet is empty')
  })

  it('is honest about a picture with too few tones, and about sheets that repeat', () => {
    const flat = make(picture(20, 20, () => gray(120)), { ...plain, layers: 6 })
    expect(flat.model.layers).toHaveLength(1)
    expect(flat.findings.map((f) => f.kind)).toContain('fewer')
    const two = make(picture(40, 20, (x) => gray(x < 20 ? 0 : 255)), { ...plain, layers: 5, method: 'even' })
    expect(two.model.layers).toHaveLength(5)
    expect(two.findings.filter((f) => f.kind === 'repeat')).toHaveLength(3)
  })

  it('puts dark tones on top when asked, and grays always show the picture’s own values', () => {
    const p = picture(40, 20, (x) => gray(x < 20 ? 30 : 220))
    for (const [top, first, last] of [['light', '#1e1e1e', '#dcdcdc'], ['dark', '#dcdcdc', '#1e1e1e']] as const) {
      const { layers } = buildStrata(p, { ...plain, layers: 2, top }).model
      expect(layers.map((l) => l.color.toLowerCase())).toEqual([first, last])
      expect(layers[1].from).toBeLessThanOrEqual(layers[1].to)
      const v = valueMap(p.data, 40, 20)[top === 'light' ? 39 : 0]
      expect(v).toBeGreaterThanOrEqual(layers[1].from - 1e-6)
      expect(v).toBeLessThanOrEqual(layers[1].to + 1e-6)
    }
  })

  it('writes the same bytes every time, with no dates', async () => {
    const p = await loadPicture(SAMPLE, 200)
    const a = make(p, DEFAULTS).files
    expect(make(p, DEFAULTS).files).toEqual(a)
    expect(JSON.stringify(a)).not.toMatch(/20\d\d-\d\d-\d\dT|NaN|Infinity/)
  })

  it('merges specks only when asked, and counts what it moved', () => {
    const p = picture(60, 60, (x, y) => gray(x === 30 && y === 30 ? 255 : 0))
    expect(make(p, { ...plain, layers: 2 }).model.layers[1].areaPx).toBe(1)
    const merged = make(p, { ...plain, layers: 2, widthMm: 60, heightMm: 60, minAreaMm2: 4 }).model
    expect(merged.layers[1].areaPx).toBe(0)
    expect(merged.cleanup).toEqual({ regions: 1, pixels: 1 })
    expect(merged.cleaned![30 * 60 + 30]).toBe(1)
  })

  it('stacks thickness and spacing separately', () => {
    const s = { ...DEFAULTS, thicknessMm: 3, spacingMm: 2 }
    expect(stackHeights(s, 2)).toEqual({ layers: [{ bottom: 5, top: 8 }, { bottom: 10, top: 13 }], total: 13 })
    expect(stackHeights({ ...s, backing: false }, 2).total).toBe(8)
  })

  it('refuses sizes that make no sense', () => {
    const p = picture(4, 4, () => gray(0))
    for (const bad of [{ layers: 1 }, { widthMm: 0 }, { thicknessMm: Number.NaN }, { minFeatureMm: 0 }, { spacingMm: -1 }, { marginMm: -5 }, { smoothing: Number.NaN }]) expect(() => buildStrata(p, { ...DEFAULTS, ...bad })).toThrow(RangeError)
  })
})

describe('checks before cutting', () => {
  // 1 px = 1 mm. Two 30 px squares joined by a 3 px bridge, a 2 px hole in the left one, a loose 3 px square.
  const p = picture(100, 50, (x, y) => {
    const inside = (x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1
    if (inside(15, 15, 17, 17)) return gray(0)
    return gray(inside(5, 5, 35, 35) || inside(45, 5, 75, 35) || inside(35, 18, 45, 21) || inside(90, 40, 93, 43) ? 255 : 0)
  })
  const s = { ...plain, layers: 2, widthMm: 100, heightMm: 50, minFeatureMm: 5 }
  const { findings } = make(p, s)
  const of = (kind: string) => findings.filter((f) => f.kind === kind)

  it('finds the loose piece, the bridge and the small hole, and says where', () => {
    expect(of('loose')[0]).toMatchObject({ layer: 2, spots: [[90, 40, 3, 3]] })
    expect(of('small-piece')).toHaveLength(1)
    expect(of('small-hole')[0]).toMatchObject({ layer: 2, spots: [[15, 15, 2, 2]] })
    expect(of('thin')[0].detail).toContain('holds two larger areas together')
    expect(of('thin')[0].spots.some(([x, y, w]) => x >= 30 && x + w <= 50 && y >= 14)).toBe(true)
  })

  it('says so when narrow parts are too small to measure, instead of passing them', () => {
    const fine = make(p, { ...s, minFeatureMm: 1 }).findings
    expect(fine.some((f) => f.kind === 'unmeasured' && f.severity === 'warn')).toBe(true)
    expect(fine.some((f) => f.kind === 'thin')).toBe(false)
  })

  it('finds nothing wrong with a plain large square', () => {
    const ok = make(picture(60, 60, (x, y) => gray(x > 14 && x < 45 && y > 14 && y < 45 ? 255 : 0)), { ...s, widthMm: 60, heightMm: 60 })
    expect(ok.findings).toEqual([])
  })

  it('carries the warnings and the caveat into the assembly notes', () => {
    const { files } = make(p, { ...s, marks: true, guides: true })
    const notes = JSON.parse(files['assembly.json'])
    expect(notes.checks.length).toBe(findings.length)
    expect(notes.note).toContain('not real depth')
    expect(notes.sheets.map((x: { file: string }) => x.file)).toEqual(['00-backing.svg', '01-layer.svg', '02-layer.svg'])
    expect(files['01-layer.svg']).toContain('id="placement-guide"')
    expect(files['02-layer.svg']).not.toContain('placement-guide')
    expect(files['assembly-reference.html']).toContain('Check before cutting')
  })
})
