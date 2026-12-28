# 11 · Founder and AI working agreements
[Handbook](README.md) / Version 1.0

## Start every session with a decision

Read this index, [decision register](decisions.md), current experiment and the relevant source document before proposing changes. Inspect branch, commit and working tree. Identify whether the requested task concerns the baseline, a local prototype or a deployed release. Do not assume a previous assistant's success summary is current evidence.

**Reusable prompt**

> Read docs/handbook/README.md and decisions.md. State the customer, the decision at stake and the evidence that could change it. Check the current checkout and distinguish local behavior from released behavior. Surface contradictions. For research work, change documentation only. For separately authorized engineering, agree on an observable acceptance test, preserve unrelated work and report verification and remaining uncertainty. Never present synthetic input as a customer outcome.

## Evidence hierarchy

Observed behavior in the relevant setting outranks stated interest for that behavior. A real purchase establishes payment, not retention. A repository test establishes software behavior, not pigment accuracy. A vendor page documents a claim, not comparative performance. Record source, date, context and contrary evidence. When two sources disagree, keep both and name the test that resolves them.

## Friday report template

- Week, cohort dates, build and research owner
- Decision due and previous hypothesis
- Eligible / started / independent helpful / repeat helpful / adverse / missing
- One observed episode and one counterexample
- Biggest uncertainty and cheapest way to resolve it
- Channel hours, spend, support time and cash variance
- Continue, narrow or stop, with a linked decision entry
- One experiment next week, days allocated and what moves out

## Change proposal template

**Problem** State the failed task with a de-identified observation ID.
**Expected result** Give the denominator, success threshold and harm limit.
**Alternatives** Include existing workflow, documentation, removing a step and doing nothing.
**Scope** Name route, device and data affected. Identify one exclusion.
**Verification** Include synthetic fixture, customer retest, rollback trigger and owner.
**Decision** Link an approved decision before treating the change as scheduled.

## Governance

- Colton owns priorities, claims, budget, pricing, launch and publication. AI may draft analysis and verify evidence. Never invent feedback, send outreach or approve a decision on the founder's behalf.
- Store only anonymized aggregate evidence in version control. Do not commit personal contacts, project images, license keys, raw interview quotes or private financial assumptions.
- Review open risks weekly, economics monthly and competitor pricing before every offer. Date each update. Use a focused documentation commit and preserve superseded decisions.
- For code changes, follow [AGENTS.md](../../AGENTS.md) and the [CI workflow](../../.github/workflows/ci.yml). Keep a release ID for every study. Record browser, device, fixture, expected result, actual result and failures.
- Do not declare a new direction because a prototype looks convincing. Record the tradeoff, evidence and reassessment trigger. Only founder-approved decisions supersede this edition's proposals.
