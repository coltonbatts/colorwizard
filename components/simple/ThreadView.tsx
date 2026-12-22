'use client'

/**
 * The thread on its own, for a phone held in one hand: tap the picture, read the DMC number
 * at the bottom of the screen. The thread, the piece's own answer and "Use in this piece" need no
 * scrolling, and the card keeps one height so the picture doesn't move between samples. Trying
 * another thread keeps the sampled color beside it.
 */

import { useEffect, useState } from 'react'
import { getColorName } from '@/lib/colorNaming'
import type { SaveInput, SavedColor } from '@/lib/colorLibrary'
import { closeThreads, describeThreadFit } from '@/lib/dmc/threadFit'
import type { ColorConfidence, ThreadMatchResult } from '@/lib/dmc/types'
import BasisNote from './BasisNote'
import FlossImage from './FlossImage'
import { PieceChoice, type PieceMatchBindings } from './PieceParts'
import { SETTLE_MS, useCopy, useDmcCatalog, useSettled, useThreadMatch } from './readoutHooks'
import { usePieceMatch, type PieceMatchState } from './usePieceMatch'
import styles from './simple.module.css'

/** A catalog match or a saved thread: what the card needs from either. */
export interface ShownThread {
  number: string
  name: string
  hex: string
  deltaE00: number
  colorConfidence: ColorConfidence
}

interface ThreadCardProps {
  /** The sampled color. */
  hex: string
  /** The color had the picture's cast taken out, so it isn't the picture's own. */
  corrected?: boolean
  /** The match to show, held from the previous sample while the next one arrives. */
  threads: ThreadMatchResult | null
  shown: ShownThread | null
  pieceMatch: PieceMatchState
  stale: boolean
  failed: boolean
  copied: boolean
  saveLabel: string
  canSave: boolean
  onCopy: () => void
  onSave: () => void
  onChoose: (thread: ShownThread) => void
}

/** The card itself, with no lookups, so its markup can be tested. */
export function ThreadCard({ hex, corrected = false, threads, shown, pieceMatch, stale, failed, copied, saveLabel, canSave, onCopy, onSave, onChoose }: ThreadCardProps) {
  if (!threads || !shown) {
    return <p className={styles.threadWaiting} role={failed ? 'alert' : 'status'}>{failed ? 'Thread matches are unavailable.' : 'Matching…'}</p>
  }

  const fit = describeThreadFit(shown.deltaE00, shown.colorConfidence)
  const choices = [threads.primary, ...closeThreads(threads)]
  const ladder = threads.familyLadder

  return (
    <section className={`${styles.threadCard} ${stale ? styles.stale : ''}`} aria-label="Thread" aria-busy={stale}>
      <button type="button" className={styles.threadCopy} onClick={onCopy} disabled={stale} title="Copy DMC number">
        <span className={styles.threadCompare} role="img" aria-label={`${corrected ? 'Corrected' : 'Sampled'} ${hex}, DMC ${shown.number} ${shown.hex}`}>
          <i style={{ backgroundColor: hex }} />
          <i style={{ backgroundColor: shown.hex }}><FlossImage hex={shown.hex} className={styles.threadSkein} /></i>
        </span>
        <span className={styles.threadName}>
          <strong>DMC {shown.number}</strong>
          <small>
            {shown.name}
            {shown.colorConfidence === 'approximate' && ' · approximate color'}
          </small>
        </span>
        <em>{copied ? 'Copied' : 'Copy'}</em>
      </button>

      <PieceChoice match={pieceMatch} primary={threads.primary} shown={shown} stale={stale} onChoose={onChoose} />
      <button type="button" className={styles.threadSave} onClick={onSave} disabled={!canSave} aria-live="polite">{saveLabel}</button>

      <p className={styles.threadFit}><b>{fit.label}.</b> {fit.detail}</p>

      <div className={styles.threadChoices} role="group" aria-label="Also close">
        {choices.map((thread) => (
          <button key={thread.id} type="button" className={styles.chip} aria-pressed={thread.number === shown.number} onClick={() => onChoose(thread)} title={`DMC ${thread.number} · ${thread.name}`}>
            <i style={{ backgroundColor: thread.hex }} aria-hidden="true" />
            {thread.number}
          </button>
        ))}
      </div>

      {ladder.length > 1 && (
        <div className={styles.threadLadder} role="group" aria-label="Light to dark">
          {ladder.map((thread) => (
            <button
              key={thread.id}
              type="button"
              aria-pressed={thread.number === shown.number}
              style={{ backgroundColor: thread.hex }}
              onClick={() => onChoose(thread)}
              title={`DMC ${thread.number} · ${thread.name}`}
              aria-label={`DMC ${thread.number}, ${thread.name}`}
            />
          ))}
        </div>
      )}

      <BasisNote topic="thread" />
    </section>
  )
}

interface ThreadViewProps {
  hex: string
  corrected: boolean
  /** The saved color being viewed; its saved thread is shown first. */
  savedColor: SavedColor | null
  /** A saved color with this same hex, if any. */
  existing: SavedColor | null
  canSave: boolean
  onSave: (result: Pick<SaveInput, 'name' | 'thread'>) => unknown
  pieceMatch: PieceMatchBindings
}

export default function ThreadView({ hex, corrected, savedColor, existing, canSave, onSave, pieceMatch }: ThreadViewProps) {
  const settledHex = useSettled(hex, SETTLE_MS)
  const { threads, failed, latest, latestHex } = useThreadMatch(hex, settledHex)
  const { catalog } = useDmcCatalog()
  const { state: pieceState, chosen, choose } = usePieceMatch({ match: pieceMatch, hex, latestHex, catalog: catalog?.threads ?? null })
  const { copied, copy } = useCopy()
  const [named, setNamed] = useState<{ hex: string; name: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    getColorName(settledHex)
      .then((result) => { if (!cancelled) setNamed({ hex: settledHex, name: result.name }) })
      .catch(() => { if (!cancelled) setNamed({ hex: settledHex, name: '' }) })
    return () => { cancelled = true }
  }, [settledHex])

  const stale = !threads && !failed
  const savedThread = savedColor?.hex === hex ? savedColor.attachments.thread : undefined
  const shown = chosen ?? savedThread ?? latest?.primary ?? null
  const alreadySaved = !!shown && existing?.attachments.thread?.number === shown.number
  const ready = !stale && named?.hex === hex

  return (
    <ThreadCard
      hex={hex}
      corrected={corrected}
      threads={failed ? null : latest}
      shown={shown}
      pieceMatch={pieceState}
      stale={stale}
      failed={failed}
      copied={!!shown && copied === shown.number}
      saveLabel={alreadySaved ? 'Saved' : existing ? 'Update' : 'Save'}
      canSave={canSave && ready && !alreadySaved}
      onCopy={() => { if (shown) void copy(shown.number) }}
      onSave={() => {
        if (!shown) return
        onSave({
          name: named?.name ?? '',
          thread: { number: shown.number, name: shown.name, hex: shown.hex, deltaE00: shown.deltaE00, colorConfidence: shown.colorConfidence },
        })
      }}
      onChoose={choose}
    />
  )
}
