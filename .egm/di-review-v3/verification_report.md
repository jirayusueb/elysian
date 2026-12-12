# Verification: @elysian/di v4 (round-3 fixes G1-G7, autopilot)

- **Final review:** FinalReviewer4, 2 rounds, verdict `clean` (FR-1 fixed with a regression test).

| Decision                             | Check                                                                                                                                                  | Result |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| G1 read-only deps                    | tests: class assigning deps -> `buildFailed`; `inject` assignment -> TypeError, record frozen; early cast-written key locked (FR-1)                    | Pass   |
| G2 `Registry.module`                 | type test: `needs` gone; example migrated; plain registry include test                                                                                 | Pass   |
| G3 `code`                            | no `reason` left in src, tests, README, example (FinalReviewer4 grep)                                                                                  | Pass   |
| G4 `/main` stop vocabulary, `0 \| 1` | main.test (stop, stopTimeout, serve rejecting undefined -> 1), type test `run` returns `0 \| 1`                                                        | Pass   |
| G5 `Container` type-only             | type test `new api.Container` is an error                                                                                                              | Pass   |
| G6 readability                       | `build` 24, `buildKey` 28, `openContext` 26, `run` 33 lines; type-error sentences unchanged (probe `/tmp/di-spot/v4.ts`)                               | Pass   |
| G7 docs                              | README order, 5 rules, modules (alias factory, child container), disposal table, override errors, fetch recipe, own() example; all `ts` blocks compile | Pass   |
| Project check                        | build 0, lint 0, typecheck 0, `bun test` 170 pass 0 fail, `test:node` ok, `bun fmt --check` all formatted                                              | Pass   |

## Metrics across versions (parent measurements)

| Metric                           | Original    | v2          | v3          | v4          |
| -------------------------------- | ----------- | ----------- | ----------- | ----------- |
| `Registry` import min / gzip (B) | 3279 / 1523 | 3933 / 1713 | 3210 / 1377 | 3370 / 1434 |
| Code lines                       | 388         | 534         | 466         | 460         |
| Longest function (lines)         | 104         | 32          | 32          | 33          |

v4 grew 160 B min over v3 from the read-only deps record (G1), tagged steps and abort forwarding.

## Escalated (not applied, need the owner)

ESC-1..5 in `review/consolidated_review_report.md`.
