# Final Sol High QA Report — AVPax Release Check Post-Acceptance

## Decision

**PASS — local technical release-candidate readiness after explicit package-baseline acceptance.**

This report supersedes the pre-acceptance QA report. The user explicitly accepted the exact displayed package baseline. No staging, commit, push, pull request, merge, tag, release, npm publication, or external setting change occurred during this verification.

## Scope and protected state

- Independent QA date: 2026-08-13.
- Repository: `/Users/gates/DxzProjects/OpenSrc Projects/avpax`.
- Isolated verification workspace: `/private/tmp/avpax-postaccept-final-sol.zb8BFE/repo`.
- Fresh unaccepted candidate: `/private/tmp/avpax-postaccept-final-sol.zb8BFE/final-candidate`.
- Branch: `feat/phase-1-prelaunch-polish`.
- HEAD: `37e9e5daaeb011821ba751d5c491fde0319c83ff`.
- Git index: empty.
- `git diff --check`: PASS.
- `QA_REPORT.md` pre-verification SHA-256: `f4d5a4d46ad179d6ec746f96eda459fca3a5f8eae859c23dcb5e3a2f6671f171`.
- `package-lock.json` SHA-256: `978ececdf97d3f404815fa93136a1b180920991aba7b0d6c76d4808a5b33675b`.
- Source fixture `.avpax` residue: none.

## Accepted baseline

Canonical active package baseline: `.avpax/release-check/baseline.json`.

- Canonical SHA-256: `09127d14756a2fc1d95af95f742bce69c1b3d3746b9d750ec2ebccac348784f9`.
- Reconstructed byte-for-byte using AVPax’s baseline command from the independently verified candidate evidence: PASS.
- Closed runtime schema validation: PASS.
- Unknown/extra fields: none.
- `acceptedBy`: `oakinwusi`.
- `acceptanceLabel`: `avpax-0.1.0-package`.
- `acceptedAt`: `deterministic`.
- `supersedesBaselineDigest`: `null`.
- Release digest: `d7af75786aa7fe80f61b1029d45da0f22d092bb9832b7b2d2276c5591c539dde`.
- Authorities: exactly four, matching the accepted candidate field-for-field.
- Surfaces: zero.
- Authority-manifest digest: `76e716c135dbc1ac9627eb50b52182febd4bae36578a345c219f800f8f159d94`.
- Surface-manifest digest: `ada901f58464915a54062c157f7b780666d50c412c36ad0e676e21354824c889`.
- Accepted candidate evidence-manifest digest: `88deb9121b75b92c1d757e659959d97d65ab945033d0b2092704690d255970e9`.
- Config digest: `4cbf8ddaef2406fef44f473bbe9c273b59bcc7a48304a9f04fedd96af24c042d`.
- Policy digest: `166d451adfe2459e25516e3bc127442d6721b5d0a9b2c2f57f1f458acbc71913`.
- Schema-catalog digest: `6f0ae3001670da0e2009dfc4675ddd9823193de4cf0ea3a4a5989f80f4d643a7`.
- Detector: `node-runtime-contract-v1`.
- Tool-build digest: `1e2e933cc2ee25f1908d35edcb78356dc978a4fbce2f958bf646486bc74758de`.
- Active package baseline count: one. The Invoice baseline remains a distinct explicit demo fixture.

The accepted baseline remained byte-identical before and after all checks.

## Tests and validators

- Focused post-acceptance matrix: **27/27 PASS**.
- Full suite: **113/113 PASS**; zero failures, skips, cancellations, or todos.
- Documentation validator: PASS; 9 onboarding documents/templates.
- Launch-kit validator: PASS; 6 files.
- Pilot validator: PASS; 13 pilot files and package boundary.
- Package validator: PASS.
- Graph, catalog, raw GitHub schema namespace, Acorn, terminology, claims, standards, onboarding, launch, pilot, signal, rollback, fixture-integrity, and prior tamper contracts: PASS.

The four post-acceptance tests distinguish repository state from isolated state:

- The canonical repository baseline is required, schema-validated, and pinned by exact SHA-256 and accepted identity/label.
- Explicit missing-baseline behavior uses a guaranteed nonexistent temporary path.
- Generated package subjects and candidates still forbid `.avpax`.
- Candidate review/evidence remains unaccepted and contains no `acceptedBy`.

## Package and executable graph

Fresh package:

- Identity: `avpax@0.1.0`.
- Files: 96.
- Size: 338342 bytes.
- Unpacked size: 1612726 bytes.
- Sole binary: `avpax -> dist/src/bin.js`.
- Runtime dependencies: none.
- SHA-1: `6b020385f9ef919f2d907d312471319970b8b9ff`.
- SHA-256: `f03493b66c7305fb871aef996711a1c6f8b8d30a6eb82bbfda2c9b443b05850e`.
- npm integrity: `sha512-e90YzCF4WbiqKEmM73rY6B6Os6uHcPvCz0US58+Y9ueXG8h5uJVSwi37DoPcqELcU7Nf7587jrv1oyUieppVEw==`.
- Packaged baseline, `.avpax`, QA report, internal candidates, caches, keys, and generated evidence: absent.
- Executable graph: 10/10 reachable from manifest-derived package and Action entrypoints.
- Acorn: pinned 8.15.0 with MIT license; parser copies remain inside the immutable runtime roots; no fallback or exemption.

## Accepted-baseline lifecycle

Direct verification of the exact extracted package:

- Verdict: PASS.
- Exit: 0.
- Coverage: complete; zero gaps.
- Release digest: `d7af75786aa7fe80f61b1029d45da0f22d092bb9832b7b2d2276c5591c539dde`.
- Authority changes: zero; all four records are unchanged.
- Surface changes: zero.
- Fresh evidence-manifest digest: `e181ad0994421c9d140be3ec924e5e419c9da018db5dc59d939f9289624dbc22`.

Packaged GitHub Action:

- Verdict: PASS.
- Exit: 0.
- Release digest: exact match.
- Evidence digest: `e181ad0994421c9d140be3ec924e5e419c9da018db5dc59d939f9289624dbc22`.

Offline signing:

- Encrypted Ed25519 key generation: PASS; private key owner-only.
- Signed verification: PASS/0.
- Subject-bound offline attestation verification: PASS/0.
- Evidence mutation: exit 40.
- Signature mutation: exit 40.
- Explicit nonexistent baseline: REVIEW/10 with `baseline.missing`.

Fresh candidate isolation:

- Files indexed: 96.
- Release digest: exact accepted digest.
- Authorities: four.
- Surfaces: zero.
- Coverage: complete under `node-runtime-contract-v1`.
- Canonical subject contains no `.avpax`.
- Review/evidence contains no `acceptedBy`.

## Claims and limitations

AVPax provides deterministic Release Check results and inspectable local evidence. It does not claim assurance, certification, comprehensive discovery, security or safety guarantees, legal compliance, endorsement, warranty, or standards certification. Complete coverage remains bounded by the declared static runtime model.

Candidate publication uses a cooperative same-parent reservation plus repeated identity/absence checks and atomic directory rename. Node.js does not provide a portable directory rename-no-replace primitive, so a hostile non-cooperating local process can theoretically race the final check-to-rename window. No stronger cross-process guarantee is claimed.

## Conclusion

No material defect remains in the accepted local release contract. The repository is ready for the already-authorized stage/commit/push, non-draft PR, CI, and merge sequence. Those actions were not performed during this independent QA pass; npm publication and GitHub/npm settings remain untouched.
