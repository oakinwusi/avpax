# avpax-cli

`avpax-cli` is the temporary unscoped npm launcher for AVPax while npm reviews
the preferred `avpax` package name.

```sh
npx avpax-cli init
npx avpax-cli verify
```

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
