'use client'

/**
 * The welcome's one question: Paint or Thread. Both doors carry the same actions and the same weight.
 * A picture or color that arrives before a door is chosen (a drop, a paste, a click on the wizard)
 * waits here until the visitor says which tool it is for.
 */

import { useEffect, useRef } from 'react'
import type { AppSection } from './useThreadStudioState'
import styles from './simple.module.css'

export type Incoming = { kind: 'picture'; file: File } | { kind: 'color'; hex: string }

const DOORS: { section: AppSection; name: string; lead: string }[] = [
  { section: 'paint', name: 'Paint', lead: 'Click any color for a mixing recipe, or plan the whole picture.' },
  { section: 'thread', name: 'Thread', lead: 'Click any color for its closest DMC floss, or map the whole picture.' },
]

interface WelcomeDoorsProps {
  incoming: Incoming | null
  opening: boolean
  onOpen: (section: AppSection) => void
  onDemo: (section: AppSection) => void
  onPlace: (section: AppSection) => void
  onCancel: () => void
}

export default function WelcomeDoors({ incoming, opening, onOpen, onDemo, onPlace, onCancel }: WelcomeDoorsProps) {
  const questionRef = useRef<HTMLHeadingElement>(null)

  // The question changed because of something done elsewhere on the page: bring it into view and to the keyboard.
  useEffect(() => {
    if (incoming) questionRef.current?.focus()
  }, [incoming])

  const verb = incoming?.kind === 'color' ? 'Use' : 'Open'
  const question = incoming
    ? `${verb} ${incoming.kind === 'color' ? incoming.hex : incoming.file.name || 'this picture'} in Paint or Thread?`
    : 'What are you making?'

  return (
    <>
      <h2 ref={questionRef} tabIndex={-1} className={styles.doorsQuestion}>{question}</h2>
      <div className={styles.doors}>
        {DOORS.map(({ section, name, lead }) => (
          <section key={section} className={styles.door} aria-label={name}>
            <h3>{name}</h3>
            <p>{lead}</p>
            {incoming ? (
              <button type="button" className={styles.primaryButton} disabled={opening} onClick={() => onPlace(section)}>
                {verb} in {name}
              </button>
            ) : (
              <>
                <button type="button" className={styles.primaryButton} disabled={opening} aria-label={`Open a picture in ${name}`} onClick={() => onOpen(section)}>
                  Open a picture
                </button>
                <button type="button" className={styles.welcomeDemo} disabled={opening} aria-label={`Try a demo in ${name}`} onClick={() => onDemo(section)}>
                  Try a demo
                </button>
              </>
            )}
          </section>
        ))}
      </div>
      {incoming && <button type="button" className={styles.linkButton} onClick={onCancel}>Cancel</button>}
    </>
  )
}
