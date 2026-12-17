# Axio verification evidence (V2.6)

Status: **Implemented** for Work mode TRDs; unit- and browser-tested with synthetic data.

## The rule

Evidence belongs to the version of the requirement it was recorded against. When a
criterion changes, earlier evidence stays visible as **Historical** but no longer counts,
and **Passed needs fresh evidence**. A criterion counts as verified only when it is
*Passed* with tool-observed or human-confirmed evidence for the current requirement, or
*Not applicable* with a reason written for the current requirement.

Never enough on their own: an AI statement, imported review comments, a Gradle or Maven
build. *Blocked* needs a reason; *Not applicable* needs a justification.

## The bug this fixes

Before V2.6, saving *Passed* again after a requirement change kept the earlier evidence
and stamped the result with the new text's hash. The old evidence then counted for the
new requirement, so a changed criterion could be marked verified without being checked
again. The fix is in the shared rules (`apps/workbench/lib/work/verification.ts`), so the
page, the results API, JUnit import, readiness, summaries and the AI context all agree.

## How it works

- **Revision.** `criterionRevision()` fingerprints the criterion's text, given, expected
  and *how to verify*. A change to any of them is a new revision.
- **Evidence revision.** Every new evidence entry is stamped with the current revision by
  the server; a revision sent by a client is ignored.
- **Since.** Each criterion records when its current revision became current
  (`criteriaSince`). Evidence or results from before that moment never count. This is
  what stops a requirement that changes **back** to an earlier text from reviving the
  superseded evidence.
- **History.** Earlier evidence is kept (up to 30 entries per criterion; trimming drops
  the oldest history first and never the evidence that justifies the current result).
  The previous requirement text is kept for *View previous requirement* (in memory only
  when *Keep TRD text on disk* is off).

```mermaid
sequenceDiagram
  participant P as Person
  participant A as Axio
  P->>A: Passed + JUnit evidence (revision r1)
  A-->>P: Verified
  Note over A: WE-ADP changes AC-01 → revision r2, since = t1
  A-->>P: Requirement changed. Verify again.
  P->>A: Passed, no new evidence
  A-->>P: Refused: earlier evidence does not count
  P->>A: Passed + new evidence (r2, after t1)
  A-->>P: Verified
```

## Older records

Records written before V2.6 have only a text hash. An unchanged legacy result stays
valid, and is stamped with the current revision the next time it is saved. If a legacy
record still shows an unacknowledged *requirements changed*, every criterion is treated
as changed at that moment (the conservative reading, since the old record cannot say
which one changed). The first refresh of a legacy record does not raise a false change.

## Tests

`apps/workbench/tests/verification-revisions.test.ts` covers the 20 regression cases of
the V2.6 brief (original + JUnit or human evidence, no evidence, AI only, build only,
changed requirement with old or new evidence, changed verification instructions, revert,
summaries, review readiness, legacy migration, direct API submission, history limits),
and `e2e/workflow-repositories.spec.ts` repeats the change-and-re-verify path in the
browser, including a direct API call that is refused.
