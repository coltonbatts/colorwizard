/**
 * Small presentational parts for the Thread tool's memory of a piece, shared by both Match cards.
 * No catalog, storage or map imports: SimpleApp loads this on its own.
 */

import { useId, useState } from 'react'
import { THREAD_BRUSHES, type ThreadBrush } from '@/lib/dmc/piece/brush'
import type { ColorCorrection } from '@/lib/dmc/piece/piece'
import type { PieceSaveState } from './usePiece'
import styles from './piece.module.css'

const BRUSH_LABELS: Record<ThreadBrush, string> = { fine: 'Fine', stitch: 'Stitch', patch: 'Patch' }

export function BrushPicker({ brush, onChange }: { brush: ThreadBrush; onChange: (brush: ThreadBrush) => void }) {
  return (
    <div className={styles.brush} role="group" aria-label="Brush">
      <span className={styles.brushLabel} aria-hidden="true">Brush</span>
      {THREAD_BRUSHES.map((option) => (
        <button key={option} type="button" className={styles.option} aria-pressed={brush === option} onClick={() => onChange(option)}>
          {BRUSH_LABELS[option]}
        </button>
      ))}
    </div>
  )
}

/** The correction tap the next click on the picture answers. */
export type PieceTap = 'fabric' | 'black' | null

export interface CorrectColorsProps {
  correction: ColorCorrection | null
  on: boolean
  tap: PieceTap
  /** Why the last tap was refused. */
  problem: string | null
  onTap: (tap: PieceTap) => void
  onClear: (tap: 'fabric' | 'black') => void
  onToggle: (on: boolean) => void
}

const TAP_HINTS = {
  fabric: 'Now tap bare fabric or paper in the picture.',
  black: 'Now tap something black in the picture.',
}

function tapHint(tap: PieceTap, correction: ColorCorrection | null): string {
  if (tap) return TAP_HINTS[tap]
  if (!correction) return 'If the picture has a color cast, tap bare fabric, then something black if there is any. The picture itself doesn’t change.'
  return correction.black ? '' : 'If there is something black, tap that too.'
}

/** One button until it is opened, so it takes little room on a phone. Belongs in a wrapping row. */
export function CorrectColors({ correction, on, tap, problem, onTap, onClear, onToggle }: CorrectColorsProps) {
  const [open, setOpen] = useState(false)
  const bodyId = useId()

  const spot = (kind: 'fabric' | 'black', hex: string | null, disabled = false) => (
    <span className={styles.spot}>
      <button type="button" className={styles.option} aria-pressed={tap === kind} disabled={disabled} onClick={() => onTap(tap === kind ? null : kind)}>
        {hex && <i style={{ backgroundColor: hex }} aria-hidden="true" />}
        {kind === 'fabric' ? 'Tap fabric' : 'Tap black'}
      </button>
      {hex && <button type="button" className={styles.link} aria-label={`Clear ${kind}`} onClick={() => onClear(kind)}>Clear</button>}
    </span>
  )

  return (
    <>
      <button
        type="button"
        className={styles.option}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => {
          // Folding it away would hide which tap it is waiting for.
          if (open) onTap(null)
          setOpen(!open)
        }}
      >
        {on ? 'Corrected' : 'Correct colors'}
      </button>
      <div id={bodyId} className={styles.correct} role="group" aria-label="Correct colors" hidden={!open}>
        {spot('fabric', correction?.fabric ?? null)}
        {spot('black', correction?.black ?? null, !correction)}
        {correction && (
          <button type="button" className={styles.link} onClick={() => onToggle(!on)}>
            {on ? 'Use original colors' : 'Use the correction'}
          </button>
        )}
        {problem && <p className={styles.problem} role="alert">{problem}</p>}
        <p className={styles.hint} role="status">{tapHint(tap, correction)}</p>
      </div>
    </>
  )
}

export interface MatchToolsProps {
  brush: ThreadBrush
  onBrushChange: (brush: ThreadBrush) => void
  correct: CorrectColorsProps
}

/** What decides the color a click reads, above both Match cards. */
export function MatchTools({ brush, onBrushChange, correct }: MatchToolsProps) {
  return (
    <div className={styles.tools}>
      <BrushPicker brush={brush} onChange={onBrushChange} />
      <CorrectColors {...correct} />
    </div>
  )
}

const SAVE_NOTICES: Record<Exclude<PieceSaveState, 'saved'>, string> = {
  session: 'This picture can’t be recognized later, so its threads last until you open another picture or close the page.',
  failed: 'Couldn’t save this piece on this device. It’s still here until you close the page.',
  unreadable: 'Saved pieces couldn’t be read. Saving is off, and what was there has been kept.',
}

/** Says when the piece isn't being saved; nothing while it is. */
export function PieceNotice({ saveState }: { saveState: PieceSaveState }) {
  return saveState === 'saved' ? null : <p className={styles.notice} role="status">{SAVE_NOTICES[saveState]}</p>
}
