# Task: Add a source-provenance quarantine for retrieval chunks

## Goal
Retrieved chunks flow into citations and model context carrying whatever metadata the
import pipeline wrote. A chunk with missing, blank, or non-string `source` metadata is
currently indistinguishable from a sourced one until `buildCitation` renders it as an
empty string — silently uncited content in a learner-facing answer. Add a small, pure,
fully tested provenance gate that splits chunks into citable and quarantined sets so a
caller can refuse to cite (or surface) unsourced content.

## Constraints
- Add exactly two files: `lib/retrieval/provenance.ts` (the splitter) and `tests/lib/retrieval.provenance.test.ts` (its tests). Do not modify any existing file.
- The splitter must be pure: no database, no network, no filesystem, no logging.
- A chunk is cited if and only if `metadata.source` is a non-empty string after trimming; missing metadata, blank sources, and non-string sources are quarantined.
- Preserve input order in both outputs and never mutate the input array.
- Wiring the splitter into `retrieveRelevantChunks` is explicitly out of scope for this unit; integration is a follow-up once the gate itself is proven.

## Models
models.implementer: local-ollama/gpt-oss:20b-cloud
models.reviewer: local-ollama/gpt-oss:20b-cloud

## Verification
node_modules/.bin/vitest run tests/lib/retrieval.provenance.test.ts

## Milestones
### M1: provenance splitter shipped with tests
type: feat
verify: node_modules/.bin/vitest run tests/lib/retrieval.provenance.test.ts && node_modules/.bin/tsc --noEmit && node_modules/.bin/eslint lib/retrieval/provenance.ts tests/lib/retrieval.provenance.test.ts
- [ ] `lib/retrieval/provenance.ts` exports `splitChunksBySourceProvenance` returning `{ cited, quarantined }`
  - check: node_modules/.bin/vitest run tests/lib/retrieval.provenance.test.ts
- [ ] chunks with missing, blank, or non-string sources land in `quarantined`, never in `cited`
  - check: node_modules/.bin/vitest run tests/lib/retrieval.provenance.test.ts
- [ ] the disposable target still typechecks and lints clean
  - check: node_modules/.bin/tsc --noEmit && node_modules/.bin/eslint lib/retrieval/provenance.ts tests/lib/retrieval.provenance.test.ts
