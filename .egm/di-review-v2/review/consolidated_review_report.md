# Consolidated review (round 2, v2 code)

- **Target:** `packages/di` v2 (after the round-1 redesign, untracked)
- **Profile:** `code`, same custom 7-persona panel and metrics as round 1, preset `fast`
- **Rounds:** `1`
- **State:** `halted` (review-only, awaiting human selection)

## Digest

- V-ROLLBACK, Major: a disposer getter or `name` getter that throws during start turns the failure into a raw `TypeError` and leaks everything already built (WL-1, reproduced by the parent: `TypeError ... failure.suppressed.push`, `closed= []`).
- V-SUBTRACT, Major: rename and the 5 ways to close a value (own disposer, `{ dispose }`, `false`, `own`, `defer`) are the biggest cost on complexity, clarity and bundle; the real consumer uses none of rename, `defer` or `{ dispose }` (CX-1, CX-2, ALT-1, ALT-4, ALT-5, TS-2, WL-4, CL-4).
- V-NAMES, Major: `Scope` contradicts "no scopes" in the README, `Own` names an options bag, and four words mean dispose (NR-1..4, CL-1, ALT-6).
- `0 Blocker, 10 Major themes (35 Major findings), 27 Nit open. 7 reviewers completed, 0 not run.`

## Author map

| Finding    | Severity | Section and line                                                 | Issue in one line                                                                                                                                                       | Next action                                                                                 |
| ---------- | -------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| V-ROLLBACK | Major    | `container.ts#L284-L297`, `#L397-L403`                           | Non-ContainerError in start path crashes rollback and leaks built values.                                                                                               | Fix: normalize to `ContainerError("build")` in the catch, adopt inside `acquire`'s try.     |
| V-SUBTRACT | Major    | `container.ts#L77-L93`, `#L159-L171`, `#L243-L271`, `#L315-L386` | Rename Proxy (with spread hole) and own/dispose-option policy cost ~60 LOC, 4 type helpers, ~300 B.                                                                     | Decide: keep, or delete rename and/or the `{ dispose }` option (conflicts with round-1 D4). |
| V-STACK    | Major    | `container.ts#L304-L328`, `#L430-L491`                           | `AsyncDisposableStack` then `flatten` of `SuppressedError` back to an array; native global not Baseline; leaks into d.ts.                                               | Decide: replace with an internal release list (reverses part of D4).                        |
| V-NAMES    | Major    | `container.ts#L3-L25`, `errors.ts#L1-L22`, README                | `Scope`, `Own`, reasons `build`/`dispose`/`disposed`; 4 words for dispose, 3 for ownership.                                                                             | Decide: naming set (below).                                                                 |
| V-TYPEERR  | Major    | `container.ts` include/override/start, `class`                   | Module errors bury the fix in a generics wall; wrong type reads as "provide X" when X exists; override of a missing key says nothing.                                   | Fix: name key and type in headline; separate missing vs wrong type.                         |
| V-DOCS     | Major    | `README.md`                                                      | Key = deps property rule unstated; lifecycle rules before tasks; no "which cleanup" table; no module-options or `shutdown` example.                                     | Fix: reorder, add table and 2 examples.                                                     |
| V-RUN      | Major    | `main.ts#L31-L123`                                               | `RunSource` function form duplicates `signal`; two stop channels in `serve`; abort predicate copied twice; `NodeJS.Signals` in published d.ts breaks `types: []` users. | Fix: shared predicate, string signals. Decide: drop function form / serve context.          |
| V-BUNDLE   | Major    | `container.ts` error strings, Proxy, `check`, flatten            | `Registry` 3933 B; ablations sum to about -600 B.                                                                                                                       | Fix: follows from V-SUBTRACT, V-STACK, short messages.                                      |
| V-EXT      | Major    | `container.ts`, `main.ts`                                        | No lifetime signal, override cannot take a factory, no observe hook, no key listing.                                                                                    | Decide: add or decline (adds surface).                                                      |
| V-READ     | Major    | `container.ts#L355-L386`, type helpers                           | `openScope` comma-operator bodies and shadowed `close`; 7 of 12 type tricks uncommented.                                                                                | Fix: plain statements, one-line comments.                                                   |

## Reviewers

| Reviewer               | Status    | Findings |
| ---------------------- | --------- | -------- |
| `DxConsumer2`          | completed | 7        |
| `NamingReadability2`   | completed | 12       |
| `WhiteLabelInterface2` | completed | 12       |
| `Simplicity2`          | completed | 8        |
| `TreeShaking2`         | completed | 7        |
| `ZeroContextReader2`   | completed | 12       |
| `RadicalAlternatives2` | completed | 9        |

Spot-checked by the parent: WL-1 (`/tmp/di-spot/wl1.ts`: `TypeError undefined is not an object (evaluating 'failure.suppressed.push') closed= []`). Confirmed.

## Scorecard, round 1 vs round 2

Axis score is the mean of the reviewer scores on that axis, same personas and metric definitions in both rounds.

| Axis             | Round 1 | Round 2 | Key metric                            | Round 1         | Round 2                     |
| ---------------- | ------- | ------- | ------------------------------------- | --------------- | --------------------------- |
| Dev experience   | 6.5     | 7.3     | type errors that name the fix (of 6)  | 3 clear, 2 half | 4 clear                     |
| Human experience | 6.5     | 7.0     | reader questions answered from docs   | 4.5 / 5         | 5 / 5 (2 with gaps)         |
| Naming           | 6.0     | 6.3     | public / internal names guessed right | 67% / 52%       | 87% / 70%                   |
| Readable         | 5.5     | 6.5     | longest function / max nesting        | 104 / 5         | 32 / 3                      |
| White label      | 6.0     | 6.3     | core couplings                        | 6               | 2 (native ERM globals)      |
| Interface        | 6.5     | 6.8     | `start()` rejection shapes            | 3               | 1, but V-ROLLBACK breaks it |
| Clarity          | 6.0     | 7.0     | undefined README terms                | 13              | 8                           |
| Low complexity   | 5.5     | 5.4     | code LOC / public concepts            | 388 / 21        | 534 / 18                    |
| Tree shaking     | 7.0     | 7.4     | `Registry` import min / gzip          | 3279 / 1523     | 3933 / 1713                 |
| **Overall**      | **6.2** | **6.7** |                                       |                 |                             |

Readout: every axis improved except low complexity, which dropped slightly. Bundle size also grew. Both regressions come from features added in round 1 (rename, `own`, `{ dispose }` on every verb, `AsyncDisposableStack`, `run` options).

## Conflicts with round-1 decisions

Round-1 D4 selected key remapping and `AsyncDisposableStack`. Round 2 reviewers (Simplicity2, RadicalAlternatives2, TreeShaking2, WhiteLabelInterface2) recommend removing them. These are escalated, not decided.

## Naming proposals

| Now                                  | NamingReadability2                                                                         | RadicalAlternatives2    |
| ------------------------------------ | ------------------------------------------------------------------------------------------ | ----------------------- |
| `Scope`                              | `FactoryContext`                                                                           | `Setup`                 |
| `Own<V>`                             | `ProviderOptions<V>`                                                                       | deleted with the option |
| reasons                              | `duplicateKey`, `missingKey`, `buildFailed`, `aborted`, `disposeFailed`, `alreadyDisposed` | unchanged               |
| dispose / close / release / teardown | one word: dispose                                                                          | one word                |

## Declined

| Id           | Reason                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| TS-4         | Function-based API for method shaking: about 340 B for minimal users; not worth a full API break on its own. |
| ALT-2, ALT-3 | Declared-graph and plain-assembly shapes; author recommends neither now.                                     |
| CX-7         | Linked list vs array: internal, no user effect.                                                              |
| WL-9         | Dynamic keys in loops conflict with literal-key type safety (a core decision).                               |

## Keep (consensus)

- Fluent `.value().class().factory()` with sentence-like type errors (`provide db before repo`).
- One `ContainerError` with a stable `reason` + `key`; ordered, abortable start with reverse rollback.
- `run` split from `runMain` on a side-effect-free `/main` subpath; `ContainerError` alone is 234 B.

Used: 7 spawns, 1 round, 0 not run. Cap none.
