# Evidence handling

Evidence is a local, deterministic record of the exact release inputs,
discovery results, policy decision, manifest, BOM, and optional attestation.
It is not proof of security. It is not a certification artifact.

Keep evidence in a controlled local directory. Treat it as potentially
sensitive: it can disclose file paths, dependency names, authority/resource
names, model/provider metadata, and digests. Inspect before sharing and redact
only through a documented copy; never alter the evidence used for verification.

Never commit private keys, passphrases, tokens, raw prompts, or unreviewed
evidence. The baseline approval private key defaults outside the repository;
only its trusted public key and signed approval envelope are project inputs.
Verify an attestation from a copied evidence package offline before sharing it.
A changed approval, trusted key, payload, signature, manifest, artifact, or
subject must fail closed with exit 40.

Key generation requests owner-only POSIX mode bits. On macOS, filesystem ACLs
or volume policy may add controls beyond those bits; inspect the local key
permissions before deliberate sharing.

Generated run directories and latest pointers are hints, not trust inputs.
The baseline, policy, catalogs, approval trust state, and exact evidence
manifest are inputs to the decision. APPROVED evidence embeds the signed
baseline approval and records its digest, key fingerprint, and self-asserted signer label in
`decision.json`. PROVISIONAL evidence contains no approval and cannot PASS.
Keep the approved baseline digest unchanged during a pilot.
