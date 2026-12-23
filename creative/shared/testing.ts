/** Test helpers: pictures drawn in code, and a renderer that is not ours (librsvg) to check files with. */
import sharp from 'sharp'
import type { PixelBuffer } from '../../lib/creative-engine/types'

export type Rgba = readonly [number, number, number, number?]

export function picture(width: number, height: number, paint: (x: number, y: number) => Rgba): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b, a = 255] = paint(x, y)
    data.set([r, g, b, a], (y * width + x) * 4)
  }
  return { width, height, data }
}
export const gray = (v: number, a = 255): Rgba => [v, v, v, a]

export async function loadPicture(path: string, longSide: number): Promise<PixelBuffer> {
  const { data, info } = await sharp(path).rotate().toColorspace('srgb').resize({ width: longSide, height: longSide, fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) }
}
export const SAMPLE = 'public/images/demo/hokusai-umezawa.webp'

/** Draws an SVG file at a given pixel width with librsvg. */
export async function renderSvg(svg: string, width: number): Promise<PixelBuffer> {
  const { data, info } = await sharp(Buffer.from(svg), { density: 72, unlimited: true }).resize({ width, fit: 'fill', height: Math.round(width * aspect(svg)) }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) }
}
function aspect(svg: string) {
  const [, , w, h] = /viewBox="([^"]+)"/.exec(svg)![1].split(' ').map(Number)
  return h / w
}
/** The physical size an SVG declares, in mm. */
export const svgSize = (svg: string) => [/ width="([\d.]+)mm"/, / height="([\d.]+)mm"/].map((r) => Number(r.exec(svg)![1]))
