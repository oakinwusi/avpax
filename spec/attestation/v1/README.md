# AVPax attestation v1

The payload is an in-toto Statement with `_type` exactly
`https://in-toto.io/Statement/v1`, carried in a DSSE v1-family envelope with
payload type `application/vnd.in-toto+json`. The predicate is an AVPax local
release-assurance contract and is not an in-toto, DSSE, or SLSA certification.
