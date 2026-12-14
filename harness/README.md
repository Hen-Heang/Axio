# @ax-harness/core

The vendor-neutral core of the
[AX Engineering Harness](https://github.com/Hen-Heang/ax-engineering-harness).

It owns the contracts and depends on nothing above it. The `ax` CLI and Axio, the
local application, both consume this package; neither is consumed by it.

```text
            @ax-harness/core
                    ▲
        ┌───────────┴───────────┐
   @ax-harness/cli       @ax-harness/workbench
```

## What is in it

| Area | What it owns |
| --- | --- |
| `schemas/` | Versioned JSON Schema, authoritative for every definition |
| `config/` | Generated TypeScript types, plus loading and validation |
| `core/profiles/` | Profile registry, resolution, confirmation, area analysis |
| `core/buildsystem/` | Manifest and wrapper detection at one explicit root |
| `core/manifest/` | Bounded manifest reading, shared and never interpreting |
| `core/quality/` | Pipeline planning and the command executor |
| `core/permissions/` | Capability vocabulary and authorization decisions |
| `core/workflow/` | Lifecycle states and bounded retries |
| `core/observability/` | Run records and their storage |
| `core/init/` | Adoption planning and exclusive, non-overwriting writes |
| `adapters/` | Vendor surfaces, which `core/**` never imports |

## Boundaries

- Nothing here executes a project command except `core/quality/execute.ts`, and only
  when a caller asks it to.
- A manifest is read, never evaluated. No build script is run to learn anything.
- `core/**` imports nothing from `adapters/**`. A vendor workspace reaches an
  adoption as an argument, not an import.
- Profile identifiers are keys in an explicit map. They never become filesystem paths.

## Not yet published

This package is `private` while the harness is experimental.

## Licence

MIT — see [LICENSE](LICENSE).
