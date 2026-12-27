# Turn the picture like a hoop (web)

Status: built from a written brief on 2026-12-26. The owner asked for the feature ("a wheel that went around that she could turn, or some kind of cool, intuitive way") and left the interaction to us. **He has not reviewed the details below.**

## Why

The main thread user stitches in a round hoop, section by section, with the phone in one hand beside it. She works from whichever side suits the section, so she wants the picture to face the way she is working, upside down included. Her existing canvas gestures must not change.

## What she gets

- **Turn**, a button with the zoom controls. It shows and hides a hoop-shaped ring over the stage. The ring's clasp marks the picture's top.
- Dragging the ring turns the picture 1:1 with the finger around the middle of the stage. Only the change in finger angle counts, so grabbing never makes it jump.
- Released within 4° of 0, 90, 180 or 270°, it settles there. Any other angle stays exactly as left.
- While the picture is turned, a button beside Turn shows the angle, live, and puts the picture upright with one tap. It stays there when the ring is hidden, so the canvas always says that it is turned.
- The angle lasts while the picture is open, in every tool and view. A new picture starts upright. Fit changes zoom and position, never the angle.

## Decisions

- **A pinch never turns the picture**, ring open or not. A two-finger twist was optional in the brief; it is left out because an accidental twist while zooming is the main risk.
- **One hand on the picture at a time.** While the ring is held, a new touch on the canvas is ignored, and the ring can't be grabbed in the middle of a canvas gesture.
- **At Fit, the picture is refitted at each angle**, so it grows and shrinks a little as it turns and is always whole.
- **Zoomed in, the scale doesn't change while turning.** If the new angle has room for a bigger whole picture than what is on screen, letting go glides to Fit.
- The percentage stays "relative to Fit", so the same scale can read differently at another angle.
- The ring is paper and ink, not wood brown: a colored ring around the picture would bias how its colors look.
- Numbers and letters drawn on the picture (map badges, grid labels, landmarks) stay upright on screen. The hatching for colors that are off keeps its screen direction.
- The mini-navigator stays upright and shows the visible area as a turned rectangle.
- Phones: Turn sits above the zoom buttons. On stages under 300 px high it is an icon in the top-left corner, clear of the map buttons.
- Keyboard: the ring is a slider. Arrows 5°, with Shift 45°, Home for upright. No new global shortcut.

## How it works

`lib/pictureView/camera.ts` holds all the view math, pure. A camera is `{x, y, scale, angle}`, where x and y are the stage position of the picture's top-left corner, so moving and zooming about a point are the same arithmetic at every angle. `SimpleCanvas` turns the drawing context around that corner and then draws the same upright rectangles as before; at 0° it doesn't touch the context.

Rotation is view state inside `SimpleCanvas`. Nothing is stored, and pixels, samples, spots, plans, maps, prints, exports and backups don't know about it.
