# Axio: project actions and running services (V2.7)

Status: **Implemented** (V2.7, 2026-12-17). Tested on macOS with Node 24 and a real
`npm run dev`; the Windows command forms are unit-tested only and were **not tested** on
a Windows machine.

## Why

Starting a dev server, running the tests and opening the project in an IDE are the most
repeated steps of a working day. Doing them from the project page saves switching to a
terminal and retyping commands, without letting Axio run anything the person did not
read and approve.

## What the person sees

On a project page, one row of actions:

```text
[▶ Run]  [Test]  [⋯ Build, Lint, Typecheck]                    Open in ▾
```

While the service runs, Run becomes **Preview · Restart · Stop**, and one quiet line below
shows the state, the command, the confirmed address, the uptime and the logs.

The first time a command is used, a dialog shows the exact command, the folder and where
it comes from (for example `package.json script "dev": next dev`), with an optional port.
**Approve and run** records the approval and starts it. A command that changed since it
was approved shows the dialog again, saying so.

**Running** (sidebar, with a count) lists everything Axio started in the current mode,
with Logs, Restart, Stop and, once ended, Remove from list. **Home** shows a Running
section only while something runs or has just failed.

The command palette (⌘K / Ctrl+K) has **Go to Running** and, for each project, **Run or
test _project_**, which opens the project's actions; nothing runs from the palette itself.

## Where commands come from

`apps/workbench/lib/server/actions/detect.ts` reads, as data, only small files directly
in the project root, never through a link and never a source file. It runs nothing.

| Found | Suggested (macOS / Linux) | Windows |
| --- | --- | --- |
| `package.json` script `dev`, else `start`, else `serve` | `<pm> run dev` | same, through `cmd /d /s /c` when `<pm>` is a `.cmd` |
| `test`, `build`, `lint`, `typecheck` scripts | `<pm> run test` … | same |
| Gradle build with the Spring Boot plugin | `./gradlew bootRun` | `gradlew.bat bootRun` |
| Gradle build | `./gradlew test`, `./gradlew build` (or `gradle …` without a wrapper) | `gradlew.bat …` |
| `pom.xml` with Spring Boot | `./mvnw spring-boot:run` | `mvnw.cmd spring-boot:run` |
| `pom.xml` | `./mvnw test`, `./mvnw package` (or `mvn …`) | `mvnw.cmd …` |
| `compose.yaml` / `docker-compose.yml` | reported only; Axio does not start it | |

`<pm>` is the package manager the project declares (`packageManager`), else the one its
lockfile names (pnpm, yarn, bun), else npm. Install, migrate, deploy and publish are never
suggested, and a script whose body mentions one (`prisma migrate`, `npm install`, `flyway`,
…) is listed as skipped with its reason. These are examples of what is detected, not
promises that a project's command works.

## Approval

`lib/server/actions/approvals.ts` keeps, per project, in the data home (never in the
repository): the action id, the digest of what it depended on (script body, package
manager, build file, wrapper and its properties), when it was approved and the optional
port. Starting recomputes the digest; a different one refuses with "changed since you
approved it".

## Running

`lib/server/services.ts` (`ServiceManager`):

- Starts only an approved action whose digest still matches, in the registered root
  checked again. The request names a project and an action id; the program, arguments,
  folder and environment come from the server.
- No shell. A project wrapper runs as `/bin/sh <wrapper> <args>` on macOS and Linux (so a
  lost execute bit does not matter). On Windows a `.cmd`/`.bat` runs as
  `cmd.exe /d /s /c "<file> <args>"`, only when the path and every argument hold no
  character cmd.exe interprets.
- Environment: the person's own, without Axio's token, API keys and the Axio server's own
  `PORT`, `HOSTNAME`, `NODE_ENV`, `NODE_OPTIONS`, Next.js, npm lifecycle and
  `AX_WORKBENCH_*` variables (found during testing: an inherited `PORT` made the service
  try Axio's own port). A configured port is passed as `PORT` and `SERVER_PORT`.
- Its own process group (macOS/Linux) or `taskkill /T` (Windows), so Stop ends what the
  command started, and only that.
- At most 8 at once; a second start of the same command is refused (also when two clicks
  arrive together).

### States

| State | Meaning |
| --- | --- |
| Starting | The process runs; no port has answered yet. |
| Running | A port it announced (`http://localhost:NNNN`, `Tomcat started on port NNNN`) or the configured port accepts a TCP connection on 127.0.0.1. |
| No port yet (unhealthy) | Still running after 3 minutes with no port answering. |
| Failed | It exited on its own, or a command exited non-zero. |
| Stopping / Stopped | Axio was asked to stop it. |
| Passed / Finished | A command (test, build, lint) exited 0. |

A running process is not evidence of a ready service, and a passed test here is **not**
verification evidence: acceptance checks are still verified only from a recorded quality
run (see `axio-verification.md`).

### Ports and other programs

If the person configured a port and something already answers on it, nothing starts; the
error offers to open that address. Axio never looks up, signals or ends a process it did
not start, and never frees a port.

### Lifetime

Output is kept in memory (512 KB per service) for Logs and never written to disk. Ended
entries stay listed (up to 20) until removed. Everything ends when Axio stops normally.
**Limitation:** if the Axio process is killed outright (for example `kill -9`), the
services it started can outlive it, because they run as their own process group.

## Static preview

A Personal project with an `index.html` and no run command is previewed without one (AGENTS.md,
*Static preview*; `lib/server/static-preview.ts`). It is not a ServiceManager process: a
`node:http` server inside Axio on 127.0.0.1 and port 0, one per project, that answers GET
and HEAD only, for a Host of `localhost` or `127.0.0.1` with its own port, and serves only
files Git lists for the registered root (tracked and untracked, not ignored) with a web
type, never credential-like paths, AX records, `.git`, links or real paths outside the
root, and never a directory listing. Its headers are `nosniff`, `no-store`,
`no-referrer` and `Cross-Origin-Resource-Policy: same-origin`. It is listed by
`GET /api/services` as "Static preview" and stopped by the same stop route, after 30
minutes unused, when the project is removed, or when Axio stops. It is shown in the same
sandboxed frame on the other loopback name, so Axio's cookie and API are never reachable
from it.

## Open in

`lib/server/open-app.ts` offers Finder / File Explorer / Files, VS Code and IntelliJ IDEA,
each only when found at its usual install location (`/Applications`, `~/Applications`;
`%LOCALAPPDATA%\Programs\Microsoft VS Code`, `%ProgramFiles%\JetBrains\IntelliJ IDEA*`).
The folder is the project's registered root checked again, passed as one argument. The
application then runs on its own.

## Work and Personal

`GET /api/services` lists only the current mode's projects, and every route refuses a
project of the other mode (409 `other-mode`). Approvals are per project, so they never
cross modes.

## Troubleshooting

| Message | What to do |
| --- | --- |
| `pnpm was not found on PATH` | Install it, or start Axio from a shell where it is on PATH. On macOS, Homebrew (`/opt/homebrew/bin`, `/usr/local/bin`) is also searched. |
| `Port 3000 is already in use by another program` | Open the existing address, stop that program yourself, or approve again with another port. |
| `changed since you approved it` | Read the command again in the dialog and approve it if it is still right. |
| No port yet | Open Logs. The service may print its address in a form Axio does not read; configure its port when approving. |

## Tests

- `apps/workbench/tests/project-actions.test.ts`: detection, digests, command forms for
  macOS, Linux and Windows, approvals, open-in-app discovery.
- `apps/workbench/tests/services.test.ts`: real processes from `tests/fixtures/service-server.mjs`:
  readiness, duplicate starts, occupied port, PORT, stopping a process group while an
  unrelated process survives, crash, unhealthy, command exit codes, restart, refusals,
  the stripped environment.
- `apps/workbench/tests/boundary.test.ts`: only these modules may start processes; their
  routes take no launch setting from a request.
- `apps/workbench/e2e/services.spec.ts`: approve → run with a real `npm run dev` →
  Preview → Running and Home → Stop; re-approval after a change; a test command; API
  access checks.
