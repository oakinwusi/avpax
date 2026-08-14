# Standards baseline

Status date and retrieval date: **2026-08-08**.

These sources define interoperability formats and informative risk mappings.
They do not confer certification, endorsement, compliance, or a SLSA level.
Implementation must pin locally vendored schemas/test vectors and record their
digests; `avpax standards` reports the pinned set without needing a network.

## Verified versions and statuses

| Reference | Exact status used by AVPax | Normative use | Authoritative source |
| --- | --- | --- | --- |
| OWASP Top 10 for Agentic Applications | **Version 2026**, published December 2025 | Informative risk tags on authority facts and changes | [OWASP resource page](https://genai.owasp.org/resource/owasp-top-10-for-agentic-applications-for-2026/) and [Version 2026 document](https://genai.owasp.org/download/52117/?tmstv=1765059207) |
| CycloneDX | **1.7** object model, released 2025-10-21, and `specVersion: "1.7"`; current schema-alignment release **1.7.1**, released 2026-06-02 | Normative JSON AI/ML-BOM validation | [CycloneDX 1.7 overview](https://cyclonedx.org/specification/overview/), [JSON reference](https://cyclonedx.org/docs/1.7/json/), and [releases](https://github.com/CycloneDX/specification/releases) |
| in-toto Attestation Framework | **1.2.0**, released 2026-03-18; Statement schema remains v1 | Normative Statement and Envelope rules | [in-toto releases](https://github.com/in-toto/attestation/releases), [Statement v1](https://github.com/in-toto/attestation/blob/main/spec/v1/statement.md), and [Envelope](https://github.com/in-toto/attestation/blob/main/spec/v1/envelope.md) |
| DSSE | DSSE v1 family; current protocol and JSON Envelope documents are **1.0.2** dated 2024-05-10 | Normative signing input and envelope processing | [DSSE protocol](https://github.com/secure-systems-lab/dsse/blob/master/protocol.md) and [JSON Envelope](https://github.com/secure-systems-lab/dsse/blob/master/envelope.md) |
| SLSA | **1.2**, Approved | Informative provenance concepts only; no SLSA level claim | [SLSA 1.2 specification](https://slsa.dev/spec/v1.2/) and [provenance concepts](https://slsa.dev/spec/v1.2/provenance) |
| NIST AI RMF | **NIST AI 100-1, AI RMF 1.0**, published 2023-01-26; NIST says it is being revised | Informative outcome mapping only | [NIST publication](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-ai-rmf-10) and [current program page](https://www.nist.gov/itl/ai-risk-management-framework) |
| NIST Generative AI Profile | **NIST AI 600-1**, published 2024-07-26 | Informative action mapping only | [NIST publication](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence) |
| NIST automated benchmark practices | **NIST AI 800-2 Initial Public Draft**, January 2026; public comment closed 2026-03-31, but no final publication was located as of retrieval | Draft-only background for future eval work; not an MVP conformance target | [NIST announcement](https://www.nist.gov/news-events/news/2026/01/towards-best-practices-automated-benchmark-evaluations) and [Initial Public Draft](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.800-2.ipd.pdf) |
| OpenAI model policy references | GPT-5.6 Sol is the frontier model; GPT-5.6 Luna is optimized for cost-sensitive, high-volume workloads; both support `high` reasoning | Project execution policy only | [GPT-5.6 Sol](https://developers.openai.com/api/docs/models/gpt-5.6-sol) and [GPT-5.6 Luna](https://developers.openai.com/api/docs/models/gpt-5.6-luna) |

## Required identifiers and media types

- in-toto Statement `_type` is exactly
  `https://in-toto.io/Statement/v1`. Framework version 1.2 does **not** make it
  `Statement/v1.2`.
- AVPax DSSE `payloadType` is `application/vnd.in-toto+json`.
- The in-toto `subject` is the exact AVPax release index, identified by its
  SHA-256 digest. Every subject entry has a digest.
- The AVPax predicate type is provisionally
  `https://raw.githubusercontent.com/oakinwusi/avpax/main/spec/attestation/v1/predicate.schema.json`. Domain control must be
  confirmed before the first public artifact; if it is not controlled, change
  the URI before any public release and freeze it thereafter.
- CycloneDX JSON uses `bomFormat: "CycloneDX"`, `specVersion: "1.7"`, and the
  1.7 JSON schema. The conventional output name is `ai-bom.cdx.json`.
- If the CycloneDX BOM is separately attested later, the recognized predicate
  type is `https://cyclonedx.org/bom`. It is not the predicate type of the
  AVPax release decision.
- DSSE signs `PAE(UTF8(payloadType), payloadBytes)` exactly. `keyid` is only an
  unauthenticated lookup hint and never establishes trust.
- A verifier verifies the signature over the exact payload bytes once and
  passes those same verified bytes to the parser. It must not re-read or
  re-parse a different payload from the envelope.

## OWASP Agentic Top 10 mapping

AVPax stores zero or more informative `riskMappings` on authority facts and
changes. The exact 2026 labels are:

| ID | Label | Typical AVPax relationship |
| --- | --- | --- |
| ASI01 | Agent Goal Hijack | prompt/instruction sources and untrusted control inputs |
| ASI02 | Tool Misuse and Exploitation | newly callable tools, broad arguments, write/send/delete powers |
| ASI03 | Identity and Privilege Abuse | credentials, delegated identity, scopes, impersonation, privilege expansion |
| ASI04 | Agentic Supply Chain Vulnerabilities | new models, providers, packages, MCP servers, plugins, or remote tools |
| ASI05 | Unexpected Code Execution (RCE) | shell, interpreters, dynamic code loading, unrestricted execution |
| ASI06 | Memory & Context Poisoning | writable memory, retrieval sources, shared context, persistence |
| ASI07 | Insecure Inter-Agent Communication | agent-to-agent channels and unauthenticated messages |
| ASI08 | Cascading Failures | chained agents/tools and unbounded downstream effects |
| ASI09 | Human-Agent Trust Exploitation | misleading approval or human-in-the-loop boundaries |
| ASI10 | Rogue Agents | unmanaged agents, persistence, self-modification, or unbounded autonomy |

These mappings are explanatory. A mapping is not a finding by itself and does
not mean OWASP assessed or certified the release.

## Informative NIST mappings

The MVP maps capabilities, not organizational conformance:

| AVPax capability | AI RMF 1.0 / AI 600-1 relationship |
| --- | --- |
| AI surface inventory and AI/ML-BOM | GOVERN 1.6; AI 600-1 GV-1.6-001 through GV-1.6-003 |
| Recorded evidence, limitations, and retention-ready packages | GOVERN 1.5 and 4.2; AI 600-1 GV-1.5-003 |
| Intended authority, trust boundaries, users, and deployment context | MAP 1.1 and MAP 4.1 |
| Deterministic pre-deployment checks and coverage limits | MEASURE; AI 600-1 pre-deployment TEVV discussion |
| Baselines, authority changes, and release response | MANAGE 1 and MANAGE 4.1 |
| Third-party models, providers, MCP servers, tools, and APIs | GOVERN 6.1/6.2 and MANAGE 3.1; AI 600-1 GV-6.1-005, GV-6.1-007 through 009, and MG-3.1-005 |
| Hashes, signatures, and provenance metadata | AI 600-1 GV-1.6-003 and MS-2.7-005 |

The mapping is intentionally partial. AVPax does not determine whether an
organization satisfies the AI RMF or the Generative AI Profile.

## Standards update rule

`standards` reads a checked-in catalog containing version, status, retrieval
date, source URL, local schema/test-vector digest, and mapping revision. A
standards update is a reviewed product change. It never silently downloads a
new schema or taxonomy during `scan`, `verify`, CI, or offline verification.
