import { expose } from 'comlink'
import { downscale, fitWithin } from '../../../lib/creative-engine/raster'
import type { PixelBuffer } from '../../../lib/creative-engine/types'
import { markCenters, registrationMarkPath } from '../../../lib/creative-engine/svg'
import { setPngDensity } from '../../shared/png'
import { buildEdition, hardenPlates, type EditionModel, type EditionSettings } from './edition'
import { editionFiles, pageOf, plateFile, platePaths } from './exports'

let source: PixelBuffer | null = null
let working: { side: number; picture: PixelBuffer } | null = null

function picture(side: number): PixelBuffer {
  if (!source) throw new Error('Open a picture first.')
  if (working?.side !== side) {
    const size = fitWithin(source.width, source.height, side)
    working = { side, picture: downscale(source, size.width, size.height) }
  }
  return working.picture
}

const api = {
  open(buffer: PixelBuffer): void {
    source = buffer
    working = null
  },
  build(side: number, settings: EditionSettings): EditionModel {
    return buildEdition(picture(side), settings).model
  },
  /** SVG plates, composite, notes, and printable ink sheet — without rasterizing PNGs. */
  vectorFiles(side: number, settings: EditionSettings, info: { pictureName: string; fileWidth: number; fileHeight: number }): Record<string, string> {
    const built = buildEdition(picture(side), settings)
    return editionFiles(built.model, built.geometry, settings, info)
  },
  /** SVG plates, composite, notes, and hard-edged PNG plates at the given dots per inch. */
  async files(side: number, settings: EditionSettings, info: { pictureName: string; fileWidth: number; fileHeight: number }, dpi: number): Promise<Record<string, string | Uint8Array>> {
    const built = buildEdition(picture(side), settings)
    const files: Record<string, string | Uint8Array> = editionFiles(built.model, built.geometry, settings, info)
    const { page } = pageOf(settings, built.model.width, built.model.height)
    const w = Math.round((page.widthMm / 25.4) * dpi)
    const h = Math.round((page.heightMm / 25.4) * dpi)
    const canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error(`This browser cannot draw a ${w} x ${h} px plate. Lower the PNG resolution.`)
    const alpha = (draw: () => void) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, w, h)
      ctx.scale(w / page.widthMm, h / page.heightMm)
      draw()
      const { data } = ctx.getImageData(0, 0, w, h)
      const out = new Uint8Array(w * h)
      for (let i = 0; i < out.length; i++) out[i] = data[i * 4 + 3]
      return out
    }
    const plates = hardenPlates(platePaths(built.model, built.geometry, settings).map((d) => alpha(() => ctx.fill(new Path2D(d), 'evenodd'))))
    const marks = settings.marks ? alpha(() => {
      ctx.lineWidth = Math.max(0.1, (page.widthMm / w) * 1.5)
      for (const c of markCenters(page, settings.marginMm)) ctx.stroke(new Path2D(registrationMarkPath(c.x, c.y, 6)))
    }) : null
    for (const plate of built.model.plates) {
      const image = new ImageData(w, h)
      for (let i = 0; i < plates.length; i++) if (plates[i] === plate.number || (marks && marks[i] > 127)) image.data[i * 4 + 3] = 255
      ctx.putImageData(image, 0, 0)
      const blob = await canvas.convertToBlob({ type: 'image/png' })
      files[plateFile(plate, 'png')] = setPngDensity(new Uint8Array(await blob.arrayBuffer()), dpi)
    }
    return files
  },
}

export type EditionApi = typeof api
expose(api)
