'use client'

/**
 * One color, fully described: what it is, then how to make it in paint and in thread.
 * Every swatch here is itself a color you can open.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getColorName } from '@/lib/colorNaming'
import { getPaletteSolveOptions } from '@/lib/paint/palettePigments'
import type { Collection, SaveInput, SavedColor } from '@/lib/colorLibrary'
import type { SpectralRecipe } from '@/lib/spectral/types'
import { solvePaint } from './solvePaint'
import BasisNote from './BasisNote'
import CollectionPicker from './CollectionPicker'
import ColorUnderstanding from './ColorUnderstanding'
import FlossImage from './FlossImage'
import PaintPalette, { usePaintPalette } from './PaintPalette'
import SavedNote from './SavedNote'
import { closeThreads, describeThreadFit } from '@/lib/dmc/threadFit'
import { describePaintFit, formatAmount, MODEL_CAVEAT, roundingNote } from '@/lib/paint/paintFit'
import { originOf, pour, type PourOrigin } from './pour'
import { SETTLE_MS, useCopy, useSettled, useThreadMatch } from './readoutHooks'
import type { PickedColor } from './SimpleCanvas'
import styles from './simple.module.css'

export interface Arrival {
  id: number
  origin: PourOrigin
}

interface ColorReadoutProps {
  color: PickedColor
  /** Set when a color was picked on purpose (a click, not a drag), so it pours in. */
  arrival: Arrival | null
  canSave: boolean
  /** The saved color being viewed as it was saved (its recipe is restored, not recalculated). */
  savedColor: SavedColor | null
  /** A saved color with this same hex, if any: saving again updates it. */
  existing: SavedColor | null
  onSave: (result: Pick<SaveInput, 'name' | 'paint' | 'thread'>) => 'created' | 'updated' | null
  onNote: (id: string, note: string) => boolean
  collections: Collection[]
  onToggleCollection: (colorId: string, collectionId: string, member: boolean) => boolean
  onCreateCollection: (colorId: string, name: string) => string | null
  onRecalculate: () => void
  onOpenColor: (hex: string, origin?: PourOrigin) => void
}

export { originOf }

export default function ColorReadout({ color, arrival, canSave, savedColor, existing, onSave, onNote, collections, onToggleCollection, onCreateCollection, onRecalculate, onOpenColor }: ColorReadoutProps) {
  const settledHex = useSettled(color.hex, SETTLE_MS)
  const palette = usePaintPalette()
  const solveOptions = useMemo(() => getPaletteSolveOptions(palette), [palette])
  const [named, setNamed] = useState<{ hex: string; name: string } | null>(null)
  const [paint, setPaint] = useState<{ key: string; recipe: SpectralRecipe | null; failed: boolean } | null>(null)
  const { threads, failed: threadFailed } = useThreadMatch(color.hex, settledHex)
  const [retry, setRetry] = useState(0)
  const paletteKey = JSON.stringify(solveOptions)
  const requestKey = `${settledHex}:${paletteKey}:${retry}`
  const currentKey = `${color.hex}:${paletteKey}:${retry}`
  const snapshot = savedColor?.attachments.paint?.recipe
  const recipe = snapshot ?? (paint?.key === currentKey ? paint.recipe : null)
  const paintFailed = !snapshot && paint?.key === currentKey && paint.failed
  const name = savedColor?.nameSnapshot || (named?.hex === color.hex ? named.name : '')
  const paletteName = snapshot ? savedColor.attachments.paint!.paletteName : palette.name
  const { copied, copy } = useCopy()
  const [kept, setKept] = useState<'created' | 'updated' | null>(null)
  useEffect(() => setKept(null), [color.hex])
  const swatchRef = useRef<HTMLDivElement>(null)
  const fillRef = useRef<HTMLDivElement>(null)
  const shownHexRef = useRef<string | null>(null)
  const pouredIdRef = useRef<number | null>(null)

  // Pour on each deliberate pick; plain color changes (dragging, first render) just appear.
  useLayoutEffect(() => {
    const previousHex = shownHexRef.current
    shownHexRef.current = color.hex
    if (!arrival || arrival.id === pouredIdRef.current) return
    pouredIdRef.current = arrival.id
    if (swatchRef.current && fillRef.current) pour(arrival.origin, color.hex, previousHex, swatchRef.current, fillRef.current)
  }, [arrival, color.hex])

  useEffect(() => {
    let cancelled = false
    getColorName(settledHex).then((result) => { if (!cancelled) setNamed({ hex: settledHex, name: result.name }) }).catch(() => { if (!cancelled) setNamed({ hex: settledHex, name: '' }) })
    return () => { cancelled = true }
  }, [settledHex])

  useEffect(() => {
    if (snapshot) return
    let cancelled = false
    solvePaint(settledHex, solveOptions)
      .then((result) => { if (!cancelled) setPaint({ key: requestKey, recipe: result, failed: false }) })
      .catch(() => { if (!cancelled) setPaint({ key: requestKey, recipe: null, failed: true }) })
    return () => { cancelled = true }
  }, [settledHex, solveOptions, requestKey, snapshot])

  const isCurrent = settledHex === color.hex

  const primary = threads?.primary
  const nearby = threads ? closeThreads(threads) : []
  const ladder = threads?.familyLadder ?? []
  const ingredients = recipe?.ingredients.filter((ingredient) => ingredient.weight >= 0.005) ?? []
  const fit = recipe ? describePaintFit(recipe, paletteName) : null
  const keptEntry = savedColor ?? existing
  const canKeep = canSave && !snapshot && isCurrent && (!!recipe || paintFailed) && (!!threads || threadFailed)
  const threadFit = primary ? describeThreadFit(primary.deltaE00, primary.colorConfidence) : null

  return (
    <div className={styles.readout}>
      <div className={styles.resultSwatches} role="group" aria-label="Color matches">
        <div
          className={styles.resultComparison}
          role="img"
          aria-label={recipe ? `Target ${color.hex}, predicted mix ${recipe.predictedHex}` : `Sampled color ${color.hex}`}
        >
          <div ref={swatchRef} className={styles.swatch}>
            <div ref={fillRef} className={styles.swatchFill} style={{ backgroundColor: color.hex }} />
            <span>Sample</span>
          </div>
          <div className={styles.resultChip} style={{ backgroundColor: recipe?.predictedHex }}>
            <span>Paint</span>
          </div>
        </div>
        <div className={styles.resultChip} style={{ backgroundColor: primary?.hex }} role="img" aria-label={primary ? `DMC ${primary.number}, ${primary.hex}` : 'Thread match'}>
          <span>{primary ? `DMC ${primary.number}` : 'Thread'}</span>
        </div>
      </div>

      <header className={`${styles.identity} ${styles.resultIdentity}`}>
        <div>
          <h2 className={styles.colorName}>{isCurrent && name ? name : ' '}</h2>
          <div className={styles.facts}>
            <button type="button" className={styles.code} onClick={() => void copy(color.hex)} title="Copy hex">
              {copied === color.hex ? 'Copied' : color.hex}
            </button>
          </div>
        </div>
        <section className={styles.resultSave} aria-label="Keep this color">
          <button
            type="button"
            className={styles.saveButton}
            disabled={!canKeep}
            aria-label={snapshot ? 'Saved on this device' : existing ? 'Update saved color' : 'Save color'}
            onClick={() => {
              const outcome = onSave({
                name,
                paint: !snapshot && recipe && ingredients.length > 0 ? { paletteName, recipe } : undefined,
                thread: primary ? { number: primary.number, name: primary.name, hex: primary.hex, deltaE00: primary.deltaE00, colorConfidence: primary.colorConfidence } : undefined,
              })
              if (outcome) setKept(outcome)
            }}
          >
            {snapshot ? 'Saved' : existing ? 'Update' : 'Save color'}
          </button>
          <p className={styles.smallNote} role="status">
            {!keptEntry ? '' : kept === 'updated' ? 'Updated the saved color.' : kept === 'created' ? 'Saved to Library.' : ''}
          </p>
        </section>
      </header>

      <section className={styles.section} aria-labelledby="paint-heading" aria-busy={!recipe && !paintFailed} data-recipe-target={recipe ? color.hex : undefined}>
        <div className={styles.sectionHead}>
          <h3 id="paint-heading">Paint</h3>
          {fit && <span data-verdict={fit.verdict}>{fit.label}</span>}
        </div>
        {recipe && fit && ingredients.length > 0 ? (
          <div>
            {fit.verdict === 'cannot' && <p className={`${styles.fitNote} ${styles.fitCannot}`}>{fit.detail}</p>}
            <div className={fit.verdict === 'cannot' ? styles.dimmed : undefined}>
              <div className={styles.mixBar} aria-hidden="true">
                {ingredients.map(({ pigment, weight }) => (
                  <i key={pigment.id} style={{ flexGrow: weight, backgroundColor: pigment.hex }} />
                ))}
              </div>
              <ul className={styles.rows}>
                {ingredients.map((ingredient) => (
                  <li key={ingredient.pigment.id}>
                    <i style={{ backgroundColor: ingredient.pigment.hex }} aria-hidden="true" />
                    <span>{ingredient.pigment.name}</span>
                    <code>{formatAmount(recipe, ingredient)}</code>
                  </li>
                ))}
              </ul>
            </div>
            <p className={styles.modelLabel}>Model mix · {paletteName}</p>
            <details className={styles.resultDisclosure}>
              <summary>About this mix</summary>
              {fit.verdict !== 'cannot' && <p className={styles.smallNote}>{fit.detail}</p>}
              {roundingNote(recipe) && <p className={styles.smallNote}>{roundingNote(recipe)}</p>}
              <p className={styles.smallNote}>{MODEL_CAVEAT}</p>
              <BasisNote topic="paint" />
            </details>
          </div>
        ) : (
          <div role={paintFailed ? 'alert' : 'status'} className={styles.pending}>
            {paintFailed ? 'Couldn’t calculate a paint recipe.' : recipe ? 'This paint set can’t make a recipe.' : 'Mixing…'}
            {paintFailed && <button type="button" className={styles.linkButton} onClick={() => setRetry(value => value + 1)}>Try recipe again</button>}
          </div>
        )}
        {snapshot ? (
          <p className={styles.smallNote}>
            Saved recipe · {savedColor.source?.pictureName || 'Saved color'}. Restored as saved.
            {' '}<button type="button" className={styles.linkButton} onClick={onRecalculate}>Make a new recipe</button>
          </p>
        ) : <PaintPalette palette={palette} />}
      </section>

      <section className={styles.section} aria-labelledby="thread-heading" aria-busy={!threads && !threadFailed}>
        <div className={styles.sectionHead}>
          <h3 id="thread-heading">Thread</h3>
          {threadFit && <span>{threadFit.label}</span>}
        </div>
        {primary ? (
          <div className={`${styles.threadBody} ${isCurrent ? '' : styles.stale}`}>
            <FlossImage hex={primary.hex} className={styles.floss} />
            <div className={styles.threadDetails}>
              <button type="button" className={styles.threadPrimary} onClick={() => void copy(primary.number)} title="Copy DMC number">
                <span>
                  <strong>DMC {primary.number}</strong>
                  <small>
                    {primary.name}
                    {primary.colorConfidence === 'approximate' && (
                      <span title="DMC's own photo of this thread was unreliable, so this color may be visibly off."> · approximate color</span>
                    )}
                  </small>
                </span>
                <em>{copied === primary.number ? 'Copied' : 'Copy'}</em>
              </button>

              <details className={styles.resultDisclosure}>
                <summary>Compare threads</summary>
                {threadFit && <p className={styles.smallNote}>{threadFit.detail}</p>}
                {nearby.length > 0 && (
                  <div className={styles.chipRow}>
                    <span className={styles.rowLabel}>Also close</span>
                    {nearby.map((thread) => (
                      <button key={thread.id} type="button" className={styles.chip} onClick={(event) => onOpenColor(thread.hex, originOf(event))} title={`DMC ${thread.number} · ${thread.name}`}>
                        <i style={{ backgroundColor: thread.hex }} aria-hidden="true" />
                        {thread.number}
                      </button>
                    ))}
                  </div>
                )}

                {ladder.length > 1 && (
                  <div className={styles.ladderRow}>
                    <span className={styles.rowLabel}>Light to dark</span>
                    <div className={styles.ladder}>
                      {ladder.map((thread) => (
                        <button
                          key={thread.id}
                          type="button"
                          className={thread.id === primary.id ? styles.ladderCurrent : undefined}
                          style={{ backgroundColor: thread.hex }}
                          onClick={(event) => onOpenColor(thread.hex, originOf(event))}
                          title={`DMC ${thread.number} · ${thread.name}`}
                          aria-label={`DMC ${thread.number}, ${thread.name}`}
                        />
                      ))}
                    </div>
                  </div>
                )}
                <BasisNote topic="thread" />
              </details>
            </div>
          </div>
        ) : (
          <p className={styles.pending}>{threadFailed ? "Thread matches are unavailable. Your paint recipe is still usable." : "Matching…"}</p>
        )}
        {primary && savedColor?.attachments.thread && savedColor.attachments.thread.number !== primary.number && (
          <p className={styles.smallNote}>Saved with DMC {savedColor.attachments.thread.number}; the catalog now matches DMC {primary.number}.</p>
        )}
      </section>

      <details className={`${styles.resultDisclosure} ${styles.resultMore}`}>
        <summary>Explore this color</summary>
        {isCurrent && name && <BasisNote topic="name" />}
        <ColorUnderstanding hex={color.hex} onOpenColor={onOpenColor} />
      </details>
      {keptEntry && (
        <details className={`${styles.resultDisclosure} ${styles.resultMore}`}>
          <summary>Notes and collections</summary>
          <SavedNote key={`note-${keptEntry.id}`} note={keptEntry.note ?? ''} onCommit={(note) => onNote(keptEntry.id, note)} />
          <CollectionPicker
            key={`collections-${keptEntry.id}`}
            color={keptEntry}
            collections={collections}
            onToggle={(collectionId, member) => onToggleCollection(keptEntry.id, collectionId, member)}
            onCreate={(name) => onCreateCollection(keptEntry.id, name)}
          />
        </details>
      )}
    </div>
  )
}
