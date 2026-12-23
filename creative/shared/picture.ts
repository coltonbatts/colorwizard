/** Opening pictures in the browser. Everything stays on this machine. */
import type { PixelBuffer } from '../../lib/creative-engine/types'

/** Longest side kept from a file. Larger pictures are reduced while decoding, and the tools say so. */
export const MAX_SIDE = 6000

let opened = 0

export interface OpenedPicture {
  /** Different for every opening, even of the same file */
  id: number
  name: string
  /** Size of the file's picture after its orientation tag is applied */
  fileWidth: number
  fileHeight: number
  /** Straight-alpha sRGB pixels, at most MAX_SIDE on the long side */
  buffer: PixelBuffer
  hasTransparency: boolean
}

export class PictureError extends Error {}

/** Decodes a picture upright, in sRGB, with its transparency. */
export async function openPicture(file: Blob, name: string): Promise<OpenedPicture> {
  if (file.size === 0) throw new PictureError(`${name} is empty.`)
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    const heic = /\.(heic|heif)$/i.test(name)
    throw new PictureError(heic
      ? `${name} is a HEIC photo, which this browser cannot read. Export it as JPEG or PNG first.`
      : `${name} could not be read as a picture. Try a PNG, JPEG or WebP.`)
  }
  const { width: fileWidth, height: fileHeight } = bitmap
  const scale = Math.min(1, MAX_SIDE / Math.max(fileWidth, fileHeight))
  const width = Math.max(1, Math.round(fileWidth * scale))
  const height = Math.max(1, Math.round(fileHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })
  if (!ctx) throw new PictureError('This browser could not make a canvas to read the picture.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const { data } = ctx.getImageData(0, 0, width, height)
  canvas.width = canvas.height = 0
  let hasTransparency = false
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) { hasTransparency = true; break }
  return { id: ++opened, name, fileWidth, fileHeight, buffer: { width, height, data }, hasTransparency }
}

export const stem = (name: string) => name.replace(/\.[^.]+$/, '') || 'picture'
/** Safe, predictable file names. */
export const slug = (name: string) => stem(name).normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'picture'

/** A canvas holding a pixel buffer, for drawing. */
export function toCanvas(buffer: PixelBuffer): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = buffer.width
  canvas.height = buffer.height
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buffer.data), buffer.width, buffer.height), 0, 0)
  return canvas
}

export async function toPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The picture is too large for this browser to write as PNG.')
  return new Uint8Array(await blob.arrayBuffer())
}

export const pngOf = (buffer: PixelBuffer) => toPng(toCanvas(buffer))
