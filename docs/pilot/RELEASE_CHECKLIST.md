# Pilot release checklist

- [ ] Human reviewed the exact config, policy, and accepted baseline.
- [ ] Baseline acceptance includes an explicit human assertion and digest.
- [ ] `npm ci`, build, tests, documentation, launch-kit, and package validators pass.
- [ ] Local tarball installation works with an isolated offline cache.
- [ ] Human and JSON PASS/REVIEW/FAIL outputs were observed.
- [ ] Invoice v1 PASS/0 and v2 `email.send` FAIL/20 were reproduced.
- [ ] Uncertain-agent REVIEW/10 was reproduced.
- [ ] Action outputs match the evidence manifest and release index.
- [ ] Signing key mode is restrictive and private material is not packaged.
- [ ] Offline attestation passes; payload/signature/evidence/subject tampering fails.
- [ ] Evidence was inspected and minimized before any deliberate sharing.
- [ ] The pilot makes no public publication or support promise and does not provide certification.

Agents may report checklist status but may not accept, replace, or supersede a
baseline.
