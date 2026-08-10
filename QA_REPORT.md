# AVPax v0.1 launch-contract QA report

Status: **FAIL**

Tested candidate: `780771a065f7c8b2c11f31d390ab72909c76cf55`
on `feat/v0.1-launch-ux`. The starting repository was clean, had no remote,
and matched the requested commit. Product code was not modified during QA.

## Reproduced passing behavior

- Fresh `npm ci` with an isolated writable cache: PASS.
- TypeScript build and Action build check: PASS.
- Existing suite: **55 passed, 0 failed**.
- Package identity: `avpax@0.1.0`, public access, sole `avpax` bin: PASS.
- Local packed-package `npx --no-install avpax init`, bare `verify`, and
  `verify .`: PASS/0 in an unrelated project.
- Repeated bare verification: PASS/0 with distinct evidence run paths.
- First baseline records the release, evidence, policy, config, catalogs,
  detector, tool-build, acceptance label, and visible
  `local-operator-unverified` fallback assertion.
- Second init and verify do not mutate the accepted baseline.
- CI init requires both `--allow-ci-init` and an accepted-by assertion:
  missing either returns 30; both return 0.
- Baseline replacement requires acceptance fields and compare-and-swap:
  missing `--supersede` returns 30, mismatch returns 40, exact digest returns 0.
- Invoice v1 against v2 `email.send`: FAIL/20 with
  `authority.critical-expansion`.
- Observed stable exits: 0, 10, 20, 30, 40, 50, and 70.
- Explicit human output is on stderr with empty stdout; non-TTY/CI auto output
  is JSON; TTY auto output is human.
- After an ordinary PASS followed by FAIL/20, `latest-successful.json` remains
  unchanged and `latest-attempt.json` points to the failed run.
- Generated workflow/Action can run the unchanged initialized fixture and
  emits its four declared outputs.
- Core has no IDE/vendor runtime dependency. Claims remain non-certifying and
  do not promise generated tests, application test execution, or HTML reports.

The npm registry returned 404 for `avpax` on 2026-08-09. Exact public
`npx avpax` therefore remains unavailable until separately authorized
publication; local package/bin selection was verified without publication.

## Launch blockers

### L1 — Incomplete init reports contradictory exits and marks REVIEW evidence successful

Severity: **critical launch blocker**.

With a project containing `Function('return 1')()`, run:

```sh
avpax init . --accepted-by qa --format json
echo $?
cat .avpax/release-assurance/latest-successful.json
```

Expected: REVIEW with process exit 10; no latest-successful pointer may be
created or advanced.

Actual: stdout says `outcome: "REVIEW"` and `exitCode: 10`, but the process
returns **0**. `latest-successful.json` is created and points to evidence whose
`decision.json` is REVIEW/10. Even complete init reports PASS/0 while its bound
initial evidence decision is REVIEW/10 (`baseline.missing`). A direct `scan`
of the same dynamic project also reports PASS/0 while its structured coverage
is incomplete.

Affected file: `packages/release-core/src/cli.ts` (`init`).

### L2 — The stable JSON v1 contract is neither closed nor implemented consistently

Severity: **critical launch blocker**.

The committed `schemas/cli-result.v1.schema.json` has
`additionalProperties: true`, is not used for runtime validation, and defines
only a small subset of the frozen envelope. Actual verify PASS/REVIEW/FAIL
objects omit required `summary`; they also omit the promised normalized
baseline digest, structured coverage, change counts, and next action. `diff`
omits outcome, exit code, reason codes, and summary and emits string
`schemaVersion: "1"`. Paths are absolute rather than stable relative POSIX
paths. `keygen --format json` is rejected with exit 30 because `format` is not
an allowed keygen option.

Reproductions:

```sh
avpax verify . --format json
avpax diff --baseline .avpax/release-assurance/baseline.json --format json
avpax keygen --name qa --output-dir /tmp/qa-key --passphrase qa --format json
```

Expected: one object conforming to one recursively closed v1 schema for every
command and outcome. Actual: verify and diff do not validate against the
committed schema; keygen rejects the format flag.

Affected files: `packages/release-core/src/cli.ts`, `src/bin.ts`,
`schemas/cli-result.v1.schema.json`.

### L3 — Packaging is workspace-state dependent and the hygiene check is ineffective

Severity: **critical launch blocker**.

From a pristine exact archive, repeated pack produced 65 files:

- SHA-1: `9003ee9bfeb29095c5842ee74bd7170d1815a8c0`
- SHA-256: `867c8d35b25cccb3c3b1583108ba4ebe228e203fd0f07d64613b6fc9676ebd3d`

After the required 55-test suite, pack produced 71 files:

- SHA-1: `945e61a5a31ccd6827afe9a8f36317c5953cb8ab`
- SHA-256: `0230b26be8c90d1a74737dc7bfc8335753a0a6a42fb1c2db2b693f5801ce3c70`

The extra files are fixture `.avpax/release-assurance/latest*.json` pointers
containing absolute temporary paths. Additionally, placing either
`dist/stale-launch-artifact.txt` or `dist/qa-private.pem` before pack succeeds
and includes that file. There is no clean script; prepack does not clean dist;
`validate-package.mjs` only scans the Action directory rather than the package
file set.

Expected: identical clean contents independent of prior tests/builds, with
stale outputs and key-like files rejected. Actual: contents and hashes vary and
key-like/stale dist files are accepted.

Affected files: `package.json`, `.gitignore`, `scripts/validate-package.mjs`,
package build/pack workflow, and fixture test cleanup.

### L4 — Initialized projects use a stale self-contained Action bundle

Severity: **high launch blocker**.

The Action entrypoint uses the current built core only when repository `dist`
exists. `init` copies the Action into an unrelated project where that path does
not exist, so it falls back to `bundle/cli.js`. That bundle still contains
`only --format json is supported` and the legacy fixed
`.avpax/release-assurance/run` behavior; it does not contain init trust,
supersede, latest-successful, or the stable result envelope. The build script
does not rebuild it from current source; it merely copies the stale bundle to a
second filename.

Expected: self-contained Action and installed CLI execute the same engine and
result contract. Actual: initialized applications execute the legacy bundled
CLI. The unchanged demo still happens to PASS, so existing tests do not catch
the divergence.

Affected files: `.github/actions/avpax-release-gate/index.js`,
`.github/actions/avpax-release-gate/bundle/cli.js`,
`.github/actions/avpax-release-gate/bundle/index.js`,
`scripts/build-action.mjs`.

### L5 — Init preflight is non-atomic and can mutate a project before refusal

Severity: **high**.

Create a project with `.avpax/release-assurance/baseline.json` and policy but
without `avpax.release.yaml`, then run init. It returns 30 for the existing
baseline only after creating config, workflow, Action files, baseline example,
and overwriting policy.

Expected: all collision/trust preflight checks occur before any write, or a
documented resumable transaction preserves prior files. Actual: failed init
partially mutates the project and overwrites policy.

Affected file: `packages/release-core/src/cli.ts` (`init`).

### L6 — Attempt pointers and baseline lineage are incomplete

Severity: **medium**.

`verify . --format json` without a baseline creates a complete REVIEW evidence
run but returns no evidence path and does not create `latest-attempt.json`.
Successful compare-and-swap baseline replacement does not record the frozen
`supersedesBaselineDigest` lineage field.

Affected files: `packages/release-core/src/cli.ts`, baseline schema/runtime
contract, and pointer handling.

### L7 — Agent guidance and launch tests are incomplete

Severity: **medium**.

No launch-specific tests were added; the 55-test suite predates this launch UX
and misses every blocker above. Some templates, especially the Windsurf
example, do not explicitly forbid accepting/replacing baselines without human
approval as required. The internal tool-build seed also retains the stale
`avpax-release-assurance-build-0.1.0` identifier.

Affected files: `tests/`, `templates/integrations/`, and
`packages/release-core/src/index.ts`.

## Required remediation and retest

1. Make init a preflighted transaction; make its process exit, JSON result,
   bound evidence decision, and pointers agree. Never advance successful
   pointers for REVIEW.
2. Implement one typed, recursively closed, runtime-validated CLI result for
   every command and all PASS/REVIEW/FAIL/error paths; support format on every
   command.
3. Add deterministic cleaning and validate the exact npm packlist. Exclude
   generated fixture pointers and reject key-like, cache, archive, and stale
   build files.
4. Rebuild the Action bundle deterministically from the current core and test
   the copied Action in a clean unrelated project.
5. Record baseline supersession lineage and update attempt pointers for every
   completed evidence run.
6. Add launch-specific tests for all reproductions above and make every agent
   template state the human-only baseline rule.

Independent Sol acceptance must be repeated on the remediated commit. No
merge, remote creation, push, tag, publication, rename, or external mutation
was performed in this QA phase.
