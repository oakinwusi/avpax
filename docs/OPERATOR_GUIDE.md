# Operator guide

## A bounded release check

1. Work from a clean, isolated checkout and inspect `avpax.release.yaml`.
2. Run `avpax init` once to prepare a provisional baseline. An agent may do
   this preparation step.
3. Review the exact baseline digest, policy, and authority summary, then run
   `avpax approve` from a separately controlled signing context.
4. Run `avpax verify` once. Choose `--format human` for a readable decision or
   `--format json` for automation; these are alternatives.
5. Preserve the evidence directory and its manifest; do not edit it in place.
6. Treat PASS, REVIEW, and FAIL as distinct policy outcomes.

An optional `verify` between `init` and `approve` only previews the expected
PROVISIONAL REVIEW/10 state. Run `verify` again later only after the application
or trust inputs change and you need a fresh release decision.

The baseline, policy, approval requirement, trusted public key, and signed
approval are trackable trust inputs. The approval private key stays outside the
repository. `verify`, CI, Actions, and agents do not update or approve them.
Baseline replacement requires an exact compare-and-swap digest and immediately
makes the old signature stale; the trusted key must explicitly chain a new
approval.

`init` is intentionally idempotent. Repeating it on a healthy project returns
success without changing managed files. It rejects partial or conflicting
state instead of guessing which files to replace.

## Exit handling

| Exit | Meaning | Operator action |
| ---: | --- | --- |
| 0 | PASS | Continue only under the inspected policy. |
| 10 | REVIEW | Inspect coverage or ambiguity and decide explicitly. |
| 20 | FAIL | Block the release and inspect authority changes. |
| 30 | Invalid input/configuration | Correct the command or trust input. |
| 40 | Integrity/signature/tamper failure | Discard the result and investigate. |
| 50 | Incomplete execution | Resolve the missing scan or filesystem input. |
| 70 | Internal error | Preserve diagnostics and reproduce locally. |

Human output is for people; stable JSON is for agents. Agents may initialize
provisionally, verify, summarize evidence, and propose application changes.
They should not receive the approval key/passphrase. AVPax cannot determine
whether a caller is an agent; the approval signature proves key possession,
not human identity or presence. See [the approval trust
model](APPROVAL_TRUST_MODEL.md).
