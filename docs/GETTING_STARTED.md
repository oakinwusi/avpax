# Getting started with AVPax

AVPax is a local deterministic release-check CLI. Before npm publication,
use a source checkout or an exact local tarball. Use `npx @oakinwusi/avpax`
only after `npm view @oakinwusi/avpax version` returns the version you intend
to use.

## Local tarball path

From the AVPax checkout:

```sh
npm ci --ignore-scripts
npm run build
npm pack --ignore-scripts --pack-destination /tmp/avpax-pack
```

In the application project, install the exact tarball with scripts disabled:

```sh
npm install --ignore-scripts --no-save /tmp/avpax-pack/oakinwusi-avpax-0.1.0.tgz
npx --no-install avpax init
npx --no-install avpax approve
npx --no-install avpax verify
```

When the temporary public launcher is available, the same flow is `npx
avpax-cli init`, `npx avpax-cli approve`, then `npx avpax-cli verify`. Pin
`avpax-cli@0.1.0` in repeatable automation. `verify .` is an alternative to
bare `verify`, not a second check.

`init` is preparation, not approval. It creates a provisional baseline and is
safe for a person, coding agent, or CI bootstrap to run. You may optionally run
`verify` before approval to observe REVIEW/10 with
`baseline.approval-required`, but the normal onboarding path does not require
that preview.

Run `approve` in a separately controlled signing context. Interactive use
displays the exact baseline digest and discovered authorities, asks for a
self-asserted signer label, requires an exact typed confirmation, and asks for
a passphrase. On first use it creates an
encrypted Ed25519 key under `~/.config/avpax/keys/`; that private key never
belongs in the repository. AVPax writes the trusted public key and signed
approval next to the baseline. Then a clean `verify` may return PASS/0.
Machine output reports `baselineTrust: "APPROVED"` when that signature and its
trusted public key validate. This proves trusted-key possession, not the
identity or human presence of the caller.

For a non-interactive controlled signing context, supply all ceremony inputs
explicitly:

```sh
npx --no-install avpax approve \
  --accepted-by "human:release-owner" \
  --confirm "<full-baseline-sha256>" \
  --passphrase "<read-from-a-protected-secret-source>"
```

AVPax refuses `approve` when standard CI environment markers are present. This
is an accidental-use guardrail, not agent detection: a caller can unset the
markers, and a terminal does not prove a person is present. An agent can
prepare and verify, but it must not receive the approval private key or
passphrase. A repeated `init` reports
`init.already-initialized`, changes no managed files, and does not replace the
baseline.

## Human and machine use

Human output is a concise multi-line summary on stderr. Non-interactive and CI
use defaults to one JSON result on stdout. Select `--format human`, `--format
json`, or `--format auto` explicitly when integrating an agent. Preserve the
process exit code: 0 permits, 10 requires review, 20 blocks a policy result,
30 is invalid input, 40 is an integrity failure, 50 is incomplete, and 70 is
an internal failure.

## CI and Action

`init` copies a self-contained Action and an example workflow into the target
project. Keep the target narrow and track the configuration, policy,
provisional/approved baseline, approval requirement, trusted public key, and
signed approval. Generated evidence and private keys are ignored. See the
[shell integration](integrations/ci-shell.md) and
[GitHub Action guide](integrations/github-actions.md).

Every signed approval records `approvalMode`,
`identityProof: "key-possession-only"`, and
`humanPresenceVerified: false`; `acceptedBy` is a self-asserted label. Read the
[approval trust model](APPROVAL_TRUST_MODEL.md) before deciding who or what may
access the approval key.

AVPax does not execute the application, generate or run application tests,
produce HTML, guarantee safety, provide comprehensive discovery, or certify a
release. It has no official IDE or agent partnership.
