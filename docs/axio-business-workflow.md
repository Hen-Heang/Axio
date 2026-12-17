# Axio business workflow (V2.6)

Status: **Experimental.** Tested with synthetic data only (see *Testing* in
[repository matching](axio-repository-matching.md) and [verification](axio-verification.md)).
The live WE-ADP connection was not exercised for this change.

## Purpose

Axio is a local-first workspace for one developer. In Work mode it lists the TRDs
assigned to you in WE-ADP (read-only), helps you find the local repository each one
belongs to, opens an ordinary Axio task for it, keeps your verification evidence, and
drafts the progress update. It never changes WE-ADP's official status and never sends
anything by itself.

## Five steps

Everything a TRD needs fits five ideas. Axio shows **one primary button** on the TRD page
that names the next step; you can still open any view at any time.

| Step | What you do | Primary button when it is next |
| --- | --- | --- |
| **SELECT** | Connect the TRD to its local repository and module | *Connect repository* / *Confirm repository* |
| **UNDERSTAND** | Read the requirement, acceptance criteria and review feedback | *Review requirements* / *Review feedback* |
| **DEVELOP** | Work in the task workspace (conversation, terminals, changes) | *Open workspace* / *Resume workspace* |
| **VERIFY** | Record evidence per acceptance criterion | *Verify changes* |
| **REPORT** | Draft a quick update, review request or detailed report | *Generate review summary* |

```mermaid
flowchart LR
  A[My TRDs] --> S{Repository?}
  S -- suggested --> C[Confirm repository]
  S -- none / ambiguous --> F[Find or add repository]
  C --> U[Overview: requirement, criteria, feedback]
  F --> U
  U --> D[Open or resume workspace]
  D --> V[Verify: evidence per criterion]
  V -- requirement changed --> V
  V --> R[Report: quick update / review request / detailed]
```

The rules live in `apps/workbench/lib/work/next-action.ts` and are unit-tested.

## The TRD page

Four views instead of the earlier five tabs:

- **Overview**: the requirement (WE-ADP's text, shown as data), acceptance criteria,
  review feedback (first when the review failed), related documents.
- **Workspace**: the AI context, copy-only (Understand, Plan, Implement, Verify,
  Summarize), with a warning when the requirement changed after you may have copied it.
  The conversation, terminals and changes are in the task workspace that *Open
  workspace* opens.
- **Verify**: the acceptance checklist, evidence, JUnit import, blockers, review readiness.
- **Report**: Quick update (default), Review request, Detailed report, in Korean or English.

Links with `?view=` work, including the old tab names (`requirements`, `review` →
Overview, `ai` → Workspace, `summary` → Report). Without one, the view you used last for
that TRD (in this browser) opens.

## Synchronisation

- Entering Work mode shows what Axio already has, at once, with its freshness. If the
  list is older than 15 minutes and a source is configured, Axio refreshes it **once**
  in the background (one read-only `list_my_trds` call). There is no polling.
- Opening a TRD whose details were never loaded, or are more than an hour old, loads them
  once (`get_trd` and `get_trd_review`, read-only). Two requests for the same TRD share
  one call. If it fails, the cached copy stays and the error is shown.
- A refresh never touches your notes, mapping, evidence, review notes or drafts.

## Work and Personal

Work and Personal are kept apart as before: Work lists only repositories you marked as
Work (or discovered in a Work scan folder and confirmed), and a TRD is only ever matched
against Work repositories. A Personal repository can be used for a TRD only through the
explicit *Use a Personal repository…* action, which moves it to Work.

## ខ្លឹមសារជាភាសាខ្មែរ (Khmer summary)

Axio ជួយការងារប្រចាំថ្ងៃតាម ៥ ជំហាន៖

1. **ជ្រើសរើស (SELECT)** — ភ្ជាប់ TRD ទៅ repository និង module នៅលើកុំព្យូទ័រ។ Axio ស្នើ repository ដែលទំនងត្រូវ ព្រមទាំងហេតុផល ប៉ុន្តែអ្នកត្រូវចុច *Confirm* ដោយខ្លួនឯង។
2. **យល់ (UNDERSTAND)** — អានតម្រូវការ លក្ខខណ្ឌទទួលយក (acceptance criteria) និងមតិពិនិត្យ (review feedback)។
3. **អភិវឌ្ឍ (DEVELOP)** — បើក ឬបន្ត workspace (ការសន្ទនា terminal និងការផ្លាស់ប្តូរ)។
4. **ផ្ទៀងផ្ទាត់ (VERIFY)** — កត់ត្រាភស្តុតាងសម្រាប់លក្ខខណ្ឌនីមួយៗ។ បើតម្រូវការផ្លាស់ប្តូរ ភស្តុតាងចាស់ក្លាយជាប្រវត្តិ ហើយត្រូវផ្ទៀងផ្ទាត់ម្តងទៀតជាមួយភស្តុតាងថ្មី។ build តែម្នាក់ឯង ឬសេចក្តីថ្លែងរបស់ AI មិនរាប់ជាភស្តុតាងទេ។
5. **រាយការណ៍ (REPORT)** — បង្កើតសេចក្តីព្រាងរបាយការណ៍ (Quick update, Review request ឬ Detailed report) ពីភស្តុតាងដែលបានកត់ត្រាប៉ុណ្ណោះ។ Axio មិនផ្ញើវាដោយខ្លួនឯងទេ។

Axio មិនផ្លាស់ប្តូរស្ថានភាពផ្លូវការរបស់ WE-ADP ទេ។
