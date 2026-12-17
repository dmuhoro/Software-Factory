# Infra template

Copy this directory to `infra/local/<target>/` when adding a new lab target. Keep credentials as
sensitive variables with no defaults; pass them from the operator's environment at apply time.
Pair it with `adapters/_template/` for the four deploy hooks. See
`src/services/deployAdapterService.ts` for the contract.
