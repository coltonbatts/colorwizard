/**
 * Experiment A: can the tonal bands become cumulative, nested vector layers?
 *
 * Runs the existing code as it is (valueMap, blur, valueBands, extractBinaryMaskGeometry) and
 * compares two ways to vectorize the layers:
 *   independent  each cumulative mask is vectorized on its own (the directive's sketch)
 *   shared       the band map is vectorized once; layer L is outlined by the arcs that separate
 *                bands below L from bands at or above L, so neighbors reuse the same curve
 */
import { extractBinaryMaskGeometry, extractThreadMapGeometry, slotLoopsToSvgPath, traceArc, type ThreadMapVectorGeometry } from '@/lib/dmc/map/contours'
import { blur, valueBands, valueMap } from '@/lib/paint/process/stages'
import { cliff, corpus, HOKUSAI, load, noise, photos, radialGradient, transparentBall, type Picture } from './fixtures'
import { rasterize, round, save, timed, writePng, type ExperimentResult } from './harness'

const SCALE = 4

/** Chains the arcs around a set of bands into closed subpaths. */
function sharedLayerPath(geom: ThreadMapVectorGeometry, level: number): string {
  const inside = (slot: number) => slot !== 255 && slot >= level
  const half: Array<{ arc: number; forward: boolean; from: number; to: number; dirIn: number; dirOut: number }> = []
  let d = ''
  const f = (v: number) => String(Math.round(v * 10) / 10)
  const sink = {
    moveTo: (x: number, y: number) => void (d += `M${f(x)} ${f(y)}`),
    lineTo: (x: number, y: number) => void (d += `L${f(x)} ${f(y)}`),
    quadraticCurveTo: (a: number, b: number, x: number, y: number) => void (d += `Q${f(a)} ${f(b)} ${f(x)} ${f(y)}`),
    closePath: () => void (d += 'Z'),
  }
  geom.arcs.forEach((arc, i) => {
    const right = inside(arc.rightSlot)
    if (right === inside(arc.leftSlot)) return
    if (arc.isClosed) traceArc(sink, arc, right, true)
    else if (right) half.push({ arc: i, forward: true, from: arc.startVertex, to: arc.endVertex, dirOut: arc.startDir, dirIn: arc.endDir })
    else half.push({ arc: i, forward: false, from: arc.endVertex, to: arc.startVertex, dirOut: (arc.endDir + 2) & 3, dirIn: (arc.startDir + 2) & 3 })
  })
  const outgoing = new Map<number, number[]>()
  half.forEach((h, i) => outgoing.set(h.from, [...(outgoing.get(h.from) ?? []), i]))
  const used = new Uint8Array(half.length)
  for (let s = 0; s < half.length; s++) {
    if (used[s]) continue
    let cur = s
    let first = true
    for (;;) {
      used[cur] = 1
      traceArc(sink, geom.arcs[half[cur].arc], half[cur].forward, first)
      first = false
      const next = (outgoing.get(half[cur].to) ?? [])
        .filter((c) => !used[c])
        .sort((a, b) => ((half[a].dirOut - half[cur].dirIn + 6) & 3) - ((half[b].dirOut - half[cur].dirIn + 6) & 3))
      // rank: right turn (1) first, then straight (0), then left (3)
      const rank = (c: number) => [1, 0, 3, 2][(half[c].dirOut - half[cur].dirIn + 4) & 3]
      next.sort((a, b) => rank(a) - rank(b))
      if (half[cur].to === half[s].from || next.length === 0) break
      cur = next[0]
    }
    sink.closePath()
  }
  return d
}

interface Measured { escaped: number; worstMask: number }

/** Share of samples where a layer sticks out of the layer below it, and the worst mask mismatch. */
async function measure(paths: string[], masks: Uint8Array[], width: number, height: number): Promise<Measured> {
  const fills = await Promise.all(paths.map((d) => rasterize(d, width, height, SCALE)))
  let escaped = 0
  let worstMask = 0
  fills.forEach((fill, i) => {
    let wrong = 0
    for (let p = 0; p < fill.length; p++) {
      if (i > 0 && fill[p] && !fills[i - 1][p]) escaped++
      const x = Math.floor((p % (width * SCALE)) / SCALE)
      const y = Math.floor(p / (width * SCALE) / SCALE)
      if (fill[p] !== masks[i][y * width + x]) wrong++
    }
    worstMask = Math.max(worstMask, wrong / fill.length)
  })
  return { escaped, worstMask }
}

export async function run(): Promise<ExperimentResult> {
  const pictures: Picture[] = [
    radialGradient(), cliff(), noise(128), transparentBall(),
    ...corpus(['portrait-light', 'landscape']),
    await load('hokusai', HOKUSAI, 512),
    ...(await photos(356)),
  ]
  const rows: ExperimentResult['rows'] = []
  let sharedEscapes = 0
  let independentEscapes = 0
  let gradientOrder = true
  let transparentLeak = 0
  for (const picture of pictures) {
    const { width, height, data } = picture
    for (const count of [4, 6, 8, 12]) {
      const values = blur(valueMap(data, width, height), width, height, Math.max(width, height) / 120)
      const { value: bands, ms: bandMs } = timed(() => valueBands(values, count))
      const n = bands.centers.length
      const masks = Array.from({ length: n }, (_, level) => bands.band.map((b) => Number(b >= level)))
      const independent = timed(() => masks.map((mask) => {
        const g = extractBinaryMaskGeometry(mask, width, height)
        return slotLoopsToSvgPath(g.slotLoops[0], g.arcs)
      }))
      const shared = timed(() => {
        const g = extractThreadMapGeometry(bands.band, width, height, n)
        return masks.map((_, level) => sharedLayerPath(g, level))
      })
      const a = await measure(independent.value, masks, width, height)
      const b = await measure(shared.value, masks, width, height)
      independentEscapes += a.escaped
      sharedEscapes += b.escaped
      if (picture.name === 'radial-gradient') gradientOrder &&= n === count
      if (picture.name === 'transparent-ball') {
        for (let p = 0; p < masks[0].length; p++) if (data[p * 4 + 3] === 0 && masks[0][p]) transparentLeak++
      }
      rows.push({ picture: picture.name, size: `${width}x${height}`, asked: count, bands: n, bandMs: round(bandMs, 1), independentMs: round(independent.ms, 1), sharedMs: round(shared.ms, 1), independentEscapedSamples: a.escaped, sharedEscapedSamples: b.escaped, independentWorstMaskError: round(a.worstMask, 5), sharedWorstMaskError: round(b.worstMask, 5), sharedSvgKB: round(shared.value.join('').length / 1024, 1) })
      if (count === 6) {
        const paint = (paths: string[]) => paths.map((d, i) => `<path d="${d}" fill="rgb(${[0, 1, 2].map(() => Math.round((bands.centers[i]) * 255)).join(',')})" fill-rule="evenodd"/>`).join('')
        save('a', `${picture.name}-6.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${paint(shared.value)}</svg>`)
        shared.value.forEach((d, i) => save('a', `${picture.name}-6-layer-${i}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><path d="${d}" fill-rule="evenodd"/></svg>`))
        await writePng('a', `${picture.name}-source.png`, data, width, height)
      }
    }
  }
  return {
    id: 'a', title: 'Cumulative tonal vector layers', command: 'npm run experiments -- a', rows,
    checks: [
      { name: 'Independently smoothed layers stay nested', pass: independentEscapes === 0, detail: `${independentEscapes} samples outside the layer below (${SCALE}x raster, all pictures)` },
      { name: 'Shared-arc layers stay nested', pass: sharedEscapes === 0, detail: `${sharedEscapes} samples outside the layer below` },
      { name: 'A smooth gradient yields every band asked for', pass: gradientOrder, detail: '4, 6, 8 and 12 bands on the radial gradient' },
      { name: 'Transparent pixels make no geometry', pass: transparentLeak === 0, detail: `${transparentLeak} fully transparent pixels landed in the base layer (valueMap and valueBands ignore alpha)` },
    ],
  }
}
