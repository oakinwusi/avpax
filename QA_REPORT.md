# AVPax v0.1 Launch UX — Final Independent Sol QA

Date: 2026-08-09 (America/New_York)

## Decision

**PASS**

The exact implementation candidate
`0729b2ed11a164e0a1f050b967bb8ad512d94187` satisfies the frozen v0.1 launch
contract with no material defect found. This report supersedes the prior FAIL
reports committed as `85a9f6db82c104f375a50db221698200dcc0746c`
(candidate `780771a065f7c8b2c11f31d390ab72909c76cf55`) and
`121430b45b7b53883292575dee1f2d3d8502c302`
(candidate `57d24aed35279f834c76f241802c613c01e670a7`).

This was independent GPT-5.6 Sol High verification. Product code was not
changed. All execution used a fresh isolated copy or unrelated temporary
projects.

## Candidate and identity

- Branch: `feat/v0.1-launch-ux`
- Tested implementation: `0729b2ed11a164e0a1f050b967bb8ad512d94187`
- Source state before QA: clean
- Source remotes: none
- Package: `avpax@0.1.0`, public access metadata, no `private` flag
- Executables: sole bin `avpax`
- No stale `avpax-ra` or `avpax-release-assurance` package/product alias was
  found outside the historical QA report being superseded.

## Reproduced checks

### Locked build and accumulated suite

- Locked install: PASS (`npm ci`, isolated writable npm cache)
- Build/typecheck and deterministic Action rebuild: PASS
- Full test suite: **63 passed, 0 failed, 0 skipped**
- Independent adversarial harness: **23 groups passed**, covering **40 live
  CLI result envelopes**
- Independent JSON Schema draft 2020-12 compilation: PASS

### Three previously open blockers

1. **Default auto errors — PASS.** With `--format` omitted, non-TTY and CI
   executions each produced exactly one JSON object on stdout for exits 30,
   40, 50, and 70. Every object's `exitCode` matched the process status and
   validated through both the runtime validator and the committed schema.
   Explicit `human`, `json`, and `auto` modes behaved distinctly; a real TTY
   selected human output.
2. **Closed schema/runtime parity — PASS.** Representative results for all
   eight commands and exits 0/10/20/30/40/50/70 validated. Independent probes
   added unknown top-level fields and unknown nested fields in evidence, diff
   summaries, and catalog digests; both the JSON Schema and runtime validator
   rejected them.
3. **Informational diff — PASS.** Invoice v1-to-v2 `diff` reported critical
   findings and reason code `authority.critical-expansion` while returning
   outcome `PASS`, result `exitCode: 0`, and process exit 0. `verify` against
   the same v1 baseline returned `FAIL`/20.

### Launch and trust behavior

- Packed `avpax init` and installed `avpax verify` defaulted to the current
  directory; `verify .` also worked.
- Immediate unchanged verification returned PASS/0.
- Repeated bare verification created distinct immutable evidence run paths.
- Bare init recorded the visibly unauthenticated fallback
  `local-operator-unverified`, the explicit label `initial-baseline-via-init`,
  and all required digests.
- Incomplete init returned REVIEW/10, retained its auditable accepted baseline,
  wrote `latest-attempt`, and did not create or advance `latest-successful`.
- Second init refused with exit 30 and did not alter the baseline.
- CI init refused unless both `--allow-ci-init` and explicit `--accepted-by`
  were supplied.
- Baseline replacement refused missing supersession metadata (30), rejected an
  incorrect compare-and-swap digest (40), and recorded the exact predecessor
  digest plus acceptance metadata on a valid replacement.
- Missing-baseline verification returned REVIEW/10 with a complete evidence
  path and manifest digest, updated `latest-attempt`, and did not create
  `latest-successful`.
- Atomic init preflight preserved a hostile pre-existing managed target without
  partial writes. A forced mid-transaction permission failure returned 70,
  removed only files created by the failed attempt, and preserved an unrelated
  unmanaged file.
- `latest-successful` advanced only on PASS and stayed unchanged after REVIEW
  and FAIL; `latest-attempt` advanced for each attempt.
- Evidence-bound signed attestation verification passed offline. Accumulated
  integrity, malformed-input, path/key, redaction, determinism, and evidence
  attacks remained green in the full suite.

### Output, CLI, Action, and integrations

- Every promised command emitted a schema-valid result: `init`, `scan`,
  `baseline`, `verify`, `diff`, `keygen`, `verify-attestation`, and `standards`.
- Stable exits reproduced: 0, 10, 20, 30, 40, 50, and 70.
- JSON mode emitted one object on stdout; diagnostics remained on stderr.
- Human output was materially distinct from JSON output.
- The packed, copied, dependency-free Action bundle independently produced:
  PASS/0, REVIEW/10, and FAIL/20, with matching `verdict`, release digest, and
  evidence digest outputs.
- Bundle freshness matched the current core aside from the intentional local
  import rewrite used by the self-contained bundle.
- Documentation and all integration snippets use the vendor-neutral shell +
  JSON + exit-code contract and reserve baseline acceptance/replacement for a
  human release owner. No vendor runtime dependency or partnership claim was
  found.
- Claims remain bounded: AVPax does not claim comprehensive discovery,
  generated or executed application tests, HTML reporting, certification, or
  official IDE partnerships.

## Deterministic package audit

Pristine packaging and packaging after the full test run were byte-identical:

- File count: **67**
- Size: **188,542 bytes**
- Unpacked size: **949,157 bytes**
- SHA-1: `9f75d223f5b416c13e7626a941944cdd8ff0a08d`
- SHA-256: `907da92b6d84b04cd871de4a2a87e277cf5d252e931e10b58b649fe7595c8318`

The tarball contained the CLI/runtime, closed result schema, standards/schema
assets, fixtures, documentation/templates, and self-contained Action. It did
not contain generated `.avpax` state, pointers, node_modules, caches, tarballs,
private keys, QA temporary paths, or stale build artifacts. Independent
injection checks proved that root key-like, tarball, and `.avpax` files remain
outside the packlist and that a stale packaged `dist` bundle makes validation
fail closed.

## Public registry limitation

A read-only lookup of `avpax` on the public npm registry returned **404 Not
Found** on 2026-08-09. The package name/bin selection and packed/local `npx`
execution are ready, but the exact public command `npx avpax ...` will not work
for ordinary users until a separately authorized npm publication occurs. No
publication, remote creation, push, tag, merge, rename, or other external state
change was performed during this QA.

## Release conclusion

The candidate is ready for the separately authorized branch integration,
public repository creation, and npm publication workflow. Those launch actions
are outside this QA result and remain unexecuted.
