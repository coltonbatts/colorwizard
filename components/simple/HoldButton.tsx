'use client'

import { useEffect, type ReactNode } from 'react'
import styles from './simple.module.css'

interface HoldButtonProps {
  held: boolean
  /** Must be stable (a state setter): a changed function counts as a release. */
  onHold: (held: boolean) => void
  title: string
  children: ReactNode
}

/** A stage button that is on only while it is pressed, by pointer or by keyboard. */
export default function HoldButton({ held, onHold, title, children }: HoldButtonProps) {
  // Removed while still pressed (another view opened): no release event will come, so let go here.
  useEffect(() => () => onHold(false), [onHold])

  return (
    <button
      type="button"
      className={styles.peekButton}
      aria-pressed={held}
      title={title}
      onPointerDown={(event) => {
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          /* capture only keeps the release inside the button; the hold works without it */
        }
        onHold(true)
      }}
      onPointerUp={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault()
          onHold(true)
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') onHold(false)
      }}
      onBlur={() => onHold(false)}
    >
      {children}
    </button>
  )
}
