/**
 * Thread Map cleanup: the shared engine's label cleanup at the Thread Map's detail presets, so
 * both the color repaint and the B&W Fabric Transfer Outline stay clean and stitchable.
 */

import type { DMCThread } from '../types'
import { CLEANUP_PROFILES, cleanupLabels } from '../../creative-engine/cleanup'
import type { ThreadMapDetail } from './types'

export { countSlotRegions } from '../../creative-engine/cleanup'

/** Returns a cleaned copy of `initialSlot`. Transparent pixels (`NO_THREAD`) are preserved unchanged. */
export function smoothSlotMap(
  initialSlot: Uint8Array,
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  threads: readonly DMCThread[],
  detail: ThreadMapDetail,
): Uint8Array {
  return cleanupLabels(initialSlot, rgba, width, height, threads, CLEANUP_PROFILES[detail])
}
