# Goldfish review report: packages/di v2

- **Consolidated report:** `review/consolidated_review_report.md`
- **Raw reports:** `review/raw-*2.md`
- **Mode:** review-only. No fix is applied until the human selects it.

## Triage

| Theme                                                              | Severity  | Outcome     | Why                                                                            |
| ------------------------------------------------------------------ | --------- | ----------- | ------------------------------------------------------------------------------ |
| V-ROLLBACK                                                         | Major     | PROPOSE FIX | Reproduced resource leak; small fix in `build`/`acquire`.                      |
| V-SUBTRACT                                                         | Major     | ESCALATE    | Reverses round-1 D4 (rename); `{ dispose }` option removal changes every verb. |
| V-STACK                                                            | Major     | ESCALATE    | Reverses round-1 D4 (`AsyncDisposableStack`); internal only, no API change.    |
| V-NAMES                                                            | Major     | ESCALATE    | Two name sets proposed.                                                        |
| V-TYPEERR                                                          | Major     | PROPOSE FIX | Type-level messages only.                                                      |
| V-DOCS                                                             | Major     | PROPOSE FIX | README only.                                                                   |
| V-RUN shared predicate, string signals                             | Major     | PROPOSE FIX | Removes duplication and a d.ts break.                                          |
| V-RUN drop function source / serve context                         | Major     | ESCALATE    | API break on `/main`.                                                          |
| V-BUNDLE short messages                                            | Major     | PROPOSE FIX | About -260 B; messages keep reason and key.                                    |
| V-EXT                                                              | Major     | ESCALATE    | Adds surface; conflicts with low complexity.                                   |
| V-READ                                                             | Major     | PROPOSE FIX | Behavior-preserving.                                                           |
| Nits (abort message wording, aborted key, chunk name, start guard) | Nit       | PROPOSE FIX | Small.                                                                         |
| TS-4, ALT-2, ALT-3, CX-7, WL-9                                     | Major/Nit | DECLINE     | See consolidated "Declined".                                                   |

## Settled decisions

| Id  | Decision                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | Delete `include` rename.                                                                                                                                    |
| E2  | Drop the `{ dispose }` option on every verb; closing = own disposer, `defer`, `own`; share via `value`.                                                     |
| E3  | Replace `AsyncDisposableStack` with an internal dispose list.                                                                                               |
| E4  | Names A: `Scope`->`FactoryContext`; reasons `duplicateKey`, `missingKey`, `buildFailed`, `aborted`, `disposeFailed`, `alreadyDisposed`; one word "dispose". |
| E5  | Apply: rollback, typeerr, docs, run-small, messages, read, nits. Declined: run-api, ext.                                                                    |
