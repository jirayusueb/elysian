# Consolidated review (round 4, v4 code, autopilot)

- **Target:** `packages/di` v4
- **Profile:** `code`, same 7 personas and metrics as rounds 1-3, preset `fast`
- **State:** triaged by the parent under autopilot. Reversals of user decisions are escalated, not applied.

## Digest

- R4-PLATEAU: overall 6.8 -> 6.6. No axis regressed from a code change; the drop is low complexity (5.6 -> 4.6) scored against a 94-line prototype that drops cancellation, `own`/`defer` and the sentence errors. The remaining gain sits behind decisions the owner made (E2, E3, E5, D1) or a redesign (record graph).
- R4-DOCS, Major: README states two false things (a `stop(error)` during start resolves 0; a class reading a later key gets `undefined`) and has no clean-shutdown path in its recipes (CL-1, CL-2, WL-2).
- R4-DIAMOND, Major: two feature modules that include one shared module fail with `duplicateKey`, and nothing tells the reader what to do (CL-6, WL-1).
- `0 Blocker, 31 Major, 30 Nit. 7 reviewers completed, 0 not run.`

## Scorecard across rounds

| Axis             | R1      | R2      | R3      | R4      |
| ---------------- | ------- | ------- | ------- | ------- |
| Dev experience   | 6.5     | 7.3     | 7.3     | 7.4     |
| Human experience | 6.5     | 7.0     | 7.0     | 6.5     |
| Naming           | 6.0     | 6.3     | 7.0     | 6.5     |
| Readable         | 5.5     | 6.5     | 6.5     | 7.0     |
| White label      | 6.0     | 6.3     | 6.7     | 6.7     |
| Interface        | 6.5     | 6.8     | 6.8     | 6.5     |
| Clarity          | 6.0     | 7.0     | 7.0     | 7.0     |
| Low complexity   | 5.5     | 5.4     | 5.6     | 4.6     |
| Tree shaking     | 7.0     | 7.4     | 7.4     | 7.4     |
| **Overall**      | **6.2** | **6.7** | **6.8** | **6.6** |

Reading the number: each round uses fresh reviewers with no anchor to earlier scores, so a 0.2 move is inside the noise. The measured metrics are the stable signal.

| Measured                   | R1   | R2   | R3   | R4   |
| -------------------------- | ---- | ---- | ---- | ---- |
| type errors naming the fix | 3/6  | 4/6  | 4/6  | 6/8  |
| `Registry` import min (B)  | 3279 | 3933 | 3210 | 3370 |
| code lines                 | 388  | 534  | 462  | 453  |

## Converging redesign signal (escalated)

Rounds 2, 3 and 4 Simplicity and RadicalAlternatives keep proposing the same direction. Round 4 prototypes back it:

- Simplicity4: 94-line core, `Registry` import 1596 B min / 783 B gzip, 14 type cases pass (drops cancellation, `own`/`defer`, sentence errors).
- RadicalAlternatives4: record graph (`start([coreModule, dbModule, ...])`, any order, needs inferred, container is the deps record); tsc on 400 keys 0.012 s vs 0.871 s for the chain; 1512 B min (not like-for-like).
  These reverse E2, E3, E5 and D1 (`inject`). Next step if wanted: an arena between current v4 and Shape A.

## Triage (parent, autopilot)

| Id  | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Findings            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| H1  | Apply: README corrections (stop(error) during start resolves 1; types are the only isolation, a lazy read sees later keys; recipes end with dispose/runMain; diamond rule: shared deps are needs, include shared modules once in the host; one name "deps object"; signals named; Terms before use; Deno verified by a smoke script)                                                                                                                                                                    | CL-1..7, WL-2, NR-4 |
| H2  | Apply: `suppressed` -> `disposeErrors`, set through the constructor, no casts [BREAKING]                                                                                                                                                                                                                                                                                                                                                                                                                | NR-1                |
| H3  | Apply: exported `StopServing` type for the function `serve` returns                                                                                                                                                                                                                                                                                                                                                                                                                                     | NR-3, CL-10         |
| H4  | Apply: readability: `FirstError` -> `ErrorOr`, `switch` in `#collect`, comment on `start`'s `this` type                                                                                                                                                                                                                                                                                                                                                                                                 | NR-5, NR-9, NR-10   |
| H5  | Apply: `class` with a positional-argument constructor says `a class takes one deps object: wrap it in .factory()`                                                                                                                                                                                                                                                                                                                                                                                       | WL-3                |
| H6  | Apply: `runMain` arms `stopTimeout` on any stop (signal, `stop(error)`, failing `serve`)                                                                                                                                                                                                                                                                                                                                                                                                                | WL-6                |
| H7  | Apply: strip `@internal` from published types; add `test:deno` smoke script                                                                                                                                                                                                                                                                                                                                                                                                                             | TS-1, CL-7          |
| ESC | Escalate: delete start cancellation (CX-1); native type errors (CX-3, reverses E5); `AsyncDisposableStack` (CX-4, reverses E3); drop `(stop) => registry` (CX-5); `inject` -> `deps` property (NR-2, reverses D1); separate `Module` type (DX-1); record-graph redesign (ALT-1); per-provider deps snapshot (WL-2 alt)                                                                                                                                                                                  |                     |
| DEC | Decline: runtime message sentences (DX-4, reverses E5 messages); removing defensive guards (CX-6, reverses earlier bug fixes); eager Map checks (CX-2, moves failures out of `start()`); lifetime `signal` (WL-7, V-EXT declined); `/main` rename (NR-12, WL-9: repo build convention maps `main.ts` to `./main`); `run` returning errors (WL-4); `process.exitCode` instead of `exit` (WL-5: hung handles); `AbortError` heuristic (WL-8, Node timers); `engines` split (WL-10); method shaking (TS-2) |                     |

Used: 7 spawns, 1 round, 0 not run. Cap none.
