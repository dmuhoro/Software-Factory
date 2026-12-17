# Railway adapter (primary real deploy target)

Four hooks: `provision`, `push-artifact`, `healthcheck`, `rollback`. Default mode is
`dry-run` — no network, no credentials. A live run requires `SF_ADAPTER_LIVE=1` and the
operator-provided `RAILWAY_TOKEN`, plus `RAILWAY_HEALTH_URL` for healthcheck and
`RAILWAY_ROLLBACK_SERVICE_ID` for rollback. The existing `railway.json` remains the source
of the Railway build/healthcheck config; this adapter wraps the CLI calls around it.
