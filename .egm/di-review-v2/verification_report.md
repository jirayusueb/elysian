# Verification: @elysian/di v3 (round-2 fixes E1-E5)

- **Decisions:** E1-E5 in `goldfish_review_report.md`
- **Final review:** FinalReviewer3, 2 rounds. FR-1..4 fixed and confirmed; FR-5 (override completion branch was dead code) resolved by reverting it and recording the tradeoff in a code comment.

| Selection                       | Check                                                                                                                                                                                    | Result |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| E1 rename deleted               | `types.test.ts` `@ts-expect-error` on a rename argument; README alias-factory and child-container recipes type-check                                                                     | Pass   |
| E2 `{ dispose }` option dropped | `@ts-expect-error` for options on every verb; tests for alias factory, child container, sharing via `value`, `defer`                                                                     | Pass   |
| E3 internal dispose list        | `AsyncDisposableStack`/`SuppressedError` absent from src and `dist/*.d.ts`; dispose order and idempotence tests                                                                          | Pass   |
| E4 names                        | `FactoryContext`, six new reasons; `Scope`/`Own` not exported (type test); no teardown/release/close in src, tests, fixture                                                              | Pass   |
| E5 rollback                     | probe `/tmp/di-spot/r3.ts`: `buildFailed weird [ "ok" ]`; tests for disposer getter and message getter                                                                                   | Pass   |
| E5 type errors                  | probe `/tmp/di-spot/v3.ts`: headlines `provide db before repo`, `db has the wrong type for repo`, `provide db before this module`, `repo is already provided`, `nope was never provided` | Pass   |
| E5 run-small                    | shared `isAbort`; `signals: readonly string[]`; child-container stop resolves 0 (test)                                                                                                   | Pass   |
| E5 messages                     | `Registry` import 3210 B min / 1377 B gzip (round 2: 3933 / 1713; original: 3279 / 1523)                                                                                                 | Pass   |
| E5 docs, read, nits             | README reorder + disposal table; `build` 32, `openContext` 26, `run` 31 lines; unhashed chunks; `./package.json` export                                                                  | Pass   |
| Project check                   | `bun run build` 0, `bun run lint` 0, `bun run typecheck` 0, `bun test` 165 pass 0 fail, `test:node` ok, `bun fmt --check` all formatted                                                  | Pass   |

## Metrics across rounds (parent measurements)

| Metric                             | Original    | v2          | v3                               |
| ---------------------------------- | ----------- | ----------- | -------------------------------- |
| `Registry` import min / gzip (B)   | 3279 / 1523 | 3933 / 1713 | 3210 / 1377                      |
| `runMain` import min (B)           | 696         | 1445        | 1649                             |
| Code lines (no blanks or comments) | 388         | 534         | 466                              |
| Type aliases in container.ts       | 12          | 17          | 13                               |
| Longest function (lines)           | 104         | 32          | 32                               |
| Ways to dispose a value            | 3           | 5           | 3 (own disposer, `defer`, `own`) |

## Notes

- `bun test` dropped from 196 to 165 tests because `packages/autoload` was removed from the tree during this session by another session. This change did not touch it.
- Tradeoff recorded: `override` completions also list `"<typed> was never provided"`, the price of the sentence error.
- Not re-measured: reviewer-scored axes (needs a round-3 panel).
