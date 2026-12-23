/** Getting files out: a download in the browser, a save panel in the desktop app. */
export type FileMap = Record<string, string | Uint8Array>

/** A zip whose bytes depend only on its contents: entries carry one fixed date. */
export async function zipFiles(files: FileMap): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const date = new Date(Date.UTC(2000, 0, 1))
  for (const [path, body] of Object.entries(files)) zip.file(path, body, { date, createFolders: false })
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

const TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', json: 'application/json', zip: 'application/zip', csv: 'text/csv', css: 'text/css', html: 'text/html' }

/** Set by the desktop shell; a browser downloads and prints instead. */
interface Desktop {
  /** Asks where to save. False if the person canceled. */
  save(name: string, body: Uint8Array): Promise<boolean>
  /** Opens a printable page in the default browser: a web view cannot print a frame. */
  page(html: string): Promise<void>
}
let desktop: Desktop | null = null
export const setDesktop = (d: Desktop) => { desktop = d }

export async function saveFile(name: string, body: string | Uint8Array): Promise<boolean> {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
  if (desktop) return desktop.save(name, bytes)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: TYPES[name.split('.').pop()!] ?? 'application/octet-stream' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return true
}

/** Prints an HTML page from a hidden frame. */
export async function printHtml(html: string): Promise<void> {
  if (desktop) return desktop.page(html)
  document.getElementById('print-frame')?.remove()
  const frame = document.createElement('iframe')
  frame.id = 'print-frame'
  frame.title = 'Page to print'
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  frame.srcdoc = html
  frame.onload = () => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
  }
  document.body.append(frame)
}

/** One CSV line; quotes only where needed. A leading = + - @ in text is defused for spreadsheets. */
export function csvRow(cells: ReadonlyArray<string | number>): string {
  return cells.map((cell) => {
    if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : ''
    const safe = /^[=+\-@]/.test(cell) ? `'${cell}` : cell
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }).join(',')
}
