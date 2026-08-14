# Reproducible Invoice Agent demonstration

The checked-in launch artifact shows the smallest useful AVPax story. It is
generated from temporary, source-controlled fixtures using the explicit
test-only acceptance identity `demo:test-only`; it never accepts or changes
the repository root baseline.

Run the generator and independent validator after a build:

```sh
npm run build
npm run generate:launch-kit
npm run validate:launch-kit
```

The normalized transcript and JSON summaries are derived from the actual CLI:

1. Invoice Agent v1 reads invoice data and returns PASS/0.
2. `diff` compares v1 with v2, returns informational PASS/0, and records the
   new authority findings.
3. Invoice Agent v2 adds `email.send`; `verify` returns FAIL/20 with a critical
   authority-expansion reason.

The demonstration is static launch material, not a hosted service. It does
not execute the target application, generate or run application tests, or
produce HTML. It does not guarantee security, safety, completeness,
compliance, or certification.
