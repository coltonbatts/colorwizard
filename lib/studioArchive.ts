import { archiveCardDeck, CARD_DECK_STORAGE_KEYS } from './colorCardStorage'
import { LIBRARY_KEY, loadLibrary, parseLibrary } from './colorLibrary'
import { PIECES_KEY, parsePieces } from './dmc/piece/storage'
import {
  CANVAS_DRAFT_KEY,
  canvasPictureKey,
  loadCanvasDraft,
} from './paint/canvasSetup'
import { DEMO_PICTURE } from './demoPicture'
import { BACKUP_PROBLEM_TEXT, parseBackup } from './libraryBackup'

export const living = 'colorwizard-living-v1',
  palettes = 'colorwizard-palettes'
export const limit = 100 * 1024 * 1024
export type RecordsMap = Record<string, string>
export type Archive = {
  records: RecordsMap
  artwork: RecordsMap
  legacy: boolean
}
type Obj = Record<string, unknown>
const object = (v: unknown): v is Obj =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const string = (v: unknown): v is string => typeof v === 'string'
const filled = (v: unknown): v is string => string(v) && !!v.trim()
const hex = (v: unknown) => string(v) && /^#[0-9a-f]{6}$/i.test(v)
const strings = (v: unknown) => Array.isArray(v) && v.every(string)
function rows(v: unknown, test: (r: Obj) => boolean) {
  return (
    Array.isArray(v) &&
    v.every((r) => object(r) && filled(r.id) && test(r)) &&
    new Set(v.map((r) => r.id)).size === v.length
  )
}
const tube = (r: Obj) =>
  string(r.displayName) &&
  (r.hex === undefined
    ? !String(r.id).startsWith('custom-')
    : hex(r.hex) && Number.isFinite(r.tintingStrength))
const raster = /^data:image\/(png|jpeg|webp|gif|avif);base64,[a-z0-9+/]+=*$/i
const picture = (v: unknown) =>
  v === null || v === DEMO_PICTURE.src || (string(v) && raster.test(v))
type Check = (v: Obj) => boolean
function store(fields: string, check: Check, versions = [0]) {
  return (v: unknown) =>
    object(v) &&
    (v.version === undefined
      ? versions.includes(0)
      : typeof v.version === 'number' && versions.includes(v.version)) &&
    object(v.state) &&
    Object.keys(v.state).every((k) => fields.split(' ').includes(k)) &&
    check(v.state)
}
const rules: Record<string, [string, (v: unknown) => boolean]> = {
  [LIBRARY_KEY]: ['Color library', (v) => !!parseLibrary(JSON.stringify(v))],
  [PIECES_KEY]: ['Thread pieces', (v) => !!parsePieces(JSON.stringify(v))],
  [living]: [
    'Living Palette',
    store(
      'materials notes trials tubes',
      (s) =>
        rows(
          s.materials,
          (m) => filled(m.name) && string(m.kind) && string(m.note),
        ) &&
        rows(s.tubes, tube) &&
        object(s.notes) &&
        Object.values(s.notes).every(string) &&
        rows(
          s.trials,
          (t) =>
            [t.target, t.base, t.actual, t.predicted].every(hex) &&
            string(t.note) &&
            Array.isArray(t.steps) &&
            t.steps.length > 0 &&
            t.steps.every(
              (step) =>
                object(step) &&
                typeof step.parts === 'number' &&
                step.parts > 0 &&
                object(step.p) &&
                filled(step.p.id) &&
                filled(step.p.name) &&
                hex(step.p.hex) &&
                Number.isFinite(step.p.tintingStrength),
            ),
        ),
    ),
  ],
  [palettes]: [
    'Paint palettes',
    store(
      'palettes',
      (s) =>
        rows(
          s.palettes,
          (p) =>
            string(p.name) &&
            typeof p.isActive === 'boolean' &&
            typeof p.isDefault === 'boolean' &&
            rows(p.colors, tube),
        ) &&
        Array.isArray(s.palettes) &&
        s.palettes.filter((p) => p.isActive).length <= 1,
    ),
  ],
  [CANVAS_DRAFT_KEY]: [
    'Canvas setup',
    (v) => {
      if (
        !object(v) ||
        !filled(v.pictureKey) ||
        !object(v.draft) ||
        !Array.isArray(v.draft.spans)
      )
        return false
      const draft = loadCanvasDraft(
        { getItem: () => JSON.stringify(v) },
        v.pictureKey,
      )
      return !!draft && draft.spans.length === v.draft.spans.length
    },
  ],
  'colorwizard-session': [
    'Workbench pins',
    store(
      'pinnedColors valueModeEnabled valueModeSteps selectionSoundEnabled',
      (s) =>
        rows(
          s.pinnedColors,
          (p) => hex(p.hex) && string(p.label) && object(p.rgb),
        ),
    ),
  ],
  'colorwizard-session-palette': [
    'Session tray',
    (v) =>
      rows(
        v,
        (p) =>
          hex(p.hex) &&
          string(p.label) &&
          object(p.rgb) &&
          [p.rgb.r, p.rgb.g, p.rgb.b].every(Number.isFinite),
      ),
  ],
  'colorwizard.cardDeck.v3': [
    'Color cards',
    (v) =>
      object(v) &&
      v.version === 3 &&
      rows(
        v.cards,
        (c) =>
          string(c.name) &&
          object(c.color) &&
          hex(c.color.hex) &&
          object(c.recipe) &&
          object(c.matches),
      ),
  ],
  'colorwizard-dmc-inventory': [
    'Thread inventory',
    store(
      'stash shoppingList',
      (s) => strings(s.stash) && strings(s.shoppingList),
    ),
  ],
  'colorwizard-paint-palette': [
    'Catalog palettes',
    store(
      'selectedPaintIds savedPalettes activePaletteId isDirty',
      (s) =>
        strings(s.selectedPaintIds) &&
        rows(s.savedPalettes, (p) => string(p.name) && strings(p.paintIds)),
    ),
  ],
  'colorwizard-canvas': [
    'Workbench canvas',
    store(
      'surfaceImage surfaceBounds referenceImage referenceOpacity referenceLocked referenceTransform valueScaleSettings activeValueBandIndex canvasSettings',
      (s) =>
        picture(s.surfaceImage) &&
        picture(s.referenceImage) &&
        object(s.canvasSettings),
      [0, 1],
    ),
  ],
  'colorwizard-stitch': [
    'Stitch settings',
    store(
      'fidelity maxColors symbolsEnabled gridlinesEnabled stitchOpacity',
      (s) => Number.isFinite(s.maxColors),
    ),
  ],
  'colorwizard-layout': [
    'Layout',
    store('sidebarCollapsed compactMode sidebarWidth simpleMode', (s) =>
      Number.isFinite(s.sidebarWidth),
    ),
  ],
  'colorwizard-calibration-ui': [
    'Ruler settings',
    store('rulerGridEnabled rulerGridSpacing gridOpacity', (s) =>
      Number.isFinite(s.gridOpacity),
    ),
  ],
  colorwizard_grid_settings: [
    'Grid settings',
    (v) => object(v) && typeof v.enabled === 'boolean',
  ],
  'colorwizard-simple-thread-map-prefs': [
    'Thread map',
    (v) => object(v) && string(v.mode),
  ],
  'colorwizard-simple-plan-budget': [
    'Paint budget',
    (v) => Number.isInteger(v) && Number(v) > 0,
  ],
  'colorwizard-thread-brush': [
    'Thread brush',
    (v) => ['fine', 'stitch', 'patch'].includes(String(v)),
  ],
}
export const label = (key: string) => rules[key][0]
function assert(ok: unknown, message = 'Damaged studio backup.'): asserts ok {
  if (!ok) throw Error(message)
}
export function checkRecords(records: unknown): asserts records is RecordsMap {
  assert(object(records))
  for (const [key, raw] of Object.entries(records)) {
    assert(Object.hasOwn(rules, key) && string(raw))
    try {
      const value = key === 'colorwizard-thread-brush' ? raw : JSON.parse(raw)
      assert(rules[key][1](value))
    } catch {
      throw Error('Unreadable section · ' + label(key))
    }
  }
}
export function snapshot(storage: Storage) {
  const result: RecordsMap = {}
  for (const key of Object.keys(rules)) {
    const raw =
      key === CARD_DECK_STORAGE_KEYS.current
        ? archiveCardDeck(storage)
        : storage.getItem(key)
    if (raw !== null) result[key] = raw
  }
  if (
    !result[LIBRARY_KEY] &&
    storage.getItem('colorwizard-simple-saved') !== null
  )
    result[LIBRARY_KEY] = JSON.stringify(loadLibrary(storage))
  checkRecords(result)
  return result
}
export function dependencies(records: RecordsMap) {
  const refs = new Map<string, string>()
  if (records[CANVAS_DRAFT_KEY])
    refs.set(
      JSON.parse(records[CANVAS_DRAFT_KEY]).pictureKey,
      'Canvas reference',
    )
  if (records[PIECES_KEY])
    for (const p of parsePieces(records[PIECES_KEY]).pieces)
      refs.set(p.pictureKey, p.pictureName)
  refs.delete(DEMO_PICTURE.src)
  return refs
}
export function inventory(records: RecordsMap) {
  return Object.entries(records)
    .map(([key, raw]) => {
      if (key === 'colorwizard-thread-brush') return label(key)
      const v = JSON.parse(raw),
        s = v.state ?? v
      if (key === living)
        return [
          s.materials.length + ' materials',
          s.trials.length + ' mixes',
          s.tubes.length + ' tubes',
          Object.keys(s.notes).length + ' notes',
        ].join(', ')
      if (key === PIECES_KEY)
        return (
          s.pieces.length +
          ' pieces, ' +
          parsePieces(raw)
            .pieces.flatMap((p) => p.threads)
            .reduce((n, t) => n + t.spots.length, 0) +
          ' spots'
        )
      return (
        label(key) +
        ' ' +
        (Array.isArray(s)
          ? s.length
          : Object.entries(s)
              .filter(([, a]) => Array.isArray(a))
              .map(([k, a]) => (a as unknown[]).length + ' ' + k)
              .join(', '))
      )
    })
    .join(' · ')
}
async function digest(body: unknown) {
  const hash = await canvasPictureKey(new Blob([JSON.stringify(body)]))
  assert(hash, 'Use HTTPS or localhost to verify backups.')
  return hash
}
export async function encodeArchive(records: RecordsMap, artwork: RecordsMap) {
  checkRecords(records)
  const body = {
    format: 'colorwizard-studio',
    formatVersion: 3,
    records,
    artwork,
  }
  const text = JSON.stringify({ ...body, checksum: await digest(body) })
  assert(new Blob([text]).size <= limit, 'Backup exceeds 100 MB.')
  return text
}
export async function decodeArchive(text: string): Promise<Archive> {
  assert(new Blob([text]).size <= limit, 'Backup exceeds 100 MB.')
  const data = JSON.parse(text)
  if (data?.format !== 'colorwizard-studio') {
    const old = parseBackup(text)
    if (!old.ok) throw Error(BACKUP_PROBLEM_TEXT[old.problem])
    const records: RecordsMap = {}
    if (old.library.colors.length || old.library.collections.length)
      records[LIBRARY_KEY] = JSON.stringify(old.library)
    if (old.pieces.pieces.length)
      records[PIECES_KEY] = JSON.stringify(old.pieces)
    return { records, artwork: {}, legacy: true }
  }
  const { checksum, ...body } = data
  assert(body.formatVersion === 3 && checksum === (await digest(body)))
  checkRecords(body.records)
  const refs = dependencies(body.records)
  assert(object(body.artwork) && Object.keys(body.artwork).length === refs.size)
  for (const key of refs.keys()) {
    const src = body.artwork[key]
    assert(string(src) && raster.test(src))
    const file = await (await fetch(src)).blob()
    assert(
      (await canvasPictureKey(file)) === key,
      'Artwork does not match its picture.',
    )
    await verifyImage(src)
  }
  if (body.records['colorwizard-canvas']) {
    const state = JSON.parse(body.records['colorwizard-canvas']).state
    for (const src of [state.referenceImage, state.surfaceImage])
      if (src) await verifyImage(src)
  }
  return { records: body.records, artwork: body.artwork, legacy: false }
}
async function verifyImage(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
}
export function writeVerified(storage: Storage, planned: RecordsMap) {
  const before = new Map<string, string | null>()
  function rollback() {
    let failed = false
    for (const [key, raw] of [...before].reverse()) {
      try {
        if (storage.getItem(key) === raw) continue
        if (raw === null) storage.removeItem(key)
        else storage.setItem(key, raw)
        if (storage.getItem(key) !== raw) failed = true
      } catch {
        failed = true
      }
    }
    assert(
      !failed,
      'Rollback failed. Keep both backups and check this browser’s storage.',
    )
  }
  try {
    for (const [key, raw] of Object.entries(planned)) {
      before.set(key, storage.getItem(key))
      storage.setItem(key, raw)
      assert(
        storage.getItem(key) === raw,
        'Storage did not retain the restore.',
      )
    }
  } catch (error) {
    rollback()
    throw error
  }
  return rollback
}
