import { archiveCardDeck, CARD_DECK_STORAGE_KEYS } from '../colorCardStorage'
import { canvasPictureKey } from '../paint/canvasSetup'
import { sessionTrayKey } from '../sessionTray'
import { checkRecords, writeVerified, type RecordsMap } from '../studioArchive'
import { invoke } from './tauriClient'

const limit = 256 * 1024 * 1024
const sharedKeys = [
  CARD_DECK_STORAGE_KEYS.current,
  sessionTrayKey(null),
  'colorwizard-dmc-inventory',
  'colorwizard-stitch',
  'colorwizard-living-v1',
]
export type Study = {
  id: number
  name: string
  thumbnail: string | null
  palettes: { colors: string }[]
  pins: unknown[]
  settings: {
    canvas?: { referenceImage?: string | null; surfaceImage?: string | null }
  }
}
type Backup = {
  format: 'colorwizard-projects'
  version: 1
  studies: Study[]
  trays: RecordsMap
  shared: RecordsMap
}
type Plan = { next: number; names: string[]; imported: number[] }
export type Preview = {
  body: Backup
  checksum: string
  plan: Plan
  existing: RecordsMap
  conflicts: string[]
}

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error('Damaged or unsupported desktop backup.')
}
function shared() {
  const values: RecordsMap = {}
  for (const key of sharedKeys) {
    const raw =
      key === CARD_DECK_STORAGE_KEYS.current
        ? archiveCardDeck(localStorage)
        : localStorage.getItem(key)
    if (raw !== null) values[key] = raw
  }
  checkRecords(values)
  return values
}
async function digest(body: Backup) {
  const file = new Blob([JSON.stringify(body)])
  if (file.size > limit - 128) throw Error('Archive exceeds 256 MiB.')
  const result = await canvasPictureKey(file)
  if (!result) throw Error('Unable to verify the archive on this device.')
  return result
}
async function validate(body: Backup) {
  requireValid(
    body?.format === 'colorwizard-projects' &&
      body.version === 1 &&
      Array.isArray(body.studies),
  )
  checkRecords(body.shared)
  requireValid(Object.keys(body.shared).every((k) => sharedKeys.includes(k)))
  requireValid(Object.keys(body.trays).length === body.studies.length)
  const ids = new Set<number>()
  for (const s of body.studies) {
    requireValid(
      Number.isSafeInteger(s.id) &&
        s.id > 0 &&
        !ids.has(s.id) &&
        typeof s.name === 'string' &&
        s.name.trim(),
    )
    ids.add(s.id)
    checkRecords({ [sessionTrayKey(null)]: body.trays[s.id] })
    requireValid(Array.isArray(s.palettes) && Array.isArray(s.pins))
    for (const palette of s.palettes)
      requireValid(Array.isArray(JSON.parse(palette.colors)))
    const canvas = s.settings.canvas
    for (const src of [
      s.thumbnail,
      canvas?.referenceImage,
      canvas?.surfaceImage,
    ]) {
      if (src == null) continue
      requireValid(
        typeof src === 'string' &&
          /^data:image\/(png|jpeg|webp|gif|bmp|tiff|avif|heic|heif);base64,[a-z0-9+/]+=*$/i.test(
            src,
          ),
      )
      const image = new Image()
      image.src = src
      try {
        await image.decode()
      } catch {
        throw Error('Unreadable picture in ' + s.name)
      }
    }
  }
}
export function studyCount(count: number) {
  return count + (count === 1 ? ' study' : ' studies')
}
export async function exportProjects() {
  const studies = (await invoke('cw_project_snapshot')) as Study[]
  const trays: RecordsMap = {}
  for (const s of studies)
    trays[s.id] = localStorage.getItem(sessionTrayKey(s.id)) ?? '[]'
  const body: Backup = {
    format: 'colorwizard-projects',
    version: 1,
    studies,
    trays,
    shared: shared(),
  }
  if (!studies.length && !Object.keys(body.shared).length)
    throw Error('No saved desktop records yet.')
  await validate(body)
  const checksum = await digest(body)
  const path = await invoke('cw_project_write', {
    text: JSON.stringify({ body, checksum }),
  })
  return path
    ? 'Verified ' + studyCount(studies.length) + ' in ' + path
    : 'Save cancelled.'
}
export async function inspectProjects(file: File): Promise<Preview> {
  if (file.size > limit) throw Error('Archive exceeds 256 MiB.')
  let input
  try {
    input = JSON.parse(await file.text())
  } catch {
    throw Error('Choose a readable .cwstudio backup.')
  }
  requireValid(input?.body && typeof input.checksum === 'string')
  const { body, checksum } = input
  requireValid(checksum === (await digest(body)))
  await validate(body)
  const plan = (await invoke('cw_project_plan', {
    checksum,
    studies: body.studies,
  })) as Plan
  const existing = shared()
  const conflicts = Object.keys(body.shared).filter(
    (k) => existing[k] !== undefined && existing[k] !== body.shared[k],
  )
  return { body, checksum, plan, existing, conflicts }
}
export function available({ body, plan }: Preview) {
  return body.studies.filter((s) => !plan.imported.includes(s.id))
}
export function collision({ plan }: Preview, s: Study) {
  return plan.names.some((n) => n.toLowerCase() === s.name.toLowerCase())
}
export async function restoreProjects(preview: Preview, choices: RecordsMap) {
  const { body, plan, checksum, existing, conflicts } = preview
  const studies = available(preview).filter((s) => {
    if (!collision(preview, s)) return true
    requireValid(['keep', 'copy'].includes(choices[s.id]))
    return choices[s.id] === 'copy'
  })
  const writes: RecordsMap = {}
  if (JSON.stringify(existing) !== JSON.stringify(shared()))
    throw Error('Desktop records changed. Review the file again.')
  for (const k of Object.keys(body.shared)) {
    if (conflicts.includes(k)) {
      requireValid(['keep', 'replace'].includes(choices[k]))
      if (choices[k] === 'keep') continue
    }
    if (existing[k] !== body.shared[k]) writes[k] = body.shared[k]
  }
  // A device may have old tray keys even when its project database is empty.
  const occupied: number[] = []
  let next = plan.next
  for (const s of studies) {
    while (localStorage.getItem(sessionTrayKey(next)) !== null) {
      occupied.push(next++)
    }
    writes[sessionTrayKey(next++)] = body.trays[s.id]
  }
  const undo = writeVerified(localStorage, writes)
  try {
    await invoke('cw_project_restore', {
      checksum,
      expected: plan,
      studies,
      occupied,
    })
  } catch (error) {
    undo()
    throw error
  }
  return studies.length
}
