# Consolidated review (round 3, v3 code, autopilot)

- **Target:** `packages/di` v3
- **Profile:** `code`, same 7 personas and metrics as rounds 1 and 2, preset `fast`
- **State:** triaged by the parent under autopilot (no gate). Reversals of user decisions are escalated, not applied.

## Digest

- R3-DEPS, Major: every class, factory and `inject` share one writable deps record; any consumer can overwrite a key for all (WL-1, CL-2).
- R3-NAMES, Major: `Registry.needs` makes a "module" (NR-2, DX-4, ALT); `reason` clashes with `AbortSignal.reason` (NR-1); stop has 3 words (NR-3).
- R3-SIMPLER, Major: reviewers again ask to delete `own`/`defer`, the `(shutdown) => registry` form and the sentence errors; these reverse E2/E5 and the round-2 "run-api" decline, so they are escalated.
- `0 Blocker, 21 Major, 38 Nit. 7 reviewers completed, 0 not run.`

## Scorecard across rounds

| Axis             | R1      | R2      | R3      |
| ---------------- | ------- | ------- | ------- |
| Dev experience   | 6.5     | 7.3     | 7.3     |
| Human experience | 6.5     | 7.0     | 7.0     |
| Naming           | 6.0     | 6.3     | 7.0     |
| Readable         | 5.5     | 6.5     | 6.5     |
| White label      | 6.0     | 6.3     | 6.7     |
| Interface        | 6.5     | 6.8     | 6.8     |
| Clarity          | 6.0     | 7.0     | 7.0     |
| Low complexity   | 5.5     | 5.4     | 5.6     |
| Tree shaking     | 7.0     | 7.4     | 7.4     |
| **Overall**      | **6.2** | **6.7** | **6.8** |

| Measured                          | R1   | R2   | R3   |
| --------------------------------- | ---- | ---- | ---- |
| type errors naming the fix (of 6) | 3    | 4    | 4    |
| public names guessed right        | 67%  | 87%  | 86%  |
| undefined README terms            | 13   | 8    | 7    |
| `Registry` import min (B)         | 3279 | 3933 | 3210 |
| code lines                        | 388  | 534  | 462  |

## Triage (parent, autopilot)

| Id    | Decision                                                                                                                                                                                                                                                                                                                                            | Findings                                             |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| G1    | Apply: deps record read-only per key, frozen after start                                                                                                                                                                                                                                                                                            | WL-1, CL-2                                           |
| G2    | Apply: `Registry.needs` -> `Registry.module<N = {}>()` [BREAKING]                                                                                                                                                                                                                                                                                   | NR-2, DX-4, ALT-4                                    |
| G3    | Apply: `ContainerError.reason` -> `code`, `ContainerErrorReason` -> `ContainerErrorCode`; `suppressed` typed readonly [BREAKING]                                                                                                                                                                                                                    | NR-1, WL-7                                           |
| G4    | Apply: stop vocabulary in `/main`: `shutdown` -> `stop`, `shutdownTimeout` -> `stopTimeout`; `run` returns `0 \| 1`; delete `isCleanStop` (use `isAbort`); drop the `serve threw undefined` special case; internal renames [BREAKING]                                                                                                               | NR-3, NR-9, NR-10, NR-12, CX-4, CX-12                |
| G5    | Apply: `Container` exported as a type only [BREAKING]                                                                                                                                                                                                                                                                                               | WL-3, CX-12                                          |
| G6    | Apply: readability: `FirstError` helper, tagged `Step`, array of steps instead of linked list, `buildKey` writes deps (no box), extracted abort forwarding, `track` split into `markSeen`/`adopt`, comment fixes                                                                                                                                    | NR-4..8, CX-8                                        |
| G7    | Apply: docs: mental model before tasks, order rule in Hello, any registry is a module, fix the "pick one" example, terms, one "When setup fails" section, override errors, neutral JSDoc and a fetch-handler recipe, narrowed `ContainerError` doc                                                                                                  | CL-1..12, DX-2, DX-3, DX-6, DX-7, WL-6, WL-10, NR-11 |
| ESC-1 | Escalate: delete `own`/`defer` for `AsyncDisposableStack` (reverses E2)                                                                                                                                                                                                                                                                             | CX-1, CX-9                                           |
| ESC-2 | Escalate: delete `(shutdown) => registry`, `signals`, timeout (round-2 "run-api" declined)                                                                                                                                                                                                                                                          | CX-2, CX-3                                           |
| ESC-3 | Escalate: drop sentence errors on `class`/`override` (reverses E5 typeerr)                                                                                                                                                                                                                                                                          | CX-5, CX-6                                           |
| ESC-4 | Escalate: redesign "container is the deps", inferred module needs, structural `run`                                                                                                                                                                                                                                                                 | ALT-1..4                                             |
| ESC-5 | Escalate: factory results borrowed unless `own`                                                                                                                                                                                                                                                                                                     | WL-5                                                 |
| DEC   | Decline: rename (E1), factory-shaped override (V-EXT declined), method shaking (TS-1, 3.2 KB), removing getter guards (round-2 FR-3), AbortError name heuristic kept (Node timers reject with an AbortError whose cause is the reason), `ContainerOf` function form kept (DX "Keep"), union-key soundness kept, runtime message hints (E5 messages) | WL-2, WL-4, TS-1, CX-7, WL-9, CX-10, CX-11, DX-5     |

Used: 7 spawns, 1 round, 0 not run. Cap none.
