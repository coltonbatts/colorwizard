/**
 * Where the picture sits on the stage: every conversion between screen and picture, and every
 * way the view can move. Pure and React-free.
 *
 * `x` and `y` are the stage position of the picture's top-left corner, wherever turning has put
 * it. So moving the picture is adding to them, and zooming about a point is the same at any angle.
 */

export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

export interface Camera extends Point {
  /** Stage pixels per picture pixel. */
  scale: number
  /** Degrees clockwise on screen. May pass 360 while the picture is being turned. */
  angle: number
}

/** Letting go this close to a quarter turn settles on it. */
const SETTLE_DEGREES = 4

/** The angle's cosine and sine, exact at quarter turns so an upright picture stays exactly upright. */
function direction(angle: number): { cos: number; sin: number } {
  switch (normalizeAngle(angle)) {
    case 0: return { cos: 1, sin: 0 }
    case 90: return { cos: 0, sin: 1 }
    case 180: return { cos: -1, sin: 0 }
    case 270: return { cos: 0, sin: -1 }
  }
  const radians = angle * Math.PI / 180
  return { cos: Math.cos(radians), sin: Math.sin(radians) }
}

/** The same direction as a number from 0 up to 360. */
export function normalizeAngle(angle: number): number {
  return ((angle % 360) + 360) % 360
}

/** Degrees from one direction to another, the short way: above -180, up to 180. */
export function angleStep(from: number, to: number): number {
  const step = normalizeAngle(to - from)
  return step > 180 ? step - 360 : step
}

/** Where a picture let go at this angle comes to rest. */
export function settledAngle(angle: number): number {
  const quarter = Math.round(angle / 90) * 90 + 0 // never -0
  return Math.abs(angle - quarter) <= SETTLE_DEGREES ? quarter : angle
}

export function pictureToStage({ x, y, scale, angle }: Camera, point: Point): Point {
  const { cos, sin } = direction(angle)
  return {
    x: x + (point.x * cos - point.y * sin) * scale,
    y: y + (point.x * sin + point.y * cos) * scale,
  }
}

export function stageToPicture({ x, y, scale, angle }: Camera, point: Point): Point {
  const { cos, sin } = direction(angle)
  const dx = (point.x - x) / scale
  const dy = (point.y - y) / scale
  return { x: dx * cos + dy * sin, y: dy * cos - dx * sin }
}

/** The view that shows one picture point at one stage point. */
export function placeAt(scale: number, angle: number, onPicture: Point, onStage: Point): Camera {
  const offset = pictureToStage({ x: 0, y: 0, scale, angle }, onPicture)
  return { x: onStage.x - offset.x, y: onStage.y - offset.y, scale, angle }
}

/** Zooms so that what is at `from` on the stage ends up at `to` (the same place, unless fingers moved). */
export function zoomAbout(camera: Camera, scale: number, from: Point, to: Point = from): Camera {
  const ratio = scale / camera.scale
  return { ...camera, scale, x: to.x - (from.x - camera.x) * ratio, y: to.y - (from.y - camera.y) * ratio }
}

/** Turns to an angle around a stage point. */
export function turnAbout(camera: Camera, angle: number, pivot: Point): Camera {
  return placeAt(camera.scale, angle, stageToPicture(camera, pivot), pivot)
}

/** The upright box around a turned rectangle. */
export function turnedSize({ width, height }: Size, angle: number): Size {
  const { cos, sin } = direction(angle)
  return {
    width: width * Math.abs(cos) + height * Math.abs(sin),
    height: width * Math.abs(sin) + height * Math.abs(cos),
  }
}

/** The whole picture, centered, as large as it can be at this angle. */
export function fitCamera(picture: Size, stage: Size, padding: number, angle: number): Camera {
  const box = turnedSize(picture, angle)
  const scale = Math.min(
    Math.max(1, stage.width - padding * 2) / box.width,
    Math.max(1, stage.height - padding * 2) / box.height,
  )
  return placeAt(scale, angle, { x: picture.width / 2, y: picture.height / 2 }, { x: stage.width / 2, y: stage.height / 2 })
}

/** Keeps some of the picture under the middle of the stage, so it can't be lost off screen. */
export function clampCamera(camera: Camera, picture: Size, stage: Size): Camera {
  const middle = { x: stage.width / 2, y: stage.height / 2 }
  const under = stageToPicture(camera, middle)
  const x = Math.min(picture.width, Math.max(0, under.x))
  const y = Math.min(picture.height, Math.max(0, under.y))
  return x === under.x && y === under.y ? camera : placeAt(camera.scale, camera.angle, { x, y }, middle)
}

/**
 * The visible part of the line down the picture at `pictureX`: its middle and length on the stage.
 * `margin` forgives a line that is just past the side it runs along. Null when none of it shows.
 */
export function lineOnStage(camera: Camera, pictureX: number, pictureHeight: number, stage: Size, margin: number): (Point & { length: number }) | null {
  const { cos, sin } = direction(camera.angle)
  const a = pictureToStage(camera, { x: pictureX, y: 0 })
  const b = pictureToStage(camera, { x: pictureX, y: pictureHeight })
  const marginX = margin * Math.abs(cos)
  const marginY = margin * Math.abs(sin)
  let start = 0
  let end = 1
  for (const [from, to, low, high] of [
    [a.x, b.x, -marginX, stage.width + marginX],
    [a.y, b.y, -marginY, stage.height + marginY],
  ]) {
    if (from === to) {
      if (from < low || from > high) return null
      continue
    }
    const t0 = (low - from) / (to - from)
    const t1 = (high - from) / (to - from)
    start = Math.max(start, Math.min(t0, t1))
    end = Math.min(end, Math.max(t0, t1))
  }
  if (end <= start) return null
  const half = (start + end) / 2
  return { x: a.x + (b.x - a.x) * half, y: a.y + (b.y - a.y) * half, length: (end - start) * pictureHeight * camera.scale }
}
