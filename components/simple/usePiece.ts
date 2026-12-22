'use client'

/**
 * The open picture's piece: what is on screen, whether it is saved, and undo for this visit.
 * SimpleApp imports this directly, so nothing here may load the DMC catalog or the map engine.
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { newId } from '@/lib/newId'
import { emptyPiece, holdsAnything, type Piece } from '@/lib/dmc/piece/piece'
import {
  copyPiece, emptyPieceStore, joinPieces, loadPieces, mergePieces, PIECES_KEY, savePiece, storePieces, type PieceStore,
} from '@/lib/dmc/piece/storage'

type PieceStorage = Pick<Storage, 'getItem' | 'setItem'>

/**
 * saved: on this device, or nothing to save yet. session: the picture can't be recognized later.
 * failed: the last change couldn't be written. unreadable: saving is off, to keep what is stored.
 */
export type PieceSaveState = 'saved' | 'session' | 'failed' | 'unreadable'

export interface PieceState {
  piece: Piece | null
  saveState: PieceSaveState
  canUndo: boolean
  /** Pieces this picture could carry on, newest first: only while it can be recognized and has no threads. */
  otherPieces: Piece[]
  /** What storage holds, or null when it can't be read. */
  savedPieces: PieceStore | null
  /** Every piece there is to back up: the saved ones, with this visit's unsaved ones on top. */
  allPieces: PieceStore
}

const CLOSED: PieceState = {
  piece: null, saveState: 'saved', canUndo: false, otherPieces: [], savedPieces: emptyPieceStore(), allPieces: emptyPieceStore(),
}

/** Callers check first that what is stored can be read, so a failure here is a failed write. */
export function persistPiece(storage: PieceStorage, piece: Piece): 'saved' | 'failed' {
  try {
    savePiece(storage, piece)
    return 'saved'
  } catch {
    return 'failed'
  }
}

/** A change storage doesn't have, kept so opening another picture doesn't lose it. */
interface UnsavedPiece {
  piece: Piece
  /** The stored copy it was made from. */
  base: Piece | null
  /** Made while storage was unreadable, so it must never be written. */
  neverWrite: boolean
}

/** The state behind usePiece, without React, so each change builds on the last one made. */
export function createPieceSession(storage: PieceStorage) {
  let state = CLOSED
  let past: Piece[] = []
  /** This picture's piece as this tab last saw it in storage, to notice another tab's change. */
  let base: Piece | null = null
  const unsaved = new Map<string, UnsavedPiece>()
  const listeners = new Set<() => void>()
  /** Puts everything back as it was before the last import. */
  let takeBack: (() => boolean) | null = null

  /**
   * The saved pieces with this visit's unsaved ones on top, joined with any newer saved copy.
   * `toWrite` leaves out what must never be written.
   */
  const withUnsaved = (saved: PieceStore, open: Piece | null, toWrite = false): PieceStore => {
    const byKey = new Map(saved.pieces.map((piece) => [piece.pictureKey, piece]))
    for (const [key, held] of unsaved) {
      if (toWrite && held.neverWrite) continue
      const found = byKey.get(key)
      const isNewer = found && JSON.stringify(found) !== JSON.stringify(held.base)
      byKey.set(key, isNewer ? joinPieces(held.base, held.piece, found) : held.piece)
    }
    // If storage was cleared or damaged, a piece that was saved may be left only on screen.
    if (open?.pictureKey && !byKey.has(open.pictureKey) && holdsAnything(open)) byKey.set(open.pictureKey, open)
    return { version: 1, pieces: [...byKey.values()] }
  }

  const show = (piece: Piece | null, saveState: PieceSaveState) => {
    let savedPieces: PieceStore | null = null
    try {
      savedPieces = loadPieces(storage)
    } catch {
      /* null says so; this visit's pieces can still be offered and backed up */
    }
    const allPieces = withUnsaved(savedPieces ?? emptyPieceStore(), piece)
    const otherPieces = !piece?.pictureKey || piece.threads.length > 0 ? [] : allPieces.pieces
      .filter((entry) => entry.pictureKey !== piece.pictureKey && entry.threads.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
    state = { piece, saveState, canUndo: past.length > 0, otherPieces, savedPieces, allPieces }
    listeners.forEach((listener) => listener())
  }

  const refresh = () => show(state.piece, state.saveState)

  /** The stored copy of a picture's piece. Throws when storage can't be read. */
  const readStored = (key: string) => loadPieces(storage).pieces.find((piece) => piece.pictureKey === key) ?? null
  const isNews = (found: Piece) => JSON.stringify(found) !== JSON.stringify(base)

  const holdUnreadable = (piece: Piece) => {
    // An empty piece has nothing to keep, and holding it would stop this picture from ever saving again.
    if (holdsAnything(piece)) unsaved.set(piece.pictureKey, { piece, base, neverWrite: true })
    else unsaved.delete(piece.pictureKey)
    show(piece, 'unreadable')
  }

  /** Writes the piece and shows it. Reads first: another tab's copy may be newer than the one known here. */
  const save = (piece: Piece) => {
    let next = piece
    try {
      const found = readStored(piece.pictureKey)
      if (found && isNews(found)) {
        next = joinPieces(base, piece, found)
        base = found
        // Undoing past a join would take the other tab's spots away.
        past = []
      }
    } catch {
      holdUnreadable(piece)
      return
    }
    const saveState = persistPiece(storage, next)
    if (saveState === 'saved') {
      base = next
      unsaved.delete(next.pictureKey)
    } else {
      unsaved.set(next.pictureKey, { piece: next, base, neverWrite: false })
    }
    show(next, saveState)
  }

  const keep = (piece: Piece) => {
    if (state.saveState === 'session') show(piece, 'session')
    else if (state.saveState === 'unreadable') holdUnreadable(piece)
    else save(piece)
  }

  /** A change that returns the same piece is no change. */
  const update = (change: (piece: Piece) => Piece) => {
    const { piece } = state
    if (!piece) return
    const next = change(piece)
    if (next === piece) return
    past = [...past, piece]
    keep(next)
  }

  /** Shows the open picture's piece after an import. Its undo steps would take the file's spots away. */
  const showImported = (merged: PieceStore, incoming: PieceStore) => {
    const { piece, saveState } = state
    if (!piece?.pictureKey) {
      refresh()
      return
    }
    past = []
    if (saveState === 'unreadable' && holdsAnything(piece)) {
      holdUnreadable(withFile(piece, incoming))
      return
    }
    base = merged.pieces.find((entry) => entry.pictureKey === piece.pictureKey) ?? null
    show(base ?? piece, 'saved')
  }

  /** One piece with what a backup has for its picture. */
  const withFile = (piece: Piece, incoming: PieceStore): Piece => {
    const pieces = incoming.pieces.filter((entry) => entry.pictureKey === piece.pictureKey)
    return mergePieces({ version: 1, pieces: [piece] }, { version: 1, pieces }, newId).store.pieces[0]
  }

  return {
    getState: () => state,

    /** Reads what is saved again, for when no picture has been opened. */
    refresh,

    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },

    /** Loads the picture's piece, or starts an empty one that isn't written until it changes. */
    openFor(key: string | null, name: string) {
      past = []
      base = null
      const fresh = emptyPiece(key ?? '', name, Date.now())
      if (key === null) {
        show(fresh, 'session')
        return
      }
      const held = unsaved.get(key)
      if (held) {
        base = held.base
        if (held.neverWrite) show(held.piece, 'unreadable')
        else save(held.piece)
        return
      }
      try {
        base = readStored(key)
        show(base ?? fresh, 'saved')
      } catch {
        show(fresh, 'unreadable')
      }
    },

    update,

    /** Copies another picture's piece to this one. The piece it came from is only read. */
    continueFrom(pictureKey: string) {
      const from = state.otherPieces.find((entry) => entry.pictureKey === pictureKey)
      if (!from) return
      update((piece) => {
        const copy = copyPiece(from, piece.pictureKey, piece.pictureName, Date.now(), newId)
        // A correction already made was tapped on this picture, so it stays.
        return piece.correction ? { ...copy, correction: piece.correction, correctionOn: piece.correctionOn } : copy
      })
    },

    undo() {
      const previous = past.at(-1)
      if (!previous) return
      past = past.slice(0, -1)
      keep(previous)
    },

    /** Another tab wrote to storage; a null key means it was cleared. */
    storageChanged(key: string | null) {
      const { piece, saveState } = state
      if (key !== PIECES_KEY && key !== null) return
      if (!piece || saveState === 'session' || saveState === 'unreadable') {
        refresh()
        return
      }
      try {
        const found = readStored(piece.pictureKey)
        // Cleared storage doesn't take away what is on screen; the next change saves it again.
        if (!found || !isNews(found)) {
          // The write may have been another picture's piece.
          refresh()
          return
        }
        if (saveState === 'failed') {
          save(piece)
          return
        }
        past = []
        base = found
        show(found, 'saved')
      } catch {
        show(piece, 'unreadable')
      }
    },

    /**
     * Merges a backup's pieces into what is saved now, and saves this visit's unsaved pieces with them.
     * Returns whether it was written; if not, nothing changed.
     */
    importPieces(incoming: PieceStore): boolean {
      takeBack = null
      if (incoming.pieces.length === 0) return true
      const before = { state, past, base, unsaved: new Map(unsaved) }
      let raw: string | null
      let merged: PieceStore
      try {
        raw = storage.getItem(PIECES_KEY)
        const open = state.saveState === 'unreadable' ? null : state.piece
        merged = mergePieces(withUnsaved(loadPieces(storage), open, true), incoming, newId).store
        storePieces(storage, merged)
      } catch {
        return false
      }
      for (const [key, held] of before.unsaved) {
        if (held.neverWrite) unsaved.set(key, { ...held, piece: withFile(held.piece, incoming) })
        else unsaved.delete(key)
      }
      showImported(merged, incoming)

      takeBack = () => {
        try {
          storage.setItem(PIECES_KEY, raw ?? JSON.stringify(emptyPieceStore()))
        } catch {
          return false
        }
        unsaved.clear()
        for (const [key, held] of before.unsaved) unsaved.set(key, held)
        past = before.past
        base = before.base
        show(before.state.piece, before.state.saveState)
        return true
      }
      return true
    },

    /** Undoes importPieces. Only for straight after it, before anything else changes. Returns whether it worked. */
    takeBackImport(): boolean {
      const undoImport = takeBack
      takeBack = null
      return undoImport?.() ?? true
    },
  }
}

// Reaching for localStorage can itself throw, so it happens inside the session's guards.
const browserStorage: PieceStorage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
}

export function usePiece() {
  const [session] = useState(() => createPieceSession(browserStorage))
  const state = useSyncExternalStore(session.subscribe, session.getState, () => CLOSED)

  useEffect(() => {
    const onStorage = (event: StorageEvent) => session.storageChanged(event.key)
    window.addEventListener('storage', onStorage)
    session.refresh()
    return () => window.removeEventListener('storage', onStorage)
  }, [session])

  return {
    ...state,
    undo: session.undo,
    openFor: session.openFor,
    update: session.update,
    continueFrom: session.continueFrom,
    importPieces: session.importPieces,
    takeBackImport: session.takeBackImport,
  }
}
