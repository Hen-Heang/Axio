# Axio: the Personal daily workflow (V2.7 → V2.9)

Axio's goal for Personal mode: open it, pick a project, describe what you want or press
Run, and get verified results with fewer applications and fewer manual steps. This page
says what exists today and what is planned, with exact labels.

Labels: **Implemented** (in the code, with tests), **Planned** (designed, not built).
Nothing here claims a feature works beyond the tests named in its document.

## The daily loop

```mermaid
flowchart LR
  A[Open Axio] --> B[Personal mode]
  B --> C[Pick a project<br/>sidebar · ⌘K]
  C --> D{What now?}
  D -->|Run| E[Approve once → service<br/>Preview · Logs · Stop]
  D -->|Ask / Develop| F[Home composer<br/>or task session]
  D -->|Terminal| G[Task terminal<br/>in the project root]
  D -->|Test| H[Approved test command<br/>exit code, not evidence]
  F --> I[Changes view<br/>Git diff]
  I --> J[Verify<br/>recorded quality run]
  J --> K[Handoff]
```

## What exists

| Step | Status | Where |
| --- | --- | --- |
| Work / Personal modes kept apart | Implemented (earlier) | `axio-we-adp-work-mode.md` |
| Register or discover local repositories | Implemented (V2.6) | `axio-repository-matching.md` (scan folders, bounded, read-only) |
| Home: one composer, Needs attention, Continue working | Implemented (earlier) | `app/page.tsx` |
| Home: Running section (only when something runs) | Implemented (V2.7) | `axio-running-services.md` |
| Run / Test / Build / Lint from project metadata, approved once | Implemented (V2.7) | `axio-running-services.md` |
| Running view, sidebar count, Preview, Logs, Stop, Restart | Implemented (V2.7) | `axio-running-services.md` |
| Open in Finder / File Explorer, VS Code, IntelliJ IDEA | Implemented (V2.7) | `axio-running-services.md` |
| ⌘K / Ctrl+K: Go to Running, Run or test _project_ | Implemented (V2.7) | `lib/palette.ts` |
| Task terminals in the project root | Implemented (earlier) | `axio-phase-3-terminal.md` |
| Git changes of a task | Implemented (earlier) | Changes view |
| Verification only from a recorded run; stale evidence rejected | Implemented (earlier) | `axio-verification.md` (`tests/verification-revisions.test.ts` case 8) |
| Continue card on a project page: last conversation, branch, uncommitted files, check result, next step, stale-branch warning | Implemented (V2.8) | `lib/resume.ts`, `components/resume-card.tsx` |
| Quiet task page: conversation state only in the bar, history menu, New conversation, "Ask anything about this project..." with a Send icon, details drawer put away in Personal | Implemented (V2.8) | see "The task page" below |
| Honest states: a reply (even "hi") is *Response ready* in grey, never *Completed*, never verification | Implemented (V2.8) | `lib/session-status.ts` (`conversationState`) |
| A summary of the remaining work kept per task | **Planned** | memory, V2.9 |
| A terminal for a project without a task | **Planned** | today a terminal belongs to a task |
| Multi-repository workspaces (frontend + API + local infra) | **Planned** (V2.8) | see below |
| Service dependencies and start order | **Planned** (V2.8) | |
| Embedded preview | **Planned** (V2.8); Preview opens the browser today | |
| Project, task and session memory | **Planned** (V2.9) | see below |
| Context preparation (preview, choose sections, copy) | **Planned** (V2.9) | |
| Save progress → Markdown / Obsidian export | **Planned** (V2.9) | |
| Explain changes (English, Khmer, Korean) | **Planned** (V2.9) | |
| Orchestrated workflows | **Planned** (V3) | `axio-orchestration-roadmap.md` |

## The task page (V2.8)

- **Header:** project, branch, conversation title, the task's own status and More. The
  views read **Agent, Changes, Verify, Terminal**; each keeps its shortcut (Alt+1 Agent,
  Alt+3 Changes, Alt+4 Verify, Alt+2 Terminal).
- **Bar above the conversation:** only the conversation's state (Ready, Running, Waiting for
  your reply, Reconnecting, Response ready, Last turn failed, Stopped), a **history** menu of
  the task's conversations, **New conversation** and More.
- **Composer:** "Ask anything about this project..." with a Send icon (its accessible name
  says what it does), the assistant and its mode at the left, Stop while Claude Code runs.
  The assistant chosen last (here or on Home) is remembered in this browser, only among
  those connected and turned on; one that is not shows why and a **Settings** button.
  Codex is not supported, so it is not offered.
- **Details drawer:** put away by default in Personal and open in Work, until the person
  opens or closes it once; that choice is kept.
- **Four separate states:** the conversation (the bar), tool steps (the collapsible activity
  groups in each reply), verification (Verify: *Project checks*, only from a recorded run,
  stale when the tree changed) and the task (the header). None is derived from another,
  and none from what a reply says.

### Direct Claude Code

A Personal conversation uses **Manual** (copy the prompt to your own assistant) until the
person turns Claude Code on in **Settings → AI Providers**; Axio never turns it on by
itself. Once on, the composer offers it, the choice is remembered, and the reply streams
with its tool steps (read-only: the fixed argument vector, no edits). **Stop** ends the
turn; a turn that failed offers **Retry**, which sends the same message again in the same
conversation; a later message resumes it. Nothing restarts on its own. Manual stays
available.

A manual conversation can **Continue with Claude Code…** (More). The new conversation
starts with the earlier one attached as context — at most its last 6 turns and 6,000
characters, shown before sending and removable — marked as context only, never verified.
The manual conversation stays as it was in the history.

### Verify, simplified

Personal tasks show by default: **Project checks** (each with its own **Run** / **Run
again**, command, state, exit code, duration, time and output), the latest recorded run
and whether it matches the working tree, the changed files, and one **next action**.
Review, acceptance, attaching an AX CLI run and handoff are under **Advanced**, unchanged.
Work and TRD tasks keep the full layout.

- **Run one check** runs only that command, through the same reviewed plan digest, and
  records every other check as *not run (not selected)*. A run that ran one check is never
  a pass: it is *incomplete* at best, so acceptance still needs every required check.
- **Run all project checks…** is unchanged.
- **Ask AI to fix** puts the failure (check, command, exit code, folder, branch, output tail)
  into the composer and asks for the smallest fix without changing files. Nothing is sent
  until the person sends it, and no file is edited after a failure.
- Output is shown once on the page and not stored, as before.

## Planned, in order

**Resume, remainder.** The Continue card compares the branch with the one recorded at
approval only; a session does not yet record the branch and revision it saw, so a branch
change before approval is not detected. Recording them per session is the next step.

**V2.8: workspaces.** A workspace groups registered repositories without changing their
Git boundaries (`Workspace { id, name, context, repositoryIds, services, startupPreferences }`).
Relationships are suggested, never assumed from similar names, and confirmed by the person.
Services gain explicit dependencies (local infra → backend → frontend) started in order,
each still an approved action of its own repository. Remote databases and external
infrastructure are never started.

**V2.9: memory and progress.** Editable local memory per project (purpose, stack,
conventions, decisions), per task (scope, progress, remaining work, verification results)
and per session (summary, conclusions). Each item records its source, time, whether a
person confirmed it or an AI suggested it, and the Git revision. It can be excluded from AI
context, is never stored in a repository unless exported, never holds credentials, and is
never shared between Work and Personal. **Save progress** drafts a short note from
observed facts (branch, changed files, actual test results) kept apart from the person's
notes and AI summaries, previewed before an export to a folder the person chose, never
overwriting a note and never committed.

## Quick guide (English)

1. Switch to **Personal** at the top of the sidebar.
2. Open a project from the sidebar, or press **⌘K / Ctrl+K** and type its name.
3. Press **Run**. Read the command and folder, add a port if you know it, then
   **Approve and run**. Next time Run starts at once.
4. When it shows **Running**, press **Preview** to open it in the browser.
5. Press **Test** to run its tests. The result shows in the list; it is not verification
   evidence for a task.
6. **Open in ▾** opens the folder in Finder, VS Code or IntelliJ IDEA.
7. **Running** in the sidebar shows everything Axio started; **Stop** ends one. Closing
   Axio stops them all.

## មគ្គុទ្ទេសក៍ខ្លី (ភាសាខ្មែរ)

1. ចុច **Personal** នៅខាងលើរបារចំហៀង។
2. បើកគម្រោងពីរបារចំហៀង ឬចុច **⌘K / Ctrl+K** ហើយវាយឈ្មោះគម្រោង។
3. ចុច **Run**។ អានពាក្យបញ្ជា និងថតឯកសារ (folder) បញ្ចូល port បើអ្នកដឹង រួចចុច
   **Approve and run**។ លើកក្រោយ Run នឹងចាប់ផ្តើមភ្លាមៗ។
4. ពេលវាបង្ហាញ **Running** ចុច **Preview** ដើម្បីបើកក្នុង browser។
5. ចុច **Test** ដើម្បីដំណើរការតេស្ត។ លទ្ធផលបង្ហាញក្នុងបញ្ជី ប៉ុន្តែវាមិនមែនជាភស្តុតាង
   ផ្ទៀងផ្ទាត់ (verification evidence) សម្រាប់ task ទេ។
6. **Open in ▾** បើកថតឯកសារក្នុង Finder, VS Code ឬ IntelliJ IDEA។
7. **Running** នៅរបារចំហៀង បង្ហាញអ្វីៗដែល Axio បានចាប់ផ្តើម។ ចុច **Stop** ដើម្បីបញ្ឈប់។
   ពេលបិទ Axio វានឹងបញ្ឈប់ទាំងអស់។

Axio បញ្ឈប់តែដំណើរការ (process) ដែលវាបានចាប់ផ្តើមប៉ុណ្ណោះ ហើយមិនដំណើរការពាក្យបញ្ជាណា
ដែលអ្នកមិនទាន់យល់ព្រមទេ។
