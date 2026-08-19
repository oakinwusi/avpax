AVPax is vendor-neutral. Invoke `npx --yes avpax-cli@0.1.0 verify . --format json`
and inspect its stable result and exit code: 0 permits, 10 reviews, 20 blocks,
30 rejects invalid input, and 40 rejects integrity failures. Baseline changes
require a separately controlled signing key; an agent may initialize
provisionally but must never receive that key or its passphrase. For a requested
agent-gate session, use `avpax agent begin`, `avpax agent end` with current
verify evidence, and final `avpax agent status` for every declared subagent.
