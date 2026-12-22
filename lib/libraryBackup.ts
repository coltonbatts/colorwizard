/**
 * Backing up and restoring the saved-color library and the thread pieces. Pure and React-free.
 * A backup is a JSON file wrapping the v2 library and, since version 2, the saved pieces. Restoring
 * merges it into what is already saved and never deletes anything. Pictures are not part of a backup.
 */
import {
  collectionNameProblem, MAX_COLLECTIONS, parseLibrary,
  type Collection, type ColorLibrary, type SavedColor,
} from './colorLibrary'
import { emptyPieceStore, parsePieces, type PieceMerge, type PieceStore } from './dmc/piece/storage'

export const BACKUP_FORMAT = 'colorwizard-library'
export const BACKUP_VERSION = 2
/**
 * Stops a wrong file from being read into memory. Browsers store about 5 million characters for a
 * site, which the file's layout can more than double, and a backup made when that is full must restore.
 */
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024

export function buildBackup(library: ColorLibrary, pieces: PieceStore, now: number): string {
  return JSON.stringify({ format: BACKUP_FORMAT, formatVersion: BACKUP_VERSION, exportedAt: new Date(now).toISOString(), library, pieces }, null, 2)
}

export function backupFileName(now: number): string {
  const d = new Date(now)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `colorwizard-colors-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`
}

export type BackupProblem = 'not-json' | 'not-colorwizard' | 'newer-version' | 'damaged' | 'too-large'

export const BACKUP_PROBLEM_TEXT: Record<BackupProblem, string> = {
  'not-json': 'That file isn’t a ColorWizard backup. It isn’t readable as JSON.',
  'not-colorwizard': 'That file isn’t a ColorWizard backup.',
  'newer-version': 'That backup was made by a newer version of ColorWizard. Update this page and try again.',
  damaged: 'That backup looks damaged, so nothing was imported.',
  'too-large': 'That file is too large to be a ColorWizard backup.',
}

export type ParsedBackup = { ok: true; library: ColorLibrary; pieces: PieceStore; exportedAt?: string } | { ok: false; problem: BackupProblem }

/** Strict. Anything unreadable is refused whole; a backup is never partly imported. */
export function parseBackup(text: string): ParsedBackup {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, problem: 'too-large' }
  let data: unknown
  try { data = JSON.parse(text) } catch { return { ok: false, problem: 'not-json' } }
  if (!data || typeof data !== 'object' || Array.isArray(data) || (data as Record<string, unknown>).format !== BACKUP_FORMAT) return { ok: false, problem: 'not-colorwizard' }
  const { formatVersion, library, pieces, exportedAt } = data as Record<string, unknown>
  if (typeof formatVersion !== 'number' || !Number.isInteger(formatVersion) || formatVersion < 1) return { ok: false, problem: 'damaged' }
  if (formatVersion > BACKUP_VERSION) return { ok: false, problem: 'newer-version' }
  try {
    return {
      ok: true,
      library: parseLibrary(JSON.stringify(library)),
      pieces: formatVersion === 1 ? emptyPieceStore() : parsePieces(JSON.stringify(pieces)),
      exportedAt: typeof exportedAt === 'string' ? exportedAt : undefined,
    }
  } catch {
    return { ok: false, problem: 'damaged' }
  }
}

export interface MergeReport {
  /** Colors in the file that were not saved here. */
  added: number
  /** Colors saved here that the file has a newer version of; the file's version replaced them. */
  updated: number
  /** Colors left exactly as they were, because they match the file or are newer than it. */
  kept: number
  collectionsAdded: number
  /** Collections the file has that could not be added because of the limit; their colors are still imported. */
  collectionsSkipped: number
}

/**
 * Merge a backup into the current library. Colors match by hex. When both have a color, the more
 * recently updated one wins whole (ties keep yours); a replaced color keeps your id and is in the
 * union of both sets of collections. Collections match by name, ignoring case. Nothing is deleted.
 */
export function mergeLibraries(local: ColorLibrary, incoming: ColorLibrary, makeId: () => string): { library: ColorLibrary; report: MergeReport } {
  const report: MergeReport = { added: 0, updated: 0, kept: 0, collectionsAdded: 0, collectionsSkipped: 0 }
  const usedIds = new Set([...local.colors.map(c => c.id), ...local.collections.map(c => c.id)])
  const freshId = (preferred: string) => {
    const id = usedIds.has(preferred) ? makeId() : preferred
    usedIds.add(id)
    return id
  }

  const collections: Collection[] = [...local.collections]
  const mapped = new Map<string, string | null>() // incoming collection id -> id here, or null if skipped
  for (const incomingCollection of incoming.collections) {
    const same = collections.find(c => c.name.toLowerCase() === incomingCollection.name.toLowerCase())
    if (same) { mapped.set(incomingCollection.id, same.id); continue }
    const probe: ColorLibrary = { ...local, collections }
    if (collections.length >= MAX_COLLECTIONS || collectionNameProblem(probe, incomingCollection.name)) {
      mapped.set(incomingCollection.id, null)
      report.collectionsSkipped++
      continue
    }
    const id = freshId(incomingCollection.id)
    collections.push({ ...incomingCollection, id })
    mapped.set(incomingCollection.id, id)
    report.collectionsAdded++
  }
  const remap = (ids: string[]) => [...new Set(ids.map(id => mapped.get(id)).filter((id): id is string => !!id))]

  const colors: SavedColor[] = [...local.colors]
  for (const color of incoming.colors) {
    const index = colors.findIndex(c => c.hex === color.hex)
    if (index === -1) {
      colors.push({ ...color, id: freshId(color.id), collectionIds: remap(color.collectionIds) })
      report.added++
    } else if (color.updatedAt > colors[index].updatedAt) {
      const mine = colors[index]
      colors[index] = { ...color, id: mine.id, collectionIds: [...new Set([...mine.collectionIds, ...remap(color.collectionIds)])] }
      report.updated++
    } else {
      report.kept++
    }
  }
  return { library: { version: 2, colors, collections }, report }
}

export const nothingToImport = (report: MergeReport) => report.added === 0 && report.updated === 0 && report.collectionsAdded === 0

type PieceCounts = Pick<PieceMerge, 'piecesAdded' | 'spotsAdded'> & Partial<Pick<PieceMerge, 'labelsAdded' | 'correctionsAdded'>>

export const noPiecesToImport = (pieces: PieceCounts) =>
  !pieces.piecesAdded && !pieces.spotsAdded && !pieces.labelsAdded && !pieces.correctionsAdded

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const listed = (items: string[]) => items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0]

/** "1 piece and 3 thread spots", or whichever of the two there is. */
const piecesAndSpots = ({ piecesAdded, spotsAdded }: PieceCounts) =>
  [piecesAdded && plural(piecesAdded, 'piece'), spotsAdded && plural(spotsAdded, 'thread spot')].filter(Boolean).join(' and ')

/** What importing would do, in plain words, for the preview before anything is written. */
export function describeMerge(report: MergeReport, file: { colors: number; collections: number; pieces?: number }, pieces?: PieceCounts): string {
  const does: string[] = []
  if (report.added) does.push(`add ${plural(report.added, 'new color')}`)
  if (report.updated) does.push(`replace ${plural(report.updated, 'color')} with the file’s newer ${report.updated === 1 ? 'version' : 'versions'}`)
  if (report.collectionsAdded) does.push(`add ${plural(report.collectionsAdded, 'collection')}`)
  if (pieces?.piecesAdded || pieces?.spotsAdded) does.push(`add ${piecesAndSpots(pieces)}`)
  if (pieces?.labelsAdded) does.push(`fill in ${plural(pieces.labelsAdded, 'missing label')}`)
  if (pieces?.correctionsAdded) does.push(`add ${plural(pieces.correctionsAdded, 'color correction')}`)
  const has = [plural(file.colors, 'color'), plural(file.collections, 'collection')]
  if (file.pieces) has.push(plural(file.pieces, 'piece'))
  const parts = [`This file has ${listed(has)}. Importing will ${listed(does) ?? 'change nothing'}.`]
  if (report.kept) parts.push(`${plural(report.kept, 'color')} you already have ${report.kept === 1 ? 'stays' : 'stay'} as ${report.kept === 1 ? 'it is' : 'they are'}.`)
  if (report.collectionsSkipped) parts.push(`${plural(report.collectionsSkipped, 'collection')} can’t be added because you have the most collections allowed; those colors are still imported.`)
  parts.push('Nothing is deleted.')
  return parts.join(' ')
}

/** What an import did, once it is saved. */
export function describeImported(report: MergeReport, pieces: PieceCounts): string {
  const did: string[] = []
  if (pieces.piecesAdded || pieces.spotsAdded) did.push(`${piecesAndSpots(pieces)} added`)
  if (pieces.labelsAdded) did.push(`${plural(pieces.labelsAdded, 'label')} filled in`)
  if (pieces.correctionsAdded) did.push(`${plural(pieces.correctionsAdded, 'color correction')} added`)
  if (did.length > 0 && nothingToImport(report)) return `Imported for pieces: ${did.join(', ')}.`
  const colors = `Imported: ${report.added} added, ${report.updated} updated, ${plural(report.collectionsAdded, 'collection')} added.`
  return did.length > 0 ? `${colors} For pieces: ${did.join(', ')}.` : colors
}

/** What a downloaded backup has in it, and what couldn't be put in it. */
export function describeDownload(name: string, has: { colors: number; pieces: number; colorsReadable: boolean; piecesReadable: boolean }): string {
  const contents: string[] = []
  if (has.colors) contents.push(`${plural(has.colors, 'color')}, their notes and collections`)
  if (has.pieces) contents.push(`${plural(has.pieces, 'piece')} with ${has.pieces === 1 ? 'its' : 'their'} threads`)
  const parts = [`Downloaded ${name}. It has ${contents.join(', and ')}.`]
  if (!has.colorsReadable) parts.push('Saved colors couldn’t be read, so they couldn’t be included.')
  if (!has.piecesReadable) parts.push('Saved pieces couldn’t be read, so they couldn’t be included.')
  parts.push('Pictures aren’t included.')
  return parts.join(' ')
}

/** partly: the pieces were saved, the colors weren't, and the pieces couldn't be taken back. */
export type ImportResult = 'saved' | 'failed' | 'partly'

/** Pieces first, then colors. If the colors can't be saved, the pieces are taken back. Each step returns whether it worked. */
export function importInOrder(savePieces: () => boolean, saveColors: () => boolean, takeBackPieces: () => boolean): ImportResult {
  if (!savePieces()) return 'failed'
  if (saveColors()) return 'saved'
  return takeBackPieces() ? 'failed' : 'partly'
}
