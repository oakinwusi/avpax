# GitHub Actions integration

AVPax's copied Action is vendor-neutral and runs the committed local bundle.
It does not download a CLI or require a hosted service. `avpax init` creates a
project workflow using the same Action.

```yaml
name: AI release check
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  avpax:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - name: AI release check
        id: avpax
        uses: ./.github/actions/avpax-release-check
        with:
          target: .
          baseline: .avpax/release-check/baseline.json
          policy: .avpax/release-check/policy.json
          output: release-evidence
          review-behavior: fail
```

Commit the provisional/approved baseline, policy, approval requirement,
trusted approver public key, and signed approval envelope. Never place the
approval private key or its passphrase in Actions secrets: the Action verifies
approval but cannot create it.

The Action exposes `verdict`, `release-digest`, `evidence-digest`, and
`attestation-path`. The process exit remains authoritative: PASS is 0, REVIEW
is 10, and FAIL is 20. Invalid input, integrity, incomplete, and internal
errors remain 30, 40, 50, and 70.

Do not point the target at the repository containing the Action bundle, use
broad excludes to hide authority sources, or let an agent approve or modify a baseline.
No official GitHub, IDE, or agent partnership is implied.
