Run `npx --no-install avpax verify . --format json` and preserve its exit
code. Use the local packed or source-built path before npm publication. Exit
0 is PASS, 10 REVIEW, 20 policy FAIL, 30 invalid input, 40 integrity failure,
50 incomplete scanning, and 70 internal failure. Baseline acceptance and
replacement always require explicit human approval.
