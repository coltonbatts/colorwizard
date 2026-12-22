# Paint and Thread as two equal tools (web)

Approved by the owner on 2026-12-22 ("Make them equal").

**Why.** Paint and thread have become intertwined. A first-time visitor should see two clear tools, one for painters and one for stitchers, and then only what belongs to the one they chose. Nothing is removed.

## Design

- **Welcome:** keeps the wizard art and wordmark. Asks "What are you making?" with two equal choices: Paint (mix recipes and plan a painting) and Thread (match DMC floss and map a photo). Each leads to opening a picture or trying the demo in that tool. Library stays. A picture dropped or pasted on the welcome asks "Paint or Thread?" before it opens.
- **Paint:** color, recipe, Plan, Process, Canvas setup. The thread section becomes one quiet link, "Match this in thread →", carrying the picture and color.
- **Thread:** Match, Map, Browse, Tray, with the same kind of link back to Paint. Paint shortcuts do nothing here.
- **Switch:** "Paint / Thread" everywhere, phones included. `/` always shows the welcome; `/thread` still opens Thread.
- **Shared:** the open picture and one Library. Existing saved colors keep both recipe and thread.

**Non-goals:** the desktop app, color math, solver/plan/map algorithms, and accuracy wording (all untouched). No new dependency.

**Anti-goal:** anyone losing a feature or saved data because of the split.

## Approaches

1. **Two equal doors (chosen).** A stitcher knows at once they are in the right place. Costs one choice on the first screen.
2. Lead with Paint, Thread as a second door. Simpler first screen, but thread still feels like an add-on.
3. Two separate sites or codebases. Not worth it: the picture, canvas and library are shared, and `/thread` already exists.

## Left to the builder

Exact layout and styling within the current look, and how saving behaves when only one tool's result is on screen (it must never drop an attachment already saved).
