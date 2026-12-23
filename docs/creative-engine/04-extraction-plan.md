# Extraction

Done, each with a test that the old path is the same function or gives the same output:

| ColorWizard file | Now |
|---|---|
| `paint/plan/{color,deltaE,histogram}.ts` | re-export |
| `paint/plan/select.ts` | thin wrapper over `medoids` |
| `paint/plan/labels.ts` | uses engine `distance`; badge placement stays |
| `paint/process/stages.ts` | uses engine `field` |
| `dmc/map/{contours,smooth}.ts` | wrappers with thread names and defaults |
| `dmc/map/engine.ts` | uses engine Lab |
| `valueScale.ts` | re-exports `lightness`; value steps stay |

Tried and undone: k-means moved to the engine, but no tool needed it, so it is back in the paint plan.

Stays in ColorWizard on purpose: recipes, spectral model, plans, thread ladders, DMC data, label placement, canvas setup.

Not done: `image/quantization.ts` could use the engine's palette, which would make the workbench repeatable, but would change what it shows. That is the owner's call.
