import { transfer, type Remote } from 'comlink'
import type { PixelBuffer } from '../../lib/creative-engine/types'
import { createWorkerSlot } from '../../lib/workers/slot'
import type { OpenedPicture } from './picture'

interface OpensPictures {
  open(buffer: PixelBuffer): void
}

/**
 * A worker that holds one picture. `on(picture)` hands over a copy only when the worker holds a
 * different one, so a call can never run against a picture other than the one it names.
 */
export function createPictureWorker<Api extends OpensPictures>(spawn: () => Worker) {
  const slot = createWorkerSlot<Api>(spawn)
  let holds: OpenedPicture | null = null
  return {
    async on(picture: OpenedPicture): Promise<Remote<Api>> {
      const api = slot.get() as Remote<Api>
      if (holds !== picture) {
        holds = picture
        const copy = { ...picture.buffer, data: picture.buffer.data.slice() }
        await (api as unknown as Remote<OpensPictures>).open(transfer(copy, [copy.data.buffer]))
      }
      return api
    },
    /** Stops whatever it is doing. Calls still waiting never answer. */
    restart() {
      slot.reset()
      holds = null
    },
  }
}
