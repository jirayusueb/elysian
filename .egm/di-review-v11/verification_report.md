# Round 11 verification (v11 -> v12)

Applied: see ../triage.md (Apply + README). FinalReviewer12 FR-1 (union source with needs passed run) and FR-2 (serve non-function silently dropped) fixed; re-pass clean.
Checks after last edit: build ok; lint ok; typecheck ok; bun test 184/0; di test:node ok; deno ok; example tsrs ok, 71/0; fmt clean.
Type cost (tsc 7.0.2): 60-step 0.038 s; 200-step 0.52 s; 200 mixed 0.16 s; unannotated module 0.006 s.
Sizes min/gz: Registry 3550/1574 (was 3319/1488), ContainerError 323/243, runMain 1948/899 (was 2013/930), run 1541/732 (was 1606/762). Src 933 lines incl. type-only diagnostics.ts 265. README 590 lines (was 502).
Escalated: NR-1 signal -> startSignal; per-key factory signal; WL-8 license; CX-3 drop index-signature deps; R8-R9 escalations.
Spawns: 7 reviewers + 2 workers + 1 final = 10.
