/**
 * Input pictures for the feasibility experiments. Everything is generated here or already in the
 * repo, except the optional "photo-*" set: macOS wallpapers read in place, never copied into git.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { loadCorpus } from '@/lib/paint/plan/fixtures/corpus'
import { seededRandom } from '@/lib/paint/plan/rng'

export interface Picture {
  name: string
  width: number
  height: number
  data: Uint8ClampedArray
}

type Paint = (x: number, y: number) => readonly [number, number, number, number]

export function draw(name: string, width: number, height: number, paint: Paint): Picture {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4)
  return { name, width, height, data }
}

const gray = (v: number, a = 255) => [v, v, v, a] as const

export async function load(name: string, path: string, longSide: number): Promise<Picture> {
  const { data, info } = await sharp(path)
    .rotate()
    .resize(longSide, longSide, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { name, width: info.width, height: info.height, data: new Uint8ClampedArray(data) }
}

export const HOKUSAI = join(process.cwd(), 'public/images/demo/hokusai-umezawa.webp')
/** Photographs converted locally from the macOS wallpapers (see README). Not in git: Apple's pictures. */
const PHOTO_DIR = join(process.cwd(), 'output/photos')

export async function photos(longSide: number, limit = 2): Promise<Picture[]> {
  const found: Picture[] = []
  for (const name of ['big-sur-coastline', 'catalina-rock', 'big-sur-road', 'big-sur-night-succulents']) {
    const path = join(PHOTO_DIR, `${name}.png`)
    if (found.length < limit && existsSync(path)) found.push(await load(`photo-${name}`, path, longSide))
  }
  return found
}

export const radialGradient = (n = 256) => draw('radial-gradient', n, n, (x, y) => gray(Math.max(0, Math.round(255 - (Math.hypot(x - n / 2, y - n / 2) / (n / 2)) * 255))))
export const linearGradient = (w = 512, h = 64) => draw('linear-gradient', w, h, (x) => gray(Math.round((x / (w - 1)) * 255)))
export const cliff = (n = 128) => draw('cliff', n, n, (x, y) => gray(Math.hypot(x - n / 2, y - n / 2) < n / 3 ? 255 : 0))

export function noise(n = 256, seed = 7): Picture {
  const rand = seededRandom(seed)
  return draw('noise', n, n, () => [Math.floor(rand() * 256), Math.floor(rand() * 256), Math.floor(rand() * 256), 255])
}

export const lineDrawing = (n = 256) => draw('line-drawing', n, n, (x, y) => gray(Math.abs(Math.hypot(x - n / 2, y - n / 2) - n / 3) < 1.2 || Math.abs(x - y) < 1.5 ? 20 : 245))

/** A shaded ball on nothing: transparent surround, soft alpha edge. */
export const transparentBall = (n = 256) => draw('transparent-ball', n, n, (x, y) => {
  const d = Math.hypot(x - n / 2, y - n / 2)
  const v = Math.max(20, Math.min(240, Math.round(230 - Math.hypot(x - n * 0.4, y - n * 0.36) * 1.5)))
  return gray(v, Math.max(0, Math.min(255, Math.round((n * 0.42 - d) * 128))))
})

/** Four flat inks. Red appears as two separate shapes; red and blue never touch. */
export const limitedPalette = (n = 200) => draw('limited-palette', n, n, (x, y) => {
  if (Math.hypot(x - 50, y - 50) < 30 || Math.hypot(x - 150, y - 150) < 25) return [214, 58, 40, 255]
  if (x > 110 && x < 180 && y > 20 && y < 90) return [32, 64, 128, 255]
  if (y > 185) return [24, 24, 24, 255]
  return [240, 232, 214, 255]
})

export function corpus(names: string[]): Picture[] {
  return loadCorpus('synthetic').filter((p) => names.includes(p.name)).map((p) => ({ ...p, data: new Uint8ClampedArray(p.data) }))
}
