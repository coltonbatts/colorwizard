'use client'

/** What both Match cards share: trying another thread, pushing from it, the piece's own answer, and recording a choice. */

import { useEffect, useMemo, useRef, useState } from 'react'
import { hexToRgb } from '@/lib/color/conversions'
import { FABRIC_TARGET } from '@/lib/dmc/piece/correction'
import { besideThreads, closestInPiece, recallChoice, swapNeighbor } from '@/lib/dmc/piece/nearby'
import { PUSH_DIRECTIONS, pushThread } from '@/lib/dmc/piece/push'
import { hasChoice, pieceLabels, type Piece } from '@/lib/dmc/piece/piece'
import { rankDmcThreadsByDeltaE } from '@/lib/dmc/match'
import type { DMCThread } from '@/lib/dmc/types'
import type { BesideProps } from './Beside'
import type { PieceMatchBindings, PushRowProps } from './PieceParts'
import type { ShownThread } from './ThreadView'

/** The piece's own answer to a click: her earlier choice near here, or the closest thread already in the piece. */
export type SecondChoice =
  | { kind: 'closest'; thread: ShownThread }
  | { kind: 'nearby'; thread: ShownThread; label?: string; spotId: string }

/** What a card shows of the piece. The label and the last choice belong to one sample. */
export interface PieceMatchState {
  /** Null when the piece has nothing to add to the closest match. */
  second: SecondChoice | null
  /** A typed or saved color has no spot, so it can't be recorded. */
  hasSpot: boolean
  /** The number just recorded for the sample on the card, while it is still in the piece. */
  used: string | null
  label: string
  labels: string[]
  /** Undo would take back `used`, and nothing else. */
  canUndo: boolean
  push: PushRowProps
  /** The threads around this spot, to see the shown one against. */
  beside: Omit<BesideProps, 'shown' | 'stale'>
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

/** The thread being tried instead of the closest match, and the sample and color it was tried for. */
interface ChosenThread {
  sample: object | null
  hex: string
  thread: ShownThread
  pushed: boolean
}

/** The same color opened again is a new sample, so it starts over. */
export function chosenFor(chosen: ChosenThread | null, sample: object | null, hex: string | null): ChosenThread | null {
  return chosen && chosen.sample === sample && chosen.hex === hex ? chosen : null
}

/**
 * Her earlier choice for the clicked color near the clicked spot. None until the match for this color
 * arrives; until then `heldFor` keeps what was there.
 */
export function recalledFor(
  { piece, spot, size, correct }: Pick<PieceMatchBindings, 'piece' | 'spot' | 'size' | 'correct'>,
  hex: string | null,
  latestHex: string | null,
  catalog: readonly DMCThread[] | null,
): SecondChoice | null {
  const rgb = hex !== null && hex === latestHex ? hexToRgb(hex) : null
  const choice = rgb && piece && spot && size ? recallChoice(piece, rgb, spot, size, correct) : null
  const thread = choice && catalog?.find(({ number }) => number === choice.thread.number)
  // How far the thread is from this color, for when she shows it.
  return rgb && thread 
    ? { kind: 'nearby', thread: rankDmcThreadsByDeltaE(rgb, [thread])[0], label: choice.spot.label, spotId: choice.spot.id }
    : null
}

/** Nothing when it is the closest match too: that is one answer, not a reason to offer some other thread. */
export function secondAnswer(recalled: SecondChoice | null, closest: ShownThread | null, primary: ShownThread | null): SecondChoice | null {
  const second = recalled ?? (closest && { kind: 'closest' as const, thread: closest })
  return second && second.thread.number !== primary?.number ? second : null
}

/** What the card showed for the last sample whose match arrived. */
export interface AnsweredSample {
  pictureKey: string
  hex: string
  spot: PieceMatchBindings['spot']
  second: SecondChoice | null
  shown: ShownThread
  used: string | null
}

/**
 * What to keep on screen, dimmed, until the match for a new sample arrives, so the card changes once.
 * Whatever has left the piece since goes at once, and nothing is kept for another picture.
 */
export function heldFor(last: AnsweredSample | null, piece: Piece | null): Pick<AnsweredSample, 'second' | 'shown' | 'used'> | null {
  if (!last || last.pictureKey !== piece?.pictureKey) return null
  const { second, shown, spot, used } = last
  const stillThere = second && piece.threads.some((thread) => thread.number === second.thread.number
    && (second.kind === 'closest' || thread.spots.some(({ id }) => id === second.spotId)))
  return {
    second: stillThere ? second : null,
    shown,
    used: used !== null && spot && hasChoice(piece, used, spot) ? used : null,
  }
}

export function usePieceMatch({ match, hex, latestHex, catalog, primary, saved }: PieceMatchInput) {
  const { piece, sample, spot, size } = match
  // Each is kept with the sample it was made for, so the next sample starts clean.
  const [chosen, setChosen] = useState<ChosenThread | null>(null)
  const [typed, setTyped] = useState<{ spot: PieceMatchBindings['spot']; text: string } | null>(null)
  const [swapped, setSwapped] = useState<{ spot: PieceMatchBindings['spot']; swaps: Record<string, string> } | null>(null)
  const [used, setUsed] = useState<{ spot: PieceMatchBindings['spot']; number: string } | null>(null)

  // From the same color as the match beside it, so the two answers change together.
  const closest = useMemo(() => {
    const rgb = latestHex && hexToRgb(latestHex)
    return rgb && piece && catalog ? closestInPiece(rgb, piece, catalog) : null
  }, [catalog, latestHex, piece])
  const labels = useMemo(() => (piece ? pieceLabels(piece) : []), [piece])

  // Until the match for this color arrives, the threads on screen belong to the one before.
  const ready = !!hex && latestHex === hex
  const answeredRef = useRef<AnsweredSample | null>(null)
  const held = ready ? null : heldFor(answeredRef.current, piece)
  const current = chosenFor(chosen, sample, hex)
  // A drag can bring matches for colors on the way, and those replace the thread held.
  const heldThread = answeredRef.current?.hex === latestHex ? held?.shown : null
  const shown = hex ? current?.thread ?? saved ?? heldThread ?? primary : null
  const second = ready ? secondAnswer(recalledFor(match, hex, latestHex, catalog), closest, primary) : held?.second ?? null
  const choose = (thread: ShownThread, pushed = false) => {
    if (ready) setChosen({ sample, hex, thread, pushed })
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

  const swaps = spot && swapped?.spot === spot ? swapped.swaps : {}
  const places = piece && spot && size && shown
    ? besideThreads({ piece, at: spot, size, shown: shown.number, swaps })
    : []

  const usedNumber = spot && used?.spot === spot && piece && hasChoice(piece, used.number, spot) ? used.number : null
  const usedOnCard = ready ? usedNumber : held?.used ?? null

  useEffect(() => {
    if (ready && piece && shown) answeredRef.current = { pictureKey: piece.pictureKey, hex, spot, second, shown, used: usedNumber }
  })

  const state: PieceMatchState = {
    second,
    hasSpot: spot !== null,
    used: usedOnCard,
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
    beside: {
      neighbors: places.map(({ thread }) => thread),
      all: piece?.threads ?? [],
      fabric: piece?.correctionOn && piece.correction ? FABRIC_TARGET : null,
      onSwap: (from, to) => {
        const place = places.find(({ thread }) => thread.number === from)
        if (place) setSwapped({ spot, swaps: swapNeighbor(swaps, place.neighbor, to) })
      },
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
