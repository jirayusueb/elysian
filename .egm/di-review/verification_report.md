# Verification: @elysian/di v2

- **Design:** `design_draft.md` (D1-D4 from `goldfish_review_report.md`, SpecCritic SC-1..8 folded in)
- **Final review:** FinalReviewer, 3 rounds, verdict `clean` (FR-1..4 fixed, FR-5/FR-6 recorded below)

| #   | Criterion                                                | Check                                                                                                                                                                                            | Result                                                                                                      |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| 1   | Project check passes                                     | `bun run build`, `bun run lint`, `bun run typecheck`, `bun test` (177 pass, 0 fail), `bun run --filter @elysian/di test:node` (ok)                                                               | Pass. `bun fmt --check` fails only on `.egm/autoload-review/*` (another session's artifacts, not touched).  |
| 2   | No house convention on foreign objects; explicit sharing | `onInit` removed; probes in `/tmp/di-spot/r.ts`: `{ dispose: false }` shared object closed 0 times; borrowed value via factory closed 0; `own` + throw closed once; tests in `container.test.ts` | Pass                                                                                                        |
| 3   | Wrong-order class names the fix                          | tsc probe: `... & "provide db before repo"`                                                                                                                                                      | Pass                                                                                                        |
| 4   | Every `start()` rejection is `ContainerError`            | tests (`expectFailure`), probes: build, aborted (key undefined when pre-aborted), rollback in `suppressed`                                                                                       | Pass                                                                                                        |
| 5   | `run()` in-process, no process listeners                 | `main.test.ts` asserts `listenerCount` unchanged                                                                                                                                                 | Pass                                                                                                        |
| 6a  | Longest function 30 LOC or fewer                         | awk count incl. signature: `openScope` 32, `run` 31, `build` 30, `#collect` 30 (baseline `boot` 104)                                                                                             | Miss by 2. Accepted as recorded tradeoff.                                                                   |
| 6b  | `Registry` import at or below 3279 B min                 | `bun build --minify`: 3933 B min / 1713 B gzip; `runMain` 1445 B (baseline 696)                                                                                                                  | Miss. Needs owner waiver: growth comes from selected features (rename, `own`, `run` options, `suppressed`). |
| 6c  | README install, hello 10 lines or fewer, Terms           | README sections `## Install`, `## Hello` (10 code lines), `## Terms`                                                                                                                             | Pass                                                                                                        |

## Metrics before and after (measured by the parent)

| Metric                                                                             | Before      | After                                 |
| ---------------------------------------------------------------------------------- | ----------- | ------------------------------------- |
| Wrong-order type error names the fix                                               | no          | yes                                   |
| `start()` rejection shapes                                                         | 3           | 1                                     |
| Longest function                                                                   | 104         | 32                                    |
| Core couplings (duck-typed `onInit`, JSON in messages, fixed signals/console/exit) | 6           | 2 (`@elysian` name, English messages) |
| README lines / hello before framework code                                         | 367 / none  | 296 / 10 lines                        |
| Non-test source lines                                                              | 483         | 676                                   |
| Type-level aliases in `container.ts`                                               | 12          | 17                                    |
| `Registry`/`Container` import min / gzip                                           | 3279 / 1523 | 3933 / 1713                           |
| `sideEffects: false`                                                               | absent      | present                               |

Not re-measured: newcomer name-guess rate, undefined README terms, DX six-mistake score (needs a fresh reviewer pass).
