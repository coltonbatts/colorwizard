'use client'

/**
 * The interactive layer of the welcome wordmark ("Living word"). Loaded lazily by `WelcomeWordmark`
 * after the page is idle, so the solver worker, the DMC catalog and this drawing code stay out of
 * the first load. It draws "ColorWizard" filled with the demo print, plays a one-time opening (three
 * clicks on the letters, each answered with the paint mix and the closest DMC thread, each mix's
 * tubes falling into a palette under the word and merging), then rests until someone points at or
 * taps the letters. Answers come from the app's own solver (`solvePaint`, the user's active palette)
 * and the catalog's CIEDE2000 ranking, the same as clicking a color in the app.
 *
 * With prefers-reduced-motion there is no opening and nothing falls: the three answers appear in the
 * palette at once, and pointing still works.
 */
import { useEffect, useRef } from 'react'
import type { SolveOptions } from '@/lib/paint/solveRecipe'
import { hexToRgb, rgbToHex, srgb8ToOklab } from '@/lib/paint/plan/color'
import { loadDmcCatalog } from '@/lib/dmc/catalog'
import { rankDmcThreadsByDeltaE } from '@/lib/dmc/match'
import { solvePaint } from './solvePaint'
import { DROP_SECONDS, ease, loupeAt, OPENING, openingTag, pickSpots, recipeLine, tagRect, type Box, type Point } from './livingWord'
import styles from './simple.module.css'

export const WORD_FILL_SRC = '/images/welcome-word-fill.webp'
const WORD = 'ColorWizard'
const SERIF = '"EB Garamond", Georgia, serif'
const SANS = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif'
const INK = '#302e29'
const OPENING_WAIT_SECONDS = 6

interface Answer {
  hex: string
  mixHex: string
  line: string
  tubes: Array<{ hex: string; amount: number }>
  thread: { number: string; name: string; hex: string }
}
interface Dab { answer: Answer; born: number; from: Point; sx?: number }

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const out = (t: number) => 1 - (1 - t) ** 3
const now = () => performance.now() / 1000
const labDistance = (a: [number, number, number], b: [number, number, number]) => {
  const p = srgb8ToOklab(...a), q = srgb8ToOklab(...b)
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}
function crossHex(a: string, b: string, t: number) {
  const x = hexToRgb(a), y = hexToRgb(b)
  return rgbToHex(Math.round(lerp(x[0], y[0], t)), Math.round(lerp(x[1], y[1], t)), Math.round(lerp(x[2], y[2], t)))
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
    const wrap = wrapRef.current, canvas = canvasRef.current
    if (!wrap || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let disposed = false
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    // ---------- answers (the app's solver and thread match) ----------
    let pending = new Map<string, Promise<Answer | null>>()
    let done = new Map<string, Answer | null>()
    const answerFor = (hex: string): Promise<Answer | null> => {
      let p = pending.get(hex)
      if (!p) {
        const store = done
        p = Promise.all([solvePaint(hex, optionsRef.current), loadDmcCatalog()]).then(([recipe, catalog]) => {
          const [r, g, b] = hexToRgb(hex)
          const thread = rankDmcThreadsByDeltaE({ r, g, b }, catalog.threads)[0]
          const tubes = [...recipe.ingredients].sort((x, y) => y.weight - x.weight)
            .map((ing) => ({ hex: ing.pigment.hex, amount: recipe.paintable && ing.parts !== undefined ? ing.parts : ing.weight }))
          const answer: Answer = { hex, mixHex: recipe.predictedHex, line: recipeLine(recipe), tubes, thread: { number: thread.number, name: thread.name, hex: thread.hex } }
          store.set(hex, answer)
          return answer
        }).catch(() => { store.set(hex, null); return null })
        pending.set(hex, p)
      }
      return p
    }
    resetAnswersRef.current = () => { pending = new Map(); done = new Map(); st.live = null; if (st.spots) void prepareOpening(true) }

    // ---------- the fill picture ----------
    const img = new Image()
    img.decoding = 'async'
    img.src = WORD_FILL_SRC
    let pix: Uint8ClampedArray | null = null

    // ---------- state ----------
    const st = {
      w: 0, h: 0, dpr: 1, wide: true, fs: 0, base: 0,
      box: { x: 0, y: 0, w: 0, h: 0 } as Box, cover: { x: 0, y: 0, w: 0, h: 0 } as Box,
      mask: null as Uint8ClampedArray | null, layer: null as HTMLCanvasElement | null,
      spots: null as Point[] | null, spotAnswers: [] as Array<Answer | null>, rest: { x: 0, y: 0 } as Point,
      rowY: 0, gap: 34, max: 12,
      start: null as number | null, cut: false, nextClick: 0, settled: false,
      ptr: null as Point | null, live: null as Answer | null, wanted: null as string | null, inFlight: false,
      dabs: [] as Dab[], pressAt: -1, touched: false,
    }

    const inside = (x: number, y: number) => {
      const xi = x | 0, yi = y | 0
      return !!st.mask && xi >= 0 && yi >= 0 && xi < st.w && yi < st.h && st.mask[(yi * st.w + xi) * 4 + 3] > 128
    }
    const rgbAt = (x: number, y: number): [number, number, number] => {
      if (!pix) return [245, 240, 232]
      const iw = img.naturalWidth, ih = img.naturalHeight
      const cx = Math.round(((x - st.cover.x) / st.cover.w) * (iw - 1)), cy = Math.round(((y - st.cover.y) / st.cover.h) * (ih - 1))
      let R = 0, G = 0, B = 0, n = 0
      for (let yy = cy - 1; yy <= cy + 1; yy++) for (let xx = cx - 1; xx <= cx + 1; xx++) {
        if (xx < 0 || yy < 0 || xx >= iw || yy >= ih) continue
        const i = (yy * iw + xx) * 4; R += pix[i]; G += pix[i + 1]; B += pix[i + 2]; n++
      }
      // rounded to steps of 4 so nearby samples share one solve
      const q = (v: number) => Math.min(255, Math.round(v / n / 4) * 4)
      return n ? [q(R), q(G), q(B)] : [245, 240, 232]
    }
    const hexAt = (x: number, y: number) => rgbToHex(...rgbAt(x, y))

    // ---------- layout ----------
    const font = (fs: number) => `600 ${fs}px ${SERIF}`
    const setFont = (c: CanvasRenderingContext2D, fs: number) => { c.font = font(fs); c.letterSpacing = `${-0.03 * fs}px` }
    function layout() {
      const w = wrap!.clientWidth, h = wrap!.clientHeight
      if (!w || !h) return false
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      Object.assign(st, { w, h, dpr, wide: w > 500 })
      canvas!.width = Math.round(w * dpr); canvas!.height = Math.round(h * dpr)
      const m0 = document.createElement('canvas').getContext('2d')!
      setFont(m0, 200)
      const fs = Math.min((200 * (w - (st.wide ? 120 : 24))) / m0.measureText(WORD).width, h * (st.wide ? 0.46 : 0.32))
      setFont(m0, fs)
      const m = m0.measureText(WORD)
      st.fs = fs
      st.base = Math.round(h * (st.wide ? 0.6 : 0.5))
      const wx = (w - m.width) / 2
      st.box = { x: wx, y: st.base - m.actualBoundingBoxAscent, w: m.width, h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent }
      // the picture covers the word's box
      const ia = img.naturalWidth / img.naturalHeight
      let pw = st.box.w, ph = pw / ia
      if (ph < st.box.h) { ph = st.box.h; pw = ph * ia }
      st.cover = { x: st.box.x + (st.box.w - pw) / 2, y: st.box.y + (st.box.h - ph) / 2, w: pw, h: ph }
      // the word, drawn once: letters filled with the picture plus a hairline so pale parts still read
      const layer = document.createElement('canvas'); layer.width = canvas!.width; layer.height = canvas!.height
      const lc = layer.getContext('2d')!
      lc.setTransform(dpr, 0, 0, dpr, 0, 0); setFont(lc, fs)
      lc.fillText(WORD, wx, st.base)
      lc.globalCompositeOperation = 'source-in'; lc.drawImage(img, st.cover.x, st.cover.y, st.cover.w, st.cover.h)
      lc.globalCompositeOperation = 'source-over'; lc.lineWidth = Math.max(0.6, fs / 160); lc.strokeStyle = 'rgba(48,46,41,.5)'; lc.strokeText(WORD, wx, st.base)
      st.layer = layer
      const mc = document.createElement('canvas'); mc.width = w; mc.height = h
      const mx = mc.getContext('2d', { willReadFrequently: true })!
      setFont(mx, fs); mx.fillText(WORD, wx, st.base)
      st.mask = mx.getImageData(0, 0, w, h).data
      st.spots = pickSpots(st.box, fs * 0.05, inside, rgbAt, labDistance)
      st.rest = { x: Math.min(st.box.x + st.box.w + 34, w - 22), y: st.wide ? st.box.y + st.box.h * 0.2 : st.box.y - 26 }
      st.rowY = h - (st.wide ? 36 : 44); st.gap = st.wide ? 34 : 28; st.max = st.wide ? 12 : 9
      return true
    }

    // ---------- the opening ----------
    async function prepareOpening(again = false) {
      const spots = st.spots
      if (!spots) { st.settled = true; render(); return }
      const all = Promise.all(spots.map((s) => answerFor(hexAt(s.x, s.y))))
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), OPENING_WAIT_SECONDS * 1000))
      const answers = await Promise.race([all, timeout])
      if (disposed || spots !== st.spots) return
      if (!answers || answers.some((a) => !a)) { st.settled = true; render(); return }
      st.spotAnswers = answers
      if (again) return // palette changed: keep what is on screen, new answers are ready for pointing
      if (reduced || st.touched) {
        // no opening: the three answers are simply there
        if (!st.touched) st.dabs = spots.map((s, i) => ({ answer: answers[i]!, born: -1e9, from: s }))
        st.settled = true
      } else {
        st.start = now()
      }
      render()
    }
    const openingTime = () => (st.start === null ? -1 : now() - st.start)
    const openingRunning = () => st.start !== null && !st.cut && openingTime() < OPENING.end

    // ---------- pointer ----------
    function want(hex: string) {
      st.wanted = hex
      if (done.has(hex)) { st.live = done.get(hex) ?? st.live; return }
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
    const pos = (e: PointerEvent): Point => { const r = canvas!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
    function take(e: PointerEvent) {
      st.ptr = pos(e)
      if (!st.touched) { st.touched = true; if (openingRunning()) st.cut = true }
      if (inside(st.ptr.x, st.ptr.y)) want(hexAt(st.ptr.x, st.ptr.y))
      render()
    }
    const onMove = (e: PointerEvent) => take(e)
    const onDown = (e: PointerEvent) => {
      take(e)
      const p = st.ptr!
      st.pressAt = now()
      if (!inside(p.x, p.y)) return
      void answerFor(hexAt(p.x, p.y)).then((a) => {
        if (!a || disposed) return
        st.dabs.push({ answer: a, born: now(), from: p })
        if (st.dabs.length > st.max) st.dabs.shift()
        render()
      })
    }
    // a mouse that leaves takes the loupe with it; a finger's last tap keeps its answer showing
    const onLeave = (e: PointerEvent) => { if (e.pointerType === 'mouse') { st.ptr = null; render() } }
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointerleave', onLeave)

    // ---------- drawing ----------
    function blob(cx: number, cy: number, r: number, seed: number, color: string) {
      if (r <= 0.3) return
      const path = () => {
        ctx!.beginPath()
        for (let i = 0; i <= 32; i++) {
          const a = (i / 32) * Math.PI * 2
          const k = 1 + 0.07 * Math.sin(3 * a + seed) + 0.05 * Math.sin(5 * a + seed * 1.7) + 0.03 * Math.sin(7 * a + seed * 2.3)
          const x = cx + Math.cos(a) * r * k, y = cy + Math.sin(a) * r * k * 0.88
          if (i) ctx!.lineTo(x, y); else ctx!.moveTo(x, y)
        }
        ctx!.closePath()
      }
      ctx!.save(); ctx!.translate(0, Math.max(1, r * 0.08)); path(); ctx!.fillStyle = 'rgba(40,30,20,.15)'; ctx!.fill(); ctx!.restore()
      path(); ctx!.fillStyle = color; ctx!.fill()
      ctx!.save(); path(); ctx!.clip(); ctx!.beginPath(); ctx!.ellipse(cx - r * 0.3, cy - r * 0.32, r * 0.36, r * 0.17, -0.5, 0, Math.PI * 2); ctx!.fillStyle = 'rgba(255,255,255,.3)'; ctx!.fill(); ctx!.restore()
    }
    function loupe(x: number, y: number, fill: string | null, press: number, alpha: number) {
      const c = ctx!, r = st.wide ? 15 : 13, rr = r * (1 - 0.15 * Math.sin(clamp(press) * Math.PI))
      c.save(); c.globalAlpha = alpha
      c.beginPath(); c.arc(x, y, rr, 0, Math.PI * 2)
      c.shadowColor = 'rgba(0,0,0,.25)'; c.shadowBlur = 8; c.shadowOffsetY = 2
      c.fillStyle = fill ?? 'rgba(255,255,255,.1)'; c.fill(); c.shadowColor = 'transparent'
      c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke()
      c.lineWidth = 1; c.strokeStyle = 'rgba(17,17,17,.55)'; c.beginPath(); c.arc(x, y, rr + 2, 0, Math.PI * 2); c.stroke()
      if (!fill) { c.fillStyle = 'rgba(17,17,17,.55)'; c.beginPath(); c.arc(x, y, 1.4, 0, Math.PI * 2); c.fill() }
      if (press > 0 && press < 1) { c.globalAlpha = alpha * (1 - press); c.lineWidth = 2; c.strokeStyle = '#fff'; c.beginPath(); c.arc(x, y, r + 4 + press * 18, 0, Math.PI * 2); c.stroke() }
      c.restore()
    }
    function fitFont(text: string, maxW: number, size: number, family: string) {
      let s = size
      ctx!.font = `${s}px ${family}`
      while (s > 8 && ctx!.measureText(text).width > maxW) { s -= 0.5; ctx!.font = `${s}px ${family}` }
      return s
    }
    function tag(L: Point, a: Answer, alpha: number) {
      const c = ctx!, th = 46
      const line1 = a.line, line2 = `Model mix · DMC ${a.thread.number} ${a.thread.name}`
      const s1 = st.wide ? 14 : 12.5
      c.font = `${s1}px ${SERIF}`; const w1 = c.measureText(line1).width
      c.font = `10px ${SANS}`; const w2 = c.measureText(line2).width + 12
      const tw = Math.min(st.w - 8, Math.max(st.wide ? 210 : 180, Math.max(w1, w2) + 60))
      const r = tagRect(L, st.box, st.w, tw, th)
      c.save(); c.globalAlpha = alpha
      c.beginPath(); c.moveTo(L.x, L.y); c.lineTo(clamp(L.x, r.x + 8, r.x + r.w - 8), r.y + r.h); c.strokeStyle = 'rgba(17,17,17,.25)'; c.lineWidth = 1; c.stroke()
      c.shadowColor = 'rgba(40,30,20,.14)'; c.shadowBlur = 10; c.shadowOffsetY = 3
      c.beginPath(); c.roundRect(r.x, r.y, r.w, r.h, 8); c.fillStyle = '#fcfaf5'; c.fill()
      c.shadowColor = 'transparent'; c.strokeStyle = 'rgba(17,17,17,.1)'; c.stroke()
      // your color | the predicted mix
      c.save(); c.beginPath(); c.roundRect(r.x + 7, r.y + 7, 32, 32, 5); c.clip()
      c.fillStyle = a.hex; c.fillRect(r.x + 7, r.y + 7, 16, 32); c.fillStyle = a.mixHex; c.fillRect(r.x + 23, r.y + 7, 16, 32); c.restore()
      c.fillStyle = INK; c.textBaseline = 'alphabetic'; c.textAlign = 'left'
      c.font = `${fitFont(line1, r.w - 56, s1, SERIF)}px ${SERIF}`; c.fillText(line1, r.x + 47, r.y + 21)
      c.beginPath(); c.arc(r.x + 51, r.y + 33.5, 3.5, 0, Math.PI * 2); c.fillStyle = a.thread.hex; c.fill(); c.strokeStyle = 'rgba(17,17,17,.25)'; c.stroke()
      c.fillStyle = 'rgba(17,17,17,.62)'; c.font = `${fitFont(line2, r.w - 66, 10, SANS)}px ${SANS}`; c.fillText(line2, r.x + 59, r.y + 37)
      c.restore()
    }

    let frame = 0
    function render() { if (!frame && !disposed) frame = requestAnimationFrame(draw) }
    function draw() {
      frame = 0
      if (!st.layer) return
      const c = ctx!, t = openingTime(), tNow = now()
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, canvas!.width, canvas!.height)
      c.drawImage(st.layer, 0, 0)
      c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0)

      const running = openingRunning()
      if (running && st.spots) {
        while (st.nextClick < 3 && t >= OPENING.clicks[st.nextClick]) {
          const i = st.nextClick++
          st.dabs.push({ answer: st.spotAnswers[i]!, born: st.start! + OPENING.clicks[i], from: st.spots[i] })
        }
      }
      if (st.start !== null && !running) st.settled = true

      // where the loupe is, and what the tag says
      let L: (Point & { resting?: number }) | null = null, shown: Answer | null = null, tagAlpha = 0, fill: string | null = null, press = 0
      if (st.ptr) {
        L = st.ptr
        if (inside(L.x, L.y)) { fill = hexAt(L.x, L.y) }
        shown = st.live; tagAlpha = shown ? (st.wanted && !done.has(st.wanted) ? 0.6 : 1) : 0
        press = st.pressAt > 0 ? seg(tNow, st.pressAt, st.pressAt + 0.3) : 0
      } else if (st.spots && (running || (st.start !== null && !st.cut))) {
        L = loupeAt(Math.min(t, OPENING.end), st.spots, st.rest, st.w)
        const ot = openingTag(t)
        if (ot.index >= 0) { shown = st.spotAnswers[ot.index]; tagAlpha = ot.alpha; if (L && !L.resting) fill = shown?.hex ?? null }
        press = Math.max(0, ...OPENING.clicks.map((ck) => (t >= ck - 0.02 && t < ck + 0.3 ? seg(t, ck - 0.02, ck + 0.3) : 0)))
      } else if (st.settled && st.spots) {
        L = { ...st.rest, resting: 1 }
      }

      // the palette: each mix's tubes fall from where it was picked and merge into one dab
      const n = st.dabs.length
      let animating = running
      st.dabs.forEach((d, i) => {
        const sx = st.w / 2 + (i - (n - 1) / 2) * st.gap
        d.sx = d.sx === undefined || reduced ? sx : lerp(d.sx, sx, 0.2)
        if (Math.abs(d.sx - sx) > 0.3) animating = true
        const a = d.answer, R = st.wide ? 12 : 10, age = tNow - d.born
        if (reduced || age >= DROP_SECONDS) { blob(d.sx, st.rowY, R, i * 1.3 + d.from.x, a.mixHex); return }
        animating = true
        const fall = ease(seg(age, 0.05, 0.6)), merge = ease(seg(age, 0.6, 0.95)), m = a.tubes.length
        const maxAmount = Math.max(...a.tubes.map((tb) => tb.amount))
        a.tubes.forEach((tb, j) => {
          const off = (j - (m - 1) / 2) * (st.wide ? 22 : 18)
          const x = lerp(lerp(d.from.x, d.sx! + off, fall), d.sx!, merge)
          const y = lerp(d.from.y, st.rowY, fall) - Math.sin(fall * Math.PI) * 20
          blob(x, y, (3 + 6 * Math.sqrt(tb.amount / maxAmount)) * (1 - merge * 0.7) * out(seg(age, 0, 0.15)), j * 2.1 + i, tb.hex)
        })
        if (merge > 0) blob(d.sx!, st.rowY, R * merge, i * 1.3 + d.from.x, crossHex(a.tubes[0]?.hex ?? a.mixHex, a.mixHex, merge))
      })

      // hint, once the opening is over and nobody has touched it
      if (!st.touched && st.settled) {
        const ha = reduced || st.start === null ? 1 : seg(t, OPENING.hint, OPENING.hint + 0.6)
        if (ha < 1) animating = true
        c.save(); c.globalAlpha = ha; c.font = `12px ${SANS}`; c.fillStyle = 'rgba(17,17,17,.56)'; c.textAlign = 'center'
        c.fillText(st.wide ? 'Point at the letters to read any color' : 'Tap the letters to read any color', st.w / 2, st.rowY + (st.wide ? 26 : 30))
        c.restore()
      }

      if (L && shown && tagAlpha > 0) tag(L, shown, tagAlpha)
      if (L) loupe(L.x, L.y, L.resting ? null : fill, press, L.resting ? 1 - L.resting * 0.5 : 1)
      if (press > 0 && press < 1) animating = true
      if (animating) render()
    }

    // ---------- start ----------
    let ro: ResizeObserver | null = null
    void (async () => {
      try {
        await Promise.all([img.decode(), document.fonts.load(font(100))])
      } catch { return }
      if (disposed) return
      const pc = document.createElement('canvas'); pc.width = img.naturalWidth; pc.height = img.naturalHeight
      const pcx = pc.getContext('2d', { willReadFrequently: true })!
      pcx.drawImage(img, 0, 0); pix = pcx.getImageData(0, 0, pc.width, pc.height).data
      if (!layout()) return
      render()
      onReadyRef.current?.()
      void prepareOpening()
      let lastW = st.w, lastH = st.h
      ro = new ResizeObserver(() => {
        if (wrap!.clientWidth === lastW && wrap!.clientHeight === lastH) return
        lastW = wrap!.clientWidth; lastH = wrap!.clientHeight
        if (openingRunning()) st.cut = true
        st.ptr = null
        if (layout()) { st.settled = true; render() }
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
