## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                    | What would make it 10                                                                                                                                                                                      |
| -------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CX-loc         | 7          | 712 code lines in src without tests (container 296, diagnostics 184, main 184, errors 41, index 7), plus 279 comment lines. Tests are 2,576 lines. The README is 580 lines and 5,353 words. In a scratch copy, removing `stopTimeout` brought this to 682 (main.ts 184 → 154), and only `stopTimeout`'s own 5 tests failed.                                                                                                                                                  | Remove `stopTimeout` (CX-1) and cut the README failure catalogues (CX-3).                                                                                                                                  |
| CX-type-tricks | 5          | 60 conditional types (container 8, diagnostics 48, main 4), 46 type aliases and 102 `@ts-expect-error` pins. The tricks: `in out` variance, error sentences typed into `this` and parameter types, union to intersection through contravariance, `0 extends 1 & D` to detect `any`, `{} extends Record<K,0>` to reject a non-literal key, `${never}` as "no error", filtering out index-signature keys. Removing the two need-tracking guards made results worse (see Keep). | Not reachable without dropping the sentence-typed diagnostics, which the owner keeps on purpose. The floor with raw tsc errors is about 75 lines of diagnostics (`guess`, from the types that would stay). |
| CX-branches    | 6          | Runtime: 33 `if`, 12 ternaries, 8 `try` blocks. main.ts has 3 AbortControllers (`failAbort`, `osAbort`, `startAbort` in container) and 5 listener add/remove pairs. `withStopTimeout` alone has 1 race, 1 timer and 1 listener pair.                                                                                                                                                                                                                                         | Remove `withStopTimeout` (CX-1), the defensive `try` blocks (CX-5) and the check on what `serve` returns (CX-6).                                                                                           |
| CX-concepts    | 6.5        | 13 exports, 6 Registry methods, 3 context members, 3 error codes, 4 run options, 8 runtime TypeError messages, about 20 type-error sentences, and 7 README terms plus borrowed, owned and public shape. Readers go through 515 words of Terms before the first code at README line 55.                                                                                                                                                                                       | Hello before Terms, the 2 alias exports gone (CX-4), and `stopTimeout` gone.                                                                                                                               |

## Findings

### CX-1, Major `[BREAKING]` Delete `stopTimeout`

- **Scope**: main.ts:48, 64, 93-95, 110-142, 205, 232. README lines 233 and 265, and the forced-exit paragraph.
- **Finding**: This is a supervisor feature inside a DI package. The orchestrator already enforces the same limit: Kubernetes `terminationGracePeriodSeconds`, systemd `TimeoutStopSec`, `docker stop -t`. During local development a second Ctrl-C already exits 1 (main.ts `onSignal`). The consumer example never uses it (`rg stopTimeout examples/` finds nothing).
- **Strongest counter-argument**: on a bare VM with no supervisor, a hung dispose hangs forever, and `stopTimeout` logs a `TimeoutError` and exits 1 instead of an operator `kill -9` (exit 137). That case is real but rare. It does not justify 16% of main.ts plus one option, 5 tests and 3 README spots.
- **Evidence**: in a scratch copy, removing it cut main.ts from 184 to 154 code lines. 113 of 119 runtime tests passed. Of the 6 failures, 5 were the `stopTimeout` tests and 1 came from a separate AbortSignal.any experiment that I reverted (see Keep). container.test was 78/78 after the revert.
- **Fix / migration**: `process.once("SIGTERM", () => setTimeout(() => process.exit(1), 10_000))`. runMain's keep-alive interval holds the event loop open, so the timer fires. For `run` in tests, use the test runner's timeout.

### CX-2, Major An exported `Startable` hides unmet needs

- **Scope**: main.ts:9 (`start(...args: any)`).
- **Finding**: `run(registry)` is safe only because `CheckedSource` intercepts it. Once a value is annotated with the exported type, the needs check is gone. A multi-entry `main` with `Record<string, Startable>` is a plausible way to hit this.
- **Evidence**: `const s: Startable = new Registry().class("repo", Repo /* reads db */); await run(s, () => {})` compiled with 0 errors (exit 0). Narrowing the type to `{ start(options: { signal: AbortSignal }): Promise<AsyncDisposable> }` gives `TS2322 ... Type '{ signal: AbortSignal; }' is not assignable to type '"db is needed but never provided..."'`. A registry without needs still assigns, and so does a lazy `{ start: (o) => reg.start(o) }`. The main.ts comment "no narrower shape fits" is wrong for the exported type. Only one type test (types.test.ts:604, which uses `run<typeof repoModule>`) breaks, and only because it reuses the constraint.
- **Fix**: export the narrow `Startable`. Keep the loose `{ start(...args: any) }` as a private constraint on `run` and `runMain`, so the needs sentence stays on the first error line. Not breaking for code that is correct today.

### CX-3, Major The README spends 36% on failure catalogues, and the first code comes after two tables

- **Scope**: README "Type errors" (674 words, the largest section), "Errors" (571), "Running a process" (665), Terms (lines 19-54).
- **Finding**: The diagnostics "name their fix" (README's own words). The Type errors list prints each sentence again, and the TypeError table repeats the thrown messages. The run options table repeats the `RunOptions` JSDoc. A new reader meets Registry, Container, Provider, deps object, Needs, Module, Host, a visibility table and an ownership table before `## Hello` at line 55.
- **Evidence**: `wc -w` gives 5,353 words in total, and 1,910 of them are in the three failure sections.
- **Fix**: move Hello above Terms. Shrink Type errors to the reading rule ("read the quoted sentence") plus the two raw-tsc cases that carry no sentence: TS2339 from an unannotated factory, and `NewKey<"z", N, P>` on a generic registry. Drop the TypeError table. Target 3,500 words or less.

### CX-4, Nit `[BREAKING]` Remove `Container` and `ContainerErrorCode` from the public exports

- **Scope**: index.ts:2, 7. container.ts:41.
- **Finding**: Both are pure aliases: `Readonly<P>` and `ContainerError["code"]`. The example uses neither (grep over examples/). Each takes a row in the API table and is one more name to learn. The counter-argument: type-only exports cost nothing at runtime, so the gain is concept count only.
- **Fix / migration**: `Container<P>` → `Readonly<P>` or `ContainerOf<R>`. `ContainerErrorCode` → `ContainerError["code"]`.

### CX-5, Nit Defensive `try` blocks against hostile error objects

- **Scope**: errors.ts:31-36 (`messageOf`), 43-52 (`isAbort`).
- **Finding**: These guard against a `message` or `name` getter that throws, such as a revoked Proxy. That is close to "cannot occur". Without them, the consequence is a raw TypeError instead of a `ContainerError`, which is already a bug report. About 8 lines and 2 of the 8 `try` blocks.
- **Fix**: drop both `try` blocks.

### CX-6, Nit Runtime check on what `serve` returns repeats the type check

- **Scope**: main.ts:163-172, README text plus a TypeError table row, 1 test.
- **Finding**: `Serve`'s return type already rejects a server or a disposable (types.test.ts:609, "a disposable is not a ServeCleanup"). The README tells users to run tsc. Only plain JavaScript reaches this check.
- **Fix**: `.then((cleanup) => cleanup, onReject)`. About 9 lines fewer.

### CX-7, Nit The abstract or private constructor sentence repeats tsc's message

- **Scope**: diagnostics.ts:209-212, plus `abstract` in container.ts:84.
- **Evidence**: with a constraint of `new (...a: never) => unknown`, tsc prints `Cannot assign an abstract constructor type to a non-abstract constructor type.` and `Cannot assign a 'private' constructor type to a 'public' constructor type.`. Both are clear.
- **Fix**: constrain to `new`. This loses only the hint "wrap it in factory()". Low value, so the owner can skip it.

## Smallest version covering the README

| Mechanism                                      | Use case                          | If deleted                                        | Cheaper alternative                                                        | Verdict               |
| ---------------------------------------------- | --------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------- | --------------------- |
| value/class/factory                            | every example                     | no API left                                       | none                                                                       | keep                  |
| include + needs inference                      | feature modules                   | the main selling point is gone                    | declare-only needs, which makes users list deps twice                      | keep                  |
| override + PublicShape                         | e2e fakes (flow.test.ts, 8 uses)  | tests rebuild the graph                           | none                                                                       | keep                  |
| own/defer/#seen dedupe                         | db migrate (db.ts:12), alias keys | leaks on a throw, double dispose on an alias      | `AsyncDisposableStack` + `move()`; forgetting `move()` disposes on success | keep                  |
| deps copy per provider                         | isolation, the `??=` case         | the deps object grows and can call `asyncDispose` | none that keeps `{...deps}`                                                | keep                  |
| run/runMain                                    | main.ts                           | every app rewrites signal handling                | none                                                                       | keep                  |
| stopTimeout                                    | hung stop                         | the orchestrator kills the process                | platform grace period                                                      | delete (CX-1)         |
| serve TypeError, try guards, abstract sentence | plain JS and hostile objects      | raw errors                                        | tsc                                                                        | delete (CX-5 to CX-7) |

Line counts: 712 code lines today. 682 after CX-1 (measured). About 655 after CX-5 to CX-7 (`guess`, summed from the line ranges above). About 600 if the sentence diagnostics were also dropped (`guess`), which I do not recommend.

## Top 3 improvements

1. **CX-2**: export a narrow `Startable`. One line, non-breaking, closes a soundness hole.
2. **CX-1**: delete `stopTimeout`. 30 code lines, 5 tests and 3 README spots go, and the platform covers the same need.
3. **CX-3**: put Hello first and cut the error catalogues. About 1,500 fewer words.

## Keep

- **`ConflictingKeys`**: without it, the "fast" and "slow" readers collapse `Needs` to `never`. `.start()` then fails with `The 'this' context of type 'Registry<never, ...>' ... Index signature for type '${string} is needed but never provided...'`, which is misleading. With it, the error names `mode`. (Ablation run.)
- **`RepeatedKeys` / `AddUnlessRepeated`**: on a 100-class module that reads `db` and `logger`, removing it went from 251,611 to 342,633 instantiations (+36%) and from 0.087 s to 0.101 s. Error messages would also print `{db}&{db}`. Removing the pair together with `ConflictingKeys` saves 18% on chain200 (1,060,132 → 868,880), but the error regression above outweighs that.
- **`forwardAbort`'s listener removal**: replacing it with `AbortSignal.any` failed "signal never fires after start, even if the outer signal aborts later". The `FactoryContext.signal` contract depends on it.
- **`CheckedSource`**: with it set to `S`, `run(registryWithNeeds, ...)` compiles with 0 errors.
- **The type cost is acceptable on all four shapes**: chain60 0.039 s, chain200 0.51 s (1.06M instantiations), mixed200 0.19 s, the needs module 0.007 s.
- Also keep: the separate `/main` entry, the `then` reservation, the null-prototype frozen container, `ContainerError` with keyed `disposeErrors` (`AsyncDisposableStack`'s SuppressedError chain would lose the key), and the README's opening note that hand-wiring is enough for small apps.

Not checked: Node and Deno runtime behaviour (Bun only, plus `node -v` 26.5 for API presence), tree-shaking output, and the `OptionsBagError` / `PassedWholeKeys` trade-offs (left as is). The scratch dir `/tmp/di-review14-Simplicity14` is deleted.
