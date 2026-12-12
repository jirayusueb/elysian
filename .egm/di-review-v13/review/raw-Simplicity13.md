## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                    | What would make it 10                                                                                                         |
| -------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| CX-loc         | 5          | 709 code lines: container 291, diagnostics 187, main 183, errors 41, index 7. There are also 189 comment lines, 2,487 test lines and a 589-line README. My 97-line sketch (dense lines) passed every README type case I probed. Its non-whitespace size was 5,640 chars against 14,137 for container+diagnostics+errors, which is about 40%. | About 350 code lines (CX-1).                                                                                                  |
| CX-type-tricks | 4          | Measured over the whole AST: 63 conditional types, 15 mapped types, 10 template-literal types, 13 `infer` and 47 type aliases (36 of the aliases are in diagnostics.ts). On the 200-step chain: 1,060,191 instantiations and 0.505 s, against 547,446 and 0.452 s for the sketch.                                                            | About 12 aliases, plus one sentence each for: duplicate key, provider after its reader, wrong type, unmet need.               |
| CX-branches    | 6          | Runtime branches (if, ternary, `??`, `?.`, `&&`/`                                                                                                                                                                                                                                                                                            |                                                                                                                               | `, try): container 36, main 17, errors 12, total 65. Of these, 33 lines are `withStopTimeout`, 9 are serve-return validation and 2 try/catch blocks guard a getter that throws. | About 40 branches: remove stopTimeout, serve validation and the getter guards. |
| CX-concepts    | 5          | 14 exported symbols (6 index, 8 main). 6 methods, 3 context members, 4 run options, 3 error codes. 8 runtime TypeError messages and about 16 type-error sentences. README: 27 headings, 3 "Advanced" sections, 6 Terms.                                                                                                                      | 11 exports, 3 run options and about 9 type sentences. A README with no "Advanced" section on custom Startable or stopTimeout. |

## Findings

### CX-1, Major

- **Scope**: whole package. This is the smallest version that still covers the README.
- **Finding**: Two places carry most of the cost: diagnostics.ts and `withStopTimeout`. The README's core use cases fit in about half the code.
- **Evidence**: I wrote the sketch in /tmp, with full `value/class/factory/include/override/start`, `ContainerOf`, `own` and `signal`. It type-checked the README cases with 0 errors:
  - Hello, modules, declared needs.
  - The vendor-isolation child container.
  - Union include of two modules that provide the same key.
  - `own` with an async factory.
  - `@ts-expect-error` cases: duplicate key, provider after reader, wrong type for a class, duplicate include, wrong type for include, unknown override, unmet needs.

  At runtime the sketch rolled back newest first, disposed an alias once, reported `aborted` for a signal that was already aborted, and made concurrent dispose idempotent.

  Mechanism ledger:

  | Mechanism                                                                                                                                                                                           | Use case                                                                                                                                                        | Breaks if deleted                                                                                       | Cheaper alternative                                                                                                               |
  | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
  | Immutable `#with` Map copy                                                                                                                                                                          | `app.override()` per test on a shared `app`                                                                                                                     | Tests leak overrides into each other                                                                    | none, keep                                                                                                                        |
  | Per-provider deps copy (container.ts ~285)                                                                                                                                                          | Isolation, and in-place normalization by a class                                                                                                                | One class's write is seen by others                                                                     | none, keep (1 line)                                                                                                               |
  | `Disposals` seen-set                                                                                                                                                                                | Alias `factory("db", ({primaryDb}) => primaryDb)`, `own` then return                                                                                            | Double dispose                                                                                          | `AsyncDisposableStack` exists in Bun 1.4.4, Node 26 and Deno 2.9, but you would still dedupe and flatten `SuppressedError`. Keep. |
  | Internal `startAbort` + `forwardAbort`                                                                                                                                                              | "signal aborts when a later key fails", "never fires after start" (tests 247, 382)                                                                              | A factory's leftover background work is not aborted on rollback                                         | Pass the `start()` signal straight through (CX-6)                                                                                 |
  | `openContext` running guard                                                                                                                                                                         | `defer` after the factory returned would leak silently                                                                                                          | A late disposer is lost after dispose                                                                   | none, keep (10 lines)                                                                                                             |
  | `isAbort` shape test                                                                                                                                                                                | Child container from another copy; Node `AbortError`                                                                                                            | A clean stop reads as a failure                                                                         | none, keep                                                                                                                        |
  | `RunSourceOf`/`NeedsSentence` (main.ts)                                                                                                                                                             | `run(registryWithNeeds)`                                                                                                                                        | **Real hole**: my sketch without it accepted `run(new Registry().class("repo", Repo), …)` with 0 errors | Keep                                                                                                                              |
  | `withStopTimeout`                                                                                                                                                                                   | Forced exit with a log line                                                                                                                                     | Hung stop waits for SIGKILL                                                                             | CX-2                                                                                                                              |
  | Serve-return validation                                                                                                                                                                             | A server returned instead of a cleanup function                                                                                                                 | Nothing for TS users (CX-4)                                                                             | Delete                                                                                                                            |
  | diagnostics: `SingleKey`, `GenericRegistry`, the `NamedKey` index-signature family, `Conflicting`/`ConflictingRead`, `OptionsBag`/`NotProvidedOptional`, `AnyKey` + `NeedsOf` union-to-intersection | Union keys, `Registry<any,any>` helpers, `Record<string,X>` deps, `"fast"` vs `"slow"` readers, all-optional class deps, a union of modules with different keys | Those niche cases get a raw tsc error instead of a sentence                                             | Delete (CX-3)                                                                                                                     |

- **Fix**: Target about 250 lines of core plus about 100 lines of main. I estimated this from the char ratio (`guess` on the exact count). It keeps `PassedWhole`, `RunSourceOf`, `defer`, the running guard and the include-from-another-copy message.

### CX-2, Major

- **Scope**: main.ts `withStopTimeout`, the `stopTimeout` option, `TimeoutError`, README options table and Limits.
- **Finding**: This is a YAGNI feature. It is 33 lines, 18% of main.ts code, plus 5 tests and 2 README rows. The consumer never uses it (no `stopTimeout` in `examples/clean-architecture/src`). Orchestrators already enforce a stop deadline: k8s `terminationGracePeriodSeconds`, `docker stop -t`, systemd `TimeoutStopSec`. Interactive runs already have the second-signal exit.
- **Strongest counter-argument**: SIGKILL leaves no log line and exits 137, not 1. A hang during start is covered only by this option.
- **Fix**: [BREAKING] Remove `stopTimeout`. Migration: in the cleanup, `setTimeout(() => process.exit(1), 10_000).unref()`.

### CX-3, Major

- **Scope**: diagnostics.ts. `SingleKey` (lines ~28-36), `GenericRegistry`, `NamedKey`/`NamedKeys`/`NewNamedNeeds`, `Conflicting`/`ConflictingRead`/the `NeedsOf` clash branch, `OptionsBag`/`NotProvidedOptional`/`ClassTakesDeps` for any/iterable, `AnyKey` distribution for union includes.
- **Finding**: Each check guards a case that no README flow and no consumer file produces. Together they double type instantiations for little wall time.
- **Evidence**: I measured current vs sketch on the four shapes (instantiations / check time):
  - 60-step: 121,911 / 0.037 s vs 66,686 / 0.031 s.
  - 200-step: 1,060,191 / 0.505 s vs 547,446 / 0.452 s.
  - 200-key mixed: 324,386 / 0.201 s vs 217,845 / 0.181 s.
  - Module shape: 24,571 / 0.007 s vs 18,364 / 0.005 s.

  Only one real capability is lost. `include(prod ? a : b)` with _different_ keys becomes TS2345 in the sketch; the current version passes it. Modules that provide the same key still work (probed).

  One cosmetic regression: the sketch prints `Registry<Flat<Omit<{ db… }, never>>, …>` where the current one prints `Registry<{ db… }, …>`. Keep the conditional `NewNeeds` that forces evaluation.

- **Fix**: Delete those types, and their tests in types.test.ts. Type errors only, no runtime change. [BREAKING] A union include of modules with different keys no longer compiles. Migration: `.factory("cache", () => prod ? redisCache() : memoryCache())`.

### CX-4, Nit

- **Scope**: main.ts `callServe` non-function branch. README "Running a process" paragraph, exit-code table row, TypeError table row.
- **Finding**: The comment says this guards "a server returned as before". The package is `0.0.0`, so no earlier API ever shipped. TS already rejects the mistake.
- **Evidence**: The probe `run(ok, () => ({ close() {} }))` gives `TS2322 … not assignable to type 'void | Promise<void | ServeCleanup> | ServeCleanup'` on the current code.
- **Fix**: Delete the branch and its 3 README mentions. Plain-JS users then get `cleanup is not a function`, caught by `Promise.try(cleanup).catch(fail)`, so the exit code is still 1.

### CX-5, Major

- **Scope**: `override` key parameter (container.ts ~155-160).
- **Finding**: The `(string & {})` sentence trick gives a worse error than plain typing, and the code comment admits it pollutes completions.
- **Evidence**: For a typo `override("dbb", …)` the current code reports `parameter of type '"dbb was never provided: check the spelling"'`. Plain `K extends keyof Provides & string` reports `parameter of type '"db" | "logger"'`, which lists the valid keys.
- **Fix**: Use `K extends keyof Provides & string`. Type-only change. Update the README "Type errors" bullet.

### CX-6, Nit

- **Scope**: `buildContainer` `startAbort`, `forwardAbort`, `rollBack`'s `abort`. The `FactoryContext.signal` docs.
- **Finding**: Two caveats exist only to keep the signal contract: "aborts when any key fails" and "never after start". Factories run one at a time, so at failure time only the failing factory is running. Only detached background work benefits.
- **Strongest counter-argument**: Listeners left on a long-lived outer signal pin memory. The detached controller avoids that.
- **Fix**: [BREAKING] `context.signal` becomes the signal passed to `start()`, or one that never aborts. Migration: a factory that needs abort-on-rollback does `const ac = new AbortController(); defer(() => ac.abort())`. Saves about 15 lines and one README sentence.

### CX-7, Nit

- **Scope**: errors.ts `messageOf` try/catch and the `isAbort` try/catch.
- **Finding**: These are defensive code for a `message` or `name` getter that throws, which no real error does.
- **Fix**: `cause instanceof Error ? \`: ${cause.message}\` : ""`, and drop the try in `isAbort`. Removes 2 try blocks and 8 lines.

### CX-8, Nit

- **Scope**: `/main` exports `Startable`, `RunSource`, `ServeCleanup`.
- **Finding**: README text names these types only in the API table. Every export is a compatibility promise.
- **Fix**: [BREAKING] Stop exporting them. Migration: `Parameters<typeof run>[0]`.

## Top 3 improvements

1. CX-3: cut the niche diagnostics. About 70 type lines go, instantiations drop by up to half, and about 7 error sentences go.
2. CX-2: remove `stopTimeout`. That is 33 lines, 1 option, 5 tests and 2 README rows.
3. CX-5: plain `keyof` for `override`. The error names the valid keys and the false completion disappears.

## Keep

- `RunSourceOf`/`NeedsSentence`. Without it `run(registryWithNeeds)` type-checks (probed): a real safety hole.
- The `ReadsOnlyKnown`/`FactoryNeeds` guard and the plain-intersection accumulators (type-cost lessons).
- The immutable registry, the per-provider deps copy, the `Disposals` seen-set (alias dispose-once), rollback newest first, the flat `disposeErrors`, the running guard on `defer`/`own`, and `isAbort` matching by shape.
- `class()` with inferred needs. The consumer's modules are 100% `.class`. Also `PassedWhole` and the include-from-another-copy message.

I did not check any of the following: whether each cut type is individually responsible for its share of instantiations (I measured them only together), Deno/Node runtime of the sketch, the consumer's own typecheck against the sketch, or the error text under TS 5.5. Risk: CX-3 and CX-6 change behavior that existing types.test.ts and container.test.ts tests pin.
