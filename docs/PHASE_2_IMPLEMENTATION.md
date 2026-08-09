# Phase 2 implementation record

Implementation is being performed with GPT-5.6 Luna High. Phase 1 planning, standards research, testing/QA, and verification are assigned to GPT-5.6 Sol High. This file records implementation choices without declaring the reconstruction complete.

The MVP is local-first and deterministic: it performs static discovery, canonical JSON hashing, semantic authority diffing, fail-closed policy decisions, an inspectable evidence package, CycloneDX 1.7 output, in-toto Statement/v1 in a DSSE v1-family envelope, and offline Ed25519 verification. Dynamic code and unsupported syntax become unknown coverage and therefore REVIEW.

No NIST, OWASP, CycloneDX, in-toto, DSSE, or SLSA certification or conformance claim is made. SLSA 1.2 is used for provenance concepts only. NIST AI 800-2 is labelled Initial Public Draft.

The GitHub Action is a thin local wrapper. Its workflow uses read-only contents permission and uploads the evidence package. The workflow deliberately relies on the hosted runner's preinstalled Node runtime; Sol High QA must confirm the supported runner version before publication.
