'use client'

import { useEffect } from 'react'
import { migrateLegacyStore } from '@/lib/store/migrateLegacyStore'
import { studioSync, useStudio } from '@/lib/store/useStudio'
import { paletteSync, usePaletteStore } from '@/lib/store/usePaletteStore'
import { isDesktopApp } from '@/lib/desktop/detect'
import styles from './saveNotice.module.css'

function SaveNotice({
  sync,
  label,
}: {
  sync: typeof studioSync | typeof paletteSync
  label: string
}) {
  const phase = sync.usePhase()
  if (phase === 'ready' || phase === 'saving') return null
  return (
    <section role="alert">
      {phase === 'conflict' ? (
        <>
          <strong>Conflicting {label} edits</strong>
          <p>
            Another tab changed the same data. Choose which version to keep for
            conflicting edits.
          </p>
          <button onClick={() => void sync.commit('mine')}>
            Keep my changes
          </button>
          <button onClick={() => void sync.commit('theirs')}>
            Use other tab
          </button>
        </>
      ) : (
        <>
          <strong>
            {phase === 'failed'
              ? 'Couldn’t save ' + label
              : 'Couldn’t load ' + label}
          </strong>
          <p>
            {phase === 'failed'
              ? 'Changes are only in this tab. Keep it open. '
              : ''}
            {typeof navigator !== 'undefined' && !navigator.locks
              ? 'Saving requires Web Locks. Export your draft and use a supported browser on HTTPS or localhost.'
              : 'Allow browser storage or free up space, then retry.'}
          </p>
          <button
            onClick={() =>
              phase === 'unavailable' ? sync.refresh() : void sync.commit()
            }
          >
            Retry
          </button>
        </>
      )}
      {phase !== 'unavailable' && (
        <button onClick={sync.exportDraft}>Export {label} draft</button>
      )}
    </section>
  )
}

export default function StoreBootstrap() {
  useEffect(() => {
    migrateLegacyStore()
    const stopStudio = studioSync.listen(useStudio.setState)
    const stopPalette = isDesktopApp()
      ? undefined
      : paletteSync.listen(usePaletteStore.setState)
    return () => {
      stopStudio()
      stopPalette?.()
    }
  }, [])
  return (
    <div className={styles.notice}>
      <SaveNotice sync={studioSync} label="studio" />
      <SaveNotice sync={paletteSync} label="palette" />
    </div>
  )
}
