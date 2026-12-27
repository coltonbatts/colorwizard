/** Where a piece's spots fall on the stage. Pure and React-free. */

import { pictureToStage, type Camera, type Size } from '@/lib/pictureView/camera'
import type { PieceSpot } from './piece'

type Place = Pick<PieceSpot, 'x' | 'y'>

/** A spot is the corner of the pixel that was clicked; this is that pixel's middle. */
export function spotOnStage(spot: Place, picture: Size, view: Camera): { x: number; y: number } {
  return pictureToStage(view, { x: spot.x * picture.width + 0.5, y: spot.y * picture.height + 0.5 })
}

export function anySpotInView(spots: readonly Place[], picture: Size, view: Camera, stage: Size): boolean {
  return spots.some((spot) => {
    const { x, y } = spotOnStage(spot, picture, view)
    return x >= 0 && y >= 0 && x <= stage.width && y <= stage.height
  })
}
