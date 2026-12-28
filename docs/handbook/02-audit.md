# 02 · Repository, product and evidence audit
[Handbook](README.md) / Verified local snapshot · December 27, 2026

## What was inspected

Base `809d7c4e684dea6330339c55b31031a19570d854` on main. Inventory covered all 785 tracked files by path. Targeted reading covered the main web and desktop entry points, paint algorithms, palette storage, library recovery, release, marketing and product documents. This was a risk-based review, not line-by-line certification. The main inventory included 287 lib files, 157 components, 88 docs, 78 creative files and 28 Tauri files.

**Important boundary** The tested working tree also contained modified SimpleApp and tsconfig files and untracked Doctor, Studio, their algorithms, tests and store. A fresh checkout of the base cannot reproduce those features. This handbook commit deliberately excludes them. Preserve the local work and review it separately before sharing a pilot build. An untracked nested checkout and local instructions backup were excluded. The project mirror flagged three unsynced sources. A connected Drive title search yielded no ColorWizard results. No production analytics, payment ledger, participant interviews or private agreements were verified.

## Findings ranked by consequence

| Priority | Verified evidence | Consequence and next check |
|---|---|---|
| P0 before paid use | [Backup v2](../../lib/libraryBackup.ts) serializes library and pieces. Palette state is separate in [usePaletteStore](../../lib/store/usePaletteStore.ts). Local useStudio adds another store. | A backup can succeed while losing the core premium record. Restore a populated fixture to a clean profile before promising portability. |
| P0 before public claims | [Trust roadmap](../paint-mixing-trust-roadmap.md) describes estimated reflectance. The [benchmark](../paint-accuracy-audit.md) measures solver behavior against computed targets. | A solver win cannot establish that a real pile improves. Run the paired protocol. |
| P0 before accepting money | [Web PRD](../PRD.md), [desktop PRD](../prd-colorwizard-pro.md), [marketing](../marketing/COLORWIZARD_POSITIONING.md) and [test checkout](../payments-qa.md) describe incompatible offers. [Tier hook](../../hooks/useUserTier.ts) uses runtime identity. [Activation](../../components/desktop/LicenseActivation.tsx) is separate. | Audit actual receipts and obligations. Test purchase, activation, refund, reinstall and offline recovery before any offer. |
| P1 before repeat-use claims | Local lib/paint/living.ts requires identical starting hex ignoring case and matching tube IDs, hexes and strengths. Latest matching recipe wins. | New lighting may defeat recall. Equal screen colors from different physical bases can behave differently. Compare automatic retrieval and manual journal lookup on day two. |
| P1 before scale | [Storage](../../lib/store/storage.ts) can fall back to memory. Local journal trials lack structured timestamps, base pigment composition and light conditions. | A saved label cannot establish durable storage or a weekly cohort. Check reload after simulated write failure and use external field sheets. |
| P1 before broad beta | The local custom tube ID derives from name and hex in [palettePigments](../../lib/paint/palettePigments.ts). Notes are separately keyed. | Same name and swatch can mask a different brand or strength. Test duplicates and conflicting imports. |
| P1 before recommending purchases | Local Studio samples 96×96, selects first pixels from six frequent RGB bins and compares five two-tube ratios. Each bin gets equal weight. | A small accent or arbitrary boundary can swing rankings. Ask which colors matter. Label suggestions as choices among inactive tubes, never savings predictions. |
| P2 maintainability | [Traditional path](../../lib/colorMixer.ts), [paint solver](../../lib/paint/solveRecipe.ts), local Doctor and reference coverage solve different problems. | Use named fixtures and explain diverging recommendations. Do not merge algorithms solely for consistency. |

## Experience walkthrough and reproduction

| Surface | Observed strength | Failure worth testing |
|---|---|---|
| Welcome, Paint and Simple | Immediate demo and image-first doors. [Public home](https://colorwizard.app/) also describes paint and thread. | Small text links compete with primary actions. Ask a painter to fix an existing mix with no directions. |
| Doctor, local | A smaller dose, spoken instruction, separate predicted and measured swatches | Demo values can enter a real trial. The 0.025 OKLab cutoff is a product heuristic. Ask what “closer” means before revealing the metric. |
| Living Palette, local | Shared active paints, non-mutating extra-tube preview | Default paints need not be owned. A paint selected in another open tab may be stale. Test reload, replacement, and a two-tube set. |
| Journal, local | Half and full doses, negative results and notes | Resampling again or leaving before confirmation can discard a pending trial. Materials are records and do not modify predictions. |
| Thread and pieces | [Thread workflow](../superpowers/specs/2026-12-22-this-piece-design.md) supports continuity. | Preserve substitutions, note fields and piece backups. [Engineering notes](../../AGENTS.md) describe photo-derived floss estimates. |
| Workbench and Mac | Shared static export, separate runtime entry and local license UI | [Release prep](../macos-release.md) flags unfinished notarization. Verify actual signed distribution independently. |
| Creative and motion | [Creative readiness](../creative-engine/07-product-readiness.md) separates digital and physical checks. | Keep separate from the painter pilot. Marketing assets and creative experiments are not evidence of customer demand. |

## Technical checks

- Vitest full configured run, 121 files and 1,373 passing tests. Includes local prototypes. Paint manifest validated 29 paints in one file. This differs from Studio's nine built-in options and seven initial active tubes. Unreachable check matched its 27-file baseline. Lint reported an unused ProjectContextValue in TauriAppShell.
- **Type check failed locally.** Seven module resolution errors under ignored output/shotcraft-test. [Test config](../../tsconfig.test.json) replaces the application exclusion list. Reproduce in a clean worktree and separately with generated output. Isolate tooling in the next authorized maintenance task. [CI](../../.github/workflows/ci.yml) targets Node 20. Local Node 26.8.2. No claim about remote CI.
- The previous local production build exported the six application routes. In this audit a fresh Chrome profile loaded the local export, saved a synthetic custom tube, changed active paints, reloaded, recorded a half-dose trial, reopened the journal, previewed and activated an extra tube, and added a material. Studio width was 375 at a 375px viewport. Synthetic inputs do not prove usability.
- Accessibility remains unverified. Run keyboard-only and screen-reader navigation, camera-denial fallback, 200% zoom, text contrast across arbitrary swatches, non-color state cues and 320px overflow checks. Verify real iPhone Safari separately. No native distribution, physical results, checkout or full privacy review was certified.

## Document triage

Use [architecture](../../ARCHITECTURE.md), engineering notes and current source together. Retain the [design canon](../design-canon.md), [process record](../painting-process.md) and [rollback plan](../ROLLBACK_PLAN.md) as references. Treat historical Stripe, email, waitlist and PostHog guides as dated plans. The [weekly template](../marketing/COLORWIZARD_WEEKLY_DASHBOARD_TEMPLATE.md) is not live reporting. The [backlog](../BACKLOG.md) is too narrow for portfolio decisions. Use the ranked work in chapter 6. Keep historical files intact.

## Pilot identity and browser results

The [local file manifest](prototype.sha256) fingerprints the 13 changed or untracked prototype files against the base revision. From the repository root, run `shasum -a 256 -c docs/handbook/prototype.sha256` to check local identity. It does not contain the files or make them recoverable. Retain the checkout until the prototype has its own reviewed revision.

The [core browser suite](../../scripts/smoke-core-flow.mjs) first failed to launch because the bundled Playwright browser was absent. A streamed test-runner copy selected installed Chrome instead. All 39 recorded results passed against the local export, including storage, backup, thread, painting and workbench checks. No source was changed for the runner. This verifies the current tested paths only. In particular, the passing library backup test does not cover Living Palette.

## Historical adoption signal

The [original roadmap](../ColorWizard_Roadmap.docx) records one regular embroidery user and limited testing beyond that person. It proposes a free beta and 10–20 founder hours a week. The [beta checklist](../Beta_Launch_Checklist.docx) describes preparation. Neither establishes today's user population or time commitment. Preserve the first signal by testing a separate thread cohort before committing to a painter-only market.
