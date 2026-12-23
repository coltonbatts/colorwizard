/**
 * Weighted k-medoids: picks up to `budget` candidates from a finite list so that every item
 * is near one of them. Pure numbers in, indices out; what an item and a candidate are is the
 * caller's business (Paint Plan passes colors and paint recipes).
 *
 * Objective, in cost units:
 *   Σ_i weight_i · cost(i, nearest chosen)  +  α · (parts of each chosen)  +  β · (new pigments)
 * α and β are the exchange rate: how much mean cost may be given up to save one part or one
 * extra ingredient. Leave both at 0 for plain k-medoids.
 */
export interface MedoidInput {
    /** Items to serve */
    n: number
    /** Candidates */
    m: number
    /** Weight of each item, summing to 1 */
    weight: Float64Array
    /** cost[i * m + c]: how bad candidate c is for item i (for example a ΔE00) */
    cost: Float32Array
    /** Price units of each candidate, multiplied by alpha (default 0) */
    parts?: Uint8Array
    /** Bit i set when the candidate needs ingredient i; each new one costs beta (default none) */
    pigmentMask?: Uint32Array
    budget: number
    /** Mean cost per part (default 0) */
    alpha?: number
    /** Mean cost per ingredient not otherwise used (default 0) */
    beta?: number
    /** Stop adding candidates when the next one would lower mean cost by less than this, before any price (default 0) */
    minGain?: number
    maxIterations?: number
    /** Candidates that are always chosen, first and in this order, and never replaced */
    fixed?: readonly number[]
}

export interface MedoidSelection {
    /** Chosen candidate indices */
    chosen: number[]
    /** For each item, its position in `chosen` */
    assignment: Uint16Array
    objective: number
    iterations: number
}

const popcount = (x: number) => {
    let c = 0
    for (let v = x >>> 0; v; v &= v - 1) c++
    return c
}

export function selectMedoids(input: MedoidInput): MedoidSelection {
    const { n, m, weight, cost, budget } = input
    const parts = input.parts ?? new Uint8Array(m)
    const pigmentMask = input.pigmentMask ?? new Uint32Array(m)
    const alpha = input.alpha ?? 0
    const beta = input.beta ?? 0
    const minGain = input.minGain ?? 0
    const partPenalty = new Float64Array(m)
    for (let c = 0; c < m; c++) partPenalty[c] = alpha * parts[c]

    // Greedy forward selection: each pick is the one that lowers the objective most.
    const chosen: number[] = []
    const current = new Float64Array(n).fill(Infinity)
    const gain = new Float64Array(m)
    const used = new Uint32Array(1) // ingredients in use
    const fixed = input.fixed ?? []
    for (const c of fixed) {
        chosen.push(c)
        used[0] |= pigmentMask[c]
        for (let i = 0; i < n; i++) current[i] = Math.min(current[i], cost[i * m + c])
    }
    while (chosen.length < budget) {
        gain.fill(0)
        if (chosen.length === 0) {
            for (let i = 0; i < n; i++) {
                const w = weight[i]
                const row = i * m
                for (let c = 0; c < m; c++) gain[c] -= w * cost[row + c]
            }
        } else {
            for (let i = 0; i < n; i++) {
                const w = weight[i]
                const cur = current[i]
                const row = i * m
                for (let c = 0; c < m; c++) {
                    const d = cur - cost[row + c]
                    if (d > 0) gain[c] += w * d
                }
            }
        }
        // The price decides WHICH candidate is best; only the raw gain
        // decides whether another pick is worth adding at all.
        let best = -1
        let bestValue = -Infinity
        for (let c = 0; c < m; c++) {
            if (chosen.includes(c)) continue
            const value = gain[c] - partPenalty[c] - beta * popcount(pigmentMask[c] & ~used[0])
            if (value > bestValue) {
                bestValue = value
                best = c
            }
        }
        if (best < 0) break
        if (chosen.length > 0 && gain[best] <= minGain) break
        chosen.push(best)
        used[0] |= pigmentMask[best]
        for (let i = 0; i < n; i++) current[i] = Math.min(current[i], cost[i * m + best])
    }

    // Medoid refinement: give each pick the items it serves best, then replace it with
    // the candidate that serves exactly those items best. Each step can only lower the objective.
    const assignment = new Uint16Array(n)
    const assign = () => {
        let changed = false
        for (let i = 0; i < n; i++) {
            let bestP = 0
            let bestD = Infinity
            for (let p = 0; p < chosen.length; p++) {
                const d = cost[i * m + chosen[p]]
                if (d < bestD) {
                    bestD = d
                    bestP = p
                }
            }
            if (assignment[i] !== bestP) changed = true
            assignment[i] = bestP
            current[i] = bestD
        }
        return changed
    }
    assign()

    const maxIterations = input.maxIterations ?? 25
    let iterations = 0
    const columnCost = new Float64Array(m)
    for (; iterations < maxIterations; iterations++) {
        let replaced = false
        for (let p = fixed.length; p < chosen.length; p++) {
            columnCost.fill(0)
            for (let i = 0; i < n; i++) {
                if (assignment[i] !== p) continue
                const w = weight[i]
                const row = i * m
                for (let c = 0; c < m; c++) columnCost[c] += w * cost[row + c]
            }
            let others = 0
            chosen.forEach((c, q) => {
                if (q !== p) others |= pigmentMask[c]
            })
            let best = chosen[p]
            let bestValue = Infinity
            for (let c = 0; c < m; c++) {
                if (c !== chosen[p] && chosen.includes(c)) continue
                const value = columnCost[c] + partPenalty[c] + beta * popcount(pigmentMask[c] & ~others)
                if (value < bestValue - 1e-12) {
                    bestValue = value
                    best = c
                }
            }
            if (best !== chosen[p]) {
                chosen[p] = best
                replaced = true
            }
        }
        const reassigned = assign()
        if (!replaced && !reassigned) break
    }

    let objective = 0
    let mask = 0
    for (let i = 0; i < n; i++) objective += weight[i] * current[i]
    for (const c of chosen) {
        objective += partPenalty[c]
        mask |= pigmentMask[c]
    }
    objective += beta * popcount(mask)
    return { chosen, assignment, objective, iterations }
}
