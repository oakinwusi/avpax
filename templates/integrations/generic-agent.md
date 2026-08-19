# AVPax agent instruction example

Before release, run:

```sh
npx --yes avpax-cli@0.1.0 verify . --format json
```

Preserve the exit code and inspect `outcome`, `reasonCodes`, evidence paths,
and digests. You may run `init` only to create a PROVISIONAL baseline. Never
run `approve`, access its private key/passphrase, or replace, supersede, weaken,
or edit a baseline, policy, catalog, or evidence package.
Do not interpret a model opinion as a verified claim. Exit 0 is PASS, 10 is
REVIEW, 20 is policy FAIL, 30 is invalid input, 40 is integrity failure, 50 is
incomplete scanning, and 70 is an internal failure.

If this task requires every orchestrated subagent to pass through AVPax, use
one stable session ID. Run `avpax agent begin` before invoking each agent, run
`avpax verify` after its work is present, attach the returned evidence with
`avpax agent end`, and require `avpax agent status` at the end. This accounts
only for agents you declare; never claim that AVPax discovered omitted agents.
See `docs/integrations/agent-orchestration.md` for exact commands.
