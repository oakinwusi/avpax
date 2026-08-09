# AVPax Release Assurance verification report

Status: **PASS** — local product verification reproduced after documentation
sanitization.

The checked-in tree contains the AI Release Assurance CLI, standards/catalog
artifacts, fixtures, tests, evidence contracts, and self-contained Action. The
historical cleanup removed unrelated navigation and phase records; runtime
source, schemas, catalogs, fixtures, and product behavior were preserved.

Verification commands:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
shasum -a 256 -c spec/VENDORED_CHECKSUMS.sha256
npm pack --ignore-scripts
```

Results:

- locked install: PASS;
- TypeScript build: PASS;
- complete suite: **55 passed, 0 failed**;
- checksum inventory: PASS;
- Invoice v1: PASS/0;
- Invoice v2 `email.send`: FAIL/20;
- dynamic or unsupported authority: REVIEW/10;
- offline signed evidence: PASS/0;
- altered payload, signature, manifest, or subject: integrity failure/40;
- generated package: 56 intended files, no keys, credentials, temporary files,
  dependencies, or unrelated assets;
- clean-runner Action: v1 PASS/0 and v2 FAIL/20 with attestation outputs.

Security-sensitive scans found no credential material, private keys, package
archives, generated dependency trees, temporary outputs, or unrelated product
artifacts in the reachable release tree. The only retained product name is
AVPax Release Assurance and its CLI/action identifiers.

The final root commit is the sole reachable history entry. No remote is
configured. The exact hash is recorded by `git rev-parse HEAD` in the release
handoff.
