# Verification: @elysian/di v6 (arena round 5, autopilot)

- **Arena:** 3 candidates (lean, graph, deps) vs current v5, scored by the 7-persona panel. Means: A 7.0, B 7.7, C 5.4, D 6.5 (`synthesis.md`).
- **Adopted:** v6 = B's structure (one Map of providers, frozen deps object as the container) + A's contract (own/defer/signal, per-key dispose errors, sentence type errors, run/runMain features) + new guards (`then` reserved, non-enumerable dispose, module guard on `start` options).
- **Final review:** FinalReviewer6, 2 rounds, verdict `clean` (FR-1 `run(module)` compiled, FR-2 Deno docs).
- **Rollback:** `tar xzf .egm/di-arena/v5-baseline.tar.gz` from the repo root restores v5 (package + example).

| Check                                                                                           | Result                                                                                       |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| build, lint, typecheck                                                                          | 0, 0, 0                                                                                      |
| `bun test` (package + example)                                                                  | 176 pass, 0 fail                                                                             |
| `test:node` smoke, Deno smoke (`env -u NODE_OPTIONS deno run --allow-read test/node-smoke.mjs`) | ok, ok                                                                                       |
| `bun fmt --check`                                                                               | all formatted                                                                                |
| Probes `/tmp/di-spot/v6.ts`, `r6.ts`                                                            | sentence errors print; rollback, dedupe, concurrent dispose, frozen container, `reservedKey` |

| Metric                               | v5                                              | v6                                                    |
| ------------------------------------ | ----------------------------------------------- | ----------------------------------------------------- |
| `Registry` import min / gzip (B)     | 3434 / 1472                                     | 3026 / 1360                                           |
| `runMain` import min (B)             | 1719                                            | 1749                                                  |
| Core code lines (container + errors) | 372                                             | 335                                                   |
| README lines                         | 322                                             | 301                                                   |
| Public read API                      | `get`, `inject`, `dispose()`, `Container` class | properties, `[Symbol.asyncDispose]`, `Container` type |

Reverses D1 (Container class with get/inject). Keeps E2, E3, E4, E5. Not adopted: B's dropped cancellation and `own`/`defer`, C's order-free graph (refused), D's inferred module needs (next candidate).
