'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import type { SolveOptions } from '@/lib/paint/solveRecipe'
import styles from './simple.module.css'

/**
 * The wordmark on the web welcome page, "Living word":
 * "ColorWizard" set in EB Garamond 600 sliced cleanly by a 1980s Apple 6-band horizontal
 * spectrum (Emerald Green, Cadmium Gold, Tangerine Orange, Crimson Red, Royal Violet, Cobalt
 * Blue) in `public/images/welcome-word-fill.webp` (770 × 112), paired with a Liquid Glass HUD.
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
