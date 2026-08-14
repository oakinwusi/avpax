# Operator guide

## A bounded release check

1. Work from a clean, isolated checkout and inspect `avpax.release.yaml`.
2. Run `avpax init --accepted-by <human-assertion>` once after human review.
3. Run `avpax verify --format human` for a readable decision and
   `avpax verify --format json` for automation.
4. Preserve the evidence directory and its manifest; do not edit it in place.
5. Treat PASS, REVIEW, and FAIL as distinct policy outcomes.

The accepted baseline and policy are trust inputs. `verify`, CI, Actions, and
agents do not update them. Baseline replacement requires explicit human review,
acceptance metadata, and an exact compare-and-swap digest.

## Exit handling

| Exit | Meaning | Operator action |
| ---: | --- | --- |
| 0 | PASS | Continue only under the inspected policy. |
| 10 | REVIEW | Inspect coverage or ambiguity and decide explicitly. |
| 20 | FAIL | Block the release and inspect authority changes. |
| 30 | Invalid input/configuration | Correct the command or trust input. |
| 40 | Integrity/signature/tamper failure | Discard the result and investigate. |
| 50 | Incomplete execution | Resolve the missing scan or filesystem input. |
| 70 | Internal error | Preserve diagnostics and reproduce locally. |

Human output is for people; stable JSON is for agents. Agents may summarize a
result but may not convert REVIEW or FAIL to PASS or accept a new baseline.
