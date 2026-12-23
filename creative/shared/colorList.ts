import { parseHex } from '../../lib/creative-engine/palette'

export interface NamedColor {
  hex: string
  name: string
}

/** One color per line: a hex code, with an optional name on either side. */
export function parseColorList(text: string): { colors: NamedColor[]; bad: string[] } {
  const colors: NamedColor[] = []
  const bad: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    // A name can itself look like hex ("Facade"), so a code with # wins, then a six-digit one.
    const code = /#[0-9a-f]{3}(?:[0-9a-f]{3})?(?![0-9a-f])/i.exec(line) ?? /(?<![\w#])[0-9a-f]{6}(?!\w)/i.exec(line)
    const hex = code && parseHex(code[0])
    if (!hex) bad.push(line)
    else if (!colors.some((i) => i.hex === hex)) colors.push({ hex, name: line.replace(code[0], '').replace(/^[\s,;:]+|[\s,;:]+$/g, '') })
  }
  return { colors, bad }
}
