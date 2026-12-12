# Round 10 verification (v10 -> v11)

Applied: ALT-1 ReadsAllKnown, ALT-2 needs dedupe (whole-step only, FR-1), ALT-4 static-start source, NR-1/2/3/4/6/7, WL-1 generic sentence (value/class/factory/include, FR-2), WL-2 brand check, WL-3/4, README restructure (Quickstart, TOC, Terms, Limits).
Checks after last edit: build ok; lint ok; typecheck ok; bun test 182/0; di test:node ok; deno ok; example tsrs ok, 71/0; fmt clean.
Type cost (tsc 7.0.2, check time): 60-step 0.037 s; 200-step 0.52 s (was 0.79); 200 shared-need 0.45 s; 200 mixed 0.16 s (was 0.51); unannotated module 0.005 s.
Sizes min/gz: Registry 3319/1488, ContainerError 323/243, runMain 2013/930, run 1606/762. Src 857 lines. README 502 lines.
FinalReviewer11: hard findings FR-1, FR-2 fixed; re-pass clean.
Escalated: ALT-3 per-key factory signal [BREAKING semantics]; rounds 8-9 escalations still open.
Spawns this round: 7 reviewers + 2 workers + 1 final = 10.
