# ColorWizard · $39 edition readiness review
**December 27, 2026 · 52209bf8 · Founder decisions D1–D7**

[Visual backlog with screenshots](review.html) · [Sortable CSV](backlog.csv) · [All 38 tickets](backlog.md) · [Workflow coverage](coverage.md) · [Handbook](../README.md)

## Release recommendation

**Hold paid sales and unsupervised use of irreplaceable studio records. Continue discovery and supervised demonstrations with disposable examples.** A painter can get a credible first suggestion within a few clicks. The most serious problem starts when they trust the app to remember it. I would hesitate to spend $39 after a correct-looking save disappears, or after a key from my receipt changes when pasted.

The existing free product has useful work worth protecting. Keep the photo-first start, paired Paint and Thread workflows, the ability to test an inactive tube without changing the palette, and explicit controls for real versus simulated color. The best reason to pay would be reliable continuity from a failed pile today to a usable recipe next week. That benefit is still unproven.

## What I would fix first

| Rank | Finding | Evidence | Consequence |
|---|---|---|---|
| 1 | [CW-01](backlog.md#cw-01) Doctor confirms a failed write | Simulated full storage produced “Saved” and an empty journal after reload. | A painter loses the only record of an experiment. |
| 2 | [CW-02](backlog.md#cw-02) Two tabs overwrite studio data | Saving a blue brush in B removed the red brush from A. | A normal multi-tab workflow can destroy a record silently. |
| 3 | [CW-03](backlog.md#cw-03) The example can become evidence | Accepting the unchanged sample and confirming a dose changed subsequent advice. | An onboarding experiment can bias a real recommendation. |
| 4 | [CW-04](backlog.md#cw-04) The open Doctor keeps using an excluded tube | White persisted after removal elsewhere until reload. | The core “use my paints” promise breaks. |
| 5 | [CW-05](backlog.md#cw-05) Library export omits studio records | The export serializes the library and thread pieces. | A replacement computer cannot recover the complete studio through this file. |
| 6 | [CW-06](backlog.md#cw-06) and [CW-07](backlog.md#cw-07) Mac activation can strand a customer | Component tests reproduced input corruption and a stuck form. | Resolve before promising a Mac license. Native confirmation remains outstanding. |

### Save failure · before and after

| After saving with a rejected storage write | Journal after reloading |
|---|---|
| ![Doctor shows Saved](evidence/quota.jpg) | ![Journal opens empty](evidence/lost.jpg) |

## How to work the backlog

The queue contains **13 P0, 19 P1 and 6 P2 items**. P0 describes the consequence if the corresponding gate is crossed. It includes release decisions and unverified promises. It does not mean 13 confirmed bugs. Evidence types are separate from priority. Reproduced means exercised in Chrome, Component uses simulated desktop dependencies, Source is a code-path finding, Observed is a design judgment, Decision needs a founder and Gate needs direct validation.

| Gate | Decision rule |
|---|---|
| Pilot | Close CW-01–04 before relying on real records. Address pending-trial loss and accidental deletion next. Until clean recovery passes, keep separate participant records. Apply the existing E2–E4 review. |
| Paid | Define the platform and buyer-visible benefits in CW-08 now. Hold transactions for full restore, offline use, successful fulfillment and the support rehearsal. Review every applicable P1 with a named owner and retest date. |
| Mac | If chosen, verify activation, native project continuity, signing and installation on a second supported Mac. A browser or component pass cannot close these checks. |
| Claims | Do not promise physical accuracy or savings from a screen comparison. Meet the [field protocol](../05-validation.md) before using results in marketing. |
| Polish | Recheck after the foundations pass. Avoid a redesign while the data and offer remain unsettled. |

## Recommended next 20 hours

| Hours | Work | Exit condition |
|---:|---|---|
| 2 | Founder defines the candidate edition and platform | One written answer to “What do I get for $39 that I cannot already do for free?” |
| 4 | Capture regression cases for CW-01–04 | Repeat each failure with synthetic data in a fresh profile. Keep red tests separate from production. |
| 6 | First authorized repair, CW-01 | Failed writes visible, retry works and reload shows the intended record. Carry over if needed. |
| 3 | Investigate CW-02 and CW-04 together | Choose one cross-tab conflict policy and document pending-dose behavior. |
| 3 | Observe one painter and one embroiderer | Watch discovery and retrieval without collecting irreplaceable data. |
| 2 | Support, evidence and reprioritization | Record actual time, findings, support obligations and the next stop condition. |

This is a proposed allocation within D2. No implementation, customer outreach, sale or change to the official decision register occurred. Work size is an estimate for triage, with S up to half a day, M about one to two days, L three to five days and XL requiring decomposition. Dependencies are prerequisites for closing an item, not reasons to delay investigation. Colton owns the release call. Attach build, device, original repro, post-fix result and residual risks before closing any ticket.
