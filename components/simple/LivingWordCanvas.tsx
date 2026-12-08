'use client'

/**
 * The interactive layer of the welcome wordmark ("Living word"):
 * 1980s Apple 6-band horizontal spectrum meets ultra-modern Liquid Glass.
 *
 * - Draws "ColorWizard" in EB Garamond 600 sliced cleanly by the six horizontal spectrum bands
 *   (Emerald Green, Cadmium Gold, Tangerine Orange, Crimson Red, Royal Violet, Cobalt Blue),
 *   subtly etched into warm cotton paper with zero heavy outlines.
 * - Starts immediately with zero cold-start delay on the default palette using precomputed
 *   2-primary -> secondary answers (`DEFAULT_OPENING_ANSWERS`, verified live in unit tests).
 * - Glides a 2.5× Liquid Glass magnifying loupe smoothly left-to-right across Orange -> Green ->
 *   Violet with Apple-spring ease while ONE centered Liquid Glass HUD above morphs smoothly in
 *   place (split swatch + proportional primary ratio bar + DMC badge) and precision glass
 *   squircle swatches click quietly into a register below.
 * - Hovering or tapping any letter solves live (`solvePaint` + `loadDmcCatalog`); clicking any
 *   glass squircle swatch recalls its recipe in the HUD.
 * - With `prefers-reduced-motion`, shows the crisp wordmark, 3 glass squircle swatches, and the
 *   pinned Beat 3 Liquid Glass HUD immediately with zero motion, while full interaction works.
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
  hudRect,
  isWebDefaultSolveOptions,
  loupeAt,
  OPENING,
  openingHud,
  pickSpots,
  REGISTER_SECONDS,
  registerTileKinematics,
  SHUTTER_SECONDS,
  shutterProfile,
  WELCOME_PRIMARIES_SOLVE_OPTIONS,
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

interface SwatchTile {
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

function hexRgba(hex: string, alpha: number) {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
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

    // ---------- answers (live solver + DMC catalog; default welcome uses studio Primaries) ----------
    let pending = new Map<string, Promise<Answer | null>>()
    let done = new Map<string, Answer | null>()

    const effectiveSolveOptions = (): SolveOptions | undefined =>
      isWebDefaultSolveOptions(optionsRef.current) ? WELCOME_PRIMARIES_SOLVE_OPTIONS : optionsRef.current

    const answerFor = (hex: string): Promise<Answer | null> => {
      const key = hex.toUpperCase()
      const cached = done.get(key)
      if (cached !== undefined) return Promise.resolve(cached)
      let p = pending.get(key)
      if (!p) {
        const store = done
        p = Promise.all([solvePaint(key, effectiveSolveOptions()), loadDmcCatalog()])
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

    // ---------- the 6-band Apple spectrum fill ----------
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
      max: 9,
      start: null as number | null,
      cut: false,
      nextClick: 0,
      settled: false,
      ptr: null as Point | null,
      live: null as Answer | null,
      wanted: null as string | null,
      inFlight: false,
      dabs: [] as SwatchTile[],
      selectedDab: null as number | null,
      hoveredDab: -1,
      pressAt: -1,
      pressSpot: null as Point | null,
      pressHex: null as string | null,
      touched: false,
    }

    const tileSize = () => (st.wide ? 30 : 26)
    const tileTargetX = (i: number, n: number) => st.w / 2 + (i - (n - 1) / 2) * st.gap
    const tileCenters = (): Point[] => {
      const n = st.dabs.length
      return st.dabs.map((d, i) => ({ x: d.sx ?? tileTargetX(i, n), y: st.rowY }))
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

      // Map all 6 horizontal spectrum bands cleanly across the exact cap-height of "ColorWizard"
      st.cover = { ...st.box }

      // Build etched 1980s Apple 6-band wordmark once per layout (zero heavy comic outlines):
      const fillCanvas = document.createElement('canvas')
      fillCanvas.width = canvas!.width
      fillCanvas.height = canvas!.height
      const fc = fillCanvas.getContext('2d')!
      fc.setTransform(dpr, 0, 0, dpr, 0, 0)
      setFont(fc, fs)
      fc.fillText(WORD, wx, st.base)
      fc.globalCompositeOperation = 'source-in'
      fc.drawImage(img, st.cover.x, st.cover.y, st.cover.w, st.cover.h)

      // Subtle precision top-left recessed edge shadow inside the letters
      const stencil = document.createElement('canvas')
      stencil.width = canvas!.width
      stencil.height = canvas!.height
      const sc = stencil.getContext('2d')!
      sc.setTransform(dpr, 0, 0, dpr, 0, 0)
      sc.fillStyle = '#201912'
      sc.fillRect(0, 0, w, h)
      sc.globalCompositeOperation = 'destination-out'
      setFont(sc, fs)
      sc.fillText(WORD, wx, st.base)

      fc.globalCompositeOperation = 'source-atop'
      fc.shadowColor = 'rgba(32, 24, 16, 0.24)'
      fc.shadowBlur = Math.max(1.8, fs * 0.020)
      fc.shadowOffsetX = 0.8
      fc.shadowOffsetY = 1.1
      fc.drawImage(stencil, 0, 0, w, h)
      fc.shadowColor = 'transparent'

      const layer = document.createElement('canvas')
      layer.width = canvas!.width
      layer.height = canvas!.height
      const lc = layer.getContext('2d')!
      lc.setTransform(dpr, 0, 0, dpr, 0, 0)
      setFont(lc, fs)
      // Delicate lower-right paper catch-light
      lc.fillStyle = 'rgba(255, 253, 248, 0.86)'
      lc.fillText(WORD, wx + 0.7, st.base + 1.0)
      lc.drawImage(fillCanvas, 0, 0, w, h)
      // Hairline micro-edge definition ONLY (preserves crisp yellow band without heavy black outline)
      lc.lineWidth = Math.max(0.55, fs / 190)
      lc.strokeStyle = 'rgba(48, 46, 41, 0.28)'
      lc.lineJoin = 'round'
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

      // Use slightly tighter margin on small viewports so Band 1 (top green stripe) always finds W cleanly
      const spotMargin = Math.max(2, Math.min(4.5, fs * 0.036))
      st.spots = pickSpots(st.box, spotMargin, inside, rgbAt, labDistance)
      st.rowY = h - (st.wide ? 54 : 56)
      st.gap = st.wide ? 44 : 36
      st.max = st.wide ? 9 : 7
      const loupeR = st.wide ? 24 : 20
      const rightClearX = st.box.x + st.box.w + loupeR + 10
      st.rest = rightClearX + loupeR + 6 <= w
        ? { x: rightClearX, y: st.box.y + st.box.h * 0.54 }
        : { x: Math.min(w - loupeR - 12, st.box.x + st.box.w - loupeR * 0.5), y: st.rowY }
      return true
    }

    // ---------- the opening ----------
    function applyOpeningAnswers(spots: Point[], answers: Answer[], again: boolean) {
      st.spotAnswers = answers
      if (again) {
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

      if (isWebDefaultSolveOptions(optionsRef.current)) {
        const matchesPrecomputed = spots.every(
          (s, i) => labDistance(rgbAt(s.x, s.y), hexToRgb(DEFAULT_OPENING_ANSWERS[i].hex)) < 0.05,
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

    function updateCursor(overTile: boolean) {
      canvas!.style.cursor = overTile ? 'pointer' : ''
    }

    function take(e: PointerEvent) {
      const p = pos(e)
      st.ptr = p
      if (!st.touched) {
        st.touched = true
        if (openingRunning()) {
          st.cut = true
          if (st.spots && st.spotAnswers.length === 3 && st.dabs.length === 0) {
            st.dabs = st.spots.map((s, i) => ({ answer: st.spotAnswers[i]!, born: -1e9, from: s }))
          }
          st.settled = true
        }
      }
      const hit = dabAtPoint(p, tileCenters(), tileSize() * 0.5 + 8)
      st.hoveredDab = hit
      updateCursor(hit >= 0)
      if (hit < 0 && inside(p.x, p.y)) {
        st.selectedDab = null
        want(hexAt(p.x, p.y))
      }
      render()
    }

    const onMove = (e: PointerEvent) => take(e)

    const onDown = (e: PointerEvent) => {
      take(e)
      const p = st.ptr!
      const hit = dabAtPoint(p, tileCenters(), tileSize() * 0.5 + 10)
      if (hit >= 0) {
        st.selectedDab = hit
        st.live = st.dabs[hit].answer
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

    // ---------- Liquid Glass drawing primitives ----------

    /** Subtle optical shutter refraction ring on sample click. */
    function drawShutterRing(spot: Point, hex: string, progress: number) {
      if (progress <= 0 || progress >= 1) return
      const c = ctx!
      const baseR = st.wide ? 24 : 20
      const rNow = baseR + 2 + progress * 14
      const fade = (1 - progress) ** 1.8
      c.save()
      c.globalAlpha = fade * 0.55
      c.beginPath()
      c.arc(spot.x, spot.y, rNow, 0, Math.PI * 2)
      c.strokeStyle = hex
      c.lineWidth = 1.6
      c.stroke()

      c.globalAlpha = fade * 0.72
      c.beginPath()
      c.arc(spot.x, spot.y, rNow - 1.5, 0, Math.PI * 2)
      c.strokeStyle = '#ffffff'
      c.lineWidth = 1
      c.stroke()
      c.restore()
    }

    /** Precision Apple squircle glass swatch tile + whisper-clean primary-ratio micro-bar underneath. */
    function drawSwatchTile(
      cx: number,
      cy: number,
      tile: SwatchTile,
      age: number,
      selected: boolean,
      hovered: boolean,
    ) {
      const c = ctx!
      const k = reduced ? { scale: 1, alpha: 1, glint: 0, settled: true } : registerTileKinematics(age)
      const size = tileSize() * k.scale * (selected ? 1.04 : hovered ? 1.02 : 1)
      const liftY = selected ? -1.5 : hovered ? -0.8 : 0
      const x = cx - size / 2
      const y = cy - size / 2 + liftY
      const rad = st.wide ? 9 : 7.5
      const a = tile.answer

      c.save()
      c.globalAlpha = k.alpha

      // Crisp rounded-squircle active / hover instrument ring
      if (selected || hovered) {
        const pad = 4
        c.beginPath()
        c.roundRect(x - pad, y - pad, size + pad * 2, size + pad * 2, rad + 3)
        c.strokeStyle = selected ? 'rgba(48, 46, 41, 0.72)' : 'rgba(48, 46, 41, 0.28)'
        c.lineWidth = selected ? 1.4 : 1
        c.stroke()
      }

      // Soft Snow-White hardware elevation shadow + main color body
      c.save()
      c.shadowColor = 'rgba(34, 26, 18, 0.16)'
      c.shadowBlur = selected ? 10 : 7
      c.shadowOffsetY = selected ? 3.5 : 2.2
      c.beginPath()
      c.roundRect(x, y, size, size, rad)
      c.fillStyle = a.mixHex
      c.fill()
      c.restore()

      // Liquid Glass specular sheen & optional entry refraction sweep clipped inside squircle
      c.save()
      c.beginPath()
      c.roundRect(x, y, size, size, rad)
      c.clip()

      const gloss = c.createLinearGradient(x, y, x, y + size)
      gloss.addColorStop(0, 'rgba(255, 255, 255, 0.30)')
      gloss.addColorStop(0.45, 'rgba(255, 255, 255, 0.02)')
      gloss.addColorStop(1, 'rgba(16, 12, 8, 0.14)')
      c.fillStyle = gloss
      c.fillRect(x, y, size, size)

      if (k.glint > 0 && k.glint < 1) {
        const gx = lerp(x - size, x + size * 1.6, k.glint)
        c.save()
        c.translate(gx, cy)
        c.rotate(-0.45)
        const beam = c.createLinearGradient(-7, 0, 7, 0)
        beam.addColorStop(0, 'rgba(255,255,255,0)')
        beam.addColorStop(0.5, 'rgba(255,255,255,0.55)')
        beam.addColorStop(1, 'rgba(255,255,255,0)')
        c.fillStyle = beam
        c.fillRect(-7, -size, 14, size * 2)
        c.restore()
      }
      c.restore()

      // Inner crisp white glass bevel + delicate outer hairline
      c.beginPath()
      c.roundRect(x + 0.8, y + 0.8, size - 1.6, size - 1.6, Math.max(2, rad - 0.8))
      c.strokeStyle = 'rgba(255, 255, 255, 0.78)'
      c.lineWidth = 1.15
      c.stroke()

      c.beginPath()
      c.roundRect(x, y, size, size, rad)
      c.strokeStyle = 'rgba(48, 46, 41, 0.16)'
      c.lineWidth = 0.8
      c.stroke()

      // Whisper-clean primary-ratio micro-bar tucked below each squircle
      const totalAmt = a.tubes.reduce((s, tb) => s + tb.amount, 0) || 1
      const barW = size - 2
      const barH = 3
      const barX = cx - barW / 2
      const barY = y + size + 5.5
      c.save()
      c.beginPath()
      c.roundRect(barX, barY, barW, barH, 1.5)
      c.clip()
      let bx = barX
      a.tubes.forEach((tb, idx) => {
        const sw = (tb.amount / totalAmt) * barW
        c.fillStyle = tb.hex
        c.fillRect(bx, barY, sw + 0.5, barH)
        if (idx > 0) {
          c.fillStyle = PAPER
          c.fillRect(bx - 0.5, barY, 1, barH)
        }
        bx += sw
      })
      c.restore()
      c.beginPath()
      c.roundRect(barX, barY, barW, barH, 1.5)
      c.strokeStyle = 'rgba(48, 46, 41, 0.14)'
      c.lineWidth = 0.6
      c.stroke()

      c.restore()
    }

    /** 2.5× Liquid Glass optical magnifying loupe with 1984 MacPaint precision crosshair. */
    function drawLiquidGlassLoupe(
      x: number,
      y: number,
      fill: string | null,
      shutter: number,
      resting: number,
      alpha: number,
      tNow: number,
    ) {
      if (alpha <= 0.01) return
      const c = ctx!
      const baseR = st.wide ? 24 : 20
      const sp = shutterProfile(shutter)
      const rr = baseR * sp.scale
      const idleGlint = resting > 0.85 && !reduced && !st.touched

      c.save()
      c.globalAlpha = alpha

      // Soft ambient Liquid Glass elevation shadow
      c.save()
      c.beginPath()
      c.arc(x, y, rr + 2, 0, Math.PI * 2)
      c.shadowColor = 'rgba(30, 24, 18, 0.22)'
      c.shadowBlur = sp.scale < 0.98 ? 9 : 16
      c.shadowOffsetX = 0.8
      c.shadowOffsetY = sp.scale < 0.98 ? 2.5 : 5
      c.fillStyle = PAPER
      c.fill()
      c.restore()

      // 2.5× Live Optical Magnification Lens
      c.save()
      c.beginPath()
      c.arc(x, y, rr, 0, Math.PI * 2)
      c.clip()

      c.fillStyle = PAPER
      c.fillRect(x - rr - 1, y - rr - 1, rr * 2 + 2, rr * 2 + 2)

      if (st.layer) {
        c.save()
        c.translate(x, y)
        c.scale(LOUPE_MAG, LOUPE_MAG)
        c.translate(-x, -y)
        c.drawImage(st.layer, 0, 0, st.w, st.h)
        c.restore()
      }

      // Liquid Glass edge refraction & bottom chromatic bounce
      const lensGrad = c.createRadialGradient(x - rr * 0.22, y - rr * 0.24, rr * 0.25, x, y, rr)
      lensGrad.addColorStop(0, 'rgba(255, 255, 255, 0.08)')
      lensGrad.addColorStop(0.75, 'rgba(255, 255, 255, 0)')
      lensGrad.addColorStop(1, fill ? hexRgba(fill, 0.16) : 'rgba(36, 28, 20, 0.14)')
      c.fillStyle = lensGrad
      c.fillRect(x - rr, y - rr, rr * 2, rr * 2)

      // Top-left Liquid Glass specular crescent
      c.beginPath()
      c.ellipse(x - rr * 0.28, y - rr * 0.36, rr * 0.44, rr * 0.17, -0.52, 0, Math.PI * 2)
      c.fillStyle = 'rgba(255, 255, 255, 0.40)'
      c.fill()

      // Serene slow glass glint at rest (inviting touch without frantic pulsing)
      if (idleGlint) {
        const gPhase = (tNow % 3.8) / 0.72
        if (gPhase < 1) {
          const offset = lerp(-rr * 1.9, rr * 1.9, gPhase)
          c.save()
          c.translate(x + offset, y)
          c.rotate(-0.55)
          const glint = c.createLinearGradient(-9, 0, 9, 0)
          glint.addColorStop(0, 'rgba(255,255,255,0)')
          glint.addColorStop(0.5, 'rgba(255,255,255,0.46)')
          glint.addColorStop(1, 'rgba(255,255,255,0)')
          c.fillStyle = glint
          c.fillRect(-9, -rr * 1.5, 18, rr * 3)
          c.restore()
        }
      }

      // 1984 MacPaint crisp precision crosshair
      const gap = 3.5
      const arm = 5.5
      const drawCross = (strokeStyle: string, lineWidth: number) => {
        c.beginPath()
        c.moveTo(x - gap - arm, y)
        c.lineTo(x - gap, y)
        c.moveTo(x + gap, y)
        c.lineTo(x + gap + arm, y)
        c.moveTo(x, y - gap - arm)
        c.lineTo(x, y - gap)
        c.moveTo(x, y + gap)
        c.lineTo(x, y + gap + arm)
        c.strokeStyle = strokeStyle
        c.lineWidth = lineWidth
        c.lineCap = 'round'
        c.stroke()
      }
      drawCross('rgba(255, 255, 255, 0.86)', 2.1)
      drawCross('rgba(48, 46, 41, 0.84)', 1)
      c.restore()

      // Multi-ring Liquid Glass bezel: sampled-hue accent + bright white inner glass + fine outer rim
      c.beginPath()
      c.arc(x, y, rr + 1.5, 0, Math.PI * 2)
      c.strokeStyle = fill ?? 'rgba(204, 196, 184, 0.85)'
      c.lineWidth = 2.8
      c.stroke()

      c.beginPath()
      c.arc(x, y, rr, 0, Math.PI * 2)
      c.strokeStyle = 'rgba(255, 255, 255, 0.96)'
      c.lineWidth = 1.5
      c.stroke()

      c.beginPath()
      c.arc(x, y, rr + 3.0, 0, Math.PI * 2)
      c.strokeStyle = 'rgba(48, 46, 41, 0.34)'
      c.lineWidth = 0.85
      c.stroke()

      c.restore()
    }

    /**
     * Single centered floating Liquid Glass HUD above "ColorWizard".
     * Morphs smoothly in place between `prev` and `cur` with proportional primary ratio bar + DMC badge.
     */
    function drawLiquidGlassHud(cur: Answer, prev: Answer | null, alpha: number, morph: number) {
      if (alpha <= 0.01) return
      const c = ctx!
      const wide = st.wide
      const th = wide ? 58 : 54
      const tw = wide ? 434 : Math.min(st.w - 14, 358)
      const r = hudRect(st.box, st.w, tw, th)
      const slideY = (1 - alpha) * 4
      const ry = r.y + slideY
      const rad = 16

      const sampleHex = prev && morph < 1 ? crossHex(prev.hex, cur.hex, morph) : cur.hex
      const mixHex = prev && morph < 1 ? crossHex(prev.mixHex, cur.mixHex, morph) : cur.mixHex

      c.save()
      c.globalAlpha = alpha

      // Soft layered Liquid Glass shadow
      c.save()
      c.shadowColor = 'rgba(36, 28, 18, 0.11)'
      c.shadowBlur = 20
      c.shadowOffsetY = 6
      c.beginPath()
      c.roundRect(r.x, ry, r.w, r.h, rad)
      const bg = c.createLinearGradient(r.x, ry, r.x, ry + r.h)
      bg.addColorStop(0, 'rgba(255, 254, 251, 0.86)')
      bg.addColorStop(1, 'rgba(249, 245, 238, 0.74)')
      c.fillStyle = bg
      c.fill()
      c.restore()

      // Subtle refracted chromatic bounce inside the bottom edge of the glass HUD
      c.save()
      c.beginPath()
      c.roundRect(r.x, ry, r.w, r.h, rad)
      c.clip()
      const tint = c.createLinearGradient(r.x, ry + r.h * 0.45, r.x, ry + r.h)
      tint.addColorStop(0, 'rgba(255, 255, 255, 0)')
      tint.addColorStop(1, hexRgba(mixHex, 0.06))
      c.fillStyle = tint
      c.fillRect(r.x, ry, r.w, r.h)
      c.restore()

      // Crisp inner white specular rim + fine outer hairline
      c.beginPath()
      c.roundRect(r.x + 1, ry + 1, r.w - 2, r.h - 2, rad - 1)
      c.strokeStyle = 'rgba(255, 255, 255, 0.95)'
      c.lineWidth = 1.25
      c.stroke()

      c.beginPath()
      c.roundRect(r.x, ry, r.w, r.h, rad)
      c.strokeStyle = 'rgba(48, 46, 41, 0.12)'
      c.lineWidth = 1
      c.stroke()

      // ---- Zone 1 (Left): Precision Split Swatch Squircle (Sample | Mix) ----
      const pad = wide ? 10 : 8
      const sw = wide ? 38 : 34
      const sx = r.x + pad
      const sy = ry + (r.h - sw) / 2
      c.save()
      c.beginPath()
      c.roundRect(sx, sy, sw, sw, 10)
      c.clip()
      c.fillStyle = sampleHex
      c.fillRect(sx, sy, sw / 2, sw)
      c.fillStyle = mixHex
      c.fillRect(sx + sw / 2, sy, sw / 2, sw)
      const swGloss = c.createLinearGradient(sx, sy, sx, sy + sw * 0.55)
      swGloss.addColorStop(0, 'rgba(255, 255, 255, 0.26)')
      swGloss.addColorStop(1, 'rgba(255, 255, 255, 0)')
      c.fillStyle = swGloss
      c.fillRect(sx, sy, sw, sw * 0.55)
      c.fillStyle = 'rgba(255, 255, 255, 0.65)'
      c.fillRect(sx + sw / 2 - 0.5, sy, 1, sw)
      c.restore()

      c.beginPath()
      c.roundRect(sx, sy, sw, sw, 10)
      c.strokeStyle = 'rgba(48, 46, 41, 0.16)'
      c.lineWidth = 0.9
      c.stroke()

      // ---- Zone 2 (Center) & Zone 3 (Right) layout ----
      const dmcColW = wide ? 132 : 112
      const dividerX = r.x + r.w - pad - dmcColW - (wide ? 10 : 8)
      const midX = sx + sw + (wide ? 13 : 10)
      const midW = Math.max(80, dividerX - midX - (wide ? 12 : 8))

      // Hairline vertical glass divider
      c.beginPath()
      c.moveTo(dividerX, ry + 13)
      c.lineTo(dividerX, ry + r.h - 13)
      c.strokeStyle = 'rgba(48, 46, 41, 0.10)'
      c.lineWidth = 1
      c.stroke()

      // Helper to render Center + Right content at a given opacity (enables silky crossfade!)
      const drawDetails = (ans: Answer, layerAlpha: number) => {
        if (layerAlpha <= 0.01) return
        c.save()
        c.globalAlpha = alpha * layerAlpha

        // Center Top: Proportional Primary Spectrum Bar
        const barH = wide ? 9 : 8
        const barY = ry + (wide ? 13 : 12)
        const totalAmt = ans.tubes.reduce((s, tb) => s + tb.amount, 0) || 1
        c.save()
        c.beginPath()
        c.roundRect(midX, barY, midW, barH, barH / 2)
        c.clip()
        let bx = midX
        ans.tubes.forEach((tb, idx) => {
          const segW = (tb.amount / totalAmt) * midW
          c.fillStyle = tb.hex
          c.fillRect(bx, barY, segW + 0.5, barH)
          if (idx > 0) {
            c.fillStyle = 'rgba(255, 255, 255, 0.92)'
            c.fillRect(bx - 0.75, barY, 1.5, barH)
          }
          bx += segW
        })
        const barGloss = c.createLinearGradient(midX, barY, midX, barY + barH)
        barGloss.addColorStop(0, 'rgba(255, 255, 255, 0.34)')
        barGloss.addColorStop(0.55, 'rgba(255, 255, 255, 0)')
        c.fillStyle = barGloss
        c.fillRect(midX, barY, midW, barH)
        c.restore()

        c.beginPath()
        c.roundRect(midX, barY, midW, barH, barH / 2)
        c.strokeStyle = 'rgba(48, 46, 41, 0.14)'
        c.lineWidth = 0.75
        c.stroke()

        // Center Bottom: Clean tabular primary labels with color micro-dots
        const textY = barY + barH + (wide ? 17 : 15.5)
        let fs = wide ? 11.5 : 10.5
        const dotR = wide ? 3.5 : 3
        const sepW = wide ? 11 : 8
        const measureRow = (size: number) => {
          let total = 0
          const parts = ans.tubes.map((tb, idx) => {
            const cnt = tb.isParts ? `${tb.amount}` : `${Math.round(tb.amount * 100)}%`
            const lbl = ` ${tb.shortName}`
            c.font = `600 ${size}px ${SANS}`
            const cw = c.measureText(cnt).width
            c.font = `400 ${size}px ${SANS}`
            const lw = c.measureText(lbl).width
            const w = dotR * 2 + 4.5 + cw + lw
            total += w + (idx > 0 ? sepW : 0)
            return { tb, cnt, lbl, cw, w }
          })
          return { parts, total }
        }
        let row = measureRow(fs)
        while (fs > 8.5 && row.total > midW) {
          fs -= 0.5
          row = measureRow(fs)
        }
        let tx = midX
        c.textAlign = 'left'
        c.textBaseline = 'middle'
        row.parts.forEach((pt, idx) => {
          if (idx > 0) {
            c.fillStyle = 'rgba(48, 46, 41, 0.28)'
            c.beginPath()
            c.arc(tx + sepW / 2, textY, 1.1, 0, Math.PI * 2)
            c.fill()
            tx += sepW
          }
          c.beginPath()
          c.arc(tx + dotR, textY, dotR, 0, Math.PI * 2)
          c.fillStyle = pt.tb.hex
          c.fill()
          c.strokeStyle = 'rgba(48, 46, 41, 0.24)'
          c.lineWidth = 0.7
          c.stroke()

          const lx = tx + dotR * 2 + 4.5
          c.fillStyle = INK
          c.font = `600 ${fs}px ${SANS}`
          c.fillText(pt.cnt, lx, textY + 0.5)
          c.fillStyle = 'rgba(48, 46, 41, 0.76)'
          c.font = `400 ${fs}px ${SANS}`
          c.fillText(pt.lbl, lx + pt.cw, textY + 0.5)
          tx += pt.w
        })

        // Right Zone: Crisp DMC Thread Badge (dot + 2-line stacked number / name)
        const dmcX = dividerX + (wide ? 11 : 9)
        const dmcMidY = ry + r.h / 2
        const tDotR = wide ? 5.5 : 4.8
        c.beginPath()
        c.arc(dmcX + tDotR, dmcMidY, tDotR, 0, Math.PI * 2)
        c.fillStyle = ans.thread.hex
        c.fill()
        c.strokeStyle = 'rgba(48, 46, 41, 0.22)'
        c.lineWidth = 0.8
        c.stroke()
        c.beginPath()
        c.arc(dmcX + tDotR - 1.5, dmcMidY - 1.6, 1.4, 0, Math.PI * 2)
        c.fillStyle = 'rgba(255, 255, 255, 0.50)'
        c.fill()

        const textColX = dmcX + tDotR * 2 + (wide ? 8 : 6.5)
        const textColW = Math.max(40, r.x + r.w - pad - textColX)
        c.save()
        c.beginPath()
        c.rect(textColX, ry + 6, textColW, r.h - 12)
        c.clip()
        c.textAlign = 'left'
        c.textBaseline = 'alphabetic'
        c.fillStyle = INK
        c.font = `600 ${wide ? 11.5 : 10.5}px ${SANS}`
        c.fillText(`DMC ${ans.thread.number}`, textColX, dmcMidY - 1.5)
        c.fillStyle = 'rgba(48, 46, 41, 0.62)'
        c.font = `400 ${wide ? 10.5 : 9.5}px ${SANS}`
        c.fillText(ans.thread.name, textColX, dmcMidY + (wide ? 12.5 : 11.5))
        c.restore()

        c.restore()
      }

      if (prev && morph < 1) {
        drawDetails(prev, 1 - morph)
        drawDetails(cur, morph)
      } else {
        drawDetails(cur, 1)
      }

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

      // Resolve loupe pose, shutter pulse, and active Liquid Glass HUD state
      let L: { x: number; y: number; resting: number; alpha: number } | null = null
      let hudCur: Answer | null = null
      let hudPrev: Answer | null = null
      let hudAlpha = 0
      let hudMorph = 1
      let fill: string | null = null
      let shutter = 0
      let shutterSpot: Point | null = null
      let shutterHex: string | null = null

      if (st.ptr) {
        const overTile = st.hoveredDab >= 0
        if (!overTile) {
          L = { x: st.ptr.x, y: st.ptr.y, resting: 0, alpha: 1 }
          if (inside(L.x, L.y)) fill = hexAt(L.x, L.y)
        }
        if (st.selectedDab !== null && st.dabs[st.selectedDab]) {
          hudCur = st.dabs[st.selectedDab].answer
          hudAlpha = 1
        } else if (st.live) {
          hudCur = st.live
          hudAlpha = st.wanted && !done.has(st.wanted) ? 0.72 : 1
        }
        if (st.pressAt > 0) {
          shutter = seg(tNow - st.pressAt, 0, SHUTTER_SECONDS)
          if (shutter > 0 && shutter < 1) {
            shutterSpot = st.pressSpot
            shutterHex = st.pressHex
          }
        }
      } else if (st.spots && (running || (st.start !== null && !st.cut))) {
        const lp = loupeAt(Math.min(t, OPENING.end), st.spots, st.rest)
        if (lp) L = lp
        const hud = openingHud(t)
        if (hud.index >= 0 && st.spotAnswers[hud.index]) {
          hudCur = st.spotAnswers[hud.index]
          hudPrev = hud.prevIndex >= 0 ? st.spotAnswers[hud.prevIndex] : null
          hudAlpha = hud.alpha
          hudMorph = hud.morph
          if (L && L.resting < 0.25) fill = hudCur?.hex ?? null
        }
        for (let i = 0; i < OPENING.clicks.length; i++) {
          const age = t - OPENING.clicks[i]
          if (age >= -0.01 && age < SHUTTER_SECONDS) {
            const p = seg(age, -0.01, SHUTTER_SECONDS)
            if (p > shutter) {
              shutter = p
              shutterSpot = st.spots[i]
              shutterHex = st.spotAnswers[i]?.hex ?? null
            }
          }
        }
      } else if (st.settled && st.spots) {
        L = { x: st.rest.x, y: st.rest.y, resting: 1, alpha: 1 }
        if (st.selectedDab !== null && st.dabs[st.selectedDab]) {
          hudCur = st.dabs[st.selectedDab].answer
          hudAlpha = 1
        }
      }

      if (shutterSpot && shutterHex && shutter > 0 && shutter < 1) {
        drawShutterRing(shutterSpot, shutterHex, shutterProfile(shutter).ring)
      }

      // Precision squircle glass swatch register below "ColorWizard"
      const n = st.dabs.length
      let animating = running
      st.dabs.forEach((d, i) => {
        const sx = tileTargetX(i, n)
        d.sx = d.sx === undefined || reduced ? sx : lerp(d.sx, sx, 0.24)
        if (Math.abs(d.sx - sx) > 0.3) animating = true
        const age = tNow - d.born
        if (!reduced && age < REGISTER_SECONDS) animating = true
        drawSwatchTile(d.sx, st.rowY, d, age, st.selectedDab === i, st.hoveredDab === i)
      })

      // Quiet hint below the swatch register
      if (!st.touched && st.settled) {
        const ha = reduced || st.start === null ? 1 : seg(t, OPENING.hint, OPENING.hint + 0.55)
        if (ha < 1) animating = true
        c.save()
        c.globalAlpha = ha
        c.font = `12px ${SANS}`
        c.fillStyle = 'rgba(48, 46, 41, 0.54)'
        c.textAlign = 'center'
        c.textBaseline = 'alphabetic'
        c.fillText(
          st.wide ? 'Hover any stripe or click a swatch to inspect its mix' : 'Tap any stripe or swatch to inspect its mix',
          st.w / 2,
          st.rowY + (st.wide ? 37 : 36),
        )
        c.restore()
      }

      // Floating Liquid Glass HUD above + 2.5× optical loupe on top
      if (hudCur && hudAlpha > 0) {
        drawLiquidGlassHud(hudCur, hudPrev, hudAlpha, hudMorph)
      }
      if (L) {
        drawLiquidGlassLoupe(L.x, L.y, L.resting > 0.35 ? null : fill, shutter, L.resting, L.alpha, tNow)
        if (L.resting > 0.85 && !reduced && !st.touched) animating = true
      }

      if (shutter > 0 && shutter < 1) animating = true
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
