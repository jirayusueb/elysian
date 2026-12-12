# @elysian/di round 9: complexity (CX) review

I measured everything below against the real `src` with tsc 7.0.2 (`--extendedDiagnostics` check time) and `bun test`. I worked in `/tmp/di-review9-Simplicity9/`, which I have deleted.

## Scorecard

| Metric         | Score | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                           | What would make it 10                                                                                       |
| -------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| CX-loc         | 6     | 595 lines of code, not counting comments or blank lines: `container.ts` 402 (164 at type level, 238 at runtime), `main.ts` 146, `errors.ts` 40, `index.ts` 7. Tests are 2,075 lines. My prototype, which drops the edge-case type checks and moves `stopTimeout` into `run`, has 488 lines (−18%). All 100 runtime tests pass on it.                                                | About 520 lines: apply CX-1, CX-2 and CX-3 and keep the soundness checks.                                   |
| CX-type-tricks | 5     | 48 conditional types, 36 `[X] extends […]` wrappers, 10 `infer`, 10 template-literal error types, 14 mapped types (5 of them rename keys with `as`), 26 internal type aliases. A 200-step chain of factories that each add a need takes 1.43M instantiations and 1.04 s of check time. A 200-step class chain takes 0.85 s.                                                         | CX-1 halves the check time with no change in meaning. CX-3 removes 3 aliases.                               |
| CX-branches    | 7     | 57 runtime branch points (`if`, `?:`, `&&`/`??`/`?.`, `catch`, `.catch`): `container.ts` 29, `main.ts` 18, `errors.ts` 10.                                                                                                                                                                                                                                                          | CX-2 removes the two wrapper functions. CX-7 and CX-9 remove defensive branches.                            |
| CX-concepts    | 6     | 14 public exports, 6 `Registry` methods, 3 `FactoryContext` members, 3 error codes, 4 run options, 13 README terms and 11 documented type-error bullets. The consumer example uses `value`, `class`, `factory` (with `own` and `signal`), `include`, `override`, `start`, `ContainerOf` and `runMain`. It never uses `defer`, `run`, `(stop) =>`, `stopTimeout` or the error codes. | Remove `ServeCleanup`, the function form of `ContainerOf`, and the options-bag rule and its README bullets. |

## Findings

### CX-1, Major: the `Unmet` key-renaming mapped type costs about 40% of check time

- **Scope:** `type Unmet` in `container.ts`. It runs on every `class`, `factory` and `include` step.
- **Finding:** the cost comes from the mapped type with an `as` clause, not from its index-signature filters. Removing only the filters did not change anything: 1,428,596 instantiations and 1.047 s, against 1,429,002 and 1.04 s. A plain `Omit` is much faster, but it loses `db` when the deps type is `Record<string, unknown> & { db: Db }`. I reproduced that loss: a `@ts-expect-error` went unused. No current test covers that case.
- **Evidence:** I tried a hybrid that uses the slow path only when the deps type has an index signature:

  ```ts
  type Unmet<Has, Wants> = string extends keyof Wants
    ? UnmetIndexed<Has, Wants>
    : number extends keyof Wants
      ? UnmetIndexed<Has, Wants>
      : Flat<Omit<Wants, keyof Has>>; // UnmetIndexed = today's Unmet body
  ```

  | Chain                              | Today                           | Hybrid           |
  | ---------------------------------- | ------------------------------- | ---------------- |
  | 60-step need-adding factory chain  | 164,662 instantiations, 0.061 s | 117,768, 0.045 s |
  | 200-step need-adding factory chain | 1.43M, 1.04 s                   | 0.94M, 0.60 s    |
  | 200-step class chain               | 1.53M, 0.85 s                   | 1.12M, 0.44 s    |

  `types.test.ts` gives 0 errors with the hybrid, and the index-signature edge case still reports its error.

- **Fix:** adopt the hybrid. It adds 2 lines, changes nothing in the public API, and doubles the headroom before TS2589. Also update the README's "Limits" number. The README says 200 keys check in about 0.6 s, but its workload is mixed value and factory keys. I did not re-measure that exact workload.

### CX-2, Major: `stopTimeout` lives in `runMain`, so 3 helpers exist only to see stops inside `run`

- **Scope:** `main.ts`: `armStopTimeout`, `watchSource`, `watchServe` and the timer state in `runMain`.
- **Finding:** `runMain` cannot see `run`'s internal stop, so it wraps the source and `serve` to arm the timer. The timeout has nothing to do with the process, so it belongs in `run`. `run` can race its lifecycle against a timer that starts at the first abort, report `stop took longer than stopTimeout (N ms)` through `fail`, and resolve 1. `runMain` then exits as it does today.
- **Evidence:** I wrote this version as a prototype. `main.ts` went from 146 to 117 lines of code. All 29 tests in `main.test.ts` pass, including the three `stopTimeout` scenarios that spawn a process: a hung cleanup, `stop(error)` followed by a hung cleanup, and `stop(error)` during a hung start.
- **Fix:** add `stopTimeout` to `RunOptions`, delete the 3 wrapper helpers, and make `RunMainOptions` `Omit<RunOptions, "signal"> & { stopSignals }`. This is additive, not breaking. It also lets tests check the timeout with `run`, without spawning a process.

### CX-3, Major [REVERSES DECISION]: the options-bag check's reason ("secrets included") does not hold

- **Scope:** `OptionsBag`, `NotProvidedOptional`, the options-bag branch in `ClassError`, and 2 README bullets.
- **Finding:** every class receives the whole deps object, not only the keys it declares.
- **Evidence:** I ran `class Repo { constructor(readonly deps: { db: number }) {} }` after `.value("apiSecret", "s3cr3t")`. `Object.keys(c.repo.deps)` gave `["apiSecret","db","repo"]` and `deps.apiSecret` gave `"s3cr3t"`. So a class with all-optional deps sees nothing that a normal class does not already see.
- **Measured cost:** about 20 lines of type code, 2 README bullets and 4 type tests. The check also blocks a valid pattern: an optional dependency that no provider supplies.
- **Fix:** delete the check. If the real worry is a constructor that spreads or serializes its argument, state that instead; it is a documentation point, not a type rule. [BREAKING]: it only removes an error.

### CX-4, Nit: awaiting `dispose()` from inside a disposer hangs forever

- **Scope:** `disposeOnce`, which uses `Promise.resolve().then(...)`.
- **Evidence:** I wrote a `defer(async () => { await c[Symbol.asyncDispose](); })`. The outer dispose had not settled after 1 s. A 1-line `disposed ??= disposals.disposeAll().then(...)` settles. With it, 70 of 71 container tests pass; the one that fails only checks that the inner and outer calls get the same promise.
- **Fix:** use the 1-line version, drop that test, and drop the comment that explains the hazard.

### CX-5, Nit: the function form of `ContainerOf` is unused

- **Scope:** the `R extends (...args) => infer B` branch.
- **Finding:** the consumer already writes `ContainerOf<ReturnType<typeof createRegistry>>`. `ReturnType` is the standard way to do this and readers already know it.
- **Fix:** delete the branch and the README text about it. [BREAKING]

### CX-6, Nit: `ServeCleanup` is an exported name for `() => unknown`

- **Finding:** one more concept and one more README table row, but it adds no type safety.
- **Fix:** inline it in `Serve`. [BREAKING], types only.

### CX-7, Nit: defensive `try`/`catch` around a throwing `message` or `name` getter

- **Scope:** `messageOf` and `isAbort` in `errors.ts`.
- **Finding:** these are 2 `catch` branches for errors that are Proxies or have hostile getters.
- **Fix:** keep them only if a real caller produces such errors. Otherwise read `.message` and `.name` directly. That removes 8 lines and 1 test.

### CX-8, Nit: the null-prototype container makes `String(container)` throw

- **Finding:** this is listed as a limit in the README. The types already make inherited members like `toString` unreachable as keys, so the null prototype buys nothing visible.
- **Fix:** use `{}` as the prototype. One footgun and one README limit go away.

## Smallest version that covers the README

**What I measured: 488 lines of code against 595 today.** It keeps every runtime behaviour (all 100 tests pass) and these type checks:

- duplicate key, read-before-provided and the reserved `then` key
- wrong type, for factories and `include`
- needs inferred from class and factory deps
- the positional-class sentence
- missing keys at `start`, one sentence per key
- the public shape of `override` fakes

It checks in 0.56 s on the 200-step factory chain and 0.41 s on the 200-step class chain.

It loses 14 type tests: string, union and template keys; the options bag; `any` deps (`Map`); unions of modules; conflicting literal reads; and 2 false positives on index-signature needs. Most of these are edge cases. Two of them are real soundness holes: conflicting literal reads, and an included union of modules. In both, a start compiles with needs missing.

**What I recommend instead:** apply CX-1 to CX-6 and keep the conflicting-read check, the union-of-modules support, `NamedKeys` and `SingleKey`. That comes to about 540 lines (estimated) with the same speedup as the minimal version.

## Top 3 improvements

1. **CX-1:** the hybrid `Unmet`. It makes type checks 1.7 to 1.9× faster with no change in meaning.
2. **CX-2:** move `stopTimeout` into `run`. It saves 29 lines and removes 3 wrapper helpers; all tests pass.
3. **CX-3:** delete the options-bag rule. Its reason does not hold at runtime.

## Keep

- The plain-intersection Needs and Provides. My prototypes confirmed again that per-step flattening is the TS2589 trap.
- The conflicting-read check added in v9. It costs about 6% of check time (1.43M → 1.31M instantiations, 1.04 s → 0.975 s without it). Without it, a registry with literal-type clashes starts with zero needs.
- The guard on `PassedWhole` that returns early when nothing is unmet. My first prototype removed it, and the 200-step class chain went from 0.85 s to 4.68 s.
- The runtime core (`Disposals`, rollback, `own`/`defer`, the guard on both the `this` and `options` parameters of `start`): every piece maps to a README use case.

I did not re-measure the README's "200 mixed keys in about 0.6 s" workload or run the Deno and Node smoke tests. One risk remains with CX-1: deps typed as an index signature intersected with named keys still take the slow path.
