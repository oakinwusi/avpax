# AVPax with AI coding agents

AVPax has a vendor-neutral integration contract: invoke the shell CLI, request
JSON, and interpret the documented exit code. These instructions are examples
for major IDEs and agents, not official plugins or partnerships.

```sh
npx --yes avpax-cli@0.1.0 verify . --format json
```

With an exact locally installed core tarball, use `npx --no-install avpax`
instead. Before npm publication, use the locally installed tarball or
`node /absolute/path/to/avpax/dist/src/bin.js verify . --format json` instead.

Exit `0` permits release, `10` requires review, `20` blocks a policy expansion,
`30` is invalid input, `40` is integrity failure, `50` is incomplete scanning,
and `70` is an unexpected internal error. Agents may run `init` to prepare a
PROVISIONAL baseline and may run `verify`, inspect evidence, and fix application
code. They must not run `approve`, receive the approval private key/passphrase,
supersede a signed approval, weaken policy, edit evidence, or alter catalogs to
make a release pass. AVPax does not generate or run application tests and does
not produce an HTML report.

The vendor-neutral loop is: agent builds → AVPax verifies → if AVPax reports a
problem, the agent fixes it → AVPax verifies the changed candidate → CI
enforces the final exit code. The second verification is conditional: it exists
because the candidate changed, not because AVPax requires duplicate checks.
Trusted-key approval is needed only when establishing or deliberately replacing
the baseline, not for every ordinary code change. AVPax cannot identify whether
the caller is an agent or a person; keeping the approval key outside the agent
context is the authorization boundary.

Copyable examples are provided for common instruction-file conventions; no
vendor integration is implied.

When an orchestrator is asked to route every subagent through AVPax, use the
[`agent begin` → `verify` → `agent end` → `agent status`
protocol](agent-orchestration.md). It records parent/child relationships and
requires current AVPax evidence for every declared agent while explicitly
reporting that AVPax cannot discover an agent the orchestrator omitted.
