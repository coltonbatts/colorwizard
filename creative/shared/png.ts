/** Writes a physical size into a PNG, so programs open it at the right scale. */
export function setPngDensity(png: Uint8Array, dpi: number): Uint8Array {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  if (png.length < 33 || view.getUint32(12) !== 0x49484452) throw new Error('Not a PNG')
  // pHYs must come after IHDR (8 byte signature + 25 byte chunk) and before the pixels.
  const chunk = new Uint8Array(21)
  const c = new DataView(chunk.buffer)
  const perMeter = Math.round(dpi / 0.0254)
  c.setUint32(0, 9)
  chunk.set([0x70, 0x48, 0x59, 0x73], 4)
  c.setUint32(8, perMeter)
  c.setUint32(12, perMeter)
  chunk[16] = 1
  c.setUint32(17, crc32(chunk.subarray(4, 17)))
  const out = new Uint8Array(png.length + 21)
  out.set(png.subarray(0, 33))
  out.set(chunk, 33)
  out.set(png.subarray(33), 54)
  return out
}

function crc32(bytes: Uint8Array): number {
  let crc = ~0
  for (const b of bytes) {
    crc ^= b
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return ~crc >>> 0
}
