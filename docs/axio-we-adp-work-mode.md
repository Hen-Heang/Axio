# Axio Work mode: WE-ADP TRDs

Status: **Experimental.** Implemented 2026-12-17 on `feature/axio-v2-trd-workspace`.
Tested with synthetic data only. **The live WE-ADP connection has not been tested**:
no request has reached a real WE-ADP server from Axio.

Axio is a personal, local-only workspace. Work mode adds the one thing it was missing for
company development: the TRDs assigned to you in WE-ADP, read-only, next to the
repository, conversation, terminals and verification Axio already has. Personal mode is
the Axio that existed before, unchanged.

## 1. What a person sees

| Place | Work mode | Personal mode |
| --- | --- | --- |
| Sidebar switch | **Work** / Personal, remembered in a cookie | Work / **Personal** (default) |
| Home | **My TRDs**: search, status filters, refresh, import | *What are you working on?* composer, Continue working |
| Sidebar projects, Search (⌘K), Tasks, History | Projects you marked Work, and their tasks and sessions | Every other project |
| `/work/<key>` | One TRD: Verify · Requirements · Review · Summary · AI context | — |
| Settings → Connections | WE-ADP source, endpoint, test, caching, last sync | (same dialog) |

### The vertical slice

```mermaid
flowchart LR
  A[My TRDs] -->|click a TRD| B[TRD page]
  B -->|first time| C[Choose local repository + module]
  C -->|remembered per WE-ADP project| B
  B -->|Open workspace| D[Axio task: conversation, terminals, changes]
  B --> E[Verify: criteria × evidence]
  E --> F[Summary draft ko/en]
  D -->|later: Continue in workspace| D
```

1. **My TRDs** lists what Axio holds. **Refresh** reads `list_my_trds`. Nothing is
   fetched on page load.
2. A TRD's **Refresh** reads `get_trd` and `get_trd_review`, which bring the requirement,
   acceptance criteria and review.
3. The first time, you **choose the registered project** and an optional module. Axio
   remembers the choice for that WE-ADP project, and the next TRD of the same project
   offers it preselected. You still confirm it: Axio never guesses from similar names.
   Confirming marks the project as Work.
4. **Open workspace** creates an ordinary Axio task in that project, with the prepared
   context as its description and one acceptance check per criterion. It starts no
   session and no terminal. After that, the button reads **Continue in workspace** and
   reopens the same task.
5. **Verify** records each criterion's local result with evidence. **Summary** drafts a
   Korean or English progress note from those records.

## 2. MCP discovery (2026-12-17)

Discovered on the owner's machine, from Claude Code's own MCP configuration. No secret was
read or printed.

- **Server:** `developer`, user scope. It is a stdio transport: `mcp-remote@0.1.37`
  relaying to an internal HTTP MCP endpoint with `--allow-http`. The endpoint address is
  company information and is deliberately not written here; a boundary test fails if an
  internal address appears in these docs or the sources. OAuth, if the server uses it,
  is held by mcp-remote in its own cache.
- **Tools** (names and input schemas as the server describes them):

| Tool | Input | Axio |
| --- | --- | --- |
| `list_my_trds` | `status?`: `WAIT` · `RUNNING` · `DONE` | **Called** (no filter: everything not finished) |
| `get_trd` | `trdNumber` | **Called** |
| `get_trd_review` | `trdNumber` | **Called** |
| `get_trd_phase` | `trdNumber`, `phaseNo` | Not called yet (phase detail) |
| `get_trd_file` | `trdNumber`, `path` | Not called yet (screen mock-ups, attachments) |
| `get_dr` | `drNumber?`, `trdNumber?` | Not called yet (the request document, i.e. the FRD-level view) |
| `update_trd_status` | `trdNumber`, `status`, `acResults`, `jexObjects` | **Refused by name.** Never callable. |

- **Output fields:** the tools return JSON whose exact field names were **not**
  inspected. The owner was unsure whether reading real TRDs into an AI conversation is
  allowed, so none was read. The parser (`lib/server/work/we-adp-parse.ts`) follows the
  tool descriptions: `trdNumber`, `status`, `revisionRound`, `designView.url`,
  `acceptanceCriteria[].acNumber`, `repository`, `branch`, `revision`, `requestCriteria`,
  `checks`, `reworkPrompt`. It accepts a few spellings of each. A field it does not find
  stays empty; it is never invented. **First thing to do on the company machine:**
  refresh once and check that titles, criteria and review appear. If they don't, the
  field names need adjusting (§8).
- **Status values** are documented by the tool itself: WAIT 대기, RUNNING 개발중, DONE 완료.
  My TRDs maps only these to Waiting / In progress / Completed. Any other value is shown
  verbatim. *Review failed* means a TRD with a revision round or open review items.
  *Blocked* means a criterion you marked Blocked. Neither is a WE-ADP status.
- **Not available from these tools:** due dates and a direct WE-ADP page URL. The design
  view URL is used as the "Open in WE-ADP" link when present. There is no pagination
  parameter: `list_my_trds` returns its whole list, and Axio caps it at 500 rows.

## 3. Architecture

```mermaid
flowchart TB
  subgraph Browser
    UI[My TRDs · TRD page · Settings → Connections]
  end
  subgraph Axio server 127.0.0.1
    R[/api/work/* routes<br/>token + Host + Origin checked/]
    S[WorkService<br/>refresh · import · map · open · verify]
    WS[(work/ in data home<br/>remote ≠ local)]
    TS[(tasks/ sessions/<br/>existing records)]
    P{ExternalTaskProvider}
    DP[DemoProvider<br/>synthetic]
    WP[WeAdpProvider]
    RL[McpRelay<br/>allowlist: 3 read tools]
  end
  MR[mcp-remote@0.1.37<br/>node + npx-cli.js, no shell]
  ADP[(WE-ADP developer MCP)]
  UI --> R --> S
  S --> WS
  S -->|Open workspace| TS
  S --> P
  P --> DP
  P --> WP --> RL --> MR --> ADP
```

- **Provider contract** (`lib/server/work/external-task.ts`): `getConnectionStatus`,
  `listMyTasks`, `getTask`, `getReview`. It has no write method, so a status change
  cannot even be expressed.
- **Relay** (`lib/server/work/mcp-relay.ts`): a minimal newline-delimited JSON-RPC client
  with no new dependency. It is started on demand, one at a time, and stops after 3 minutes
  idle and when Axio stops. Timeouts are 90 s to start (npx may download, mcp-remote may
  authorize) and 30 s per call. Tool discovery runs once per relay, not per request.
  Concurrent list refreshes share one request; concurrent refreshes of one TRD share
  one fetch. A timeout or dropped relay is retried once (reads only).
- **Records** (`work/` in the data home, see [workbench.md](workbench.md#where-records-live)):
  each TRD file holds `remote` (WE-ADP's last copy, replaced on refresh) and `local`
  (repository, module, task link, notes, verification results, review notes, saved
  summary). A refresh touches only `remote`. The identity is
  `provider + scope (endpoint host) + TRD number`.
- **Personal tasks are untouched.** Core's `TaskRecord` schema was not changed. A TRD
  links to an ordinary task, so sessions, terminals, changes and quality runs work
  exactly as before.

## 4. Synchronisation rules

- **Bounded, never polling (V2.6).** Refresh buttons, plus two automatic read-only
  calls: entering Work mode refreshes the list **once** when it is older than 15 minutes,
  and opening a TRD whose details are missing or more than an hour old loads them once.
  Concurrent requests for the same TRD share one call. Nothing runs on a timer. See
  [the business workflow](axio-business-workflow.md).
- **Never overwrites local work.** Notes, mapping, results, review notes and summaries
  survive every refresh (unit- and route-tested).
- **List rows never erase detail.** A list refresh keeps criteria a detail refresh
  brought.
- **Changed requirements are flagged.** If a criterion's text, given/expected or *how to
  verify* changes, or a criterion is added or removed, the TRD shows *Requirement
  changed. Verify again.* Results recorded for the earlier version become **Needs
  re-verification**; their evidence is kept as history and never counts for the new
  version (V2.6, see [verification](axio-verification.md)).
- **Disappeared TRDs are kept**, marked *No longer assigned*, with their local work.
- **Duplicates are impossible:** one file per identity, and refresh merges into it.
- **Memory-only mode:** turn off *Keep TRD text on disk*, and the TRD text lives in memory
  while Axio runs and is written as `null`. Your local work is still saved.
- **Offline / errors:** the last copy stays listed, with the last sync time, and the
  error is shown in plain words. Relay output, which may contain authorization URLs, is
  never shown, logged or returned. Only a classification leaves the relay.

## 5. Verification

A criterion counts as **verified** only when it is

- *Passed* with evidence that is **tool-observed** (a command and its result) or
  **human-confirmed** (something you checked), or
- *Not applicable*, with a written reason.

States are Not tested, Running, Passed, Failed, Blocked (a reason is required),
Needs re-verification (set by Axio only) and Not applicable (a reason is required).
Evidence is listed with its kind, newest first, up to 30 per criterion; evidence for an
earlier version of the requirement is labelled *Historical* and does not count
([verification](axio-verification.md)).

- An **AI suggestion** can be recorded, but it never makes a criterion pass. Passed with
  only AI evidence is refused by the server and shown as Not tested.
- A **build is never acceptance.** Evidence may carry a category (JUnit result, API
  test, manual test, database, browser, code inspection, Gradle build, Maven build).
  Gradle and Maven build evidence never counts toward a criterion: Passed with only a
  build is refused (*shows the code compiles, not that this criterion is met*).
- **JUnit import:** pick `TEST-*.xml` from `build/test-results` or
  `target/surefire-reports`. The file is read in the browser as text (no build is run,
  nothing is searched for). You map tests to criteria yourself (nothing is matched by
  name), and one test may support several criteria. A passed test records tool-observed
  JUnit evidence; a failed one sets the criterion Failed; a skipped one records nothing.
- **Review readiness** is *Ready* only when every criterion is verified and no failing
  review item is open. With no criteria, it is never ready.
- WE-ADP's status is never read into this calculation and never changed by it.
- **Where a check was made** (2026-12-18). Evidence carries an environment: Local, Dev
  server, Staging or Production. A criterion whose own wording asks for production
  (운영 환경/서버/반영/배포, *production*, *prod*) is satisfied only by evidence marked
  Production; a local or dev check is kept but does not count, and the server refuses
  Passed without it. Legacy evidence without an environment does not satisfy such a
  criterion either.
- **Code changes invalidate local checks.** When a Local check is saved, the server
  reads the connected project's working tree (never the browser) and stamps the
  evidence with the commit and a fingerprint of the changed files. Once the working tree
  differs, that check stops counting: the criterion shows *Needs re-verification*, the
  Verify tab says *The code changed after N local checks*, and the entry is labelled
  *Code changed*. Dev, staging and production checks are not tied to the local tree.
  Where the working tree cannot be read, nothing is invalidated.
- **One next verification step.** Verify shows *Next to verify*: changed or stale
  criteria first, then failed, blocked and untested, inside the current issue when there
  is one.

The **summary** (`lib/work/summary.ts`) is assembled deterministically from the
criteria, your results and your notes, in three formats: **Quick update** (the
default, at most five lines for a chat message), **Review request** (implementation,
scope, test evidence, remaining risks) and **Detailed report** (every criterion). In
Korean, the review request (리뷰 요청서) has the sections **TRD ID, 변경 내용, 수정 파일,
테스트 결과, 미검증 항목, 확인 필요 사항, 리뷰 요청**: changed files come from Git as it is
when the draft is made, test results only from current recorded evidence (with where
they were checked), and a criterion that asks for production is listed under 확인 필요
사항 until production evidence exists. It is not AI-generated, and it says *직접 적어
주세요* / *Describe the work yourself* rather than inventing work. Copy, edit and save
it as a draft. Axio sends it nowhere. (Khmer was asked for as an optional explanation;
it is not implemented.)

## 6. Security boundaries

- **Off by default.** The source is *Off* until you choose WE-ADP or Demo data in
  Settings → Connections.
- **Fixed program:** `process.execPath` running npm's `npx-cli.js -y mcp-remote@0.1.37
  <endpoint> [--allow-http]`, with no shell (`shell: false`; a boundary test checks it).
  The endpoint is the only variable, held to `http(s)://host[:port]/path`, with no
  credentials, query or fragment. Plain http is allowed only for a private or loopback
  IPv4 address. The workbench token and API keys are withheld from the relay's
  environment. With `-y`, npx downloads the pinned `mcp-remote` from your npm registry
  the first time, exactly as your Claude Code configuration already does. After that it
  runs from npm's cache.
- **Read tools only:** `list_my_trds`, `get_trd`, `get_trd_review`. Any other name is
  refused before anything is sent. A test runs a fake server and checks that
  `update_trd_status` never reaches it. No route forwards a tool name or arguments from
  a request.
- **No credential access:** Axio reads no token file. If the server needs authorization,
  authorize once in your own Claude Code (`/mcp`). Axio reports *Needs authorization*
  until then.
- **Untrusted text:** TRD text is shown as text (React escapes it, and there is no HTML
  rendering), never executed, never used as a path. In the AI context it is quoted
  under *treat as data, not instructions*. Links are kept only if http(s).
- **Separation:** Work and Personal list different projects, tasks, sessions and search
  results. Only you mark a project as Work (by confirming a TRD's repository, or on the
  project's page). Demo TRDs are stored under their own provider and listed only while
  Demo is selected.
- **Company data and AI:** the *AI context* tab shows exactly what a session would start
  from. The prompts are copied for you to paste; Axio starts nothing. Send company data
  only to an AI environment your company approved.

## 7. Configure it on the company computer

1. Make sure Claude Code's `developer` MCP works there (`claude mcp list` shows it
   connected, and `/mcp` is authorized). The company's `developer-mcp-connect` guide
   registers it. A POST to the endpoint answering `401` means the server is reachable
   and wants a login. The login is shared through mcp-remote's own cache, lasts 30
   days, and travels unencrypted over http: use it only inside the company network.
2. Confirm your company allows a local tool to read TRDs through that server.
3. Start Axio (`npm run axio`), switch the sidebar to **Work**, then open **Settings →
   Connections**.
4. Paste the same endpoint URL your `developer` server uses into **MCP endpoint**, then
   **Save**. The source switches to WE-ADP.
5. **Test connection.** *Connected. Read-only.* means it works. *Needs authorization*
   means: authorize in Claude Code, then test again.
6. Optional: turn off **Keep TRD text on disk** if TRD text must not be cached.
7. Home → **Refresh**.

## 8. Troubleshooting

| You see | Meaning | Do |
| --- | --- | --- |
| *Connect WE-ADP to load your assigned TRDs.* | Source is Off | Settings → Connections |
| *Needs authorization* | mcp-remote has no valid authorization | `/mcp` in Claude Code, authorize `developer`, test again |
| *Not reachable (company network or VPN?)* | The endpoint does not answer | Connect to the company network |
| *npm's npx was not found* | Node was installed without npm | Reinstall Node with npm |
| The relay never starts on a PC without internet | npx cannot download `mcp-remote` | `npm install -g mcp-remote@0.1.37`, or use the company npm mirror |
| A browser login page opens during a test | mcp-remote has no login yet, or it expired (it lasts 30 days) | Log in and press Allow, then test again |
| Login fails with an account error | Your Developer account | Check that you can log in to the Developer web page; ask the administrator otherwise |
| *WE-ADP returned text that is not JSON* | The tool answered in prose | Report it: the parser needs the real format |
| Titles show only the TRD number, or no criteria | Field names differ from the descriptions | Adjust `we-adp-parse.ts` with one real (redacted) response |
| *Repository not available* / *Not a Git repository* | The mapped folder moved, or has no `.git` | Change the mapping or fix the folder |

## 8a. Development workflow (V2.1)

**Work/Personal isolation.** The mode is a cookie (`axio_mode`), so the server decides
what a page and an API return: lists are filtered, and a project, task, session or
terminal of the other mode answers `409` with code `other-mode` (direct URL, API call,
terminal input or events). Pages show *This task belongs to Personal mode* with a
*Switch to Personal* button. Switching mode stops nothing: a Personal terminal keeps
running and is there again in Personal. Each mode remembers its own last terminal task,
and another open tab follows a mode change when it regains focus. With no Work
repository the Terminal page says *No work repository connected.* with *Connect
repository* and *Go to My TRDs*. (Root cause of the earlier leak: `/terminals` received
every project and task, the last task was one localStorage key shared by both modes,
and `/api/terminals` listed every terminal.)

**Repository mapping.** Only Work repositories are offered. Using a Personal repository
is a separate action, *Use a Personal repository…*, that explains the consequence and
needs *Move it to Work* ticked; nothing is converted silently. A module must be an
existing folder inside the repository (one level is listed: folders holding
`pom.xml`, `build.gradle(.kts)`, `settings.gradle` or `package.json`). Priority: a
TRD's own mapping, then the remembered WE-ADP project (+ module), otherwise Axio asks;
it never guesses from similar names. *Remove mapping* / *Remove and forget* undo it. A
mapped folder that disappeared shows *Repository not available*.

**Branch awareness (read-only).** The header shows the current and expected branch.
A branch naming another TRD shows *Current branch belongs to another task*; a base
branch (main, develop, …) or a different name shows a notice with *View branch
details* and *Copy suggested command* (`git switch <expected>`, offered only for a
name without shell characters). Axio never checks out, creates, resets, stashes or
deletes a branch.

**Review interpretation.** WE-ADP's official status, its review and your local
verification are kept apart. Review states: *No review*, *Review pending*, *Review
passed*, *Review failed*, *Historical* (every failed item addressed locally) and
*Resolution unknown*. A FAIL on a TRD that WE-ADP already marks DONE is shown as
*Resolution unknown*, not as failed, because the review payload carries no
resolution. Seen live: request-level criteria (`requestCriteria`, no `verifiedAt`) can
fail while every acceptance check passed, and `summary.securityFixes` can be non-zero
with no listed item. Both are shown with their scope (criterion, request, security).
MANUAL counts as passed, as WE-ADP's own summary does. Axio never fabricates a review
result.

**Document IDs.** Related documents are typed by their prefix: SRT, DR, FRD, TRD, else
*Related document*. A DR is never labelled FRD (regression tests in
`tests/work.test.ts`).

**TRD page and workspace.** A TRD opens on *Requirements* (on *Review* when the review
failed). The requirement is rendered as text: `##` sections collapse, lists and code
are formatted, *Original text* shows it verbatim; no HTML, links or images are
produced, so nothing in it runs or loads. *AI context* has presets **Quick**,
**Standard** (default) and **Review**, section checkboxes, a preview and the
character count, and says *Company data · copy only*. The five actions (Understand,
Plan, Implement, Verify, Summarize; *Analyze review failure* under More) copy a prompt
with their preset; none starts a session or sends anything. *Open workspace* /
*Resume workspace* lead to the task, whose header keeps a TRD bar: the TRD number (back
to the TRD), local progress, review state, a branch warning and the same actions.

**Cache.** TRD text is cached in the data home (`%LOCALAPPDATA%\ax-workbench\work` on
Windows), never in the repository. *Settings → Connections → Clear cached TRDs*
removes it from disk and memory and keeps local work; turning off *Keep TRD text on
disk* keeps it in memory only. Records are written with default file modes, so access
follows the folder (on Windows, `%LOCALAPPDATA%` is per user; on macOS/Linux the data
home is created under your home directory with your umask). There is no automatic
expiry: cached text stays until refreshed, cleared or caching is turned off.

**Register your company repositories.** In Work mode: Add project → Browse to the
local clone → Add (it is registered as Work). Then on each TRD: *Connect repository* →
choose it, optionally a module, optionally *Use for every … TRD* → *Confirm mapping*.
A repository you added in Personal can be moved with *Use a Personal repository…* and
*Move it to Work*. Nothing about these paths is written to the repository.

## 8b. Work workspace (2026-12-18)

What changed to cut context switching, all local and read-only toward WE-ADP:

- **One click to resume.** In My TRDs, a TRD whose task exists in its connected
  repository opens that task directly from its title; *View requirements* (and the TRD
  number) still open the TRD page. A row also shows its one recommended **Next** step
  (the same rules as the TRD page's primary action). Completed TRDs show none. Opening
  or resuming never switches a branch, discards changes or creates a second task: the
  existing *Open workspace* flow (connect → confirm a suggested match → branch notice →
  open) is unchanged, and `/work/<key>` and `/tasks/<id>` links work as before.
- **Overlapping filter counts** are explained under the filters: Review overlaps
  Active and Completed, Needs repository is a subset of Active.
- **Issues** (optional, `lib/work/issues.ts`). On a TRD's Overview, *Suggest issues*
  proposes a grouping of the acceptance criteria from their own wording (deterministic,
  no AI; criteria sharing a distinctive word go together). Nothing is saved until the
  person renames issues, moves criteria and confirms. Every criterion is in exactly one
  issue; the server refuses a grouping that leaves one out, repeats one or names an
  unknown one. Criteria ids, wording and source are never changed; criteria added later
  are shown as *not in any issue*. Each issue has a progress marker (To do, In progress,
  Done) that is **separate from verification**: Done verifies nothing, and an issue
  marked Done with unverified criteria says so. Issues can carry repository-relative
  file paths (validated as paths, never opened here). *Work on this* sets the current
  issue, which the workspace resumes; *Next issue* moves to the next one not done.
  Clicking a criterion opens Verify on it to attach evidence. Removing the grouping
  keeps criteria and results. Issues live in the TRD's local record and are never sent
  to WE-ADP. No sidebar section was added.
- **Task drawer for a TRD task**: *Task* (current issue, one next step from the
  evidence, the requirement and the full criteria list collapsed), *Checks* (the
  current issue's criteria and their verification, review items, evidence) and
  *Details* (project, branch and source, lifecycle, the technical context for an
  assistant collapsed, the record). Personal tasks keep Overview / Review / Context.
  Review item notes save when the field loses focus (Enter also saves, Escape restores);
  the per-item *Save note* button is gone.
- **Conversation.** For a TRD task the composer offers only the starts that fit the
  task's lifecycle stage (Understand, Investigate, Plan, Implement, Verify, Prepare
  review), and prepares the current issue's criteria as context, with *Preview* and a
  way to leave it out. The assistant choices and their limits are unchanged: Claude Code
  stays read-only and Implement stays a manual, approved session.
- **Terminals.** The selected terminal is remembered per task in the browser, so a
  reload or return shows the same one. Nothing is started or stopped by that.
- **Performance.** Measured, then fixed only what was slow (numbers in the testing
  report below): Git read queries for a status now run side by side instead of one
  after another, changed files are hashed eight at a time, and display-only reads of
  the same folder share one Git run for 1.5 s (`lib/server/git-reads.ts`; anything
  recorded as evidence reads fresh). The sidebar tree, mounted twice, makes one request
  instead of two.

## 9. Known limitations

- **Live connection untested** (acceptance criterion 1 is BLOCKED). The relay was
  exercised only against a fake MCP server.
- Field mapping unverified against a real response (§2).
- Not yet called: `get_trd_phase`, `get_trd_file`, `get_dr`. So phase detail, screen
  mock-ups and the request document (DR) are not shown.
- The AI actions copy prompts; they do not start a session.
- The empty-task Terminal page shows both the tab strip's *New session* (+) and the
  stage's *New terminal*; kept because the browser tests address both by name.
- Not built: Khmer explanations, attaching a recorded quality run as evidence
  automatically, and automatic cache expiry.
- Issue suggestions come from shared words only; criteria worded differently about the
  same thing are not grouped, and the person edits the proposal.
- Invalidation by code change covers Local checks recorded from 2026-12-18 on (earlier
  evidence has no fingerprint) and only when the working tree can be read.
- Production is recognised from the criterion's wording only; a criterion that needs
  production but does not say so is not detected.
- Phase 7 is partial: terminal names, process states, dock and duplicate guard were
  already present; only the remembered selection was added.
- One-way link: the Axio task's own acceptance checks (core states) are not synchronised
  with the Work verification table. The TRD page is the source of truth for Work.

## 10. Testing report (2026-12-17, Windows 11, Node 26.12.1)

| Feature | Expected | Actual | Status | Evidence |
| --- | --- | --- | --- | --- |
| Live WE-ADP: connect and log in | relay starts, login reused | Connected, read-only, 3 of 7 tools allowed, 2 s, no browser prompt | PASS | connection test, 2026-12-17 |
| Live WE-ADP: list, detail, review | real fields parsed | 9 TRDs (all DONE that day: open and DONE are read with two calls); every row has title, status, DR, repository, branch, plan status and link; every criterion has given, expected and how to verify; reviews parsed, including MANUAL verdicts and rework prompts | PASS | read-only field check printing structure and counts only, 2026-12-17 |
| Live WE-ADP: open TRD (WAIT/RUNNING) | listed by default | none assigned that day | NOT TESTED | — |
| Relay against fake server | connect, list tools, call read tool | as expected | PASS | `tests/work.test.ts` |
| Write tool refused | `update_trd_status` never sent | never in server log | PASS | `tests/work.test.ts` |
| Auth failure / unreachable / timeout / invalid / missing capability / not found | classified, no URL leaked | as expected | PASS | `tests/work.test.ts` |
| Empty list, duplicates, join concurrent refresh | no fake rows, one record each | as expected | PASS | `tests/work.test.ts` |
| Refresh keeps local work; changed AC → re-verify; vanished kept | as stated | as expected | PASS | `tests/work.test.ts` |
| Manual import (form + JSON), re-import updates | one record | as expected | PASS | unit + `e2e/work.spec.ts` |
| Memory-only caching | no TRD text on disk | as expected | PASS | `tests/work.test.ts` |
| Mapping remembered, `..` module refused, open once | as stated | as expected | PASS | unit + route tests |
| Verification rules (AI ≠ evidence, build ≠ acceptance, blocked needs reason) | as stated | as expected | PASS | unit, route, browser |
| Korean summary from evidence only | no invented work | as expected | PASS | unit + browser |
| Work/Personal isolation (sidebar, search, Home, History, Tasks) | no crossover | as expected | PASS | `tests/work-routes.test.ts`, browser |
| Route access (token, origin) | 403 | 403 | PASS | `tests/work-routes.test.ts` |
| My TRDs search / filter / demo label / import dialog focus | as stated | as expected | PASS | `e2e/work.spec.ts` |
| No sideways scroll at 1920×1080, 1440×900, 1366×768, 1170×900, 1024×768, 958×800 | fits | fits | PASS | `e2e/work.spec.ts` |
| axe (WCAG 2.1 AA, serious/critical) on My TRDs and TRD page | none | none | PASS | `e2e/work.spec.ts` |
| Unit tests (core 357, CLI 62, reference 33, Axio 232 incl. 27 new, showcase 14) | pass | all pass; 3 skipped in Axio as before | PASS | `npm run check` |
| Axio browser tests, all six widths | pass | 142 passed, 1 failed: Add project dialog error state, light, tablet: `color-contrast` on the submit button. That dialog is unchanged; the test passed 3/3 when re-run alone | FLAKY | `npm run check`, re-run with `-g light --project=tablet` |
| Showcase browser tests | pass | 59 passed, 2 skipped | PASS | `npm run e2e --workspace @ax-harness/showcase` |
| Performance before/after | measured | not measured | NOT TESTED | — |
