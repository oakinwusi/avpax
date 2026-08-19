# Pilot incident checklist

Use this local checklist when a result is unexpected or evidence may have
been exposed.

1. Stop the release and preserve the original evidence directory read-only.
2. Record the exact command, exit code, AVPax version, and sanitized stderr.
3. Do not edit, re-sign, or delete the original evidence, baseline, policy,
   trusted approver key, or signed baseline approval.
4. Move private keys, passphrases, tokens, and sensitive evidence out of any
   shared location; rotate credentials through their normal owner process.
5. Check for approval, payload, signature, manifest, subject, or key mismatch and treat
   exit 40 as an integrity failure.
6. Keep sensitive details private until a controlled security channel exists.
   Public issues must not contain secrets or private evidence.
7. Record the smallest sanitized fixture that reproduces the behavior.

AVPax has no configured private reporting channel or response SLA yet. This is
a deferred publication gate, not a reason to disclose sensitive details in a
public issue.
