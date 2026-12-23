import { expose, transfer } from 'comlink'
import { buildHistogram } from '../../../lib/creative-engine/histogram'
import { assignPixels, labelError, paintLabels, paletteColor } from '../../../lib/creative-engine/palette'
import { downscale, fitWithin } from '../../../lib/creative-engine/raster'
import { NO_LABEL, type PixelBuffer } from '../../../lib/creative-engine/types'
import { analyzeSet, pullOnOthers, type DirectorReport, type DirectorSettings, type PictureInput } from './director'

const held = new Map<number, { full: PixelBuffer; small: PixelBuffer; input: PictureInput }>()

const pick = (ids: number[]) => ids.map((id) => {
  const p = held.get(id)
  if (!p) throw new Error('A picture went missing. Remove it and open it again.')
  return p
})
const repaint = (p: PixelBuffer, hexes: string[]): PixelBuffer => {
  const palette = hexes.map(paletteColor)
  return { width: p.width, height: p.height, data: paintLabels(assignPixels(p.data, palette), palette) }
}

const api = {
  add(id: number, full: PixelBuffer, analysisSide: number): void {
    const size = fitWithin(full.width, full.height, analysisSide)
    const small = downscale(full, size.width, size.height)
    held.set(id, { full, small, input: { id, histogram: buildHistogram(small.data), area: full.width * full.height } })
  },
  remove(id: number): void {
    held.delete(id)
  },
  analyze(ids: number[], settings: DirectorSettings): DirectorReport {
    return analyzeSet(pick(ids).map((p) => p.input), settings)
  },
  pull(ids: number[], settings: DirectorSettings): number[] {
    return pullOnOthers(pick(ids).map((p) => p.input), settings)
  },
  /** The analysis-size picture in the palette, or with `misses`, gray with clear misses in red. */
  paint(id: number, hexes: string[], misses: number | null): PixelBuffer {
    const { small } = pick([id])[0]
    let out: PixelBuffer
    if (misses === null) out = repaint(small, hexes)
    else {
      const palette = hexes.map(paletteColor)
      const labels = assignPixels(small.data, palette)
      const error = labelError(small.data, labels, palette)
      const data = new Uint8ClampedArray(small.data.length)
      for (let i = 0; i < labels.length; i++) {
        if (labels[i] === NO_LABEL) continue
        const o = i * 4
        const y = 0.2126 * small.data[o] + 0.7152 * small.data[o + 1] + 0.0722 * small.data[o + 2]
        const far = error[i] > misses
        data[o] = far ? 214 : 128 + y / 2
        data[o + 1] = data[o + 2] = far ? 40 : 128 + y / 2
        data[o + 3] = 255
      }
      out = { width: small.width, height: small.height, data }
    }
    return transfer(out, [out.data.buffer as ArrayBuffer])
  },
  /** The whole opened picture in the palette, for export. */
  paintFull(id: number, hexes: string[]): PixelBuffer {
    const out = repaint(pick([id])[0].full, hexes)
    return transfer(out, [out.data.buffer as ArrayBuffer])
  },
}

export type DirectorApi = typeof api
expose(api)
