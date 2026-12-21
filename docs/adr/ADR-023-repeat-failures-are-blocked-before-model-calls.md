# ADR-023 — Recorded failure repetition is blocked before a model call

## Status

Accepted — 2026-12-21. This ADR governs the `repeat-failure` gate at `implement.before`.
It does not claim that the factory invents a new approach, that it scores models, or that a
unit previously seen failing can never be attempted again.

## Context

The loop already records every failed attempt in the tenant's durable memory. Until Sprint 45
that history was advisory: `PersistentMemoryService` rendered it into the implementer's prompt,
and the same mistake could be paid for again on the next attempt or in a later run. ADR-012
deliberately kept the learning digest read-only and default-off; that decision stays intact.
The gap is narrower and different: a failure that has been *recorded twice* is not a lesson the
model may be presumed to have learned.

The real boundary is `ExecutionLoopService.runUnit()`: `enter('implement','before')` runs before
`ImplementerService.implement()` and before any model payload is built. `GateContext.unit.attempts`
already carries in-run failures with factory-written `reason`, `detail` and `failureClass`; the
same tenant's `PersistentMemoryService` carries earlier-run warnings. A guard placed anywhere
else — in the prompt builder, in a post-run digest, or in a helper only tests call — could pass
while the live model path stayed unguarded.

## Decision

**1. Enforce at the real pre-model boundary.** `repeat-failure` is a blocking gate in
`implement.before`. A refusal is a normal `GateResult` on the run record, with the signature and
the earlier attempt named. No model is dialled for a refused attempt.

**2. One ledger, no second writer.** The gate reads `ctx.unit.attempts` and the signatures of
consulted prior-run memories. `src/services/repeatFailureService.ts` is a pure decision service:
no store, no model, no clock, no randomness, no file I/O. The existing
`PersistentMemoryService` remains the only failure ledger.

**3. A signature uses only factory-written fields.** It is `${failureClass}:${stableCode}`, where
`stableCode` is the sorted set of gate ids emitted by the driver, or the uppercase refusal code.
Free-text tails, command output, paths, timestamps, digests and target-repository content never
enter the signature. A coarse `GATE_REFUSED` reason alone is not enough: it would merge unrelated
failures.

**4. Two strikes in a run; one reproduced warning across runs.** Two prior failures of the same
unit with the same signature refuse the next attempt. A signature recorded in an earlier run
refuses only once this run has reproduced it — that is the "we warned the model and it still
repeated" case. A memory written by the *current* run is excluded from cross-run evidence, so
attempt 2 still receives the feedback and is not mistaken for a prior warning.

**5. Transient provider retries are not repeats.** The three API codes marked `Retry shortly`
(`MODEL_PROVIDER_NOT_AVAILABLE`, `MODEL_PROVIDER_REQUEST_TIMEOUT`,
`MODEL_PROVIDER_REQUEST_UNSUPPORTED`) say nothing about the approach. They stay bounded by the
doctrine attempt cap, not by this gate. Counting them would turn an outage into a premature stuck
unit and would let the guard change the meaning of an existing test.

**6. A fresh run is never deadlocked by history.** With no in-run failure, an old memory alone
never blocks the first attempt. A unit whose brief or check has changed may be tried once; a
different failure class or gate is not the same mistake. A caller that cannot supply a unit record
is refused rather than silently allowed.

**7. Refusals are visible and bounded.** The gate id is declared in `gateIds.ts`, classified
`policy`, named by doctrine rule `R-17-NO-REPEATED-FAILURE`, hooked at `implement.before`, and
hash-pinned in `doctrine/manifest.json`. The attempt loop still enforces the doctrine attempt cap,
so a gate refusal cannot spin forever. The named proof is `npm run verify:repeat-failure`.

## Consequences

- A failed unit still needs a changed task, a different check, or operator action. The gate stops
  repetition; it does not generate a fix.
- The advisory use of memory in prompts is unchanged. This ADR adds one deterministic refusal; it
  does not turn the digest into an autonomous planner and does not make model output trusted.
- A signature identity is deliberately coarse enough to catch the same class and gate, and narrow
  enough not to conflate different gates. If a future refusal code needs its own signature, it is
  added here with a test, not inferred from free text.

## Alternatives rejected

**Another ledger of repeated mistakes.** Rejected. One writer is a constitution invariant; a second
store would drift from the run record it claims to summarise.

**Block any unit that has ever failed.** Rejected. It deadlocks changed work and turns a warning
into a permanent veto. The factory may always try once.

**Use the coarse `reason` alone.** Rejected. Nearly every gate refusal is `GATE_REFUSED`; matching
on it would block unrelated failures and make the guard a source of false confidence.

**Let the model decide whether it is repeating itself.** Rejected. Non-deterministic, unprovable,
and exactly the false confidence the gate exists to remove.

## Related

- ADR-012 (bounded, deterministic learning from run outcomes)
- ADR-021 (seven-layer architecture)
- `docs/CONSTITUTION.md` — Articles I, II, III, IV, VI
- `npm run verify:repeat-failure`
