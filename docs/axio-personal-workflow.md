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
| Resume summary with branch, last test result and remaining work | **Planned** (V2.7 remainder) | see below |
| A terminal for a project without a task | **Planned** | today a terminal belongs to a task |
| Multi-repository workspaces (frontend + API + local infra) | **Planned** (V2.8) | see below |
| Service dependencies and start order | **Planned** (V2.8) | |
| Embedded preview | **Planned** (V2.8); Preview opens the browser today | |
| Project, task and session memory | **Planned** (V2.9) | see below |
| Context preparation (preview, choose sections, copy) | **Planned** (V2.9) | |
| Save progress → Markdown / Obsidian export | **Planned** (V2.9) | |
| Explain changes (English, Khmer, Korean) | **Planned** (V2.9) | |
| Orchestrated workflows | **Planned** (V3) | `axio-orchestration-roadmap.md` |

## Planned, in order

**V2.7 remainder: resume.** Per project, remember the last task, session, draft, view and
the branch and revision seen last time; show "Last work / Remaining / Changes" only from
recorded facts, and warn when the branch or revision changed outside Axio. Nothing reruns
on reopening.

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
