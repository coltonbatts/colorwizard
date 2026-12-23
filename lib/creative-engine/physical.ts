/** Real sizes. Everything is kept in millimeters; inches are only for reading and typing. */
import type { LengthUnit } from './types'

export const MM_PER_INCH = 25.4

export const toMm = (value: number, unit: LengthUnit) => (unit === 'in' ? value * MM_PER_INCH : value)
export const fromMm = (mm: number, unit: LengthUnit) => (unit === 'in' ? mm / MM_PER_INCH : mm)

/** "120 mm", "4.724 in": enough digits for cutting, no trailing zeros. */
export function formatLength(mm: number, unit: LengthUnit): string {
  return `${Number(fromMm(mm, unit).toFixed(unit === 'in' ? 3 : 2))} ${unit}`
}
