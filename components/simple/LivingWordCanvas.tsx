'use client'

/**
 * The interactive layer of the welcome wordmark ("Living word"). Loaded lazily by `WelcomeWordmark`
 * after the page is idle, so the solver worker, the DMC catalog and this drawing code stay out of
 * the first load.
 *
 * - Draws "ColorWizard" filled with the graded Hokusai woodblock band, with tactile die-cut depth
 *   (subtle lower-right paper catch-light, recessed inner top-left shadow, and crisp warm-ink framing).
 * - Starts immediately with zero cold-start worker delay on the web default palette using
 *   `DEFAULT_OPENING_ANSWERS` (verified in unit tests against live `solveRecipe` + `rankDmcThreadsByDeltaE`).
 * - Plays a Pixar-staged left-to-right opening with a live 2.5× optical magnifying loupe, 0.5-second
 *   scannable pigment-pill + DMC thread cards (holding Beats 1 & 2 for 1.2s and pinning Beat 3),
 *   and staggered ballistic droplets that squash and swirl into dimensional impasto paint dabs.
 * - Clicking/tapping any letter solves live (`solvePaint` + `loadDmcCatalog`) for the active palette;
 *   clicking/tapping any dab in the palette row recalls its recipe card.
 * - With `prefers-reduced-motion`, shows the crisp wordmark, 3 mixed dabs, and pinned Beat 3 card
 *   immediately with zero motion, while full interactive hover/tap still works.
 */
import { useEffect, useRef } from 'react'
import type { SolveOptions } from '@/lib/paint/solveRecipe'
import { hexToRgb, rgbToHex, srgb8ToOklab } from '@/lib/paint/plan/color'
import { loadDmcCatalog } from '@/lib/dmc/catalog'
import { rankDmcThreadsByDeltaE } from '@/lib/dmc/match'
import { solvePaint } from './solvePaint'
import {
  buildAnswer,
  dabAtPoint,
  DEFAULT_OPENING_ANSWERS,
  DROP_SECONDS,
  dropletKinematics,
  isWebDefaultSolveOptions,
  loupeAt,
  OPENING,
  openingTag,
  pickSpots,
  PRESS_SECONDS,
  pressProfile,
  settleProgress,
  tagRect,
  type Answer,
  type Box,
  type Point,
} from './livingWord'
import styles from './simple.module.css'

export const WORD_FILL_SRC = '/images/welcome-word-fill.webp'
const WORD = 'ColorWizard'
const SERIF = '"EB Garamond", Georgia, serif'
const SANS = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif'
const INK = '#302e29'
const PAPER = '#f5f0e8'
const OPENING_WAIT_SECONDS = 6
const LOUPE_MAG = 2.5

interface Dab {
  answer: Answer
  born: number
  from: Point
  sx?: number
}

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const now = () => performance.now() / 1000

const labDistance = (a: [number, number, number], b: [number, number, number]) => {
  const p = srgb8ToOklab(...a)
  const q = srgb8ToOklab(...b)
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

function crossHex(a: string, b: string, t: number) {
  const x = hexToRgb(a)
  const y = hexToRgb(b)
  return rgbToHex(
    Math.round(lerp(x[0], y[0], t)),
    Math.round(lerp(x[1], y[1], t)),
    Math.round(lerp(x[2], y[2], t)),
  )
}

export default function LivingWordCanvas({ solveOptions, onReady }: { solveOptions?: SolveOptions; onReady?: () => void }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const optionsRef = useRef(solveOptions)
  const onReadyRef = useRef(onReady)
  const resetAnswersRef = useRef<() => void>(() => {})
  onReadyRef.current = onReady

  useEffect(() => {
    if (optionsRef.current === solveOptions) return
    optionsRef.current = solveOptions
    resetAnswersRef.current()
  }, [solveOptions])

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let disposed = false
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    // ---------- answers (live solver + DMC catalog, with instant precomputed web-default opening) ----------
    let pending = new Map<string, Promise<Answer | null>>()
    let done = new Map<string, Answer | null>()

    const answerFor = (hex: string): Promise<Answer | null> => {
      const key = hex.toUpperCase()
      const cached = done.get(key)
      if (cached !== undefined) return Promise.resolve(cached)
      let p = pending.get(key)
      if (!p) {
        const store = done
        p = Promise.all([solvePaint(key, optionsRef.current), loadDmcCatalog()])
          .then(([recipe, catalog]) => {
            const [r, g, b] = hexToRgb(key)
            const thread = rankDmcThreadsByDeltaE({ r, g, b }, catalog.threads)[0]
            const answer = buildAnswer(key, recipe, thread)
            store.set(key, answer)
            return answer
          })
          .catch(() => {
            store.set(key, null)
            return null
          })
        pending.set(key, p)
      }
      return p
    }

    // ---------- the fill picture ----------
    const img = new Image()
    img.decoding = 'async'
    img.src = WORD_FILL_SRC
    let pix: Uint8ClampedArray | null = null

    // ---------- state ----------
    const st = {
      w: 0,
      h: 0,
      dpr: 1,
      wide: true,
      fs: 0,
      base: 0,
      box: { x: 0, y: 0, w: 0, h: 0 } as Box,
      cover: { x: 0, y: 0, w: 0, h: 0 } as Box,
      mask: null as Uint8ClampedArray | null,
      layer: null as HTMLCanvasElement | null,
      spots: null as Point[] | null,
      spotAnswers: [] as Array<Answer | null>,
      rest: { x: 0, y: 0 } as Point,
      rowY: 0,
      gap: 44,
      max: 10,
      start: null as number | null,
      cut: false,
      nextClick: 0,
      settled: false,
      ptr: null as Point | null,
      live: null as Answer | null,
      wanted: null as string | null,
      inFlight: false,
      dabs: [] as Dab[],
      selectedDab: null as number | null,
      hoveredDab: -1,
      pressAt: -1,
      pressSpot: null as Point | null,
      pressHex: null as string | null,
      touched: false,
    }

    const dabRadius = () => (st.wide ? 15 : 12)
    const dabTargetX = (i: number, n: number) => st.w / 2 + (i - (n - 1) / 2) * st.gap
    const dabCenters = (): Point[] => {
      const n = st.dabs.length
      return st.dabs.map((d, i) => ({ x: d.sx ?? dabTargetX(i, n), y: st.rowY }))
    }

    const inside = (x: number, y: number) => {
      const xi = x | 0
      const yi = y | 0
      return !!st.mask && xi >= 0 && yi >= 0 && xi < st.w && yi < st.h && st.mask[(yi * st.w + xi) * 4 + 3] > 128
    }

    const rgbAt = (x: number, y: number): [number, number, number] => {
      if (!pix) return [245, 240, 232]
      const iw = img.naturalWidth
      const ih = img.naturalHeight
      const cx = Math.round(((x - st.cover.x) / st.cover.w) * (iw - 1))
      const cy = Math.round(((y - st.cover.y) / st.cover.h) * (ih - 1))
      let R = 0
      let G = 0
      let B = 0
      let n = 0
      for (let yy = cy - 1; yy <= cy + 1; yy++) {
        for (let xx = cx - 1; xx <= cx + 1; xx++) {
          if (xx < 0 || yy < 0 || xx >= iw || yy >= ih) continue
          const i = (yy * iw + xx) * 4
          R += pix[i]
          G += pix[i + 1]
          B += pix[i + 2]
          n++
        }
      }
      // Quantize to steps of 4 so nearby samples share one solve
      const q = (v: number) => Math.min(255, Math.round(v / n / 4) * 4)
      return n ? [q(R), q(G), q(B)] : [245, 240, 232]
    }
    const hexAt = (x: number, y: number) => rgbToHex(...rgbAt(x, y)).toUpperCase()

    // ---------- layout ----------
    const font = (fs: number) => `600 ${fs}px ${SERIF}`
    const setFont = (c: CanvasRenderingContext2D, fs: number) => {
      c.font = font(fs)
      c.letterSpacing = `${-0.03 * fs}px`
    }

    function layout() {
      const w = wrap!.clientWidth
      const h = wrap!.clientHeight
      if (!w || !h) return false
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      Object.assign(st, { w, h, dpr, wide: w > 500 })
      canvas!.width = Math.round(w * dpr)
      canvas!.height = Math.round(h * dpr)

      const m0 = document.createElement('canvas').getContext('2d')!
      setFont(m0, 200)
      const fs = Math.min((200 * (w - (st.wide ? 120 : 24))) / m0.measureText(WORD).width, h * (st.wide ? 0.42 : 0.30))
      setFont(m0, fs)
      const m = m0.measureText(WORD)
      st.fs = fs
      st.base = Math.round(h * (st.wide ? 0.62 : 0.56))
      const wx = (w - m.width) / 2
      st.box = {
        x: wx,
        y: st.base - m.actualBoundingBoxAscent,
        w: m.width,
        h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
      }

      // Cover the word's bounding box with the woodblock strip
      const ia = img.naturalWidth / img.naturalHeight
      let pw = st.box.w
      let ph = pw / ia
      if (ph < st.box.h) {
        ph = st.box.h
        pw = ph * ia
      }
      st.cover = { x: st.box.x + (st.box.w - pw) / 2, y: st.box.y + (st.box.h - ph) / 2, w: pw, h: ph }

      // Build the tactile recessed woodblock wordmark once per layout:
      // 1) Woodblock fill + inner top-left recessed shadow inside the letter silhouette
      const fillCanvas = document.createElement('canvas')
      fillCanvas.width = canvas!.width
      fillCanvas.height = canvas!.height
      const fc = fillCanvas.getContext('2d')!
      fc.setTransform(dpr, 0, 0, dpr, 0, 0)
      setFont(fc, fs)
      fc.fillText(WORD, wx, st.base)
      fc.globalCompositeOperation = 'source-in'
      fc.drawImage(img, st.cover.x, st.cover.y, st.cover.w, st.cover.h)

      // Inverted letter stencil casts a soft inner shadow from the top-left paper lip
      const stencil = document.createElement('canvas')
      stencil.width = canvas!.width
      stencil.height = canvas!.height
      const sc = stencil.getContext('2d')!
      sc.setTransform(dpr, 0, 0, dpr, 0, 0)
      sc.fillStyle = '#1b1610'
      sc.fillRect(0, 0, w, h)
      sc.globalCompositeOperation = 'destination-out'
      setFont(sc, fs)
      sc.fillText(WORD, wx, st.base)

      fc.globalCompositeOperation = 'source-atop'
      fc.shadowColor = 'rgba(22, 17, 11, 0.44)'
      fc.shadowBlur = Math.max(2.6, fs * 0.032)
      fc.shadowOffsetX = Math.max(1.2, fs * 0.014)
      fc.shadowOffsetY = Math.max(1.8, fs * 0.020)
      fc.drawImage(stencil, 0, 0, w, h)
      fc.shadowColor = 'transparent'

      // 2) Final wordmark layer: paper catch-light + filled/recessed letters + crisp warm-ink framing
      const layer = document.createElement('canvas')
      layer.width = canvas!.width
      layer.height = canvas!.height
      const lc = layer.getContext('2d')!
      lc.setTransform(dpr, 0, 0, dpr, 0, 0)
      setFont(lc, fs)
      lc.fillStyle = 'rgba(255, 253, 248, 0.78)'
      lc.fillText(WORD, wx + 0.9, st.base + 1.2)
      lc.drawImage(fillCanvas, 0, 0, w, h)
      lc.lineWidth = Math.max(1.15, fs / 74)
      lc.strokeStyle = 'rgba(48, 46, 41, 0.84)'
      lc.lineJoin = 'round'
      lc.miterLimit = 2
      lc.strokeText(WORD, wx, st.base)
      st.layer = layer

      // Hit-test mask for letter interior
      const mc = document.createElement('canvas')
      mc.width = w
      mc.height = h
      const mx = mc.getContext('2d', { willReadFrequently: true })!
      setFont(mx, fs)
      mx.fillText(WORD, wx, st.base)
      st.mask = mx.getImageData(0, 0, w, h).data

      st.spots = pickSpots(st.box, Math.max(3, fs * 0.045), inside, rgbAt, labDistance)
      st.rowY = h - (st.wide ? 54 : 56)
      st.gap = st.wide ? 44 : 34
      st.max = st.wide ? 10 : 8
      const loupeR = st.wide ? 24 : 20
      const rightClearX = st.box.x + st.box.w + loupeR + 10
      st.rest = rightClearX + loupeR + 6 <= w
        ? { x: rightClearX, y: st.box.y + st.box.h * 0.56 }
        : { x: Math.min(w - loupeR - 12, st.box.x + st.box.w - loupeR * 0.5), y: st.rowY }
      return true
    }

    // ---------- the opening ----------
    function applyOpeningAnswers(spots: Point[], answers: Answer[], again: boolean) {
      st.spotAnswers = answers
      if (again) {
        // Palette changed: refresh existing opening dabs if untouched, otherwise keep ready for pointing
        if (!st.touched && st.dabs.length === spots.length) {
          st.dabs = spots.map((s, i) => ({ answer: answers[i], born: -1e9, from: s, sx: st.dabs[i]?.sx }))
          if (st.selectedDab !== null && st.dabs[st.selectedDab]) {
            st.live = st.dabs[st.selectedDab].answer
          }
        }
        render()
        return
      }
      if (reduced || st.touched) {
        // Reduced motion: show crisp wordmark, 3 mixed dabs, and pinned Beat 3 card immediately
        if (!st.touched) {
          st.dabs = spots.map((s, i) => ({ answer: answers[i], born: -1e9, from: s }))
          st.selectedDab = 2
          st.live = answers[2]
        }
        st.settled = true
      } else {
        st.start = now()
      }
      render()
    }

    async function prepareOpening(again = false) {
      const spots = st.spots
      if (!spots) {
        st.settled = true
        render()
        return
      }

      // Fast path: web default palette starts immediately with zero worker/catalog cold-start delay
      if (isWebDefaultSolveOptions(optionsRef.current)) {
        const matchesPrecomputed = spots.every(
          (s, i) => labDistance(rgbAt(s.x, s.y), hexToRgb(DEFAULT_OPENING_ANSWERS[i].hex)) < 0.045,
        )
        if (matchesPrecomputed) {
          const answers = DEFAULT_OPENING_ANSWERS.map((a) => a)
          spots.forEach((s, i) => {
            done.set(answers[i].hex, answers[i])
            done.set(hexAt(s.x, s.y), answers[i])
          })
          applyOpeningAnswers(spots, answers, again)
          return
        }
      }

      // Live path: custom user palette (or non-default image) solves via worker + catalog
      const all = Promise.all(spots.map((s) => answerFor(hexAt(s.x, s.y))))
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), OPENING_WAIT_SECONDS * 1000))
      const answers = await Promise.race([all, timeout])
      if (disposed || spots !== st.spots) return
      if (!answers || answers.some((a) => !a)) {
        st.settled = true
        render()
        return
      }
      applyOpeningAnswers(spots, answers as Answer[], again)
    }

    resetAnswersRef.current = () => {
      pending = new Map()
      done = new Map()
      st.live = null
      if (st.spots) void prepareOpening(true)
    }

    const openingTime = () => (st.start === null ? -1 : now() - st.start)
    const openingRunning = () => st.start !== null && !st.cut && openingTime() < OPENING.end

    // ---------- pointer ----------
    function want(hex: string) {
      const key = hex.toUpperCase()
      st.wanted = key
      if (done.has(key)) {
        st.live = done.get(key) ?? st.live
        return
      }
      void pump()
    }

    async function pump() {
      if (st.inFlight || !st.wanted) return
      const hex = st.wanted
      st.inFlight = true
      await answerFor(hex)
      st.inFlight = false
      if (disposed) return
      if (st.wanted === hex) st.live = done.get(hex) ?? st.live
      else if (st.wanted && done.has(st.wanted)) st.live = done.get(st.wanted) ?? st.live
      else void pump()
      render()
    }

    const pos = (e: PointerEvent): Point => {
      const r = canvas!.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }

    function updateCursor(overDab: boolean) {
      canvas!.style.cursor = overDab ? 'pointer' : ''
    }

    function take(e: PointerEvent) {
      const p = pos(e)
      st.ptr = p
      if (!st.touched) {
        st.touched = true
        if (openingRunning()) {
          st.cut = true
          // If the user jumped in mid-opening, finish populating any unseen default dabs cleanly
          if (st.spots && st.spotAnswers.length === 3 && st.dabs.length === 0) {
            st.dabs = st.spots.map((s, i) => ({ answer: st.spotAnswers[i]!, born: -1e9, from: s }))
          }
          st.settled = true
        }
      }
      const dabHit = dabAtPoint(p, dabCenters(), dabRadius() + 8)
      st.hoveredDab = dabHit
      updateCursor(dabHit >= 0)
      if (dabHit < 0 && inside(p.x, p.y)) {
        st.selectedDab = null
        want(hexAt(p.x, p.y))
      }
      render()
    }

    const onMove = (e: PointerEvent) => take(e)

    const onDown = (e: PointerEvent) => {
      take(e)
      const p = st.ptr!
      const dabHit = dabAtPoint(p, dabCenters(), dabRadius() + 10)
      if (dabHit >= 0) {
        st.selectedDab = dabHit
        st.live = st.dabs[dabHit].answer
        st.wanted = st.live.hex
        render()
        return
      }
      if (!inside(p.x, p.y)) return
      const sampledHex = hexAt(p.x, p.y)
      st.pressAt = now()
      st.pressSpot = p
      st.pressHex = sampledHex
      st.selectedDab = null
      void answerFor(sampledHex).then((a) => {
        if (!a || disposed) return
        st.dabs.push({ answer: a, born: now(), from: p })
        if (st.dabs.length > st.max) st.dabs.shift()
        st.selectedDab = st.dabs.length - 1
        st.live = a
        render()
      })
      render()
    }

    // A mouse that leaves parks the loupe while keeping the active/pinned card readable
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        st.ptr = null
        st.hoveredDab = -1
        updateCursor(false)
        if (st.selectedDab === null && st.dabs.length > 0) {
          st.selectedDab = st.dabs.length - 1
          st.live = st.dabs[st.selectedDab].answer
        }
        render()
      }
    }

    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointerleave', onLeave)

    // ---------- drawing primitives ----------
    function impastoPath(c: CanvasRenderingContext2D, cx: number, cy: number, r: number, seed: number) {
      c.beginPath()
      const steps = 36
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2
        const k =
          1 +
          0.065 * Math.sin(3 * a + seed) +
          0.045 * Math.sin(5 * a + seed * 1.7) +
          0.025 * Math.sin(7 * a + seed * 2.3)
        const x = cx + Math.cos(a) * r * k
        const y = cy + Math.sin(a) * r * k * 0.87
        if (i) c.lineTo(x, y)
        else c.moveTo(x, y)
      }
      c.closePath()
    }

    function drawImpastoDab(
      cx: number,
      cy: number,
      r: number,
      seed: number,
      color: string,
      selected: boolean,
      hovered: boolean,
    ) {
      if (r <= 0.4) return
      const c = ctx!
      const drawR = r * (selected ? 1.07 : hovered ? 1.04 : 1)

      c.save()
      // Active / hover selection halo
      if (selected || hovered) {
        c.beginPath()
        c.ellipse(cx, cy, drawR + 4.5, (drawR + 4.5) * 0.9, 0, 0, Math.PI * 2)
        c.strokeStyle = selected ? 'rgba(48, 46, 41, 0.72)' : 'rgba(48, 46, 41, 0.30)'
        c.lineWidth = selected ? 1.5 : 1.1
        c.stroke()
      }

      // Soft directional drop shadow (matching top-left studio light)
      c.save()
      c.shadowColor = 'rgba(38, 28, 18, 0.24)'
      c.shadowBlur = Math.max(4, drawR * 0.45)
      c.shadowOffsetX = 1.2
      c.shadowOffsetY = Math.max(2, drawR * 0.18)
      impastoPath(c, cx, cy, drawR, seed)
      c.fillStyle = color
      c.fill()
      c.restore()

      // Subtle inner impasto shading, brushstroke swirl, and wet specular highlight
      c.save()
      impastoPath(c, cx, cy, drawR, seed)
      c.clip()

      // Lower-right thick paint body shadow
      const shade = c.createRadialGradient(
        cx - drawR * 0.25,
        cy - drawR * 0.25,
        drawR * 0.15,
        cx + drawR * 0.18,
        cy + drawR * 0.22,
        drawR * 1.15,
      )
      shade.addColorStop(0, 'rgba(255, 255, 255, 0.14)')
      shade.addColorStop(0.62, 'rgba(0, 0, 0, 0)')
      shade.addColorStop(1, 'rgba(18, 12, 8, 0.28)')
      c.fillStyle = shade
      c.fillRect(cx - drawR * 1.3, cy - drawR * 1.3, drawR * 2.6, drawR * 2.6)

      // Painterly impasto ridge arc
      c.beginPath()
      c.arc(cx + drawR * 0.08, cy + drawR * 0.06, drawR * 0.56, 0.25, 2.2)
      c.strokeStyle = 'rgba(255, 255, 255, 0.16)'
      c.lineWidth = Math.max(1.2, drawR * 0.13)
      c.lineCap = 'round'
      c.stroke()

      // Wet top-left primary specular highlight
      c.beginPath()
      c.ellipse(cx - drawR * 0.30, cy - drawR * 0.31, drawR * 0.34, drawR * 0.15, -0.52, 0, Math.PI * 2)
      c.fillStyle = 'rgba(255, 255, 255, 0.42)'
      c.fill()

      // Crisp secondary pinpoint wet glint
      c.beginPath()
      c.arc(cx - drawR * 0.44, cy - drawR * 0.14, Math.max(1, drawR * 0.08), 0, Math.PI * 2)
      c.fillStyle = 'rgba(255, 255, 255, 0.55)'
      c.fill()
      c.restore()

      // Subtle rim definition so pale mixes stay legible on cotton paper
      impastoPath(c, cx, cy, drawR, seed)
      c.strokeStyle = 'rgba(48, 46, 41, 0.16)'
      c.lineWidth = 0.8
      c.stroke()
      c.restore()
    }

    function drawDroplet(
      x: number,
      y: number,
      r: number,
      scaleX: number,
      scaleY: number,
      angle: number,
      alpha: number,
      color: string,
    ) {
      if (r <= 0.3 || alpha <= 0.01) return
      const c = ctx!
      c.save()
      c.globalAlpha = alpha
      c.translate(x, y)
      c.rotate(angle)
      c.scale(scaleX, scaleY)

      c.shadowColor = 'rgba(38, 28, 18, 0.18)'
      c.shadowBlur = 4
      c.shadowOffsetY = 1.5
      c.beginPath()
      c.arc(0, 0, r, 0, Math.PI * 2)
      c.fillStyle = color
      c.fill()
      c.shadowColor = 'transparent'

      c.strokeStyle = 'rgba(48, 46, 41, 0.22)'
      c.lineWidth = 0.75
      c.stroke()

      // Wet gloss glint on droplet
      c.beginPath()
      c.ellipse(-r * 0.28, -r * 0.28, r * 0.34, r * 0.18, -0.5, 0, Math.PI * 2)
      c.fillStyle = 'rgba(255, 255, 255, 0.48)'
      c.fill()
      c.restore()
    }

    function drawRipple(spot: Point, hex: string, progress: number) {
      if (progress <= 0 || progress >= 1) return
      const c = ctx!
      const baseR = st.wide ? 24 : 20
      const rNow = baseR * (0.48 + progress * 1.45)
      const fade = (1 - progress) ** 1.6
      c.save()
      c.globalAlpha = fade * 0.65
      c.beginPath()
      c.arc(spot.x, spot.y, rNow, 0, Math.PI * 2)
      c.strokeStyle = hex
      c.lineWidth = 2.6 * (1 - progress * 0.5)
      c.stroke()

      c.globalAlpha = fade * 0.78
      c.beginPath()
      c.arc(spot.x, spot.y, rNow * 0.86, 0, Math.PI * 2)
      c.strokeStyle = '#ffffff'
      c.lineWidth = 1.2
      c.stroke()
      c.restore()
    }

    function drawOpticalLoupe(
      x: number,
      y: number,
      fill: string | null,
      press: number,
      resting: number,
      tNow: number,
    ) {
      const c = ctx!
      const baseR = st.wide ? 24 : 20
      const pp = pressProfile(press)

      // Inviting idle breathing pulse & glass glint at rest (disabled under prefers-reduced-motion)
      const idleAlive = resting > 0.85 && !reduced && !st.touched
      const breathPhase = idleAlive ? (tNow % 3.2) / 3.2 : 0
      const breathScale = idleAlive ? 1 + 0.028 * Math.sin(breathPhase * Math.PI * 2) : 1
      const rr = baseR * pp.scale * breathScale
      const lx = x
      const ly = y + pp.dy

      c.save()

      // Soft expanding pulse ring while resting to invite touch
      if (idleAlive) {
        const haloP = (tNow % 3.2) / 1.45
        if (haloP < 1) {
          c.save()
          c.globalAlpha = (1 - haloP) ** 2 * 0.34
          c.beginPath()
          c.arc(lx, ly, rr + 3 + haloP * 15, 0, Math.PI * 2)
          c.strokeStyle = INK
          c.lineWidth = 1.25
          c.stroke()
          c.restore()
        }
      }

      // Grounded cast shadow (tightens closer to paper during tactile press dip)
      c.save()
      c.beginPath()
      c.arc(lx, ly, rr + 2, 0, Math.PI * 2)
      c.shadowColor = 'rgba(30, 24, 18, 0.28)'
      c.shadowBlur = pp.dy > 0.5 ? 7 : 14
      c.shadowOffsetX = 1.2
      c.shadowOffsetY = pp.dy > 0.5 ? 2 : 5
      c.fillStyle = PAPER
      c.fill()
      c.restore()

      // 2.5× Live Optical Magnification Lens
      c.save()
      c.beginPath()
      c.arc(lx, ly, rr, 0, Math.PI * 2)
      c.clip()

      // Warm cotton paper backing inside the lens
      c.fillStyle = PAPER
      c.fillRect(lx - rr - 1, ly - rr - 1, rr * 2 + 2, rr * 2 + 2)

      // Magnify the rendered woodblock wordmark layer 2.5× centered directly under (x, y)
      if (st.layer) {
        c.save()
        c.translate(lx, ly)
        c.scale(LOUPE_MAG, LOUPE_MAG)
        c.translate(-x, -y)
        c.drawImage(st.layer, 0, 0, st.w, st.h)
        c.restore()
      }

      // Subtle optical glass edge curvature vignette
      const lensGrad = c.createRadialGradient(lx - rr * 0.2, ly - rr * 0.2, rr * 0.25, lx, ly, rr)
      lensGrad.addColorStop(0, 'rgba(255, 255, 255, 0.06)')
      lensGrad.addColorStop(0.76, 'rgba(48, 46, 41, 0)')
      lensGrad.addColorStop(1, 'rgba(32, 26, 20, 0.18)')
      c.fillStyle = lensGrad
      c.fillRect(lx - rr, ly - rr, rr * 2, rr * 2)

      // Top-left glass specular crescent
      c.beginPath()
      c.ellipse(lx - rr * 0.28, ly - rr * 0.36, rr * 0.44, rr * 0.18, -0.55, 0, Math.PI * 2)
      c.fillStyle = 'rgba(255, 255, 255, 0.34)'
      c.fill()

      // Subtle diagonal glint sweep across the glass at idle rest
      if (idleAlive) {
        const gPhase = (tNow % 3.6) / 0.65
        if (gPhase < 1) {
          const offset = lerp(-rr * 1.9, rr * 1.9, gPhase)
          c.save()
          c.translate(lx + offset, ly)
          c.rotate(-0.55)
          const glint = c.createLinearGradient(-10, 0, 10, 0)
          glint.addColorStop(0, 'rgba(255,255,255,0)')
          glint.addColorStop(0.5, 'rgba(255,255,255,0.42)')
          glint.addColorStop(1, 'rgba(255,255,255,0)')
          c.fillStyle = glint
          c.fillRect(-10, -rr * 1.5, 20, rr * 3)
          c.restore()
        }
      }

      // Crisp center sampling reticle (clear 6px center aperture so you see the sampled pixel)
      const gap = 3.5
      const arm = 5.5
      const drawCross = (strokeStyle: string, lineWidth: number) => {
        c.beginPath()
        c.moveTo(lx - gap - arm, ly)
        c.lineTo(lx - gap, ly)
        c.moveTo(lx + gap, ly)
        c.lineTo(lx + gap + arm, ly)
        c.moveTo(lx, ly - gap - arm)
        c.lineTo(lx, ly - gap)
        c.moveTo(lx, ly + gap)
        c.lineTo(lx, ly + gap + arm)
        c.strokeStyle = strokeStyle
        c.lineWidth = lineWidth
        c.lineCap = 'round'
        c.stroke()
      }
      drawCross('rgba(255, 255, 255, 0.82)', 2.2)
      drawCross('rgba(48, 46, 41, 0.82)', 1)

      c.beginPath()
      c.arc(lx, ly, 1.35, 0, Math.PI * 2)
      c.fillStyle = fill ?? INK
      c.fill()
      c.restore() // end lens clip

      // Subtle sampled-hue ring + crisp white inner bezel + fine dark brass/ink outer rim
      c.beginPath()
      c.arc(lx, ly, rr + 1.8, 0, Math.PI * 2)
      c.strokeStyle = fill ?? '#cfc7b9'
      c.lineWidth = 3.4
      c.stroke()

      c.beginPath()
      c.arc(lx, ly, rr, 0, Math.PI * 2)
      c.strokeStyle = 'rgba(255, 255, 255, 0.94)'
      c.lineWidth = 1.5
      c.stroke()

      c.beginPath()
      c.arc(lx, ly, rr + 3.6, 0, Math.PI * 2)
      c.strokeStyle = 'rgba(48, 46, 41, 0.56)'
      c.lineWidth = 1
      c.stroke()

      c.restore()
    }

    function drawCard(anchor: Point, a: Answer, alpha: number, connectLeader: boolean, leaderStopGap: number) {
      if (alpha <= 0.01) return
      const c = ctx!
      const wide = st.wide
      const th = wide ? 66 : 62
      const pad = wide ? 10 : 9
      const swatchW = wide ? 48 : 44
      const swatchH = wide ? 35 : 32
      const rightStartOffset = pad + swatchW + (wide ? 11 : 10)
      const maxCardW = st.w - 12

      // Measure proportional pigment pills on Row 1 (scale font down slightly only if needed on tiny phones)
      const maxAmount = Math.max(1, ...a.tubes.map((tb) => tb.amount))
      let pillFont = wide ? 11.5 : 10.5
      const pillGap = wide ? 5 : 4
      const pillH = wide ? 22 : 20

      const measurePills = (fs: number) => {
        const items = a.tubes.map((tb) => {
          const countText = tb.isParts ? `${tb.amount}` : `${Math.round(tb.amount * 100)}%`
          const labelText = ` ${tb.shortName}`
          c.font = `600 ${fs}px ${SANS}`
          const cw = c.measureText(countText).width
          c.font = `400 ${fs}px ${SANS}`
          const lw = c.measureText(labelText).width
          const beadR = lerp(wide ? 3.2 : 2.8, wide ? 5.1 : 4.3, Math.sqrt(tb.amount / maxAmount))
          const padX = wide ? 6.5 : 5.5
          const w = padX + beadR * 2 + 4.5 + cw + lw + padX
          return { tb, countText, labelText, cw, lw, beadR, padX, w }
        })
        const total = items.reduce((sum, it) => sum + it.w, 0) + Math.max(0, items.length - 1) * pillGap
        return { items, total }
      }

      let pills = measurePills(pillFont)
      const maxRightW = maxCardW - rightStartOffset - pad
      while (pillFont > 8.5 && pills.total > maxRightW) {
        pillFont -= 0.5
        pills = measurePills(pillFont)
      }

      // Measure distinct DMC thread pill on Row 2
      const dmcFont = wide ? 11 : 10
      const dmcNum = `DMC ${a.thread.number}`
      const dmcName = ` · ${a.thread.name}`
      c.font = `600 ${dmcFont}px ${SANS}`
      const dmcNumW = c.measureText(dmcNum).width
      c.font = `400 ${dmcFont}px ${SANS}`
      const dmcNameW = c.measureText(dmcName).width
      const dmcPillW = Math.min(maxRightW, 8 + 9 + 6 + dmcNumW + dmcNameW + 9)

      const contentRightW = Math.max(pills.total, dmcPillW)
      const tw = Math.min(maxCardW, Math.max(wide ? 250 : 210, rightStartOffset + contentRightW + pad))
      const r = tagRect(anchor, st.box, st.w, tw, th)

      // Subtle pop-in vertical slide on appear
      const slideY = (1 - alpha) * 4
      const ry = r.y + slideY

      c.save()
      c.globalAlpha = alpha

      // Delicate leader line to the sampled spot (stops at loupe rim when loupe is over spot,
      // or terminates in a crisp anchor dot on the letter when pinned while loupe rests)
      if (connectLeader) {
        const joinX = clamp(anchor.x, r.x + 14, r.x + r.w - 14)
        const targetY = anchor.y - leaderStopGap
        c.beginPath()
        c.moveTo(anchor.x, targetY)
        c.lineTo(joinX, ry + r.h)
        c.strokeStyle = 'rgba(48, 46, 41, 0.28)'
        c.lineWidth = 1
        c.stroke()
        if (leaderStopGap <= 6) {
          c.beginPath()
          c.arc(anchor.x, anchor.y, 3, 0, Math.PI * 2)
          c.fillStyle = a.hex
          c.fill()
          c.strokeStyle = '#fcfaf5'
          c.lineWidth = 1.4
          c.stroke()
        }
      }

      // Card body (warm studio ivory with soft shadow & hairline border)
      c.save()
      c.shadowColor = 'rgba(40, 30, 20, 0.16)'
      c.shadowBlur = 14
      c.shadowOffsetY = 4
      c.beginPath()
      c.roundRect(r.x, ry, r.w, r.h, 10)
      c.fillStyle = '#fcfaf5'
      c.fill()
      c.restore()

      c.beginPath()
      c.roundRect(r.x, ry, r.w, r.h, 10)
      c.strokeStyle = 'rgba(48, 46, 41, 0.15)'
      c.lineWidth = 1
      c.stroke()

      // Left column: clearly framed Split Swatch (Sample | Mix) + crisp micro-caption
      const sx = r.x + pad
      const sy = ry + (wide ? 8 : 7)
      c.save()
      c.beginPath()
      c.roundRect(sx, sy, swatchW, swatchH, 6)
      c.clip()
      c.fillStyle = a.hex
      c.fillRect(sx, sy, swatchW / 2, swatchH)
      c.fillStyle = a.mixHex
      c.fillRect(sx + swatchW / 2, sy, swatchW / 2, swatchH)
      // Delicate center seam
      c.fillStyle = 'rgba(255, 255, 255, 0.5)'
      c.fillRect(sx + swatchW / 2 - 0.5, sy, 1, swatchH)
      c.restore()

      c.beginPath()
      c.roundRect(sx, sy, swatchW, swatchH, 6)
      c.strokeStyle = 'rgba(48, 46, 41, 0.24)'
      c.lineWidth = 1
      c.stroke()

      c.fillStyle = 'rgba(48, 46, 41, 0.58)'
      c.font = `500 ${wide ? 8.2 : 7.5}px ${SANS}`
      c.textAlign = 'center'
      c.textBaseline = 'alphabetic'
      c.fillText('Sample · Mix', sx + swatchW / 2, sy + swatchH + (wide ? 11 : 10.5))

      // Right Row 1: Visual proportional pigment pills/beads
      const rx = r.x + rightStartOffset
      const row1Y = ry + (wide ? 8 : 7)
      let px = rx
      c.textAlign = 'left'
      c.textBaseline = 'middle'
      for (const it of pills.items) {
        if (px + it.w > r.x + r.w - pad + 1) break
        c.beginPath()
        c.roundRect(px, row1Y, it.w, pillH, pillH / 2)
        c.fillStyle = '#f2ece1'
        c.fill()
        c.strokeStyle = 'rgba(48, 46, 41, 0.11)'
        c.lineWidth = 0.75
        c.stroke()

        // Proportional colored pigment bead
        const bx = px + it.padX + it.beadR
        const by = row1Y + pillH / 2
        c.beginPath()
        c.arc(bx, by, it.beadR, 0, Math.PI * 2)
        c.fillStyle = it.tb.hex
        c.fill()
        c.strokeStyle = 'rgba(48, 46, 41, 0.28)'
        c.lineWidth = 0.75
        c.stroke()

        // Part count + concise pigment name
        const tx = bx + it.beadR + 4.5
        c.fillStyle = INK
        c.font = `600 ${pillFont}px ${SANS}`
        c.fillText(it.countText, tx, by + 0.5)
        c.fillStyle = 'rgba(48, 46, 41, 0.80)'
        c.font = `400 ${pillFont}px ${SANS}`
        c.fillText(it.labelText, tx + it.cw, by + 0.5)

        px += it.w + pillGap
      }

      // Right Row 2: Distinct DMC thread pill
      const row2Y = row1Y + pillH + (wide ? 6 : 5)
      const dmcH = wide ? 21 : 20
      const availDmcW = Math.min(dmcPillW, r.x + r.w - pad - rx)
      c.beginPath()
      c.roundRect(rx, row2Y, availDmcW, dmcH, dmcH / 2)
      c.fillStyle = '#ffffff'
      c.fill()
      c.strokeStyle = 'rgba(48, 46, 41, 0.15)'
      c.lineWidth = 0.85
      c.stroke()

      const dmcMidY = row2Y + dmcH / 2
      const dotX = rx + 11.5
      c.beginPath()
      c.arc(dotX, dmcMidY, 4.5, 0, Math.PI * 2)
      c.fillStyle = a.thread.hex
      c.fill()
      c.strokeStyle = 'rgba(48, 46, 41, 0.28)'
      c.lineWidth = 0.75
      c.stroke()
      // Tiny thread sheen highlight
      c.beginPath()
      c.arc(dotX - 1.3, dmcMidY - 1.3, 1.2, 0, Math.PI * 2)
      c.fillStyle = 'rgba(255, 255, 255, 0.48)'
      c.fill()

      c.save()
      c.beginPath()
      c.rect(rx + 18, row2Y, Math.max(0, availDmcW - 24), dmcH)
      c.clip()
      const dtx = rx + 21
      c.fillStyle = INK
      c.font = `600 ${dmcFont}px ${SANS}`
      c.fillText(dmcNum, dtx, dmcMidY + 0.5)
      c.fillStyle = 'rgba(48, 46, 41, 0.68)'
      c.font = `400 ${dmcFont}px ${SANS}`
      c.fillText(dmcName, dtx + dmcNumW, dmcMidY + 0.5)
      c.restore()

      c.restore()
    }

    // ---------- animation loop ----------
    let frame = 0
    function render() {
      if (!frame && !disposed) frame = requestAnimationFrame(draw)
    }

    function draw() {
      frame = 0
      if (!st.layer) return
      const c = ctx!
      const t = openingTime()
      const tNow = now()

      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, canvas!.width, canvas!.height)
      c.drawImage(st.layer, 0, 0)
      c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0)

      const running = openingRunning()
      if (running && st.spots) {
        while (st.nextClick < 3 && t >= OPENING.clicks[st.nextClick]) {
          const i = st.nextClick++
          st.dabs.push({ answer: st.spotAnswers[i]!, born: st.start! + OPENING.clicks[i], from: st.spots[i] })
          st.selectedDab = i
        }
      }
      if (st.start !== null && !running && !st.settled) {
        st.settled = true
        if (!st.touched && st.dabs.length >= 3) {
          st.selectedDab = 2
          st.live = st.dabs[2].answer
        }
      }

      // Determine loupe pose, active click press, pigment ripple, and which card to display
      let L: (Point & { resting?: number }) | null = null
      let shown: Answer | null = null
      let cardAnchor: Point | null = null
      let connectLeader = true
      let tagAlpha = 0
      let fill: string | null = null
      let press = 0
      let rippleSpot: Point | null = null
      let rippleHex: string | null = null

      if (st.ptr) {
        const overDab = st.hoveredDab >= 0
        if (!overDab) {
          L = st.ptr
          if (inside(L.x, L.y)) fill = hexAt(L.x, L.y)
        }
        if (st.selectedDab !== null && st.dabs[st.selectedDab]) {
          shown = st.dabs[st.selectedDab].answer
          const dc = dabCenters()[st.selectedDab]
          cardAnchor = { x: dc?.x ?? st.w / 2, y: st.box.y }
          connectLeader = false
          tagAlpha = 1
        } else if (st.live) {
          shown = st.live
          cardAnchor = st.ptr
          connectLeader = inside(st.ptr.x, st.ptr.y)
          tagAlpha = st.wanted && !done.has(st.wanted) ? 0.65 : 1
        }
        if (st.pressAt > 0) {
          press = seg(tNow, st.pressAt, st.pressAt + PRESS_SECONDS)
          if (press > 0 && press < 1) {
            rippleSpot = st.pressSpot
            rippleHex = st.pressHex
          }
        }
      } else if (st.spots && (running || (st.start !== null && !st.cut))) {
        L = loupeAt(Math.min(t, OPENING.end), st.spots, st.rest)
        const ot = openingTag(t)
        if (ot.index >= 0 && st.spotAnswers[ot.index]) {
          shown = st.spotAnswers[ot.index]
          tagAlpha = ot.alpha
          // Beat 3 stays anchored to Spot 2 even after the loupe glides to its resting perch
          cardAnchor = st.spots[ot.index]
          connectLeader = true
          if (L && (L.resting ?? 0) < 0.25) fill = shown?.hex ?? null
        }
        // Check active opening click press & ripple
        for (let i = 0; i < OPENING.clicks.length; i++) {
          const ck = OPENING.clicks[i]
          if (t >= ck - 0.01 && t < ck + PRESS_SECONDS) {
            const p = seg(t, ck - 0.01, ck + PRESS_SECONDS)
            if (p > press) {
              press = p
              rippleSpot = st.spots[i]
              rippleHex = st.spotAnswers[i]?.hex ?? null
            }
          }
        }
      } else if (st.settled && st.spots) {
        L = { ...st.rest, resting: 1 }
        if (st.selectedDab !== null && st.dabs[st.selectedDab]) {
          shown = st.dabs[st.selectedDab].answer
          // On initial settled/reduced state with Beat 3 pinned, anchor cleanly to Spot 2
          if (!st.touched && st.selectedDab === 2 && st.spots[2]) {
            cardAnchor = st.spots[2]
            connectLeader = true
          } else {
            const dc = dabCenters()[st.selectedDab]
            cardAnchor = { x: dc?.x ?? st.w / 2, y: st.box.y }
            connectLeader = false
          }
          tagAlpha = 1
        }
      }

      // Draw subtle pigment ripple inside the sampled letter on click
      if (rippleSpot && rippleHex && press > 0 && press < 1) {
        drawRipple(rippleSpot, rippleHex, pressProfile(press).ripple)
      }

      // Palette row: staggered gravity-arcing droplets -> impact squash + orbital swirl -> impasto dab
      const n = st.dabs.length
      const R = dabRadius()
      let animating = running

      st.dabs.forEach((d, i) => {
        const sx = dabTargetX(i, n)
        d.sx = d.sx === undefined || reduced ? sx : lerp(d.sx, sx, 0.22)
        if (Math.abs(d.sx - sx) > 0.3) animating = true
        const a = d.answer
        const age = tNow - d.born
        const isSelected = st.selectedDab === i
        const isHovered = st.hoveredDab === i

        if (reduced || age >= DROP_SECONDS) {
          drawImpastoDab(d.sx, st.rowY, R, i * 1.3 + d.from.x, a.mixHex, isSelected, isHovered)
          return
        }

        animating = true
        const m = a.tubes.length
        const maxAmount = Math.max(1, ...a.tubes.map((tb) => tb.amount))

        // Central impasto dab coalesces as droplets arrive and swirl inward
        const firstLand = 0.44
        const lastSwirl = 0.04 + Math.max(0, m - 1) * 0.075 + 0.44 + 0.42
        const grow = settleProgress(seg(age, firstLand, lastSwirl))
        if (grow > 0.02) {
          const dabColor = crossHex(a.tubes[0]?.hex ?? a.mixHex, a.mixHex, clamp(grow * 1.15))
          drawImpastoDab(d.sx, st.rowY, R * grow, i * 1.3 + d.from.x, dabColor, isSelected && grow > 0.9, isHovered)
        }

        // Individual staggered pigment droplets on ballistic arcs + orbital swirl
        a.tubes.forEach((tb, j) => {
          const k = dropletKinematics(age, j, m, d.from, { x: d.sx!, y: st.rowY }, R)
          if (!k.visible) return
          const dropR = (st.wide ? 3.8 : 3.2) + (st.wide ? 5.8 : 4.6) * Math.sqrt(tb.amount / maxAmount)
          drawDroplet(k.x, k.y, dropR * k.radiusScale, k.scaleX, k.scaleY, k.angle, k.alpha, tb.hex)
        })
      })

      // Subtle interactive hint beneath the palette row once settled
      if (!st.touched && st.settled) {
        const ha = reduced || st.start === null ? 1 : seg(t, OPENING.hint, OPENING.hint + 0.55)
        if (ha < 1) animating = true
        c.save()
        c.globalAlpha = ha
        c.font = `12px ${SANS}`
        c.fillStyle = 'rgba(48, 46, 41, 0.58)'
        c.textAlign = 'center'
        c.textBaseline = 'alphabetic'
        c.fillText(
          st.wide ? 'Hover the letters or click a dab to inspect any mix' : 'Tap the letters or a dab to inspect any mix',
          st.w / 2,
          st.rowY + (st.wide ? 34 : 34),
        )
        c.restore()
      }

      // Draw callout card & optical loupe on top
      if (cardAnchor && shown && tagAlpha > 0) {
        const loupeOverAnchor = L !== null && Math.hypot(L.x - cardAnchor.x, L.y - cardAnchor.y) < 32
        const leaderStopGap = loupeOverAnchor ? (st.wide ? 26 : 22) : 3
        drawCard(cardAnchor, shown, tagAlpha, connectLeader, leaderStopGap)
      }
      if (L) {
        const resting = L.resting ?? 0
        drawOpticalLoupe(L.x, L.y, resting > 0.35 ? null : fill, press, resting, tNow)
        if (resting > 0.85 && !reduced && !st.touched) animating = true
      }

      if (press > 0 && press < 1) animating = true
      if (animating) render()
    }

    // ---------- start ----------
    let ro: ResizeObserver | null = null
    void (async () => {
      try {
        await Promise.all([img.decode(), document.fonts.load(font(100))])
      } catch {
        return
      }
      if (disposed) return
      const pc = document.createElement('canvas')
      pc.width = img.naturalWidth
      pc.height = img.naturalHeight
      const pcx = pc.getContext('2d', { willReadFrequently: true })!
      pcx.drawImage(img, 0, 0)
      pix = pcx.getImageData(0, 0, pc.width, pc.height).data
      if (!layout()) return
      render()
      onReadyRef.current?.()
      void prepareOpening()

      let lastW = st.w
      let lastH = st.h
      ro = new ResizeObserver(() => {
        if (wrap!.clientWidth === lastW && wrap!.clientHeight === lastH) return
        lastW = wrap!.clientWidth
        lastH = wrap!.clientHeight
        if (openingRunning()) st.cut = true
        st.ptr = null
        st.hoveredDab = -1
        updateCursor(false)
        if (layout()) {
          st.settled = true
          if (st.dabs.length === 0 && st.spots && st.spotAnswers.length === 3) {
            st.dabs = st.spots.map((s, i) => ({ answer: st.spotAnswers[i]!, born: -1e9, from: s }))
            st.selectedDab = 2
            st.live = st.dabs[2].answer
          }
          render()
        }
      })
      ro.observe(wrap!)
    })()

    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      ro?.disconnect()
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointerleave', onLeave)
    }
  }, [])

  return (
    <div ref={wrapRef} className={styles.livingWordLayer}>
      <canvas ref={canvasRef} className={styles.livingWordCanvas} />
    </div>
  )
}
