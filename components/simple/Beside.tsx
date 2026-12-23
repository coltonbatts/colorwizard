/**
 * The shown thread against the ones already used near this spot, as flat color. The colors touch,
 * with no line or number on them, because an edge between two colors changes how they look together.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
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
  /** Puts one thread in another's place, by number. */
  onSwap: (from: string, to: string) => void
}

export default function Beside({ shown, neighbors, all, fabric, onSwap }: BesideProps) {
  const [open, setOpen] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const swatchRef = useRef<HTMLButtonElement | null>(null)
  const menuId = useId()

  const inView = new Set([shown.number, ...neighbors.map((thread) => thread.number)])
  const others = threadsByValue({ threads: all.filter((thread) => !inView.has(thread.number)) })
  const swapping = others.length > 0 ? neighbors.find((thread) => thread.number === open) : undefined
  const isOpen = swapping !== undefined

  const close = () => {
    setOpen(null)
    swatchRef.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!isOpen) return
    menuRef.current?.querySelector('button')?.focus({ preventScroll: true })
    menuRef.current?.scrollIntoView({ block: 'nearest' })
    // On the click, not the press: closing moves what is below, which could slide out from under the press.
    const onClick = (event: MouseEvent) => {
      const button = (event.target as Element).closest('button')
      if (button && rootRef.current?.contains(button)) return
      setOpen(null)
      const swatch = swatchRef.current
      if (swatch && document.activeElement?.contains(swatch)) swatch.focus({ preventScroll: true })
    }
    // Aiming on the picture is a press with no click.
    const onPress = (event: PointerEvent) => { if (event.target instanceof HTMLCanvasElement) setOpen(null) }
    document.addEventListener('click', onClick)
    document.addEventListener('pointerdown', onPress)
    return () => {
      document.removeEventListener('click', onClick)
      document.removeEventListener('pointerdown', onPress)
    }
  }, [isOpen, open])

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
    const next = event.key === 'ArrowDown' ? (at + 1) % items.length
      : event.key === 'ArrowUp' ? (at - 1 + items.length) % items.length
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
            disabled={others.length === 0}
            onClick={(event) => {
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
        <div ref={menuRef} id={menuId} className={styles.besideMenu} role="menu" aria-label={`Swap DMC ${swapping.number} for`} onKeyDown={onMenuKey}>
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
