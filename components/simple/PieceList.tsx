/**
 * Every thread in the open piece, to look over and correct, and the way to carry on with a saved
 * piece on another copy of the picture. No storage: SimpleApp hands in the piece and the changes.
 */

import { useEffect, useId, useRef, useState, type Ref } from 'react'
import { groupPiece, pieceListText, type PieceOrder } from '@/lib/dmc/piece/list'
import { isLastRemoval, MAX_LABEL, pieceLabels, relabelSpot, removeSpot, removeThread, type Piece, type PieceSpot } from '@/lib/dmc/piece/piece'
import { useCopy } from './readoutHooks'
import styles from './piece.module.css'

const countOf = (count: number, thing: string) => `${count} ${thing}${count === 1 ? '' : 's'}`

type KeyboardStop = 'input' | 'button'

interface SpotLabelProps {
  spot: PieceSpot
  name: string
  /** `next` is where the keyboard is headed: this field after Enter, or the next control after Tab. */
  onChange: (label: string, next: KeyboardStop | null) => void
}

/** Kept when she leaves the field, in whatever way. */
function SpotLabel({ spot, name, onChange }: SpotLabelProps) {
  const [draft, setDraft] = useState(spot.label ?? '')
  const savedRef = useRef(draft)
  const save = (next: KeyboardStop | null = null) => {
    const label = draft.trim()
    if (label === savedRef.current) return
    savedRef.current = label
    onChange(label, next)
  }
  const saveRef = useRef(save)
  saveRef.current = save
  // A tap on the picture closes the list before the field hears that it lost the focus.
  useEffect(() => () => saveRef.current(), [])

  return (
    <form className={styles.spotForm} onSubmit={(event) => { event.preventDefault(); save('input') }}>
      <input
        className={styles.label}
        type="text"
        value={draft}
        maxLength={MAX_LABEL}
        aria-label={name}
        placeholder="Label (optional)"
        autoComplete="off"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => save(event.relatedTarget && 'button')}
      />
    </form>
  )
}

export interface PieceListProps {
  piece: Piece
  order: PieceOrder
  onOrder: (order: PieceOrder) => void
  onRelabel: (spotId: string, label: string) => void
  onRemoveSpot: (spotId: string) => void
  onRemoveThread: (number: string) => void
  /** One thread's number, or null to take its spots off the picture. */
  onShowSpots: (number: string | null) => void
  onCopy: () => void
  copied?: boolean
  /** The thread whose spots are on the picture. */
  shownSpots: string | null
}

export function PieceList({ piece, order, onOrder, onRelabel, onRemoveSpot, onRemoveThread, onShowSpots, onCopy, copied = false, shownSpots }: PieceListProps) {
  const id = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const nextRef = useRef<{ spotId: string; stop: KeyboardStop } | null>(null)
  const [open, setOpen] = useState<readonly string[]>([])
  const groups = groupPiece(piece, order)

  // A new label can move a spot to another group, which would drop the keyboard's place.
  useEffect(() => {
    const next = nextRef.current
    if (!next) return
    nextRef.current = null
    // The browser is still moving the focus, so look once it is done.
    window.requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return
      const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-spot]') ?? [])
      rows.find((row) => row.dataset.spot === next.spotId)?.querySelector<HTMLElement>(next.stop)?.focus()
    })
  }, [piece])

  if (groups.length === 0) return <p className={styles.listEmpty}>No threads in this piece.</p>

  return (
    <div ref={listRef} className={styles.list}>
      <div className={styles.listTools}>
        <div className={styles.brush} role="group" aria-label="Order">
          <button type="button" className={styles.option} aria-pressed={order === 'value'} onClick={() => onOrder('value')}>Light to dark</button>
          <button type="button" className={styles.option} aria-pressed={order === 'label'} onClick={() => onOrder('label')}>By label</button>
        </div>
        <button type="button" className={styles.link} onClick={onCopy}>{copied ? 'Copied' : 'Copy list'}</button>
      </div>

      {groups.map((group, groupIndex) => (
        <section key={group.label ?? ''} aria-label={order === 'value' ? 'Threads, light to dark' : group.label ?? 'No label'}>
          {order === 'label' && <h3 className={styles.groupLabel}>{group.label ?? 'No label'}</h3>}
          <ul className={styles.rows}>
            {group.rows.map(({ thread, spots }) => {
              const dmc = `DMC ${thread.number}`
              const opened = open.includes(thread.number)
              const spotsId = `${id}-${groupIndex}-${thread.number}`
              const shown = shownSpots === thread.number
              const labels = order === 'value' ? pieceLabels({ threads: [thread] }) : []
              return (
                <li key={thread.number} className={styles.row}>
                  <i style={{ backgroundColor: thread.hex }} aria-hidden="true" />
                  <div className={styles.rowText}>
                    <p>
                      <strong>{dmc}</strong> {thread.name}
                      {thread.colorConfidence === 'approximate' && ' · approximate color'}
                    </p>
                    {labels.length > 0 && <p className={styles.rowLabels}>{labels.join(', ')}</p>}
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        className={styles.link}
                        aria-expanded={opened}
                        aria-controls={spotsId}
                        onClick={() => setOpen(opened ? open.filter((number) => number !== thread.number) : [...open, thread.number])}
                      >
                        {spots.length < thread.spots.length ? `${spots.length} of ${countOf(thread.spots.length, 'spot')}` : countOf(spots.length, 'spot')}
                      </button>
                      <button type="button" className={styles.link} aria-pressed={shown} aria-label={`Show on picture, ${dmc}`} onClick={() => onShowSpots(shown ? null : thread.number)}>
                        Show on picture
                      </button>
                      <button type="button" className={styles.link} aria-label={`Remove ${dmc}`} onClick={() => onRemoveThread(thread.number)}>
                        Remove
                      </button>
                    </div>
                  </div>
                  <ul id={spotsId} className={styles.spots} hidden={!opened}>
                    {opened && spots.map((spot) => {
                      const name = `spot ${thread.spots.indexOf(spot) + 1} of ${dmc}`
                      return (
                        <li key={spot.id} data-spot={spot.id}>
                          <i style={{ backgroundColor: spot.hex }} aria-hidden="true" />
                          <SpotLabel
                            // Shows a label changed elsewhere, such as by Undo.
                            key={spot.label ?? ''}
                            spot={spot}
                            name={`Label for ${name}`}
                            onChange={(label, next) => {
                              nextRef.current = next && { spotId: spot.id, stop: next }
                              onRelabel(spot.id, label)
                            }}
                          />
                          <button type="button" className={styles.link} aria-label={`Remove spot, ${name}`} onClick={() => onRemoveSpot(spot.id)}>Remove spot</button>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

export interface PieceListPanelProps {
  piece: Piece
  canUndo: boolean
  shownSpots: string | null
  onUpdate: (change: (piece: Piece) => Piece) => void
  onUndo: () => void
  onShowSpots: (number: string | null) => void
  onBack: () => void
}

/** The list in place of the Match card. Undo is here only for a removal that was the piece's last change. */
export function PieceListPanel({ piece, canUndo, shownSpots, onUpdate, onUndo, onShowSpots, onBack }: PieceListPanelProps) {
  const [order, setOrder] = useState<PieceOrder>('value')
  const [removal, setRemoval] = useState<{ text: string; at: number } | null>(null)
  const { copied, copy } = useCopy()
  const rootRef = useRef<HTMLElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const listText = pieceListText(piece)
  const removed = isLastRemoval(piece, removal) ? removal : null

  useEffect(() => {
    // Both hosts put the list straight in their scroller, which may be part way down the card.
    rootRef.current?.parentElement?.scrollTo(0, 0)
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  // The button that removed it is gone, so the keyboard goes to the one that brings it back.
  useEffect(() => {
    if (removal) (undoRef.current ?? headingRef.current)?.focus({ preventScroll: true })
  }, [removal])

  const remove = (text: string, change: (piece: Piece, at: number) => Piece) => {
    const at = Date.now()
    onUpdate((current) => change(current, at))
    setRemoval({ text, at })
  }

  /** The label field in use, when `target` is another button: leaving it saves it, which can move that button. */
  const fieldLeftFor = (target: EventTarget) => {
    const field = document.activeElement
    const button = (target as Element).closest('button')
    return button && field instanceof HTMLInputElement && rootRef.current?.contains(field) ? { field, button } : null
  }

  return (
    <section
      ref={rootRef}
      className={styles.listPanel}
      aria-label="This piece"
      // So the label is saved on the click and not before it, when the button would still be under way.
      onMouseDown={(event) => { if (fieldLeftFor(event.target)) event.preventDefault() }}
      onClickCapture={(event) => {
        const left = fieldLeftFor(event.target)
        // Undo first: it is for the removal, not for this label.
        if (left && left.button !== undoRef.current) left.field.blur()
      }}
    >
      <header className={styles.listHead}>
        <button type="button" className={styles.option} onClick={onBack}>Back</button>
        <h2 ref={headingRef} tabIndex={-1}>This piece ({piece.threads.length})</h2>
        <div className={styles.removed} data-empty={!removed}>
          <p role="status">{removed?.text}</p>
          {removed && canUndo && (
            <button
              ref={undoRef}
              type="button"
              className={styles.link}
              onClick={() => {
                onUndo()
                setRemoval(null)
                headingRef.current?.focus({ preventScroll: true })
              }}
            >
              Undo
            </button>
          )}
        </div>
      </header>
      <PieceList
        piece={piece}
        order={order}
        onOrder={setOrder}
        onRelabel={(spotId, label) => onUpdate((current) => relabelSpot(current, spotId, label, Date.now()))}
        onRemoveSpot={(spotId) => {
          const number = piece.threads.find((thread) => thread.spots.some((spot) => spot.id === spotId))?.number
          remove(`Removed a spot from DMC ${number}.`, (current, at) => removeSpot(current, spotId, at))
        }}
        onRemoveThread={(number) => remove(`Removed DMC ${number}.`, (current, at) => removeThread(current, number, at))}
        onShowSpots={onShowSpots}
        onCopy={() => void copy(listText)}
        copied={copied === listText}
        shownSpots={shownSpots}
      />
    </section>
  )
}

export interface ContinuePieceProps {
  /** `changed` is when it last changed, as text, which tells pieces with the same picture name apart. */
  pieces: readonly { piece: Piece; changed: string }[]
  /** The open picture has a correction of its own, which stays. */
  keepsCorrection: boolean
  onChoose: (pictureKey: string) => void
  /** What opens it, so Undo can hand the keyboard back to it. */
  summaryRef?: Ref<HTMLElement>
}

/** For a picture with no threads yet, such as an edited copy of one she already worked from. */
export function ContinuePiece({ pieces, keepsCorrection, onChoose, summaryRef }: ContinuePieceProps) {
  if (pieces.length === 0) return null
  return (
    <details className={styles.continue}>
      <summary ref={summaryRef}>Continue a saved piece</summary>
      <p>{keepsCorrection ? 'Copies its threads to this picture.' : 'Copies its threads and color correction to this picture.'} The saved piece stays as it is.</p>
      <ul className={styles.rows}>
        {pieces.map(({ piece, changed }) => (
          <li key={piece.pictureKey}>
            <button type="button" className={styles.continueButton} onClick={() => onChoose(piece.pictureKey)}>
              <span>{piece.pictureName}</span> <small>{`${countOf(piece.threads.length, 'thread')} · ${changed}`}</small>
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}
