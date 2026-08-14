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
npx --no-install avpax init --accepted-by "human:release-owner"
npx --no-install avpax verify
npx --no-install avpax verify .
```

The first `init` is an explicit local trust ceremony. CI requires
`--allow-ci-init` and an explicit `--accepted-by`; agents must not accept or
replace a baseline. Review the generated baseline and policy before release.

## Human and machine use

Human output is a concise multi-line summary on stderr. Non-interactive and CI
use defaults to one JSON result on stdout. Select `--format human`, `--format
json`, or `--format auto` explicitly when integrating an agent. Preserve the
process exit code: 0 permits, 10 requires review, 20 blocks a policy result,
30 is invalid input, 40 is an integrity failure, 50 is incomplete, and 70 is
an internal failure.

## CI and Action

`init` copies a self-contained Action and an example workflow into the target
project. Keep the target narrow and track the configuration, policy, and
accepted baseline. Generated evidence and local keys are ignored. See the
[shell integration](integrations/ci-shell.md) and
[GitHub Action guide](integrations/github-actions.md).

AVPax does not execute the application, generate or run application tests,
produce HTML, guarantee safety, provide comprehensive discovery, or certify a
release. It has no official IDE or agent partnership.
