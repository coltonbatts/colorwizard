'use client'

/**
 * The embroidery hoop that turns the picture, and the buttons that go with it.
 * Only the ring itself takes the pointer: everything inside it is still the picture.
 */

import { useEffect, useRef } from 'react'
import { angleStep, normalizeAngle, type Size } from '@/lib/pictureView/camera'
import styles from './simple.module.css'

const MARGIN = 22
const MAX_RADIUS = 360
/** Around the middle a small move is a big angle, so a finger that strays there turns nothing. */
const DEAD_CENTER = 0.3
const KEY_STEP = 5
const KEY_STEP_LARGE = 45
const NOTCHES = [30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]

/** The middle of the hoop's band, in stage pixels. */
export function hoopRadius({ width, height }: Size): number {
  return Math.min(MAX_RADIUS, Math.max(40, Math.min(width, height) / 2 - MARGIN))
}

/** Degrees an arrow key turns the picture; null for any other key. */
export function keyTurn(key: string, shift: boolean): number | null {
  const step = shift ? KEY_STEP_LARGE : KEY_STEP
  if (key === 'ArrowRight' || key === 'ArrowUp') return step
  if (key === 'ArrowLeft' || key === 'ArrowDown') return -step
  return null
}

const wholeDegrees = (angle: number) => Math.round(normalizeAngle(angle)) % 360

interface HoopRingProps {
  stage: Size
  angle: number
  /** False when the hoop can't be taken hold of right now. */
  onGrab: () => boolean
  /** Turns by this many degrees, following the finger. */
  onTurn: (by: number) => void
  onRelease: () => void
  /** Turns by this many degrees, from the keyboard. */
  onStep: (by: number) => void
  onUpright: () => void
}

export default function HoopRing({ stage, angle, onGrab, onTurn, onRelease, onStep, onUpright }: HoopRingProps) {
  // The finger that holds the hoop, and the direction it was last in (null while it is too near the middle).
  const heldRef = useRef<{ pointer: number; from: number | null } | null>(null)
  const releaseRef = useRef(onRelease)
  releaseRef.current = onRelease
  useEffect(() => () => { if (heldRef.current) releaseRef.current() }, [])

  // `touch-action` alone doesn't hold on an SVG ring: the browser takes the finger for scrolling after the first move.
  const hoopRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const hoop = hoopRef.current
    const keep = (event: TouchEvent) => { if (event.cancelable) event.preventDefault() }
    hoop?.addEventListener('touchstart', keep, { passive: false })
    return () => hoop?.removeEventListener('touchstart', keep)
  }, [])

  const radius = hoopRadius(stage)
  const degrees = wholeDegrees(angle)

  const fingerAngle = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - bounds.left - bounds.width / 2
    const y = event.clientY - bounds.top - bounds.height / 2
    return Math.hypot(x, y) < radius * DEAD_CENTER ? null : Math.atan2(y, x) * 180 / Math.PI
  }

  const release = (event: React.PointerEvent<HTMLDivElement>) => {
    if (heldRef.current?.pointer !== event.pointerId) return
    heldRef.current = null
    onRelease()
  }

  return (
    <div
      ref={hoopRef}
      className={styles.hoop}
      role="slider"
      tabIndex={0}
      aria-label="Turn the picture"
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={degrees}
      aria-valuetext={`${degrees} degrees`}
      // Focus from the pointer would take the keyboard shortcuts away from the picture.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (heldRef.current || (event.pointerType === 'mouse' && event.button !== 0) || !onGrab()) return
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          /* optional capture */
        }
        heldRef.current = { pointer: event.pointerId, from: fingerAngle(event) }
      }}
      onPointerMove={(event) => {
        const held = heldRef.current
        if (held?.pointer !== event.pointerId) return
        const to = fingerAngle(event)
        if (held.from !== null && to !== null) onTurn(angleStep(held.from, to))
        held.from = to
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return
        const by = keyTurn(event.key, event.shiftKey)
        if (by === null && event.key !== 'Home') return
        event.preventDefault()
        if (by === null) onUpright()
        else onStep(by)
      }}
    >
      <svg width={stage.width} height={stage.height} aria-hidden="true">
        <g transform={`translate(${stage.width / 2} ${stage.height / 2}) rotate(${angle})`} fill="none">
          <circle className={styles.hoopEdge} r={radius} />
          <circle className={styles.hoopOuter} r={radius + 4.5} />
          <circle className={styles.hoopInner} r={radius - 4.5} />
          {NOTCHES.map((at) => <path key={at} className={styles.hoopNotch} d={`M0 ${-radius - 7}v5`} transform={`rotate(${at})`} />)}
          {/* The outer hoop's split and its screw, at the picture's top. */}
          <g className={styles.hoopClasp} transform={`translate(0 ${-radius - 5})`}>
            <path d="M-3 -4h6v8h-6z" />
            <path d="M-13 -11h10v15h-10zM3 -11h10v15h-10z" />
            <path d="M-17 -8.5h4v5h-4zM-3 -7.5h6v3h-6zM13 -10h8v8h-8z" />
          </g>
          <circle className={styles.hoopGrip} r={radius} />
        </g>
      </svg>
    </div>
  )
}

interface TurnControlsProps {
  open: boolean
  angle: number
  onToggle: () => void
  onUpright: () => void
}

/** Shows and hides the hoop. While the picture is turned, says how far and puts it back. */
export function TurnControls({ open, angle, onToggle, onUpright }: TurnControlsProps) {
  const degrees = wholeDegrees(angle)
  const turned = normalizeAngle(angle) !== 0
  return (
    <div className={`${styles.zoomControls} ${styles.turnControls}`}>
      <button
        type="button"
        aria-pressed={open}
        aria-label={turned ? `Turn the picture, now ${degrees} degrees` : 'Turn the picture'}
        title={open ? 'Hide the hoop' : 'Turn the picture with a hoop'}
        onClick={onToggle}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M13.5 8A5.5 5.5 0 1 1 11.6 3.8M12 1.2v2.9H9.1" />
        </svg>
        <span className={styles.turnWord}>Turn</span>
      </button>
      {turned && (
        <button type="button" className={styles.uprightButton} aria-label={`Back to upright from ${degrees} degrees`} title="Back to upright" onClick={onUpright}>
          <b>{degrees}°</b>
          Upright
        </button>
      )}
    </div>
  )
}
