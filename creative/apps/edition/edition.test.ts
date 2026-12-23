import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { NO_LABEL } from '../../../lib/creative-engine/types'
import { parseColorList } from '../../shared/colorList'
import { setPngDensity } from '../../shared/png'
import { gray, loadPicture, picture, renderSvg, SAMPLE, svgSize, type Rgba } from '../../shared/testing'
import { buildEdition, DEFAULTS, hardenPlates, type EditionSettings } from './edition'
import { editionFiles, plateFile } from './exports'

const info = { pictureName: 'test', fileWidth: 1, fileHeight: 1 }
const plain: EditionSettings = { ...DEFAULTS, detail: 'crisp', minAreaMm2: 0, marks: false }
const make = (p: ReturnType<typeof picture>, s: EditionSettings) => {
  const { model, geometry } = buildEdition(p, s)
  return { model, files: editionFiles(model, geometry, s, info) }
}

describe('separations', () => {
  it('gives every visible pixel one ink or bare paper, and the plates add back up to it', async () => {
    const p = await loadPicture(SAMPLE, 400)
    const s = { ...DEFAULTS, inkCount: 5, heightMm: (200 * p.height) / p.width, marks: false }
    const { model, files } = make(p, s)
    expect(model.plates).toHaveLength(5)
    expect(model.labels.every((l) => l <= 5)).toBe(true)
    expect(model.plates.reduce((sum, x) => sum + x.areaPx, model.paperPx)).toBe(p.width * p.height)

    const k = 3
    const plates = await Promise.all(model.plates.map((x) => renderSvg(files[plateFile(x, 'svg')], p.width * k)))
    let overlap = 0
    let wrong = 0
    for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
      const at = ((y * k + 1) * plates[0].width + x * k + 1) * 4
      const on = plates.flatMap((b, i) => (b.data[at + 3] > 127 ? [i + 1] : []))
      if (on.length > 1) overlap++
      if ((on[0] ?? 0) !== model.labels[y * p.width + x]) wrong++
    }
    expect(overlap).toBe(0)
    expect(wrong / model.labels.length).toBeLessThan(0.03)
  })

  it('uses locked inks exactly as given and never drops one', () => {
    const p = picture(60, 60, (x, y) => [x * 4, y * 4, 90])
    const locked = [{ hex: '#ff48b0', name: 'Fluorescent pink' }, { hex: '#123456', name: 'Mine' }]
    for (const inkCount of [2, 4, 6]) {
      const { plates } = make(p, { ...plain, inkCount, locked }).model
      expect(plates.filter((x) => x.locked).map((x) => [x.hex, x.name]).sort()).toEqual([['#123456', 'Mine'], ['#FF48B0', 'Fluorescent pink']])
      expect(plates.length).toBeLessThanOrEqual(inkCount)
    }
  })

  it('picks only from a given list, with no built-in color catalog', () => {
    const shelf = [{ hex: '#0078BF', name: 'Blue' }, { hex: '#FFE800', name: 'Yellow' }, { hex: '#00A95C', name: 'Green' }]
    const { plates } = make(picture(40, 40, (x) => (x < 20 ? [20, 100, 180] : [240, 220, 30])), { ...plain, inkCount: 2, shelf }).model
    expect(plates.map((x) => x.name).sort()).toEqual(['Blue', 'Yellow'])
  })

  it('treats paper, transparency and background as three different things', () => {
    // Transparent left strip, white field, red square with a white window.
    const p = picture(60, 40, (x, y): Rgba => {
      if (x < 5) return [0, 0, 0, 0]
      const square = x >= 20 && x < 50 && y >= 10 && y < 30
      const window = x >= 30 && x < 36 && y >= 16 && y < 22
      return square && !window ? [200, 20, 20] : gray(255)
    })
    const base = { ...plain, inkCount: 2 }
    const bare = make(p, base).model
    expect(bare.labels[0]).toBe(NO_LABEL)
    expect(bare.plates.map((x) => x.hex)).toEqual(['#C81414'])
    expect(bare.labels[30 * 60 + 10]).toBe(0)

    const inked = make(p, { ...base, paperShows: false }).model
    expect(inked.paperPx).toBe(0)
    expect(inked.plates.map((x) => x.hex)).toEqual(['#C81414', '#FFFFFF'])

    const cut = make(p, { ...base, paperShows: false, dropBackground: true }).model
    expect(cut.backgroundPx).toBe(55 * 40 - 600)
    expect(cut.labels[20 * 60 + 10]).toBe(0)
    expect(cut.labels[18 * 60 + 32]).toBe(2) // the window is not joined to the edge
  })

  it('gives every plate the same page and marks, in plain black', () => {
    const p = picture(50, 50, (x, y) => [x * 5, y * 5, 0])
    const { model, files } = make(p, { ...DEFAULTS, inkCount: 3, widthMm: 100, heightMm: 100, marginMm: 10 })
    const plates = model.plates.map((x) => files[plateFile(x, 'svg')])
    const marks = plates.map((svg) => /<path id="registration"[^>]+>/.exec(svg)![0])
    for (const [i, svg] of plates.entries()) {
      expect(svgSize(svg)).toEqual([120, 120])
      expect(marks[i]).toBe(marks[0])
      expect(new Set(svg.match(/(?:fill|stroke)="#[0-9A-Fa-f]{6}"/g)!.map((m) => m.slice(-8)))).toEqual(new Set(['#000000"']))
    }
  })

  it('writes the same files every time and says what it does not do', () => {
    const p = picture(80, 60, (x, y) => [x * 3, y * 4, (x * y) % 256])
    const a = make(p, DEFAULTS).files
    expect(make(p, DEFAULTS).files).toEqual(a)
    expect(JSON.stringify(a)).not.toMatch(/NaN|Infinity/)
    expect(JSON.parse(a['separations.json']).note).toContain('no trap')
  })

  it('escapes names typed by the user', () => {
    const { files } = make(picture(20, 20, () => [200, 0, 0]), { ...DEFAULTS, inkCount: 1, locked: [{ hex: '#C80000', name: '<script>"&' }] })
    expect(Object.values(files).filter((f) => f.startsWith('<')).join('')).not.toContain('<script>')
  })

  it('refuses settings it cannot honor', () => {
    const p = picture(4, 4, () => gray(9))
    const ink = { hex: '#111111', name: '' }
    for (const bad of [{ inkCount: 0 }, { paper: 'blue' }, { locked: [ink, ink] }, { inkCount: 1, locked: [ink, { hex: '#222222', name: '' }] }, { shelf: [] }, { shelf: [{ hex: 'not-hex', name: 'Bad' }] }]) {
      expect(() => buildEdition(p, { ...plain, ...bad })).toThrow(RangeError)
    }
  })
})

describe('parts', () => {
  it('reads an ink list in the forms people write', () => {
    expect(parseColorList('Fluorescent pink #FF48B0\n#0078bf, Blue\n\nFFE800 yellow\nFacade #abc\nno color here\n#0078BF again')).toEqual({
      colors: [{ hex: '#FF48B0', name: 'Fluorescent pink' }, { hex: '#0078BF', name: 'Blue' }, { hex: '#FFE800', name: 'yellow' }, { hex: '#AABBCC', name: 'Facade' }],
      bad: ['no color here'],
    })
  })

  it('hardens soft plate edges with no overlap and no gap', () => {
    // Solid 1; half and half; three ways; mostly paper; nothing.
    const a = Uint8Array.from([255, 128, 85, 60, 0])
    const b = Uint8Array.from([0, 127, 86, 0, 0])
    const c = Uint8Array.from([0, 0, 84, 0, 0])
    expect([...hardenPlates([a, b, c])]).toEqual([1, 1, 2, 0, 0])
  })

  it('writes a density other programs read', async () => {
    const png = await sharp({ create: { width: 30, height: 10, channels: 4, background: '#000' } }).png().toBuffer()
    const meta = await sharp(setPngDensity(new Uint8Array(png), 300)).metadata()
    expect(meta).toMatchObject({ width: 30, height: 10, density: 300 })
  })
})
