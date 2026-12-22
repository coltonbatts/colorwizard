# Paint and Thread separation: implementation plan

**Goal:** Two equal tools on the web home, each showing only its own work.
**Spec:** `docs/superpowers/specs/2026-12-22-paint-thread-separation-design.md`
**Architecture:** One `SimpleApp`, as today. `AppSection` becomes `'paint' | 'thread'`; a `home` flag decides whether the welcome shows. The stored phone view is dropped because the welcome now asks.

**Constraints:** web only; no solver, plan, map or DMC data changes; caveat wording verbatim; no dependency; saving in one tool never drops the other's attachment.

**Review focus**
1. File dropped on the welcome with no tool chosen: ask, don't guess.
2. Chooser cancelled after picking a door, then a drop: the old door must not leak.
3. Unreadable picture from a door: stay on the welcome with the error.
4. Color saved earlier with paint and thread, updated in one tool: the other attachment survives.
5. P in Thread: nothing happens.

## Tasks
- [x] 1. `WelcomeDoors.tsx` + test: `{ incoming: Incoming | null, opening, onOpen(section), onDemo(section), onPlace(section), onCancel }`. Two regions named Paint and Thread with equal actions; with `incoming`, one "Open in …"/"Use in …" action each plus Cancel.
- [x] 2. `useThreadStudioState`: rename section, remove `loadSection`/`storeSection`/`PHONE_VIEW_KEY`.
- [x] 3. `SimpleApp`: `home`, `incoming`, per-door file choice, P guard, "Paint / Thread" switch, empty Paint workspace.
- [x] 4. `ColorReadout`: drop thread lookup, chip and section; add `onMatchThread`. `ThreadStudio`/`ThreadView` host: add "Mix this in paint →".
- [x] 5. Smoke scripts: new doors, separate saves, a `sectionsFlow` covering the review focus.
- [x] 6. Typecheck, lint, tests, reachability, static build, smoke; docs and handoff.
