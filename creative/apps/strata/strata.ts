/**
 * STRATA: a picture's lightness as a stack of cut sheets.
 *
 * The picture's values are split into bands. Sheet 1 is everything opaque; sheet N is every pixel
 * at or above band N. All sheet outlines come from ONE set of shared curves, so a sheet can never
 * stick out past the one under it. This is a tonal split, not a depth estimate.
 */
import { absorbSmallRegions } from '../../../lib/creative-engine/cleanup'
import { rgbToHex, SRGB_TO_LINEAR, value01ToGrayByte } from '../../../lib/creative-engine/color'
import { CONTOUR_PROFILES, extractLabelGeometry, slotLoopsToSvgPath, unionLoops, type ContourProfile, type SvgPathOptions, type VectorGeometry } from '../../../lib/creative-engine/contours'
import { thinSpots, type ThinSpot } from '../../../lib/creative-engine/distance'
import { bandsFromThresholds, bandThresholds, blurMasked, valueMap, type BandMethod } from '../../../lib/creative-engine/field'
import { findCrossings } from '../../../lib/creative-engine/polygon'
import { encodeLinear, opaqueMask } from '../../../lib/creative-engine/raster'
import { connectedRegions, countNestedPieces } from '../../../lib/creative-engine/regions'
import { NO_LABEL, type DetailLevel, type LengthUnit, type PixelBuffer } from '../../../lib/creative-engine/types'

export const MIN_LAYERS = 2
export const MAX_LAYERS = 24
/** Below this many pixels across, a feature's width cannot be measured on the picture. */
const MEASURABLE_PX = 3

export interface StrataSettings {
  layers: number
  method: BandMethod
  /** Which end of the scale ends up on top of the stack */
  top: 'light' | 'dark'
  /** Blur before splitting, in thousandths of the long side */
  smoothing: number
  /** How closely curves follow the pixels */
  curves: DetailLevel
  /** Extra simplification, mm */
  simplifyMm: number
  /** Merge pieces and holes smaller than this into their surroundings, mm². 0 keeps everything. */
  minAreaMm2: number
  /** Warn about anything narrower than this, mm */
  minFeatureMm: number
  widthMm: number
  heightMm: number
  thicknessMm: number
  /** Gap between sheets, on top of their thickness */
  spacingMm: number
  backing: boolean
  marks: boolean
  marginMm: number
  /** Draw where the next sheet sits */
  guides: boolean
  /** Filled shapes, or hairlines for a laser */
  cutStyle: 'filled' | 'outline'
  unit: LengthUnit
}

export const DEFAULTS: StrataSettings = {
  layers: 6, method: 'natural', top: 'light', smoothing: 3, curves: 'painterly', simplifyMm: 0, minAreaMm2: 4,
  minFeatureMm: 1.5, widthMm: 200, heightMm: 200, thicknessMm: 1.5, spacingMm: 0, backing: true, marks: true, marginMm: 12,
  guides: false, cutStyle: 'filled', unit: 'mm',
}

export interface StrataLayer {
  /** 1 is the bottom sheet of the picture; the backing, if any, is 0 */
  number: number
  /** Lowest and highest value (0..1, as the picture shows them) that this sheet adds over the one below */
  from: number
  to: number
  /** Average picture color of the part that shows from above */
  color: string
  /** The same part as a plain gray of its value */
  gray: string
  areaPx: number
  /** Area seen from above, not covered by higher sheets */
  visiblePx: number
  pieces: number
  holes: number
  /** Same outline as the sheet below: cutting it adds nothing new */
  repeats: boolean
  /** Outline in picture pixels, for the screen */
  path: string
}

export interface StrataModel {
  width: number
  height: number
  /** Sheet band of every pixel, 0-based, or NO_LABEL */
  bands: Uint8Array
  thresholds: number[]
  layers: StrataLayer[]
  /** Outline of all opaque pixels is the whole rectangle */
  coversRectangle: boolean
  opaquePx: number
  cleanup: { regions: number; pixels: number }
  /** 1 where cleanup moved a pixel to another sheet */
  cleaned: Uint8Array | null
  vertices: number
  arcs: number
}

export const pxToMm = (settings: StrataSettings, width: number, height: number) => ({ x: settings.widthMm / width, y: settings.heightMm / height })

export function checkSettings(s: StrataSettings): string | null {
  if (!(s.layers >= MIN_LAYERS && s.layers <= MAX_LAYERS)) return `Layers must be ${MIN_LAYERS} to ${MAX_LAYERS}.`
  for (const [name, v] of [['Width', s.widthMm], ['Height', s.heightMm], ['Material thickness', s.thicknessMm], ['Narrowest cut', s.minFeatureMm]] as const) {
    if (!(v > 0 && v <= 5000)) return `${name} must be more than 0 and at most 5000 mm.`
  }
  for (const [name, v, max] of [['Gap between sheets', s.spacingMm, 5000], ['Margin', s.marginMm, 500], ['Merge under', s.minAreaMm2, 1e6], ['Simplify', s.simplifyMm, 100], ['Smoothing', s.smoothing, 200]] as const) {
    if (!(v >= 0 && v <= max)) return `${name} must be between 0 and ${max}.`
  }
  return null
}

function profileFor(settings: StrataSettings, mmPerPx: number): ContourProfile {
  const base = CONTOUR_PROFILES[settings.curves]
  return { ...base, simplifyEpsilon: Math.max(base.simplifyEpsilon, settings.simplifyMm / mmPerPx) }
}

interface Built {
  model: StrataModel
  geometry: VectorGeometry
}

export function buildStrata(picture: PixelBuffer, settings: StrataSettings): Built {
  const problem = checkSettings(settings)
  if (problem) throw new RangeError(problem)
  const { width, height, data } = picture
  const n = width * height
  const scale = pxToMm(settings, width, height)
  const mask = opaqueMask(data)
  const light = valueMap(data, width, height)
  const field = settings.top === 'light' ? light : light.map((v) => 1 - v)
  const soft = blurMasked(field, mask, width, height, (settings.smoothing / 1000) * Math.max(width, height))
  const thresholds = bandThresholds(soft, settings.layers, settings.method, mask)
  const bands = bandsFromThresholds(soft, thresholds, mask)
  const count = thresholds.length + 1

  let cleanup = { regions: 0, pixels: 0 }
  let cleaned: Uint8Array | null = null
  const minArea = Math.ceil(settings.minAreaMm2 / (scale.x * scale.y))
  if (settings.minAreaMm2 > 0 && minArea > 1 && count > 1) {
    const before = bands.slice()
    const steps = Array.from({ length: count }, (_, i) => ({ oklab: { L: (i + 0.5) / count, a: 0, b: 0 } }))
    const { regions } = absorbSmallRegions(bands, data, width, height, steps, { minArea })
    cleaned = new Uint8Array(n)
    let pixels = 0
    for (let i = 0; i < n; i++) if (bands[i] !== before[i]) { cleaned[i] = 1; pixels++ }
    cleanup = { regions, pixels }
  }

  const geometry = extractLabelGeometry(bands, width, height, count, profileFor(settings, Math.sqrt(scale.x * scale.y)))

  const visible = new Float64Array(count)
  const sums = Array.from({ length: count }, () => [0, 0, 0, 0])
  let opaquePx = 0
  for (let i = 0; i < n; i++) {
    const b = bands[i]
    if (b === NO_LABEL) continue
    opaquePx++
    visible[b]++
    const s = sums[b]
    s[0] += SRGB_TO_LINEAR[data[i * 4]]
    s[1] += SRGB_TO_LINEAR[data[i * 4 + 1]]
    s[2] += SRGB_TO_LINEAR[data[i * 4 + 2]]
    s[3] += light[i]
  }

  const layers: StrataLayer[] = []
  let area = opaquePx
  const { pieces, holes } = countNestedPieces(bands, width, height, count)
  for (let l = 0; l < count; l++) {
    const px = visible[l]
    const lower = l === 0 ? 0 : thresholds[l - 1]
    const upper = l === count - 1 ? 1 : thresholds[l]
    const [from, to] = settings.top === 'light' ? [lower, upper] : [1 - upper, 1 - lower]
    const [r, g, b, v] = sums[l]
    const gray = value01ToGrayByte(px ? v / px : (from + to) / 2)
    layers.push({
      number: l + 1, from, to,
      color: px ? rgbToHex(encodeLinear(r / px), encodeLinear(g / px), encodeLinear(b / px)) : rgbToHex(gray, gray, gray),
      gray: rgbToHex(gray, gray, gray),
      areaPx: area, visiblePx: px, pieces: pieces[l], holes: holes[l],
      repeats: l > 0 && visible[l - 1] === 0 && area > 0,
      path: slotLoopsToSvgPath(unionLoops(geometry, (slot) => slot >= l), geometry.arcs, { decimals: 2 }),
    })
    area -= px
  }

  return {
    geometry,
    model: {
      width, height, bands, thresholds, layers, opaquePx, coversRectangle: opaquePx === n, cleanup, cleaned,
      vertices: geometry.arcs.reduce((sum, a) => sum + a.points.length / 2, 0), arcs: geometry.arcs.length,
    },
  }
}

const touchesFrame = (bounds: Int32Array, r: number, width: number, height: number) =>
  bounds[r * 4] === 0 || bounds[r * 4 + 1] === 0 || bounds[r * 4 + 2] === width - 1 || bounds[r * 4 + 3] === height - 1

/* ---------- What to check before cutting ---------- */

export type FindingKind = 'loose' | 'thin' | 'gap' | 'small-piece' | 'small-hole' | 'crossing' | 'containment' | 'repeat' | 'fewer' | 'unmeasured'

export interface Finding {
  kind: FindingKind
  severity: 'warn' | 'note'
  layer: number | null
  text: string
  detail?: string
  /** Boxes to point at, in picture pixels: x, y, width, height */
  spots: Array<[number, number, number, number]>
}

const MAX_SPOTS = 60

/**
 * Everything worth knowing before cutting. Nothing here changes the artwork. Widths are read from
 * the picture's pixels, so they are good to about one pixel.
 */
export function inspectStrata({ model, geometry }: Built, settings: StrataSettings): Finding[] {
  const { width, height, bands, layers } = model
  const n = width * height
  const scale = pxToMm(settings, width, height)
  const mmPerPx = Math.sqrt(scale.x * scale.y)
  const mm = (v: number) => `${Number(v.toFixed(v < 1 ? 2 : 1))} mm`
  const findings: Finding[] = []
  const minPx = settings.minFeatureMm / mmPerPx
  const measurable = minPx >= MEASURABLE_PX
  const minPieceMm2 = settings.minFeatureMm ** 2 * 4

  if (layers.length < settings.layers) {
    findings.push({ kind: 'fewer', severity: 'note', layer: null, spots: [], text: `The picture has ${layers.length} separate tone${layers.length === 1 ? '' : 's'}, so there are ${layers.length} sheets, not ${settings.layers}.`, detail: 'Less smoothing, or another way of splitting, may find more.' })
  }
  if (!measurable) {
    findings.push({ kind: 'unmeasured', severity: 'warn', layer: null, spots: [], text: `Narrow parts were not checked: ${mm(settings.minFeatureMm)} is only ${minPx.toFixed(1)} pixels wide here.`, detail: 'Raise the working resolution, or make the piece smaller.' })
  }
  const crossings = findCrossings(geometry)
  if (crossings.length) {
    findings.push({ kind: 'crossing', severity: 'warn', layer: null, text: `Outlines cross in ${crossings.length === 50 ? '50 or more' : crossings.length} place${crossings.length === 1 ? '' : 's'}.`, detail: 'Sheets may overhang or self-intersect there. Lower the simplification.', spots: crossings.map((c) => [c.x - 2, c.y - 2, 4, 4]) })
  }

  const level = new Uint8Array(n)
  for (const layer of layers) {
    const l = layer.number - 1
    if (layer.repeats) {
      findings.push({ kind: 'repeat', severity: 'note', layer: layer.number, spots: [], text: `Sheet ${layer.number} is the same shape as sheet ${layer.number - 1}.`, detail: 'No part of the picture falls between their tones.' })
      continue
    }
    for (let i = 0; i < n; i++) level[i] = bands[i] !== NO_LABEL && bands[i] >= l ? 1 : 0
    const solid = connectedRegions(level.map((v) => (v ? 0 : NO_LABEL)), width, height)
    const box = (bounds: Int32Array, r: number): [number, number, number, number] => [bounds[r * 4], bounds[r * 4 + 1], bounds[r * 4 + 2] - bounds[r * 4] + 1, bounds[r * 4 + 3] - bounds[r * 4 + 1] + 1]
    const areaMm = (px: number) => px * scale.x * scale.y

    if (solid.count > 1) {
      const order = [...solid.area.keys()].sort((a, b) => solid.area[a] - solid.area[b])
      const loose = order.slice(0, -1)
      findings.push({
        kind: 'loose', severity: 'note', layer: layer.number,
        text: `Sheet ${layer.number} comes apart into ${solid.count} pieces.`,
        detail: `The smallest is ${areaMm(solid.area[order[0]]).toFixed(1)} mm². Each needs placing by hand${settings.guides ? '; the sheet below shows where' : '. Placement guides can show where'}.`,
        spots: loose.slice(0, MAX_SPOTS).map((r) => box(solid.bounds, r)),
      })
      const small = loose.filter((r) => areaMm(solid.area[r]) < minPieceMm2)
      if (small.length) {
        findings.push({ kind: 'small-piece', severity: 'warn', layer: layer.number, text: `Sheet ${layer.number}: ${small.length} piece${small.length === 1 ? ' is' : 's are'} smaller than ${minPieceMm2.toFixed(1)} mm².`, detail: 'Easy to lose or burn away. "Merge under" can absorb them.', spots: small.slice(0, MAX_SPOTS).map((r) => box(solid.bounds, r)) })
      }
    }
    const open = connectedRegions(level.map((v) => (v ? NO_LABEL : 0)), width, height, 8)
    const smallHoles: number[] = []
    for (let r = 0; r < open.count; r++) if (!touchesFrame(open.bounds, r, width, height) && areaMm(open.area[r]) < minPieceMm2) smallHoles.push(r)
    if (smallHoles.length) {
      findings.push({ kind: 'small-hole', severity: 'warn', layer: layer.number, text: `Sheet ${layer.number}: ${smallHoles.length} hole${smallHoles.length === 1 ? ' is' : 's are'} smaller than ${minPieceMm2.toFixed(1)} mm².`, spots: smallHoles.slice(0, MAX_SPOTS).map((r) => box(open.bounds, r)) })
    }

    if (measurable && layer.areaPx < n) {
      const describe = (spots: ThinSpot[]) => spots.slice(0, MAX_SPOTS).map((s): [number, number, number, number] => [s.bounds[0], s.bounds[1], s.bounds[2] - s.bounds[0] + 1, s.bounds[3] - s.bounds[1] + 1])
      const thin = thinSpots((i) => level[i] === 1, width, height, minPx)
      if (thin.length) {
        const bridges = thin.filter((t) => t.kind === 'bridge').length
        findings.push({
          kind: 'thin', severity: 'warn', layer: layer.number,
          text: `Sheet ${layer.number}: ${thin.length} part${thin.length === 1 ? ' is' : 's are'} narrower than ${mm(settings.minFeatureMm)}.`,
          detail: `${bridges ? `${bridges} hold${bridges === 1 ? 's' : ''} two larger areas together. ` : ''}Narrowest about ${mm(Math.min(...thin.map((t) => t.width)) * mmPerPx)}.`,
          spots: describe(thin),
        })
      }
      const gaps = thinSpots((i) => level[i] === 0, width, height, minPx, true)
      if (gaps.length) {
        findings.push({ kind: 'gap', severity: 'warn', layer: layer.number, text: `Sheet ${layer.number}: ${gaps.length} gap${gaps.length === 1 ? ' is' : 's are'} narrower than ${mm(settings.minFeatureMm)}.`, detail: 'A blade or beam may not fit, or may cut both sides at once.', spots: describe(gaps) })
      }
    }
  }
  return findings
}

/** Where a sheet sits in the stack, mm above the table. */
export function stackHeights(settings: StrataSettings, count: number): { layers: Array<{ bottom: number; top: number }>; total: number } {
  const step = settings.thicknessMm + settings.spacingMm
  const start = settings.backing ? step : 0
  const layers = Array.from({ length: count }, (_, i) => ({ bottom: start + i * step, top: start + i * step + settings.thicknessMm }))
  return { layers, total: count ? layers[count - 1].top : settings.backing ? settings.thicknessMm : 0 }
}

/** Path options that put the picture on the page: real millimeters, inside the margin. */
export function pagePlacement(settings: StrataSettings, width: number, height: number): Required<SvgPathOptions> & { pageWidth: number; pageHeight: number } {
  const margin = settings.marks ? settings.marginMm : 0
  return { scaleX: settings.widthMm / width, scaleY: settings.heightMm / height, offsetX: margin, offsetY: margin, decimals: 3, pageWidth: settings.widthMm + margin * 2, pageHeight: settings.heightMm + margin * 2 }
}
