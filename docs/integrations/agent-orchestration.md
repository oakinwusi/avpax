# Gate an orchestrated agent session with AVPax

AVPax offers a vendor-neutral declaration protocol for an LLM or IDE that
orchestrates subagents. It does not spawn agents or depend on a particular
model, IDE, API, or agent framework.

## Runnable workflow

Give the implementation a stable session identifier. Before invoking each
agent, register it:

```sh
npx --yes avpax-cli@0.1.0 agent begin . \
  --session implementation-42 \
  --agent planner \
  --role planning \
  --task "Plan the requested implementation" \
  --format json
```

Register a child after its parent:

```sh
npx --yes avpax-cli@0.1.0 agent begin . \
  --session implementation-42 \
  --agent implementer \
  --parent planner \
  --role implementation \
  --task "Implement the approved plan" \
  --format json
```

After that agent's work is present in the project, run the ordinary release
check. It always emits an evidence path, including for REVIEW and FAIL:

```sh
npx --yes avpax-cli@0.1.0 verify . --format json
```

Attach that exact evidence directory to the agent record:

```sh
npx --yes avpax-cli@0.1.0 agent end . \
  --session implementation-42 \
  --agent implementer \
  --evidence .avpax/release-check/runs/<run-id> \
  --format json
```

Repeat those steps for every declared agent. Finish with:

```sh
npx --yes avpax-cli@0.1.0 agent status . \
  --session implementation-42 \
  --format json

npx --yes avpax-cli@0.1.0 verify . --format json
```

`agent status` returns PASS/0 only when at least one agent is registered, no
agent remains active, and every registered agent attached PASS evidence for
the project state that existed when it ended. It preserves REVIEW/10 and
FAIL/20. A missing parent, altered record, malformed record, or evidence for an
older project state fails closed.

The final ordinary `verify` remains necessary because the agent gate describes
the orchestration record; it does not replace the release check.

## Copyable instruction for an orchestrating LLM

```text
Use AVPax's agent gate for every subagent you create during this task.

Use one stable session ID. Before invoking a subagent, run `npx --yes
avpax-cli@0.1.0 agent begin . --session <session> --agent <unique-id> --role
<role> --task <bounded-task-description> --format json`. Include `--parent
<parent-id>` for a subagent created by another registered agent.

After each agent's work is present, run `npx --yes avpax-cli@0.1.0 verify .
--format json`. Even when its exit code is 10 or 20, read the JSON evidence
path. Then run `npx --yes avpax-cli@0.1.0 agent end . --session <session>
--agent <unique-id> --evidence <evidence-path> --format json`.

Do not omit, reuse, or invent agent IDs. Do not edit AVPax records or evidence.
At the end, run `npx --yes avpax-cli@0.1.0 agent status . --session <session>
--format json`, followed by the final `npx --yes avpax-cli@0.1.0 verify .
--format json`. Report both outcomes without converting REVIEW or FAIL to PASS.
```

## Boundaries and assumptions

- AVPax can account only for agents declared by the orchestrator. It cannot
  discover an unreported or hidden agent. Machine output states
  `omissionDetection: "orchestrator-declared-only"`.
- The task description is stored only as a SHA-256 digest. Agent identifiers,
  roles, parent relationships, release digests, and AVPax evidence digests are
  recorded locally under the ignored AVPax runs directory.
- `agent end` accepts only a structurally and semantically verified AVPax
  evidence package matching the project's current release digest. Old evidence
  cannot close a newly changed agent state.
- These local records are not signatures. AVPax detects malformed records and
  broken begin/end bindings, but a party able to rewrite the entire local AVPax
  state can fabricate a different declaration history. Use signed external
  workflow logs when protection against a hostile local operator is required.
- For parallel agents, prefer a separate worktree or isolated checkout per
  agent. Evidence from agents sharing one changing directory can cover combined
  state and should not be treated as proof that one agent alone caused a change.
- AVPax records release-check results. It does not judge the quality of an
  agent's reasoning, truthfulness, or task completion beyond the attached
  release evidence.
