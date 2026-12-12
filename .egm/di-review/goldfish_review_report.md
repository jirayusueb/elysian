# Goldfish review report: packages/di

- **Target:** `packages/di` (whole package)
- **Consolidated report:** `review/consolidated_review_report.md`
- **Raw reviewer reports:** `review/raw-<Reviewer>.md`
- **Mode:** review-only. No fix is applied until the human selects it.

## Triage

| Theme                     | Severity  | Outcome     | Why                                                                    |
| ------------------------- | --------- | ----------- | ---------------------------------------------------------------------- |
| R-NAME                    | Major     | ESCALATE    | Two valid schemes (N1, N2); public API break, the human picks.         |
| R-LIFE                    | Major     | ESCALATE    | L1 additive vs L2 breaking simplification; the human picks.            |
| R-ORDER-ERR               | Major     | PROPOSE FIX | Same branded-message pattern as `use()`; reproduced.                   |
| R-DOCS                    | Major     | PROPOSE FIX | 6 reviewers agree; no API risk.                                        |
| R-RUN                     | Major     | PROPOSE FIX | Pure `run()` + thin `runMain`; enables in-process tests.               |
| R-ERR                     | Major     | PROPOSE FIX | One error shape; removes secret leak via `JSON.stringify`.             |
| R-CX boot split           | Major     | PROPOSE FIX | Behavior-preserving; existing tests guard it.                          |
| R-CX modules C1/C2        | Major     | ESCALATE    | C2 cuts ~5 type helpers but weakens R-ORDER-ERR style messages.        |
| R-CX order getters (CX-2) | Major     | ESCALATE    | Only JS and cast users benefit; deleting saves ~35 lines and 1 reason. |
| R-VERBS                   | Major     | PROPOSE FIX | Depends on R-LIFE choice.                                              |
| R-NS key remap            | Major     | ESCALATE    | White-label gain vs added complexity in `use()`.                       |
| TS-1 sideEffects          | Major     | PROPOSE FIX | One line.                                                              |
| DX-5 override fields      | Major     | PROPOSE FIX | Document the public-shape rule in README Tests.                        |
| CX-8 AsyncDisposableStack | Nit       | ESCALATE    | Needs `engines.node >=24`.                                             |
| TS-2, ALT-1 A/C, ALT-7    | Major/Nit | DECLINE     | See consolidated "Declined".                                           |

## Settled decisions

| Id  | Decision                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Naming N1: builder `Registry`, started `Container`, `ContainerOf`, `include` (was `use`), `inject` (was `call`), error `ContainerError`, reasons renamed to say what the user did. |
| D2  | Lifecycle L2: async factory is the init; `defer(release)` or `Symbol.asyncDispose`/`Symbol.dispose` disposes; `.class` only constructs; `onInit` removed.                          |
| D3  | Modules C1: modules stay values; compile-time duplicate and branded need errors stay.                                                                                              |
| D4  | Apply: order-err, docs, run, err, boot split, verbs options, sideEffects, override doc, delete order getters, key remap in include, engines node >=24 + AsyncDisposableStack.      |
