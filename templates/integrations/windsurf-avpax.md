Use `npx --yes avpax-cli@0.1.0 verify . --format json`; investigate REVIEW and
FAIL instead of editing evidence or policy. Exit 0 permits, 10 reviews, 20
blocks, 30 rejects invalid input, and 40 rejects integrity failures. Never
run approve, access the approval key/passphrase, or replace or supersede a
baseline. Init may prepare only a provisional baseline.
For a requested agent-gate session, register every subagent with `avpax agent
begin`, attach current verify evidence with `avpax agent end`, and require final
`avpax agent status`. AVPax accounts only for agents you declare.
