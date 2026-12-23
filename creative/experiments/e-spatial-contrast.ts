/**
 * Experiment E: can shared boundaries and WCAG relative-luminance contrast locate weak edges?
 */
import { getContrastRatio } from '@/lib/color/a11y'
import { extractThreadMapGeometry, getSlotNeighbors } from '@/lib/dmc/map/contours'
import { srgb8ToLab65 } from '@/lib/dmc/map/engine'
import { oklabToSrgb8 } from '@/lib/paint/plan/color'
import { ciede2000 } from '@/lib/paint/plan/deltaE'
import { buildHistogram, coarsenHistogram } from '@/lib/paint/plan/histogram'
import { kmeans } from '@/lib/paint/plan/kmeans'
import { getRelativeLuminance } from '@/lib/valueScale'
import { HOKUSAI, limitedPalette, load } from './fixtures'
import { round, type ExperimentResult } from './harness'

const ratio = (a: number[], b: number[]) => {
  const y = [a, b].map((c) => getRelativeLuminance(c[0], c[1], c[2])).sort((p, q) => q - p)
  return (y[0] + 0.05) / (y[1] + 0.05)
}

export async function run(): Promise<ExperimentResult> {
  const rows: ExperimentResult['rows'] = []
  const pairs: Array<[string, string, number]> = [['#000000', '#FFFFFF', 21], ['#777777', '#FFFFFF', 4.48], ['#767676', '#FFFFFF', 4.54], ['#FF0000', '#FFFFFF', 4.0], ['#0000FF', '#FFFFFF', 8.59]]
  let pairOk = true
  for (const [a, b, want] of pairs) {
    const got = getContrastRatio(a, b)
    pairOk &&= Math.abs(got - want) < 0.01
    rows.push({ what: `contrast ${a} on ${b}`, expected: want, measured: round(got, 3) })
  }
  // Two 60x60 squares side by side: the shared edge is exactly 60 px long.
  const slot = new Uint8Array(120 * 60).map((_, p) => (p % 120 < 60 ? 0 : 1))
  const straight = getSlotNeighbors(extractThreadMapGeometry(slot, 120, 60, 2), 0)[0].sharedLength
  rows.push({ what: 'shared edge, straight', expected: 60, measured: round(straight, 3) })
  const N = 240
  const R = 80
  const disc = new Uint8Array(N * N).map((_, p) => Number(Math.hypot((p % N) + 0.5 - N / 2, Math.floor(p / N) + 0.5 - N / 2) < R))
  const circle = getSlotNeighbors(extractThreadMapGeometry(disc, N, N, 2), 0)[0].sharedLength
  rows.push({ what: 'shared edge, circle r=80', expected: round(2 * Math.PI * R, 1), measured: round(circle, 1) })
  let steps = 0
  for (let y = 0; y < N; y++) for (let x = 0; x < N - 1; x++) steps += Number(disc[y * N + x] !== disc[y * N + x + 1]) + Number(disc[x * N + y] !== disc[(x + 1) * N + y])
  rows.push({ what: 'same circle, counting pixel steps', expected: round(2 * Math.PI * R, 1), measured: steps })

  // Limited palette: red is two discs, neither touches the blue square.
  const art = limitedPalette()
  const colors = [[240, 232, 214], [214, 58, 40], [32, 64, 128], [24, 24, 24]]
  const map = new Uint8Array(art.width * art.height).map((_, p) => colors.findIndex((c) => c[0] === art.data[p * 4]))
  const touching = getSlotNeighbors(extractThreadMapGeometry(map, art.width, art.height, 4), 1).map((n) => n.slotIndex)
  rows.push({ what: 'red neighbors (0 cream only)', expected: '0', measured: touching.join(' ') })

  // How far does the palette color drift from the pixels actually on each side of an edge?
  const picture = await load('hokusai', HOKUSAI, 512)
  const drift: number[] = []
  const flipped: number[] = []
  for (const k of [6, 12, 24]) {
    const hist = coarsenHistogram(buildHistogram(picture.data), 1500)
    const { centers, k: found } = kmeans(hist, k)
    const palette = Array.from({ length: found }, (_, c) => oklabToSrgb8(centers[c * 3], centers[c * 3 + 1], centers[c * 3 + 2]))
    const labs = palette.map((c) => srgb8ToLab65(...c))
    const cache = new Map<number, number>()
    const label = new Uint8Array(picture.width * picture.height)
    for (let p = 0; p < label.length; p++) {
      const o = p * 4
      const key = (picture.data[o] << 16) | (picture.data[o + 1] << 8) | picture.data[o + 2]
      let best = cache.get(key)
      if (best === undefined) { const lab = srgb8ToLab65(picture.data[o], picture.data[o + 1], picture.data[o + 2]); const e = labs.map((l) => ciede2000(...lab, ...l)); best = e.indexOf(Math.min(...e)); cache.set(key, best) }
      label[p] = best
    }
    let sum = 0; let n = 0; let flips = 0
    for (let y = 0; y < picture.height; y++) for (let x = 3; x < picture.width - 4; x++) {
      const p = y * picture.width + x
      if (label[p] === label[p + 1]) continue
      const src = (q: number) => [picture.data[q * 4], picture.data[q * 4 + 1], picture.data[q * 4 + 2]]
      const real = ratio(src(p - 2), src(p + 3))
      const quant = ratio(palette[label[p]], palette[label[p + 1]])
      sum += Math.abs(real - quant); n++
      if (real < 1.5 !== quant < 1.5) flips++
    }
    drift.push(sum / n); flipped.push(flips / n)
    rows.push({ what: `Hokusai, ${k} colors: edges on the wrong side of 1.5:1`, expected: '0%', measured: `${round((flips / n) * 100, 1)}% (mean drift ${round(sum / n, 2)})` })
  }
  return {
    id: 'e', title: 'Spatial contrast analysis', command: 'npm run experiments -- e', rows,
    checks: [
      { name: 'Contrast matches published WCAG values', pass: pairOk, detail: 'five reference pairs within 0.01' },
      { name: 'Shared boundary length is right', pass: Math.abs(straight - 60) < 0.01 && Math.abs(circle / (2 * Math.PI * R) - 1) < 0.02, detail: `straight ${round(straight, 2)}/60; circle ${round((circle / (2 * Math.PI * R)) * 100, 1)}% of true length (pixel steps would say ${round((steps / (2 * Math.PI * R)) * 100, 0)}%)` },
      { name: 'Colors that never touch are left out', pass: touching.join() === '0', detail: 'red and blue share a picture but no edge' },
      { name: 'One palette slot is one object', pass: false, detail: 'red is two separate discs in one slot; getSlotNeighbors merges them, so region ids are needed' },
      { name: 'Palette colors are good enough to judge contrast', pass: Math.max(...flipped) < 0.05, detail: `${flipped.map((f) => `${round(f * 100, 1)}%`).join(' / ')} of edges change verdict at 6 / 12 / 24 colors, so contrast must be measured on source pixels` },
    ],
  }
}
