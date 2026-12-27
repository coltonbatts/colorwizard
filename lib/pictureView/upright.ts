/**
 * Draws at a point of a turned picture without turning what is drawn, so numbers stay readable.
 * The context has already been turned by `angle`. An upright picture is drawn exactly as before.
 */
export function drawUpright(
  ctx: CanvasRenderingContext2D,
  angle: number,
  x: number,
  y: number,
  draw: (x: number, y: number) => void,
) {
  if (angle === 0) {
    draw(x, y)
    return
  }
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(-angle * Math.PI / 180)
  draw(0, 0)
  ctx.restore()
}
