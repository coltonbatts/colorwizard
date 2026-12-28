# CW-05 · Studio backup and recovery

## ColorWizard Pro on desktop

Return to the project gallery to finish saving. Choose **Backup & recovery → Save desktop backup…**. Use a new filename ending in `.cwstudio`. The app reads the file back before reporting success. Keep a copy on another device. This file is unencrypted and can contain private artwork and notes.

On the destination, open the same panel and choose the file. Review the studies, counts and shared sections. A name collision offers **Skip this study** or **Restore as a copy**. Restoring creates new project IDs and skips numbers already used by session trays, even after a database reset. The existing studies remain intact. A previously imported study from that exact file is skipped while its recovered copy still exists. For differing shared sections, choose which entire version to keep. Restart after restoring shared records.

The desktop format is `colorwizard-projects` version 1. The [native inventory](../../../src-tauri/src/commands/recovery.rs) and [desktop reader](../../../lib/desktop/projectArchive.ts) cover these records.

| Data | What travels |
| --- | --- |
| Study | Name, timestamps, thumbnail, palettes, active selection, pins, pin labels and ordering |
| Workbench | Canvas settings, transforms, reference and surface images, project calibration and measurements, layout and catalog palette settings |
| Session | Each study’s tray remapped to its new project ID |
| Shared records | Color cards, thread stash and shopping list, stitch settings, Living Palette records and unassigned session tray when present |

The snapshot reads project data in one SQLite transaction. It embeds linked pictures as data URLs and checks that they decode. Keep linked sources available during export. The native file reader limits linked images to 50 MiB each. The complete archive limit is 256 MiB including encoded pictures. A missing picture stops the export. Restore the source at its original location or relink it and save again. Activation, startup preferences and unrelated application settings stay on the original device. Check physical calibration on the new display.

Before import the app checks the payload checksum, validates project rows and reviews conflicts. It stages tray and shared storage writes with readback, then checks the gallery again inside a SQLite transaction before inserting projects and recording import receipts. A rejected database transaction reverses staged writes. Force-quitting between the two storage systems can interrupt that recovery. Keep the backup until the studies have been reopened.

### Desktop checks

Run `cargo test --manifest-path src-tauri/Cargo.toml --lib` and the Vitest desktop suites. Disposable-database tests remove the source artwork, restore to an empty database, close and reopen, compare persisted records, exercise a name collision and repeat import, and force a mid-transaction failure. A local macOS Tauri WebView check exercised the recovery panel with a temporary output path, then checked a restored swatch, label and image pixel. A repeat run retained a pre-existing tray while importing the study at a fresh ID. The native file chooser and a second physical machine still need release testing.

## Browser studio archive v3

Browser JSON archives and desktop project archives use separate readers. Use the matching app when moving devices.

Open **Living Palette → Backup**. Save pending edits and close other editing tabs. Select original pictures when prompted. The archive is an unencrypted JSON file and may contain private artwork and notes. Keep a second copy somewhere independent of the device.

On the destination, open Backup, select the file and review counts. For each differing section, choose to keep the device copy or replace that entire section. Replacement can remove device-only records in that section. Download a local copy before replacing. Sections absent from the file are untouched. The library’s existing import still offers additive merging for v1 and v2 library files.

### Browser inventory

The [reader and validation rules](../../../lib/studioArchive.ts) define the storage allowlist. The archive uses the format colorwizard-studio, version 3. It carries serialized records, original raster pictures keyed by SHA-256, and a checksum over the payload. The checksum detects accidental changes. It does not authenticate the sender. The file limit is 100 MiB including encoded images.

| Section | Saved content and dependencies |
| --- | --- |
| Library v2 | Colors, collections, notes, attached paint recipes and thread matches. Older browser colors migrate on read. |
| Pieces v1 | Threads, spot coordinates, labels, corrections, picture keys and names. Each uploaded picture needs its original bytes. The Hokusai demo uses the bundled asset. |
| Living Palette v1 | Materials, custom tubes, tube notes and recorded doses, including pigment snapshots. |
| Paint palettes | Active selection, custom pigments and library pigment IDs resolved by the installed catalog. |
| Canvas setup v1 | One current draft, landmarks, trials and spans with its reference picture. |
| Workbench | Session pins, session tray, v3 cards, catalog palettes, canvas state with embedded surface and reference images, layout, grid and ruler preferences. |
| Thread and paint settings | DMC stash and shopping list, stitch settings, thread brush and map preferences, plan budget. |

The browser retains restored originals in IndexedDB. A first backup can require the exact original because older pieces only stored a fingerprint. A picture already lost before export cannot be reconstructed. Legacy library files contain no images. Open original pictures again to reconnect legacy pieces. Previews show the saved reference and thread spot positions.

### Browser checks

Run `npm run smoke:archive` against the local production export with Chrome. The check uses disposable profiles and a generated image. It checks an altered file, storage failure, clean restore, repeat import, conflicting records, offline preview pixels and reopening the piece. Unit coverage in [studioArchive.test.ts](../../../lib/studioArchive.test.ts) covers both legacy formats and rejected or silently ignored writes.

The restore validates the file before writing, checks for changes since preview, takes the Studio and palette locks and verifies each write. On failure it reverses localStorage writes and aborts the artwork transaction. Browser storage offers no single atomic transaction across localStorage and IndexedDB. Power loss, process termination and simultaneous edits in other workbench tabs remain risks.

## Remaining paid release checks

Browser backups exclude licenses, device-specific physical calibration, transient selections and unsaved edits. The archive reader converts legacy card decks without writing to the source. Test real customer projects on supported devices before promising complete Pro recovery.
