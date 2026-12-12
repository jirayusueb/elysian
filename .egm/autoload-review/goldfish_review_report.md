# Goldfish review report: packages/autoload

- **Target:** `packages/autoload` (whole package). Focus: examples/clean-architecture. White label. Major changes allowed.
- **Consolidated report:** `review/consolidated_review_report.md`. Raw: `review/raw-<Reviewer>.md`. Metrics: `metrics.md`.
- **Mode:** review-only. No fix is applied until the human selects it.

## Triage

| Theme                                                  | Severity  | Outcome     | Why                                                                   |
| ------------------------------------------------------ | --------- | ----------- | --------------------------------------------------------------------- |
| R-MOUNT                                                | Blocker   | PROPOSE FIX | 6/6 reproduced; host-owned mount; shape depends on D-A.               |
| R-DIR                                                  | Blocker   | ESCALATE    | C1 absolute vs C2 cwd vs C3 caller-frame; zero-setup trade-off (D-C). |
| R-URL                                                  | Blocker   | PROPOSE FIX | `url` override or url-as-data; shape depends on D-A.                  |
| R-DEDUPE                                               | Blocker   | PROPOSE FIX | Delete `name`/`seed`; also removes a brand string.                    |
| R-TYPES / R-CODEGEN                                    | Blocker   | ESCALATE    | T1/T2/T3, keep or delete codegen (D-B).                               |
| R-ASYNC                                                | Major     | ESCALATE    | S1 top-level await vs S2 sync require (D-D).                          |
| R-DUP, R-DEFAULTS, R-ERR, R-CASTS, R-MIDSTAR, R-README | Major     | PROPOSE FIX | Reproduced; no API risk beyond D-A.                                   |
| R-SORT, R-DOT, R-NAMED-STAR, R-IGNORE-DOT              | Nit       | PROPOSE FIX | Cheap.                                                                |
| WL-6, CA-8, sync-default                               | Major/Nit | DECLINE     | See consolidated "Declined".                                          |

## Settled decisions

| Id  | Decision                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Shape A2: `scan()` returns `Entry[]`, `toUrl` exported, `autoload()` is sugar over `scan`. Delete `toMount`, `name`/`seed`, `schema`, `import`, `skipImportErrors`, `failGlob`. |
| D2  | Types T2: CA mounts discovered controllers and lists their types in a type-only tuple.                                                                                          |
| D3  | Delete codegen (`types`, `TypesOptions`, `ElysiaWithBaseUrl` and helpers).                                                                                                      |
| D4  | `dir` C3: a relative dir resolves from the calling file (stack frame); absolute and `URL` accepted.                                                                             |
| D5  | Sync S1: top-level `await scan()` in CA `app.ts`; `createApp(c)` stays sync.                                                                                                    |
| D6  | Apply: dup throw, default ignore, `AutoloadError` with code, no casts, mid catch-all throw, README rewrite, nits, tests for the public contract, migrate CA.                    |
