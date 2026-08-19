# Shell and CI integration

The durable integration is a process exit code plus stable JSON. Run from the
application root or pass its path explicitly:

```sh
npx --yes avpax-cli@0.1.0 verify . --format json > avpax-result.json
status=$?
case "$status" in
  0) echo "release check PASS" ;;
  10) echo "release check requires review" >&2 ;;
  20) echo "release check FAIL" >&2; exit 20 ;;
  30|40|50|70) echo "AVPax could not produce a trusted result" >&2; exit "$status" ;;
esac
```

Use `--format human` for an operator terminal and `--format json` for an
agent. JSON mode writes exactly one validated result object to stdout;
diagnostics go to stderr. CI may run `init` to create provisional files during
bootstrap, although committing reviewed initialization from a workstation is
usually simpler. CI can never run `approve`. Agents may inspect evidence and
propose changes but must never approve, replace, supersede, weaken, or edit a
baseline.

For an exact locally installed core tarball, replace the launcher invocation
with `npx --no-install avpax verify . --format json`. Before npm publication,
use that local path or the source-built `dist/src/bin.js`.
