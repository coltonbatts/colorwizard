# Welcome wordmark animation: critique and rebuild prompt

Reviewed 2026-12-07 against what colorwizard.app serves (`/videos/welcome-wordmark.mp4`, same bytes as `public/videos/`), frame by frame, and its Remotion source (`output/shotcraft-test/src/StopMotionVHS.tsx`). 1536 × 512, 30 fps, 240 frames (8 s), muted, plays once and holds on the last frame. On the page it is shown 740 px wide with a CSS mask that fades all four edges (`.welcomeWordmark` in `components/simple/simple.module.css`).

---

## Part 1. Dailies notes (as a Pixar animation supervisor would give them)

### What already works, keep it
- **The materials premise.** Solid blocks on cotton paper, shot from overhead with a window light, is a good world. The cast shadows (smeared along the light, softer the farther they fall) and the tight contact shadow are the best thing in the shot.
- **Stop-motion on threes** with a tiny boil gives it a handmade feel without looking cheap.
- **The engineering contract.** Deterministic, the poster is the final frame, reduced motion and refused autoplay both show the finished wordmark, and the page's `<h1>` carries the name. Keep all of it.

### Notes, worst first

1. **Solids pass through solids.** This breaks the world more than anything else. At rest, the blocks fuse: z/a, a/r and r/d share volume, and the W's left stroke sits on top of the r (`TRACK = -17` is tight tracking for flat type, not for 48 px deep blocks). In flight, the ochre `l` stabs through the green `o` (around frame 99), the blue `o` lands on top of the green `o`, and the W crashes down over "olo". A viewer may not be able to say what's wrong, but they feel it. Rule: no two blocks ever share space, in flight or at rest.

2. **It isn't a celebration of primaries.** The palette is red, a muted blue, ochre, green, black and umber. Green, black and umber are not primaries. The black `r` reads as a hole in the word, and the umber `d` reads as a mistake. Multicolored sans-serif letters also put the mark too close to a well-known search-engine logo. Nothing in the shot is a shape: it's only type.

3. **Every block moves the same way.** All 11 use the same ease (`bezier(0.2, 0.7, 0.3, 1)`), the same 30-frame trip, the same 5 px settle on one pose, and the same spacing. A wide heavy W and a thin `i` have identical weight, so neither has any. There's no anticipation, no overlap between a block's parts, and no follow-through. They're delivered, not placed.

4. **The staging fights reading.** The placing order is shuffled (`ORDER = [6, 0, 9, 3, 7, 1, 10, 4, 2, 8, 5]`), so the word spells out as "C  i  r", then "Coo", then "Corpr iz rd". That's half a second of misspellings, and the eye has nowhere to go. Each letter comes in from a different edge of the frame, so the audience watches 11 unrelated events instead of one idea.

5. **The rhythm is front-loaded, then dead.** All the action happens in 0–4.3 s at an even 9-frame interval, like a metronome. Then 3.7 s of a frozen frame. There's no build, no climax and no accent. The payoff beat is a shutter flash (0.22 white bloom at frame 139), but it was designed around a camera-click sound, and **the web video is muted**. Without the sound the flash reads as a compression glitch.

6. **It doesn't live in the page.** The clip is a rectangle of its own paper (texture, vignette, blind stripes, window falloff), with a mask on top that fades it into a flat page color (`#f5f0e8`) that isn't the clip's paper. The blind stripes and the light patch stop where the mask starts, so the light exists only inside an invisible box. The mask's bottom fade (opaque only from 22% to 74% of the height) eats the cast shadows, which is where the depth was. Blocks that fly in from off-frame materialize out of the faded edge as if from fog. The buttons below have their own flat shadows that don't agree with the clip's light from the top-left.

7. **The blocks read as CG cutouts on close inspection.** The faces are flat fills with a faint gradient, and the edges are knife-sharp with no chamfer, so there's no catch light along the top edge. Real painted wood or plaster rounds its edges and shows a bright rim facing the light. The sides are 30 stacked text slices, which shows at the tips of the W and z.

8. **Identity drift.** The app's other wordmark (`components/Wordmark.tsx`) uses a six-color "chromatic aperture" bar. The welcome video has a third palette again. Neither says "primaries".

---

## Part 2. The prompt

Hand this to the agent or person rebuilding the shot. It assumes the existing Remotion setup in `output/shotcraft-test/`.

> **Brief: "Three Primaries", the ColorWizard welcome wordmark**
>
> Rebuild the welcome wordmark animation in Remotion (`output/shotcraft-test/src/`, a new composition next to `StopMotionVHS.tsx`; don't delete the old one). Animate it like a Pixar short: every object has weight, intent and a personality, and the whole thing is one clear idea a viewer gets on first viewing without sound.
>
> **The idea.** ColorWizard is about mixing paint. Three primary shapes (a **red square**, a **yellow triangle**, a **blue circle**) arrive as characters, meet, and overlap, and where they overlap their colors **mix like paint**: red + yellow = orange, yellow + blue = green, blue + red = violet, all three = a deep warm near-black. That mixing moment is the climax. Then the word "ColorWizard" is set down beside them, and the three shapes settle into a permanent mark to its left. The shot celebrates primary color and primary shape. Nothing else gets a color.
>
> **The world (keep what works, fix what doesn't).**
> - Overhead camera, straight down, slight real perspective (keep `PERSPECTIVE` around 1700). Cotton paper ground. One soft window light from the top-left. Long soft cast shadows that widen with distance, plus a tight contact shadow on every object. Keep the existing shadow method.
> - **The ground must match the page.** Sample the page's paper (`#f5f0e8` plus whatever texture the page uses) and render exactly that: no vignette, no blind stripes, no light patch that ends at an edge. The clip has to disappear into the page so the objects look like they're sitting on the site itself. The page's edge mask stays; compose so that every object **and its whole shadow** stays inside the fully opaque band (the middle 52% vertically, 84% horizontally of 1536 × 512). Nothing materializes from the faded edge. Shapes enter from outside the frame at speed, so they're already sharp when they cross the fade.
> - **Materials.** The shapes are thick painted wood blocks (about 40 px deep), matte gouache-like color, with a 3–4 px rounded chamfer on every top edge that catches a thin light rim on the top-left edges. The faces carry a very faint brush texture. The letters are the same material, in **one color: warm ink, `#1d1a17`** (not pure black), so the word reads instantly and the primaries own all the color. Build real extruded geometry if you can; if you keep stacked slices, use enough of them that no stair-stepping shows at 2× on the W and z tips.
> - **Exact pigments.** Red `#E1261C`, yellow `#F4C21B`, blue `#1F4FA8`. Overlaps are computed, not picked: mix with the project's own spectral mixer (`lib/spectral/`), so the logo literally runs on the product's engine, and check that the orange, green, violet and three-way overlap all read as clearly different colors. If a computed mix is muddy, adjust the overlap opacity, never invent a color.
>
> **Physical law (non-negotiable).**
> - No two solids ever share space, in flight or at rest. Lay the word out with tracking that leaves at least 6 px of paper between neighboring blocks' **extruded** outlines, measured at the final pose with perspective applied. Write a check that fails the render if any two silhouettes intersect on any frame.
> - The overlap of the shapes is the one exception, and it must be motivated: the shapes are thin translucent glazes laid on top of each other **flat on the paper** at that moment (they visibly flatten from blocks into colored glass-like layers as they meet, a 6-frame transformation), then lift back into blocks.
> - Everything moves on clear arcs. Spacing charts are slow-in/slow-out per object, never a shared curve.
> - Shadows obey height: an object in the air casts a softer, lighter, offset shadow that slides to meet it at touchdown. The touchdown is the frame the shadow and object meet.
>
> **Personalities and acting.** Each shape's motion should tell you its shape and weight before you see it.
> - **Red square: heavy, certain, a little stubborn.** Slides in from the left, low and flat, with friction. It decelerates hard, stops two frames early, then inches the last 8 px as if pushed. No bounce. On contact a 3% squash on the axis of travel, recovered over 4 frames.
> - **Yellow triangle: light, quick, a showoff.** Arcs in from the top right, high. Lands on one corner, pivots, and rocks onto its base: two decaying rocks (6°, then 2°). The fastest of the three.
> - **Blue circle: rolls.** Comes in from the bottom right, rolling (the rotation must match the distance traveled, so it doesn't skid), overshoots its mark by about 30 px, rolls back, and settles with a small decaying wobble.
> - They **react to each other.** The triangle's landing nudges the square 2 px. The circle's rollback bumps the triangle, which rocks once more. Overlapping action: no two shapes start or stop on the same frame.
> - Stop-motion treatment: shapes and letters animate on **twos** during fast action (so the motion reads at 740 px wide) and on **threes** for settles and holds, with a 0.5 px hand boil at rest. The camera doesn't move.
>
> **Timing (30 fps, about 4.6 s of action, then the hold).** Frame numbers are targets; derive them from named constants like the current file does.
> - **0–12, establish.** Empty paper, light only. Short enough that the page doesn't look broken.
> - **12–54, the entrances.** Square first (heaviest, slowest), triangle overlapping its settle, circle last. The circle's overshoot and rollback finishes by frame 54.
> - **54–66, anticipation.** The three draw back slightly from each other (about 10 px), a held breath.
> - **66–96, the mix (the climax).** They slide together, flatten into glazes, and overlap. Orange, green, violet and the three-way dark bloom in where they cover each other: the colors **spread** into the overlap over 8 frames like wet paint meeting, not cutting on at once. Hold the fully mixed state for **10 frames**: it's the single image the viewer should remember.
> - **96–110, separate.** They lift back into blocks and slide left into their final lockup: a compact, slightly overlapping cluster that becomes the logo mark, overlaps still mixed.
> - **104–140, the word.** "ColorWizard" is set down **left to right, in reading order**, as a fast cascade, 3 frames between letters, starting while the shapes are still moving (overlap, not a queue). Each letter drops from a few centimeters straight down (a short fall, not a trip across the frame): contact shadow tightens, 2% squash on landing, settle on the next pose. The W lands a hair heavier (a 1-frame paper ripple under it); the `i`s land lightest. The capital C and W each get one extra frame of hang time, so "Color" and "Wizard" read as two words.
> - **140–150, the final accent.** After the last `d` lands, the blue circle does one tiny settling roll (2°), as if the word's landing jostled it. That's the button on the shot. No flash, no zoom. It must work with no sound.
> - **150 → end, hold.** End the clip at frame 160. The final frame is the poster.
>
> **Final frame (the poster) must be a strong logo on its own.** Mark left, word right, optically centered, the mark's height matching the word's cap height plus a little, all shadows inside the opaque band, and nothing touching anything.
>
> **Avoid.**
> - Any color other than the three primaries, their computed mixes and the ink: no green, black, umber or ochre letters.
> - Multicolored letters (that reads as a well-known search-engine logo).
> - Recreating any studio's logo animation: no desk lamp, no hopping character squashing a letter, no camera pull-back onto a title. The shapes act, but their acting is ours.
> - Sound-dependent beats. If you add a sound version for social use, render it separately; the web clip is muted.
>
> **Delivery contract (same as today, see `components/simple/WelcomeWordmark.tsx`).**
> - 1536 × 512, 30 fps, AV1 WebM plus an H.264 MP4 fallback, together no bigger than today (about 1.34 MB for both; aim for less, since it's shorter), muted, plays once and holds.
> - `welcome-wordmark-poster.webp` is exactly the last frame.
> - Deterministic: seeded hashes only, no `Math.random`.
> - Don't overwrite `public/videos/` until the owner has approved a render. Write candidates to `output/` first, along with a contact sheet (every 4th frame), the poster, and a 2× crop of the final mark for review.
>
> **Review checklist before showing anyone.**
> 1. Scrub frame by frame: no intersections (the automated check passes), no skidding on the circle, every touchdown is the frame shadow meets object.
> 2. Watch it at real size on the page (740 px wide, both light page and narrow phone width) and confirm no edge of the clip is visible and no shadow is cut by the mask.
> 3. Show it once, muted, to someone who hasn't seen it, and ask what happened. "Three colors mixed and spelled ColorWizard" is a pass.
> 4. Check `prefers-reduced-motion`: the poster alone must look finished.

---

## Open decisions for the owner

- **Ink letters vs. primary letters.** The prompt recommends ink letters with the color living in the shapes. The alternative is letters colored only in red, yellow and blue, with the shapes as accents. It's louder, and closer to the search-engine look.
- **The product's palette has no primary yellow.** The default paints are the Core six (+ Burnt Sienna on the web), and their only yellow is Yellow Ochre. A logo that celebrates cadmium-style yellow promises a color the default palette can't mix. That's fine for a brand mark, but it's a deliberate choice.
- **Whether the new mark replaces the "chromatic aperture" bar** in `components/Wordmark.tsx`, so the app has one identity.

---

## Build notes (first render, installed 2026-12-07)

Composition `ThreePrimaries` in `motion/welcome-wordmark/src/ThreePrimaries.tsx` (moved into the repo from the gitignored `output/shotcraft-test/` on 2026-12-07; see that folder's README to re-render). 1536 × 512, 30 fps, 168 frames (5.6 s). MP4 270 KB + AV1 WebM 250 KB, both limited-range BT.709.

Where the render departs from the prompt above:
- **Primaries**: red `#D9243A`, yellow `#F7D117`, blue `#1E5BB8`. With the prompt's red and blue, spectral.js mixes red + blue to a maroon (`#543735`). The 1:1 mixes used: red + yellow `#F25E30`, yellow + blue `#5BA541`, blue + red `#523852`, all three `#7B623E` (a warm olive brown, not the near-black the prompt expected).
- **The disc glides like a puck** instead of rolling (a flat tile seen from above can't roll). It glances off the triangle and drifts back.
- **The tiles stay flat and stacked** in the mark; they don't lift back into blocks.
- **On twos throughout**, with the boil on threes. No paper ripple under the W.
- **Every frame is checked** (`checkFrame`): the render throws if two footprints overlap on the paper, or resting letters come within 6 px of each other or of the mark. The letters space themselves to keep that gap.
- **Encoding**: Remotion writes full-range YUV. Browsers decode the clips as limited range, so the paper showed as `#fefdf2` against the page's `#f0ebe2`, a visible pale box (the old clip had the same flaw, hidden by its vignette). Encode with `scale=in_range=pc:out_range=tv:out_color_matrix=bt709` and tag `-color_range tv -colorspace bt709`.

Verified: the full render passes the frame check; played on the page in the local dev server at desktop and 375 px widths, with no visible clip edge. **Not verified**: Safari (which plays the MP4), real phones, and the muted first-viewing test with someone new.
