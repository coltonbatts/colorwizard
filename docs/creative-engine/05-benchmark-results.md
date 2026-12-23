# Benchmarks

`npm run benchmark:engine` (about a minute; add `-- 4096` for the largest size). Node, one core, median of up to five runs. The picture is the 1280 px sample print, enlarged for bigger sizes, so this shows cost, not detail. Browser timings differ. Not measured on the 16 GB M1 Air.

Apple M1 Max, 64 GB, Node v22.22.2

| Milliseconds | 512 px | 1024 px | 2048 px |
|---|---:|---:|---:|
| decode PNG (libvips, not a browser) | 3.3 | 8.8 | 34 |
| engine: copy for a worker | 0.1 | 0.3 | 1.7 |
| engine: transfer to a worker | 0.1 | 0.1 | 0.1 |
| engine: histogram | 14 | 38 | 243 |
| engine: 8-color palette | 17 | 32 | 57 |
| engine: assign pixels | 43 | 89 | 543 |
| engine: clean up labels | 47 | 173 | 706 |
| engine: connected regions | 5.4 | 20 | 86 |
| engine: outlines | 8.7 | 31 | 122 |
| engine: boundaries | 32 | 102 | 353 |
| strata: build 8 layers | 72 | 277 | 954 |
| strata: check for weak spots | 375 | 1523 | 5729 |
| strata: write SVG files | 26 | 57 | 103 |
| strata: zip | 195 | 382 | 682 |
| edition: build 6 inks | 180 | 627 | 2786 |
| edition: write SVG files | 13 | 38 | 140 |
| palette director: 6 pictures | 970 | 1771 | 9083 |
| continuity: line up and compare | 104 | 392 | 1539 |
| continuity: measure the frame | 50 | 228 | 928 |
| continuity: move a limit | 1.1 | 4.9 | 19 |
| continuity: find the best fit | 82 | 191 | 548 |
| contrast inspector: measure | 186 | 628 | 2367 |

| Size | 512 px | 1024 px | 2048 px |
|---|---:|---:|---:|
| outline points | 8,258 | 23,794 | 89,677 |
| outline arcs | 406 | 624 | 1,821 |
| strata points | 11,071 | 25,717 | 49,723 |
| strata files KB | 1,126 | 2,569 | 4,939 |
| strata zip KB | 410 | 897 | 1,594 |
| edition files KB | 1,218 | 3,592 | 13,008 |
| picture megapixels | 0.18 | 0.72 | 2.88 |
| peak memory MB | 322 | 445 | 797 |
At 4096 px, one run before the last change to CONTINUITY's statistics: STRATA build 3.6 s and check 24 s, EDITION 9.1 s, CONTRAST INSPECTOR 7.0 s, CONTINUITY 6.0 s, peak memory 2.1 GB.

What follows from this:

- The tools work at 1024 px by default and say so on screen. PALETTE DIRECTOR measures at 640 px and repaints at full size.
- STRATA's weak-spot check costs more than everything else together. It runs after the picture appears, so it does not hold up a change. It is the first thing to speed up.
- Copying a picture to a worker costs under 5 ms even at 4096 px. Transfers are not the problem.

In Chrome, opening a 4000 px PNG until up to date, with a second copy of the tool and all four others busy: 1.4 to 2.9 s. Saving its files: 0.7 to 3.1 s.

Code size: 99 to 107 KB gzipped per tool.
