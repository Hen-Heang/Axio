---
name: ax-finish
description: "Prepare work for review: status, diff, acceptance criteria, final checks, what is unverified, a commit message, an optional PR description and a handoff. Commits nothing."
argument-hint: "Optional: anything the reviewer should know"
disable-model-invocation: true
---

# Finish task (/ax-finish)

Generated from the `ax-finish` workflow and the `handoff` skill in the AX harness.
Edit those, not this file.

Request: $ARGUMENTS

## Inputs

- Optional: anything the reviewer should know

## Steps

1. Read git status and the diff; name unrelated changes and leave them alone.
2. State the goal in the requester's terms.
3. List what was actually completed, separately from what was attempted.
4. State the current status honestly, including partial work.
5. List changed files and the decisions behind them.
6. List blockers and the approaches that were tried and failed, so they are not repeated.
7. State the verification status of every claim.
8. List concrete next steps.
9. Check each acceptance criterion against recorded evidence; list the unverified ones.
10. Name the final checks the project requires and whether a current result exists for each.
11. Draft a commit message and an optional pull request description.
12. Write the handoff so the next session can resume from it.

## Output

- Status and unverified requirements
- Commit message
- Optional PR description
- Handoff
- A handoff record covering goal, completed work, status, changes, decisions, blockers, failed attempts, next steps, and validation.

## Before finishing, check

- Another session could resume from the record alone.
- Every status claim matches evidence; unverified work is labelled unverified.
- Failed attempts are recorded rather than quietly omitted.

## Stop and say so when

- The work is blocked on a decision only a human can make; say so in the record.

## Permissions

- Committing, pushing and opening a pull request stay your decision; this workflow does none of them.
- Never commit, push, merge, deploy, read a secret or write to a database as part of this command.
- Report each check as passed, failed, skipped, blocked or not run. Not run is never passed.

Example: `/ax-finish Prepare this task for review`
