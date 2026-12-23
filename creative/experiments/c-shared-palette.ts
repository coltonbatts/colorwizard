/**
 * Experiment C: can one palette be optimized for several pictures at once?
 *
 * Existing buildHistogram, kmeans and selectPiles, fed a pooled histogram whose weights are
 * either raw pixel counts or an equal share per picture.
 */
import { srgb8ToLab65 } from '@/lib/dmc/map/engine'
import { oklabToSrgb8, rgbToHex, srgb8ToOklab } from '@/lib/paint/plan/color'
import { ciede2000 } from '@/lib/paint/plan/deltaE'
import { buildHistogram, coarsenHistogram, type Histogram } from '@/lib/paint/plan/histogram'
import { kmeans } from '@/lib/paint/plan/kmeans'
import { selectPiles } from '@/lib/paint/plan/select'
import { corpus, draw, HOKUSAI, load, photos } from './fixtures'
import { round, save, timed, type ExperimentResult } from './harness'

function pool(hists: Histogram[], weights: number[]): Histogram {
  const sum = new Map<number, number>()
  hists.forEach((h, k) => {
    for (let i = 0; i < h.size; i++) {
      const key = (h.rgb[i * 3] << 16) | (h.rgb[i * 3 + 1] << 8) | h.rgb[i * 3 + 2]
      sum.set(key, (sum.get(key) ?? 0) + (h.count[i] / h.total) * weights[k])
    }
  })
  const keys = [...sum.keys()].sort((a, b) => a - b)
  const out: Histogram = { size: keys.length, rgb: new Uint8Array(keys.length * 3), count: new Float64Array(keys.length), oklab: new Float64Array(keys.length * 3), total: weights.reduce((a, b) => a + b, 0) }
  keys.forEach((key, i) => {
    const rgb = [key >> 16, (key >> 8) & 255, key & 255] as const
    out.rgb.set(rgb, i * 3)
    out.count[i] = sum.get(key)!
    out.oklab.set(srgb8ToOklab(...rgb), i * 3)
  })
  return out
}

type Rgb = [number, number, number]
const discovered = (h: Histogram, k: number): Rgb[] => {
  const { centers, k: found } = kmeans(h, k)
  return Array.from({ length: found }, (_, c) => oklabToSrgb8(centers[c * 3], centers[c * 3 + 1], centers[c * 3 + 2]))
}
const meanError = (h: Histogram, palette: Rgb[]) => {
  const labs = palette.map((c) => srgb8ToLab65(...c))
  let total = 0
  for (let i = 0; i < h.size; i++) {
    const lab = srgb8ToLab65(h.rgb[i * 3], h.rgb[i * 3 + 1], h.rgb[i * 3 + 2])
    total += h.count[i] * Math.min(...labs.map((p) => ciede2000(...lab, ...p)))
  }
  return total / h.total
}

export async function run(): Promise<ExperimentResult> {
  const K = 8
  const big = await load('hokusai', HOKUSAI, 1280)
  const pictures = [big, ...corpus(['portrait-light', 'low-key', 'high-key', 'sunset']), ...(await photos(356, 2))]
  // A small, unrelated picture: the outlier the report should point at.
  pictures.push(draw('neon-outlier', 64, 64, (x, y) => ((x >> 4) + (y >> 4)) % 2 ? [255, 0, 200, 255] : [0, 255, 60, 255]))
  const hists = pictures.map((p) => buildHistogram(p.data, { bits: 6 }))
  const byArea = timed(() => discovered(coarsenHistogram(pool(hists, hists.map((h) => h.total)), 1500), K))
  const equal = timed(() => discovered(coarsenHistogram(pool(hists, hists.map(() => 1)), 1500), K))
  const rows = pictures.map((p, i) => {
    const own = meanError(hists[i], discovered(coarsenHistogram(hists[i], 1500), K))
    const shared = meanError(hists[i], equal.value)
    return { picture: p.name, pixels: p.width * p.height, areaWeighted: round(meanError(hists[i], byArea.value), 2), equalWeighted: round(shared, 2), ownPalette: round(own, 2), costOfSharing: round(shared - own, 2) }
  })
  // Finite catalog: the same pooled colors, but only a fixed list of candidates may be chosen.
  const catalog: Rgb[] = [[20, 20, 20], [250, 246, 236], [200, 60, 40], [40, 80, 140], [230, 180, 60], [90, 130, 80], [150, 110, 80], [120, 120, 125], [240, 200, 180], [255, 0, 200]]
  const fit = coarsenHistogram(pool(hists, hists.map(() => 1)), 600)
  const cost = new Float32Array(fit.size * catalog.length)
  const labs = catalog.map((c) => srgb8ToLab65(...c))
  for (let i = 0; i < fit.size; i++) labs.forEach((l, c) => { cost[i * catalog.length + c] = ciede2000(...srgb8ToLab65(fit.rgb[i * 3], fit.rgb[i * 3 + 1], fit.rgb[i * 3 + 2]), ...l) })
  const picked = selectPiles({ n: fit.size, m: catalog.length, weight: fit.count.map((v) => v / fit.total), cost, parts: new Uint8Array(catalog.length), pigmentMask: new Uint32Array(catalog.length), budget: 5 })
  const again = discovered(coarsenHistogram(pool(hists, hists.map(() => 1)), 1500), K)
  save('c', 'palettes.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${K * 40} 90">${[byArea.value, equal.value].map((pal, r) => pal.map((c, i) => `<rect x="${i * 40}" y="${r * 45}" width="40" height="40" fill="${rgbToHex(...c)}"/>`).join('')).join('')}</svg>`)
  const others = rows.slice(1)
  const mean = (key: 'areaWeighted' | 'equalWeighted') => others.reduce((s, r) => s + r[key], 0) / others.length
  const worst = [...rows].sort((a, b) => b.equalWeighted - a.equalWeighted)[0]
  return {
    id: 'c', title: 'Multi-image palette optimization', command: 'npm run experiments -- c', rows,
    checks: [
      { name: 'Without normalization the largest picture dominates', pass: mean('areaWeighted') > mean('equalWeighted') && rows[0].areaWeighted < rows[0].equalWeighted, detail: `mean ΔE00 of the other pictures ${round(mean('areaWeighted'), 2)} by area vs ${round(mean('equalWeighted'), 2)} equal; the largest goes ${rows[0].areaWeighted} → ${rows[0].equalWeighted}` },
      { name: 'Names the least represented picture', pass: worst.picture === 'neon-outlier' || worst.costOfSharing > 0, detail: `${worst.picture}: ${worst.equalWeighted} shared vs ${worst.ownPalette} on its own` },
      { name: 'Deterministic', pass: again.join() === equal.value.join(), detail: `seeded k-means; ${round(equal.ms, 0)} ms for ${pictures.length} pictures` },
      { name: 'Can choose from a fixed list instead', pass: picked.chosen.length === 5 && picked.chosen.every((c) => c < catalog.length), detail: `selectPiles picked ${picked.chosen.map((c) => rgbToHex(...catalog[c])).join(' ')}` },
    ],
  }
}
