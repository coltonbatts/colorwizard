# Validation

Run on 2026-12-23, Apple M1 Max, macOS 27.3.

## ColorWizard

| Check | Baseline | Now |
|---|---|---|
| Full tests | 1,113 passed | 1,194 passed (the new ones are the engine's) |
| 237 outputs hashed before the work (plans, maps, outlines, bands) | | identical |
| Typecheck, paint data, unreachable files | pass | pass; the unreachable list is unchanged (27) |
| `next build` | pass | pass |
| JS loaded by `/`, gzipped | 253,878 bytes | 253,938 bytes |
| JS loaded by `/thread` / `/workbench` | 283,744 / 326,849 | 283,808 / 326,520 |
| `benchmark:plan`, mean ΔE00 at 5 / 8 / 12 piles | 5.40 / 4.44 / 3.99 | 5.40 / 4.44 / 3.99 |
| `benchmark:paint -- --skip-baseline` | exit 0 | exit 0 |
| `npm run lint` | fails | fails the same way: this worktree sits inside another checkout with its own ESLint config. Run with `--no-eslintrc -c .eslintrc.json`, new code has no errors |

No test limit was loosened. ColorWizard's own browser scripts (`smoke:core`, `smoke:canvas`) and `cargo test` were **not** run.

## The tools

- `npm run test:creative`: 136 passed (engine and five tools).
- Eight rules were broken on purpose. Six were caught at once; two showed gaps (transparent parts of a moved frame, quick fades). Tests were added and all eight are now caught.
- `npm run smoke:creative`, built files in Chrome: PASS for all five. Each tool: empty screen, a broken file, a real picture, quick changes that end on the right result, out-of-range numbers, three window sizes, saving twice to identical files, a 4000 px file, no console messages, no request to any other host. Also:
  - STRATA, EDITION, CONTRAST INSPECTOR: replacing a picture while the last is still being worked on.
  - STRATA, PALETTE DIRECTOR: drop. STRATA: paste.
  - STRATA, EDITION, CONTINUITY, CONTRAST INSPECTOR: the printable page as a PDF, one page on A4 and Letter.
  - EDITION: no artwork pixel carries two inks in the PNG plates.
- Found and fixed that way: the status said "Up to date" for a moment before work started; pictures in PALETTE DIRECTOR showed another view's result until repainted; a label overlapped in STRATA's printed page.

## STRATA as a Mac app

Built from crates already on this machine, 9.4 MB, not signed for distribution. Opened, loaded the sample, drew it, canceled a save, saved. The ten SVG, JSON and HTML files are byte-identical to Chrome's; the preview image differs only in edge antialiasing. "Print reference" wrote the page and passed it to the default browser. No network connection was open after launch.

## Not verified

Safari and Firefox. Windows and Linux. A real printer, cutter or press. Import of the SVGs into Illustrator, LightBurn, Cricut or Silhouette software. Screen readers. Anyone using these tools without help.
