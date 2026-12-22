/** Where a piece's spots fall on the stage. Pure and React-free. */

import type { PieceSpot } from './piece'

type Place = Pick<PieceSpot, 'x' | 'y'>

interface Size {
  width: number
  height: number
}

/** The picture's origin on the stage, and stage pixels per picture pixel. */
interface View {
  x: number
  y: number
  scale: number
}

/** A spot is the corner of the pixel that was clicked; this is that pixel's middle. */
export function spotOnStage(spot: Place, picture: Size, view: View): { x: number; y: number } {
  return {
    x: view.x + (spot.x * picture.width + 0.5) * view.scale,
    y: view.y + (spot.y * picture.height + 0.5) * view.scale,
  }
}

export function anySpotInView(spots: readonly Place[], picture: Size, view: View, stage: Size): boolean {
  return spots.some((spot) => {
    const { x, y } = spotOnStage(spot, picture, view)
    return x >= 0 && y >= 0 && x <= stage.width && y <= stage.height
  })
}
