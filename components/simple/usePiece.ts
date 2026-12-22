'use client'

/**
 * The open picture's piece: what is on screen, whether it is saved, and undo for this visit.
 * SimpleApp imports this directly, so nothing here may load the DMC catalog or the map engine.
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { newId } from '@/lib/newId'
import { emptyPiece, type Piece } from '@/lib/dmc/piece/piece'
import { copyPiece, joinPieces, loadPieces, PIECES_KEY, savePiece } from '@/lib/dmc/piece/storage'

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
}

const CLOSED: PieceState = { piece: null, saveState: 'saved', canUndo: false, otherPieces: [] }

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

  const otherPiecesFor = (piece: Piece | null): Piece[] => {
    if (!piece?.pictureKey || piece.threads.length > 0) return []
    let found: Piece[] = []
    try {
      found = loadPieces(storage).pieces
    } catch {
      /* the save state says so; pieces held here can still be offered */
    }
    const byKey = new Map(found.map((entry) => [entry.pictureKey, entry]))
    for (const [key, held] of unsaved) byKey.set(key, held.piece)
    byKey.delete(piece.pictureKey)
    return [...byKey.values()].filter((entry) => entry.threads.length > 0).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  const show = (piece: Piece | null, saveState: PieceSaveState) => {
    state = { piece, saveState, canUndo: past.length > 0, otherPieces: otherPiecesFor(piece) }
    listeners.forEach((listener) => listener())
  }

  /** The stored copy of a picture's piece. Throws when storage can't be read. */
  const readStored = (key: string) => loadPieces(storage).pieces.find((piece) => piece.pictureKey === key) ?? null
  const isNews = (found: Piece) => JSON.stringify(found) !== JSON.stringify(base)

  const holdUnreadable = (piece: Piece) => {
    unsaved.set(piece.pictureKey, { piece, base, neverWrite: true })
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

  return {
    getState: () => state,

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
        // With no correction to bring, one she already made for this picture stays.
        return copy.correction ? copy : { ...copy, correction: piece.correction, correctionOn: piece.correctionOn }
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
      if (!piece || saveState === 'session' || saveState === 'unreadable') return
      try {
        const found = readStored(piece.pictureKey)
        // Cleared storage doesn't take away what is on screen; the next change saves it again.
        if (!found || !isNews(found)) {
          // The write may have been another piece this picture could carry on.
          if (piece.threads.length === 0) show(piece, saveState)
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
    return () => window.removeEventListener('storage', onStorage)
  }, [session])

  return { ...state, undo: session.undo, openFor: session.openFor, update: session.update, continueFrom: session.continueFrom }
}
