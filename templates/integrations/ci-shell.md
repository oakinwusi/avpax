Run `npx --yes avpax-cli@0.1.0 verify . --format json` and preserve its exit
code. Use the local packed or source-built path before npm publication. Exit
0 is PASS, 10 REVIEW, 20 policy FAIL, 30 invalid input, 40 integrity failure,
50 incomplete scanning, and 70 internal failure. CI may initialize
provisionally but cannot run approve. Keep approval keys and passphrases out of
CI and agent environments.
