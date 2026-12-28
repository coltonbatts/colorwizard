# Screen and workflow evidence
[Review](README.md) · [Backlog](backlog.md)

## Method and limits

Tested the local production web export from the application code at handbook revision 52209bf8. Used disposable Chrome profiles, synthetic records, uploaded color blocks and the bundled reference. Inspected 1366×850 desktop and 320×640 narrow layouts, with additional 1280, 1440 and 390px tests. The earlier 39-result core browser run on the same application sources provides supplementary 768px, storage, backup and piece coverage. Synthetic tests do not establish customer satisfaction.

A clean Git archive used the existing installed dependencies. The clean type check, desktop Next export and isolated Tauri debug build completed. The original developer checkout still has the previously documented generated-output concern. All 17 Rust library tests passed. Computer Use declined access to the packaged Mac app. Separate browser component tests used the actual gallery and activation React code with in-memory fixtures and simulated error responses. No real key, transaction, customer artwork, licensed project session or release signing was used.

## Route-by-route review

| Surface | Actions and observations | Remaining work |
|---|---|---|
| Welcome and /simple | Opened both. Saw two demo doors, picture import, wizard swatch, DMC browse, library and two low-emphasis text links. On 320px, new tools sit below the first view. | CW-17, 33. Test intent-based discovery before moving controls. |
| Paint | Demo, file upload, invalid hex feedback, valid #C53 expanded to #CC5533, target link carried CC5533 into Doctor. Earlier core tests cover paste, color saving, collections, turn, upload errors and recovery. | CW-18, 22, 25. Confirm original reference survives tab switching on mobile. |
| Value, Process and Plan | Checked Value, all four stages, transfer grid, zoom/pan, default eight and custom five piles. Card print invoked. Downloaded an archive containing Swatches.json. | CW-29, 35. Physical output and Procreate import remain open. |
| Canvas setup | Ran canvas suite with a synthetic 2460px square dark-band fixture instead of the missing private source. Locked crop, restored 17 landmarks, two spans, seven trials, accepted and cleared measurements, changed paints and printed packets. Phone touch placement passed. | CW-29, 30, 38. No real printer or measurement verified. |
| Doctor | Demo, target link, direct hex, photo fallback after simulated permission denial, full dose, close match, unchanged entry and handoff. Prior half-dose run confirms journal reopening. | CW-01, 03, 04, 14, 19–21, 25. Actual camera, speech quality, gray-card accuracy and physical results remain open. |
| Living Palette | Active/default and custom paint changes, extended name at 320px, Materials, populated and empty journal, two-tab writes, disabled tube, and saved-trial recall. Prior active palette comparison included preview and activation. | CW-02, 05, 15–16, 23–24, 34. Brand collisions and restoration need dedicated tests. |
| Thread Studio and /thread | Standalone browse, reference match, shades, tray entry, color map, monochrome, step count, lock, swap panel, undo/redo, save to tray and print invocations for map and outline. Save to Tray moved to Tray. Reselecting Map exposed print actions again. | CW-28, 29, 37. Preserve reference state after a real substitution. Verify printed transfer. |
| Thread pieces and library | Earlier suite exercised piece zoom, beside mode, turn, backup, restore and storage boundaries. The new review inspected backup scope separately. | Reopen a real project on a second device with ownership, tray and notes checked independently. |
| Workbench | Terracotta demo, recipe, Saved Colors, reference overlay, Structure and Grid, Surface, Paint Library, palette manager, thread matches, stitch planner, full-screen reference, physical canvas settings, screen calibration, lab display and clear workspace. Earlier checks exercised pinning, failure and recovery on phone and desktop. | Panel visits do not validate all transformations, sound, calibration, pattern printing or card editing. CW-22, 26, 38. |
| Errors and accessibility | Opened the exported 404 page. The local Python server returned its own missing-path screen for an unknown URL. Tested blocked camera, rejected storage, stale tabs, and offline web reload. No gross horizontal overflow in the five 320px entry layouts. | CW-19–21, 32, 36. Repeat on the deployment host and with assistive technology. |
| Desktop activation | In the isolated component, checked invalid entry, paste, sequential typing, rejected validation and disabled state. No valid license was used. | CW-06–07, 09, 11–12. Successful receipt, installation, activation and recovery remain open. |
| Desktop projects | Fixture gallery rendered a recent study. Blank creation and recent selection emitted the expected IDs. Exercised reference-open failure, Settings, Compact and Escape. Source review covered database failure, local-data-off banner, resume, save warnings and delete confirmation. | CW-10, 11, 27. Test actual SQLite, startup, failed save, restore, deletion and updates through the packaged UI. |
| Separate creative tools | Clean creative build and 137 tests passed. Existing Chrome smoke runner passed Strata, Edition, Palette Director, Continuity and Contrast Inspector. | No physical cut or print verified. Keep these independent tools outside the Pro promise unless separately scoped. |
| Commercial journey | Reviewed the handbook, delivery documents, entry points and activation copy. The customer cannot be certified from landing through refund with the available evidence. | CW-08–12, 31. No checkout, refund, support transmission or live enrollment attempted. |

## Repeatable failure cards

Use only a blank profile and fictional data. Record the candidate revision, browser, dimensions, actual result and whether recovery survived restart.

1. **CW-01.** Open Doctor with target DF946E and mix 995454. In the browser test fixture reject only writes to colorwizard-living-v1 with QuotaExceededError. Resample to DF946E, save full dose, then reload the journal without the fault. The first view said Saved. The next had no trial. Compare the older Workbench save error handling as a positive control.
2. **CW-02.** Open Studio twice before either edit. Save Red brush, verify it exists, then save Blue brush from the other tab. On reload only Blue survived. No simulated failure needed.
3. **CW-03.** Disable white, visit the example, resample, press Use color without changing the sample and confirm full dose. The stored entry was labeled measured. On reopening the example, the ochre proportion changed. No actual observation took place.
4. **CW-04.** Use a new profile. Start the default Doctor example and check for white. Disable white in the other tab. Return to Doctor, wait and read the recommendation. White remained until refresh.
5. **CW-06–07.** In isolated form tests, the synthetic placeholder-shaped input CW-1234-5678-90AB pasted as CW-C123-4567-890A. Typing the twelve payload characters yielded CW-CCCC-C123-456. A rejected validation left the field disabled at Validating. These are input and error-state observations only.
6. **CW-14.** Start a real target and sample, resample to A96050 and observe Save half dose. Navigate to Living Palette and back via its Doctor link. The save decision vanished. A visible warning about session history did not preserve that decision.
7. **CW-20–21.** Axe 4.10.3 checked selected states against WCAG 2.0/2.1 A and AA rules. Workbench splash text and a red Doctor sample failed contrast. Direct target inspection also found missing skip-link destinations on Doctor, Studio and 404. Clean automated results elsewhere do not certify accessibility.

## Evidence boundaries

The [visual review](review.html) includes screenshots captured from synthetic web sessions. Screens illustrate the state at observation. For multi-step issues the written sequence and retest are authoritative. [Earlier audit](../02-audit.md) describes the historical baseline. The prototype files have since been committed. Do not treat a source finding, user-experience judgment or missing proof as a user-reported incident.
