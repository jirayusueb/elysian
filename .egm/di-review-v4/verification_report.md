# Verification: @elysian/di v5 (round-4 fixes H1-H7, autopilot)

- **Final review:** FinalReviewer5, 2 rounds, verdict `clean` (FR-1 stopTimeout during start, FR-2 run JSDoc).

| Decision                   | Check                                                                                                                                                                                                 | Result |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| H1 docs                    | README: stop(error) during start resolves 1; lazy reads see later keys; recipes end with `runMain`; diamond rule with example; "deps object"; signals named; Terms after Hello; 9 `ts` blocks compile | Pass   |
| H2 `disposeErrors`         | tests: rollback keeps code/key/cause + ordered disposeErrors; dispose with 1 and 2 failures; type test `.suppressed` gone                                                                             | Pass   |
| H3 `StopServing`           | type test assignable from `() => void`; README API table                                                                                                                                              | Pass   |
| H4 readability             | `OrElse`, `switch` in `#collect`, `this`-type comment; type sentences unchanged (`/tmp/di-spot/v4.ts`)                                                                                                | Pass   |
| H5 positional constructor  | `/tmp/di-spot/pos.ts`: `a class takes one deps object: wrap it in .factory()`; generic class accepted                                                                                                 | Pass   |
| H6 stopTimeout on any stop | fixtures `stop-error-timeout`, `stop-error-during-start-timeout` exit 1                                                                                                                               | Pass   |
| H7 stripInternal, Deno     | no `constructor` in `dist/container.d.ts`; `deno run --allow-read test/node-smoke.mjs` prints `ok` (with the harness NODE_OPTIONS preload unset)                                                      | Pass   |
| Project check              | build 0, lint 0, typecheck 0, `bun test` 172 pass 0 fail, `test:node` ok, Deno smoke ok, `bun fmt --check` all formatted                                                                              | Pass   |

## Metrics across versions

| Metric                    | Original | v2   | v3   | v4   | v5           |
| ------------------------- | -------- | ---- | ---- | ---- | ------------ |
| `Registry` import min (B) | 3279     | 3933 | 3210 | 3370 | 3434         |
| `runMain` import min (B)  | 696      | 1445 | 1649 | 1517 | 1719         |
| Code lines                | 388      | 534  | 466  | 453  | 496          |
| Overall review score      | 6.2      | 6.7  | 6.8  | 6.6  | not reviewed |

## Escalated

See `review/consolidated_review_report.md` "Converging redesign signal" and ESC row.
