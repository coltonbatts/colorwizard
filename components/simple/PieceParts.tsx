/**
 * Small presentational parts for the Thread tool's memory of a piece, shared by both Match cards.
 * No catalog, storage or map imports: SimpleApp loads this on its own.
 */

import { useEffect, useId, useRef, useState, type Ref } from 'react'
import { formatCatalogDeltaE00 } from '@/lib/colorSemantics'
import { THREAD_BRUSHES, type RGB, type ThreadBrush } from '@/lib/dmc/piece/brush'
import { threadsByValue } from '@/lib/dmc/piece/list'
import { MAX_LABEL, type ColorCorrection, type Piece } from '@/lib/dmc/piece/piece'
import { PUSH_DIRECTIONS, type PushDirection } from '@/lib/dmc/piece/push'
import { describeThreadFit } from '@/lib/dmc/threadFit'
import Beside from './Beside'
import type { ShownThread } from './ThreadView'
import type { PieceSaveState } from './usePiece'
import type { PieceMatchState, SecondChoice } from './usePieceMatch'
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

/** The open picture's piece, as SimpleApp hands it to both Match cards. */
export interface PieceMatchBindings {
  piece: Piece | null
  /** The sample on screen, whether clicked, typed or saved. A new object each time a color is opened. */
  sample: object | null
  /** Where the color was clicked, 0..1, and the color as sampled. A new object for each sample. */
  spot: { x: number; y: number; hex: string } | null
  /** Takes the picture's cast out of a sampled color. */
  correct: (rgb: RGB) => RGB
  /** The whole picture, in pixels. */
  size: { width: number; height: number } | null
  onUse: (thread: ShownThread, label: string) => void
  /** Undo would take back this thread's choice at the current spot, and nothing else. */
  canUndo: (number: string) => boolean
  onUndo: () => void
}

export interface SecondAnswerProps {
  /** closest: the nearest color in the piece. nearby: what she chose for this color close by. */
  kind: 'closest' | 'nearby'
  thread: ShownThread
  label?: string
  pressed: boolean
  /** It belongs to the color before this one. Kept focusable, so the keyboard keeps its place. */
  stale: boolean
  onChoose: () => void
}

/** Said of a remembered choice in place of any rating. */
const HER_CHOICE = 'Your choice for this color'

/**
 * The piece's own answer to a click. It gives only the short fit label, because the full sentence is
 * written for the closest thread in the catalog. A remembered choice is hers, so nothing is said about its color.
 */
export function SecondAnswer({ kind, thread, label, pressed, stale, onChoose }: SecondAnswerProps) {
  const fit = kind === 'closest' ? describeThreadFit(thread.deltaE00, thread.colorConfidence) : null
  return (
    <button type="button" className={styles.second} aria-pressed={pressed} aria-disabled={stale} onClick={() => { if (!stale) onChoose() }}>
      <i style={{ backgroundColor: thread.hex }} aria-hidden="true" />
      <span className={styles.secondKind}>{kind === 'closest' ? 'Closest in this piece' : 'Used nearby'}</span>
      <span className={styles.secondThread}>
        <strong>DMC {thread.number}</strong>
        <span className={styles.secondName}> {thread.name}</span>
        {label && <span className={styles.secondLabel}> · {label}</span>}
        {fit && thread.colorConfidence === 'approximate' && <small> · approximate color</small>}
      </span>
      <span className={styles.secondFit}>
        {fit ? <><b>{fit.label}</b> <span className={styles.metric}>{formatCatalogDeltaE00(thread.deltaE00)}</span></> : HER_CHOICE}
      </span>
    </button>
  )
}

const PUSH_LABELS: Record<PushDirection, string> = {
  lighter: 'Lighter', darker: 'Darker', brighter: 'Brighter', grayer: 'Grayer', warmer: 'Warmer', cooler: 'Cooler',
}

export interface PushRowProps {
  /** Directions with a thread to go to. None while a new match loads. */
  available: readonly PushDirection[]
  /** The thread shown came from a push and isn't the closest match. */
  pushed: boolean
  onPush: (direction: PushDirection) => void
  onReset: () => void
}

/** Moves the shown thread to the next one that way. Unavailable buttons stay focusable, so the keyboard keeps its place. */
export function PushRow({ available, pushed, onPush, onReset }: PushRowProps) {
  const buttonsRef = useRef<HTMLDivElement>(null)
  return (
    <div className={styles.push} role="group" aria-label="Push">
      <div className={styles.pushHead}>
        <span aria-hidden="true">Push</span>
        {pushed && (
          <button
            type="button"
            className={styles.link}
            onClick={() => {
              onReset()
              // This button goes away, so hand the keyboard to the row it belongs to.
              buttonsRef.current?.querySelector('button')?.focus({ preventScroll: true })
            }}
          >
            Back to closest
          </button>
        )}
      </div>
      <div ref={buttonsRef} className={styles.pushButtons}>
        {PUSH_DIRECTIONS.map((direction) => {
          const off = !available.includes(direction)
          return (
            <button key={direction} type="button" aria-disabled={off} onClick={() => { if (!off) onPush(direction) }}>
              {PUSH_LABELS[direction]}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * How close the shown thread is. The full sentence is written for the closest match, so any other
 * thread gets the short label, and her own earlier choice is not rated.
 */
export function ShownFit({ shown, primary, second }: { shown: ShownThread; primary: ShownThread; second: SecondChoice | null }) {
  if (second?.kind === 'nearby' && second.thread.number === shown.number) return <b>{HER_CHOICE}</b>
  const fit = describeThreadFit(shown.deltaE00, shown.colorConfidence)
  return shown.number === primary.number
    ? <><b>{fit.label}.</b> {fit.detail}</>
    : <><b>{fit.label}</b> {formatCatalogDeltaE00(shown.deltaE00)}</>
}

export interface UseInPieceProps {
  disabled: boolean
  /** The number just recorded for this sample. */
  used: string | null
  label: string
  /** Labels already used in the piece. */
  labels: string[]
  canUndo: boolean
  onLabel: (label: string) => void
  onUse: (label: string) => void
  onUndo: () => void
}

export function UseInPiece({ disabled, used, label, labels, canUndo, onLabel, onUse, onUndo }: UseInPieceProps) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // The picture can't take the focus, so a phone could keep its keyboard up over it. On the way up, so
  // nothing moves under the finger, and before the sample turns the field off.
  useEffect(() => {
    const onRelease = (event: PointerEvent) => {
      if (event.pointerType === 'touch' && event.target instanceof HTMLCanvasElement) inputRef.current?.blur()
    }
    document.addEventListener('pointerup', onRelease, true)
    return () => document.removeEventListener('pointerup', onRelease, true)
  }, [])
  const typed = label.trim().toLowerCase()
  return (
    <form
      className={styles.use}
      onSubmit={(event) => {
        event.preventDefault()
        // Puts a touch keyboard away. With a real keyboard the field keeps its place.
        if (window.matchMedia('(pointer: coarse)').matches) inputRef.current?.blur()
        if (!disabled) onUse(label)
      }}
    >
      <button ref={buttonRef} type="submit" className={styles.useButton} disabled={disabled}>Use in this piece</button>
      <div className={styles.added}>
        <p role="status">{used && `DMC ${used} added to this piece.`}</p>
        {used && canUndo && (
          <button
            type="button"
            className={styles.link}
            onClick={() => {
              onUndo()
              // This button goes away, so hand the keyboard back to the one that brought it.
              buttonRef.current?.focus({ preventScroll: true })
            }}
          >
            Undo
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        className={styles.label}
        type="text"
        value={label}
        maxLength={MAX_LABEL}
        disabled={disabled}
        aria-label="Label (optional)"
        placeholder="Label (optional)"
        autoComplete="off"
        onChange={(event) => onLabel(event.target.value)}
      />
      {labels.length > 0 && (
        <div className={styles.labels} role="group" aria-label="Earlier labels">
          {labels.map((earlier) => {
            const pressed = earlier.toLowerCase() === typed
            return (
              <button key={earlier} type="button" className={styles.option} aria-pressed={pressed} disabled={disabled} onClick={() => onLabel(pressed ? '' : earlier)}>
                {earlier}
              </button>
            )
          })}
        </div>
      )}
    </form>
  )
}

export interface PieceChoiceProps {
  match: PieceMatchState
  /** The closest match in the whole catalog. */
  primary: ShownThread
  shown: ShownThread
  /** The match on screen belongs to the color before this one. */
  stale: boolean
  onChoose: (thread: ShownThread) => void
}

/** The second answer, Push, Beside and "Use in this piece", the same in both Match cards. */
export function PieceChoice({ match, primary, shown, stale, onChoose }: PieceChoiceProps) {
  const { second, hasSpot, push, beside, onUse, ...use } = match
  const pressed = second?.thread.number === shown.number
  // A phone has room for one: what was added while its thread is shown, otherwise the second answer if there is one.
  const added = use.used === null ? 'none' : use.used === shown.number || !second ? 'shown' : 'other'
  return (
    <div className={styles.choice} data-added={added}>
      {second && (
        <SecondAnswer
          kind={second.kind}
          thread={second.thread}
          label={second.kind === 'nearby' ? second.label : undefined}
          pressed={pressed}
          stale={stale}
          onChoose={() => onChoose(pressed ? primary : second.thread)}
        />
      )}
      <PushRow {...push} />
      <Beside shown={shown} stale={stale} {...beside} />
      <UseInPiece {...use} disabled={stale || !hasSpot} onUse={(label) => onUse(shown, label)} />
    </div>
  )
}

export interface PieceStripProps {
  piece: Piece
  onSeeAll: () => void
  /** "See all", so closing the list can hand the keyboard back to it. */
  seeAllRef?: Ref<HTMLButtonElement>
  /** Takes back continuing a saved piece. Only while that was the last change. */
  onUndo?: () => void
  /** The list's code couldn't be downloaded. */
  listFailed?: boolean
}

/** The threads used so far, light to dark. */
export function PieceStrip({ piece, onSeeAll, seeAllRef, onUndo, listFailed = false }: PieceStripProps) {
  if (piece.threads.length === 0) return null
  return (
    <section className={styles.strip} aria-label="This piece">
      <h3>This piece ({piece.threads.length})</h3>
      <div className={styles.stripColors} aria-hidden="true">
        {threadsByValue(piece).map((thread) => <i key={thread.number} style={{ backgroundColor: thread.hex }} />)}
      </div>
      {onUndo && <button type="button" className={styles.link} onClick={onUndo}>Undo</button>}
      <button ref={seeAllRef} type="button" className={styles.link} onClick={onSeeAll}>See all</button>
      {listFailed && <p className={styles.problem} role="alert">Couldn’t open the list. Check your connection and try again.</p>}
    </section>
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
