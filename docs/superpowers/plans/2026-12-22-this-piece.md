# This Piece Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the web Thread tool a memory for each picture: the threads chosen, where, and why a new click should offer them again.

**Architecture:** Pure logic lives in `lib/dmc/piece/`, one job per file. `usePiece` owns the open picture's piece and all storage. Small presentational parts in `PieceParts.tsx` are used by both Match cards (`ThreadStudio` on desktop, `ThreadView` on phone). Paint never sees any of it.

**Tech Stack:** Next.js, React, TypeScript, Vitest, Playwright smoke script. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-22-this-piece-design.md`

## Global Constraints

- Web Thread tool only. The desktop app, Paint results, Thread Map results, catalog data, CIEDE2000 matching and existing accuracy wording do not change.
- Her choice is never labeled wrong or given a warning color. A remembered choice says "Your choice for this color".
- Never say "exact" or "verified". `BasisNote` stays on the card.
- The picture's pixels never change. Recorded spots store the **original** sampled hex, never the corrected one.
- Unreadable saved data is never overwritten.
- The phone Match card keeps one height, so the picture does not move between clicks.
- New text uses `--s-ink-2`, not `--s-ink-3`.
- `ThreadStudio` and `ThreadView` stay `next/dynamic` imports. Do not import them, or the DMC catalog, statically from `SimpleApp`.
- This builds on the Paint/Thread split (`ad2818a8` on `main`). Work on the branch `worktree-this-piece`. Stage files by path. Do not push.

## Decisions the spec left open

- **Fine** keeps today's zoom-dependent sampling exactly. "Zooming doesn't change the color" applies to Stitch and Patch.
- `SimpleApp`'s `color` stays the original sample. Thread gets `threadColor`, the corrected one. The link back to Paint carries the original.
- Saving to the library from Thread saves the corrected hex, because that is the color shown and the one its ΔE belongs to. Correction applies only when `point` is set, so reopening a saved color never corrects it twice.
- A label belongs to a spot, not a thread. One thread can have several labels.

## Review Focus

1. **Two tabs open on different pictures:** saving in one must not erase the other's piece. (Task 2)
2. **Clicking "Use in this piece" while a new match is loading:** it must not record the old thread against the new color. (Task 4)
3. **Storage full or blocked:** the choice stays on screen for this visit, and the app says it isn't saved. (Task 3)
4. **Clicks at the edge or on transparent parts:** average only real pixels inside the picture. (Task 1)
5. **The same file opened at a smaller working size on a phone:** spots and "Used nearby" still land in the same places. (Task 9)

## Files

| File | Job |
|---|---|
| `lib/dmc/piece/brush.ts` | Brush sizes and disc averaging |
| `lib/dmc/piece/piece.ts` | Piece types and edits |
| `lib/dmc/piece/storage.ts` | Strict load, save, copy and merge |
| `lib/dmc/piece/correction.ts` | Fabric and black correction |
| `lib/dmc/piece/push.ts` | Push directions |
| `lib/dmc/piece/nearby.ts` | Closest in piece, neighbors, used nearby |
| `components/simple/usePiece.ts` | State, storage and undo for the open picture |
| `components/simple/PieceParts.tsx`, `piece.module.css` | Brush picker, correction, answers, push, beside, strip, list |

Each `lib` file gets a `.test.ts` beside it. All commands run from the repo root.

---

### Task 1: Stitch-sized brush

**Files:**
- Create: `lib/dmc/piece/brush.ts`, `lib/dmc/piece/brush.test.ts`, `components/simple/PieceParts.tsx`, `components/simple/PieceParts.test.ts`, `components/simple/piece.module.css`
- Modify: `components/simple/SimpleCanvas.tsx` (`sampleAt`, loupe outline), `components/simple/SimpleApp.tsx`, `components/simple/ThreadStudio.tsx`

**Interfaces:**
- Produces:
  - `type ThreadBrush = 'fine' | 'stitch' | 'patch'`
  - `brushRadius(brush: ThreadBrush, width: number, height: number): number | null` (`null` means fine)
  - `averageDisc(data: ArrayLike<number>, width: number, height: number, x: number, y: number, radius: number): RGB | null`
  - `loadBrush(storage): ThreadBrush`, `storeBrush(storage, brush): void`, key `colorwizard-thread-brush`, default `'stitch'`
  - `BrushPicker({ brush, onChange })`
  - `SimpleCanvas` prop `discRadius?: number | null`

- [ ] **Step 1: Write the failing tests**

```ts
it('sizes the brush from the picture, not the zoom', () => {
  expect(brushRadius('fine', 1597, 2000)).toBeNull()
  expect(brushRadius('stitch', 1597, 2000)).toBe(5)
  expect(brushRadius('patch', 1597, 2000)).toBe(10)
  expect(brushRadius('stitch', 200, 100)).toBe(1)
})
it('averages in linear light', () => {
  // 3x1 picture: black, black, white; radius 1 at the middle covers all three.
  const data = [0,0,0,255, 0,0,0,255, 255,255,255,255]
  expect(averageDisc(data, 3, 1, 1, 0, 1)).toEqual({ r: 156, g: 156, b: 156 })
})
it('ignores pixels outside the picture and transparent pixels', () => {
  const data = [200,0,0,255, 0,0,0,0]
  expect(averageDisc(data, 2, 1, 0, 0, 5)).toEqual({ r: 200, g: 0, b: 0 })
  expect(averageDisc([0,0,0,0], 1, 1, 0, 0, 2)).toBeNull()
})
it('falls back to stitch when the stored brush is unknown or storage throws', () => {
  expect(loadBrush({ getItem: () => 'huge' })).toBe('stitch')
  expect(loadBrush({ getItem: () => { throw new Error() } })).toBe('stitch')
})
```

In `PieceParts.test.ts`, server-render `BrushPicker` with `brush: 'stitch'`: a group labeled "Brush" with buttons Fine, Stitch and Patch, where only Stitch has `aria-pressed="true"`.

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --run lib/dmc/piece/brush.test.ts components/simple/PieceParts.test.ts`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement `brush.ts` and `BrushPicker`**

Stitch radius is `max(1, round(longSide / 400))`; Patch is twice that. The disc includes offsets where `dx² + dy² <= r²`. Skip alpha below 128.

- [ ] **Step 4: Wire the canvas**

In `SimpleCanvas`, when `discRadius` is a number, `sampleAt` uses `averageDisc`, skips `onSample` on `null`, and reports that radius; the loupe draws a circle of that radius, clipped to the loupe. Otherwise leave both paths exactly as they are. Keep the loupe's value readout and hold-to-squint working (`ba3482fc`). `SimpleApp` passes `discRadius` only in the Thread section with Map inactive. Show `BrushPicker` above the Match card on desktop and phone whenever a picture is open, including before the first click.

- [ ] **Step 5: Run the tests and typecheck**

Run: `npm test -- --run lib/dmc/piece components/simple && npm run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit** the files above: `Read a stitch-sized area in Thread instead of one pixel`

---

### Task 2: The piece record and its storage

**Files:**
- Create: `lib/dmc/piece/piece.ts`, `lib/dmc/piece/storage.ts`, and a `.test.ts` for each

**Interfaces:**
- Produces, in `piece.ts`:

```ts
interface PieceSpot { id: string; x: number; y: number; hex: string; label?: string; at: number } // x, y are 0..1
interface PieceThread { number: string; name: string; hex: string; colorConfidence: ColorConfidence; spots: PieceSpot[] }
interface ColorCorrection { fabric: string; black: string | null } // original sampled hexes
interface Piece { pictureKey: string; pictureName: string; correction: ColorCorrection | null; correctionOn: boolean; threads: PieceThread[]; createdAt: number; updatedAt: number }
const MAX_LABEL = 40
emptyPiece(pictureKey: string, pictureName: string, now: number): Piece
recordSpot(piece: Piece, thread: Omit<PieceThread, 'spots'>, spot: PieceSpot): Piece
removeSpot(piece: Piece, spotId: string, now: number): Piece
removeThread(piece: Piece, number: string, now: number): Piece
relabelSpot(piece: Piece, spotId: string, label: string, now: number): Piece
pieceLabels(piece: Piece): string[]
```

- Produces, in `storage.ts`:

```ts
const PIECES_KEY = 'colorwizard-pieces-v1'
interface PieceStore { version: 1; pieces: Piece[] }
emptyPieceStore(): PieceStore
parsePieces(raw: string): PieceStore            // throws on anything unreadable
loadPieces(storage: Pick<Storage, 'getItem'>): PieceStore
savePiece(storage: Pick<Storage, 'getItem' | 'setItem'>, piece: Piece): PieceStore
storePieces(storage: Pick<Storage, 'setItem'>, store: PieceStore): void
copyPiece(from: Piece, pictureKey: string, pictureName: string, now: number, makeId: () => string): Piece
```

- [ ] **Step 1: Write the failing tests**

`piece.test.ts`:
- `adds a spot to a thread already in the piece`: recording 304 twice gives one thread with two spots.
- `keeps the same picture color under two threads`: `#A34628` recorded as 304 and as 720 gives two threads with one spot each.
- `drops a thread when its last spot is removed`.
- `trims labels, caps them at 40 and lists each once ignoring case`: `' Hair '` and `'hair'` give `pieceLabels` of `['Hair']`. A blank label is stored as absent.

`storage.test.ts`:
- `round-trips a piece`.
- `throws on a wrong version, bad hex, a position outside 0..1, a duplicate picture key or a duplicate spot id`.
- `does not write when what is stored cannot be read`: `savePiece` throws and `setItem` is never called.
- `returns an empty store when nothing is saved`.
- `copies a piece to a new picture and leaves the first alone`: new picture key, new spot ids, original unchanged.
- The two-tab case:

```ts
it('keeps a piece another tab saved since this one loaded', () => {
  savePiece(storage, piece('A'))
  savePiece(storage, piece('B')) // another tab
  savePiece(storage, { ...piece('A'), updatedAt: 9 })
  expect(loadPieces(storage).pieces.map(p => p.pictureKey).sort()).toEqual(['A', 'B'])
})
```

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --run lib/dmc/piece`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement both files**

`savePiece` always reads storage again and replaces only the matching picture key. Edits return a new piece and set `updatedAt`.

- [ ] **Step 4: Run and see them pass**, same command.

- [ ] **Step 5: Commit** the four files: `Add the thread piece record and its storage`

---

### Task 3: Correct the colors

**Files:**
- Create: `lib/dmc/piece/correction.ts`, `lib/dmc/piece/correction.test.ts`, `components/simple/usePiece.ts`, `components/simple/usePiece.test.ts`
- Modify: `components/simple/PieceParts.tsx` and its test, `components/simple/SimpleApp.tsx`, `ThreadStudio.tsx`, `ThreadView.tsx`, `ThreadMapPanel.tsx`

**Interfaces:**
- Consumes: Task 2's types, `loadPieces`, `savePiece`.
- Produces:
  - `FABRIC_TARGET = '#EAEBEB'`, `BLACK_TARGET = '#232228'`
  - `fabricProblem(hex: string): string | null`, `blackProblem(hex: string, fabric: string): string | null`
  - `correctColor(rgb: RGB, correction: ColorCorrection | null): RGB`
  - `usePiece()` returning `{ piece: Piece | null; saveState: 'saved' | 'session' | 'failed' | 'unreadable'; canUndo: boolean; undo(): void; openFor(key: string | null, name: string): void; update(change: (piece: Piece) => Piece): void }`
  - `type PieceTap = 'fabric' | 'black' | null`, held in `SimpleApp`
  - `threadColor: PickedColor | null` in `SimpleApp`
  - `CorrectColors({ correction, on, tap, problem, onTap, onClear, onToggle })`

- [ ] **Step 1: Write the failing tests**

```ts
it('uses the catalog colors of White and 310', () => { /* both constants equal the hexes in public/data/dmc-floss.json */ })
it('lands the two taps on their targets', () => {
  const c = { fabric: '#F2ECE7', black: '#161B13' }
  expect(correctColor(rgb('#F2ECE7'), c)).toEqual(rgb('#EAEBEB'))
  expect(correctColor(rgb('#161B13'), c)).toEqual(rgb('#232228'))
})
it('only scales when there is no black tap', () => {
  const c = { fabric: '#F2ECE7', black: null }
  expect(correctColor(rgb('#F2ECE7'), c)).toEqual(rgb('#EAEBEB'))
  expect(correctColor(rgb('#000000'), c)).toEqual(rgb('#000000'))
})
it('returns the same color with no correction', () => { /* #A34628 in, #A34628 out */ })
it('refuses taps that cannot work', () => {
  expect(fabricProblem('#333333')).toBe('Pick a lighter spot. This works with white or pale fabric.')
  expect(blackProblem('#FFFFFF', '#F2ECE7')).toBe('Pick a darker spot. Black has to be darker than the fabric.')
  expect(fabricProblem('#F2ECE7')).toBeNull()
  expect(blackProblem('#161B13', '#F2ECE7')).toBeNull()
})
```

In `usePiece.test.ts`, test the exported helper `persistPiece(storage, piece): 'saved' | 'failed'`: it returns `'failed'` when `setItem` throws, and the piece passed in is unchanged. In `PieceParts.test.ts`: the black button is disabled until fabric is set; "Corrected" shows only when on; a problem renders with `role="alert"`.

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --run lib/dmc/piece components/simple/usePiece.test.ts components/simple/PieceParts.test.ts`

- [ ] **Step 3: Implement `correction.ts`**

Fabric needs OKLab L of at least 0.6. Black needs L of at most 0.4 and every channel below the fabric's. In linear light, per channel, with sample `v`, fabric `F`, black `K` and targets `tF`, `tK`:
- fabric only: `v * tF / F`
- both: `tK + (v - K) * (tF - tK) / (F - K)`

Clamp to 0..1.

- [ ] **Step 4: Implement `usePiece`**

`openFor` loads the piece for that key or starts an empty one in memory; nothing is written until the first change. A `null` key gives `'session'`. After a failed write, keep the changed piece on screen and report `'failed'`. When storage can't be read, report `'unreadable'` and never write. `undo` goes back one change. Show these through `role="status"`:
- session: `This picture can’t be recognized later, so its threads last until you close the page.`
- failed: `Couldn’t save this piece on this device. It’s still here until you close the page.`
- unreadable: `Saved pieces couldn’t be read. Saving is off, and what was there has been kept.`

- [ ] **Step 5: Wire it**

`openPicture` calls `openFor(pictureKey, name)`. While `pieceTap` is set, the next deliberate click goes to the correction and is not sampled; Escape, changing tab and changing section all cancel it. Clearing fabric clears black too. `threadColor` is `correctColor(color.rgb)` when `point` is set and the correction is on, otherwise `color`. Pass it to `ThreadStudio`, `ThreadView` and, in the Thread section, `useSimpleLibrary`. Paint keeps `color`. When a correction is on, the Map tab shows: `Color correction isn’t used in the Map yet, so its numbers can differ from Match.`

- [ ] **Step 6: Run**

Run: `npm test -- --run lib/dmc components/simple && npm run typecheck && npm run lint`
Expected: PASS.

- [ ] **Step 7: Commit** by path: `Correct a picture's color cast for thread matching`

---

### Task 4: Use in this piece, and the second answer

**Files:**
- Create: `lib/dmc/piece/nearby.ts`, `lib/dmc/piece/nearby.test.ts`
- Modify: `components/simple/PieceParts.tsx` and its test, `ThreadStudio.tsx`, `ThreadView.tsx`, their tests, `SimpleApp.tsx`

**Interfaces:**
- Consumes: `recordSpot`, `pieceLabels`, `usePiece().update`, `findClosestOwnedThread` from `lib/dmc/studio.ts`.
- Produces:
  - `closestInPiece(rgb: RGB, piece: Piece, catalog: readonly DMCThread[]): ScoredDMCThread | null`
  - `interface PieceMatchBindings { piece: Piece | null; spot: { x: number; y: number; hex: string } | null; correct: (rgb: RGB) => RGB; size: { width: number; height: number } | null; onUse(thread: ShownThread, label: string): void; canUndo: boolean; onUndo(): void }`, passed to both Match cards as `pieceMatch`
  - `SecondAnswer({ kind, thread, label, pressed, onChoose })`, where `kind` is `'closest' | 'nearby'`
  - `UseInPiece({ disabled, used, labels, canUndo, onUse, onUndo })`

- [ ] **Step 1: Write the failing tests**

- `closestInPiece`: with 310 and 304 in the piece and `#A5192E` sampled, returns 304. With an empty piece, returns `null`.
- `SecondAnswer` with `closest` reads "Closest in this piece" and uses `describeThreadFit`. With `nearby` it reads "Used nearby" and "Your choice for this color", and contains no ΔE.
- `UseInPiece` disabled renders a disabled button. With labels it renders one chip for each.
- `ThreadCard` with `stale: true` renders "Use in this piece" disabled. Same for `ThreadMatchCard`.
- With no `spot`, "Use in this piece" is disabled and "Add to tray" is not.
- When both answers are the same number, no second answer is rendered.

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --run lib/dmc/piece components/simple`

- [ ] **Step 3: Implement**

`spot.hex` is the original sample, and `x`, `y` are `point` divided by the source size. "Use in this piece" is the primary button and "Add to tray" becomes secondary. The label field is optional and starts empty. After recording, show `DMC 304 added to this piece.` with Undo. Choosing the second answer goes through the card's existing `onChoose`, so the sampled color stays pinned.

- [ ] **Step 4: Run and see them pass**, plus `npm run typecheck`.

- [ ] **Step 5: Commit** by path: `Record thread choices for a piece and offer them on each click`

---

### Task 5: This piece: strip, list and continuing a saved piece

**Files:**
- Modify: `components/simple/PieceParts.tsx` and its test, `piece.module.css`, `usePiece.ts` and its test, `ThreadStudio.tsx`, `ThreadView.tsx`, `SimpleApp.tsx`, `SimpleCanvas.tsx`

**Interfaces:**
- Consumes: `removeSpot`, `removeThread`, `relabelSpot`, `copyPiece`, `formatThreadList` from `lib/dmc/studio.ts`.
- Produces:
  - `PieceStrip({ piece, onSeeAll })`
  - `PieceList({ piece, order, onOrder, onRelabel, onRemoveSpot, onRemoveThread, onShowSpots, onCopy, shownSpots })`, where `order` is `'value' | 'label'`
  - `ContinuePiece({ pieces, onChoose })`
  - `usePiece()` gains `otherPieces: Piece[]` and `continueFrom(pictureKey: string): void`
  - `SimpleCanvas` prop `spots?: readonly { x: number; y: number }[]` (0..1), drawn as rings under the loupe

- [ ] **Step 1: Write the failing tests**

- The strip says "This piece (2)" for two threads and is absent for none.
- The list in value order puts White before 304 before 310.
- Grouped by label, a thread with spots labeled "hair" and "shoulder" appears in both groups, and unlabeled spots come last under "No label".
- Each thread shows its number, name and spot count: "2 spots", "1 spot".
- `ContinuePiece` lists other pieces by picture name and thread count, newest first. It appears only when the open piece has no threads and the picture has a key.
- `continueFrom` leaves the source piece in storage unchanged.

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --run components/simple lib/dmc/piece`

- [ ] **Step 3: Implement**

"See all" replaces the Match content until Back is pressed; no new tab. Removing shows Undo. "Show on picture" draws one thread's rings and is cleared by the next sample. Copy uses `formatThreadList` with the picture name as title and the labels as each note.

- [ ] **Step 4: Run and see them pass**, plus `npm run typecheck && npm run lint`.

- [ ] **Step 5: Commit** by path: `Show and edit the threads used in a piece`

---

### Task 6: Include pieces in backups

**Files:**
- Modify: `lib/dmc/piece/storage.ts`, `lib/libraryBackup.ts`, `components/simple/LibraryTools.tsx`, `components/simple/usePiece.ts`, `components/simple/SimpleApp.tsx`, and the tests for `storage` and `libraryBackup`

**Interfaces:**
- Produces:
  - `mergePieces(local: PieceStore, incoming: PieceStore, makeId: () => string): { store: PieceStore; piecesAdded: number; spotsAdded: number }`
  - `BACKUP_VERSION = 2`
  - `buildBackup(library: ColorLibrary, pieces: PieceStore, now: number): string`
  - `parseBackup` success gains `pieces: PieceStore`
  - `describeMerge(report, file, pieces?: { piecesAdded: number; spotsAdded: number })`
  - `usePiece()` gains `allPieces: PieceStore`, `importPieces(store: PieceStore): boolean`

- [ ] **Step 1: Write the failing tests**

- `restores a version 1 backup with no pieces`.
- `round-trips pieces in version 2`.
- `refuses the whole file when its pieces are damaged` (problem `'damaged'`).
- `refuses version 3` (problem `'newer-version'`).
- `mergePieces` adds a new picture's piece; keeps spots from both copies; stores a spot with the same thread, position and color once; keeps the local correction and labels; gives a colliding spot id a new one; and changes nothing when the same file is merged twice.
- `describeMerge` with pieces includes "add 1 piece and 3 thread spots" and still ends with "Nothing is deleted."

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --run lib/libraryBackup.test.ts lib/dmc/piece/storage.test.ts`

- [ ] **Step 3: Implement**

The download button also appears when there are pieces but no saved colors. Import writes pieces first, then the library; if the library write fails, put the previous pieces back and report failure. If saved pieces are unreadable, restoring is off and the download says pieces couldn't be included. Merge against pieces read fresh from storage, and reload the open piece after an import.

- [ ] **Step 4: Run and see them pass**, plus `npm run typecheck`.

- [ ] **Step 5: Commit** by path: `Back up and restore thread pieces`

---

### Task 7: Push

**Files:**
- Create: `lib/dmc/piece/push.ts`, `lib/dmc/piece/push.test.ts`
- Modify: `components/simple/PieceParts.tsx` and its test, `ThreadStudio.tsx`, `ThreadView.tsx`

**Interfaces:**
- Produces:
  - `type PushDirection = 'lighter' | 'darker' | 'brighter' | 'grayer' | 'warmer' | 'cooler'`, and `PUSH_DIRECTIONS` in that order
  - `pushThread(from: DMCThread, direction: PushDirection, threads: readonly DMCThread[]): DMCThread | null`
  - `PushRow({ available, pushed, onPush, onReset })`

- [ ] **Step 1: Write the failing tests** against `public/data/dmc-floss.json`

```ts
it.each([
  ['720', 'darker', '347'], ['720', 'grayer', '919'], ['720', 'cooler', '22'],
  ['347', 'cooler', '600'], ['310', 'lighter', '3799'], ['828', 'cooler', '519'],
])('%s %s gives %s', (from, direction, to) => expect(pushThread(by(from), direction, ALL)?.number).toBe(to))
it('has no warmer or cooler for near-neutrals', () => { /* 310 and 927 give null for both */ })
it('moves the asked way, never to itself, within 40 degrees', () => { /* all 488 threads x 6 directions */ })
```

`PushRow`: directions missing from `available` are disabled; "Back to closest" shows only when `pushed`.

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --run lib/dmc/piece/push.test.ts components/simple/PieceParts.test.ts`

- [ ] **Step 3: Implement `pushThread`**

In OKLCH from each thread's `oklab`, with `dL`, `dC`, and `H = 2 * sqrt(C1 * C2) * sin(dh / 2)`:
- Movement `m` is `dL`, `-dL`, `dC`, `-dC`, or `H` signed toward 55° (warmer) or 250° (cooler).
- Drift is `sqrt(dL² + dC² + H² - m²)`.
- Keep candidates with `m >= 0.015` and `drift <= m`. The lowest `m + 2 * drift` wins; break ties by catalog order.
- When both chromas are at least 0.02, skip hue changes over 40°.
- Warmer and cooler return `null` when the starting chroma is under 0.02 or its hue is within 5° of the target, and skip candidates with chroma under 0.02.

- [ ] **Step 4: Wire it**

A push goes through `onChoose` with ΔE worked out against the sampled color (`rankDmcThreadsByDeltaE(rgb, [thread])`), so existing fit wording is right. "Back to closest" chooses `threads.primary`.

- [ ] **Step 5: Run and see them pass**, plus `npm run typecheck`.

- [ ] **Step 6: Commit** by path: `Push a thread match lighter, brighter, warmer and back`

---

### Task 8: Beside

**Files:**
- Modify: `lib/dmc/piece/nearby.ts` and its test, `components/simple/PieceParts.tsx` and its test, `piece.module.css`, `ThreadStudio.tsx`, `ThreadView.tsx`

**Interfaces:**
- Produces:
  - `neighborThreads(piece: Piece, at: { x: number; y: number }, size: { width: number; height: number }, exclude: string, count?: number): PieceThread[]` (count defaults to 4)
  - `Beside({ shown, neighbors, all, fabric, onSwap })`

- [ ] **Step 1: Write the failing tests**

- Orders threads by their nearest spot, lists each once, leaves out the shown one, and returns at most 4.
- Measures in picture pixels: on a 1000 × 2000 picture, a spot 0.2 across is nearer than one 0.15 down.
- `Beside` renders the shown thread first, touching each neighbor, with DMC numbers as text. The fabric swatch appears only when `fabric` is set. It renders nothing with no neighbors and no fabric.

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --run lib/dmc/piece/nearby.test.ts components/simple/PieceParts.test.ts`

- [ ] **Step 3: Implement**

Swatches are flat color, at least 44 px high. Tapping a neighbor opens a menu of the piece's other threads. The swap lasts until the next sample. `fabric` is `FABRIC_TARGET` when a fabric tap is set.

- [ ] **Step 4: Run and see them pass**, plus `npm run typecheck`.

- [ ] **Step 5: Commit** by path: `Show a thread beside its neighbors in the piece`

---

### Task 9: Used nearby

**Files:**
- Modify: `lib/dmc/piece/nearby.ts` and its test, `ThreadStudio.tsx`, `ThreadView.tsx` and its test

**Interfaces:**
- Produces: `recallChoice(piece: Piece, rgb: RGB, at: { x: number; y: number }, size: { width: number; height: number }, correct: (rgb: RGB) => RGB): { thread: PieceThread; spot: PieceSpot; deltaE00: number } | null`, plus `RECALL_DELTA_E = 12`, `RECALL_DISTANCE = 0.08`

- [ ] **Step 1: Write the failing tests**

- The same color 0.07 of the long side away is offered; at 0.09 it is not.
- A color more than 12 ΔE00 away at the same spot is not offered.
- Two choices for the same color: the one nearer the click wins. At equal color and distance, the newer wins.
- With a correction, stored hexes are corrected before comparing (pass a `correct` that swaps red and blue, and check that the result changes).
- `gives the same answer at 1597 × 2000 and 799 × 1000`.
- In `ThreadView.test.ts`: a recalled thread shows "Used nearby" with its label, in place of "Closest in this piece", and the shown thread is still the closest match.

- [ ] **Step 2: Run and see them fail**

Run: `npm test -- --run lib/dmc/piece/nearby.test.ts components/simple/ThreadView.test.ts`

- [ ] **Step 3: Implement**

`rgb` is already corrected. Rank by ΔE00, then distance, then newest `at`.

- [ ] **Step 4: Run and see them pass**, plus `npm run typecheck`.

- [ ] **Step 5: Commit** by path: `Offer an earlier thread choice for a similar color nearby`

---

### Task 10: Check it in a browser, and write it down

**Files:**
- Modify: `scripts/smoke-core-flow.mjs`, `CLAUDE.md`

- [ ] **Step 1: Add `pieceFlow` to the smoke script**, registered as `piece`, at 1440 × 900 and at 390 × 844 with touch. It uses a small PNG drawn in the script: a `#F2ECE7` ground, a `#161B13` block, a `#A34628` block and a `#2F6F9F` block. It asserts:
  1. Before correction, the black block does not match DMC 310. After both taps it does, and "Corrected" shows.
  2. Zooming in and clicking the same spot with Stitch gives the same sampled hex.
  3. On the red block, Darker then Cooler changes the number twice, and the sampled hex stays the same.
  4. "Use in this piece" with the label "hair" shows "This piece (1)".
  5. A second click on the red block shows "Used nearby" with the recorded number. The blue block does not.
  6. After a reload and reopening the file, the piece and correction are back.
  7. On the phone, the canvas box is identical before and after each sample and each push.
  8. Going to Paint shows the original red, `#A34628`.
  9. No page or console errors.

- [ ] **Step 2: Build and run it**

```bash
npm run build
COLORWIZARD_URL=http://localhost:3014 COLORWIZARD_FLOWS=piece,thread,sections node scripts/smoke-core-flow.mjs
```

Serve `out/` on port 3014 before the second command. The server must handle parallel requests and must not send `no-store` (Python's `http.server` drops files under load). Do not add a dependency for it.

Expected: "Core painting flow passed".

- [ ] **Step 3: Run everything CI runs**

Run: `npm run lint && npm run typecheck && npm test -- --run && npm run unreachable:check`
Expected: all pass.

- [ ] **Step 4: Check the remembering limits on two more pictures**

Use the demo picture and one other. In each, record one choice in a repeated color, then count clicks on the same feature that offer it, and clicks on a different feature with a similar color that wrongly do. Write both counts in CLAUDE.md. If more than 1 in 10 are wrong, stop and tell the owner; do not retune quietly.

- [ ] **Step 5: Add a "This piece" section to `CLAUDE.md`**: files, storage key, the rules and their numbers, backup version 2, what was checked, and what was not (real thread, real phones, Safari).

- [ ] **Step 6: Commit** both files: `Check This piece in a browser and document it`

## After the build

The owner's wife uses it for one evening on the current piece. Did she use the second answer and Push, and did anything slow her down? Her answer decides what changes next, before the flower-crown helper starts.
