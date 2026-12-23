/**
 * Experiment D: does the existing frame comparison detect the right differences, and can
 * perspective registration change the pixels being compared (not just their CSS)?
 */
import { ciede2000 } from '@/lib/paint/plan/deltaE'
import { srgb8ToLab65 } from '@/lib/dmc/map/engine'
import { computeMatrix3d, isValidQuadrilateral } from '@/lib/perspectiveWarp'
import { compareValues } from '@/lib/valueComparison'
import { corpus, draw, HOKUSAI, load, type Picture } from './fixtures'
import { round, timed, writePng, type ExperimentResult } from './harness'

/** compareValues reads <img> through a canvas. This stands in for both, so the real function runs. */
function installCanvas() {
  const make = () => {
    let source: Picture | null = null
    return { width: 0, height: 0, getContext: () => ({ drawImage: (p: { picture: Picture }) => { source = p.picture }, getImageData: () => ({ data: source!.data }) }) }
  }
  ;(globalThis as unknown as { document: unknown }).document = { createElement: make }
}
const asImage = (picture: Picture) => ({ picture, naturalWidth: picture.width, naturalHeight: picture.height, width: picture.width, height: picture.height }) as unknown as HTMLImageElement

const mapPixels = (p: Picture, name: string, change: (r: number, g: number, b: number) => [number, number, number]): Picture =>
  draw(name, p.width, p.height, (x, y) => { const o = (y * p.width + x) * 4; return [...change(p.data[o], p.data[o + 1], p.data[o + 2]), 255] })

/** Reads the 3x3 homography out of the CSS matrix3d string the existing code produces. */
function homography(css: string): number[] {
  const m = css.slice(9, -1).split(',').map(Number)
  return [m[0], m[4], m[12], m[1], m[5], m[13], m[3], m[7], m[15]]
}
/** Samples `source` at H(x, y) for every output pixel; bilinear, with a validity mask. */
function resample(source: Picture, H: number[], width: number, height: number): { picture: Picture; valid: Uint8Array } {
  const valid = new Uint8Array(width * height)
  const picture = draw(`${source.name}-warped`, width, height, (x, y) => {
    const w = H[6] * (x + 0.5) + H[7] * (y + 0.5) + H[8]
    const u = (H[0] * (x + 0.5) + H[1] * (y + 0.5) + H[2]) / w - 0.5
    const v = (H[3] * (x + 0.5) + H[4] * (y + 0.5) + H[5]) / w - 0.5
    if (w <= 0 || u < 0 || v < 0 || u > source.width - 1 || v > source.height - 1) return [0, 0, 0, 0]
    valid[y * width + x] = 1
    const x0 = Math.min(source.width - 2, Math.floor(u)); const y0 = Math.min(source.height - 2, Math.floor(v)); const fx = u - x0; const fy = v - y0
    const at = (xx: number, yy: number, c: number) => source.data[(yy * source.width + xx) * 4 + c]
    const c = [0, 1, 2].map((k) => Math.round((at(x0, y0, k) * (1 - fx) + at(x0 + 1, y0, k) * fx) * (1 - fy) + (at(x0, y0 + 1, k) * (1 - fx) + at(x0 + 1, y0 + 1, k) * fx) * fy))
    return [c[0], c[1], c[2], 255]
  })
  return { picture, valid }
}

export async function run(): Promise<ExperimentResult> {
  installCanvas()
  const base = await load('hokusai', HOKUSAI, 512)
  const { width: W, height: H } = base
  const shifted = draw('shift-6px', W, H, (x, y) => { const o = (y * W + Math.max(0, x - 6)) * 4; return [base.data[o], base.data[o + 1], base.data[o + 2], 255] })
  const corners = { topLeft: { x: 22, y: 14 }, topRight: { x: W - 34, y: 4 }, bottomRight: { x: W - 8, y: H - 20 }, bottomLeft: { x: 6, y: H - 6 } }
  // frame(x, y) = base(H⁻¹...) : build a frame photographed through a known perspective.
  const quadToRect = homography(computeMatrix3d(corners, W, H)) // rect -> quad
  const inverse = (m: number[]) => {
    const [a, b, c, d, e, f, g, h, i] = m
    return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d]
  }
  const distorted = resample(base, inverse(quadToRect), W, H).picture
  const registered = timed(() => resample(distorted, quadToRect, W, H))
  const redGreen = [draw('red', 64, 64, () => [200, 40, 40, 255]), draw('equal-gray-green', 64, 64, () => [0, 140, 45, 255])]
  const gray = corpus(['portrait-light'])[0]
  const cases: Array<[string, Picture, Picture]> = [
    ['identical', base, base],
    ['+10 encoded levels', base, mapPixels(base, 'plus10', (r, g, b) => [Math.min(255, r + 10), Math.min(255, g + 10), Math.min(255, b + 10)])],
    ['+40 encoded levels', base, mapPixels(base, 'plus40', (r, g, b) => [Math.min(255, r + 40), Math.min(255, g + 40), Math.min(255, b + 40)])],
    ['-40 encoded levels', base, mapPixels(base, 'minus40', (r, g, b) => [Math.max(0, r - 40), Math.max(0, g - 40), Math.max(0, b - 40)])],
    ['red vs green, same gray', redGreen[0], redGreen[1]],
    ['shifted 6 px', base, shifted],
    ['perspective, unregistered', base, distorted],
    ['perspective, registered (blank borders counted)', base, registered.value.picture],
    ['different sizes', base, gray],
  ]
  const rows = cases.map(([name, a, b]) => {
    const { value: r, ms } = timed(() => compareValues(asImage(a), asImage(b)))
    let de = 0
    let n = 0
    for (let y = 0; y < r.height; y += 3) for (let x = 0; x < r.width; x += 3) {
      const i = (y * a.width + x) * 4; const j = (y * b.width + x) * 4
      de += ciede2000(...srgb8ToLab65(a.data[i], a.data[i + 1], a.data[i + 2]), ...srgb8ToLab65(b.data[j], b.data[j + 1], b.data[j + 2])); n++
    }
    return { case: name, compared: `${r.width}x${r.height}`, avgDifference: round(r.stats.avgDifference, 2), tooLightPct: round(r.stats.tooLightPercentage, 1), tooDarkPct: round(r.stats.tooDarkPercentage, 1), meanDeltaE00: round(de / n, 2), ms: round(ms, 1) }
  })
  // The same registered pair, counting only pixels that have a counterpart.
  let flagged = 0
  let count = 0
  for (let p = 0; p < W * H; p++) {
    if (!registered.value.valid[p]) continue
    count++
    const g = (d: Uint8ClampedArray) => 0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2]
    if (Math.abs(g(registered.value.picture.data) - g(base.data)) > 25) flagged++
  }
  const by = (name: string) => rows.find((r) => r.case.startsWith(name))!
  const flaggedPct = (r: { tooLightPct: number; tooDarkPct: number }) => r.tooLightPct + r.tooDarkPct
  await writePng('d', 'distorted.png', distorted.data, W, H)
  await writePng('d', 'registered.png', registered.value.picture.data, W, H)
  return {
    id: 'd', title: 'Directional frame comparison', command: 'npm run experiments -- d', rows,
    checks: [
      { name: 'Identical frames give zero', pass: by('identical').avgDifference === 0, detail: 'average difference 0' },
      { name: 'Direction is right', pass: by('+40').tooDarkPct === 0 && by('+40').tooLightPct > 50 && by('-40').tooLightPct === 0, detail: `+40: ${by('+40').tooLightPct}% too light; -40: ${by('-40').tooDarkPct}% too dark` },
      { name: 'A pure color change is caught', pass: flaggedPct(by('red vs')) > 0, detail: `compareValues flags ${flaggedPct(by('red vs'))}% although the colors are ${by('red vs').meanDeltaE00} ΔE00 apart: it sees BT.601 gray only` },
      { name: 'Misalignment does not read as lighting', pass: flaggedPct(by('shifted')) < 1, detail: `a 6 px shift flags ${round(flaggedPct(by('shifted')), 1)}% of the picture; the perspective flags ${round(flaggedPct(by('perspective, unreg')), 1)}%` },
      { name: 'Registering real pixels removes the false positives', pass: (flagged / count) * 100 < flaggedPct(by('perspective, unreg')) / 4, detail: `${round((flagged / count) * 100, 2)}% flagged after inverse mapping (existing computeMatrix3d solve, new sampler), valid pixels only, ${round(registered.ms, 0)} ms` },
      { name: 'Blank warped borders are excluded', pass: Math.abs(flaggedPct(by('perspective, reg')) - (flagged / count) * 100) < 0.1, detail: `counting pixels with no counterpart gives ${round(flaggedPct(by('perspective, reg')), 2)}% instead` },
      { name: 'Different sizes are handled', pass: false, detail: `compares the top-left ${by('different').compared} overlap without scaling` },
      { name: 'Corner validation rejects a folded quad', pass: !isValidQuadrilateral({ ...corners, topLeft: corners.bottomRight }) && isValidQuadrilateral(corners), detail: 'isValidQuadrilateral works as written' },
    ],
  }
}
