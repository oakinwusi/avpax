# npm publication preparation

The `avpax` package is currently unpublished. Phase 1 only prepares a guarded
workflow; it does not publish, create a tag, or configure npm.

Before the first Phase 2 publication, configure npm Trusted Publishing for:

- package: `avpax`
- GitHub repository: `oakinwusi/avpax`
- workflow: `.github/workflows/publish.yml`
- environment: `npm`

Protect the `npm` environment with a required reviewer and restrict the
workflow to the intended release tags. Then manually dispatch the workflow
from an existing `v<package-version>` tag. The workflow refuses branches and
pull requests, checks that the tag exactly matches `package.json`, and fails
before publishing if that package version already exists or the registry
response is ambiguous.

The runner uses Node 24 and requires npm CLI 11.5.1 or newer. It grants only
`contents: read` and job-scoped `id-token: write`; it does not use an
`NPM_TOKEN` or any long-lived npm secret. `npm publish --access public` obtains
short-lived OIDC authorization from the configured trusted publisher.

Until those npm-side settings and the deliberate Phase 2 dispatch are
complete, users should use the source-build or local packed-artifact fallback
documented in the main README.
