import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

export const OUT = join(process.cwd(), 'output/creative-engine/experiments')

export interface Check {
  name: string
  pass: boolean
  detail: string
}

export interface ExperimentResult {
  id: string
  title: string
  command: string
  rows: Array<Record<string, string | number | boolean>>
  checks: Check[]
}

export const round = (v: number, places = 3) => Math.round(v * 10 ** places) / 10 ** places

export function timed<T>(run: () => T): { value: T; ms: number } {
  const t0 = performance.now()
  const value = run()
  return { value, ms: performance.now() - t0 }
}

export function save(id: string, file: string, body: string | Uint8Array): string {
  const dir = join(OUT, id)
  mkdirSync(dir, { recursive: true })
  const path = join(dir, file)
  writeFileSync(path, body)
  return path
}

/**
 * Independent check of a vector path: librsvg (through sharp), not our own code, fills it and
 * we read back which samples it covered. `scale` samples per map pixel, no antialiasing.
 */
export async function rasterize(d: string, width: number, height: number, scale: number): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * scale}" height="${height * scale}"><rect width="${width}" height="${height}" fill="#000"/><path d="${d}" fill="#fff" fill-rule="evenodd" shape-rendering="crispEdges"/></svg>`
  const { data, info } = await sharp(Buffer.from(svg), { limitInputPixels: false, unlimited: true }).greyscale().raw().toBuffer({ resolveWithObject: true })
  const out = new Uint8Array(info.width * info.height)
  for (let i = 0; i < out.length; i++) out[i] = data[i * info.channels] >= 128 ? 1 : 0
  return out
}

export async function writePng(id: string, file: string, rgba: Uint8ClampedArray, width: number, height: number): Promise<void> {
  mkdirSync(join(OUT, id), { recursive: true })
  await sharp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), { raw: { width, height, channels: 4 } }).png().toFile(join(OUT, id, file))
}
