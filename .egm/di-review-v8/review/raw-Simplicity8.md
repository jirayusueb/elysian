# @elysian/di simplicity review, round 8 (CX)

The package is close to the smallest it can be for what it does. Without dropping any feature, it can lose about 35 code lines. Under it a real defect (CX-1): when `runMain` force-exits after `stopTimeout`, it prints nothing at all.

## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                        | What would make it 10                                                                                                                                                                             |
| -------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CX-loc         | 7          | 523 code lines, not counting blanks or comments. `container.ts` has 354: 111 of types, 87 in the `Registry` class, 151 for start and dispose. `errors.ts` has 40, `main.ts` 122, `index.ts` 7. The tests are 2015 lines, 3.9× the source.                                                                        | About 490 lines with nothing lost: −15 in `main.ts` (CX-1, prototype run), −5 for override (CX-2), −3 for the `ContainerOf` branch (CX-4). The −5 and −3 are counted from line ranges, not built. |
| CX-type-tricks | 5          | 24 type aliases, 8 `infer`, about 30 conditional lines in the 111 type lines. Tricks in use: `[A] extends [never]`, `{} extends Record<K,0>`, `0 extends 1 & D`, union-to-intersection through contravariance, `${never}` to make an empty sentence vanish, a guard on the `this:` parameter, `in out` variance. | Remove the two tricks that give a worse result than plain TypeScript (CX-2, CX-4). Nearly all the rest are tested, and they are what inferred needs plus sentence errors cost.                    |
| CX-branches    | 7          | Runtime `if`: 27 (container 14, errors 4, main 9). About 21 ternaries / `??` / `?.`. 5 `try` blocks.                                                                                                                                                                                                             | Remove the `armed` flag and the two wrappers in `runMain` (CX-1).                                                                                                                                 |
| CX-concepts    | 6          | 12 terms in the README. A registry has 6 methods. `FactoryContext` has 3 members, `ContainerError` has 3 codes. `/main` exports 8 symbols, but the example imports only `runMain`. Needs come in four kinds: inferred or declared, and required or optional.                                                     | One rule for every key a provider reads (CX-5).                                                                                                                                                   |

### Mechanisms

| Mechanism                                              | Use case                                   | What breaks if deleted                                              | Cheaper alternative                             |
| ------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------- |
| Needs inference (`Unmet`, `AddNeeds`, `Known`)         | Feature modules without declarations       | The main feature of the README                                      | none                                            |
| `NewKey` (duplicate key, read before provided, `then`) | Order and duplicate errors                 | A late provider gets `undefined` at runtime                         | none (wording issue, CX-3)                      |
| `SingleKey`                                            | `value("a" as string, …)`                  | An index-signature `Provides`, then false "already provided" errors | none worth it (~8 lines)                        |
| `NeedsOf`, union to intersection                       | `include(env ? memDb : sqlDb)`             | A union module could start with needs missing                       | Keep: a real use                                |
| Index-signature filter in `Unmet`                      | `(d: Record<string, unknown>)`             | Every later key fails with "read before provided"                   | Keep (2 lines)                                  |
| `Known` / `RequiredKeys`                               | Optional reads in factories                | The optional-needs feature                                          | CX-5                                            |
| `ClassError` (`any`, iterable)                         | `.class("m", Map)`                         | Compiles, then throws at start                                      | Keep                                            |
| Sentence for `override`                                | Typo in a key                              | Nothing: plain TypeScript does better                               | CX-2                                            |
| 3 encodings of "cannot start"                          | `start()`, `run(m)`, `ContainerOf`         | `run(m)` would compile, so it needs its guard                       | Drop only the `ContainerOf` copy (CX-4)         |
| `Disposals.#seen`                                      | Aliases, `own(x)` then `return x`          | An object disposed twice                                            | Needed because factory results are always owned |
| `forwardAbort`                                         | The factory signal never fires after start | A live connection gets aborted later by the outer signal            | `AbortSignal.any` breaks this rule              |
| `disposeOnce` delayed by one tick                      | A disposer that calls dispose again        | Deadlock                                                            | Keep                                            |
| `openContext` guard                                    | `defer` called after the factory returned  | That disposer never runs, a silent leak                             | Keep                                            |
| `runMain` wrappers + `armDeadline`                     | Start the deadline on any stop             | —                                                                   | Put the deadline in `run` (CX-1)                |

## Findings

### CX-1, Major

- **Scope:** `main.ts:111-155` (`runMain`: `armDeadline`, `watchedSource`, `watchedServe`, the second-signal branch).
- **Finding:** When `stopTimeout` runs out, `process.exit(1)` is called and `onError` is never told. The second-signal exit is silent the same way. An operator sees exit code 1 and no reason. To start the deadline, `runMain` also wraps both `source` and `serve`, because the stop signal of the run is private to `run`.
- **Evidence:** I ran `runMain` against the real `src`, with a cleanup that never returns, `stopTimeout: 200`, then sent SIGTERM to a process I started myself. Result: `exit=1`, stdout `ready`, **stderr 0 bytes**. The three `stopTimeout` tests in `main.test.ts:125-140` check only the exit code, not stderr.
- **Fix:** Move the deadline into `run`. Arm it from one listener on the stop signal of the run, report it through `onError`, and use `Promise.race` with the run, then `clearTimeout`. I built this in memory against the real `Registry` and `isAbort`:

  | Case                            | Code | `onError` got                  | Time                 |
  | ------------------------------- | ---- | ------------------------------ | -------------------- |
  | Cleanup never returns           | 1    | `stop took longer than 50 ms`  | 62 ms                |
  | `stop(error)` while start hangs | 1    | `queue died`, then the timeout | 62 ms                |
  | Clean stop                      | 0    | nothing                        | 11 ms, no timer left |
  | `serve` throws, dispose hangs   | 1    | `serve boom`, then the timeout | 51 ms                |

  `runMain` then keeps only: register the stop signals, exit 1 on a second signal (log it first), `process.exit(await run(...))`. About 27 lines become about 8 in `run`. The 3 subprocess tests for `stopTimeout` can run in-process. `RunOptions` gains `stopTimeout`, which is additive, so this is not a breaking change.

### CX-2, Major `[REVERSES DECISION]` (only for `override`)

- **Scope:** `container.ts:241-249`.
- **Finding:** The sentence-style type for the key is worse than what TypeScript says by itself. It does not list the keys you can use. The comment in the code itself says it also adds bogus entries to completions.
- **Evidence:** Real `src`: `'"dbb"' is not assignable to '"dbb was never provided"'`. With the plain signature `K extends keyof Provides & string` (tried on a copy): `'"dbb"' is not assignable to '"db" | "port"'`. The fake-shape error stays the same (`number` is not assignable to `() => string`). The existing `@ts-expect-error` at `types.test.ts:84` still passes.
- **Fix:** `override<K extends keyof Provides & string>(key: K, value: PublicShape<Provides[K]>)`. This removes the `(string & {})` trick and one conditional type. Calls that are valid now keep working.

### CX-3, Nit

- **Scope:** `NewKey`, `container.ts:49-58`.
- **Finding:** If a registry declares a need and then provides it itself, the error tells you to "move it up". No move fixes this.
- **Evidence:** `new Registry<{config:{a:1}}>().value("config", …)` gives `"config is read before it is provided: move it up"`.
- **Fix:** Change the wording so it covers both cases, for example `${K} is needed from the host: provide it there, or before its reader`.

### CX-4, Nit

- **Scope:** `ContainerOf`, `container.ts:20-26`.
- **Finding:** "A registry with needs cannot start" is encoded three times: the `this:` parameter of `start`, the `options` parameter of `start`, and a branch in `ContainerOf`. The first two are needed, because a structural `{ start }` skips the `this` check. The `ContainerOf` copy prevents nothing: any `start()` or `run()` on that registry already fails.
- **Fix:** `R extends Registry<any, infer P> ? Container<Flat<P>> : never`. Delete the sentence tests at `types.test.ts:436-443` and the claim about `ContainerOf` in the README. This is unmeasured: I did not compile this variant.

### CX-5, Nit `[BREAKING]`

- **Scope:** `Known`, `RequiredKeys` (5 call sites), the tests at `types.test.ts:272-292`.
- **Finding:** Optional needs exist only for factories, while a class with an optional key is rejected. The same deps shape follows two rules, and this adds a fourth kind of need.
- **Counter-argument:** An optional logger or metrics key in a module is a plausible need.
- **Fix:** Treat optional reads in factories like classes: reject them or count them as required. `RequiredKeys<Needs>` then becomes `keyof Needs` and `Known` becomes `Needs & Provides`. This is the owner's call.

## Top 3 improvements

1. CX-1: the deadline moves into `run` and is reported. This fixes the silent exit 1 and removes about 19 lines and two wrappers.
2. CX-2: plain `keyof` for `override`. The error names the valid keys and completions stop showing bogus entries.
3. CX-4 and CX-5: one encoding of "cannot start" in the public types, and one rule for reading keys.

## Keep

- Provides and Needs as plain intersections, flattened once in `Container`.
- The immutable `#with` copy. Its quadratic cost is documented.
- The dedupe in `Disposals.#seen`; `forwardAbort` cutting the factory signal off after start; `disposeOnce` delayed by one tick; the context guard against late `defer` / `own`.
- The `Startable` seam, so `/main` imports no `Registry` code at runtime.
- `NeedsOf` and the index-signature filter: each serves a real case for 2-5 lines.
- Reserving `then`, which `await start()` requires.

The size is the price of two chosen features: inferred needs with sentence errors (111 type lines) and the process supervisor (122 lines). Below about 490 lines, a feature has to go.

I did not build or compile the CX-4 and CX-5 variants, and I did not run the full test suite. Near-full disk broke my scratch writes for part of the session.
