# AVPax with AI coding agents

AVPax has a vendor-neutral integration contract: invoke the shell CLI, request
JSON, and interpret the documented exit code. These instructions are examples
for major IDEs and agents, not official plugins or partnerships.

```sh
npx --no-install avpax verify . --format json
```

Before npm publication, use the locally installed tarball or
`node /absolute/path/to/avpax/dist/src/bin.js verify . --format json` instead.

Exit `0` permits release, `10` requires review, `20` blocks a policy expansion,
`30` is invalid input, `40` is integrity failure, `50` is incomplete scanning,
and `70` is an unexpected internal error. Agents must not run `init`, accept or
supersede a baseline, weaken policy, edit evidence, or alter catalogs to make a
release pass without explicit human approval. AVPax does not generate or run
application tests and does not produce an HTML report.

Copyable examples are provided for common instruction-file conventions; no
vendor integration is implied.
