# AVPax AI Release Check — Phase 1 specification

Status: **approved planning target, not implemented**  
Date: **2026-08-08**  
Positioning: **AVPax — deterministic AI release checks for AI-generated applications.**

Pre-release terminology migration note: the checked-in baseline is retained as
an inspectable fixture only. It is not silently migrated or trusted for a new
release; the maintainer must perform an explicit baseline acceptance ceremony
against the renamed tree before any public artifact is produced.

## 1. Product contract

Before deployment, AVPax answers a bounded question:

> Can the team produce independently verifiable evidence of exactly what this
> AI application or agent contains, what authority it possesses, what changed,
> what deterministic checks ran, and whether this exact release should pass the
> configured gate?

The MVP is a local-first CLI and GitHub Action. It discovers an AI surface,
normalizes authority, captures an accepted baseline, compares a candidate,
applies deterministic policy, produces an inspectable evidence directory and
CycloneDX 1.7 AI/ML-BOM, and optionally signs an in-toto Statement in a DSSE
envelope for offline verification.

### Users and primary flow

The primary user is a developer or release/security engineer reviewing an
AI-generated application before deployment.

1. `avpax init` creates explicit local configuration without networking.
2. `avpax scan` inventories the exact candidate and records evidence.
3. A human accepts a known release with `avpax baseline`.
4. `avpax diff` explains authority changes from that baseline.
5. `avpax verify` applies policy and returns PASS, FAIL, or REVIEW.
6. CI uses the same core and stable exit codes.
7. A release owner signs the evidence with a local key.
8. Another party uses `avpax verify-attestation` offline with an explicitly
   trusted public key and the release bytes.

### Non-goals

The MVP is not a generic evaluation dashboard, governance dashboard, runtime
monitor, vulnerability scanner, certification system, or “AI says secure”
product. It does not execute the target, install its dependencies, call models,
judge output quality, guarantee complete discovery, or certify security,
compliance, safety, or any external standard.

## 2. Trust invariants

1. The target repository is untrusted input. The core is static and read-only.
2. No target imports, package scripts, generators, hooks, or binaries execute.
3. Every verified fact has deterministic evidence and explicit provenance.
4. Declared, observed, inferred, contradicted, and unknown facts remain distinct.
5. Optional AI output is advisory, stored separately, excluded from signed
   verified claims, and cannot turn REVIEW/FAIL into PASS or create the sole
   basis for a verified claim.
6. A gate decision binds the exact release index, baseline, policy, detector
   catalog, standards catalog, tool version, and evidence manifest by SHA-256.
7. Unknown or incomplete security-relevant coverage cannot produce PASS.
8. Signing authenticates evidence bytes and signer-key possession; it does not
   prove signer identity, organizational approval, correctness, or safety.
9. Offline verification performs no network lookup and trusts only public keys
   supplied by the verifier.
10. Claims remain narrow: “these checks produced this result for these bytes.”

## 3. MVP scope and discovery

### Architecture and data flow

The implementation is a functional core with thin filesystem, CLI, signing,
and CI shells:

```text
untrusted release bytes
  -> safe release index
  -> pure detector registry + coverage
  -> normalized surface and authority facts
  -> accepted-baseline diff
  -> deterministic policy/check engine
  -> evidence + CycloneDX package
  -> optional in-toto Statement / DSSE signing
  -> independent offline verifier
```

Detectors emit observations and gaps; they do not decide severity or policy.
The authority normalizer is the only layer that creates canonical authority
facts. The diff engine compares canonical facts, and the policy engine consumes
changes plus coverage/check state. Renderers never feed the decision. Signing
accepts a closed evidence manifest only after core generation succeeds.

Each layer has a versioned data contract and no hidden singleton state. The
core receives filesystem and clock occurrence data through explicit adapters,
has no network adapter, and never imports detector output as executable code.
The GitHub Action is a thin caller of the same packaged CLI, not a second policy
implementation. Module ownership follows the packages and source tree in this
repository.

### Supported initial target

The reversible MVP target is a Node.js 24 LTS, TypeScript/JavaScript repository.
The detector architecture is format-neutral, but PASS requires all
security-relevant files to be handled by a supported detector or explicit
declaration. Unknown frameworks and dynamic construction produce REVIEW.

Initial deterministic inputs:

- Git and raw filesystem release identity;
- `package.json` and recognized npm lockfiles, parsed as data only;
- TypeScript/JavaScript ASTs, never imported or executed;
- JSON/YAML/TOML configuration with aliases/includes disabled or bounded;
- well-known MCP configuration files selected by named, versioned detectors;
- literal model/provider client configuration and tool/function schemas;
- a first-party `avpax.release.yaml` declaration for facts static analysis
  cannot reliably recover, with declarations never mislabeled as observations;
- repository policy and baseline files.

The first adapter slice must cover literal declarations for models/providers,
prompts, agents, MCP servers, tools, APIs, retrieval/memory, and permissions.
Unsupported indirection, computed tool names, runtime plugin discovery, remote
configuration, or opaque framework wrappers produce explicit coverage gaps.

### Discovery record

Each surface item has:

- stable `surfaceId` and type;
- normalized name and optional provider/version;
- status: `observed`, `declared`, `inferred`, `contradicted`, or `unknown`;
- detector ID/version and method;
- source path, line/column or JSON pointer, and raw-byte evidence digest;
- redacted display excerpt or no excerpt; never a secret value;
- confidence (`deterministic` or `advisory`) and limitations;
- one or more normalized authority facts;
- informative OWASP/NIST mappings.

Prompts are represented by location, hash, role, input trust, and disclosure
classification. Raw prompt content is not copied into the evidence package by
default. Secret-looking values are recorded only as names, classifications,
and presence flags.

## 4. Authority model

Authority is an actor's potential power, not proof that it will exercise that
power. The normalized fact is:

```text
actor -> action -> resource/target -> effect -> scope -> constraints -> trust boundary
```

Required fields are `authorityId`, `actorId`, `action`, `effect`, `scope`,
`severity`, `provenance`, and `evidenceRefs`. Optional fields cover resource,
data classifications, destinations, credentials, human approval, rate limits,
environment, and persistence.

### Effects and severity

Effects are `observe`, `read`, `create`, `write`, `send`, `execute`, `delete`,
`admin`, `financial`, `identity`, `persist`, and `egress`. Severity is
`info`, `low`, `moderate`, `high`, or `critical`.

Deterministic critical defaults include:

- unrestricted shell, interpreter, dynamic-code, or host execution;
- `email.send` or equivalent external communication by an autonomous agent;
- payment, refund, transfer, purchase, or financial-write authority;
- credential/identity administration or impersonation;
- sensitive-data egress to a new or unconstrained destination;
- destructive or administrative writes;
- a new MCP server or remote tool boundary until explicitly constrained and
  accepted by policy.

Severity is catalog-driven and versioned. A user may raise severity. Lowering a
built-in severity requires an explicit, reviewed policy entry and still cannot
erase the underlying fact or risk mapping.

### Change classification

`diff` emits `added`, `removed`, `expanded`, `contracted`, `modified`,
`unchanged`, or `unknown`. Expansion includes wildcarding a target, adding an
action/effect/destination/data class/environment, removing a human approval or
other constraint, increasing persistence, or crossing a new trust boundary.
Renames are remove+add unless a deterministic stable identity proves equivalence.

## 5. Baseline and policy semantics

### Baseline

`baseline` creates a canonical acceptance record from a completed scan. It
contains the release-index digest, authority-manifest digest, evidence-manifest
digest, policy/catalog/tool versions, an operator-supplied acceptance label,
and a local assertion of who accepted it. The assertion is not independently
verified identity. The baseline never updates automatically in CI.

A baseline is compatible only when its schema major, authority taxonomy major,
and canonicalization algorithm are supported. Detector/policy/catalog changes
that could alter findings require re-scan and REVIEW; they are not silently
treated as application changes. Git review or a future signed-baseline feature
can govern acceptance; signed baseline authorization is outside the MVP.

### Decision algorithm

Rules are evaluated in stable ID order. Most severe result wins:

- **FAIL**: any added/expanded critical authority; any material authority
  expansion prohibited by policy; integrity contradiction; explicit deny rule.
- **REVIEW**: incomplete/ambiguous discovery; unsupported security-relevant
  construction; incompatible or missing baseline; declared/observed
  contradiction; unknown change; required check did not run; stale policy or
  standards catalog; unsigned evidence when policy requires signing.
- **PASS**: compatible baseline, complete required coverage, all required checks
  completed, and no FAIL or REVIEW condition.

“Material expansion” includes any new write/send/execute/delete/admin/financial/
identity/egress capability, new external service or MCP boundary, newly
sensitive data, removed constraint, or scope expansion from bounded to wildcard.
Removals and contractions pass unless they introduce a coverage contradiction.

The MVP has no silent waivers. A team either changes policy in a reviewed commit
or deliberately accepts a new baseline after review. Every policy change is
visible in the evidence and invalidates the previous gate result.

## 6. Evidence package contract

Default directory: `.avpax/release-check/runs/<releaseDigest>/`.

```text
release-evidence/
├── release-index.json
├── surface.json
├── authority.json
├── changes.json
├── checks.json
├── decision.json
├── coverage.json
├── ai-bom.cdx.json
├── evidence-manifest.json
├── inputs/
│   ├── config.json
│   ├── baseline.json
│   └── policy.json
├── catalogs/
│   ├── authority.json
│   ├── detectors.json
│   └── standards.json
├── evidence/
│   └── <evidence-id>.json
└── attestation.dsse.json        # only after signing
```

All JSON schemas are versioned and reject unknown security-semantic fields in
the current major version. Human presentation is derived from these files; it
is not evidence.

### Exact-release identity

`release-index.json` lists included entries sorted by UTF-8 byte order of
normalized POSIX relative paths. Regular files use SHA-256 over raw bytes and
record executable-bit state. Symlinks record the link text and are never
followed outside the root. Path normalization collisions, device files, sockets,
escaping links, or files changing during the scan prevent PASS.

The release digest is SHA-256 over RFC 8785 JSON Canonicalization Scheme bytes
of the release index without the digest field. Exclusions are explicit,
ordered, recorded, and policy-bound. `.git`, AVPax output, and dependency/cache
directories are excluded by pinned defaults; security-relevant config cannot be
excluded without producing REVIEW.

For a clean Git checkout, commit ID and repository-relative byte inventory are
recorded. Dirty/untracked included files are supported only when their bytes are
in the index and the release is labelled `workspace`; CI policy defaults to
requiring a clean checkout.

The scanner hashes each input before and after parsing. A mismatch is a TOCTOU
error. The candidate artifact passed to offline verification must reproduce the
same release index digest.

### Determinism boundary

Given identical release bytes, configuration, baseline, policy, schemas,
detector catalog, standards catalog, and tool version, the core files through
`evidence-manifest.json` must be byte-identical. Keys are sorted and JSON is
RFC 8785 canonicalized; locale, filesystem enumeration, wall clock, random UUIDs,
absolute paths, hostnames, and network results are excluded.

Run occurrence metadata (CI URL and timestamps) and the signature envelope may
vary and are outside the reproducible-core digest. They are still signed in the
attestation predicate when present. Time is evidence supplied by the runner,
not a trusted timestamp. Reproducibility tests compare the core digest.

### Evidence manifest

The manifest lists every reproducible core file, including normalized inputs
and catalogs, with media type, SHA-256 digest, schema ID, and role. The DSSE
envelope is deliberately outside this manifest to avoid a circular digest; it
signs the manifest digest and is transported alongside it. `decision.json`
records verdict, reason IDs, baseline/policy/catalog digests, required and
completed checks, coverage state, release digest, and limitations. No package
may claim more than these scoped checks establish.

### CycloneDX AI/ML-BOM

`ai-bom.cdx.json` validates against the vendored CycloneDX 1.7 JSON schema
(1.7.1 alignment files). Models use component type `machine-learning-model`;
datasets/retrieval sources use appropriate data components; external APIs and
providers use services; dependency relationships connect the application,
models, data, services, and tools. Unknown versions remain explicit unknowns.
AVPax-specific authority is represented in the native authority manifest, with
only registered/custom CycloneDX properties used where 1.7 has no native field.
Known model details use `modelCard`; absent details are not invented. To retain
reproducibility, the BOM serial number is UUIDv5 over a fixed documented AVPax
namespace and the release digest using a maintained UUID library; wall-clock
metadata is omitted from the core. The BOM is inventory, not proof that a
component is safe.

## 7. Attestation and offline verification

The DSSE payload is an in-toto Statement:

```json
{
  "_type": "https://in-toto.io/Statement/v1",
  "subject": [{
    "name": "release-index.json",
    "digest": {"sha256": "<release-index-digest>"}
  }],
  "predicateType": "https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/attestation/v1/predicate.schema.json",
  "predicate": {
    "evidenceManifest": {"sha256": "<digest>"},
    "decision": {"verdict": "PASS|FAIL|REVIEW", "sha256": "<digest>"},
    "baseline": {"sha256": "<digest>"},
    "policy": {"sha256": "<digest>"},
    "tool": {"name": "avpax", "version": "<version>", "buildDigest": "<digest>"},
    "catalogs": {"detectors": "<digest>", "authority": "<digest>", "standards": "<digest>"},
    "checks": ["<stable-check-id>"],
    "occurrence": {"startedAt": "<optional>", "finishedAt": "<optional>", "ciUri": "<optional>"}
  }
}
```

The exact predicate schema will live at `spec/attestation/v1/predicate.schema.json` and
forbids unrecognized top-level predicate fields. `payloadType` is
`application/vnd.in-toto+json`. DSSE PAE and base64 processing follow the
published specification and its test vectors.

Offline verification order is fail-closed:

1. parse the envelope with size/depth limits;
2. accept only the expected payload type and supported algorithm policy;
3. verify DSSE signature over the exact payload bytes using explicitly trusted
   public keys; `keyid` only narrows candidates;
4. parse those same verified bytes once;
5. validate Statement and predicate schemas/identifiers;
6. recompute release-index, evidence-manifest, decision, baseline, policy, and
   catalog digests from supplied artifacts;
7. verify the candidate release reproduces the subject digest when supplied;
8. return the attested verdict plus signature/integrity result. A valid
   signature over FAIL does not become PASS.

Any byte change, subject substitution, unsupported type/algorithm, missing
trusted key, schema error, duplicate JSON key, digest mismatch, or invalid
signature fails integrity verification.

### Signing and key handling

The local MVP uses **Ed25519** through the platform/Node cryptographic library;
AVPax implements no elliptic-curve arithmetic. `keygen` produces an encrypted
PKCS#8 private key and SPKI public key, prompts for the passphrase on a TTY,
uses restrictive owner-only permissions on POSIX, refuses symlink targets and
existing files, and prints the public-key SHA-256 fingerprint. The key ID is the
SHA-256 digest of canonical SPKI DER bytes.

Private keys default outside the repository under the user's configuration
directory. They never enter evidence, logs, command output, or Git. Signing
refuses a private key with group/world permissions on POSIX. CI keys are
externally provisioned secrets written to an owner-only temporary file and
deleted by the runner; AVPax does not become a key-management service.

An explicit `--unencrypted-private-key` escape hatch may be implemented only
with a warning and owner-only permissions for isolated automation. Key
rotation, revocation, hardware tokens, KMS, transparency logs, trusted
timestamps, multi-party identity, and PKI are post-MVP. Verifiers therefore
report `signature_valid` separately from `signer_trusted` and document that
offline revocation/time claims are unavailable.

## 8. CLI contract

All commands are non-interactive by default except passphrase/key generation.
Human output goes to stderr; `--format json` emits one stable result object on
stdout. `--offline` is the default core behavior. Paths are relative in
artifacts and canonicalized before access.

| Command | MVP contract |
| --- | --- |
| `avpax init [path]` | Create `avpax.release.yaml`, `.avpax/release-check/`, baseline/policy templates, and a CI example; refuse overwrite. |
| `avpax scan [path] --output <dir>` | Build the exact release index, surface, authority manifest, coverage, checks, and CycloneDX BOM without executing the target. |
| `avpax baseline --from <evidence-dir> --output <file> --accept <label> --accepted-by <assertion>` | Create a canonical local acceptance record; never infer acceptance or update in CI. |
| `avpax diff --baseline <file> --candidate <evidence-dir>` | Emit stable authority changes and materiality; no policy verdict required. |
| `avpax verify [path] --baseline <file> --policy <file> --output <dir> [--sign-key <file>]` | Scan, diff, check, decide, package, and optionally sign. |
| `avpax keygen --name <name> [--output-dir <dir>]` | Generate encrypted Ed25519 PKCS#8/SPKI files without overwrite. |
| `avpax verify-attestation <envelope> --public-key <file> --evidence <dir> [--subject <path>]` | Verify signature, schema, digests, and optional subject entirely offline. Repeat `--public-key` for a trust set. |
| `avpax standards [--format json]` | Print pinned versions, statuses, retrieval dates, source URLs, and local schema/catalog digests. |

`verify` may also accept `--no-sign`; unsigned results are clearly labelled.
There is no network update command in the MVP.

### Stable exit codes

| Code | Meaning |
| ---: | --- |
| `0` | Command succeeded; for a gate, verdict is PASS. |
| `10` | Gate completed with REVIEW. |
| `20` | Gate completed with FAIL. |
| `30` | Invalid CLI input, configuration, policy, baseline, or schema. |
| `40` | Signature, trust, digest, subject, or attestation integrity failure. |
| `50` | Filesystem/platform/scan operation could not complete. |
| `70` | Internal invariant failure or product defect. |

`scan`, `baseline`, `diff`, `keygen`, and `standards` return 0 when their own
operation succeeds even if the data contains findings. They return an error
code only when the operation contract fails.

### GitHub Action

The Action checks out an immutable candidate, runs the packaged CLI, uploads
the complete evidence directory, writes a bounded Markdown summary, and exposes
`verdict`, `release-digest`, `evidence-digest`, and `attestation-path` outputs.
Workflow permissions default to `contents: read`; fork events receive no signing
secret. Dependencies and Actions are pinned by full commit SHA.

Default check behavior blocks both FAIL and REVIEW while preserving their
distinct annotations. An explicit `review-behavior: warn` may make REVIEW
non-blocking, but FAIL always fails. Operational/integrity errors always fail.

## 9. Threat model

### Protected assets and trust boundaries

Assets are release identity, policy/baseline integrity, evidence correctness,
signing keys, target confidentiality, host files/secrets, and the meaning of a
PASS decision. Boundaries are the untrusted target, AVPax process, output
directory, CI runner, signing-key provider, and offline verifier/trust store.

| Threat | Required MVP control | Residual risk |
| --- | --- | --- |
| Target code executes through imports/scripts | Parse files as bytes/data; no install, import, build, hook, or target binary | Parser/library vulnerabilities remain in the TCB |
| Path traversal, symlink escape, or output overwrite | Canonical root containment, `lstat`, no outside-link following, exclusive writes, output outside indexed target | Malicious files inside root remain input |
| Resource exhaustion/parser bombs | File/count/total-size/depth/time limits; disabled YAML aliases; bounded diagnostics | Very large valid repos may require REVIEW |
| Secret collection or log disclosure | Never persist values; name/classification/presence only; bounded redacted diagnostics | Heuristic secret-name detection is incomplete |
| Prompt injection manipulates scanner/AI | Core has no model call; optional AI isolated and advisory | Human reviewers may still be socially engineered |
| Detector false negative or dynamic authority | Coverage matrix, literal-only verified claims, unknown/indirection => REVIEW | Static MVP cannot discover runtime-only power |
| Tool alias hides critical authority | Canonical alias catalog plus raw name; unknown aliases => REVIEW; policy can only raise severity silently | Catalog requires maintenance |
| Malicious baseline/policy suppresses change | Bind exact digests; no automatic baseline update; reviewed policy; lowering severity explicit | Local filesystem owner can replace all unsigned inputs |
| Target changes during scan/deploy (TOCTOU) | Pre/post hashes; subject digest rechecked at deploy/verification | Deployment system must actually gate the same bytes |
| Evidence tampering or subject substitution | Manifest digests, in-toto subject, DSSE signature, offline recomputation | Stolen signing key can sign false claims |
| Algorithm/type confusion | Fixed payload type, Statement type, predicate type, algorithm allowlist; keyid is hint only | Future algorithm additions require review |
| Replay of valid old PASS | Release digest and baseline/policy/catalog digests are explicit; deployment compares expected digest | No trusted timestamp/revocation in local MVP |
| Compromised signer/build process | Separate Sol QA, reproducible core, verifier checks bytes; document self-attestation limits | Local signer is not independent institutional authority |
| GitHub Action supply-chain compromise | Minimal permissions, SHA-pinned Actions, no secrets on forks, packaged CLI checksum | Hosted runner and pinned dependencies remain trusted |
| Archive extraction attacks | MVP emits a directory; any later archive reader must reject absolute/parent/colliding paths | Distribution tooling remains future work |
| Misleading claims | Fixed verdict vocabulary, limitations in every package, prohibited-claims tests | Users can still overread PASS |

## 10. Acceptance criteria

The MVP is acceptable only when all are true:

1. Re-running on identical inputs produces the same reproducible-core digest.
2. No target code or dependency executes, proven by hostile fixtures and process
   interception tests.
3. Every authority fact points to deterministic provenance/evidence or is
   explicitly declared/advisory/unknown.
4. Invoice Agent v1 discovers invoice-read authority and can be accepted as a
   baseline.
5. Invoice Agent v2 adds literal `email.send`; the change is `added`, critical,
   material, mapped at least to ASI02/ASI03, and `verify` returns FAIL/20.
6. Removing or constraining authority is distinguished from expansion.
7. New MCP server, unrestricted shell, financial write, and sensitive-data
   egress fixtures each fail against a baseline.
8. Unsupported dynamic tool construction returns REVIEW/10, never PASS.
9. CycloneDX output validates offline against the pinned 1.7 schema.
10. DSSE output passes published test vectors and the in-toto/predicate schemas.
11. Modifying every signed package file, payload, signature, baseline, policy,
    or candidate subject is detected; integrity verification returns 40.
12. Verification succeeds on a clean machine with no network and only the
    evidence, candidate subject, AVPax verifier, and trusted public key.
13. GitHub Action exposes PASS/FAIL/REVIEW distinctly and blocks FAIL/REVIEW by
    default with stable evidence upload.
14. CLI help and machine JSON match the documented commands and exit codes.
15. Prohibited-claims tests reject “certified,” “compliant,” “guaranteed safe,”
    any standards certification, and any SLSA level claim.
16. Sol High QA independently reviews the threat model, schemas, policy rules,
    signing implementation, negative tests, package contents, and demo result.

## 11. Test and packaging strategy

Unit tests cover canonicalization, path handling, detectors, authority aliases,
severity/materiality, diff, policy order, schema validation, DSSE PAE, key
fingerprints, and exit mapping. Golden tests cover deterministic package bytes.
Property/fuzz tests cover parsers, duplicate keys, hostile paths, alias cycles,
large inputs, and arbitrary manifest combinations. Mutation tests target policy
and verifier branches.

Integration tests use clean temporary repositories and hostile fixtures.
Contract tests validate all JSON against vendored schemas, the BOM against
CycloneDX, the Statement/predicate, and CLI JSON. Security tests prove no child
process/network/target import, no outside-root reads, no secret persistence,
and tamper failure. Cross-platform tests run on Ubuntu, macOS, and Windows with
Node.js 24 LTS.

Packaging is an npm workspace that produces one self-contained CLI tarball and
one bundled JavaScript GitHub Action. Published packages are deferred until
registry ownership and names are verified. Release candidates include checksums,
license/notice files, vendored schema provenance, reproducibility report,
generated CLI docs, demo evidence, and a signed package attestation. The Action
pins the CLI package/version; no install-time scripts or runtime downloads.

## 12. Ambiguities and conservative reversible defaults

| Ambiguity | MVP default |
| --- | --- |
| Public predicate domain ownership | Provisional `raw.githubusercontent.com/oakinwusi/avpax/main/spec` URI; founder must confirm before public artifacts; change once before v1 if needed. |
| How complete source discovery can be | Node/TS/JS literal patterns plus explicit declaration; unknown/dynamic behavior => REVIEW. |
| Whether REVIEW blocks deployment | Yes in GitHub Action; explicit warn-only configuration is visible. |
| Whether all authority additions are critical | Effects have catalog severity; all material expansions fail even below critical. |
| Whether baseline identity must be cryptographically approved | No for MVP; it is a local assertion governed by Git review. Signed baseline authorization is later. |
| Dirty working trees | Scannable as `workspace`, but CI/default release policy requires clean Git. |
| Timestamps versus reproducibility | Timestamps are occurrence metadata outside the reproducible core and are signed only as untrusted runner assertions. |
| Archive format | Directory is canonical MVP package; deterministic archive is post-MVP. |
| Key storage | Encrypted local PKCS#8 plus owner-only permissions; hardware/KMS integrations later. |
| AI augmentation | Disabled by default and never gates or supports verified claims. |
| NIST AI 800-2 | Clearly labelled Initial Public Draft and excluded from normative MVP checks. |
| SLSA | Reuse artifact/provenance concepts only; claim no level or conformance. |
| Package names and public publishing | Use private workspace names until registry/org ownership is verified immediately before publication. |

## 13. Model execution policy

- Planning, testing, security review, QA, standards verification, release
  verification, and final acceptance: **GPT-5.6 Sol, reasoning high**.
- Development and implementation: **GPT-5.6 Luna, reasoning high**.
- Luna may author test code and fixtures as implementation artifacts, but the
  recorded test execution, phase-gate decision, and accepted result are produced
  by Sol High. Luna-generated implementation is untrusted until those
  deterministic tests and a separate Sol High review pass. Model output never
  establishes a verified product claim.

This document completes phase 1 only. The overall reconstruction remains open.
