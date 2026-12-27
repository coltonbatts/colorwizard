'use client'

/**
 * The picture, as an archival studio viewfinder.
 *
 * Mouse and trackpad: scroll or pinch to zoom at the cursor, drag (or hold Space + drag) to move,
 * double-click to smart-zoom, click to sample/isolate.
 * Touch: pinch to zoom, drag to move, double-tap to smart-zoom, tap to sample, hold to pick with the loupe.
 * Keys: + and − glide-zoom, 0 glides to fit, Space pans.
 * Turn shows a hoop around the stage that turns the picture. Nothing else turns it, a pinch included.
 *
 * Supports resolution-independent Retina vector display rendering (`renderDisplay`),
 * interactive Before/After Split Curtain (`compareSplit`), weighted camera physics with
 * pan momentum, quiet HUD recession while navigating, and an auto-hiding zoomed Mini-Navigator.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { rgbToHex } from '@/lib/color/conversions'
import { averageDisc, loupeSpan, showsLoupe } from '@/lib/dmc/piece/brush'
import { anySpotInView, spotOnStage } from '@/lib/dmc/piece/view'
import {
  clampCamera, fitCamera, lineOnStage, normalizeAngle, placeAt, settledAngle, stageToPicture, turnAbout, turnedSize, zoomAbout,
  type Camera,
} from '@/lib/pictureView/camera'
import { squintPixels, SQUINT_MAX_SIDE } from '@/lib/paint/squint'
import { getPerceptualValue, getRelativeLuminance, linearToSRGB } from '@/lib/valueScale'
import type { ImageCrop } from '@/lib/paint/canvasSetup'
import HoopRing, { TurnControls } from './HoopRing'
import styles from './simple.module.css'

export interface SamplePoint {
  x: number
  y: number
  /** Half-width of the averaged square: 1 is a 3x3 average, 0 is the single pixel. */
  radius: number
}

export interface PickedColor {
  hex: string
  rgb: { r: number; g: number; b: number }
}

export interface FocusRegion {
  /** Normalized 0..1 bounding box in the picture. */
  x: number
  y: number
  width: number
  height: number
  /** Increment to re-trigger framing the same region. */
  id: number
}

/**
 * The context is already turned with the picture around its top-left corner (`drawX`, `drawY`), so
 * the `draw*` rectangle is upright in it. The stage itself is not: use `angle` to find a place on it.
 */
export interface CanvasViewContext {
  ctx: CanvasRenderingContext2D
  stageWidth: number
  stageHeight: number
  drawX: number
  drawY: number
  drawW: number
  drawH: number
  /** CSS pixels per source image pixel. */
  scale: number
  /** Degrees the picture is turned, clockwise. */
  angle: number
  /** Stage zoom relative to Fit (`1` = Fit, `4` = 400%). */
  zoomRatio: number
  dpr: number
  valueView: boolean
  source: HTMLCanvasElement
  /** Lazily cached full-resolution grayscale luminance canvas of `source`. */
  getValueSource: () => HTMLCanvasElement
}

export type CanvasDisplayRenderer = (view: CanvasViewContext) => void
export type CanvasNavigatorRenderer = (ctx: CanvasRenderingContext2D, width: number, height: number) => void

interface SimpleCanvasProps {
  source: HTMLCanvasElement
  /**
   * Draw this instead of the picture (the Plan view's repaint). It must have the picture's
   * proportions, at any resolution. Clicks still report the source pixel under the pointer,
   * and the loupe steps aside because it would magnify the wrong picture.
   */
  display?: HTMLCanvasElement | null
  /**
   * Optional resolution-independent renderer drawn at native Retina DPR inside the stage's
   * active camera transform (used by the vector Thread Map & Fabric Transfer Outline).
   * Takes precedence over `display` when provided.
   */
  renderDisplay?: CanvasDisplayRenderer | null
  /** Drawn in the picture's own turned frame; `angle` is there to keep lettering upright. */
  drawGuide?: (ctx: CanvasRenderingContext2D, image: ImageCrop, angle: number) => void
  /** Optional custom thumbnail renderer for the zoomed-in Mini-Navigator. */
  renderNavigator?: CanvasNavigatorRenderer | null
  /** Show the auto-hiding Mini-Navigator when zoomed past 165% on desktop/tablet. */
  showNavigator?: boolean
  /**
   * Optional Before/After Split Curtain position (`0..1` across the artwork width).
   * Left side shows the full-resolution original photo; right side shows `renderDisplay` / `display`.
   */
  compareSplit?: number | null
  onCompareSplitChange?: (split: number) => void
  /** Left / right labels shown quietly while dragging the Split Curtain. */
  compareLabels?: [string, string]
  /** Screen-reader description of what the canvas shows */
  label?: string
  /** Overlay controls, drawn in the stage's corner */
  children?: ReactNode
  valueView: boolean
  /** Show the picture as if squinting: detail melted into big masses. Ignored while `display` or `renderDisplay` is set. */
  squint?: boolean
  point: SamplePoint | null
  /** When set, a sample averages a disc of this radius in picture pixels, whatever the zoom. */
  discRadius?: number | null
  /** Places to circle, 0..1 of the picture. */
  spots?: readonly { x: number; y: number }[]
  /** Whose spots they are. A new one is brought into view if none of its spots is. */
  spotsOf?: string | null
  /** Lifting a finger after aiming with the loupe counts as a click on the last spot aimed at. */
  clickOnAimEnd?: boolean
  /** Optional bright studio stage (used by Thread Studio) with light controls and archival mat framing. */
  lightStage?: boolean
  /** Optional normalized region to frame when the user asks to zoom to a thread's stitching area. */
  focusRegion?: FocusRegion | null
  /** `origin` (client px) is set for deliberate clicks and taps, not drags, so the pick can pour in. */
  onSample: (point: SamplePoint, color: PickedColor, origin?: { x: number; y: number }) => void
  /** Lightweight mouse-hover pixel callback (null when pointer leaves or during pan/touch). */
  onHoverPixel?: (pixel: { x: number; y: number } | null) => void
}

/** Where the picture has been zoomed or moved to. How far it is turned is kept apart: Fit has an angle too. */
type Placement = Omit<Camera, 'angle'>

interface Hover {
  x: number
  y: number
  localX: number
  localY: number
  touch: boolean
}

type Gesture =
  | { kind: 'none' }
  | { kind: 'pending'; startX: number; startY: number; startView: Camera; touch: boolean }
  | { kind: 'pan'; startX: number; startY: number; startView: Camera }
  | { kind: 'pinch'; startDistance: number; anchorX: number; anchorY: number; startView: Camera }
  | { kind: 'scrub' }

interface PanSample {
  x: number
  y: number
  t: number
}

const STAGE_PADDING = 24
const STAGE_PADDING_NARROW = 12
const SAMPLE_RADIUS = 1
const PRECISE_SAMPLE_RADIUS = 0
const LOUPE_SIZE = 136
const LOUPE_GAP = 20
const VALUE_TAG_WIDTH = 84
const VALUE_TAG_HEIGHT = 26
const MAX_SCALE = 64
const CRISP_SCALE = 4
const DRAG_THRESHOLD_MOUSE = 4
const DRAG_THRESHOLD_TOUCH = 8
const HOLD_TO_PICK_MS = 350
const KEY_ZOOM_STEP = 1.5
const GLIDE_DURATION_MS = 280
const SMART_ZOOM_RATIO = 3.0
const SETTLE_TURN_MS = 180
const UPRIGHT_TURN_MS = 320
/** At or under this much of Fit, the view is Fit. */
const FIT_SLACK = 1.001
const NARROW_STAGE = 600
const SHORT_STAGE = 300
const DOUBLE_TAP_MS = 320
const DOUBLE_TAP_DIST = 26
const INTERACT_SETTLE_MS = 260
/** Rings around spots keep this size on screen at any zoom. */
const SPOT_RING_RADIUS = 10
const NAV_MAX_SIDE = 112
const NAV_MIN_ZOOM = 1.65
const NAV_MIN_STAGE_WIDTH = 640

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** White over dark, so an outline reads on light and dark pixels alike. */
function strokeOutline(ctx: CanvasRenderingContext2D, white = 1.5, edge = 0.75) {
  ctx.lineWidth = white + edge * 2
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)'
  ctx.stroke()
  ctx.lineWidth = white
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
}

/** A gray image whose every pixel has the same luminance as the original (preserving alpha). */
function buildValueCanvas(source: HTMLCanvasElement, pixels: ImageData) {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const out = ctx.createImageData(source.width, source.height)
  const { data } = pixels
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]
    if (a < 128) {
      out.data[i + 3] = 0
      continue
    }
    const gray = Math.round(linearToSRGB(getRelativeLuminance(data[i], data[i + 1], data[i + 2])) * 255)
    out.data[i] = gray
    out.data[i + 1] = gray
    out.data[i + 2] = gray
    out.data[i + 3] = a
  }
  ctx.putImageData(out, 0, 0)
  return canvas
}

/** A small, softened copy of the picture, drawn scaled up while squinting. */
function buildSquintCanvas(source: HTMLCanvasElement) {
  const scale = Math.min(1, SQUINT_MAX_SIDE / Math.max(source.width, source.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.width * scale))
  canvas.height = Math.max(1, Math.round(source.height * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return source
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  image.data.set(squintPixels(image.data, canvas.width, canvas.height))
  ctx.putImageData(image, 0, 0)
  return canvas
}

/** A gray copy of any canvas, by luminance (the source's is cached separately). */
function valueCanvasOf(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  return ctx ? buildValueCanvas(canvas, ctx.getImageData(0, 0, canvas.width, canvas.height)) : canvas
}

const PICTURE_LABEL = 'Your picture. Click to read a color, drag to move, scroll or pinch to zoom.'

export default function SimpleCanvas({
  source,
  display = null,
  renderDisplay = null,
  drawGuide,
  renderNavigator = null,
  showNavigator = false,
  compareSplit = null,
  onCompareSplitChange,
  compareLabels = ['Original', 'Map'],
  label = PICTURE_LABEL,
  children,
  valueView,
  squint = false,
  point,
  discRadius = null,
  spots,
  spotsOf = null,
  clickOnAimEnd = false,
  lightStage = false,
  focusRegion = null,
  onSample,
  onHoverPixel,
}: SimpleCanvasProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const loupeRef = useRef<HTMLCanvasElement>(null)
  const navCanvasRef = useRef<HTMLCanvasElement>(null)
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const gestureRef = useRef<Gesture>({ kind: 'none' })
  const holdTimerRef = useRef<number | null>(null)
  const lastAimRef = useRef<Hover | null>(null)
  const motionRafRef = useRef<number | null>(null)
  const interactTimerRef = useRef<number | null>(null)
  const panSamplesRef = useRef<PanSample[]>([])
  const lastTapRef = useRef<{ x: number; y: number; t: number } | null>(null)
  const navDraggingRef = useRef(false)
  const splitDraggingRef = useRef(false)
  /** The hoop is in her hand. */
  const turningRef = useRef(false)
  /** The angle a turn is gliding to by itself, so whatever interrupts the glide finishes it first. */
  const turnTargetRef = useRef<number | null>(null)

  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hover, setHover] = useState<Hover | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const [spacePressed, setSpacePressed] = useState(false)
  const [isInteracting, setIsInteracting] = useState(false)
  const [isDraggingSplit, setIsDraggingSplit] = useState(false)
  // null means "fit": the view follows the stage size until the user zooms or moves.
  const [userView, setUserView] = useState<Placement | null>(null)
  const [angle, setAngle] = useState(0)
  const [hoopOpen, setHoopOpen] = useState(false)

  const pixels = useMemo(() => {
    const ctx = source.getContext('2d', { willReadFrequently: true })
    return ctx ? ctx.getImageData(0, 0, source.width, source.height) : null
  }, [source])

  const valueCanvasRef = useRef<{ source: HTMLCanvasElement; canvas: HTMLCanvasElement } | null>(null)
  const getValueCanvas = useCallback(() => {
    if (!pixels) return source
    if (valueCanvasRef.current?.source !== source) {
      valueCanvasRef.current = { source, canvas: buildValueCanvas(source, pixels) }
    }
    return valueCanvasRef.current.canvas
  }, [pixels, source])

  const displayValue = useMemo(() => (!renderDisplay && display && valueView ? valueCanvasOf(display) : null), [display, renderDisplay, valueView])
  const squinting = squint && !display && !renderDisplay
  const squintCanvas = useMemo(() => {
    if (!squinting) return null
    const soft = buildSquintCanvas(source)
    return valueView ? valueCanvasOf(soft) : soft
  }, [source, squinting, valueView])
  /** What the stage actually draws when `renderDisplay` is not active. */
  const drawable = display ? (displayValue ?? display) : squintCanvas ?? (valueView ? getValueCanvas() : source)

  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width: Math.floor(width), height: Math.floor(height) })
    })
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])

  const fitAt = useCallback(
    (degrees: number) => fitCamera(source, size, size.width < NARROW_STAGE ? STAGE_PADDING_NARROW : STAGE_PADDING, degrees),
    [size, source],
  )
  const fitView = useMemo(() => fitAt(angle), [angle, fitAt])

  const view = useMemo<Camera>(() => (userView ? { ...userView, angle } : fitView), [angle, fitView, userView])
  const viewRef = useRef<Camera>(view)
  viewRef.current = view
  const isFit = userView === null
  const zoomRatio = fitView.scale > 0 ? view.scale / fitView.scale : 1
  const sampleRadius = view.scale >= CRISP_SCALE ? PRECISE_SAMPLE_RADIUS : SAMPLE_RADIUS
  const splitActive = compareSplit !== null && Boolean(renderDisplay || display)

  // Nearest-neighbour magnification: the loupe shows real pixels, never smoothed guesses.
  const span = loupeSpan(discRadius)
  const loupeCell = LOUPE_SIZE / span
  const readsPicture = !display && !renderDisplay && !squinting && !!hover
  const showLoupe = readsPicture && showsLoupe(hover.touch, view.scale, LOUPE_SIZE, span)
  /** The pixel to circle on the picture itself: a brush is being aimed and there is no loupe. */
  const ringAt = discRadius !== null && readsPicture && !showLoupe ? hover : null

  const placedRef = useRef(false)
  placedRef.current = !isFit

  /** Turns the picture around the middle of the stage. At Fit it stays at Fit. */
  const turnTo = useCallback((degrees: number) => {
    if (size.width === 0 || size.height === 0) return
    const next = placedRef.current
      ? turnAbout(viewRef.current, degrees, { x: size.width / 2, y: size.height / 2 })
      : fitAt(degrees)
    // Moves of the finger can arrive faster than React draws, and each starts from the one before.
    viewRef.current = next
    if (placedRef.current) setUserView(next)
    setAngle(degrees)
    setHover(null)
  }, [fitAt, size])

  const stopMotion = useCallback(() => {
    if (motionRafRef.current === null) return
    window.cancelAnimationFrame(motionRafRef.current)
    motionRafRef.current = null
  }, [])

  const cancelMotion = useCallback(() => {
    stopMotion()
    const target = turnTargetRef.current
    turnTargetRef.current = null
    if (target !== null) turnTo(target)
  }, [stopMotion, turnTo])

  const pulseInteracting = useCallback(() => {
    setIsInteracting(true)
    if (interactTimerRef.current !== null) window.clearTimeout(interactTimerRef.current)
    interactTimerRef.current = window.setTimeout(() => {
      interactTimerRef.current = null
      setIsInteracting(false)
    }, INTERACT_SETTLE_MS)
  }, [])

  useEffect(() => {
    return () => {
      stopMotion()
      if (interactTimerRef.current !== null) window.clearTimeout(interactTimerRef.current)
      if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current)
    }
  }, [stopMotion])

  /** Keep some of the picture under the middle of the stage so it can't be lost off-screen. */
  const clampView = useCallback((next: Camera): Camera | null => {
    if (size.width === 0 || size.height === 0) return null
    if (next.scale <= fitAt(next.angle).scale * FIT_SLACK) return null
    return clampCamera(next, source, size)
  }, [fitAt, size, source])

  /** Smooth optical camera glide (log-scale + linear focus interpolation). */
  const animateToView = useCallback((
    target: Camera | null,
    options?: { durationMs?: number; anchor?: { x: number; y: number } },
  ) => {
    cancelMotion()
    if (size.width === 0 || size.height === 0) return
    const clampedTarget = target ? clampView(target) : null
    const startView = viewRef.current
    const finalView = clampedTarget ?? fitAt(startView.angle)

    if (
      prefersReducedMotion()
      || (Math.abs(startView.scale - finalView.scale) < 1e-4
        && Math.abs(startView.x - finalView.x) < 0.5
        && Math.abs(startView.y - finalView.y) < 0.5)
    ) {
      setUserView(clampedTarget)
      return
    }

    const duration = options?.durationMs ?? GLIDE_DURATION_MS
    const anchor = options?.anchor ?? null
    const middle = { x: size.width / 2, y: size.height / 2 }
    const startCenter = stageToPicture(startView, middle)
    const endCenter = stageToPicture(finalView, middle)
    const logScaleRatio = Math.log(finalView.scale / startView.scale)
    const t0 = performance.now()

    const step = (now: number) => {
      const rawT = Math.min(1, (now - t0) / duration)
      const ease = 1 - Math.pow(1 - rawT, 3)

      if (rawT >= 1) {
        motionRafRef.current = null
        setUserView(clampedTarget)
        return
      }

      const scale = startView.scale * Math.exp(logScaleRatio * ease)
      // Zooming in keeps the anchor locked under the cursor. Fit and framing move the middle instead.
      setUserView(anchor && clampedTarget
        ? zoomAbout(startView, scale, anchor)
        : placeAt(scale, startView.angle, {
          x: startCenter.x + (endCenter.x - startCenter.x) * ease,
          y: startCenter.y + (endCenter.y - startCenter.y) * ease,
        }, middle))
      motionRafRef.current = window.requestAnimationFrame(step)
    }

    motionRafRef.current = window.requestAnimationFrame(step)
  }, [cancelMotion, clampView, fitAt, size])

  /** Instant cursor-anchored zoom (wheel / trackpad). */
  const zoomAt = useCallback((factor: number, localX: number, localY: number) => {
    if (size.width === 0 || size.height === 0) return
    cancelMotion()
    const from = viewRef.current
    const scale = Math.min(MAX_SCALE, Math.max(fitAt(from.angle).scale, from.scale * factor))
    setUserView(clampView(zoomAbout(from, scale, { x: localX, y: localY })))
  }, [cancelMotion, clampView, fitAt, size])

  /** Smooth optical zoom step for buttons / keyboard / double-click. */
  const glideZoomAt = useCallback((targetScale: number, localX: number, localY: number, durationMs = 240) => {
    if (size.width === 0 || size.height === 0) return
    cancelMotion()
    const from = viewRef.current
    const fitScale = fitAt(from.angle).scale
    const scale = Math.min(MAX_SCALE, Math.max(fitScale, targetScale))
    if (scale <= fitScale * FIT_SLACK) {
      animateToView(null, { durationMs })
      return
    }
    const anchor = { x: localX, y: localY }
    animateToView(zoomAbout(from, scale, anchor), { durationMs, anchor })
  }, [animateToView, cancelMotion, fitAt, size])

  /** Double-click / double-tap smart zoom: glide to 3× at cursor, or glide back to Fit. */
  const smartZoomAt = useCallback((localX: number, localY: number) => {
    const current = viewRef.current
    const ratio = fitView.scale > 0 ? current.scale / fitView.scale : 1
    if (ratio > 1.35) {
      animateToView(null, { durationMs: 280 })
    } else {
      glideZoomAt(fitView.scale * SMART_ZOOM_RATIO, localX, localY, 290)
    }
  }, [animateToView, fitView.scale, glideZoomAt])

  /** Subtle pan momentum on release when zoomed in. */
  const startPanMomentum = useCallback((vx: number, vy: number) => {
    if (prefersReducedMotion()) return
    const speed = Math.hypot(vx, vy)
    if (speed < 0.14) return
    cancelMotion()

    let curVx = Math.max(-2.6, Math.min(2.6, vx))
    let curVy = Math.max(-2.6, Math.min(2.6, vy))
    let lastTime = performance.now()

    const step = (now: number) => {
      const dt = Math.min(34, Math.max(4, now - lastTime))
      lastTime = now
      const decay = Math.pow(0.91, dt / 16.67)
      curVx *= decay
      curVy *= decay
      if (Math.hypot(curVx, curVy) < 0.03) {
        motionRafRef.current = null
        return
      }
      const prev = viewRef.current
      const next = clampView({ ...prev, x: prev.x + curVx * dt, y: prev.y + curVy * dt })
      if (!next || (Math.abs(next.x - prev.x) < 0.05 && Math.abs(next.y - prev.y) < 0.05)) {
        motionRafRef.current = null
        return
      }
      setUserView(next)
      motionRafRef.current = window.requestAnimationFrame(step)
    }

    motionRafRef.current = window.requestAnimationFrame(step)
  }, [cancelMotion, clampView])

  // Frame a requested normalized region smoothly inside the stage (e.g. "Zoom in" on an isolated thread).
  const lastFocusIdRef = useRef<number | null>(null)
  useEffect(() => {
    if (!focusRegion || focusRegion.id === lastFocusIdRef.current) return
    if (size.width === 0 || size.height === 0) return
    lastFocusIdRef.current = focusRegion.id
    cancelMotion()

    const turned = viewRef.current.angle
    const region = turnedSize({
      width: Math.max(0.06, focusRegion.width) * source.width,
      height: Math.max(0.06, focusRegion.height) * source.height,
    }, turned)
    const fitScale = fitAt(turned).scale
    const padX = Math.max(40, size.width * 0.16)
    const padY = Math.max(56, size.height * 0.18)
    const targetScale = Math.min(
      Math.max(1, size.width - padX * 2) / region.width,
      Math.max(1, size.height - padY * 2) / region.height,
    )
    const maxFocusScale = Math.min(MAX_SCALE, fitScale * 7)
    const minFocusScale = fitScale * 1.15
    const scale = Math.min(maxFocusScale, Math.max(minFocusScale, targetScale))

    const cx = (focusRegion.x + focusRegion.width / 2) * source.width
    const cy = (focusRegion.y + focusRegion.height / 2) * source.height
    animateToView(placeAt(scale, turned, { x: cx, y: cy }, { x: size.width / 2, y: size.height / 2 }), { durationMs: 320 })
  }, [animateToView, cancelMotion, fitAt, focusRegion, size, source])

  // Asking for spots that are all out of sight goes back to Fit. Editing the ones shown moves nothing.
  const lastSpotsOfRef = useRef<string | null>(null)
  useEffect(() => {
    if (spotsOf === lastSpotsOfRef.current || size.width === 0) return
    lastSpotsOfRef.current = spotsOf
    if (spotsOf !== null && spots?.length && !anySpotInView(spots, source, viewRef.current, size)) animateToView(null, { durationMs: 320 })
  }, [animateToView, size, source, spots, spotsOf])

  // Notify hover pixel changes cleanly (null when leaving, touching, or panning).
  const lastReportedHoverRef = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!onHoverPixel) return
    const next = hover && !hover.touch && !isPanning ? { x: hover.x, y: hover.y } : null
    const prev = lastReportedHoverRef.current
    if (prev?.x === next?.x && prev?.y === next?.y) return
    lastReportedHoverRef.current = next
    onHoverPixel(next)
  }, [hover, isPanning, onHoverPixel])

  // Draw main high-DPI stage canvas.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || size.width === 0) return
    const dpr = window.devicePixelRatio || 1
    const targetW = Math.round(size.width * dpr)
    const targetH = Math.round(size.height * dpr)
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size.width, size.height)
    const drawW = source.width * view.scale
    const drawH = source.height * view.scale

    // Everything below is drawn on an upright picture, in a frame turned around its top-left corner.
    // Canvas shadows ignore the frame, so the plate's shadow still falls down the screen.
    ctx.save()
    if (view.angle !== 0) {
      ctx.translate(view.x, view.y)
      ctx.rotate(view.angle * Math.PI / 180)
      ctx.translate(-view.x, -view.y)
    }

    if (lightStage) {
      // Multi-layered archival gallery shadow so the plate floats gently off the studio mat.
      ctx.save()
      ctx.shadowColor = 'rgba(17, 17, 17, 0.08)'
      ctx.shadowBlur = 32
      ctx.shadowOffsetY = 12
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(view.x, view.y, drawW, drawH)
      ctx.shadowColor = 'rgba(17, 17, 17, 0.09)'
      ctx.shadowBlur = 8
      ctx.shadowOffsetY = 2
      ctx.fillRect(view.x, view.y, drawW, drawH)
      ctx.restore()
    }

    const drawOverlay = () => {
      if (renderDisplay) {
        renderDisplay({
          ctx,
          stageWidth: size.width,
          stageHeight: size.height,
          drawX: view.x,
          drawY: view.y,
          drawW,
          drawH,
          scale: view.scale,
          angle: view.angle,
          zoomRatio,
          dpr,
          valueView,
          source,
          getValueSource: getValueCanvas,
        })
      } else {
        ctx.imageSmoothingEnabled = squinting || view.scale < CRISP_SCALE
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(drawable, view.x, view.y, drawW, drawH)
      }
    }

    if (splitActive && compareSplit !== null) {
      const splitX = view.x + drawW * compareSplit
      // Left side: full-resolution original photo (or its grayscale values).
      ctx.save()
      ctx.beginPath()
      ctx.rect(view.x, view.y, Math.max(0, splitX - view.x), drawH)
      ctx.clip()
      ctx.imageSmoothingEnabled = view.scale < CRISP_SCALE
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(valueView ? getValueCanvas() : source, view.x, view.y, drawW, drawH)
      ctx.restore()

      // Right side: active vector Thread Map / Outline / Plan display.
      ctx.save()
      ctx.beginPath()
      ctx.rect(splitX, view.y, Math.max(0, view.x + drawW - splitX), drawH)
      ctx.clip()
      drawOverlay()
      ctx.restore()
    } else {
      drawOverlay()
    }

    if (lightStage) {
      // Crisp 1 px archival keyline framing the artwork edge.
      ctx.save()
      ctx.strokeStyle = 'rgba(17, 17, 17, 0.09)'
      ctx.lineWidth = 1
      ctx.strokeRect(view.x + 0.5, view.y + 0.5, Math.max(0, drawW - 1), Math.max(0, drawH - 1))
      ctx.restore()
    }

    drawGuide?.(ctx, { x: view.x, y: view.y, width: drawW, height: drawH }, view.angle)

    for (const spot of spots ?? []) {
      const { x, y } = spotOnStage(spot, source, { ...view, angle: 0 })
      ctx.beginPath()
      ctx.arc(x, y, SPOT_RING_RADIUS, 0, Math.PI * 2)
      // Heavier than the sample's circle: these have to be found, on bare fabric too.
      strokeOutline(ctx, 2, 1.5)
    }

    if (point) {
      const cx = view.x + (point.x + 0.5) * view.scale
      const cy = view.y + (point.y + 0.5) * view.scale
      const half = view.scale * (point.radius + 0.5)
      ctx.beginPath()
      if (discRadius === null && half >= 8) {
        ctx.rect(cx - half, cy - half, half * 2, half * 2)
      } else {
        ctx.arc(cx, cy, Math.max(8, half), 0, Math.PI * 2)
      }
      strokeOutline(ctx)
    }

    if (ringAt && discRadius !== null) {
      ctx.beginPath()
      ctx.arc(view.x + (ringAt.x + 0.5) * view.scale, view.y + (ringAt.y + 0.5) * view.scale, view.scale * (discRadius + 0.5), 0, Math.PI * 2)
      strokeOutline(ctx)
    }
    ctx.restore()
  }, [
    compareSplit,
    discRadius,
    drawable,
    drawGuide,
    getValueCanvas,
    lightStage,
    point,
    renderDisplay,
    ringAt,
    size,
    source,
    splitActive,
    spots,
    squinting,
    valueView,
    view,
    zoomRatio,
  ])

  // Auto-hiding Mini-Navigator dimensions & live rendering.
  const navVisible = showNavigator && zoomRatio >= NAV_MIN_ZOOM && size.width >= NAV_MIN_STAGE_WIDTH
  const navSize = useMemo(() => {
    const aspect = source.width / Math.max(1, source.height)
    if (aspect >= 1) {
      return { width: NAV_MAX_SIDE, height: Math.max(44, Math.round(NAV_MAX_SIDE / aspect)) }
    }
    return { width: Math.max(44, Math.round(NAV_MAX_SIDE * aspect)), height: NAV_MAX_SIDE }
  }, [source.height, source.width])

  useEffect(() => {
    if (!navVisible) return
    const nav = navCanvasRef.current
    if (!nav) return
    const dpr = window.devicePixelRatio || 1
    const targetW = Math.round(navSize.width * dpr)
    const targetH = Math.round(navSize.height * dpr)
    if (nav.width !== targetW || nav.height !== targetH) {
      nav.width = targetW
      nav.height = targetH
    }
    const ctx = nav.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, navSize.width, navSize.height)

    if (renderNavigator) {
      renderNavigator(ctx, navSize.width, navSize.height)
    } else {
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(drawable, 0, 0, navSize.width, navSize.height)
    }

    // The part of the picture on the stage: a box, turned the other way while the picture is turned.
    let strokeBox: () => void
    const veil = new Path2D()
    veil.rect(0, 0, navSize.width, navSize.height)
    if (view.angle === 0) {
      const vx0 = Math.max(0, Math.min(1, -view.x / (source.width * view.scale)))
      const vy0 = Math.max(0, Math.min(1, -view.y / (source.height * view.scale)))
      const vx1 = Math.max(0, Math.min(1, (size.width - view.x) / (source.width * view.scale)))
      const vy1 = Math.max(0, Math.min(1, (size.height - view.y) / (source.height * view.scale)))
      const rw = Math.max(8, (vx1 - vx0) * navSize.width)
      const rh = Math.max(8, (vy1 - vy0) * navSize.height)
      veil.rect(vx0 * navSize.width, vy0 * navSize.height, rw, rh)
      strokeBox = () => ctx.strokeRect(vx0 * navSize.width + 0.5, vy0 * navSize.height + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1))
    } else {
      const box = new Path2D()
      for (const [x, y] of [[0, 0], [size.width, 0], [size.width, size.height], [0, size.height]]) {
        const corner = stageToPicture(view, { x, y })
        box.lineTo(corner.x / source.width * navSize.width, corner.y / source.height * navSize.height)
      }
      box.closePath()
      veil.addPath(box)
      strokeBox = () => ctx.stroke(box)
    }

    // Subtle veil outside active viewport so focus area pops immediately.
    ctx.save()
    ctx.fillStyle = 'rgba(17, 17, 17, 0.22)'
    ctx.fill(veil, 'evenodd')

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.lineWidth = 2.5
    strokeBox()
    ctx.strokeStyle = '#111111'
    ctx.lineWidth = 1.15
    strokeBox()
    ctx.restore()
  }, [drawable, navSize, navVisible, renderNavigator, size.height, size.width, source.height, source.width, view])

  const toLocal = useCallback((clientX: number, clientY: number) => {
    const bounds = canvasRef.current?.getBoundingClientRect()
    return bounds ? { localX: clientX - bounds.left, localY: clientY - bounds.top } : null
  }, [])

  const locate = useCallback((clientX: number, clientY: number, touch: boolean): Hover | null => {
    const local = toLocal(clientX, clientY)
    if (!local) return null
    const at = stageToPicture(viewRef.current, { x: local.localX, y: local.localY })
    const x = Math.floor(at.x)
    const y = Math.floor(at.y)
    if (x < 0 || y < 0 || x >= source.width || y >= source.height) return null
    return { x, y, ...local, touch }
  }, [source, toLocal])

  /** The average color of the area a click at this pixel would sample. */
  const averageAt = useCallback((x: number, y: number) => {
    if (!pixels) return null
    if (discRadius !== null) return averageDisc(pixels.data, source.width, source.height, x, y, discRadius)
    const radius = sampleRadius
    let r = 0, g = 0, b = 0, count = 0
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const sx = x + dx
        const sy = y + dy
        if (sx < 0 || sy < 0 || sx >= source.width || sy >= source.height) continue
        const i = (sy * source.width + sx) * 4
        r += pixels.data[i]
        g += pixels.data[i + 1]
        b += pixels.data[i + 2]
        count++
      }
    }
    return { r: Math.round(r / count), g: Math.round(g / count), b: Math.round(b / count) }
  }, [discRadius, pixels, sampleRadius, source])

  const sampleAt = useCallback((at: Hover, deliberate = false) => {
    const { x, y } = at
    const rgb = averageAt(x, y)
    if (!rgb) return
    const bounds = deliberate ? canvasRef.current?.getBoundingClientRect() : undefined
    const origin = bounds ? { x: bounds.left + at.localX, y: bounds.top + at.localY } : undefined
    onSample({ x, y, radius: discRadius ?? sampleRadius }, { rgb, hex: rgbToHex(rgb.r, rgb.g, rgb.b).toUpperCase() }, origin)
  }, [averageAt, discRadius, onSample, sampleRadius])

  // Scroll wheel, Magic Mouse, and trackpad pinch (which arrives as ctrl+wheel) all zoom.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const local = toLocal(event.clientX, event.clientY)
      if (!local) return
      pulseInteracting()
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
      const sensitivity = event.ctrlKey ? 0.01 : 0.0018
      zoomAt(Math.exp(-event.deltaY * lines * sensitivity), local.localX, local.localY)
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [pulseInteracting, toLocal, zoomAt])

  // + and − glide-zoom around the middle; 0 glides to fit; Space enables grab-to-pan.
  useEffect(() => {
    const isEditable = (target: HTMLElement) =>
      target.tagName === 'INPUT'
      || target.tagName === 'TEXTAREA'
      || target.isContentEditable
      || target.getAttribute('role') === 'slider'

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (isEditable(target)) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === '+' || event.key === '=') {
        glideZoomAt(viewRef.current.scale * KEY_ZOOM_STEP, size.width / 2, size.height / 2, 200)
      } else if (event.key === '-' || event.key === '_') {
        glideZoomAt(viewRef.current.scale / KEY_ZOOM_STEP, size.width / 2, size.height / 2, 200)
      } else if (event.key === '0') {
        animateToView(null, { durationMs: 260 })
      } else if (event.code === 'Space' && !event.repeat && target.tagName !== 'BUTTON') {
        event.preventDefault()
        setSpacePressed(true)
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePressed(false)
    }
    const onBlur = () => setSpacePressed(false)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [animateToView, glideZoomAt, size])

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
  }

  const beginPinch = () => {
    const [a, b] = Array.from(pointersRef.current.values())
    const local = toLocal((a.x + b.x) / 2, (a.y + b.y) / 2)
    if (!local) return
    gestureRef.current = {
      kind: 'pinch',
      startDistance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      anchorX: local.localX,
      anchorY: local.localY,
      startView: viewRef.current,
    }
  }

  const recordPanSample = (x: number, y: number) => {
    const now = performance.now()
    const samples = panSamplesRef.current
    samples.push({ x, y, t: now })
    while (samples.length > 5) samples.shift()
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 1) return
    // A thumb that rests on the picture while the other hand turns the hoop does nothing.
    if (turningRef.current) return
    cancelMotion()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* capture is a nicety for drags that leave the canvas; the gesture works without it */
    }
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const touch = event.pointerType === 'touch'

    if (pointersRef.current.size === 2) {
      clearHoldTimer()
      setHover(null)
      setIsPanning(false)
      setIsInteracting(true)
      beginPinch()
      return
    }
    if (pointersRef.current.size > 2) return

    if (event.button === 1 || spacePressed) {
      panSamplesRef.current = [{ x: event.clientX, y: event.clientY, t: performance.now() }]
      gestureRef.current = { kind: 'pan', startX: event.clientX, startY: event.clientY, startView: viewRef.current }
      setIsPanning(true)
      setIsInteracting(true)
      return
    }

    panSamplesRef.current = [{ x: event.clientX, y: event.clientY, t: performance.now() }]
    gestureRef.current = { kind: 'pending', startX: event.clientX, startY: event.clientY, startView: viewRef.current, touch }
    if (touch) {
      const { clientX, clientY } = event
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null
        if (gestureRef.current.kind !== 'pending') return
        gestureRef.current = { kind: 'scrub' }
        const at = locate(clientX, clientY, true)
        lastAimRef.current = at
        setHover(at)
        if (at) sampleAt(at)
      }, HOLD_TO_PICK_MS)
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    }
    const gesture = gestureRef.current
    const touch = event.pointerType === 'touch'

    if (gesture.kind === 'pinch') {
      const [a, b] = Array.from(pointersRef.current.values())
      if (!a || !b) return
      const local = toLocal((a.x + b.x) / 2, (a.y + b.y) / 2)
      if (!local) return
      const { startView, startDistance, anchorX, anchorY } = gesture
      const scale = Math.min(MAX_SCALE, Math.max(fitAt(startView.angle).scale, startView.scale * Math.hypot(a.x - b.x, a.y - b.y) / startDistance))
      // Only the fingers' distance and middle count: a twist never turns the picture.
      setUserView(clampView(zoomAbout(startView, scale, { x: anchorX, y: anchorY }, { x: local.localX, y: local.localY })))
      return
    }

    if (gesture.kind === 'pending') {
      const threshold = gesture.touch ? DRAG_THRESHOLD_TOUCH : DRAG_THRESHOLD_MOUSE
      if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > threshold) {
        clearHoldTimer()
        gestureRef.current = { kind: 'pan', startX: gesture.startX, startY: gesture.startY, startView: gesture.startView }
        setHover(null)
        setIsPanning(true)
        setIsInteracting(true)
      }
    }

    const current = gestureRef.current
    if (current.kind === 'pan') {
      recordPanSample(event.clientX, event.clientY)
      setUserView(clampView({
        ...current.startView,
        x: current.startView.x + event.clientX - current.startX,
        y: current.startView.y + event.clientY - current.startY,
      }))
      return
    }

    if (current.kind === 'scrub') {
      const at = locate(event.clientX, event.clientY, true)
      if (at) lastAimRef.current = at
      setHover(at)
      if (at) sampleAt(at)
      return
    }

    if (!touch && current.kind === 'none') setHover(locate(event.clientX, event.clientY, false))
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(event.pointerId)
    clearHoldTimer()
    const gesture = gestureRef.current
    const touch = event.pointerType === 'touch'

    if (gesture.kind === 'pinch') {
      const [rest] = Array.from(pointersRef.current.values())
      gestureRef.current = rest
        ? { kind: 'pan', startX: rest.x, startY: rest.y, startView: viewRef.current }
        : { kind: 'none' }
      setIsPanning(!!rest)
      if (!rest) setIsInteracting(false)
      return
    }

    if (gesture.kind === 'pan' && event.type === 'pointerup') {
      const samples = panSamplesRef.current
      const now = performance.now()
      const recent = samples.filter((s) => now - s.t <= 80)
      if (recent.length >= 2) {
        const first = recent[0]
        const last = recent[recent.length - 1]
        const dt = last.t - first.t
        if (dt >= 8 && now - last.t <= 45) {
          startPanMomentum((last.x - first.x) / dt, (last.y - first.y) / dt)
        }
      }
    }

    if (gesture.kind === 'scrub' && event.type === 'pointerup' && clickOnAimEnd && lastAimRef.current) {
      sampleAt(lastAimRef.current, true)
    }

    if (gesture.kind === 'pending' && event.type === 'pointerup') {
      const local = toLocal(event.clientX, event.clientY)
      const now = performance.now()
      const prevTap = lastTapRef.current
      const isDoubleTap = Boolean(
        prevTap
        && now - prevTap.t <= DOUBLE_TAP_MS
        && Math.hypot(event.clientX - prevTap.x, event.clientY - prevTap.y) <= DOUBLE_TAP_DIST,
      )
      if (isDoubleTap && local) {
        lastTapRef.current = null
        smartZoomAt(local.localX, local.localY)
      } else {
        lastTapRef.current = { x: event.clientX, y: event.clientY, t: now }
        const at = locate(event.clientX, event.clientY, touch)
        if (at) sampleAt(at, true)
      }
    }

    gestureRef.current = { kind: 'none' }
    setIsPanning(false)
    setIsInteracting(false)
    if (touch) setHover(null)
    else setHover(locate(event.clientX, event.clientY, false))
  }

  // Mini-Navigator click / drag camera scrubbing.
  const panFromNavigator = useCallback((clientX: number, clientY: number, animate: boolean) => {
    const nav = navCanvasRef.current
    if (!nav) return
    const rect = nav.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
    cancelMotion()
    const current = viewRef.current
    const target = placeAt(
      current.scale,
      current.angle,
      { x: nx * source.width, y: ny * source.height },
      { x: size.width / 2, y: size.height / 2 },
    )
    if (animate) animateToView(target, { durationMs: 220 })
    else setUserView(clampView(target))
  }, [animateToView, cancelMotion, clampView, size.height, size.width, source.height, source.width])

  // Split Curtain pointer drag & keyboard scrubbing.
  const updateSplit = useCallback((clientX: number, clientY: number) => {
    if (!onCompareSplitChange) return
    const local = toLocal(clientX, clientY)
    if (!local) return
    const across = stageToPicture(viewRef.current, { x: local.localX, y: local.localY }).x / source.width
    const next = Math.max(0.02, Math.min(0.98, across))
    onCompareSplitChange(next)
  }, [onCompareSplitChange, source.width, toLocal])

  /** The value (0–10) of what a click here would sample. Follows the pointer, with or without the loupe. */
  const hoverValue = useMemo(() => {
    const rgb = readsPicture && hover ? averageAt(hover.x, hover.y) : null
    return rgb ? (getPerceptualValue(rgb.r, rgb.g, rgb.b) * 10).toFixed(1) : null
  }, [averageAt, hover, readsPicture])

  useEffect(() => {
    const loupe = loupeRef.current
    if (!loupe || !hover || !showLoupe) return
    const dpr = window.devicePixelRatio || 1
    loupe.width = LOUPE_SIZE * dpr
    loupe.height = LOUPE_SIZE * dpr
    const ctx = loupe.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = false

    const half = (span - 1) / 2
    // Turned with the picture around the pixel a click reads. The corners then need pixels from further out.
    const reach = view.angle % 90 === 0 ? half : Math.ceil(half * Math.SQRT2) + 1
    const sx = Math.max(0, hover.x - reach)
    const sy = Math.max(0, hover.y - reach)
    const sw = Math.min(source.width, hover.x + reach + 1) - sx
    const sh = Math.min(source.height, hover.y + reach + 1) - sy

    ctx.fillStyle = '#777777'
    ctx.fillRect(0, 0, LOUPE_SIZE, LOUPE_SIZE)
    if (view.angle !== 0) {
      ctx.translate(LOUPE_SIZE / 2, LOUPE_SIZE / 2)
      ctx.rotate(view.angle * Math.PI / 180)
      ctx.translate(-LOUPE_SIZE / 2, -LOUPE_SIZE / 2)
    }
    ctx.drawImage(
      valueView ? getValueCanvas() : source,
      sx, sy, sw, sh,
      (sx - hover.x + half) * loupeCell, (sy - hover.y + half) * loupeCell, sw * loupeCell, sh * loupeCell,
    )

    // The outline of what a click reads: a circle for a brush, else the sample square.
    ctx.beginPath()
    if (discRadius !== null) {
      ctx.arc(LOUPE_SIZE / 2, LOUPE_SIZE / 2, (discRadius + 0.5) * loupeCell, 0, Math.PI * 2)
    } else {
      const edge = (half - sampleRadius) * loupeCell
      const side = (sampleRadius * 2 + 1) * loupeCell
      ctx.rect(edge, edge, side, side)
    }
    ctx.lineWidth = 3
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)'
    ctx.stroke()
    ctx.lineWidth = 1
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
  }, [discRadius, getValueCanvas, hover, loupeCell, sampleRadius, showLoupe, source, span, valueView, view.angle])

  const loupePosition = useMemo(() => {
    if (!hover || !readsPicture) return null
    if (!showLoupe) {
      // Zoomed in far enough to see the pixels: just the value, beside the pointer.
      const right = hover.localX + LOUPE_GAP + VALUE_TAG_WIDTH <= size.width
      return {
        left: right ? hover.localX + LOUPE_GAP : hover.localX - LOUPE_GAP - VALUE_TAG_WIDTH,
        top: Math.max(0, hover.localY - LOUPE_GAP - VALUE_TAG_HEIGHT),
      }
    }
    if (hover.touch) {
      return {
        left: Math.min(Math.max(0, hover.localX - LOUPE_SIZE / 2), size.width - LOUPE_SIZE),
        top: Math.max(0, hover.localY - LOUPE_SIZE - LOUPE_GAP * 2.5),
      }
    }
    const right = hover.localX + LOUPE_GAP + LOUPE_SIZE <= size.width
    const above = hover.localY - LOUPE_GAP - LOUPE_SIZE >= 0
    return {
      left: right ? hover.localX + LOUPE_GAP : hover.localX - LOUPE_GAP - LOUPE_SIZE,
      top: above ? hover.localY - LOUPE_GAP - LOUPE_SIZE : hover.localY + LOUPE_GAP,
    }
  }, [hover, readsPicture, showLoupe, size])

  const zoomPercent = fitView.scale > 0 ? Math.round(zoomRatio * 100) : 100

  // Split Curtain screen geometry: the part of its line that is on the stage.
  const splitLine = useMemo(() => {
    if (!splitActive || compareSplit === null || size.width === 0 || size.height === 0) return null
    const line = lineOnStage(view, source.width * compareSplit, source.height, size, 16)
    return line && line.length >= 24 ? line : null
  }, [compareSplit, size, source, splitActive, view])
  // Across the line as it is on screen, to the nearest of the four resize cursors.
  const splitCursor = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(normalizeAngle(angle) / 45) % 4]

  const uprightLabel = angle !== 0 ? { transform: `rotate(${-angle}deg)` } : undefined

  /** Turns to an angle by itself: settling, or back upright. Then to Fit, if that is now bigger. */
  const glideTurnTo = useCallback((target: number, durationMs: number) => {
    cancelMotion()
    const start = viewRef.current.angle
    const finish = () => {
      motionRafRef.current = null
      turnTargetRef.current = null
      turnTo(normalizeAngle(target))
      const { scale } = viewRef.current
      if (placedRef.current && scale <= fitAt(target).scale * FIT_SLACK) animateToView(null)
    }
    if (start === target || durationMs === 0 || prefersReducedMotion()) {
      finish()
      return
    }
    turnTargetRef.current = target
    const t0 = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / durationMs)
      if (t >= 1) {
        finish()
        return
      }
      turnTo(start + (target - start) * (1 - Math.pow(1 - t, 3)))
      motionRafRef.current = window.requestAnimationFrame(step)
    }
    motionRafRef.current = window.requestAnimationFrame(step)
  }, [animateToView, cancelMotion, fitAt, turnTo])

  /** Takes hold of the hoop, unless fingers are already busy with the picture. */
  const beginTurn = () => {
    if (pointersRef.current.size > 0) return false
    cancelMotion()
    turningRef.current = true
    return true
  }

  const endTurn = () => {
    turningRef.current = false
    glideTurnTo(settledAngle(viewRef.current.angle), SETTLE_TURN_MS)
  }

  const turnByKey = (by: number) => {
    if (pointersRef.current.size > 0 || turningRef.current) return
    cancelMotion() // a glide under way ends first, so this counts from where it was going
    glideTurnTo(viewRef.current.angle + by, 0)
  }

  const turnUpright = () => {
    if (pointersRef.current.size > 0 || turningRef.current) return
    cancelMotion()
    glideTurnTo(Math.round(viewRef.current.angle / 360) * 360, UPRIGHT_TURN_MS)
  }

  return (
    <div
      ref={frameRef}
      className={`${styles.stage} ${lightStage ? styles.stageLight : ''}`}
      data-interacting={isInteracting || isDraggingSplit ? 'true' : undefined}
      data-narrow={size.width < NARROW_STAGE ? 'true' : undefined}
      data-short={size.height < SHORT_STAGE ? 'true' : undefined}
    >
      <canvas
        ref={canvasRef}
        className={`${styles.stageCanvas} ${isPanning ? styles.panning : spacePressed ? styles.grabReady : ''}`}
        style={{ width: size.width, height: size.height }}
        aria-label={label}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={(event) => { if (event.pointerType === 'mouse' && gestureRef.current.kind === 'none') setHover(null) }}
        onContextMenu={(event) => event.preventDefault()}
      />

      {splitLine && compareSplit !== null && onCompareSplitChange && (
        <div
          className={`${styles.splitCurtain} ${isDraggingSplit ? styles.splitCurtainActive : ''}`}
          style={{
            left: splitLine.x,
            top: splitLine.y - splitLine.length / 2,
            height: splitLine.length,
            ...(angle !== 0 && { transform: `rotate(${angle}deg)`, cursor: splitCursor }),
          }}
          role="slider"
          tabIndex={0}
          aria-label="Compare original photo and map"
          aria-valuemin={2}
          aria-valuemax={98}
          aria-valuenow={Math.round(compareSplit * 100)}
          aria-valuetext={`${Math.round(compareSplit * 100)}% original`}
          onPointerDown={(event) => {
            event.stopPropagation()
            cancelMotion()
            try {
              event.currentTarget.setPointerCapture(event.pointerId)
            } catch {
              /* optional capture */
            }
            splitDraggingRef.current = true
            setIsDraggingSplit(true)
            setHover(null)
            updateSplit(event.clientX, event.clientY)
          }}
          onPointerMove={(event) => {
            if (!splitDraggingRef.current) return
            event.stopPropagation()
            updateSplit(event.clientX, event.clientY)
          }}
          onPointerUp={(event) => {
            if (!splitDraggingRef.current) return
            event.stopPropagation()
            splitDraggingRef.current = false
            setIsDraggingSplit(false)
          }}
          onPointerCancel={() => {
            splitDraggingRef.current = false
            setIsDraggingSplit(false)
          }}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 0.1 : 0.02
            if (event.key === 'ArrowLeft') {
              event.preventDefault()
              onCompareSplitChange(Math.max(0.02, compareSplit - step))
            } else if (event.key === 'ArrowRight') {
              event.preventDefault()
              onCompareSplitChange(Math.min(0.98, compareSplit + step))
            }
          }}
        >
          <span className={styles.splitLine} aria-hidden="true" />
          <span className={styles.splitLabels} aria-hidden="true">
            <span className={styles.splitLabelLeft} style={uprightLabel}>{compareLabels[0]}</span>
            <span className={styles.splitLabelRight} style={uprightLabel}>{compareLabels[1]}</span>
          </span>
          <span className={styles.splitGrip} aria-hidden="true">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none">
              <path d="M5.75 4.25L2.5 8l3.25 3.75M10.25 4.25L13.5 8l-3.25 3.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>
      )}

      {navVisible && (
        <div className={styles.miniNavigator} aria-label="Zoom navigator">
          <canvas
            ref={navCanvasRef}
            className={styles.miniNavigatorCanvas}
            style={{ width: navSize.width, height: navSize.height }}
            onPointerDown={(event) => {
              event.stopPropagation()
              try {
                event.currentTarget.setPointerCapture(event.pointerId)
              } catch {
                /* optional capture */
              }
              navDraggingRef.current = true
              setIsInteracting(true)
              panFromNavigator(event.clientX, event.clientY, true)
            }}
            onPointerMove={(event) => {
              if (!navDraggingRef.current) return
              event.stopPropagation()
              panFromNavigator(event.clientX, event.clientY, false)
            }}
            onPointerUp={(event) => {
              if (!navDraggingRef.current) return
              event.stopPropagation()
              navDraggingRef.current = false
              setIsInteracting(false)
            }}
            onPointerCancel={() => {
              navDraggingRef.current = false
              setIsInteracting(false)
            }}
          />
        </div>
      )}

      {loupePosition && (
        <div className={styles.loupeWrap} style={loupePosition} aria-hidden="true">
          {showLoupe && <canvas ref={loupeRef} className={styles.loupe} style={{ width: LOUPE_SIZE, height: LOUPE_SIZE }} />}
          {hoverValue && (
            <span
              className={`${styles.valueTag} ${showLoupe ? styles.valueTagOnLoupe : ''}`}
              style={{ width: VALUE_TAG_WIDTH, height: VALUE_TAG_HEIGHT }}
            >
              Value <b>{hoverValue}</b>
            </span>
          )}
        </div>
      )}
      {hoopOpen && size.width > 0 && (
        <HoopRing
          stage={size}
          angle={angle}
          onGrab={beginTurn}
          onTurn={(by) => turnTo(viewRef.current.angle + by)}
          onRelease={endTurn}
          onStep={turnByKey}
          onUpright={turnUpright}
        />
      )}
      {children}
      <div className={styles.stageControls}>
        <div className={styles.zoomControls}>
          <button
            type="button"
            onClick={() => glideZoomAt(view.scale / KEY_ZOOM_STEP, size.width / 2, size.height / 2, 200)}
            disabled={isFit}
            aria-label="Zoom out (−)"
          >
            −
          </button>
          <button
            type="button"
            className={styles.zoomReadout}
            onClick={() => animateToView(null, { durationMs: 260 })}
            disabled={isFit}
            title="Fit to window (0)"
          >
            {isFit ? 'Fit' : `${zoomPercent}%`}
          </button>
          <button
            type="button"
            onClick={() => glideZoomAt(view.scale * KEY_ZOOM_STEP, size.width / 2, size.height / 2, 200)}
            disabled={view.scale >= MAX_SCALE}
            aria-label="Zoom in (+)"
          >
            +
          </button>
        </div>
        <TurnControls open={hoopOpen} angle={angle} onToggle={() => { if (!turningRef.current) setHoopOpen((open) => !open) }} onUpright={turnUpright} />
      </div>
    </div>
  )
}
