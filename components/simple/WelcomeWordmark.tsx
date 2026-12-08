'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import type { SolveOptions } from '@/lib/paint/solveRecipe'
import styles from './simple.module.css'

/**
 * The wordmark on the web welcome page, "Living word" (chosen 2026-12-08, Studio Ops colorwizard-012):
 * "ColorWizard" set in EB Garamond 600 with its letters filled with the demo print (Hokusai,
 * Umezawa Manor; `public/images/welcome-word-fill.webp` is a graded mountain, hills, and warm-ochre
 * band cut from `public/images/demo/hokusai-umezawa.webp` at left 612, top 242, 630 × 144 -> 770 × 175
 * with sharp, webp q84 so rich values span the full word width with no washed-out edges).
 *
 * The server renders a still: the word as text, filled with that picture by `background-clip: text`.
 * It is the first paint, the no-JS version, and what stays if the canvas never loads. Once the page
 * is idle, `LivingWordCanvas` loads and takes over (opening, pointing, palette); see that file.
 * Decorative for screen readers: the page's <h1> carries the name, and the parent is aria-hidden.
 */
const LivingWordCanvas = dynamic(() => import('./LivingWordCanvas'), { ssr: false })

export function WelcomeWordmark({ solveOptions }: { solveOptions?: SolveOptions }) {
  const [mount, setMount] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let idleId: number | undefined
    let timerId: number | undefined
    const go = () => setMount(true)
    const schedule = () => {
      if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(go, { timeout: 2000 })
      else timerId = window.setTimeout(go, 300)
    }
    if (document.readyState === 'complete') schedule()
    else window.addEventListener('load', schedule, { once: true })
    return () => {
      window.removeEventListener('load', schedule)
      if (idleId !== undefined) window.cancelIdleCallback(idleId)
      if (timerId !== undefined) window.clearTimeout(timerId)
    }
  }, [])

  return (
    <div className={styles.livingWord}>
      <div className={`${styles.livingWordStill} ${ready ? styles.livingWordHidden : ''}`}>ColorWizard</div>
      {mount && <LivingWordCanvas solveOptions={solveOptions} onReady={() => setReady(true)} />}
    </div>
  )
}
