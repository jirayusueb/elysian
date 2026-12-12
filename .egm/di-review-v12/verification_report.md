# Round 12 verification (v12 -> v13)

Applied: see ../triage.md. FinalReviewer13 clean (README wording smell fixed after).
Checks after last code edit: build ok; lint ok; typecheck ok; bun test 185/0; di test:node ok; deno ok; example tsrs ok, 71/0; fmt clean (re-run after README wording fix).
Type cost (tsc 7.0.2): 60-step 0.037 s; 200-step 0.51 s; 200 mixed 0.16 s; unannotated module 0.008 s.
Sizes min/gz: Registry 3541/1571, ContainerError 323/243, runMain 1977/917, run 1570/751. Src 944 lines. README 589 lines.
TypeScript: 5.5.4, 5.6.3, 5.7.3, 7.0.2 type-check the core API probe; 5.4.5 fails (AbortSignal.any).
Spawns: 7 reviewers + 2 workers + 1 final = 10.
