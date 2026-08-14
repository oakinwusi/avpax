# Final Sol High QA Report — AVPax Scoped Package Release

## Decision

**PASS — ready for the authorized pull request, CI, merge, tag, and initial npm publication sequence.**

The user explicitly accepted the complete replacement baseline with SHA-256
`d5e43a716eea6a80db6530ea63b4c3a17cbab0055370a7e7f083e02d2b23dc65`.
This report supersedes the earlier unscoped-package QA report.

## Release identity

- Product and executable name: `AVPax` / `avpax`.
- npm package: `@oakinwusi/avpax@0.1.0`.
- Sole binary: `avpax -> dist/src/bin.js`.
- Runtime dependencies: none.
- Canonical npm tarball: `oakinwusi-avpax-0.1.0.tgz`.
- Tarball size: 338,384 bytes.
- Tarball SHA-1: `d95065ae94804bc5dfb85b8244e158304d055c88`.
- Tarball SHA-256: `233f63d1d1df5b9dc844ba67d655701b1ff42611e8264f55e55eb6e5f80558a8`.
- npm integrity: `sha512-66F+3HsJKRJ8AE8LN16gsK8zMMHas2XUuIPBVz92dxh39oHIPZ8NGN3RuJvqwSrtwr3k+F5mGq8A0jZRKkrR9A==`.
- Two independent packs were byte-identical.
- Package subject: 96 expected and observed files.

## Accepted baseline

Canonical active package baseline: `.avpax/release-check/baseline.json`.

- Canonical SHA-256: `d5e43a716eea6a80db6530ea63b4c3a17cbab0055370a7e7f083e02d2b23dc65`.
- `acceptedBy`: `oakinwusi`.
- `acceptanceLabel`: `oakinwusi-avpax-0.1.0-package`.
- `acceptedAt`: `deterministic`.
- Explicitly supersedes: `09127d14756a2fc1d95af95f742bce69c1b3d3746b9d750ec2ebccac348784f9`.
- Release digest: `ef2fe8d4177e492d06ed95405c4f91fb816f04408c481f48caa801dc002a4f3b`.
- Authorities: exactly `file.read`, `file.write`, `crypto.key.generate`, and `crypto.sign`.
- Surfaces: zero.
- Coverage gaps: zero.
- Authority-manifest digest: `62a88bc5532e7f6cd0e4bae4705dfbf6620753c801820f8215e3a7b0a5d77c97`.
- Surface-manifest digest: `ada901f58464915a54062c157f7b780666d50c412c36ad0e676e21354824c889`.
- Accepted evidence-manifest digest: `feb6560295ba980a52b8f9c5acf98baa67c733421e3d82293de7b62e94109543`.
- Config digest: `44f4028593f6a8b40272e5a16acd664a8e1559ff3fe92d871fb384a49b53102f`.
- Policy digest: `166d451adfe2459e25516e3bc127442d6721b5d0a9b2c2f57f1f458acbc71913`.
- Schema-catalog digest: `61e04e506451775c3a480990dfca7754919a1626036abe29100057c8992d5b54`.
- Tool-build digest: `1e2e933cc2ee25f1908d35edcb78356dc978a4fbce2f958bf646486bc74758de`.

The exact extracted package verifies against this accepted baseline with PASS/0 and complete coverage. The superseded baseline fails closed with REVIEW/10 because its catalog is stale.

## Contract and supply-chain checks

- The shipped release-subject schema accepts `oakinwusi-avpax-<semver>.tgz` and rejects the old unscoped filename.
- The package manifest, lockfile, release configuration, runtime validators, documentation, CI, and publishing guards use `@oakinwusi/avpax` consistently.
- The public command remains the short IDE-agnostic `avpax` binary.
- All 33 vendored checksum entries pass.
- The schema catalog contains 23 internally consistent schemas.
- Release-subject schema SHA-256: `539d29b4f244e918ab25e6e7256289462830afbdab686417b59f4d46770015d1`.
- Compiled release core and the shipped GitHub Action core are byte-identical with SHA-256 `8861ea88c5b7be509f378a6e41937ef12706340b6646bb86bc66530a0b488752`.
- The pristine candidate contains no `.avpax` runtime state and is byte-for-byte identical to the exact tarball extraction.

## Verification results

- Full CI-equivalent suite after baseline adoption: **116/116 PASS**.
- Distribution validation: PASS.
- Documentation validator: PASS; 9 onboarding documents/templates.
- Launch-kit validator: PASS; 6 files.
- Pilot validator: PASS; 13 pilot files and package boundary.
- Package validator: PASS.
- Exact-tarball onboarding: PASS.
- Exact-tarball pilot: PASS/REVIEW/FAIL paths preserved.
- Packaged GitHub Action: PASS/REVIEW/FAIL paths preserved.
- Offline attestation verification: PASS.
- Tampered attestation: integrity exit 40.
- Invalid input: exit 30.
- `git diff --check`: PASS.
- Independent Sol High review: GO; no blocker remains.

## Claims and limitations

AVPax provides deterministic Release Check results and inspectable local evidence. It does not claim assurance, certification, comprehensive discovery, security or safety guarantees, legal compliance, endorsement, warranty, or standards certification. Complete coverage remains bounded by the declared static runtime model.

## Conclusion

No material defect remains in the accepted scoped-package release contract. The repository is ready for the already-authorized stage, commit, push, non-draft pull request, CI, merge, `v0.1.0` tag, and initial interactive npm publication sequence.
