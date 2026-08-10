# AVPax v0.1 Launch UX — Independent Sol QA

## Superseding result

**Verdict: FAIL**  
**QA date:** 2026-08-09 (America/New_York)  
**Tested implementation:** `57d24aed35279f834c76f241802c613c01e670a7`  
**Branch:** `feat/v0.1-launch-ux`

This report supersedes the earlier FAIL report committed as
`85a9f6db82c104f375a50db221698200dcc0746c`, which tested implementation
`780771a065f7c8b2c11f31d390ab72909c76cf55`. The remediation fixed every
previously reproduced first-trust, pointer, packaging, Action-bundle, and
baseline-lineage blocker. Three material launch-contract defects remain in the
typed output boundary.

QA was run from an isolated clone of the exact implementation commit. Product
code was not edited. No remote, publication, tag, merge, rename, or Trash
operation was performed.

## Blocking findings

### LUX-RETEST-001 — Default `auto` mode drops JSON for pre-emission errors

**Severity:** High  
**Affected file:** `src/bin.ts`

The default output mode is contractually `auto`. A successful command in a
non-TTY or CI process emits JSON, but a command-line/configuration failure that
occurs before the command renderer runs emits no stdout object unless the user
explicitly wrote `--format json` or `--format auto`.

Reproduction using the packed executable from a non-TTY process:

```sh
avpax verify --unknown-option x
```

Actual: process exit `30`, empty stdout, and
`avpax: unknown option --unknown-option` on stderr. `CI=1` has the same result.

Expected: because omitted `--format` means `auto`, non-TTY and CI execution must
emit exactly one schema-valid JSON result on stdout, retain diagnostic text on
stderr, and exit `30`.

Cause: the top-level rejection path selects JSON only when the request text is
explicitly `json`, or explicitly `auto` in a non-TTY/CI context. It does not
treat an omitted format as `auto`.

### LUX-RETEST-002 — Agent result schema/runtime boundary is not recursively closed or fully enforced

**Severity:** High  
**Affected files:** `schemas/cli-result.v1.schema.json`,
`packages/release-core/src/cli.ts`, `src/bin.ts`

All generated result samples tested in explicit JSON mode validate against the
committed schema. The security contract itself is nevertheless not closed:

- `surfaceChanges[].before` and `.after` accept arbitrary nested fields;
- `localArtifactDigests.catalogs` is open;
- `limitations` has no item contract;
- the runtime validator checks only a shallow subset of the committed schema;
- top-level error envelopes emitted by `src/bin.ts` bypass the runtime result
  validator entirely.

Independent reproduction: generate the valid Invoice v2 `diff` JSON, add
`surfaceChanges[0].before.unexpectedSecurityField = true`, then validate it with
an independent JSON Schema 2020-12 validator. The committed schema returns
valid with no errors.

Expected: recursively close all security/agent-facing nested result structures,
and validate every result—including exits `30`, `40`, `50`, and `70`—against
the same complete runtime contract before writing stdout.

### LUX-RETEST-003 — `diff` JSON contradicts the shell and frozen CLI contract

**Severity:** High  
**Affected file:** `packages/release-core/src/cli.ts`

The frozen Phase 1 contract says `diff` reports findings without a policy
verdict, and returns `0` when the diff operation succeeds. For the Invoice v2
candidate, the process correctly returns `0`, but its typed JSON says:

```json
{"command":"diff","outcome":"FAIL","exitCode":20}
```

The same invocation includes the expected critical `email.send` change data.
This makes shell automation and JSON/agent automation disagree about the same
command.

Expected: a successful informational `diff` result must report command success
and exit `0`, while carrying critical/material findings in its change fields;
it must not invent a gate verdict.

## Independently reproduced passes

- Repository started clean at the exact hash and branch, with no remotes.
- Package identity is `avpax@0.1.0`, it is not private, and `avpax` is the sole
  executable. No confusing `avpax-ra` package/bin alias remains.
- Locked clean install succeeded in the isolated copy; build/typecheck passed.
- Full repository suite: **60/60 passed**, 0 failed/skipped/cancelled.
- Packed CLI in an unrelated project:
  - `npx --no-install avpax init --accepted-by qa:sol` -> PASS/0;
  - bare `npx --no-install avpax verify` -> PASS/0;
  - installed `avpax verify .` -> PASS/0;
  - repeated default verification created distinct immutable evidence runs.
- Explicit `--format human` is materially distinct (human status on stderr);
  explicit `--format json` emits one JSON object on stdout. Explicit JSON
  samples for PASS/0, REVIEW/10, FAIL/20, invalid/30, integrity/40,
  incomplete/50, internal/70, and `diff` all parsed and validated independently.
- TTY `auto` selected human output; non-TTY/CI successful commands selected
  JSON. The remaining pre-emission error defect is LUX-RETEST-001.
- Initial baseline acceptance recorded explicit acceptance data and all bound
  digests. The fallback is visibly `local-operator-unverified` in the baseline
  and human output.
- Incomplete `init` preserved an explicit auditable baseline, returned
  REVIEW/10 at both result and process layers, wrote `latest-attempt`, and did
  not create/advance `latest-successful`.
- Second `init` refused mutation. CI init required both `--allow-ci-init` and an
  explicit accepting assertion.
- Baseline replacement refused omission (`30`) and wrong compare-and-swap
  digest (`40`) without mutation; the exact digest succeeded and recorded
  `supersedesBaselineDigest`, new `acceptedBy`, and the acceptance label.
- Missing-baseline verification returned REVIEW/10 with an evidence path and
  manifest digest, updated `latest-attempt`, and did not create
  `latest-successful`.
- PASS, REVIEW, and FAIL pointer semantics held. Pointers were relative,
  project-contained JSON hints; failed/reviewed runs did not advance the last
  successful pointer.
- Init preflight against a hostile managed target made no partial change and
  preserved unmanaged files. A forced mid-write permission failure rolled back
  config, policy, Action, workflow, baseline, evidence, and state files while
  preserving the unmanaged marker.
- Invoice v1 baseline vs v2 detected `email.send` as critical and returned
  FAIL/20 with `authority.critical-expansion`.
- The self-contained copied Action returned PASS/0, REVIEW/10, and FAIL/20,
  propagated exits, and emitted verdict, release digest, evidence digest, and
  attestation-path outputs. Rebuilding left the committed bundle unchanged.
- IDE/agent integration is shell + JSON + exits, has no vendor runtime
  dependency, makes no partnership/plugin claim, and every shipped integration
  template keeps baseline acceptance/replacement under human control.
- README and integration docs explicitly disclaim comprehensive discovery,
  generated/executed application tests, HTML reports, certification, and
  official vendor partnerships.

## Package reproducibility and hygiene

Both the pristine build pack and the post-test pack produced the same 67-file
tarball:

- npm SHA-1: `8c8f6bf46d60bd88acd9e30ffdeb1f93bc901008`
- SHA-256: `2d11e3c35bdbde34a380faf9609dfcccddea2f8127771b7366d2d69a3ff8e1af`
- packed size: 179,943 bytes
- unpacked size: 896,424 bytes

The tarball contained no generated `.avpax` fixture state, pointers,
`node_modules`, caches, tarballs, private keys, key-like files, or QA temporary
paths. An injected stale `dist/stale-launch-artifact.txt` and injected
`dist/qa-private.pem` each caused package validation to fail closed. An
arbitrary root private-key-like file was excluded from the packlist. Required
runtime, schemas, catalogs, fixtures, docs, templates, and Action files were
present.

## Public registry fact and launch boundary

On 2026-08-09, read-only `npm view avpax version --json` returned npm `E404`:
`avpax@*` is not published in the public registry. The package is locally
packable/installable and its name/bin selection is ready, but exact public
`npx avpax ...` remains unavailable until a separately authorized npm publish.

## Bounded remediation handoff

1. Make omitted `--format` behave exactly like `--format auto` in the top-level
   error path; add non-TTY and CI regression tests for invalid and internal
   errors without an explicit format flag.
2. Recursively close `cli-result.v1`, use canonical reusable definitions for
   surfaces/catalog maps/limitations, and make both normal and error emission
   pass through one complete runtime validator. Add independent negative tests
   for nested unknown/type-invalid fields.
3. Make successful `diff` emit `SUCCESS`/`0` with no gate verdict while
   preserving its change/materiality payload; assert process/result consistency.

Independent Sol QA must rerun after remediation. The candidate is not approved
for launch or publication by this report.
