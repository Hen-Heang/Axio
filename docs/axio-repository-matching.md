# Axio repository discovery and matching (V2.6)

Status: **Experimental.** Synthetic repositories only in tests; no real company
repository was scanned while building it.

## What it does

When you open a TRD, Axio suggests which local repository (and module) it belongs to,
with plain reasons. You confirm it, or choose another. Nothing is applied by itself, no
command runs, and nothing leaves your computer.

## Connect a repository

1. **Projects → Discover → Add scan folder**: choose the folder that holds your
   repositories (for example a Projects folder). Axio refuses a whole drive and your
   whole home folder.
2. **Discover repositories**. Axio looks up to four levels deep, for at most 20 seconds,
   4,000 folders and 200 repositories, and tells you if it stopped early or could not open
   a folder. *Cancel* stops it; *Refresh index* runs it again.
3. Open a TRD. The **Suggested repository** panel shows the best match and why.
   Choose **Use for this TRD only** (the default) or **Use for future TRDs from
   \<project\>**, then **Confirm**. A discovered repository is added to Axio as a Work
   repository when you confirm it.

You can also **Add repository** (one folder by path or Browse) and pick it with **Find
repository** on the TRD.

## Correct a wrong mapping

- On the TRD, **Change** (next to the repository line) opens the full form: another
  repository, another module, or **Remove mapping** / **Remove and forget**.
- Connecting a TRD to a different repository unlinks its task from the old one (the task
  is kept, in its own project). Opening the TRD then starts a task in the new repository.
- **Choose another** on a suggestion turns it down for that TRD; it is not suggested again.
- If the folder moved or its Git remote changed, the TRD shows **Missing** or **Needs
  attention** and asks you to choose or confirm again. Axio never re-points a mapping on
  its own.

## Remove a project from Axio

On **Projects**, the bin icon on a connected project opens **Remove from Axio**. After you
confirm:

- Only Axio's record of the project is deleted. The folder and its files stay on this
  computer, untouched.
- The project's tasks and sessions are kept; they show without a project.
- TRDs connected to it go back to **Needs repository**. Their notes, results and review
  notes stay. Their link to the old task is cleared, so connecting another repository
  starts a new task.
- Remembered project mappings to it are forgotten, and so are its approved commands.
- A Work project stays Work for its leftover tasks, which never show in Personal mode.
- Its terminals in Axio are closed, and services Axio runs for it are stopped, before it is
  removed; the dialog says so. If a service does not stop within ten seconds, nothing is
  removed. Programs Axio did not start are never touched.

If the folder is under a scan folder, it shows again under **Available**, and you can add
it again later.

## Matching rules

Deterministic (`apps/workbench/lib/work/matching.ts`), no AI and no tokens. Strongest first:

1. Your confirmed mapping for this TRD (**Connected**, while its folder exists and its
   identity is unchanged).
2. Your confirmed mapping for the same WE-ADP project, with its module.
3. Your confirmed mapping for the same WE-ADP project.

   Rules 2 and 3 are memory, not evidence: they do not count for a folder whose own Git
   remote is a different repository from the one the TRD names. A folder whose remote
   matches is suggested instead.

4. The repository named by the TRD matches the repository's Git remote.
5. The TRD names a module the repository declares (`include` in settings.gradle,
   `<module>` in pom.xml).
6. The TRD's project or repository name matches the repository's name: its folder name
   or its build's own name (Gradle `rootProject.name`). A repository whose build name
   differs from its folder is shown with both, such as `olv · olv-root`.
7. A local branch name contains the TRD number.
8. Similar folder names. **Never enough on its own**: such a match is always shown as
   *Needs selection*, never *Suggested*.

When two candidates are equally strong (for example two clones of one repository), the
state is **Ambiguous** and you pick. There are no confidence percentages.

States: Connected, Suggested, Needs selection (ambiguous or not connected), Missing,
Needs attention (identity changed).

```mermaid
flowchart TD
  T[TRD] --> M{Confirmed for this TRD?}
  M -- yes, folder and identity valid --> OK[Connected]
  M -- folder gone --> MI[Missing]
  M -- remote changed --> CF[Needs attention: confirm again]
  M -- no --> R[Rank Work candidates by reasons]
  R -- one clear best --> SU[Suggested: Confirm / Choose another]
  R -- tie, or names only similar --> AM[Needs selection]
  R -- nothing --> NC[No repository connected]
```

## Multi-module repositories

A Gradle or Maven repository with several modules (for example `acme-root` with `acme-core`,
`acme-orders`, `acme-api`) is **one** repository. A module is a folder inside it. A TRD maps to
a repository plus an optional module; many TRDs can share one repository; one WE-ADP
project can use different repositories per TRD (choose *this TRD only*). Module names
computed by build logic (loops, variables) are reported as unknown, never guessed.

## What is read, and what is not

- **Read:** folder names while walking; inside each repository only `.git/HEAD`, branch
  names under `refs/heads` and `packed-refs`, the remote URL in `.git/config`, and
  `settings.gradle(.kts)`, `pom.xml`, `package.json` (presence, and module names), each
  capped at 64 KB, never through a link.
- **Stored** (in `<data home>/repositories.json`): name, path, branch names, the remote as
  `host/path` (credentials, ports, query strings removed), module names, technologies.
- **Never:** source files, git or build commands, repository scripts, symlinks or
  junctions out of the scan folder, network shares (including a `.git` file whose
  `gitdir:` points to one), anything sent over the network. A folder that contains your
  home folder (such as `C:\Users`) is refused like the home folder itself. A remote written
  without a scheme but with a password (`user:secret@host/path`) is not stored at all.

## Work and Personal

Each scan folder belongs to one mode. Repositories found under a Personal folder are
never offered for a TRD; Work ones are not listed in Personal mode. A folder cannot be a
scan folder in both modes. A folder already registered as a project in the other mode is
neither shown nor offered, and connecting it is refused: a scan never moves a project
between Work and Personal. A request that is refused (for example a module folder that
does not exist) registers nothing.

## Troubleshooting

| You see | Do this |
| --- | --- |
| *A whole drive is too broad* | Add the folder that holds your repositories instead. |
| *Stopped early … results are partial* | Add a narrower scan folder, or several. |
| A repository is missing from the list | It is deeper than four levels, inside a skipped folder (`node_modules`, `build`, `target`, `.idea`…), or reached through a link. Add its parent folder. |
| The suggestion is wrong | *Choose another*; it will not be suggested again for that TRD. |
| *Needs attention: confirm again* | The folder now holds a different repository (its remote changed). Check it, then confirm or choose another. |
| *Folder missing: moved or deleted.* on a Discovered row | Click its bin icon to remove it from the list (only Axio's index changes; a folder that still exists is refused), or *Refresh index*, which drops every gone folder when the scan completes. |
| *Same name as another repository* | Two folders share a name. Check the path before connecting. |
