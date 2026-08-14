# Pilot guide

This guide is for a bounded local rehearsal. AVPax does not provide certification.
Use an exact local tarball or source checkout. Before a public npm release,
verify the tarball locally; use `npm view @oakinwusi/avpax version` before
using the public `npx @oakinwusi/avpax` path.

## First trust

Run `avpax init --accepted-by pilot:human-review` only when a human is ready
to establish the first local baseline. The assertion is an auditable label,
not an institutional identity. Inspect the generated config, policy, accepted
baseline, workflow, and Action before relying on them. A later baseline change
requires an explicit `baseline --accept ... --accepted-by ... --supersede
<current-digest>` ceremony. An agent must never perform that acceptance or
replacement.

## Observe the gate

Use human output for operators and `--format json` for agents. Exit 0 is PASS,
10 is REVIEW, 20 is FAIL, 30 is invalid input, 40 is integrity failure, 50 is
incomplete execution, and 70 is an internal error. REVIEW and FAIL should be
handled explicitly; neither is a PASS.

The included uncertain-agent fixture intentionally produces REVIEW/10 because
static discovery cannot establish complete coverage. The Invoice Agent demo
produces v1 PASS/0 and v2 FAIL/20 when `email.send` is added.

## Pilot boundary

Record what was scanned, which files were intentionally excluded, which
evidence was inspected, and whether the result was reproducible. AVPax does
not execute the target application, generate application tests, or create an
HTML report. It does not guarantee security, safety, completeness, compliance,
or certification.
