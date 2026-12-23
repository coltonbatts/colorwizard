/**
 * Luminance (linear light Y, 0..1), CIE L* (0..100) and painter's value (L* / 100). On its own,
 * apart from color.ts, because ColorWizard's first page load needs these and nothing else.
 */
export const LAB_EPSILON = 216 / 24389
export const LAB_KAPPA = 24389 / 27

/** One sRGB channel (0..255, fractions allowed) to linear light (0..1). */
export function sRGBToLinear(c: number): number {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

/** Relative luminance Y (0..1) of an sRGB color. Uses 0.2126 / 0.7152 / 0.0722. */
export function getRelativeLuminance(r: number, g: number, b: number): number {
    const rl = sRGBToLinear(r)
    const gl = sRGBToLinear(g)
    const bl = sRGBToLinear(b)
    return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl
}

/**
 * Inverse of sRGBToLinear. Linear-light channel (0..1) -> sRGB (0..1).
 * Needed whenever a luminance is written back out as a displayable gray: writing linear
 * light straight into an sRGB byte renders roughly two value steps too dark.
 */
export function linearToSRGB(c: number): number {
    const v = Math.min(1, Math.max(0, c))
    return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
}

/**
 * Relative luminance is a photometric quantity: it answers "how much light".
 * A painter's *value* is perceptual lightness - "how light does this look" - and the two
 * diverge sharply. Middle gray (#808080) has luminance 0.22 but value 5.4 of 10.
 * CIE L* is the standard perceptual scale, and Munsell value is approximately one tenth of it.
 */
export function luminanceToLstar(y: number): number {
    const yc = Math.min(1, Math.max(0, y))
    return yc > LAB_EPSILON ? 116 * Math.cbrt(yc) - 16 : yc * LAB_KAPPA
}

/** CIE L* (0..100) -> relative luminance (0..1). */
export function lstarToLuminance(lStar: number): number {
    const l = Math.min(100, Math.max(0, lStar))
    return l > 8 ? Math.pow((l + 16) / 116, 3) : l / LAB_KAPPA
}

/** Perceptual value in 0..1 - the basis for the painter's 0-10 scale and for value steps. */
export function luminanceToValue01(y: number): number {
    return luminanceToLstar(y) / 100
}

/** Perceptual value (0..1) -> relative luminance (0..1). */
export function value01ToLuminance(value01: number): number {
    return lstarToLuminance(value01 * 100)
}

/** Perceptual value (0..1) of an sRGB color. */
export function getPerceptualValue(r: number, g: number, b: number): number {
    return luminanceToValue01(getRelativeLuminance(r, g, b))
}

/** The neutral gray of a given perceptual value, as an sRGB byte (0..255). */
export function value01ToGrayByte(value01: number): number {
    return Math.round(linearToSRGB(value01ToLuminance(value01)) * 255)
}

/** WCAG 2 contrast ratio (1..21) of two relative luminances. A measurement, not a compliance verdict. */
export function contrastRatio(y1: number, y2: number): number {
    return (Math.max(y1, y2) + 0.05) / (Math.min(y1, y2) + 0.05)
}
