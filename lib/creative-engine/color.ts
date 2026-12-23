/**
 * Color conversions. Inputs are 8-bit sRGB (IEC 61966-2-1, D65) unless a name says otherwise.
 *   OKLab    Björn Ottosson's L, a, b with L 0..1, not scaled by 100
 *   CIELAB   D65 white, L 0..100, the space `ciede2000` expects
 *   luminance  linear-light Y, 0..1 (rounded Rec. 709 weights, as WCAG prints them)
 *   L*       CIE lightness 0..100; "value" is L* / 100
 */
export type Oklab = [number, number, number]

/** Linear-light value (0..1) of every 8-bit sRGB code. */
export const SRGB_TO_LINEAR: Readonly<Float64Array> = new Float64Array(256).map((_, i) => {
    const c = i / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})

export function srgb8ToOklab(r: number, g: number, b: number): Oklab {
    return linearToOklab(SRGB_TO_LINEAR[r], SRGB_TO_LINEAR[g], SRGB_TO_LINEAR[b])
}

/** Linear sRGB (0..1) to OKLab. */
export function linearToOklab(lr: number, lg: number, lb: number): Oklab {
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
}

const toSrgb8 = (linear: number) => {
    const c = Math.min(1, Math.max(0, linear))
    return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255)
}

/** OKLab to 8-bit sRGB, clipped to the gamut. */
export function oklabToSrgb8(L: number, a: number, b: number): [number, number, number] {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    return [
        toSrgb8(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        toSrgb8(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        toSrgb8(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ]
}

export function rgbToHex(r: number, g: number, b: number): string {
    return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()
}

export function hexToRgb(hex: string): [number, number, number] {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
}

export function oklabToHex(L: number, a: number, b: number): string {
    return rgbToHex(...oklabToSrgb8(L, a, b))
}

/* ---------- CIELAB (D65) ---------- */

const LAB_EPSILON = 216 / 24389
const LAB_KAPPA = 24389 / 27
const INV_D65_X = 1 / 0.9504559270516716
const INV_D65_Z = 1 / 1.0890577507598784

function labF(t: number): number {
    return t > LAB_EPSILON ? Math.cbrt(t) : (LAB_KAPPA * t + 16) / 116
}

/** Writes CIELAB D65 `L, a, b` of an 8-bit sRGB color at `out[offset..offset + 2]`, without allocating. */
export function writeLab65(out: Float64Array | Float32Array | number[], offset: number, r: number, g: number, b: number): void {
    const lr = SRGB_TO_LINEAR[r]
    const lg = SRGB_TO_LINEAR[g]
    const lb = SRGB_TO_LINEAR[b]
    const fx = labF((0.4123907992659595 * lr + 0.357584339383878 * lg + 0.1804807884018343 * lb) * INV_D65_X)
    const fy = labF(0.21263900587151036 * lr + 0.715168678767756 * lg + 0.07219231536073371 * lb)
    const fz = labF((0.01933081871559185 * lr + 0.11919477979462599 * lg + 0.9505321522496607 * lb) * INV_D65_Z)
    out[offset] = 116 * fy - 16
    out[offset + 1] = 500 * (fx - fy)
    out[offset + 2] = 200 * (fy - fz)
}

/** CIELAB D65 `[L, a, b]` of an 8-bit sRGB color (matches culori `lab65`). */
export function srgb8ToLab65(r: number, g: number, b: number): [number, number, number] {
    const out: [number, number, number] = [0, 0, 0]
    writeLab65(out, 0, r, g, b)
    return out
}

/* ---------- Luminance and lightness ---------- */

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

/** `getRelativeLuminance` for whole 8-bit codes, by table: the same number, several times faster. */
export function luminance8(r: number, g: number, b: number): number {
    return 0.2126 * SRGB_TO_LINEAR[r] + 0.7152 * SRGB_TO_LINEAR[g] + 0.0722 * SRGB_TO_LINEAR[b]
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
