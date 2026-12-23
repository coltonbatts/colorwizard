import { expose } from 'comlink'
import { downscale, fitWithin } from '../../../lib/creative-engine/raster'
import type { PixelBuffer } from '../../../lib/creative-engine/types'
import { strataFiles, type ExportInfo } from './exports'
import { buildStrata, inspectStrata, type Finding, type StrataModel, type StrataSettings } from './strata'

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
  build(side: number, settings: StrataSettings): StrataModel {
    return buildStrata(picture(side), settings).model
  },
  inspect(side: number, settings: StrataSettings): Finding[] {
    return inspectStrata(buildStrata(picture(side), settings), settings)
  },
  /** Built again from the settings given, so an export can never carry an older preview. */
  files(side: number, settings: StrataSettings, info: ExportInfo): Record<string, string> {
    const built = buildStrata(picture(side), settings)
    return strataFiles(built.model, built.geometry, settings, inspectStrata(built, settings), info)
  },
}

export type StrataApi = typeof api
expose(api)
