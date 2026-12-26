import { luminanceToValue01, value01ToLuminance, value01ToGrayByte } from './creative-engine/lightness';

/** Luminance, L* and painter's value conversions live in the shared engine. */
export {
    sRGBToLinear,
    getRelativeLuminance,
    linearToSRGB,
    luminanceToLstar,
    lstarToLuminance,
    luminanceToValue01,
    value01ToLuminance,
    getPerceptualValue,
    value01ToGrayByte,
} from './creative-engine/lightness';

export interface ValueStep {
    index: number; // 0..N-1
    min: number;   // luminance min
    max: number;   // luminance max
    center: number; // center value for rendering
    count: number;  // pixel count
    percentage: number; // percentage of total pixels
}

export interface ValueScaleResult {
    steps: ValueStep[];
    blackPoint: number;
    whitePoint: number;
    thresholds: number[];
}

export type ValueScaleMode = 'Even' | 'Percentile';
export type ClipPercent = 0 | 0.005 | 0.01 | 0.02;

/**
 * Computes value scale thresholds and metadata.
 */
export function computeValueScale(
    luminances: Float32Array,
    numSteps: number,
    mode: ValueScaleMode,
    clipPercent: number
): ValueScaleResult {
    return computeValueScaleFromSorted(new Float32Array(luminances).sort(), numSteps, mode, clipPercent);
}

/** Read the worker's ascending luminances without copying, mutating or sorting them again. */
export function computeValueScaleFromSorted(
    sorted: Float32Array,
    numSteps: number,
    mode: ValueScaleMode,
    clipPercent: number
): ValueScaleResult {
    const pixelCount = sorted.length;
    if (pixelCount === 0) {
        return { steps: [], blackPoint: 0, whitePoint: 1, thresholds: [] };
    }

    // 1. Compute black/white points via clipping
    const lowIdx = Math.floor(pixelCount * clipPercent);
    const highIdx = Math.min(pixelCount - 1, Math.ceil(pixelCount * (1 - clipPercent)) - 1);

    const blackPoint = sorted[lowIdx];
    const whitePoint = sorted[highIdx];

    const thresholds: number[] = [];
    const steps: ValueStep[] = [];

    if (mode === 'Even') {
        // "Even" means evenly spaced *value* steps, the way a painter's value scale is built.
        // Spacing evenly in luminance instead collapses the whole shadow family into step 1
        // (with 7 steps that first band spans L* 0-45) while giving the highlights three
        // steps. Thresholds are converted back to luminance so every consumer - the sampler,
        // the overlay, the worker's value map - keeps comparing against the luminance buffer.
        const valueLow = luminanceToValue01(blackPoint);
        const valueHigh = luminanceToValue01(whitePoint);
        const stepSize = (valueHigh - valueLow) / numSteps;
        for (let i = 0; i <= numSteps; i++) {
            thresholds.push(value01ToLuminance(valueLow + i * stepSize));
        }
    } else {
        // Percentile mode: bins with equal pixel counts
        thresholds.push(blackPoint);
        for (let i = 1; i < numSteps; i++) {
            // Find threshold so each bin has equal count between blackPoint and whitePoint
            // Actually the requirement says "each bin contains equal pixel counts"
            // Let's filter to blackPoint..whitePoint range first? 
            // No, typically you just use the whole image or the clipped range.
            // Let's use the percentile of the full image but respect clipping in the first/last bins.
            const idx = Math.floor(pixelCount * (i / numSteps));
            thresholds.push(sorted[idx]);
        }
        thresholds.push(whitePoint);
    }

    // Post-process steps to compute counts and percentages
    // This is better done in a single pass over the data elsewhere for performance,
    // but for the sake of the result object we can initialize them.
    for (let i = 0; i < numSteps; i++) {
        const min = thresholds[i];
        const max = thresholds[i + 1];
        steps.push({
            index: i,
            min,
            max,
            center: (min + max) / 2,
            count: 0,
            percentage: 0
        });
    }

    return { steps, blackPoint, whitePoint, thresholds };
}

/**
 * Assigns a luminance value to a step index 0..N-1.
 */
export function getStepIndex(y: number, thresholds: number[]): number {
    const n = thresholds.length - 1;
    if (y <= thresholds[0]) return 0;
    if (y >= thresholds[n]) return n - 1;

    // Binary search for threshold
    let low = 0;
    let high = n - 1;
    while (low <= high) {
        const mid = (low + high) >> 1;
        if (y >= thresholds[mid] && y < thresholds[mid + 1]) {
            return mid;
        }
        if (y < thresholds[mid]) {
            high = mid - 1;
        } else {
            low = mid + 1;
        }
    }
    return 0;
}

/**
 * Converts a step index (0..N-1) to the gray that step should be painted.
 * Steps are spaced evenly in perceptual value, so the rendered tone is the neutral gray of
 * that value - the tone a painter would actually mix for the band.
 */
export function stepToGray(step: number, totalSteps: number): number {
    if (totalSteps <= 1) return 128;
    return value01ToGrayByte(step / (totalSteps - 1));
}

/**
 * Compute histogram data for luminances (0-1).
 * Returns array of counts for 256 bins.
 */
export function computeHistogram(luminances: Float32Array): number[] {
    const bins = new Array(256).fill(0);
    for (let i = 0; i < luminances.length; i++) {
        const val = Math.min(255, Math.max(0, Math.round(luminances[i] * 255)));
        bins[val]++;
    }
    return bins;
}
