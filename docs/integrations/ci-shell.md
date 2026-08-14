# Shell and CI integration

The durable integration is a process exit code plus stable JSON. Run from the
application root or pass its path explicitly:

```sh
npx --no-install avpax verify . --format json > avpax-result.json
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
diagnostics go to stderr. Agents may inspect evidence and propose changes but
must never accept, replace, supersede, weaken, or edit a baseline without
explicit human approval.

Before npm publication, replace the `npx --no-install` invocation with the
absolute path to the locally installed tarball or source-built `dist/src/bin.js`.
