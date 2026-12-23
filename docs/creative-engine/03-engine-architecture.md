# Engine architecture

`lib/creative-engine/` is plain TypeScript functions. No React, Next, Zustand, Tauri, storage, network, clock or randomness; tests read the source and fail if any appears, or if a file imports from outside the folder.

| Module | Does |
|---|---|
| `types` | `PixelBuffer`, `PaletteColor`, label rules |
| `lightness`, `color`, `deltaE` | Luminance, L*, OKLab, Lab, contrast ratio, CIEDE2000 |
| `raster`, `field` | Resize, opacity mask, lightness field, blur, bands |
| `histogram`, `medoids`, `palette` | Count colors, choose a palette, assign pixels |
| `cleanup`, `regions`, `distance` | Speckle, connected areas, distance to edge |
| `contours`, `polygon`, `svg`, `physical` | Shared-edge outlines, simplifying, SVG in real units |
| `transform`, `compare`, `boundaries`, `stats` | Alignment, differences, contrast and sharpness along edges |

## Contracts

- **Pixels**: RGBA, 8-bit, not premultiplied, row by row from the top left. A pixel's center is at (x + 0.5, y + 0.5).
- **Transparency**: alpha under 128 is "nothing": label 255, no shape, no statistics. Averages are weighted by alpha.
- **Labels**: `Uint8Array`, at most 255 colors.
- **Color**: sRGB in. Averaging and resampling happen in linear light. OKLab L is 0..1; Lab L* is 0..100; "value" is L*/100.
- **Outlines**: in pixels on the corner lattice; two neighbors share one arc. Fill rule even-odd. Millimeters are applied only when a path is written.
- **Ownership**: inputs are never changed; results are new arrays, safe to transfer to or from a worker.
- **Not measurable** is `NaN`, never 0.
- **Repeatable**: same input, same output, to the byte.

## Around it

`creative/shared/` has the browser parts (opening, dropping, viewport, controls, saving). `creative/apps/<tool>/` has one pure file for the tool's own logic, one for exports, a worker, and the screen. ColorWizard's old paths re-export the engine, so its imports did not change.

`creative/desktop/strata/` is a separate Tauri project. The page can call two commands, save a file and open a printable page; it has no file system, shell or network permission.
