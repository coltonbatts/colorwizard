import { expose, transfer } from 'comlink'
import { downscale, fitWithin } from '../../../lib/creative-engine/raster'
import type { PixelBuffer } from '../../../lib/creative-engine/types'
import { inspectPicture, type Inspection, type InspectSettings } from './inspect'

let source: PixelBuffer | null = null

const api = {
  open(buffer: PixelBuffer): void {
    source = buffer
  },
  inspect(side: number, settings: InspectSettings): Inspection {
    if (!source) throw new Error('Open a picture first.')
    const size = fitWithin(source.width, source.height, side)
    const result = inspectPicture(downscale(source, size.width, size.height), settings)
    return transfer(result, [result.labels.buffer, result.regions.id.buffer] as ArrayBuffer[])
  },
}

export type ContrastApi = typeof api
expose(api)
