# Experiments

`npm run experiments` runs all five (`-- a` for one). Files land in `output/creative-engine/experiments/<id>/`. Pictures: the Hokusai sample print and generated scenes, transparent cutouts and noise. Shapes were checked by a different renderer (librsvg, 4×), not by our own fill code.

## A. Can value bands become nested sheets?

4, 6, 8 and 12 bands.

- FAIL: smoothing each layer on its own keeps them nested. 2,918 samples of an upper layer stuck out past the one below.
- PASS: layers built from shared edges stay nested, 0 samples out. Also faster: 104 → 17 ms for 12 bands on the print.
- PASS: area error at most 0.7% on artwork, 3.5% on noise.
- FAIL: old code makes no shapes from transparent pixels. 116,908 clear pixels landed in the base layer.

**Decision:** independent masks rejected. STRATA uses shared edges and transparency-aware bands.

## B. Can color regions become aligned plates?

Five arbitrary inks. PASS: 0 gaps inside the artwork, 0.73% worst mismatch on artwork (4.5% on noise), 5 overlapping samples (all on noise), same result every run. 788 samples beside transparency were uncovered: edges next to clear pixels are smoothed.

My first criteria lumped artwork, noise and transparent rims together and failed on those three numbers. I split them **after** seeing that run, so read this as a measurement, not a prediction that came true.

## C. Does one palette serve a set?

Eight pictures, 8 colors, 25 ms. PASS, with a warning: counting by area lets the largest picture take over (the others' mean error 12.12, against 8.01 counted equally). A tiny bright picture took palette slots while scoring an error of 0, so error alone hides who is costing whom.

**Decision:** equal weight is the default, and the tool shows each picture's "pull" on the others.

## D. Is the old frame comparison usable?

PASS: identical frames give 0; direction is right; lining up real pixels cuts false differences from 52.6% to 1.85%.
FAIL: a pure color change of 69 ΔE00 flagged 0%. FAIL: a 6 px shift flagged 14.4%. FAIL: different sizes are compared from the top-left corner.

**Decision:** CONTINUITY has a new comparison (L* and ΔE00, aligned, with a mask of what was compared).

## E. Can contrast be measured between touching regions?

PASS: five WCAG pairs within 0.01; edge lengths within 2% on a circle (counting pixel steps gives 127%); regions that do not touch are left out.
FAIL: one color is one object. FAIL: simplified colors are good enough: 42 / 27 / 20% of edges change verdict at 1.5:1 with 6 / 12 / 24 colors.

**Decision:** measure on the original pixels, per connected region, and show how often the simplified colors would have been wrong.

A later finding while building: simplifying also draws lines through smooth fades. CONTRAST INSPECTOR now tells those from edges. On the print, the share of weak edges fell from 52% to 26%.
