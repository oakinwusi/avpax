# npm publication runbook

The package metadata is `@oakinwusi/avpax@0.1.0`, but the public package must be checked
at the registry immediately before release. The first version is a one-time,
interactive bootstrap publication: Trusted Publisher settings live in the
settings of an existing npm package, so they cannot be configured while
`@oakinwusi/avpax` is absent. The bootstrap is authenticated by the maintainer and must
not claim npm Trusted Publishing or OIDC provenance.

The checked-in `.github/workflows/publish.yml` is for versions after the
bootstrap, once the npm Trusted Publisher is configured. Do not dispatch it
for `v0.1.0`; its existing-version guard must reject that version.

## Ordered gates

1. Confirm the npm account is the intended owner, its email is verified, and
   2FA is enabled for authorization and publishing. Do not put an email,
   password, OTP, passkey, or recovery code in this repository or its logs.
2. Confirm `npm view @oakinwusi/avpax` returns the expected not-found result. A 404 is
   only a point-in-time availability check; it does not reserve the name.
3. Merge the independently approved release-preparation commit to `main`.
   Record the exact clean commit that will become `v0.1.0`.
4. Configure the GitHub `npm` environment before any dispatch. Require a
   reviewer, allow only `v*` release tags, keep it secret-free, and prevent
   self-review when a second trusted reviewer is available.
5. From a clean checkout of that exact commit, run locked install, build, all
   tests, package validation, and deterministic pack inspection. Record the
   file list, SHA-1, SHA-256, and npm integrity value; stop on any mismatch.
6. Create and push the annotated tag `v0.1.0` at that exact `main` commit.
   Wait for the tag CI checks and inspect their results.
7. Publish the exact inspected tarball once, interactively, as a public
   package. This is the only bootstrap publication and uses the maintainer's
   npm authentication and 2FA challenge.
8. Verify the registry version, dist-tag, repository metadata, registry
   tarball digest, the public `npx @oakinwusi/avpax` path, and the installed
   `avpax` binary in an unrelated temporary project.
9. Only after the package exists, configure npm Trusted Publishing with:
   `oakinwusi` / `avpax` / `publish.yml` / environment `npm`, allowing the
   `npm publish` action. npm's workflow field is the filename only, not the
   `.github/workflows/` path.
10. Set package publishing access to require 2FA and disallow traditional
    tokens. Trusted OIDC publishing remains allowed by that setting.
11. For later releases, bump the package version on an approved `main` commit,
    create the matching `v<version>` tag, wait for CI, obtain the `npm`
    environment approval, and manually dispatch `publish.yml` from that tag.
    The workflow checks the tag/version match, npm CLI version, package
    contents, and registry state before publishing.

The workflow uses a GitHub-hosted Node 24 runner, requires npm CLI 11.5.1 or
newer, grants only `contents: read` and job-scoped `id-token: write`, and has
no `NPM_TOKEN` or long-lived npm secret. Trusted Publisher releases use
short-lived OIDC authorization and npm automatically generates provenance for
eligible public GitHub releases. The manually authenticated bootstrap has no
such Trusted Publishing provenance claim.

## Stop and incident rules

Stop before publishing if the name is no longer available, the account or 2FA
state is wrong, the commit/tag/hash differs, CI or package validation fails,
the registry response is ambiguous, the environment is unprotected, or a
publish command requests an unexpected token. Do not dispatch the workflow for
`v0.1.0`.

After an accidental publication, freeze announcements and future releases,
preserve the tarball and logs, and prefer publishing a corrected version plus
deprecating the bad version. npm name/version pairs cannot be reused after
unpublishing; full unpublishing can also block the name for 24 hours. If
credentials are exposed, remove the Trusted Publisher, disable the release
path, revoke tokens, rotate account security material, and audit GitHub access
before any further publication.

## Verification commands

Before bootstrap publication:

```sh
npm view @oakinwusi/avpax
npm ci --ignore-scripts
npm run build
npm test
npm run package:validate
npm pack --ignore-scripts
```

After publication, compare the registry artifact with the inspected tarball
and run:

```sh
npm view @oakinwusi/avpax@0.1.0 name version dist-tags.latest repository dist.integrity dist.shasum --json
npx --yes @oakinwusi/avpax@0.1.0 --help
npx --yes @oakinwusi/avpax@0.1.0 init
npx --yes @oakinwusi/avpax@0.1.0 verify
```

Until the registry check succeeds, use the source-build or local packed-
artifact fallback in the main README. No publication, tag, release, or npm
settings change is implied by this document.
