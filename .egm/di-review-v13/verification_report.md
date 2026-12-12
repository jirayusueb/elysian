# Round 13 verification (v13 -> v14, breaking)

Applied: see ../triage.md. FinalReviewer14 FR-1 (generic include sentence lost) and FR-2 (abort(Error) after an OS stop dropped in runMain) fixed, plus smells 3-5; re-pass clean.
Checks after last edit: build ok; lint ok; typecheck ok; bun test 190/0; di test:node ok; deno ok; example tsrs ok, 71/0; fmt clean.
Type cost (tsc 7.0.2): 60-step 0.037 s; 200-step 0.525 s; 200 mixed 0.164 s; unannotated module 0.006 s.
Sizes min/gz: Registry 3541/1571, ContainerError 323/243, runMain 2302/1003 (was 1977/917), run 1696/788 (was 1570/751).
Spawns: 7 reviewers + 3 workers + 1 final = 11.
