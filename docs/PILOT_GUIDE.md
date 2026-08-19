# Pilot guide

This guide is for a bounded local rehearsal. AVPax does not provide certification.
Use an exact local tarball or source checkout. Before a public npm release,
verify the tarball locally; use `npm view @oakinwusi/avpax version` before
using the public `npx @oakinwusi/avpax` path.

## Prepare, review, approve

Run `avpax init` to prepare the project. This creates a provisional baseline,
config, policy, workflow, and Action; it does not claim that a person approved
anything. A human, coding agent, or CI bootstrap may perform this step. A
second `init` is a no-op when the managed state is already healthy.

Run `avpax verify`. The expected pre-approval result is REVIEW/10 with
`baseline.approval-required`. A human then inspects the policy, exact baseline
SHA-256, and authority list and runs `avpax approve` in a controlled terminal.
The human types the requested digest confirmation and unlocks or creates an
encrypted Ed25519 key. The private key remains outside the project; the public
key and signed approval are trackable inputs.

A later baseline proposal uses `baseline --accept ... --accepted-by
<proposer> --supersede <current-baseline-digest>`. It makes the prior approval
stale. After review, the human chains the replacement with `approve
--supersede <current-approval-digest>`. An agent may propose the baseline but
must never perform that approval or receive the signing key/passphrase.

## Observe the gate

Use human output for operators and `--format json` for agents. Exit 0 is PASS,
10 is REVIEW, 20 is FAIL, 30 is invalid input, 40 is integrity failure, 50 is
incomplete execution, and 70 is an internal error. REVIEW and FAIL should be
handled explicitly; neither is a PASS.

Before approval, every otherwise-clean new baseline also produces REVIEW/10.
The included uncertain-agent fixture intentionally produces REVIEW/10 because
static discovery cannot establish complete coverage. The Invoice Agent demo
produces v1 PASS/0 and v2 FAIL/20 when `email.send` is added.

## Pilot boundary

Record what was scanned, which files were intentionally excluded, which
evidence was inspected, and whether the result was reproducible. AVPax does
not execute the target application, generate application tests, or create an
HTML report. It does not guarantee security, safety, completeness, compliance,
or certification.

For five repeatable, plain-language examples of ChatGPT-style multi-agent
workflows, see [the agent-orchestration scenarios](pilot/AGENT_ORCHESTRATION_SCENARIOS.md).
