/**
 * How long the five tools take, and how big their results are, at four working sizes.
 *
 *   npm run benchmark:engine                 512, 1024 and 2048 px, under a minute
 *   npm run benchmark:engine -- 4096         another size, about a minute and a half
 *
 * Each size runs in its own process, one after another, so peak memory is its own and timings do
 * not compete. The picture is the sample print (1280 px wide); larger sizes are enlarged from it,
 * so they measure cost and not what a sharper original would show. Node, not a browser.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus, totalmem } from 'node:os'
import sharp from 'sharp'
import { analyzeBoundaries } from '../lib/creative-engine/boundaries'
import { cleanupLabels, CLEANUP_PROFILES } from '../lib/creative-engine/cleanup'
import { extractLabelGeometry, CONTOUR_PROFILES } from '../lib/creative-engine/contours'
import { buildHistogram } from '../lib/creative-engine/histogram'
import { assignPixels, fitPalette } from '../lib/creative-engine/palette'
import { downscale } from '../lib/creative-engine/raster'
import { connectedRegions } from '../lib/creative-engine/regions'
import { inspectPicture, DEFAULTS as CONTRAST } from './apps/contrast-inspector/inspect'
import { compareFrames, DEFAULT_TOLERANCES, measureBase, NO_MOVE, refineAlignment, withLimits } from './apps/continuity/continuity'
import { buildEdition, DEFAULTS as EDITION } from './apps/edition/edition'
import { editionFiles } from './apps/edition/exports'
import { analyzeSet, DEFAULTS as DIRECTOR } from './apps/palette-director/director'
import { strataFiles } from './apps/strata/exports'
import { buildStrata, DEFAULTS as STRATA, inspectStrata } from './apps/strata/strata'
import { zipFiles } from './shared/save'

const SIZES = [512, 1024, 2048]
const FILE = 'public/images/demo/hokusai-umezawa.webp'
type Row = Record<string, number>

async function run(side: number): Promise<{ times: Row; sizes: Row }> {
  const times: Row = {}
  const sizes: Row = {}
  /** Median of up to 5 runs, fewer once a second has gone by; the function's own result is kept from the last one. */
  const time = <T>(name: string, job: () => T): T => {
    const ms: number[] = []
    let value!: T
    let spent = 0
    for (let i = 0; i < 5 && spent < 1000; i++) {
      const t0 = performance.now()
      value = job()
      ms.push(performance.now() - t0)
      spent += ms[i]
    }
    times[name] = ms.sort((a, b) => a - b)[ms.length >> 1]
    return value
  }

  const png = await sharp(FILE).resize(side).png().toBuffer()
  const t0 = performance.now()
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  times['decode PNG (libvips, not a browser)'] = performance.now() - t0
  const p = { width: info.width, height: info.height, data: new Uint8ClampedArray(data) }
  // Warm up, so the first real measurement is not paying for compilation.
  const warm = downscale(p, 300, Math.round((300 * p.height) / p.width))
  for (let i = 0; i < 3; i++) {
    buildStrata(warm, STRATA)
    inspectPicture(warm, CONTRAST)
    compareFrames(warm, warm, { ...NO_MOVE, degrees: 1 })
  }

  time('engine: copy for a worker', () => p.data.slice())
  const spare = p.data.slice()
  const t1 = performance.now()
  structuredClone(spare.buffer, { transfer: [spare.buffer] })
  times['engine: transfer to a worker'] = performance.now() - t1
  const histogram = time('engine: histogram', () => buildHistogram(p.data))
  const palette = time('engine: 8-color palette', () => fitPalette(histogram, { size: 8 }))
  const raw = time('engine: assign pixels', () => assignPixels(p.data, palette))
  const labels = time('engine: clean up labels', () => cleanupLabels(raw, p.data, p.width, p.height, palette, CLEANUP_PROFILES.painterly))
  const regions = time('engine: connected regions', () => connectedRegions(labels, p.width, p.height))
  const geometry = time('engine: outlines', () => extractLabelGeometry(labels, p.width, p.height, palette.length, CONTOUR_PROFILES.painterly))
  time('engine: boundaries', () => analyzeBoundaries(p, labels, palette.length, regions))
  sizes['outline points'] = geometry.arcs.reduce((n, a) => n + a.points.length / 2, 0)
  sizes['outline arcs'] = geometry.arcs.length

  const heightMm = (200 * p.height) / p.width
  const kb = (files: Record<string, string | Uint8Array>) => Math.round(Object.values(files).reduce((n, f) => n + f.length, 0) / 1024)
  const file = { pictureName: 'print', fileWidth: p.width, fileHeight: p.height }

  const strata = { ...STRATA, layers: 8, heightMm }
  const built = time('strata: build 8 layers', () => buildStrata(p, strata))
  const findings = time('strata: check for weak spots', () => inspectStrata(built, strata))
  const sheets = time('strata: write SVG files', () => strataFiles(built.model, built.geometry, strata, findings, file))
  const t2 = performance.now()
  const zip = await zipFiles(sheets)
  times['strata: zip'] = performance.now() - t2
  sizes['strata points'] = built.model.vertices
  sizes['strata files KB'] = kb(sheets)
  sizes['strata zip KB'] = Math.round(zip.length / 1024)

  const edition = { ...EDITION, inkCount: 6, heightMm }
  const plates = time('edition: build 6 inks', () => buildEdition(p, edition))
  sizes['edition files KB'] = kb(time('edition: write SVG files', () => editionFiles(plates.model, plates.geometry, edition, file)))

  time('palette director: 6 pictures', () => {
    const hist = buildHistogram(p.data)
    return analyzeSet([1, 2, 3, 4, 5, 6].map((id) => ({ id, area: p.width * p.height, histogram: hist })), DIRECTOR)
  })
  const moved = { ...NO_MOVE, dx: 0.01, degrees: 0.7 }
  const aligned = time('continuity: line up and compare', () => compareFrames(p, p, moved))
  const base = time('continuity: measure the frame', () => measureBase(p, aligned))
  time('continuity: move a limit', () => withLimits(base, p, aligned, DEFAULT_TOLERANCES))
  time('continuity: find the best fit', () => refineAlignment(p, p, moved))
  time('contrast inspector: measure', () => inspectPicture(p, CONTRAST))

  sizes['picture megapixels'] = (p.width * p.height) / 1e6
  sizes['peak memory MB'] = Math.round(process.resourceUsage().maxRSS / 1024)
  return { times, sizes }
}

async function main() {
  const [flag, value] = process.argv.slice(2)
  if (flag === '--one') {
    writeFileSync(value, JSON.stringify(await run(Number(process.argv[4]))))
    return
  }
  const wanted = process.argv.slice(2).map(Number).filter((n) => n > 0)
  const list = wanted.length ? wanted : SIZES
  const dir = 'output/creative-engine/benchmark'
  mkdirSync(dir, { recursive: true })
  const results = list.map((side) => {
    const file = `${dir}/${side}.json`
    execFileSync(process.execPath, ['node_modules/vite-node/vite-node.mjs', '-c', 'vitest.config.ts', 'creative/benchmark.ts', '--one', file, String(side)], { stdio: ['ignore', 'inherit', 'ignore'] })
    return JSON.parse(readFileSync(file, 'utf8')) as { times: Row; sizes: Row }
  })
  const table = (key: 'times' | 'sizes', head: string, digits: (v: number) => string) => [
    `| ${head} | ${list.map((s) => `${s} px`).join(' | ')} |`, `|---|${list.map(() => '---:|').join('')}`,
    ...Object.keys(results[0][key]).map((k) => `| ${k} | ${results.map((r) => digits(r[key][k])).join(' | ')} |`),
  ].join('\n')
  const ms = (v: number) => (v < 10 ? v.toFixed(1) : v.toFixed(0))
  const text = `${cpus()[0].model}, ${Math.round(totalmem() / 2 ** 30)} GB, Node ${process.version}

${table('times', 'Milliseconds', ms)}

${table('sizes', 'Size', (v) => v.toLocaleString('en-US', { maximumFractionDigits: 2 }))}
`
  writeFileSync(`${dir}/results.md`, text)
  console.log(text)
}
void main()
