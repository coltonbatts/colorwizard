/**
 * Small presentational parts for the Thread tool's memory of a piece, shared by both Match cards.
 * No catalog, storage or map imports: SimpleApp loads this on its own.
 */

import { THREAD_BRUSHES, type ThreadBrush } from '@/lib/dmc/piece/brush'
import styles from './piece.module.css'

const BRUSH_LABELS: Record<ThreadBrush, string> = { fine: 'Fine', stitch: 'Stitch', patch: 'Patch' }

export function BrushPicker({ brush, onChange }: { brush: ThreadBrush; onChange: (brush: ThreadBrush) => void }) {
  return (
    <div className={styles.brush} role="group" aria-label="Brush">
      <span className={styles.brushLabel} aria-hidden="true">Brush</span>
      {THREAD_BRUSHES.map((option) => (
        <button key={option} type="button" className={styles.brushOption} aria-pressed={brush === option} onClick={() => onChange(option)}>
          {BRUSH_LABELS[option]}
        </button>
      ))}
    </div>
  )
}
