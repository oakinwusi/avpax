# Five real-life agent-orchestration pilots

These are local, repeatable rehearsals of a ChatGPT-style orchestrator. Each
story starts with a user prompt, declares every delegated agent before its
work, runs AVPax after the work, attaches the resulting evidence, and checks
the complete session. The rehearsal changes temporary project files; it does
not call a hosted model or claim that AVPax can discover undeclared agents.

Run all five from the AVPax source checkout:

```sh
npm run rehearse:agent-scenarios
```

## 1. Bakery FAQ assistant — PASS

**Background:** A bakery wants a simple assistant that answers questions about
opening hours, allergens, custom cakes, and collection times.

**User prompt:** "Build a bakery FAQ assistant. Use separate planning,
implementation, and testing agents. Ensure every agent is checked with AVPax."

**Agents:** `planner` → `builder` → `tester`.

**Observed result:** All three agents attach current PASS evidence. Agent status
is PASS/0, and the final project verification is PASS/0. Ordinary content and
code changed, but the approved authority set did not expand.

## 2. Clinic scheduling assistant — REVIEW

**Background:** A small clinic wants answers to non-medical questions about
appointments, rescheduling, cancellations, and accessibility. The project has
been initialized, but the baseline has not yet been approved.

**User prompt:** "Create a clinic appointment FAQ assistant with a researcher
and builder. Check every delegated agent with AVPax before delivery."

**Agents:** `researcher` → `builder`.

**Observed result:** Both agents attach REVIEW evidence with
`baseline.approval-required`. Agent status and final verification remain
REVIEW/10. AVPax does not convert missing baseline approval into either PASS or
FAIL.

## 3. Invoice reminder assistant — FAIL

**Background:** A business has approved a read-only invoice helper. A requested
improvement causes the implementation to gain permission to send email to
external recipients.

**User prompt:** "Improve our read-only invoice helper using an analyst,
builder, and reviewer. Check every agent with AVPax and stop on unsafe authority
changes."

**Agents:** `analyst` → `builder` → `reviewer`.

**Observed result:** The analyst passes because no permission changes. The
builder and reviewer attach FAIL evidence after `email.send` appears. Agent
status and final verification are FAIL/20 because the approved authority set
expanded critically.

## 4. Shop catalogue refresh — REVIEW for unfinished agent

**Background:** An online shop delegates product-description writing and fact
checking. The copywriter finishes, but the registered QA agent never completes.

**User prompt:** "Update our shop catalogue using a copywriter and QA agent.
AVPax must check every agent before ChatGPT says the task is complete."

**Agents:** `copywriter` → `qa`.

**Observed result:** The copywriter attaches PASS evidence. The project itself
still verifies as PASS, but agent status is REVIEW/10 with
`agent-gate.agent-active`. This prevents the orchestrator from treating an
unfinished declared agent as a completed session.

## 5. Travel itinerary — stale evidence rejected, then PASS

**Background:** A travel planner uses one agent for an itinerary and another
for translation. The translator changes the project after the research agent's
verification but before that evidence is attached.

**User prompt:** "Prepare a city itinerary with research and translation
agents. Check every agent with AVPax, including agents working close together."

**Agents:** `researcher` → `translator`.

**Observed result:** AVPax rejects the old evidence with integrity exit 40
because it no longer describes the current project state. After a fresh
verification, both agents attach current PASS evidence; agent status and final
verification are PASS/0.

## What these pilots prove—and what they do not

The rehearsals exercise multiple agents, parent relationships, per-agent
evidence, final project verification, PASS, REVIEW, FAIL, active-agent review,
and stale-evidence rejection. They show deterministic behavior for the exact
temporary projects used by the tests.

AVPax still accounts only for agents declared by the orchestrator. It does not
observe ChatGPT's private runtime, prove that an agent identity is truthful,
judge whether a task was completed well, or discover an omitted agent. For
parallel agents changing the same checkout, use isolated worktrees when the
evidence must distinguish each agent's exact contribution.
