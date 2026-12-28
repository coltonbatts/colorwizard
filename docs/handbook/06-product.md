# 06 · Candidate product requirements and prioritization
[Handbook](README.md) / Planning only · no implementation authorized

## Release question

Can a painter who has never used ColorWizard get a useful correction without cataloging their studio, then retrieve the outcome on another day? The smallest credible pilot uses the existing web build on a phone near the easel, alongside its usual desktop reference workflow.

### Journey and acceptance tests

| Stage | User requirement | Observable acceptance test | Current concern |
|---|---|---|---|
| Discover | Understand which tool solves a failed mix | First-time painter finds the entry unaided and distinguishes demo from own data | Small welcome links |
| Capture | Compare the reference with my actual sample | Deny camera access, use a file or hex, reject transparent areas, recover without losing target | Camera and display drift |
| Select tubes | Restrict advice to available paints | Disable white, reload, then verify no white in recommendations. Change strength and ensure stale trials do not transfer. | Active does not guarantee owned |
| Correct | Get a doable adjustment or stop advice | No addition on an already close sample. No confident instruction without an improving option. Spoken and visible doses agree. | Small fractions and heuristic thresholds |
| Verify | Know whether the change helped | Record a worse result, a better one, half dose and skipped confirmation. No simulation becomes a confirmed trial by default. | A typed prediction can still be mistaken for a measurement |
| Resume | Find earlier work in real studio conditions | Complete E4. Explain why the retrieved trial applies or doesn't. | Exact-input recall and missing context |
| Recover | Move my records to a new device | Fresh profile restores custom tubes, strengths, active palette, notes, trials, materials, library and thread pieces. Duplicate import is safe. Invalid input leaves prior state intact. | **Open blocker** |
| Exit | Retain access when I stop paying | Demonstrate read and export after entitlement ends before approving any paid terms | Offer undecided |

### Nonfunctional requirements

For any proposed release, verify 320px through desktop layouts, visible focus, keyboard and touch operation, non-color labels, zoom, screen-reader announcements, permission denial, private browsing and low storage. A failed save must be distinguishable from a durable one. Test active palette consistency across two tabs. Check network requests with a synthetic reference. Keep raw pixels and notes out of analytics. Assess responsiveness with 7, 30 and 100 custom tubes on a lower-powered phone before promising large collections.

Use the [design canon](../design-canon.md) for the desktop. For the web, preserve a quiet paper background and consistent type hierarchy. Reserve the largest area for the reference and swatches. Test whether the instruction remains readable at arm's length. Avoid making the default numerical result look like an instrument reading.

## Priority rule

First address any confirmed risk of losing work, disclosing artwork or selling an undeliverable promise. Next run the cheapest experiment that could change a decision. Score discretionary work as **reach × impact × confidence ÷ founder days**. Reach and impact are ordinal 1–3. Confidence is 0.25 for an idea, 0.5 for a reproduced issue and 1 for repeated field evidence. The following estimates are planning judgments.

| Candidate | Reach | Impact | Confidence | Days | Score | Disposition |
|---|---:|---:|---:|---:|---:|---|
| Clean-profile backup rehearsal | 3 | 3 | .5 | .5 | 9 | Required before pricing |
| Observe first correction | 3 | 3 | .5 | 2 | 2.25 | E2 |
| Test next-day retrieval | 2 | 3 | .5 | 2 | 1.50 | E4 |
| Paired physical comparison | 3 | 3 | .25 | 8 | .28 | Mandatory trust check regardless of score |
| Add another brand family | 2 | 2 | .25 | 6 | .17 | Wait for unavailable-tube evidence |
| Daily color game | 1 | 1 | .25 | 8 | .03 | Park |

**Do less** Keep only one research question active per session. Test whether the inline paint selector and cabinet confuse users before retiring either. Keep Materials as a record while observing use. If none of ten returning painters consult it, deprioritize its expansion. Avoid adding more dashboard metrics or supporting another medium to compensate for weak retention.

**Definition of ready for a future change** Named user, reproduced failure, smallest alternative, acceptance test, data migration impact, rollback and founder approval. Done requires the original user task to pass as well as relevant [CI checks](../../.github/workflows/ci.yml).
