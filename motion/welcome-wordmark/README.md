# Welcome wordmark ("Three Primaries")

Remotion source for the animated wordmark on the web welcome page (`public/videos/welcome-wordmark.*`,
shown by `components/simple/WelcomeWordmark.tsx`). The brief, the critique of the previous animation
and the build notes are in `docs/welcome-wordmark-animation-brief.md`.

This is its own npm project. Its dependencies are not the app's, and the app's typecheck and lint skip
`motion/`.

```bash
npm ci            # once
npm run studio    # scrub it in Remotion Studio
npm run build     # render out/three-primaries.mp4, then encode out/web/
```

`npm run encode` (part of `build`) needs ffmpeg with libsvtav1 and libx264, and cwebp. It writes the
three files the page loads into `out/web/`. Review them on the page before copying them to
`public/videos/`, because the filenames there are what the site serves.

- **The ground is the app's paper.** `remotion.config.ts` points Remotion's public dir at
  `public/textures`, so the clip uses the same `cotton-paper.webp` as the page.
- **Every frame is checked.** `checkFrame` in `ThreePrimaries.tsx` throws, failing the render, if two
  solids overlap on the paper or resting letters come within 6 px of each other.
- **Encoding matters.** Remotion writes full-range video, and browsers show it blown out, so a pale
  box appears where the clip meets the page. `encode.sh` converts both files to limited-range BT.709.
- **Candidate: "The Primaries Make the Ink" (`PrimariesInk.tsx`, 2026-12-08, not approved yet).**
  `npm run build:ink` renders it and encodes into `out/web-primaries-ink/`. Its palette is
  `src/primariesInk.json` (mixed with the app's spectral.js; `lib/brand/primariesInk.test.ts` re-mixes
  it and checks the ink limits and the ΔE00 ≥ 12 spacing), and the mark's geometry is
  `src/primariesMark.json`. Its `checkFrame` also allows stacking (overlapping tiles must differ in
  height by at least one tile) and its `checkTiming` fails the render if two shapes start or stop on
  the same frame. Nothing in `public/videos/` comes from it until the owner approves.
- **Renders are not byte-identical.** Re-rendering the same source gives frames within about 47–50 dB
  PSNR of the committed files (encoder noise, not visible).
