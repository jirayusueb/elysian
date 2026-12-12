# Verification: @elysian/di v10 (round 9 fixes, autopilot)

- **Final review:** FinalReviewer10, 3 rounds, verdict `clean` (FR-1 options rule never fired, FR-2 stale README sentence, FR-3 serve-returned key disposed twice, FR-4 exponential type-check with unannotated factories in a module with needs, FR-5 cleanup function key skipped).

| Change                                     | Check                                                                                               | Result |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------- | ------ |
| Per-provider deps copy, separate container | container tests (later keys hidden, mutation local, no disposer, JSON ok)                           | pass   |
| isAbort by shape                           | run test with foreign aborted-shaped error, code 0                                                  | pass   |
| stopTimeout in run                         | in-process run test + 3 subprocess runMain tests                                                    | pass   |
| serve may return a disposable              | 3 run tests (disposed, container key once, function key runs)                                       | pass   |
| Type fixes                                 | types.test cases; 16 unannotated factories 0.007 s (59 s without guard); 200-step need chain 0.48 s | pass   |
| Full check                                 | build 0, lint 0, typecheck 0, `bun test` 179 pass, node + deno smoke ok, fmt clean                  | pass   |
| Size                                       | `Registry` 3110 / 1374 gz; `runMain` 1949 / 906                                                     | pass   |

Open smells: quadratic deps copy (2000 keys 268 ms on Node); `stopTimeout` above 2^31-1 fires at once; union deps types give no needs; `.value` disposable returned by `serve` not disposed (documented). Not re-scored on v10.
