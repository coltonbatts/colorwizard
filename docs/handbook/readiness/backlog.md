# Launch backlog

[Readiness review](README.md) · [Visual filters](review.html) · [Coverage](coverage.md)

All entries open at 52209bf8. Ordered within each priority. See the review for gate and size definitions.

## CW-01

**P0 · Pilot · Studio · Reproduced · M**

### Stop false save confirmations

Reject writes to colorwizard-living-v1. Doctor reports Saved after a full dose. Reload shows an empty journal.

**Close when** — Show durable success only after persistence succeeds. On quota or blocked storage keep the entry recoverable, offer retry and export, then verify a fresh load. Cover materials and notes too.

[lib/store/storage.ts](../../../lib/store/storage.ts) · [app/doctor/page.tsx](../../../app/doctor/page.tsx) · [Screen](evidence/quota.jpg)

## CW-02

**P0 · Pilot · Studio · Reproduced · L** · After CW-01

### Prevent one tab from erasing another tab’s work

Open two Studio tabs. Add Red brush in A and Blue brush in B. Reload A. Only Blue survives.

**Close when** — Preserve both records across simultaneous edits. Resolve conflicting edits to one record explicitly. Repeat with notes, removal and saved trials.

[lib/store/useStudio.ts](../../../lib/store/useStudio.ts) · [Screen](evidence/overwrite.jpg)

## CW-03

**P0 · Pilot · Doctor · Reproduced · M**

### Keep examples out of measured history

Disable white, open the example, resample without changing anything, accept and record a full dose. Reopen Doctor. The ochre recommendation changed from 1 per 2 parts to 1 per 4.

**Close when** — Keep demo trials separate. Require an intentional sample or explicit confirmation of an unchanged measurement. Reopening a demo cannot alter real advice.

[app/doctor/Sampler.tsx](../../../app/doctor/Sampler.tsx) · [app/doctor/page.tsx](../../../app/doctor/page.tsx) · [Screen](evidence/example.jpg)

## CW-04

**P0 · Pilot · Doctor · Reproduced · M** · After CW-02

### Honor the active tubes across tabs

Leave Doctor open. Disable Titanium White in another Studio tab. Refocus Doctor. White remains in the recommendation until reload.

**Close when** — Refresh on storage changes and focus. Announce changes, stop stale speech and preserve the ingredients used for pending trials. Verify in both tab orders.

[lib/store/usePaletteStore.ts](../../../lib/store/usePaletteStore.ts) · [app/doctor/page.tsx](../../../app/doctor/page.tsx) · [Screen](evidence/doctor.jpg)

## CW-05

**P0 · Paid · Recovery · Source · XL** · After CW-01, CW-02

### Restore a complete studio on a clean device

**Implemented and verified locally** · [Desktop and browser inventories, restore checks and release limits](studio-backup.md)

The v2 library backup contains saved library and thread pieces. Studio, custom palettes and the separate workbench records are outside that payload. A successful library restore can leave a customer starting over.

**Close when** — Define a versioned inventory of every supported record and artwork dependency. Restore from empty, repeat import, resolve conflicts, reject corrupt files without partial writes, and open legacy backups. Verify counts and rendered work offline.

[lib/libraryBackup.ts](../../../lib/libraryBackup.ts) · [lib/store/useStudio.ts](../../../lib/store/useStudio.ts) · [lib/store/usePaletteStore.ts](../../../lib/store/usePaletteStore.ts) · [Screen](evidence/lost.jpg)

## CW-06

**P0 · Mac · Activation · Component · M**

### Preserve the key a buyer enters

**Input fix verified locally · Receipt check pending.** Run `npm run smoke:activation` for the React editing cases. An isolated macOS debug package rejected the invalid example and accepted the repository’s positive test fixture through native validation, storage, readback and gallery entry. Before closing the purchase check, paste a test key from the actual checkout receipt into a fresh packaged install and confirm activation. Keep credentials out of logs and screenshots.

In the real React form with synthetic input, pasting CW-1234-5678-90AB yielded CW-C123-4567-890A. Sequential entry also duplicated prefix characters. The placeholder is 17 characters and maxLength is 15.

**Close when** — Test full and bare paste, typing, delete, select-all and editing the middle. Preserve all payload characters and position. Verify purchase-issued test credentials on the packaged build.

[components/desktop/LicenseActivation.tsx](../../../components/desktop/LicenseActivation.tsx)

## CW-07

**P0 · Mac · Activation · Component · M** · After CW-06

### Recover from activation service failure

Reject the validation call. The error escapes and the input stays disabled at Validating. The screen has no visible recovery contact.

**Close when** — Restore controls on reject, timeout and failed local save. Show retry, lost-key recovery and support. Confirm one request per submit and successful retry after restart.

[components/desktop/LicenseActivation.tsx](../../../components/desktop/LicenseActivation.tsx)

## CW-08

**P0 · Paid · Offer · Decision · M**

### Specify exactly what $39 buys

The free local web build exposes Doctor and Studio. The desktop entry leads to the workbench. The licensed path to the advertised benefits is unproven.

**Close when** — Founder signs off one platform, edition matrix, system requirements, free boundary, exclusions, maintenance period and optional upgrades. A tester can locate every paid task from a fresh installation. No retroactive loss of access.

[docs/handbook/decisions.md](../../../docs/handbook/decisions.md) · [components/desktop/TauriAppShell.tsx](../../../components/desktop/TauriAppShell.tsx) · [Screen](evidence/menu.jpg)

## CW-09

**P0 · Paid · Fulfillment · Gate · XL** · After CW-08, CW-05

### Rehearse purchase through replacement and refund

No complete customer transaction was demonstrated. An activation form alone cannot deliver or recover a purchase.

**Close when** — Run a sandbox payment, failed payment, duplicate submission, receipt, delivery, reinstall, replacement device and refund within the 30-day window. Confirm access to existing work and prevent duplicate charges.

[docs/handbook/09-operations.md](../../../docs/handbook/09-operations.md)

## CW-10

**P0 · Paid · Offline · Gate · L** · After CW-08, CW-05

### Prove offline use and safe updates

Offline reload of the web Studio failed in Chrome. This says nothing about offline support in the proposed Pro edition. Native operation was not certified.

**Close when** — Document connectivity needed for first use. Disconnect, cold start, import, edit, save, export, quit, reopen, install maintenance update and decline a major upgrade. Verify old work and access each time.

[src-tauri/tauri.conf.json](../../../src-tauri/tauri.conf.json) · [components/desktop/TauriPersistence.tsx](../../../components/desktop/TauriPersistence.tsx)

## CW-11

**P0 · Mac · Distribution · Gate · L** · After CW-06, CW-07, CW-08, CW-10, CW-27

### Ship an identifiable, installable Mac edition

The README points to an older DMG. This audit built a separate debug app. Neither demonstrates distribution of the candidate edition.

**Close when** — Test a signed and notarized release on a different supported Mac without developer tooling. Verify version, download link, first launch, activation, project resume, missing-image recovery and rollback. Archive evidence.

[README.md](../../../README.md) · [docs/macos-release.md](../../../docs/macos-release.md)

## CW-12

**P0 · Paid · Support · Gate · M** · After CW-08

### Make the customer promise reachable

No support route was visible at activation. A response target and guarantee exist in the handbook only as commitments.

**Close when** — Show a monitored address and recovery instructions before activation, in app and on receipt. Rehearse a lost-key and refund request. Measure first reply within three business days. Publish what maintenance covers.

[docs/handbook/09-operations.md](../../../docs/handbook/09-operations.md)

## CW-13

**P0 · Claims · Paint · Gate · XL** · After CW-03, CW-04

### Demonstrate benefit against the painter’s normal method

A smaller computed color distance is not a dry-paint result. No physical comparison was observed.

**Close when** — Run E3 with separate control, usual correction and suggested correction. Meet 38/50 better than control, 30/50 better than usual and at most five worse than control, subject to stopping rules. Withhold performance claims pending results.

[docs/handbook/05-validation.md](../../../docs/handbook/05-validation.md) · [Screen](evidence/photopick.jpg)

## CW-14

**P1 · Pilot · Doctor · Reproduced · M** · After CW-01, CW-04

### Retain pending trials on a trip to Studio

Resample a real target. Leave the dose prompt open, go to Living Palette and return via Color Doctor. The prompt and earlier sample disappear.

**Close when** — Restore target, sample history, dose, original palette and pending decision or request confirmation before discarding. Skip and undo must remain intentional.

[app/doctor/page.tsx](../../../app/doctor/page.tsx) · [app/studio/page.tsx](../../../app/studio/page.tsx) · [Screen](evidence/return.jpg)

## CW-15

**P1 · Pilot · Journal · Source · S** · After CW-01, CW-02

### Protect against accidental deletion

Remove on a journal entry or material immediately filters the store without a visible undo. The current library backup cannot recover either.

**Close when** — Offer undo or confirm with the item name. Ensure keyboard and touch recovery. Delete one record, reload, and check that unrelated data remain.

[app/studio/page.tsx](../../../app/studio/page.tsx) · [Screen](evidence/example.jpg)

## CW-16

**P1 · Pilot · Journal · Source · L** · After CW-03, CW-14

### Make an earlier trial retrievable on another day

Automatic lookup requires identical starting hex and matching tube properties. Light drift can prevent a hit. Similar starting colors may represent different paint bases.

**Close when** — Explain exact recall and its limits. Run E4 against a notebook with ten painters and a changed-tube negative control. Aim for seven useful finds in 60 seconds. Never silently apply a near match.

[lib/paint/living.ts](../../../lib/paint/living.ts) · [app/studio/page.tsx](../../../app/studio/page.tsx) · [Screen](evidence/Mix.jpg)

## CW-17

**P1 · Pilot · Home · Observed · M**

### Make existing-mix correction discoverable

Doctor and Living Palette sit in the privacy line as 13px links about 16px tall. Both are below the first 320×640 view. The main doors start from a picture.

**Close when** — Test a visible action labeled Fix a paint mix with a comfortable touch area. Eight of ten new testers should find it, verify tubes and explain a dose unaided within five minutes. Preserve Paint and Thread entry.

[components/simple/SimpleApp.tsx](../../../components/simple/SimpleApp.tsx) · [Screen](evidence/small-home.jpg)

## CW-18

**P1 · Pilot · Navigation · Observed · M** · After CW-14

### Preserve the reference when customers move between tools

Paint opens Doctor in a separate tab with only the target. Doctor and Studio return via the wordmark. The original photo and session are not represented in that link.

**Close when** — Provide an understandable return route or tell users where their reference remains. Test same-tab, new-tab and phone Back behavior while preserving the original canvas and selection.

[components/simple/SimpleApp.tsx](../../../components/simple/SimpleApp.tsx) · [app/doctor/page.tsx](../../../app/doctor/page.tsx) · [Screen](evidence/demo.jpg)

## CW-19

**P1 · Pilot · Camera · Gate · L** · After CW-03

### Validate capture under actual studio conditions

Simulated denial allowed file fallback. A photo, gray point or hex can change the evidence quality. No real phone accuracy test ran.

**Close when** — Check permission denied, revoked, no camera, retake, glare, neutral point reset and low light on real iPhone and Android. Stop capture on exit. Make confidence and source apparent at confirmation.

[app/doctor/Sampler.tsx](../../../app/doctor/Sampler.tsx) · [Screen](evidence/blocked.jpg)

## CW-20

**P1 · Pilot · Accessibility · Reproduced · S**

### Keep arbitrary swatch labels readable

Doctor with mix FF0000 rendered dark text at 3.9 to 1. Workbench splash note measured 3.21 to 1 in axe.

**Close when** — Use guaranteed contrast for both controls and values. Sweep bright red, mid-gray, dark blue and near-white and verify normal text reaches 4.5 to 1. Retain text distinctions without color.

[app/doctor/page.tsx](../../../app/doctor/page.tsx) · [app/globals.css](../../../app/globals.css) · [Screen](evidence/contrast.jpg)

## CW-21

**P1 · Pilot · Accessibility · Reproduced · M**

### Repair skip links and keyboard sampling

The global skip link targets main-content, absent from Doctor, Studio and the 404 page. Photo sampling relies on a canvas click.

**Close when** — Move focus to main from the skip link on every route. Complete a sample without a pointer, announce results and restore focus after dialog close. Test with keyboard and VoiceOver.

[app/layout.tsx](../../../app/layout.tsx) · [app/doctor/Sampler.tsx](../../../app/doctor/Sampler.tsx) · [Screen](evidence/sampler.jpg)

## CW-22

**P1 · Pilot · Paint · Observed · M** · After CW-04

### Explain which palette drives each result

After disabling white in Studio, the Terracotta Workbench demo still uses it beside My studio Active. The demo forces the default palette. Paint Library can separately override a selected palette.

**Close when** — Label demo palette and recipe source at the result. On real photos verify the selected tubes or explicit catalog override. Reconcile six versus seven defaults and distinguish the 29-entry catalog.

[components/workbench/CoreWorkbench.tsx](../../../components/workbench/CoreWorkbench.tsx) · [components/workbench/SampleInspector.tsx](../../../components/workbench/SampleInspector.tsx) · [Screen](evidence/shared.jpg)

## CW-23

**P1 · Pilot · Studio · Source · L** · After CW-02

### Separate tube identity from its appearance

A custom tube ID derives from name and hex. Same-name tubes with equal swatches and different strengths can collide. Brand details live in notes.

**Close when** — Enter two such tubes with different brands or strengths. Require a clear duplicate decision or separate stable identities. Preserve historical trial properties through edits.

[lib/paint/palettePigments.ts](../../../lib/paint/palettePigments.ts) · [app/studio/page.tsx](../../../app/studio/page.tsx) · [Screen](evidence/add.jpg)

## CW-24

**P1 · Claims · Studio · Source · M**

### Keep extra-tube advice proportional to the evidence

Coverage uses up to six common bins, one representative pixel per bin and five pair ratios. A tiny accent and dominant background can count equally.

**Close when** — Show the sampled colors and limitations. Repeat after crop and lighting changes. Distinguish inactive from unowned and avoid implying a purchase is necessary. Maintain non-mutating preview.

[lib/paint/living.ts](../../../lib/paint/living.ts) · [app/studio/Reference.tsx](../../../app/studio/Reference.tsx) · [Screen](evidence/What.jpg)

## CW-25

**P1 · Pilot · Paint · Observed · M** · After CW-03

### Make dose and confidence language consistent

Doctor reports OKLab progress. Paint and Workbench show other model-fit labels. A percentage looks precise even for an uncalibrated camera.

**Close when** — Label computed versus observed change and state what is being compared. Test tiny parts, half and full dose, no helpful addition and close match. Spoken and printed advice must agree.

[lib/paint/doctor.ts](../../../lib/paint/doctor.ts) · [components/simple/ColorReadout.tsx](../../../components/simple/ColorReadout.tsx) · [Screen](evidence/doctor.jpg)

## CW-26

**P1 · Paid · Workbench · Observed · M** · After CW-05

### Distinguish Library, deck, journal, project and palette

A saved swatch, a saved card and a recorded trial live in different locations. A customer can see an empty deck after saving a sample.

**Close when** — Show the exact destination and a direct retrieval action. Give five testers the task of recovering each object after restart. Verify export describes every included and omitted category.

[components/ColorDeckPanel.tsx](../../../components/ColorDeckPanel.tsx) · [lib/libraryBackup.ts](../../../lib/libraryBackup.ts) · [Screen](evidence/Saved.jpg)

## CW-27

**P1 · Mac · Projects · Component · M** · After CW-08

### Make project failure states actionable

A rejected reference-open callback surfaced Error: Fixture offline. Settings remained open on Escape in the component test. Native deletion and recovery were not exercised.

**Close when** — Provide actionable error text, safe retry, Escape and focus return. Exercise create, open, resume, delete cancel, missing file, database unavailable and continue-without-saving on the packaged build.

[components/desktop/ProjectGallery.tsx](../../../components/desktop/ProjectGallery.tsx) · [components/desktop/TauriAppShell.tsx](../../../components/desktop/TauriAppShell.tsx)

## CW-28

**P1 · Paid · Thread · Gate · L** · After CW-05

### Protect a complete embroidery project

Map, Tray, owned status, piece overrides and a library backup are separate customer concepts. The backup boundary is easy to overestimate.

**Close when** — Create a piece, lock and substitute a color, add a tray note, save a pull, record ownership and migrate. Compare every item, include explicit exclusions, and retest the next day with three embroiderers.

[components/simple/ThreadStudio.tsx](../../../components/simple/ThreadStudio.tsx) · [lib/libraryBackup.ts](../../../lib/libraryBackup.ts) · [Screen](evidence/sent.jpg)

## CW-29

**P1 · Paid · Print · Gate · M**

### Validate actual output beyond browser generation

Letter and A4 files rendered and print handlers fired. No physical sheet or Procreate import was inspected.

**Close when** — Print a known span at 100% on Letter and A4. Check labels, mirrored outlines, no clipping, and actual dimensions. Import the swatches archive into Procreate and compare pile order and count.

[components/simple/PlanPanel.tsx](../../../components/simple/PlanPanel.tsx) · [components/simple/ThreadMapPanel.tsx](../../../components/simple/ThreadMapPanel.tsx) · [Screen](evidence/plan.jpg)

## CW-30

**P1 · Paid · Release · Source · M**

### Make release tests reproducible on a clean machine

The canvas runner assumes a personal Downloads fixture and Chrome tooling expected a missing bundled browser. Generated Remotion files affected the prior local typecheck.

**Close when** — Use a licensed or synthetic deterministic fixture, document browser installation, isolate generated output and run clean CI plus a populated developer checkout. Do not suppress app errors.

[scripts/smoke-canvas-setup.mjs](../../../scripts/smoke-canvas-setup.mjs) · [tsconfig.test.json](../../../tsconfig.test.json)

## CW-31

**P1 · Paid · Privacy · Gate · L** · After CW-08

### Verify local-first claims and usage rights

The product promises local processing. Color values appear in deep links. The full production request surface and redistribution rights were not certified.

**Close when** — Inventory outbound requests, URL logs, image metadata, speech handling and local files using synthetic data. Publish accurate retention and deletion instructions. Document rights for demo artwork, fonts and catalog data.

[app/layout.tsx](../../../app/layout.tsx) · [docs/handbook/09-operations.md](../../../docs/handbook/09-operations.md)

## CW-32

**P1 · Paid · Devices · Gate · L** · After CW-08

### Complete the real-device matrix

Chrome width checks do not establish mobile Safari behavior, camera controls, large file memory use or touch ergonomics.

**Close when** — Test small iPhone, Android, tablet and supported desktop with large rotated photos, permission denial, interrupted saves, orientation change and 200% zoom. Record device failures and supported limits.

[components/simple/SimpleCanvas.tsx](../../../components/simple/SimpleCanvas.tsx) · [app/doctor/Sampler.tsx](../../../app/doctor/Sampler.tsx) · [Screen](evidence/small-studio.jpg)

## CW-33

**P2 · Polish · Design · Observed · M** · After CW-17

### Make the three visual systems feel related

Blackletter and textured paper give way to a green editorial studio and a separate Workbench interface. The same brand link has different behavior.

**Close when** — Align shared navigation, action hierarchy, status colors and terminology. Retain the distinctive artwork. Ask five users whether they changed products.

[docs/design-canon.md](../../../docs/design-canon.md) · [Screen](evidence/welcome.jpg)

## CW-34

**P2 · Polish · Studio · Observed · S** · After CW-16

### Give empty tabs a useful first action

Materials is an inventory form. Journal, reference analysis and tubes each start separately. Materials do not alter a recipe.

**Close when** — Explain what recording a material does. Give one next action per empty state. If returning painters never consult Materials, simplify its prominence.

[app/studio/page.tsx](../../../app/studio/page.tsx) · [Screen](evidence/Materials.jpg)

## CW-35

**P2 · Polish · Process · Observed · S**

### Describe where the painting lesson ends

The four views stop at underpainting. A future-stage message can suggest the rest of the paid lesson is missing.

**Close when** — State the four-step scope before entry. End on an actionable next move back to Plan or the original. Do not promise unfinished stages.

[components/simple/ProcessPanel.tsx](../../../components/simple/ProcessPanel.tsx) · [Screen](evidence/Underpainting.jpg)

## CW-36

**P2 · Polish · Navigation · Reproduced · S**

### Make tabs and recovery pages identifiable

Doctor, Studio and the exported 404 document all use the title ColorWizard. The local static server serves its own missing-path page.

**Close when** — Give each document a unique title. Confirm production deep links, refresh, missing paths and Return work at the actual host. Distinguish server configuration from app behavior.

[app/layout.tsx](../../../app/layout.tsx) · [app/not-found.tsx](../../../app/not-found.tsx) · [Screen](evidence/404.jpg)

## CW-37

**P2 · Polish · Thread · Observed · S** · After CW-28

### Clarify map, pull and tray transitions

Save to Tray changes the view. A painter looking to print next has to find Map again. Color and monochrome controls share a dense panel.

**Close when** — Confirm destination and count, offer return to map, and preserve selected locks and view on return. Verify with five embroidery testers.

[components/simple/ThreadMapPanel.tsx](../../../components/simple/ThreadMapPanel.tsx) · [Screen](evidence/mono.jpg)

## CW-38

**P2 · Polish · Workbench · Observed · M** · After CW-29

### Explain screen calibration and physical sizing

Canvas size, screen calibration, overlay scale and canvas transfer settings appear in different tools.

**Close when** — Explain which affects rulers, print size or just preview. Verify switching units and returning to the same project retains intended settings.

[components/CalibrationModal.tsx](../../../components/CalibrationModal.tsx) · [components/CanvasSettingsModal.tsx](../../../components/CanvasSettingsModal.tsx) · [Screen](evidence/Calibrationpanel.jpg)
