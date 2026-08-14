# Invoice Agent release-check demonstration

This repository-only launch artifact is generated from real local executions
of the packed AVPax CLI. It is intentionally small and deterministic.

- v1 reads invoice data and passes the policy gate with exit `0`.
- `diff` compares v1 with the v2 evidence and is informational: it exits `0`
  while reporting authority findings.
- v2 adds `email.send`; `verify` reports a critical authority expansion and
  exits `20`.

Regenerate and validate it with:

```sh
npm run generate:launch-kit
npm run validate:launch-kit
```

The artifact contains normalized summaries and digests, not raw prompts,
secrets, absolute temporary paths, timestamps, or HTML. AVPax
does not guarantee security, safety, completeness, compliance, or
certification; this demonstration is not a certification.
