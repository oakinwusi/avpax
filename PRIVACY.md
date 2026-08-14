# Privacy and telemetry

AVPax collects and transmits no telemetry. The local CLI does not require an
account, hosted service, external API, or network connection for scanning,
policy decisions, signing, or offline verification.

Generated evidence remains in the project or a local output directory unless
an operator deliberately copies or shares it. Evidence may contain sensitive
source locations, capability names, dependency metadata, and cryptographic
digests. Review and minimize it before sharing; do not include secrets or raw
prompts in a report.

The npm registry and GitHub runner can be used by an operator for installation
or CI, but those are explicit external workflows rather than AVPax telemetry.
The product does not upload evidence automatically.
