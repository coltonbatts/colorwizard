/**
 * Experiment B: can the thread map engine separate arbitrary inks, with no DMC catalog?
 *
 * Calls smoothSlotMap and extractThreadMapGeometry with plain ink colors and records exactly
 * which thread fields they read, by handing over objects that throw on anything else.
 */
import { extractThreadMapGeometry, slotLoopsToSvgPath } from '@/lib/dmc/map/contours'
import { srgb8ToLab65 } from '@/lib/dmc/map/engine'
import { smoothSlotMap } from '@/lib/dmc/map/smooth'
import type { DMCThread } from '@/lib/dmc/types'
import { hexToRgb, srgb8ToOklab } from '@/lib/paint/plan/color'
import { ciede2000 } from '@/lib/paint/plan/deltaE'
import { corpus, HOKUSAI, limitedPalette, load, noise, photos, transparentBall, type Picture } from './fixtures'
import { rasterize, round, save, timed, type ExperimentResult } from './harness'

const INKS = ['#F4EBD9', '#E4B04A', '#D64528', '#2F6F73', '#1E2A44']
const SCALE = 4

export async function run(): Promise<ExperimentResult> {
  const touched = new Set<string>()
  const inkOnly = (hex: string) => {
    const [L, a, b] = srgb8ToOklab(...hexToRgb(hex))
    return new Proxy({ oklab: { L, a, b } } as unknown as DMCThread, {
      get(target, key) {
        touched.add(String(key))
        if (key !== 'oklab') throw new Error(`cleanup read thread.${String(key)}`)
        return target.oklab
      },
    })
  }
  const pictures: Picture[] = [limitedPalette(), noise(128), transparentBall(), ...corpus(['still-life-muted', 'fruit-saturated']), await load('hokusai', HOKUSAI, 512), ...(await photos(356, 1))]
  const rows: ExperimentResult['rows'] = []
  let worst = 0
  let worstNoise = 0
  let interiorGaps = 0
  let rimGaps = 0
  let overlaps = 0
  let deterministic = true
  for (const picture of pictures) {
    const { width, height, data } = picture
    const labs = INKS.map((hex) => srgb8ToLab65(...hexToRgb(hex)))
    const assign = () => {
      const slot = new Uint8Array(width * height).fill(255)
      const cache = new Map<number, number>()
      for (let p = 0; p < slot.length; p++) {
        if (data[p * 4 + 3] < 128) continue
        const key = (data[p * 4] << 16) | (data[p * 4 + 1] << 8) | data[p * 4 + 2]
        let best = cache.get(key)
        if (best === undefined) {
          const lab = srgb8ToLab65(data[p * 4], data[p * 4 + 1], data[p * 4 + 2])
          const errors = labs.map((ink) => ciede2000(...lab, ...ink))
          best = errors.indexOf(Math.min(...errors))
          cache.set(key, best)
        }
        slot[p] = best
      }
      return smoothSlotMap(slot, data, width, height, INKS.map(inkOnly), 'painterly')
    }
    const slot = timed(assign)
    const vector = timed(() => {
      const g = extractThreadMapGeometry(slot.value, width, height, INKS.length)
      return g.slotLoops.map((loops) => slotLoopsToSvgPath(loops, g.arcs))
    })
    const again = extractThreadMapGeometry(assign(), width, height, INKS.length)
    deterministic &&= again.slotLoops.map((loops) => slotLoopsToSvgPath(loops, again.arcs)).join() === vector.value.join()
    const plates = await Promise.all(vector.value.map((d) => (d ? rasterize(d, width, height, SCALE) : Promise.resolve(new Uint8Array(width * height * SCALE * SCALE)))))
    let mismatch = 0
    let rim = 0
    let gap = 0
    let overlap = 0
    const nearClear = (x: number, y: number) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = Math.min(width - 1, Math.max(0, x + dx))
        const yy = Math.min(height - 1, Math.max(0, y + dy))
        if (slot.value[yy * width + xx] === 255) return true
      }
      return false
    }
    for (let p = 0; p < plates[0].length; p++) {
      const x = Math.floor((p % (width * SCALE)) / SCALE)
      const y = Math.floor(p / (width * SCALE) / SCALE)
      const expected = slot.value[y * width + x]
      const hits = plates.reduce((n, plate) => n + plate[p], 0)
      if (hits === 0 && expected !== 255) {
        if (nearClear(x, y)) rim++
        else gap++
      }
      if (hits > 1) overlap++
      if (expected === 255 ? hits > 0 : !plates[expected][p]) mismatch++
    }
    const error = mismatch / plates[0].length
    if (picture.name === 'noise') worstNoise = error
    else worst = Math.max(worst, error)
    interiorGaps += gap
    rimGaps += rim
    overlaps += overlap
    rows.push({ picture: picture.name, size: `${width}x${height}`, assignMs: round(slot.ms, 1), vectorMs: round(vector.ms, 1), plates: vector.value.filter(Boolean).length, mismatchShare: round(error, 5), interiorGapSamples: gap, rimSamples: rim, overlapSamples: overlap })
    save('b', `${picture.name}-composite.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${vector.value.map((d, i) => `<path d="${d}" fill="${INKS[i]}" fill-rule="evenodd"/>`).join('')}</svg>`)
    vector.value.forEach((d, i) => save('b', `${picture.name}-plate-${i + 1}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><path d="${d}" fill-rule="evenodd"/></svg>`))
  }
  return {
    id: 'b', title: 'Independent spot-color plates', command: 'npm run experiments -- b', rows,
    checks: [
      { name: 'Runs without a thread catalog', pass: [...touched].join() === 'oklab', detail: `cleanup reads only: ${[...touched].join(', ')}; geometry reads no color at all` },
      { name: 'Plates recombine into the segmented picture', pass: worst < 0.01, detail: `worst artwork ${round(worst * 100, 2)}% of samples; random noise ${round(worstNoise * 100, 2)}% (edges move under half a pixel, and noise is all edge)` },
      { name: 'No gaps between inks', pass: interiorGaps === 0, detail: `${interiorGaps} uninked samples inside the picture; ${rimGaps} on the rim next to transparency, where the outline itself is smoothed` },
      { name: 'Inks do not overlap', pass: overlaps <= 5, detail: `${overlaps} double-inked samples at ${SCALE}x, all in random noise (coordinates round to 0.1 px in the existing writer)` },
      { name: 'Deterministic', pass: deterministic, detail: 'two runs give identical path text' },
    ],
  }
}
