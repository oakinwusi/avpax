# AVPax Phases 3–5 implementation specification

Status: frozen local-build contract. This document is implementation scope for
the sequential Luna work and is not a release, publication, or trust
acceptance.

## Global constraints

AVPax remains a local, deterministic, offline-first AI release-check CLI. Do
not add a hosted scanner, SaaS service, telemetry, accounts, cloud storage,
registry, dashboard, generic evaluation framework, target-code execution, or
vendor-specific runtime integration. The shell CLI, stable JSON result, and
exit codes remain the only integration boundary.

No automated flow may accept, replace, supersede, weaken, or edit a baseline.
Test-only temporary projects may use an explicit identity such as
`rehearsal:test-only`; the repository root baseline remains untrusted until a
maintainer performs the separate acceptance ceremony. No implementation may
invent a maintainer identity or claim control of `raw.githubusercontent.com/oakinwusi/avpax/main/spec`.

Human claims must remain bounded: AVPax does not guarantee security, safety,
completeness, compliance, or certification; does not generate or run target
application tests; does not produce an HTML report; and has no official IDE or
agent partnership. `QA_REPORT.md` is historical evidence and must not be
rewritten during Luna implementation. Final Phase 5 Sol QA may create a
clearly superseding report.

Each phase is local-only, reversible, and must stop on a failed prerequisite.
Luna must not stage, commit, push, tag, release, publish, create or merge a
PR, alter external settings, or change the predecessor repository.

## Phase 3 — distribution and onboarding readiness

### Outcome and non-goals

A developer or coding agent can use an exact locally packed AVPax artifact in
an unrelated project without registry access, initialize a test project, run
`avpax verify`, `avpax verify .`, and the bare forms, consume human or JSON
results, and use the copied self-contained Action and workflow. The workflow
must remain vendor-neutral and honest before npm publication.

This phase does not publish npm, test a live runner, add discovery features,
or automate trust decisions.

### Files

Add:

- `docs/GETTING_STARTED.md`
- `docs/integrations/github-actions.md`
- `docs/integrations/ci-shell.md`
- `examples/consumer/minimal-agent/package.json`
- `examples/consumer/minimal-agent/avpax.release.yaml`
- `templates/integrations/generic-agent.md`
- `templates/integrations/github-actions-avpax.yml`
- `templates/integrations/ci-shell.md`
- `scripts/rehearse-onboarding.mjs`
- `scripts/validate-docs.mjs`
- `tests/phase3-distribution.test.mjs`

Change only as required:

- `README.md`
- `docs/integrations/ai-coding-agents.md` and existing snippets
- `package.json` and `package-lock.json`
- `scripts/validate-package.mjs`
- `.github/workflows/ci.yml`

### Dependency and package contract

There are no runtime imports of `undici-types`. Remove it from
`package.json.dependencies` and reconcile the lockfile so it remains only in
the development graph. Introduce no replacement runtime dependency. A local
tarball install must not contact the registry for runtime packages.

Add clear scripts named `rehearse:onboarding`, `validate:docs`, and
`validate:distribution`. Keep rehearsal scripts, tests, the minimal consumer,
and internal phase evidence out of the npm `files` list. Package consumer
getting-started/integration docs, copyable templates, schemas, the
self-contained Action, and the existing Invoice fixtures.

### Rehearsal contract

`rehearse-onboarding.mjs` accepts one exact local tarball path, creates a fresh
temporary unrelated project, and installs the tarball with scripts disabled,
an isolated cache, and a deliberately invalid registry or equivalent
fail-closed offline setting. It must:

1. run `init --accepted-by rehearsal:test-only`;
2. run bare `verify` and `verify .`;
3. validate human and JSON output against the committed schema;
4. run verification twice and prove distinct immutable evidence paths;
5. run the generated copied Action and compare verdict/digest outputs;
6. prove the accepted baseline digest did not change; and
7. leave the source tree untouched, retaining only its temporary workspace.

If npm cannot install a local tarball under the offline setting, the rehearsal
must fail rather than silently use a registry or source fallback.

### Acceptance and stop conditions

- Clean locked install, build, and full test suite pass.
- Local tarball install succeeds without registry access.
- `init`, bare `verify`, `verify .`, human output, JSON output, and stable
  exits remain correct.
- The copied Action is self-contained and produces matching verdicts/digests.
- Evidence run paths are distinct; baseline bytes and digest are unchanged.
- Documentation validator finds no stale terminology, unsupported claims, or
  unconditional public `npx` instruction.
- Two packs are byte-identical and contain no cache, key, evidence, temporary
  path, or stale product material.

Stop on lockfile drift, network access, baseline mutation, Action/source
fallback, package nondeterminism, or misleading publication language.

### Luna and Sol gates

Luna adds the phase files, corrects dependency classification, implements the
offline rehearsal, updates package validation/CI, and runs clean build,
tests, pack audits, and unrelated-project checks. Sol independently repeats
the clean install, offline tarball flow, command forms, schema validation,
Action behavior, baseline immutability, and package audit before Phase 4.

## Phase 4 — proof and visibility launch kit

### Outcome and non-goals

A reader can regenerate a compact Invoice Agent demonstration proving v1
PASS/0, informational diff PASS/0 with findings, and v2 `email.send`
FAIL/20. The repository contains honest launch narrative and draft material.

Do not add HTML output, fabricated screenshots, benchmarks, adoption numbers,
endorsements, certificates, security guarantees, or outbound publication.

### Files

Add:

- `docs/DEMO.md`
- `docs/COMPARISON_AND_LIMITATIONS.md`
- `scripts/generate-launch-kit.mjs`
- `scripts/validate-launch-kit.mjs`
- `tests/phase4-launch-kit.test.mjs`
- `artifacts/launch/invoice-demo/README.md`
- `artifacts/launch/invoice-demo/transcript.txt`
- `artifacts/launch/invoice-demo/v1-result.json`
- `artifacts/launch/invoice-demo/diff-result.json`
- `artifacts/launch/invoice-demo/v2-result.json`
- `artifacts/launch/invoice-demo/manifest.json`
- `launch/ANNOUNCEMENT_DRAFT.md`
- `launch/RELEASE_NOTES_V0.1.0_DRAFT.md`
- `launch/DISCUSSION_PROMPT.md`
- `.github/ISSUE_TEMPLATE/bug-report.yml`
- `.github/ISSUE_TEMPLATE/feature-request.yml`
- `.github/ISSUE_TEMPLATE/config.yml`
- `.github/DISCUSSION_TEMPLATE/avpax-feedback.yml`

Change `README.md`, package scripts, and package validation only as needed.

### Artifact contract

The launch-kit generator uses a temporary fixture and explicit
`demo:test-only` acceptance assertion. It records normalized terminal and
machine summaries derived from actual commands. Volatile paths and run IDs may
be replaced by documented placeholders; verdicts, exits, reason codes,
authority counts, and digests must not be fabricated. No HTML artifact is
allowed because the current product does not generate HTML.

Launch artifacts, drafts, templates, generators, and tests are repository-only
unless a later package decision explicitly includes a consumer document.

### Acceptance and stop conditions

- Two clean generations are byte-identical.
- Every artifact digest is covered by the manifest.
- v1 PASS/0, diff PASS/0 with findings, and v2 FAIL/20 are reproduced.
- No secrets, absolute paths, timestamps, unsupported claims, or hidden source
  dependencies appear.
- README links and limitations are accurate; package excludes internal launch
  artifacts.

Stop on nondeterministic output, unsupported claims, raw evidence leakage, or
any need to invent a result.

Luna generates and validates the kit and adds permanent tests. Sol regenerates
it independently, checks exact exits/digests, claims boundaries, links,
package exclusions, and secret/path hygiene.

## Phase 5 — pilot and operator readiness

### Outcome and non-goals

A bounded pilot participant can install locally, understand first trust, run
PASS/REVIEW/FAIL, consume human/JSON output, use CI, handle evidence safely,
and provide structured feedback. There is no hosted intake, SLA, live
credential flow, telemetry, or remote evidence service.

### Files

Add:

- `SECURITY.md`, `SUPPORT.md`, and `PRIVACY.md`
- `docs/PILOT_GUIDE.md`, `docs/OPERATOR_GUIDE.md`, and
  `docs/EVIDENCE_HANDLING.md`
- `docs/pilot/SUCCESS_CRITERIA.md`
- `docs/pilot/FEEDBACK_TEMPLATE.md`
- `docs/pilot/INCIDENT_CHECKLIST.md`
- `docs/pilot/RELEASE_CHECKLIST.md`
- `fixtures/uncertain-agent/agent.js`
- `fixtures/uncertain-agent/package.json`
- `fixtures/uncertain-agent/avpax.release.yaml`
- `scripts/rehearse-pilot.mjs`
- `scripts/validate-pilot-kit.mjs`
- `tests/phase5-pilot.test.mjs`

Change README, package metadata, CI, and package validation only as needed.

### Rehearsal and claims contract

The pilot rehearsal runs in temporary local directories and proves packed
install, explicit test-only init, human/JSON PASS, REVIEW/10 for incomplete
coverage, Invoice v2 FAIL/20, repeated evidence, copied Action tri-state,
offline signing/verification, and tamper failure/40. Verification and the
Action must never mutate a baseline.

Documents state that AVPax sends no telemetry and keeps evidence local unless
an operator shares it, while warning that evidence can still be sensitive.
They promise no support SLA and invent no contact address or maintainer
identity. Public security intake remains deferred until configured.

Consumer operator/privacy/security documents may be packaged; rehearsal
scripts, tests, feedback processing, and internal pilot artifacts remain
repository-only.

### Acceptance and stop conditions

- Clean pilot rehearsal proves all advertised exits and output forms.
- CLI and Action verdicts agree.
- Offline attestation passes and tampering fails closed.
- Baseline and catalogs remain immutable.
- No network request, credential, telemetry sink, or unsupported support claim
  is introduced.
- Package remains deterministic and hygienic.
- Final Sol QA independently reproduces all prior tests plus pilot tests and
  writes the superseding QA report.

Luna implements the kit and local rehearsal, then stops. Sol performs the
final release-correctness audit; no public action follows automatically.

## Dependencies and deferred gates

Phase 3 must pass Sol before Phase 4 generation. Phase 4 must regenerate from
the Phase 3 artifact. Phase 5 consumes both and cannot weaken either.

The following require later explicit user control: root baseline identity and
acceptance, `raw.githubusercontent.com/oakinwusi/avpax/main/spec` control or a replacement predicate URI, legal/business
claim review, Git staging/commit/push/PR/merge, GitHub authentication,
environment/settings and private security intake, tag/release creation, npm
bootstrap publication/2FA/Trusted Publisher setup, and all public posting,
outreach, support addresses, or account-specific identity.
