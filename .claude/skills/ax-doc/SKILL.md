---
name: ax-doc
description: "Update only the documentation the actual change affects, keeping history and avoiding duplicate summaries."
argument-hint: "What changed, or which document is out of date"
disable-model-invocation: true
---

# Update documentation (/ax-doc)

Generated from the `ax-doc` workflow and the `document` skill in the AX harness.
Edit those, not this file.

Request: $ARGUMENTS

## Inputs

- What changed, or which document is out of date

## Steps

1. Read the change before the documents.
2. Read the actual change: the diff, or the code behind the behaviour, not a summary of it.
3. Find the documents that describe that behaviour: the area's guide, the README section, configuration references.
4. Update only the statements the change made wrong or incomplete, in the document's existing style.
5. Keep history: never rewrite a dated decision, handoff or changelog entry; add a dated note instead.
6. Do not add a second summary of something already documented elsewhere; link to it.
7. Check that every command, path, flag and name you wrote exists.
8. Propose the exact edits; they are made in your own client after you approve.

## Output

- Documents to change and the statements that change
- Documents left alone and why
- The documents changed, each with the statement that changed and why.
- Documents that may also be affected but were not changed, and why.

## Before finishing, check

- Every command, path and name in the changed text exists in the repository.
- No historical record was rewritten.
- No secret, token, internal hostname or personal data was written.

## Stop and say so when

- The code and the documentation disagree and it is unclear which one is wrong; ask rather than pick one.
- The change needs a decision record that only the person can make.

## Permissions

- Edits are made by your own client, after you approve them.
- Never commit, push, merge, deploy, read a secret or write to a database as part of this command.
- Report each check as passed, failed, skipped, blocked or not run. Not run is never passed.

Example: `/ax-doc Update the README for the new launcher`
