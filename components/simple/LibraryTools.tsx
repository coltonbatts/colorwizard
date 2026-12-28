'use client'

/** Back up the saved colors and thread pieces to a file, and restore them from one. Restoring merges; nothing is deleted. */

import { useMemo, useRef, useState } from 'react'
import type { ColorLibrary } from '@/lib/colorLibrary'
import { holdsAnything } from '@/lib/dmc/piece/piece'
import { emptyPieceStore, mergePieces, type PieceStore } from '@/lib/dmc/piece/storage'
import { newId } from '@/lib/newId'
import {
  BACKUP_PROBLEM_TEXT, backupFileName, buildBackup, describeDownload, describeImported, describeMerge, MAX_BACKUP_BYTES, mergeLibraries,
  noPiecesToImport, nothingToImport, parseBackup, type ImportResult,
} from '@/lib/libraryBackup'
import styles from './simple.module.css'

interface LibraryToolsProps {
  library: ColorLibrary
  /** False when saved colors can't be read here: restoring is off so it can't overwrite what is there. */
  libraryReadable: boolean
  /** Everything to back up, saved or not. */
  pieces: PieceStore
  /** What is saved, which a file is compared with. Null when it can't be read, which turns restoring off too. */
  savedPieces: PieceStore | null
  /** Merges the file's colors and pieces into what is saved. Null for either means the file has nothing new for it. */
  onImport: (fileColors: ColorLibrary | null, filePieces: PieceStore | null) => ImportResult
}

interface BackupContents {
  library: ColorLibrary
  pieces: PieceStore
}

/** What importing the file would do now. */
function planImport(file: BackupContents, library: ColorLibrary, savedPieces: PieceStore | null) {
  const { report } = mergeLibraries(library, file.library, () => newId())
  const pieces = mergePieces(savedPieces ?? emptyPieceStore(), file.pieces, () => newId())
  return { report, pieces, sameColors: nothingToImport(report), samePieces: noPiecesToImport(pieces) }
}

const IMPORT_FAILED = 'Couldn’t save the import on this device, so nothing was changed. Try again.'
const IMPORT_PARTLY_SAVED =
  'The import was only partly saved on this device: the pieces were added, but the colors couldn’t be. Nothing was deleted. Try again.'

export default function LibraryTools({ library, libraryReadable, pieces, savedPieces, onImport }: LibraryToolsProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, setPending] = useState<BackupContents | null>(null)
  // Worked out again if a color or a piece is saved while the preview is open, so importing can't drop it.
  const plan = useMemo(() => pending && planImport(pending, library, savedPieces), [library, pending, savedPieces])
  const piecesToKeep = pieces.pieces.filter(holdsAnything)
  const canWrite = libraryReadable && savedPieces !== null

  const download = () => {
    const now = Date.now()
    const name = backupFileName(now)
    const url = URL.createObjectURL(new Blob([buildBackup(library, { version: 1, pieces: piecesToKeep }, now)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.appendChild(link)
    link.click()
    link.remove()
    // An iPhone asks before it downloads, and the file must still be there when she answers.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    setProblem(null)
    setStatus(describeDownload(name, {
      colors: library.colors.length,
      pieces: piecesToKeep.length,
      colorsReadable: libraryReadable,
      piecesReadable: savedPieces !== null,
    }))
  }

  const choose = async (file: File | undefined) => {
    if (!file) return
    setStatus(null)
    setProblem(null)
    setPending(null)
    if (file.size > MAX_BACKUP_BYTES) return setProblem(BACKUP_PROBLEM_TEXT['too-large'])
    let text: string
    try { text = await file.text() } catch { return setProblem('Couldn’t read that file.') }
    const parsed = parseBackup(text)
    if (!parsed.ok) return setProblem(BACKUP_PROBLEM_TEXT[parsed.problem])
    const { sameColors, samePieces } = planImport(parsed, library, savedPieces)
    if (sameColors && samePieces) return setStatus('Everything in that file is already saved here. Nothing changed.')
    setPending({ library: parsed.library, pieces: parsed.pieces })
  }

  const confirm = () => {
    if (!pending || !plan) return
    const result = onImport(plan.sameColors ? null : pending.library, plan.samePieces ? null : pending.pieces)
    if (result === 'saved') setStatus(describeImported(plan.report, plan.pieces))
    else setProblem(result === 'partly' ? IMPORT_PARTLY_SAVED : IMPORT_FAILED)
    setPending(null)
  }

  return (
    <div className={styles.libraryTools}>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        hidden
        aria-label="Backup file"
        onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = '' }}
      />
      <div className={styles.libraryButtons}>
        {(library.colors.length > 0 || piecesToKeep.length > 0) && <button type="button" className={styles.linkButton} onClick={download}>Download a backup</button>}
        <button type="button" className={styles.linkButton} disabled={!canWrite} onClick={() => inputRef.current?.click()}>Restore from a backup…</button>
      </div>
      <a href="/studio?tab=backup" className={styles.linkButton}>Back up or restore the entire browser studio →</a>
      {!canWrite && <p className={styles.smallNote}>Saved {libraryReadable ? 'pieces' : 'colors'} can’t be read in this browser, so restoring is off to protect what is there.</p>}
      {pending && plan && (
        <div className={styles.importPreview} role="group" aria-label="Import preview">
          <p>{describeMerge(plan.report, {
            colors: pending.library.colors.length,
            collections: pending.library.collections.length,
            pieces: pending.pieces.pieces.length,
          }, plan.pieces)}</p>
          <div>
            <button type="button" onClick={confirm}>Import</button>
            <button type="button" className={styles.linkButton} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}
      <p className={styles.smallNote} role="status">{status ?? ''}</p>
      {problem && <p className={styles.smallNote} role="alert">{problem}</p>}
    </div>
  )
}
