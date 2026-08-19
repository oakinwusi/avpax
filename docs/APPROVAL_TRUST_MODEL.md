# Approval trust model

AVPax cannot reliably determine whether a command was invoked by a person, a
coding agent, a script, or a mixture of them. A terminal is not proof of a
person, an `--accepted-by` value is not verified identity, and CI environment
variables can be added or removed by the caller.

## What `APPROVED` means

`baselineTrust: "APPROVED"` means all of the following were verified:

- the approval is a valid Ed25519 signature from the project's trusted public
  key;
- the signed payload binds the exact baseline, release, and policy digests;
- the approval file has not been altered; and
- any declared supersession chain is explicit.

It does not mean that AVPax proved a person was present, verified the
signer's legal identity, certified the application, or established that the
release is safe.

Every new signed approval records:

- `acceptedBy`: a self-asserted signer/approver label;
- `approvalMode`: `interactive-terminal` when the confirmation was typed in a
  terminal, or `noninteractive-explicit` when `--confirm` was supplied;
- `identityProof: "key-possession-only"`; and
- `humanPresenceVerified: false`.

These fields make the limits machine-readable. Interactive mode records how
confirmation was provided; it still does not prove who provided it.

## Authorization boundary

Authorization depends on custody of the encrypted private approval key and its
passphrase. Keep both outside the repository and outside any coding-agent or
ordinary CI context. If an agent obtains the key and passphrase, it can create
a cryptographically valid approval, and AVPax cannot determine that the signer
was an agent.

AVPax refuses `approve` when the standard `CI` or `GITHUB_ACTIONS` environment
markers are present. This is a guardrail against accidental approval in common
CI jobs, not an identity or human-presence control. A caller can unset those
markers.

For a stronger organizational boundary, combine AVPax with controls outside
the CLI: operating-system account separation, hardware-backed or externally
managed signing keys, repository review and branch protection, and protected
deployment environments. AVPax does not currently integrate a passkey,
biometric check, identity provider, or external approval service.

## Workflow assumptions

- `init` may be run by a person, agent, or CI bootstrap. It creates only a
  provisional baseline.
- `approve` is intended to be run in a separately controlled signing context.
  AVPax verifies key possession, not the nature of the caller.
- `verify` is safe for people, agents, and CI. It does not mutate or approve the
  baseline.
- `verify` before approval is optional and returns REVIEW/10. It is useful only
  to demonstrate or inspect the provisional state.
- In the normal onboarding path, run `init`, then `approve`, then `verify` once.
- Later application changes require only `verify`. Run `baseline` and then
  `approve` only when deliberately replacing the reference baseline.
