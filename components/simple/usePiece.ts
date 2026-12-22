'use client'

/**
 * The open picture's piece: what is on screen, whether it is saved, and undo for this visit.
 * SimpleApp imports this directly, so nothing here may load the DMC catalog or the map engine.
 */

import { useEffect, useState, useSyncExternalStore } from 'react'
import { emptyPiece, type Piece } from '@/lib/dmc/piece/piece'
import { loadPieces, PIECES_KEY, savePiece } from '@/lib/dmc/piece/storage'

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
}

const CLOSED: PieceState = { piece: null, saveState: 'saved', canUndo: false }

export function persistPiece(storage: PieceStorage, piece: Piece): 'saved' | 'failed' {
  try {
    savePiece(storage, piece)
    return 'saved'
  } catch {
    return 'failed'
  }
}

/** The state behind usePiece, without React, so each change builds on the last one made. */
export function createPieceSession(storage: PieceStorage) {
  let state = CLOSED
  let past: Piece[] = []
  /** This picture's piece as last seen in storage, to tell another tab's change from our own. */
  let stored: string | null = null
  const listeners = new Set<() => void>()

  const show = (piece: Piece | null, saveState: PieceSaveState) => {
    state = { piece, saveState, canUndo: past.length > 0 }
    listeners.forEach((listener) => listener())
  }

  const keep = (piece: Piece) => {
    if (state.saveState === 'session' || state.saveState === 'unreadable') {
      show(piece, state.saveState)
      return
    }
    const saveState = persistPiece(storage, piece)
    if (saveState === 'saved') stored = JSON.stringify(piece)
    show(piece, saveState)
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
      stored = null
      const fresh = emptyPiece(key ?? '', name, Date.now())
      if (key === null) {
        show(fresh, 'session')
        return
      }
      try {
        const found = loadPieces(storage).pieces.find((piece) => piece.pictureKey === key)
        if (found) stored = JSON.stringify(found)
        show(found ?? fresh, 'saved')
      } catch {
        show(fresh, 'unreadable')
      }
    },

    /** A change that returns the same piece is no change. */
    update(change: (piece: Piece) => Piece) {
      const { piece } = state
      if (!piece) return
      const next = change(piece)
      if (next === piece) return
      past = [...past, piece]
      keep(next)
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
        const found = loadPieces(storage).pieces.find((entry) => entry.pictureKey === piece.pictureKey)
        // Cleared storage doesn't take away what is on screen; the next change saves it again.
        if (!found) return
        const raw = JSON.stringify(found)
        if (raw === stored) return
        past = []
        stored = raw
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

  return { ...state, undo: session.undo, openFor: session.openFor, update: session.update }
}
