# Pilot success criteria

A pilot is successful when a participant can, from an exact local artifact:

- initialize once after human baseline review;
- reproduce PASS/0, REVIEW/10, and FAIL/20 with human and JSON output;
- observe Invoice Agent v2 `email.send` as a critical authority expansion;
- distinguish invalid input (30), integrity failure (40), incomplete execution
  (50), and internal error (70);
- run the copied self-contained Action and compare its outputs to evidence;
- generate a local encrypted signing key and verify an attestation offline;
- prove that payload, signature, evidence, subject, and key tampering fail;
- keep the accepted baseline digest unchanged; and
- record feedback without sharing secrets or private evidence.

These criteria describe tested behavior. They do not provide security, safety,
completeness, compliance, certification, or a support commitment.
