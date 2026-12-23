/**
 * The shown thread against the ones already used near this spot, as flat color. The colors touch,
 * with no line or number on them, because an edge between two colors changes how they look together.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { threadsByValue } from '@/lib/dmc/piece/list'
import type { PieceThread } from '@/lib/dmc/piece/piece'
import type { ShownThread } from './ThreadView'
import styles from './piece.module.css'

export interface BesideProps {
  shown: Pick<ShownThread, 'number' | 'hex'>
  /** Nearest first. */
  neighbors: readonly PieceThread[]
  /** Every thread in the piece, to swap in. */
  all: readonly PieceThread[]
  /** The color of bare fabric, or null while it isn't known. */
  fabric: string | null
  /** A new match is loading, so the neighbors may be about to change. */
  stale: boolean
  /** Puts one thread in another's place, by number. */
  onSwap: (from: string, to: string) => void
}

/** Longer than a phone takes to follow a tap with its click, even while it waits for a double tap. */
const CLICK_WAIT_MS = 400

export default function Beside({ shown, neighbors, all, fabric, stale, onSwap }: BesideProps) {
  const [open, setOpen] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const swatchRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLElement | null>(null)
  const menuId = useId()
  // Where piece.module.css lays the menu out in one row.
  const sideways = useMediaQuery('(max-width: 760px)')

  const inView = new Set([shown.number, ...neighbors.map((thread) => thread.number)])
  const others = threadsByValue({ threads: all.filter((thread) => !inView.has(thread.number)) })
  const swapping = others.length > 0 ? neighbors.find((thread) => thread.number === open) : undefined
  const isOpen = swapping !== undefined
  const canSwap = !stale && others.length > 0

  const close = () => {
    setOpen(null)
    swatchRef.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!isOpen) return
    menuRef.current?.querySelector('button')?.focus({ preventScroll: true })
    // The colors with it, since they are what a swap is judged by.
    rootRef.current?.scrollIntoView({ block: 'nearest' })
    let timer: number | undefined
    const isOutside = (event: Event) => {
      const button = (event.target as Element).closest('button')
      return !button || !rootRef.current?.contains(button)
    }
    const closeFor = () => {
      setOpen(null)
      const swatch = swatchRef.current
      if (swatch && document.activeElement?.contains(swatch)) swatch.focus({ preventScroll: true })
    }
    // On the click, not the press: closing moves what is below, which could slide out from under the press.
    const onClick = (event: MouseEvent) => { if (isOutside(event)) closeFor() }
    // iOS may send no click for a tap on something plain. A press that turns into a scroll is cancelled, so it ends without this.
    const onRelease = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || !isOutside(event)) return
      window.clearTimeout(timer)
      timer = window.setTimeout(closeFor, CLICK_WAIT_MS)
    }
    document.addEventListener('click', onClick)
    document.addEventListener('pointerup', onRelease)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('click', onClick)
      document.removeEventListener('pointerup', onRelease)
    }
  }, [isOpen, open])

  // A press on the picture starts a sample, which may take this swatch away, so the keyboard goes to the panel around it.
  useEffect(() => {
    if (!isOpen) return
    const leave = () => {
      panelRef.current = rootRef.current?.closest<HTMLElement>('[tabindex="-1"]') ?? null
      panelRef.current?.focus({ preventScroll: true })
      setOpen(null)
    }
    if (stale) {
      leave()
      return
    }
    const onPress = (event: PointerEvent) => { if (event.target instanceof HTMLCanvasElement) leave() }
    document.addEventListener('pointerdown', onPress)
    return () => document.removeEventListener('pointerdown', onPress)
  }, [isOpen, stale])

  // The picture can't hold the keyboard, so the same press would drop it. Sampling uses pointer events, not this one.
  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (event.target instanceof HTMLCanvasElement && panelRef.current && document.activeElement === panelRef.current) event.preventDefault()
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [])

  if (neighbors.length === 0 && !fabric) return null

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      // Escape also lets go of things on the picture.
      event.stopPropagation()
      close()
      return
    }
    if (event.key === 'Tab') {
      // Moves on from the swatch, not from a menu that is gone.
      close()
      return
    }
    const items = Array.from(event.currentTarget.querySelectorAll('button'))
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? (at + 1) % items.length
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? (at - 1 + items.length) % items.length
        : event.key === 'Home' ? 0
          : event.key === 'End' ? items.length - 1
            : null
    if (next === null) return
    event.preventDefault()
    items[next].focus()
  }

  return (
    <div ref={rootRef} className={styles.beside} role="group" aria-label="Beside">
      <p className={styles.besideHead}>Beside <strong>DMC {shown.number}</strong></p>
      <i className={styles.besideShown} style={{ backgroundColor: shown.hex }} aria-hidden="true" />
      <div className={styles.besideRow}>
        {neighbors.map((thread, place) => (
          <button
            // By place, so the keyboard stays on the swatch it swapped.
            key={place}
            type="button"
            aria-label={`Swap DMC ${thread.number}, ${thread.name}`}
            title={`DMC ${thread.number} · ${thread.name}`}
            aria-haspopup="menu"
            aria-expanded={thread === swapping}
            aria-controls={thread === swapping ? menuId : undefined}
            aria-disabled={!canSwap}
            onClick={(event) => {
              if (!canSwap) return
              swatchRef.current = event.currentTarget
              setOpen(thread === swapping ? null : thread.number)
            }}
          >
            <i style={{ backgroundColor: thread.hex }} aria-hidden="true" />
            <span>{thread.number}</span>
          </button>
        ))}
        {fabric && (
          <div>
            <i style={{ backgroundColor: fabric }} aria-hidden="true" />
            <span>Fabric</span>
          </div>
        )}
      </div>
      {swapping && (
        <div ref={menuRef} id={menuId} className={styles.besideMenu} role="menu" aria-orientation={sideways ? 'horizontal' : undefined} aria-label={`Swap DMC ${swapping.number} for`} onKeyDown={onMenuKey}>
          {others.map((thread) => (
            <button
              key={thread.number}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                onSwap(swapping.number, thread.number)
                close()
              }}
            >
              <i style={{ backgroundColor: thread.hex }} aria-hidden="true" />
              <span>
                <strong>DMC {thread.number}</strong> {thread.name}
                {thread.colorConfidence === 'approximate' && ' · approximate color'}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
