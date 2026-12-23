/**
 * Picks the piles: k-medoids over a table of candidate swatches. The algorithm is the shared
 * engine's; here the objective is in mean-ΔE00 units, `parts` are the whole parts a recipe
 * needs, and `pigmentMask` marks its tubes, so α and β say how much mean ΔE00 the plan may give
 * up to save one part of measuring or one extra tube.
 */
import { selectMedoids, type MedoidInput, type MedoidSelection } from '../../creative-engine/medoids'

export interface SelectInput extends MedoidInput {
    /** Whole parts a candidate needs to measure */
    parts: Uint8Array
    /** Bit i set when the candidate uses pigment i (0 to switch the tube penalty off) */
    pigmentMask: Uint32Array
}

export type Selection = MedoidSelection

export const selectPiles: (input: SelectInput) => Selection = selectMedoids
