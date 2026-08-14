# Security

AVPax is a local AI release-check tool. It does not guarantee security,
safety, completeness, compliance, or certification. A PASS is a policy result
for the inspected inputs, not proof that an application is secure.

The CLI sends no telemetry and has no hosted security intake. Evidence stays
on the local filesystem unless an operator deliberately shares it. Evidence
can contain sensitive names, paths, capability declarations, and digests;
inspect and redact it before sharing.

Do not put secrets or private evidence in public issues. A private reporting
channel is not configured yet, so sensitive reports should be held locally
until the maintainer provides a controlled channel. This is a publication
gate, not an instruction to disclose sensitive material publicly.

Please include the exact AVPax version, command, exit code, sanitized result,
and a minimal reproduction when a safe public report is appropriate. Never
include private keys, tokens, credentials, raw prompts, or confidential data.
