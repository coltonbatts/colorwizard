# What ColorWizard already contained

Read at `0852c65b`. Class A: pure and reusable. B: reusable, tied to paint or thread. C: belongs to the app. D: unreachable, unfinished or not verified enough.

All image work is TypeScript on the CPU, on the main thread or in Comlink workers. There is no GPU, WASM or SIMD code. Rust only stores data, checks licenses and reads files.

`n` is pixels, `c` distinct colors, `k` palette size.

| Capability | Where | In → out | Method and space | Cost | Class | Useful to |
|---|---|---|---|---|---|---|
| ΔE00 | `paint/plan/deltaE.ts` | two Lab colors → number | CIEDE2000, D65 | constant | A | all |
| OKLab, hex, Lab | `paint/plan/color.ts`, `dmc/map/engine.ts` | sRGB ↔ OKLab, Lab | published matrices | constant | A | all |
| Luminance, L*, value | `valueScale.ts` | sRGB → 0..1 | CIE L*, rounded 709 weights | constant | A | all |
| Histogram | `paint/plan/histogram.ts` | RGBA → weighted colors | exact, then coarsened in OKLab | n | A | EDITION, PALETTE |
| k-medoids | `paint/plan/select.ts` | cost matrix → chosen rows | greedy build, then swaps; no randomness | c·m per swap | B: named after piles | EDITION, PALETTE |
| k-means | `paint/plan/kmeans.ts` | histogram → centers | OKLab, seeded | c·k per round | A, used only by a frozen benchmark | none |
| Region outlines | `dmc/map/contours.ts` | label map → shared arcs | edges on the pixel lattice, Taubin smoothing | n | B: only the names were thread | STRATA, EDITION, CONTRAST |
| Speckle cleanup | `dmc/map/smooth.ts` | labels → labels | majority vote, island merge | n × passes | B: read `thread.oklab` | STRATA, EDITION |
| Blur, value bands | `paint/process/stages.ts` | RGBA → value field → bands | L*/100, box blur, 1-D clustering | n | A | STRATA |
| Distance to edge | `paint/plan/labels.ts` | labels → distance | two-pass transform | n | A | STRATA |
| Label placement | `paint/plan/labels.ts` | plan → badges | purity search | n | C | none |
| Thread palette ladder | `dmc/map/engine.ts` | picture → DMC threads | catalog k-medoids | c·488 | C | none |
| Paint solver, plans | `paint/**`, `spectral/**` | color → recipe | spectral.js model | heavy | C | none |
| Physical crop and measures | `paint/canvasSetup.ts` | inches → crop | arithmetic | constant | B | sizes |
| Worker slot, timeout | `workers/slot.ts` | | | | A | all tools |
| Image opening | `imagePipeline.ts` | file → canvas | 2048 px cap, **drops transparency** | n | C | not usable for STRATA |
| Print portal, ZIP | `PlanCard.tsx`, `procreateExport.ts` | | | | C, pattern reused | exports |

Limits that matter: label maps are 8-bit (255 means "nothing"); outlines assume square pixels; everything assumes sRGB.

## Unreachable or unsound (D)

No screen reaches these at the baseline.

| File | Finding |
|---|---|
| `valueComparison.ts` | Misses pure color changes, compares only the top-left overlap when sizes differ (experiment D) |
| `perspectiveWarp.ts` | Only makes a CSS transform; `applyPerspectiveToCorners` is a stub |
| `zebraStripeRenderer.ts`, `grayscaleConvert.ts` | No tests; gray is encoded BT.601, not lightness |
| `paletteGenerator.ts`, `spectral/calibration.ts`, `spectral/pigmentDNA.ts` | Not wired in; the first two have tests |
| `image/quantization.ts` | Reachable (workbench), but uses `Math.random()`, so results vary between runs |

## Duplicates

| Pair | Equivalent? | Done |
|---|---|---|
| sRGB → linear tables, three copies | Yes, identical | One table |
| Lab conversion, plan and thread map | Yes, identical | One function |
| Luminance weights, rounded and exact | No: differ in the fourth digit | Both kept, documented |
| BT.601 gray and L* | No: different quantities | Kept apart; tools use L* |
| 3 × 3 solver in `perspectiveWarp.ts` and the engine | Same math | Left: dead code |

## Dependencies

`contours`, `smooth` and `thread engine` feed Thread Map only. `histogram`, `select`, `deltaE`, `color` feed Plan (and the first, third and fourth also Thread Map). `stages` feeds Process and squint. `valueScale` has 22 users, one on the first-load path, which is why lightness has its own small file.
