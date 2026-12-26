/** Exact Euclidean distances inside a label map. */
const FAR = 1e9

/** One dimension of the squared Euclidean distance transform (Felzenszwalb and Huttenlocher). */
function edt1d(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array): void {
    let k = 0
    v[0] = 0
    z[0] = -1e20
    z[1] = 1e20
    for (let q = 1; q < n; q++) {
        let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
        while (s <= z[k]) {
            k--
            s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
        }
        k++
        v[k] = q
        z[k] = s
        z[k + 1] = 1e20
    }
    k = 0
    for (let q = 0; q < n; q++) {
        while (z[k + 1] < q) k++
        out[q] = (q - v[k]) * (q - v[k]) + f[v[k]]
    }
}

/**
 * Distance from every pixel where `inside` is true to the center of the nearest pixel where it is
 * not, in pixels; 0 where `inside` is false. The outside of the picture counts as "not inside"
 * unless `openFrame` is set, in which case the frame is no edge at all.
 */
export function distanceInside(inside: (pixel: number) => boolean, width: number, height: number, openFrame = false): Float32Array {
    // Binary input lets us find the nearest outside pixel in each column with two
    // linear sweeps. Store integer steps in the result buffer until the row pass.
    const dist = new Float32Array(width * height)
    const edge = openFrame ? Infinity : 1
    for (let i = 0; i < dist.length; i++) {
        if (inside(i)) dist[i] = i < width ? edge : dist[i - width] + 1
    }
    for (let i = dist.length - 1; i >= 0; i--) {
        const below = i + width < dist.length ? dist[i + width] + 1 : edge
        if (below < dist[i]) dist[i] = below
    }

    // Square in double precision. FAR preserves the original finite cap even
    // for an open frame with no outside pixels. Only the row needs padding.
    const w = width + 2
    const line = new Float64Array(w)
    line[0] = line[w - 1] = openFrame ? FAR : 0
    const out = new Float64Array(w)
    const v = new Int32Array(w)
    const z = new Float64Array(w + 1)
    for (let y = 0; y < height; y++) {
        const row = y * width
        for (let x = 0; x < width; x++) {
            const steps = dist[row + x]
            line[x + 1] = Math.min(FAR, steps * steps)
        }
        edt1d(line, w, out, v, z)
        for (let x = 0; x < width; x++) dist[row + x] = Math.sqrt(out[x + 1])
    }
    return dist
}

/**
 * For every pixel with label `id`, the distance to the nearest pixel that has another label
 * (the outside of the picture counts as another). 0 for pixels of other labels.
 */
export function distanceToOtherLabels(labels: Uint8Array, width: number, height: number, id: number): Float32Array {
    return distanceInside((i) => labels[i] === id, width, height)
}

export interface ThinSpot {
    /** Pixels of this thin part */
    area: number
    /** Bounding box in pixels, inclusive */
    bounds: [number, number, number, number]
    /** A pixel in the middle of the thin part */
    at: { x: number; y: number }
    /** Widest place in the thin part, in pixels (about; within one pixel) */
    width: number
    /** `bridge` joins two or more thicker parts; `tip` hangs off one; `piece` stands alone */
    kind: 'bridge' | 'tip' | 'piece'
}

/**
 * Parts of a shape narrower than `minWidth` pixels: what a disc of that diameter cannot reach
 * (a morphological opening). Corners, which a disc never fills, are not reported. Accurate to
 * about one pixel, so ask only for widths of at least 3 pixels.
 */
export function thinSpots(inside: (pixel: number) => boolean, width: number, height: number, minWidth: number, openFrame = false): ThinSpot[] {
    const n = width * height
    const radius = minWidth / 2
    const depth = distanceInside(inside, width, height, openFrame)
    const core = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (depth[i] >= radius) core[i] = 1
    // Pixels within reach of the core survive.
    const toCore = distanceInside((i) => core[i] === 0, width, height, true)
    const thin = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (depth[i] > 0 && !core[i] && toCore[i] > radius + 0.5) thin[i] = 1

    const spots: ThinSpot[] = []
    const seen = new Uint8Array(n)
    const queue = new Int32Array(n)
    const touched: number[] = []
    for (let start = 0; start < n; start++) {
        if (!thin[start] || seen[start]) continue
        let head = 0
        let tail = 0
        queue[tail++] = start
        seen[start] = 1
        let [minX, minY, maxX, maxY] = [width, height, 0, 0]
        let deepest = start
        touched.length = 0
        while (head < tail) {
            const p = queue[head++]
            const x = p % width
            const y = (p - x) / width
            minX = Math.min(minX, x)
            maxX = Math.max(maxX, x)
            minY = Math.min(minY, y)
            maxY = Math.max(maxY, y)
            if (depth[p] > depth[deepest]) deepest = p
            for (let k = 0; k < 4; k++) {
                const xx = x + (k === 0 ? 1 : k === 1 ? -1 : 0)
                const yy = y + (k === 2 ? 1 : k === 3 ? -1 : 0)
                if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
                const q = yy * width + xx
                if (thin[q]) {
                    if (!seen[q]) {
                        seen[q] = 1
                        queue[tail++] = q
                    }
                } else if (depth[q] > 0) touched.push(q)
            }
        }
        // Corner leftovers are small; a real thin part has at least about a radius squared of area,
        // unless it is a whole piece on its own.
        const contacts = countClusters(touched, width)
        if (contacts > 0 && tail < Math.max(2, radius * radius)) continue
        spots.push({
            area: tail,
            bounds: [minX, minY, maxX, maxY],
            at: { x: deepest % width, y: Math.floor(deepest / width) },
            width: Math.max(1, 2 * depth[deepest] - 1),
            kind: contacts === 0 ? 'piece' : contacts === 1 ? 'tip' : 'bridge',
        })
    }
    return spots
}

/** How many separate groups (8-connected) a short list of pixels falls into. */
function countClusters(pixels: number[], width: number): number {
    const left = new Set(pixels)
    let clusters = 0
    for (const first of pixels) {
        if (!left.delete(first)) continue
        clusters++
        const stack = [first]
        while (stack.length) {
            const p = stack.pop()!
            const x = p % width
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                if (x + dx < 0 || x + dx >= width) continue
                const q = p + dy * width + dx
                if (left.delete(q)) stack.push(q)
            }
        }
    }
    return clusters
}
