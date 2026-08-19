# avpax-cli

`avpax-cli` is the temporary unscoped npm launcher for AVPax while npm reviews
the preferred `avpax` package name.

```sh
npx avpax-cli init
npx avpax-cli approve
npx avpax-cli verify
```

This is the normal onboarding path; only one `verify` is needed. `init` creates
a provisional baseline. An optional `verify` before `approve` returns REVIEW
and demonstrates that state, but it is not required. `verify .` and bare
`verify` are alternatives.
The approval command keeps its protected private key outside the project; only
the trusted public key and signed approval are stored with project inputs.
AVPax proves possession of that trusted key, not that the caller is human.
The signer label is self-asserted and every approval reports
`humanPresenceVerified: false`.

For orchestrated subagents, the IDE-neutral commands are `agent begin`,
ordinary `verify`, `agent end --evidence <dir>`, and final `agent status`.
AVPax accounts for agents declared by the orchestrator and explicitly does not
claim discovery of omitted agents.

It installs and invokes the exact published `@oakinwusi/avpax@0.1.0` core
package. The launcher contains no application logic, install scripts,
telemetry, network client, or additional runtime authority. Its dependency is
pinned exactly rather than using a version range.

AVPax performs local, deterministic release checks for AI-generated
applications. It does not guarantee safety, provide certification, or claim
comprehensive discovery. See the
[AVPax repository](https://github.com/oakinwusi/avpax) for usage, limitations,
standards mappings, evidence formats, and source code.

If npm approves the unscoped `avpax` name, this launcher will be deprecated in
favor of `npx avpax` with a clear migration notice.
