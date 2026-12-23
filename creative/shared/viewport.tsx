import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'

export interface View {
  scale: number
  x: number
  y: number
}

export interface ViewportHandle {
  fit(): void
  zoom(factor: number): void
  actualSize(): void
}

export interface StagePointer {
  phase: 'down' | 'move' | 'up' | 'hover'
  x: number
  y: number
  /** Content units per screen pixel, for hit tests */
  slack: number
  shift: boolean
}

interface Props {
  /** Size of the content being shown, in its own units */
  width: number
  height: number
  /** Changing this refits the view */
  fitKey: string
  /** Draw in content units; the context is already placed */
  draw: (ctx: CanvasRenderingContext2D, view: View) => void
  /** Rulers along the top and left edge: real units per content unit, and where zero is */
  ruler?: { perUnit: number; perUnitY?: number; unit: string; originX?: number; originY?: number }
  /** Return true to take the pointer, so it does not pan */
  onPointer?: (p: StagePointer) => boolean | void
  onView?: (view: View) => void
  label: string
  cursor?: string
}

const RULER = 20

/** Pan and zoom canvas shared by every tool. Drag or two-finger scroll to pan, pinch or Cmd-scroll to zoom. */
export const Viewport = forwardRef<ViewportHandle, Props>(function Viewport(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const view = useRef<View>({ scale: 1, x: 0, y: 0 })
  const size = useRef({ w: 0, h: 0 })
  const latest = useRef(props)
  latest.current = props
  const frame = useRef(0)
  const touched = useRef(false)
  const drag = useRef<{ x: number; y: number; taken: boolean } | null>(null)

  const paint = useCallback(() => {
    frame.current = 0
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const { w, h } = size.current
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    const { draw, ruler, onView } = latest.current
    const v = view.current
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.x, dpr * v.y)
    ctx.imageSmoothingEnabled = v.scale < 2
    draw(ctx, v)
    ctx.restore()
    if (ruler) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawRulers(ctx, w, h, v, ruler)
    }
    onView?.(v)
  }, [])

  const schedule = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(paint)
  }, [paint])

  const fit = useCallback(() => {
    const { w, h } = size.current
    const { width, height, ruler } = latest.current
    if (!w || !h || !width || !height) return
    const edge = ruler ? RULER : 0
    const pad = 28
    const scale = Math.min((w - edge - pad * 2) / width, (h - edge - pad * 2) / height)
    view.current = { scale, x: edge + (w - edge - width * scale) / 2, y: edge + (h - edge - height * scale) / 2 }
    touched.current = false
    schedule()
  }, [schedule])

  const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
    const v = view.current
    const scale = Math.min(200, Math.max(0.01, v.scale * factor))
    const k = scale / v.scale
    view.current = { scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }
    touched.current = true
    schedule()
  }, [schedule])

  useImperativeHandle(ref, () => ({
    fit,
    zoom: (factor) => zoomAt(factor, size.current.w / 2, size.current.h / 2),
    actualSize: () => zoomAt(1 / view.current.scale, size.current.w / 2, size.current.h / 2),
  }), [fit, zoomAt])

  useLayoutEffect(() => {
    const canvas = canvasRef.current!
    const observer = new ResizeObserver(() => {
      size.current = { w: canvas.clientWidth, h: canvas.clientHeight }
      if (touched.current) schedule()
      else fit()
    })
    observer.observe(canvas)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const box = canvas.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * (e.ctrlKey && !e.metaKey ? 0.01 : 0.003)), e.clientX - box.left, e.clientY - box.top)
      else {
        view.current = { ...view.current, x: view.current.x - e.deltaX, y: view.current.y - e.deltaY }
        touched.current = true
        schedule()
      }
    }
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      canvas.removeEventListener('wheel', wheel)
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }
  }, [fit, schedule, zoomAt])

  useLayoutEffect(fit, [fit, props.fitKey])
  useEffect(schedule)

  const pointer = (e: ReactPointerEvent<HTMLCanvasElement>, phase: StagePointer['phase']) => {
    const box = e.currentTarget.getBoundingClientRect()
    const v = view.current
    return latest.current.onPointer?.({ phase, x: (e.clientX - box.left - v.x) / v.scale, y: (e.clientY - box.top - v.y) / v.scale, slack: 1 / v.scale, shift: e.shiftKey })
  }

  return (
    <canvas
      ref={canvasRef} role="img" aria-label={props.label} style={{ cursor: props.cursor ?? 'grab' }}
      onPointerDown={(e) => {
        if (e.button > 1) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, y: e.clientY, taken: pointer(e, 'down') === true }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return void pointer(e, 'hover')
        if (d.taken) return void pointer(e, 'move')
        view.current = { ...view.current, x: view.current.x + e.clientX - d.x, y: view.current.y + e.clientY - d.y }
        drag.current = { ...d, x: e.clientX, y: e.clientY }
        touched.current = true
        schedule()
      }}
      onPointerUp={(e) => {
        if (drag.current?.taken) pointer(e, 'up')
        drag.current = null
      }}
      onPointerCancel={() => { drag.current = null }}
      onDoubleClick={fit}
    />
  )
})

function drawRulers(ctx: CanvasRenderingContext2D, w: number, h: number, v: View, ruler: NonNullable<Props['ruler']>) {
  const perY = ruler.perUnitY ?? ruler.perUnit
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, RULER)
  ctx.fillRect(0, 0, RULER, h)
  ctx.strokeStyle = '#000'
  ctx.fillStyle = '#000'
  ctx.lineWidth = 1
  ctx.font = '9px "Helvetica Neue", Helvetica, Arial, sans-serif'
  ctx.textBaseline = 'top'
  ctx.beginPath()
  ctx.moveTo(0, RULER + 0.5)
  ctx.lineTo(w, RULER + 0.5)
  ctx.moveTo(RULER + 0.5, 0)
  ctx.lineTo(RULER + 0.5, h)
  const axis = (length: number, offset: number, pxPerReal: number, mark: (at: number, size: number, label: string | null) => void) => {
    const major = niceStep(70 / pxPerReal)
    const minor = major / 10
    const first = Math.floor((RULER - offset) / pxPerReal / minor)
    const last = Math.ceil((length - offset) / pxPerReal / minor)
    if (last - first > 5000) return
    for (let i = first; i <= last; i++) {
      const at = Math.round(offset + i * minor * pxPerReal) + 0.5
      if (at < RULER) continue
      mark(at, i % 10 === 0 ? RULER : i % 5 === 0 ? 7 : 4, i % 10 === 0 ? String(Number((i * minor).toPrecision(6))) : null)
    }
  }
  axis(w, v.x + (ruler.originX ?? 0) * v.scale, v.scale / ruler.perUnit, (at, size, label) => {
    ctx.moveTo(at, RULER)
    ctx.lineTo(at, RULER - size)
    if (label) ctx.fillText(label, at + 3, 2)
  })
  axis(h, v.y + (ruler.originY ?? 0) * v.scale, v.scale / perY, (at, size, label) => {
    ctx.moveTo(RULER, at)
    ctx.lineTo(RULER - size, at)
    if (label) {
      ctx.save()
      ctx.translate(2, at + 3)
      ctx.rotate(Math.PI / 2)
      ctx.textBaseline = 'bottom'
      ctx.fillText(label, 0, 0)
      ctx.restore()
    }
  })
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, RULER, RULER)
  ctx.fillStyle = '#000'
  ctx.fillText(ruler.unit, 3, 5)
}

function niceStep(raw: number): number {
  const power = 10 ** Math.floor(Math.log10(raw))
  const lead = raw / power
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power
}
