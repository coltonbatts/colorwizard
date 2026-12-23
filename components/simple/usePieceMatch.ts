'use client'

/** What both Match cards share: trying another thread, pushing from it, the piece's own answer, and recording a choice. */

import { useMemo, useState } from 'react'
import { hexToRgb } from '@/lib/color/conversions'
import { closestInPiece } from '@/lib/dmc/piece/nearby'
import { PUSH_DIRECTIONS, pushThread } from '@/lib/dmc/piece/push'
import { hasChoice, pieceLabels } from '@/lib/dmc/piece/piece'
import { rankDmcThreadsByDeltaE } from '@/lib/dmc/match'
import type { DMCThread } from '@/lib/dmc/types'
import type { PieceMatchBindings, PushRowProps } from './PieceParts'
import type { ShownThread } from './ThreadView'

/** What a card shows of the piece. The label and the last choice belong to one sample. */
export interface PieceMatchState {
  /** The closest thread already in the piece. */
  closest: ShownThread | null
  /** A typed or saved color has no spot, so it can't be recorded. */
  hasSpot: boolean
  /** The number just recorded for this sample, while it is still in the piece. */
  used: string | null
  label: string
  labels: string[]
  /** Undo would take back `used`, and nothing else. */
  canUndo: boolean
  push: PushRowProps
  onLabel: (label: string) => void
  onUse: (thread: ShownThread, label: string) => void
  onUndo: () => void
}

export interface PieceMatchInput {
  match: PieceMatchBindings
  /** The color being matched. */
  hex: string | null
  /** The color the match on screen belongs to, which is an earlier one while the next arrives. */
  latestHex: string | null
  catalog: readonly DMCThread[] | null
  /** The closest match in the catalog. */
  primary: ShownThread | null
  /** The thread of the saved color being viewed, shown first. */
  saved?: ShownThread
}

export function usePieceMatch({ match, hex, latestHex, catalog, primary, saved }: PieceMatchInput) {
  const { piece, spot } = match
  // Each is kept with the sample it was made for, so the next sample starts clean.
  const [chosen, setChosen] = useState<{ hex: string; spot: PieceMatchBindings['spot']; thread: ShownThread; pushed: boolean } | null>(null)
  const [typed, setTyped] = useState<{ spot: PieceMatchBindings['spot']; text: string } | null>(null)
  const [used, setUsed] = useState<{ spot: PieceMatchBindings['spot']; number: string } | null>(null)

  // From the same color as the match beside it, so the two answers change together.
  const closest = useMemo(() => {
    const rgb = latestHex && hexToRgb(latestHex)
    return rgb && piece && catalog ? closestInPiece(rgb, piece, catalog) : null
  }, [catalog, latestHex, piece])
  const labels = useMemo(() => (piece ? pieceLabels(piece) : []), [piece])

  /** The thread being tried instead of the closest match, for this sample only. */
  const current = chosen && chosen.hex === hex && chosen.spot === spot ? chosen : null
  const shown = hex ? current?.thread ?? saved ?? primary : null
  // Until the match for this color arrives, the threads on screen belong to the one before.
  const ready = !!hex && latestHex === hex
  const choose = (thread: ShownThread, pushed = false) => {
    if (ready) setChosen({ hex, spot, thread, pushed })
  }

  const shownNumber = shown?.number
  // Six passes over the catalog, so once for each thread shown.
  const nextThreads = useMemo(() => {
    const from = catalog?.find((thread) => thread.number === shownNumber)
    return new Map(PUSH_DIRECTIONS.flatMap((direction) => {
      const next = from && catalog ? pushThread(from, direction, catalog) : null
      return next ? [[direction, next] as const] : []
    }))
  }, [catalog, shownNumber])

  const usedNumber = spot && used?.spot === spot && piece && hasChoice(piece, used.number, spot) ? used.number : null
  const state: PieceMatchState = {
    closest,
    hasSpot: spot !== null,
    used: usedNumber,
    label: spot && typed?.spot === spot ? typed.text : '',
    labels,
    canUndo: usedNumber !== null && match.canUndo(usedNumber),
    push: {
      available: ready ? [...nextThreads.keys()] : [],
      pushed: !!current?.pushed && current.thread.number !== primary?.number,
      onPush: (direction) => {
        const next = nextThreads.get(direction)
        const rgb = hex && hexToRgb(hex)
        if (next && rgb) choose(rankDmcThreadsByDeltaE(rgb, [next])[0], true)
      },
      onReset: () => { if (primary) choose(primary) },
    },
    onLabel: (text) => setTyped({ spot, text }),
    onUse: (thread, label) => {
      if (!spot) return
      match.onUse(thread, label)
      setUsed({ spot, number: thread.number })
      setTyped(null)
    },
    onUndo: () => {
      match.onUndo()
      setUsed(null)
    },
  }

  return {
    state,
    shown,
    choose: (thread: ShownThread) => choose(thread),
  }
}
