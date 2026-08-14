# AVPax agent instruction example

Before release, run:

```sh
npx --no-install avpax verify . --format json
```

Preserve the exit code and inspect `outcome`, `reasonCodes`, evidence paths,
and digests. Never run `init`, accept, replace, supersede, weaken, or edit a
baseline, policy, catalog, or evidence package without explicit human approval.
Do not interpret a model opinion as a verified claim. Exit 0 is PASS, 10 is
REVIEW, 20 is policy FAIL, 30 is invalid input, 40 is integrity failure, 50 is
incomplete scanning, and 70 is an internal failure.
