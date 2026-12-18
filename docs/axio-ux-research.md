# Interaction research for the Axio redesign (2026-12-18)

All findings come from pages fetched on 2026-12-18 through WebFetch, which returns a model summary of each page rather than its raw text. Text in quotation marks is a short quote as that summary reported it (under 15 words). Everything else paraphrases the page. Nothing here was checked against the products themselves. Where a page did not cover a topic, this report says so.

---

## 1. Linear

**Pages read:** https://linear.app/ · https://linear.app/docs (index) · https://linear.app/llms.txt · https://linear.app/docs/conceptual-model.md · https://linear.app/docs/display-options.md · https://linear.app/docs/inbox.md · https://linear.app/docs/agents-in-linear.md · https://linear.app/developers/agents.md · https://linear.app/developers/agent-interaction
**Failed:** https://linear.app/docs/peek.md (404) and https://linear.app/docs/peek (404). The docs index has no page for keyboard shortcuts, the command menu or the sidebar.

- **Hierarchy (paraphrase, conceptual-model):** Workspace → Teams → Issues, with Projects and Initiatives above them and Cycles as repeating periods. Views are ways of looking at the same work "without changing it." The page does not describe a sidebar.
- **List grouping and display (paraphrase, display-options):** You can group by status, assignee, priority and other fields, then sub-group into rows. "Group headers stay sticky while scrolling." Display properties (which fields a row shows) are kept separate from filters (which rows appear). `Shift V` opens display options and `Cmd/Ctrl B` switches between list and board. The page does not mention density.
- **Inbox keyboard model (paraphrase, inbox):** `G` then `I` opens the inbox. `J`/`K` or the arrow keys move between items. `U` marks an item read or unread, `H` snoozes it, `Backspace` deletes it and `Esc` clears search. A **Priority** tab separates what needs your attention from other updates. Opening a notification shows the issue in an Inbox view. The page does not describe a split preview pane.
- **Agent activity model (paraphrase, developers/agent-interaction):** There are five activity types: thought, elicitation, action, response and error. An action has an `action`, a `parameter` and an optional `result`. It starts in present tense ("Searching") and is sent again in past tense ("Searched") with its result. Ephemeral thought and action entries are replaced by the next activity. Session states are `pending`, `active`, `error`, `awaitingInput`, `complete` and `stale`, and Linear sets them from the last activity. A plan is a checklist of steps marked pending, inProgress, completed or canceled.
- **Acknowledgement (paraphrase, developers/agents):** The agent should send a "thought" within 10 seconds, or the session may be marked unresponsive. "Session state is visible to users."
- **Delegation keeps a human owner (paraphrase, agents-in-linear):** Delegated issues stay in **My issues**, so the person keeps "visibility and control over the work in progress."
- **Peek (Space):** This could not be verified because the official page returned 404. A search snippet (not a fetched page) says Space toggles a peek preview and holding Space previews temporarily. Treat that as unverified.

**Apply to Axio:** Show each conversation turn as a stream of typed activities: thought, a tool action that changes from "Reading…" to "Read" and gains a result, a question to the person, a reply, and an error. Derive the session state from the last activity instead of setting it separately. Keep group headers sticky in the issue inbox, and give the inbox a J/K, U and Esc keyboard model.

---

## 2. VS Code

**Pages read:** https://code.visualstudio.com/docs/terminal/basics · https://code.visualstudio.com/docs/terminal/shell-integration · https://code.visualstudio.com/docs/debugtest/testing · https://code.visualstudio.com/docs/getstarted/userinterface · https://code.visualstudio.com/docs/sourcecontrol/overview
**Not read:** the https://code.visualstudio.com/docs landing page. I went straight to the topic pages.

- **Terminal tabs (paraphrase, basics):** The tab list shows each terminal's "name, icon, color, and group decoration." Task terminals show a check mark or an X, and hovering shows details. Splitting creates groups. Alt+Left and Alt+Right move between panes. A terminal can also open in the editor area. The page does not explain renaming.
- **Shell integration quality (paraphrase, shell-integration):** VS Code reports three levels, **None**, **Basic** and **Rich**, and you see the level by hovering the tab. Without integration you lose command detection, exit-status decorations and reliable command positions. Working-directory detection is weak too: on Windows it needs regex prompt parsing.
- **Command decorations (paraphrase, shell-integration):** A blue circle marks a successful command and a red circle with a cross marks a failed one. The marks also appear in the scroll bar's overview ruler. Clicking a mark offers Copy Output and Rerun Command. Ctrl+Up and Ctrl+Down jump between commands. Sticky scroll keeps the current command pinned at the top.
- **Test Explorer (paraphrase, testing):** The tree mirrors the "hierarchical structure of your tests." You can run a single node from its icon. Filtering works by status or by current file, and typing `@` searches by status. Failures appear as an overlay in the editor. The page shows only **passed** and **failed** states and does not document skipped, queued or running.
- **Layout and command palette (paraphrase, userinterface):** The Activity Bar sits on the far left and shows indicators such as outgoing changes. The Secondary Side Bar "contains the Chat view" by default. The Panel holds output and the terminal. In the Command Palette (Ctrl+Shift+P), `?` lists the prefixes. Quick Open (Ctrl+P) opens files by name.
- **Source control (paraphrase, sourcecontrol/overview):** Files are grouped as **Changes** and **Staged Changes**, and selecting a file opens its diff. The page does not cover status letters or gutter indicators.

**Apply to Axio:** Show a per-terminal "integration level" badge (none, basic or rich) and draw pass/fail markers only when that level is Rich. In the verification view, show only the states that actually happened in a recorded run.

---

## 3. GitHub Copilot

**Pages read:** https://github.com/features/copilot · https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/track-copilot-sessions
**Search only, not fetched:** a 2026-03-19 changelog that a search result described as covering setup-step and subagent visibility.

- **One session per task (paraphrase, features):** "Give each task its own session and track progress from one view." A session starts with the issue or PR and the repository context already attached.
- **Agents panel (paraphrase, track-sessions):** It is reachable from any GitHub page. Its list includes sessions you started and ones others started. Opening a session shows the log plus an overview with progress, token usage and session length.
- **Log contents (paraphrase, track-sessions):** The log shows internal reasoning, the tools used, and the tests and linters run before pushing.
- **Steering (paraphrase, track-sessions):** A prompt box below the log takes follow-ups without stopping the session, and they apply after the current tool call. **Stop session** ends the run but keeps commits already pushed.
- **Continuity (paraphrase, track-sessions):** You can resume the same session from the web, mobile, the CLI (`/resume`) or the app sidebar.

**Apply to Axio:** Keep the composer under the activity log and show any message sent mid-turn as "queued until the current step ends." When a session stops, state plainly what stays: for Axio, the working tree is untouched by the stop.

---

## 4. Cursor

**Pages read:** https://cursor.com/
**Redirected:** https://cursor.com/help/ai-features/agent returned a 308 to https://docs.grok.com/build/agents-window/help/ai-features/agent. I fetched that page, but it describes **Grok Build**, not Cursor, so it does not count as a Cursor source. The only Cursor-specific detail found is in forum posts surfaced by search. Those are not official docs and I did not use them as findings.

- **Delegate and decide (paraphrase, home):** Hand tasks off "while you focus on making decisions." Background agents build and test so you review the finished result.
- **Autonomy range (paraphrase, home):** A quoted testimonial describes an "autonomy slider," from targeted edits to fully agentic work.
- **Not covered on the home page:** the composer, diff review, tabs and plan mode.
- **Grok Build page (not Cursor; listed only as an observed pattern):** Agent, Ask, Plan and Debug modes, cycled with Shift+Tab. Messages sent mid-turn wait in a queue you can reorder. Restore Checkpoint reverts files but keeps messages.

**Apply to Axio:** Make the conversation's mode visible and read-only ("Ask / read-only") in the composer instead of hiding it. Axio already never edits files itself, so state that as the default.

---

## 5. Raycast

**Pages read:** https://www.raycast.com/ · https://manual.raycast.com/action-panel

- **Keyboard first (paraphrase, home):** Raycast calls itself "Keyboard First" and promises to "Think in milliseconds."
- **Action Panel (paraphrase, manual):** Cmd+K (Ctrl+K on Windows) lists every action for the selected item, and Enter runs the first one.
- **Searchable actions (paraphrase, manual):** The panel has its own "Search for actions…" field with fuzzy matching.
- **Learnable shortcuts (paraphrase, manual):** Each action shows its shortcut on the right. Esc closes the panel or goes back from a submenu.

**Apply to Axio:** Give the selected list row (an issue, task or test) a context actions menu with a hint for its primary Enter action and a filter field. Keep the global command palette separate from these per-item actions.

---

## 6. Warp

**Pages read:** https://www.warp.dev/ · https://docs.warp.dev/terminal/blocks · https://www.warp.dev/blog/how-warp-works · https://docs.warp.dev/terminal/warpify/subshells.md

- **Block = command + output (paraphrase, blocks):** "Every command and its output is grouped into a single Block." You can copy the command or its output, jump to where the output starts, bookmark the block or share it.
- **Detecting boundaries (paraphrase, how-warp-works):** The terminal byte stream alone cannot tell where a command starts and ends. Warp relies on the shell's `precmd` and `preexec` hooks, which zsh and fish have natively and bash gets through bash-preexec. Those hooks emit a custom **DCS** escape sequence carrying JSON metadata about the session. Warp parses it and starts a new block, with **a separate grid per block**.
- **Integration is a precondition (paraphrase, subshells):** Warpifying a subshell is what "enables the full suite of Warp features like blocks." Subshells, SSH and containers need opt-in, and only bash, zsh and fish (fish 3.6 or later) are supported.
- **Agent roster (paraphrase, home):** The home page shows a status legend: queued, working, waiting and shipped. Agents "loop you in proactively when they need help."

**Apply to Axio:** Group terminal output into blocks only for sessions that emit boundary marks. Otherwise show one continuous stream with an explicit "no command boundaries" label.

---

## 7. Vercel and Geist

**Pages read:** https://vercel.com/ · https://vercel.com/geist (it did not appear to redirect) · https://vercel.com/geist/colors.md · https://vercel.com/geist/typography.md · https://vercel.com/geist/status-dot

- **Color scale semantics (paraphrase, colors):** There are 10 steps from 100 to 1000. 100–300 are component backgrounds (default, hover, active). 400–600 are borders (default, hover, active). 700–800 are high-contrast backgrounds. 900 is secondary text and 1000 is primary text. Background-2 should be used "sparingly." Gray-alpha is for overlays and shadows.
- **Typography roles (paraphrase, typography):** Label styles are single-line and Copy styles are multi-line with taller line height. Label 14 is the "most common text style of all." Copy 13 is secondary text where space is tight. Mono 13 pairs with Label 14.
- **Status Dot (paraphrase, status-dot):** It animates only while QUEUED or BUILDING and stays static in a final state. Do not add a spinner next to it. Update it only when the state actually changes, not on every poll. If text beside the dot already names the state, mark the dot `aria-hidden`. Color is never the only signal. For other kinds of status, use a Badge instead.
- **Approval before action (paraphrase, home):** Vercel Agent is read-only by default and shows a scoped plan that waits for approval.

**Apply to Axio:** Define status tokens by role, following the same role-based ordering: background, border, strong fill, text. Animate only live states (running, queued) and always pair the dot with a word.

---

## 8. shadcn/ui, Radix and Lucide

**Pages read:** https://ui.shadcn.com/ · https://ui.shadcn.com/docs/components/sidebar · https://ui.shadcn.com/docs/components/command · https://ui.shadcn.com/docs/components/resizable · https://www.radix-ui.com/primitives/docs/components/tooltip · https://www.radix-ui.com/primitives/docs/overview/accessibility · https://lucide.dev/guide/advanced/accessibility
**Not read:** the https://www.radix-ui.com/ and https://lucide.dev/ landing pages. I went to the docs pages instead.

- **Sidebar (paraphrase):** A sticky header and footer surround a scrollable content area. Content is organized in Groups, Menus and MenuItems, and items can carry an Action, a Badge, a Sub-menu or a Skeleton. `collapsible` can be `offcanvas`, `icon` or `none`. Cmd/Ctrl+B toggles the sidebar, and on mobile it becomes a Sheet. The default width is 16rem. The page did not mention cookie persistence.
- **Command (paraphrase):** It is built on cmdk, with Input, List, Empty ("No results found."), Group, Item, Separator and Shortcut parts.
- **Resizable (paraphrase):** It is built on react-resizable-panels, supports `orientation` and `withHandle`, and is "Accessible … with keyboard support."
- **Radix Tooltip (paraphrase):** The default delay is 700 ms and skipDelay is 300 ms. Tab opens the tooltip with no delay, and Escape, Space or Enter close it. It also opens on keyboard focus.
- **Radix accessibility (paraphrase):** Radix follows WAI-ARIA practices and manages focus. Labels remain your job: "it's up to you to provide those labels."
- **Lucide (paraphrase):** Icons are `aria-hidden` by default. On an icon-only button, put the accessible name on the button, not the icon. Make targets at least 44×44 px and keep contrast at 4.5:1 or higher.

**Apply to Axio:** Use the sidebar's group, badge and skeleton parts for the project and issue hierarchy. Keep the palette on cmdk with a real empty state. Never rely on a tooltip alone for essential status.

---

## Command boundaries: can terminal output be grouped honestly without shell integration?

- **VS Code:** The shell emits OSC 633 sequences. **A** marks the prompt start, **B** the prompt end, **C** just before execution and **D** when execution finishes, with an optional exit code. **E** sets the command line explicitly and **P** sets properties such as Cwd. VS Code also accepts the FinalTerm OSC 133 A–D sequences (fewer features) and iTerm2 OSC 1337 (CurrentDir, SetMark). Automatic injection supports bash, fish, pwsh and zsh on Linux and macOS, and Git Bash and pwsh on Windows. It can fail in subshells, plain ssh and complex setups, and on Windows PowerShell's execution policy must allow it. Without integration, VS Code shows **no** command detection or exit decorations.
- **Warp:** It uses `precmd` and `preexec` hooks to send a custom DCS with JSON metadata, then makes one block per command, each in its own grid. Subshells, SSH and containers must be "Warpified" before blocks exist.
- **Conclusion:** Both products get boundaries only from cooperating shell hooks that emit escape sequences. Neither infers them from raw output. Without such marks, grouping output into commands would be a heuristic guess, such as matching prompts with regex, which VS Code uses only for working-directory detection on Windows. Axio should therefore show one continuous stream and label it as such. If boundary marks are ever added, Axio would be the one injecting a script into the person's shell. That conflicts with the current rule that the server types nothing into a terminal except the answer to ConPTY's startup query, so it would need the owner's explicit decision.

## Unavailable or not counted

- https://linear.app/docs/peek.md and https://linear.app/docs/peek returned 404.
- https://cursor.com/help/ai-features/agent redirected to a Grok Build page (docs.grok.com), so it was not used as a Cursor source.
- Search-result snippets were not counted as findings: the Linear Space-key peek, Cursor's per-change Keep/Undo from forum posts, the Copilot 2026-03 changelog, and the Vercel REST state sequence.
