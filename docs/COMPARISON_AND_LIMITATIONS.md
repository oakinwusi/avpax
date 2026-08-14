# Comparison and limitations

AVPax is a local AI release-check tool. Its useful comparison is a release
policy gate that combines declared AI/agent surface discovery, authority
diffing, deterministic evidence, BOM output, and offline attestation. It is
not a replacement for application testing, security review, threat modeling,
incident response, or a cloud registry.

The differentiator in the Invoice demonstration is semantic authority change:
adding `email.send` is visible as a critical expansion even when a source
diff alone would not express the resulting power clearly.

Important boundaries:

- discovery is static and conservative; unknown or dynamic behavior remains
  unknown and cannot become a verified claim;
- AVPax does not execute an application, generate or run its tests, or produce
  HTML;
- AVPax does not guarantee security, safety, completeness, compliance, or
  certification;
- standards mappings are informative and do not imply certification by any
  standards organization;
- evidence stays local unless an operator deliberately shares it, and may
  contain sensitive release metadata;
- the npm package and public `npx` path remain conditional on registry
  verification described in [Publishing](PUBLISHING.md).

Use the shell, stable JSON result, and exit code as the integration boundary.
No vendor-specific IDE or agent partnership is implied.
