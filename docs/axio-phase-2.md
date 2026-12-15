# Axio Phase 2: evaluation and changes (Experimental)

Phase 2 of the Axio workspace plan follows Phase 1's Code, Agent and Review views
([workbench.md](workbench.md#task-workspace-views)). Its brief was to evaluate search and
navigation, language coverage, branding and Settings, and to measure memory with one and
two sessions. This page records what was changed, what was measured, and what was only
evaluated and still needs a decision. Findings come from the code at the time of writing,
not from user research.

## Changed

| Area | Change |
| --- | --- |
| Reliability | A record is written to a temporary file and renamed into place. On Windows that rename now retries EPERM, EACCES and EBUSY briefly, and a session that cannot be saved says why. This was the cause of intermittent session test failures |
| Settings | **Reset layout**, every keyboard shortcut in one list, and the version |
| Dates | Seven places used the browser locale's date format, so a Korean Windows showed Korean dates beside the fixed `2026-12-14 17:06` format used everywhere else. All dates now use the fixed format |
| Memory | `npm run measure:memory` and the measured figures ([workbench.md](workbench.md#memory)) |

Before the retry, the workbench unit suite failed in 2 of 6 runs on this Windows
machine. Afterwards it failed once in 33 runs of the session and store tests and the
full suite, and the last 32 runs were clean. The remaining failure could not be captured, so it is
reduced, not proven gone.

## Phase 2.1 follow-up

- **The remaining save failure is explained and fixed.** On Windows, renaming over a file fails for as long as any handle has it open. The workbench's own reads of a session (a page load, the stream route) were holding it. A stress test (`tests/file-gate.test.ts`: 150 writes against three continuous readers) failed in 3 of 3 runs with only the retry, with `EPERM (rename)`. After reads and renames of one file were made to take turns (`lib/server/file-gate.ts`), it passed in 7 of 7 runs. The retry stays, for other programs. The error message and server log now name the error code.
- **Gap 1 is done for one conversation:** Find in conversation searches only the open pane's rendered text. There is still no search across sessions, by design.
- **Gap 2 is done:** Alt+1, Alt+2 and Alt+3, after a conflict check ([workbench.md](workbench.md#task-workspace-views)).
- **Localization structure:** an English catalog with empty Korean and Khmer catalogs that fall back to English ([workbench.md](workbench.md#interface-text-and-languages)).
- **Duplicate controls:** the Agent view offered New session both in the session picker and as a button beside it. The picker now lists sessions only.

## Measured: memory

With one session the task page holds about 5.0 MB of live JavaScript heap. A second
session beside it adds about 0.1 MB and 385 DOM nodes. Switching views 60 or 120 times
leaves the DOM and listener counts unchanged, and the heap levels off at about
6.5 MB. Memory does not justify a desktop wrapper yet. The server and the AI client were
not measured.

## Evaluated: search and navigation

What exists:

- The command palette (⌘K / Ctrl+K) finds projects, every task, the 100 most recent sessions, templates, settings, the engineering reference, commands and, on a task page, the three views. Its index holds names, titles and statuses only. Descriptions, prompts and replies are left out by design.
- The sidebar tree shows each project's open and blocked tasks (up to 12) and each task's five most recent sessions.
- Home's **Needs you** lists sessions awaiting a reply, failed turns and tasks waiting for review.

Gaps, in order of likely value:

1. **No search inside conversations or diffs.** A reply or a changed path cannot be found from the palette. Indexing reply text would change what the palette may read, so it needs a decision about the index's privacy rule first.
2. **No shortcut for the three views.** They are reachable by tab keys and the palette. A dedicated chord (for example Alt+1, Alt+2, Alt+3) is cheap, but should be checked against browser and IDE bindings before it is added.
3. **Older sessions** beyond the newest 100 are reachable only through their task. That is acceptable at current volumes.

Recommendation: add the view shortcut after checking for conflicts. Treat conversation
search as a separate decision.

## Evaluated: language coverage

The interface is English only, and no Korean or Khmer text was added in this phase.

- **Text.** 44 components and 25 pages hold their text inline, and no localization library is installed. Server messages (access refusals, storage and validation errors) also reach the page as English sentences.
- **Language attribute.** `<html lang="en">` is fixed.
- **Dates.** They now use one fixed format, which suits every locale until a per-language format is wanted.
- **Fonts.** The font stack is English-first (Segoe UI Variable, then platform faces). A Korean or Khmer interface would need its own face named in the stack.

Recommended order, when localization starts:

1. Return error codes from the API and keep the sentences on the client, so one catalog holds them.
2. Move the shell (navigation, palette, view switcher, Settings) into a catalog first. It is the smallest surface every page shares.
3. Set `lang` from the chosen locale, and add each language's font to the stack.
4. For Khmer, check line breaking and text widths in the browser tests at 390 px. Khmer writes words without spaces, so wrapping needs checking rather than assuming.

## Decided: the product name

> **Decided on 2026-12-14: option (a).** The app is now called Axio everywhere: the
> workbench, `packages/reference`, the showcase, `AGENTS.md` and the current docs.
> `npm run axio` starts it; `npm run axweft` and `npm run workbench` still work.
> Internal identifiers were kept: the data folder, `AX_WORKBENCH_*` variables, package
> names, the showcase's stored theme key and the Vercel project `axweft-showcase`.
> Historical records keep the old name. The text below is the evaluation as written.

The workbench and its documentation still said **Axweft**. The name also appears in the
shared engineering reference (`packages/reference`), which both the workbench and the
public showcase render, and throughout the showcase itself. Renaming only the workbench
would leave the app saying Axio in some places and Axweft in others, including its
brand mark. Renaming everywhere would change the public showcase, which this phase was
not to modify. The rename was therefore not made.

Options:

- **(a)** Rename everywhere in one change, including the showcase and `AGENTS.md`. Internal identifiers stay the same: storage keys, the cookie, environment variables and package names.
- **(b)** Keep Axweft for the app and use Axio only for the project.

## Not in Phase 2

The file explorer, editing, a terminal, browser preview, Git writes and background
agents remain the separate technical review that note 07 calls Phase 3. Each would
relax a boundary in [AGENTS.md](../AGENTS.md) and needs a decision before any code.
