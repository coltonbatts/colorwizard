# This piece: a thread palette that follows the stitcher's choices (web)

Status: **approved by the owner on 2026-12-22.** Nothing is built yet.

## Why

The main thread user stitches from a picture, one small section at a time. She zooms in, clicks, reads a DMC number and starts sewing. She can get any DMC thread, so the closest match is only her starting point. She changes colors on purpose: on the current piece, the picture's orange-red hair flowers are crimson and the face shadows are a brighter teal.

Today the app forgets each click. It can't show what she already chose, help her move away from the picture on purpose, or show a new thread beside the ones around it.

**Success:** she clicks, sees the closest thread *and* the thread she has already been using there, decides quickly, and the finished piece has a full record of what went where.

## Goals

1. Remember each thread choice for a picture, with the spot it was made for.
2. Answer every click twice: closest in the DMC catalog, and closest in this piece.
3. Let her push a match brighter, grayer, warmer, cooler, lighter or darker, and land on a real DMC number.
4. Show a thread beside its neighbors in the piece before she stitches it.
5. Offer an earlier choice again when she clicks a similar color nearby.
6. Start from a trustworthy color: read an area about the size of a stitch, and correct a picture's color cast.

## Non-goals

- The flower-crown helper, stitch direction, hoop photos and design preflight. Each gets its own design.
- Thread Map. It doesn't use the piece's palette or the cast correction yet, so its numbers can differ from Match on a corrected picture. The Map tab says so when a correction is on.
- The desktop app, paint tools, DMC catalog data, matching math (CIEDE2000) and existing accuracy wording.
- Inventory. "My box" stays as it is.

## Anti-goals

- Making her choice look like a mistake. Her thread is never labeled wrong or given a warning color.
- Adding steps to click, read, sew. Everything here is optional.
- Losing or silently changing a recorded choice.

## What she sees

In Thread > Match, on desktop and phone:

```
 [picture spot] [thread]          Brush: Fine · Stitch · Patch

 CLOSEST MATCH       DMC 720  Orange Spice Dark
 USED NEARBY         DMC 304  Red Medium · hair flowers

 Push   Lighter  Darker  Brighter  Grayer  Warmer  Cooler

 Beside   [304] | [310] [teal] [fabric]

 [ Use in this piece ]            Add to tray · Copy

 This piece (14)  ■ ■ ■ ■ ■ ■ ■ ...                See all
```

The thread numbers above are only examples.

### Two answers

- **Closest match** is today's result, unchanged.
- The second line is **Used nearby** when an earlier choice applies (see "Remembering a change"). Otherwise it is **Closest in this piece**. It is hidden until the piece has a thread, or when both answers are the same thread.
- Tapping either one makes it the shown thread. The app never switches her to the second answer by itself.
- Existing fit wording is used for both. For a remembered choice the app says "Your choice for this color" instead of rating it against the picture.

### Push

- Six buttons move from the **shown thread** to the next DMC thread in that direction. Repeated taps keep going. "Back to closest" returns to the start.
- The picture's color stays pinned beside the thread, so she can see how far she has moved.
- A direction with no suitable thread is disabled.
- Warmer means toward orange and cooler means toward blue, as in the app's color descriptions. Both are disabled on near-neutral threads, where the result is unpredictable.
- One tap changes hue by at most 40 degrees, so "cooler" on a gray-green can't jump to purple.

### Beside

- Shows the thread next to up to four threads from this piece, chosen by the nearest recorded spots, plus the fabric color if set.
- Large, flat swatches that touch each other. Tapping a neighbor swaps it for another thread from the piece.
- It shows screen colors only. The existing thread basis note stays on the card.

### Use in this piece

- One tap records the shown thread, the picture color, the spot and the time. A short label is optional, with earlier labels offered as chips.
- It needs a clicked spot. For a typed or saved color the button is off, and Add to tray still works.
- Undo appears straight after.
- Recording the same thread again adds a spot to it, not a second thread.

### This piece

- A strip of the threads used so far. "See all" opens the list: number, name, labels and number of spots. Threads are ordered light to dark, or grouped by label.
- From the list she can edit a label, remove a spot, remove a thread (with undo), copy the list as text, or show a thread's spots on the picture.

### Correct the colors

- An optional "Correct colors" step: tap **bare fabric or paper**, then, if there is one, **something black**. The fabric tap is compared with DMC White, and the black tap with DMC 310.
- It changes the color used for thread matching. The picture itself never changes. The card shows "Corrected" and can switch back to the original color.
- A tap that can't work is refused with a reason, for example when "black" is lighter than the fabric.
- Either tap can be redone or cleared. Recorded choices keep their threads and spots; their picture colors are worked out again from the original values.

### Brush

- **Fine** is today's behavior. **Stitch** is the new default in Thread. **Patch** averages a larger area.
- The loupe outlines the area being read. The size is fixed in picture pixels, so zooming in no longer changes the answer.
- Paint keeps its current sampling.

## Rules

**Brush size.** A circle, averaged in linear light. Stitch radius is the picture's long side divided by 400, at least 1 px. Patch is twice that.

**Correction.** Each channel is scaled in linear light so the tapped fabric lands on DMC White and the tapped black on DMC 310. The fabric tap comes first and works alone, as a plain scale. The black tap needs it, and adds an offset. Clearing the fabric tap clears both. Results are clamped to the screen's range.

**Push.** Work in OKLCH from the shown thread. A candidate must move in the asked direction by at least 0.015 and drift in other ways by no more than that movement. The winner has the smallest movement plus twice its drift.

**Remembering a change.** An earlier choice is offered when both are true:
- its picture color is within 12 ΔE00 of the clicked color; and
- its spot is within 8% of the picture's long side.

If several qualify, the nearest color wins, then the nearest spot, then the newest.

## Saving

- One piece per picture, under a new key, `colorwizard-pieces-v1`. Each entry holds the picture's fingerprint and name, correction taps, and threads with their labels and spots. The picture itself isn't saved.
- Spots are stored relative to the picture's size. Original sampled colors are stored, so changing the correction loses nothing.
- Reopening the same file brings the piece back. If the picture was exported again, its fingerprint changes, so an empty piece offers "Continue a saved piece". This copies the chosen piece to the new picture and keeps the original.
- If the browser can't fingerprint a file, the piece works until the page closes and says it won't be saved.
- Unreadable saved data is never overwritten. Saving is turned off and the app says why, as the library does.
- **Backup:** library backups include pieces, which raises the backup format to version 2. Version 1 files still restore. Restoring merges and never deletes: pieces match by picture, and spots from both copies are kept, with identical spots stored once. Your current correction and labels win over the file's.
- Data stays in one browser. Moving between phone and computer takes a backup file.

## Approaches

1. **A separate record for each picture (chosen).** Holds spots, labels and repeated colors properly, and leaves the library alone. It costs a new store and a backup change.
2. **Build on the Tray.** Less to build, but the library keeps one entry per picture color. It can't hold the same red as crimson in the hair and orange on the shoulder.
3. **Build on Thread Map swaps.** The map already lets her swap a thread, but it changes that thread everywhere, needs a whole-picture map first, and loses swaps on reload.

The owner approved approach 1 with this document on 2026-12-22.

## Evidence, and its limits

Measured on 2026-12-22 on the current reference (1597 x 2000), using the app's catalog and color math. All results below use the corrected colors unless they say otherwise.

- **Brush.** Clicks 3 px apart changed the DMC number this often:

  | Spot | One pixel | Stitch brush |
  |---|---|---|
  | Forehead | 20% | 0% |
  | Chin | 72% | 60% |
  | Leaves | 76% | 52% |
  | Bull's fur | 56% | 16% |
  | Red flower | 88% | 40% |

  Busy areas still vary a lot, which is why the second answer matters.
- **Correction.** The hair's closest thread went from 934 Avocado Green Black to 310. The hair was the black tap, so that is expected. The better sign is the bull's fur, which wasn't tapped: it went from 934 to 3799, with 310 close behind.
- **Remembering.** After one recorded hair flower, 72% of other red clicks in the hair flowers were recognized. None of the red clicks near the bull or on the shoulder were. At 12% distance, 38% of the bull's reds were wrongly included, so 8% matters.
- **Push.** 92% of all thread and direction pairs had a result, before adding the hue limit and the near-neutral rule. Some of those results were poor, which is why both rules exist.

These numbers come from **one picture**, and the limits were chosen on it. Check them on at least two more pictures before release. Nothing here was tested with real thread.

## Checks

- Unit tests for the brush, correction, push, remembering, saving, damaged data and backup merging, including version 1 backups.
- Push: the result always moves the asked way, never repeats the same thread, and stays within the hue limit, across all 488 threads.
- Zooming doesn't change the color read at a spot.
- Browser check at desktop and phone sizes: open, correct, click, push, use, reload, and find the choice again.
- The phone card keeps one height, so the picture doesn't move between clicks. "Beside" and "See all" may scroll inside it.
- Paint results are unchanged.
- **The real test:** she uses it for one evening on this piece. Did she use the second answer and Push, and did anything slow her down?

## Order of work

It starts after the Paint/Thread split lands, in its own worktree. Each step is useful alone.

1. Brush and color correction.
2. This piece: record, second answer, list, saving and backup.
3. Push and Beside.
4. Used nearby.

## Left to the builder

Layout and styling within the current look, how labels are entered on a phone, and file structure. The new on-screen wording in this document is a proposal and is approved with it. Any later change to accuracy wording needs the owner's OK.
