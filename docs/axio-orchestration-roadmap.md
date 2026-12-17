# Axio V3: orchestration roadmap

Status: **Planned**. Nothing on this page is implemented. It records the design so V3 can
be built in bounded steps without loosening the boundaries in `AGENTS.md`. Each step that
widens what Axio may execute needs the person's explicit decision, recorded there, as
every earlier one did.

## Goal

One request, several coordinated actions, a result the person can verify. Axio does the
routine glue (find the project, gather permitted context, run approved checks, collect
evidence) and the person keeps every decision that changes code, history or anything
outside the computer.

## Workflow

```mermaid
stateDiagram-v2
  [*] --> Received
  Received --> ProjectResolved: deterministic match / person picks
  ProjectResolved --> ContextGathered: permitted, previewed context
  ContextGathered --> Analysed: AI suggestion
  Analysed --> Planned: AI suggestion
  Planned --> AwaitingApproval
  AwaitingApproval --> Implementing: person approves plan digest
  AwaitingApproval --> Cancelled
  Implementing --> Checking: person's own client edits (manual session)
  Checking --> Evaluating: approved commands, recorded runs
  Evaluating --> Implementing: failed check, retry ≤ N, person sees why
  Evaluating --> Reviewing: evidence current
  Reviewing --> DeliveryPrepared: person accepts review
  DeliveryPrepared --> ProgressSaved
  ProgressSaved --> [*]
  Implementing --> Failed
  Checking --> Failed
  Failed --> [*]
  Cancelled --> [*]
```

Every arrow is a recorded transition with who caused it (person, Axio, an AI suggestion),
when, and the inputs' digests, so the history can be replayed and audited.

## Rules the design keeps

- **Suggestion is not execution.** An AI response proposes a plan, a command or a
  conclusion; only Axio's deterministic code executes, and only what the person approved.
- **An LLM response is never evidence.** A check passes only from a recorded run of an
  approved command against the current revision (the V2.6 verification rules).
- **Bounded retries.** A failing check may return to Implementing at most N times
  (default 2), each visible with its reason; then the workflow stops as Failed.
- **Cancellation everywhere.** Cancel ends the workflow and every process it started,
  using the V2.7 ownership model (own process group, never another program).
- **Approvals carry digests.** The plan, each command and each delivery step is approved
  by digest; a change invalidates the approval.
- **Cost awareness.** Each AI step records the provider, model and the token/cost figures
  the provider reports; unknown is shown as unknown, never estimated as fact.
- **Work and Personal stay apart.** A workflow belongs to one mode; context, memory and
  providers never cross.

## Capabilities, each a bounded workflow

| Capability | Executes | Needs a new decision in AGENTS.md |
| --- | --- | --- |
| Bug investigation | read code, read logs of owned services, approved tests | no |
| Feature implementation | person's own client in a manual session (as today) | no |
| Code review | read diff, AI suggestion | no |
| Generate tests | AI suggestion; the person's client writes files | no |
| SQL analysis | metadata-only database access | **yes** (database connection) |
| Refactoring | as implementation | no |
| GitHub PR preparation | draft text only | **yes** for any GitHub write |
| Deployment diagnostics | read-only status from a provider | **yes** |

## Out of scope for V3

Automatic push, merge or deployment; automatic parallel agents; any write to a
database; enabling a provider or MCP write tool on the person's behalf.
