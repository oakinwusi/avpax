# AVPax

> **AVPax — deterministic AI release checks for AI-generated applications.**

[![CI](https://github.com/oakinwusi/avpax/actions/workflows/ci.yml/badge.svg)](https://github.com/oakinwusi/avpax/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/oakinwusi/avpax)](LICENSE)

**npm availability:** use the registry UX only after `npm view @oakinwusi/avpax version`
returns a version. Until that check succeeds, use the source-build or local
packed-artifact fallback below; this notice does not assume or announce a
publication that has not been verified.

## What AVPax does

AVPax answers a release question before deployment: can a team produce
independently inspectable evidence of what an AI application or agent contains,
what authority it has, what changed, which deterministic checks ran, and
whether this exact release should pass its gate?

It performs offline, static discovery of declared and detectable AI surfaces,
classifies authority with provenance, captures an explicitly accepted
baseline, computes semantic changes, and emits a deterministic evidence
package. A policy gate returns PASS, REVIEW, or FAIL. Optional signing and
offline attestation verification bind the evidence to the exact release.

AVPax does not execute the target application, generate or run application
tests, produce an HTML report, guarantee safety, provide comprehensive
discovery, or certify an application. Unknown and dynamically constructed
behavior remains unknown and cannot become a verified claim. AVPax does not
claim certification by NIST, OWASP, CycloneDX, in-toto, DSSE, or SLSA, and it
has no official IDE or agent partnership.

## Public UX

```sh
npx @oakinwusi/avpax init
npx @oakinwusi/avpax verify
```

Both commands default to the current directory. `avpax verify .` is equivalent
to the bare verify form. Non-interactive and CI invocations default to one
machine-readable JSON result on stdout; a TTY defaults to a human summary on
stderr. Use `--format human|json|auto` to choose explicitly.

## Use from source today

```sh
npm ci
npm run build
node dist/src/bin.js init /path/to/application --accepted-by "human:release-owner"
node dist/src/bin.js verify /path/to/application
```

The packed artifact can also be installed into an unrelated local project with
`npm pack --ignore-scripts` and `npm install --no-save <tarball>`. No network
service or hosted registry is required by the core engine.

For the complete offline onboarding rehearsal, run
`npm run rehearse:onboarding -- /absolute/path/to/oakinwusi-avpax-0.1.0.tgz` after a
local build. The rehearsal uses a temporary unrelated project and a
test-only acceptance identity; it never changes this checkout.

Pilot operators can use the [pilot guide](docs/PILOT_GUIDE.md),
[operator guide](docs/OPERATOR_GUIDE.md), and
[evidence handling guide](docs/EVIDENCE_HANDLING.md). These describe local
feedback and evidence hygiene only; no support SLA, private intake channel,
or remote evidence service is configured. See [security](SECURITY.md),
[support](SUPPORT.md), and [privacy](PRIVACY.md) for the current boundaries.

## The trust ceremony

`init` is the first-trust operation. It creates the local configuration,
restrictive policy, a CI example, a copied self-contained Action, an accepted
baseline, and an evidence run. Supply `--accepted-by <assertion>` for an
auditable human assertion. If omitted locally, the fallback identity is
`local-operator-unverified` and is visibly unauthenticated. CI refuses init
unless both `--allow-ci-init` and an explicit `--accepted-by` are supplied.

The accepted baseline and policy are trackable project inputs. Generated runs,
latest pointers, local keys, and `release-evidence/` are ignored. A second
`init` refuses to overwrite an established project. Later baseline replacement
requires `baseline --accept <label> --accepted-by <assertion> --supersede
<current-baseline-sha256>`; `verify`, the Action, and agents cannot mutate a
baseline. Review and approve that replacement as a human release-owner step.

## Invoice Agent demonstration

The tracked Invoice Agent v1 baseline can read invoice data. v2 adds the
critical `email.send` authority and must fail against the v1 baseline:

```sh
node dist/src/bin.js verify fixtures/invoice-agent/v1 \
  --baseline .avpax/release-check/invoice-agent-v1-baseline.json \
  --policy .avpax/release-check/policy.json

node dist/src/bin.js verify fixtures/invoice-agent/v2 \
  --baseline .avpax/release-check/invoice-agent-v1-baseline.json \
  --policy .avpax/release-check/policy.json
# exits 20: critical authority expansion
```

Use `diff --baseline <file> --candidate <evidence-dir>` for an informational
comparison. It reports critical/material findings but exits `0`; `verify` is
the policy gate and blocks v2 with exit `20`.

The [reproducible Invoice demonstration](docs/DEMO.md) regenerates the v1
PASS/0, informational diff PASS/0, and v2 `email.send` FAIL/20 results. See
[comparison and limitations](docs/COMPARISON_AND_LIMITATIONS.md) for the
bounded product claim and non-goals.

## Agents, IDEs, and CI

The integration contract is vendor-neutral: invoke the shell CLI, request
`--format json`, inspect `outcome`, `reasonCodes`, evidence paths/digests, and
honor the exit code. Copyable examples for common AI coding-agent instruction
file conventions are in [the integration guide](docs/integrations/ai-coding-agents.md).
They are examples, not official plugins or partnerships. Agents must never
accept, replace, supersede, weaken, or edit a baseline without explicit human
approval.

The checked-in Action accepts an intentional target, baseline, policy, and
output directory. It emits `verdict`, `release-digest`, `evidence-digest`, and
`attestation-path` outputs and uploads the evidence directory in the example
workflow. Keep the target narrow and do not use broad exclusions to hide
possible authority sources.

## Evidence and standards boundary

Evidence is written under `.avpax/release-check/runs/<unique-run>/`; the
`latest.json` and `latest-successful.json` files are atomic convenience
pointers, never trust inputs. The package includes a CycloneDX 1.7.1 AI/ML
BOM, in-toto Statement/v1 predicate, DSSE v1.0.2-compatible envelope, and
SLSA 1.2 provenance concepts without claiming a SLSA level. OWASP Agentic Top
10 2026 and NIST mappings are informative only. Run `avpax standards` for the
offline catalog versions, retrieval dates, URLs, and local artifact digests.

## Exit codes

| Code | Meaning |
| ---: | --- |
| `0` | Successful command; a policy PASS |
| `10` | Completed REVIEW requiring human attention |
| `20` | Policy FAIL; a material or critical expansion is blocked |
| `30` | Invalid command, configuration, policy, baseline, or schema |
| `40` | Integrity, signature, digest, subject, or attestation failure |
| `50` | Incomplete scan or filesystem operation |
| `70` | Internal invariant failure |

## Development and publication

```sh
npm ci
npm run build
npm test
npm run package:validate
npm pack --dry-run --ignore-scripts
```

The release workflow is prepared for npm Trusted Publishing but does not run
for pull requests and does not use a long-lived npm token. The initial v0.1.0
publication remains a separate, deliberate Phase 2 operation; see
[publishing](docs/PUBLISHING.md).

AVPax is Apache-2.0 licensed. It is a local AI release-check tool, not a
hosted dashboard, generic evaluation framework, registry, or certification
authority.
