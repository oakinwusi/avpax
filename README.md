# AVPax Release Assurance

> Local MVP status: launch-contract remediation candidate; independent Sol High
> retest is required. This is not an approval or certification.

**AVPax — the release gate for AI-generated applications.**

AVPax is an AI Release Assurance tool. Before deployment, it produces
independently verifiable evidence of what an AI application or agent contains,
what authority it possesses, what changed from an accepted baseline, which
deterministic checks ran, and whether that exact release should pass the gate.

The intended product is analogous to GitHub Actions plus an AI/ML bill of
materials, a test certificate, and a security regression gate. Its defining
capability is detecting changes in authority or power, not merely changes in
source text.

## Product documents

- [Product and technical specification](docs/PHASE_1_SPEC.md)
- [Standards baseline](docs/STANDARDS_BASELINE.md)
- [Implementation boundaries](docs/PHASE_2_IMPLEMENTATION.md)

## Claims boundary

AVPax will produce scoped release evidence and a policy decision. It will not
certify an application, guarantee safety or compliance, or claim certification
by NIST, OWASP, CycloneDX, in-toto, DSSE, or SLSA.

## Local MVP quick start

```sh
npm ci
npm run build
node dist/src/bin.js init --accepted-by local-review
node dist/src/bin.js verify
```

The packed public package is intended to support the same flow as
`npx avpax init`, `npx avpax verify`, and `avpax verify .`; npm publication is
intentionally separate from this repository's development workflow.

Baseline acceptance is explicit and auditable: both `--accept <label>` and
`--accepted-by <assertion>` are required. Extra positionals and unknown flags
are rejected with exit `30`.
Use `diff --baseline <file> --candidate <evidence-dir>` to compare a completed
candidate package. `verify-attestation` requires an explicit trusted public key
and evidence package; `--subject <path>` additionally binds the release bytes.

The final command intentionally exits `20` because v2 adds the critical
`email.send` authority. `0` is PASS, `10` REVIEW, `20` FAIL, `30` invalid
input, `40` integrity/signature failure, `50` incomplete scan, and `70`
internal error. The core is offline and static-only; dynamic or unsupported
behavior is reported as unknown and cannot create a verified claim.

For a local signing key, use `avpax keygen --output .avpax/keys
--passphrase '<local secret>'`. See `docs/PHASE_2_IMPLEMENTATION.md` for
implementation boundaries and known risks. Final acceptance evidence is
recorded in `QA_REPORT.md`.

AVPax does not claim complete application mapping, universal dependency
discovery, generated or executed tests, an HTML report, certification, or an
official IDE/agent partnership. Unsupported or dynamic behavior is reported as
unknown and cannot become a verified claim.

## GitHub Action integration

The checked-in demonstration intentionally gates
`fixtures/invoice-agent/v1` against its tracked accepted baseline. It does not
scan the AVPax tool repository or its bundled Action files. For an application
repository, set `target` to the application directory and provide a baseline
created from that same target:

```yaml
- uses: ./.github/actions/avpax-release-gate
  with:
    target: ./path/to/agent
    baseline: .avpax/release-assurance/baseline.json
    policy: .avpax/release-assurance/policy.json
    output: release-evidence
```

The Action remains self-contained, uses only the runner's Node 20 runtime,
emits `verdict`, `release-digest`, `evidence-digest`, and `attestation-path`,
and preserves PASS/REVIEW/FAIL exit propagation. Do not use broad exclusions to
hide application authority sources; choose an intentional target instead.
