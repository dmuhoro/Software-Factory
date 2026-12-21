# ADR-022 — Ops-chamber contracts enter as data, not authority

## Status

Accepted — 2026-12-20. This ADR governs the adapter surface on
`integration/ops-chamber-contract`. It does not claim that a self-hosted runner is online, that
any contract has been executed, or that an offer has earned money.

## Context

Daniel's `ops-chamber` is a private operator layer: decisions, offers, buyer maps, evidence formats
and agent steering. It is not a second Software Factory runtime. It has its own doctrine and its
own release discipline. Software Factory already has the real intake compiler
(`compileBriefToTaskDocument`) and the strict task-document parser (`parseTaskDocument`); the loop,
not the chamber, is the only writer of a target tree (ADR-021, Constitution Article IV).

The chamber needs a way to hand a bounded work request to Software Factory. The tempting design —
let the chamber push briefs straight into the loop, or mirror the chamber's ledger here — would
create a second writer, blur a commercial offer into an executable job, and let a client-side
tool name a production branch. All three are refused by the constitution and by ADR-014/ADR-021.

## Decision

**1. One data shape, one boundary.** The chamber publishes `ops-chamber.contract/v1`. Software
Factory consumes that contract through `src/services/chamberContractService.ts` and
`scripts/compile-chamber-contract.ts`. The adapter is read-only: it validates, compiles and emits
a task document; it does not enqueue, execute, commit, deploy, push, or write a ledger.

**2. The real path is reused, not imitated.** An accepted job contract becomes a `GuidedBrief`
and goes through `compileBriefToTaskDocument` → `parseTaskDocument`, the same compiler and parser
guided intake uses. The adapter re-parses the emitted document before returning it. A contract
whose draft the loop's own parser would refuse is refused here with a named code.

**3. Only `kind: job` is executable.** An offer is a commercial record, not a work order. It is
refused with `CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE` before any task document exists. A job that
carries offer fields (`offer_id`, `phase`) is refused for the same reason.

**4. The branch is a target, not a claim.** `target.repo` must be `Software-Factory` and
`target.branch` must match `integration/<name>`; `main` and other repositories are refused. The
adapter records the target in the task document but never checks it out, switches to it, or merges
into it.

**5. Money does not cross into execution.** `commercial.amount_minor` is an integer. A job must be
`0` / `not_charged`; a quoted or verified price is refused with
`CHAMBER_CONTRACT_MONEY_UNVERIFIED`. A non-integer amount is refused with
`CHAMBER_CONTRACT_MONEY_NOT_INTEGER`. Offers stay in the chamber's `revenue/offers.json` gate.

**6. No credential, placeholder or shell reaches the document.** Inline credential values,
placeholder names, heading-shaped free text, unsafe command characters and command-shaped
prose fields are refused by name. Only allow-listed single-line commands become acceptance
criteria. Evidence records hashes, event types and terminal status — never raw model output.

**7. Refusals are published by name.** Every refusal code is registered in `src/utils/apiError.ts`
and asserted from source by `test/l3-error-contract.test.ts`. A refused contract produces no
output document, a non-zero CLI exit and a named message. There is no silent drop.

**8. Proof is a real-path gate.** `npm run verify:chamber-contract` compiles the accepted fixture
twice, checks byte identity, runs the loop's parser on the result, and observes six negative
controls at the CLI boundary plus unit cases through the service. The capability is registered in
`src/services/capabilityManifest.ts` with that command as its proof.

## Consequences

- A separate SF branch carries only this adapter, its contract fixture, named error codes, tests,
  gate, ADR and release records. The chamber is not merged into Software Factory.
- `ops-chamber` remains the owner of offers, leads, notes and money records. The adapter has no
  view of its ledgers and no secret.
- This does not start a run. A compiled document still has to enter the loop through the normal
  approval and verification path; no gate is removed.
- Hosted model calls, runner registration and business traction remain separately gated and are
  not implied by this decision.

## Alternatives rejected

**Merge the chamber into Software Factory.** Rejected. It would make the operator layer a second
runtime and a second writer, and would put private notes/leads/money metadata on a different
release surface.

**Accept offers as jobs.** Rejected. A price is not an instruction; the adapter must not turn a
quote into work that looks paid or verified.

**Allow `target.branch: main`.** Rejected. A client-side contract cannot name a protected branch
as its own destination. Integration branches are the only legal target of this adapter.

**Carry credentials in contract fields.** Rejected. Credentials are names or server-side
references only; a value in a contract is burned at the boundary and refused.

## Related

- ADR-010 (isolated execution boundary)
- ADR-014 (executor host, operator-owned and private)
- ADR-021 (seven-layer architecture)
- `docs/CONSTITUTION.md` — Articles III, IV, VI, VII
- `contracts/job-offer.v1.schema.json` in `dmuhoro/ops-chamber`
