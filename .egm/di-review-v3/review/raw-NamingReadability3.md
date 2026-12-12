## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                               | What would make it 10                                                                |
| ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| NR-public-names   | 8          | 32 of 37 public names (86%) are guessable. Misses: `Registry.needs` (it makes a "module"), `ContainerError.reason` (clashes with `AbortSignal.reason`), `RunSource` ("source" of what?). Half misses: `inject` (in Angular and Vue, `inject(key)` returns one value), `own` (TC39 calls this `use`), `run` (too generic), `shutdown` (the rest of the API says "stop").                                                                 | `Registry.module`, `error.code`, one word for "stop", `RegistryOrBuilder`            |
| NR-internal-names | 7          | 36 of 47 (77%). Misses: `acquire`, `track(…, owned)`, `#then`, `Step.replace`, `serveOnce`, `stopped` (an AbortSignal named like a boolean), `registry` (a function, not a registry), the type params `H`/`W`/`N2`/`P2`. Half misses: `awaits`, `Flat`, `NeedsError`, `Disposals`, `#open`, `build()` (it is the whole start), `starting`.                                                                                              | Verb-noun names for what each thing does, no boolean flag arguments, a tagged `Step` |
| NR-readability    | 7          | Longest functions: `build` 32 LOC (`container.ts#L205-236`) and `run` 31 LOC (`main.ts#L26-56`). Max block nesting is 3 (`build`: try > for > if). Max type-conditional depth is 3 (`SingleKey`). The `[X] extends [never] ? … : X` idiom appears 6 times. The build path makes 7 hops (start → #collect → build → acquire → openContext → track/defer → disposerOf). Abort is checked in 3 places, and there is one boxed-tuple trick. | `build` ≤20 LOC at depth 2, one `FirstError` helper, no box                          |
| NR-consistency    | 6          | README word counts: stop 29+8+7, shutdown 14+5, abort(ed/s) 17, all for one concept. "Own" vs "adopts" (README L239) vs `track`. Things are called "part", "dep", "component" and "provider" (README L3/L186/L295, main.test.ts L118/L376). Tests use stale reason names: "fail with disposed", "build error", "forRoot".                                                                                                               | One word per concept, all listed in README Terms                                     |

## Findings

### NR-1, Major

- Scope: `packages/di/src/errors.ts#L1-12`, `packages/di/src/container.ts#L219`, `packages/di/src/errors.ts#L45-48`
- Finding: `ContainerError.reason` is a string code, but `AbortSignal.reason`, used in the same lines, is the abort cause. A reader has to work out which "reason" each line means.
- Evidence: `throw new ContainerError("aborted", key, starting.signal.reason);` and in `isAbort`: `if (cause === signal.reason) …` then `return cause.reason === "aborted"`.
- Fix: [BREAKING] rename `reason` to `code` and `ContainerErrorReason` to `ContainerErrorCode`. `error.code` is the Node convention, and it frees "reason" to mean only the abort cause.

### NR-2, Major

- Scope: `packages/di/src/container.ts#L104-107`, `README.md#L37`
- Finding: The README, the JSDoc and the compile-time errors all call this concept a "module" (`provide db before this module`, `a module cannot start`), but its factory is named `needs`. `needs` reads like a predicate, and with no needs it becomes the odd `Registry.needs<{}>()`.
- Evidence: README: "A **module** is a registry made with `Registry.needs<N>()`"; mailModule: `Registry.needs<{}>().value(…)`.
- Fix: [BREAKING]
  ```ts
  static module<Needs extends object = {}>(): Registry<Needs>
  export const usersModule = Registry.module<{ db: Database }>().class("users", UserRepo);
  ```

### NR-3, Major

- Scope: `packages/di/src/main.ts#L5-6,L14-16,L31-42,L87,L103-106`, `README.md#L186-216`
- Finding: Ending a run has three names: shutdown (`shutdown(error)`, `shutdownTimeout`), stop (`stopServing`, `isCleanStop`, the "Stops the run" docs) and abort (`signal`, reason `aborted`). A newcomer can't tell whether `shutdown()` and aborting `signal` do different things. They do the same thing.
- Evidence: README word counts: stop/stops/stopped 44, shutdown/shutdownTimeout 19, abort* 17. The tests add a fourth word: "tears down" (`main.test.ts#L118`).
- Fix: [BREAKING] use "stop" for the run (`(stop) => registry`, `stop(error?)`, `stopTimeout`). Keep "abort" only for the `AbortSignal` and the start-time `aborted` code.

### NR-4, Major

- Scope: `packages/di/src/container.ts#L70-82,L122-133,L145-153`
- Finding: The "sentence error or pass" check is written out 6 times, and twice inline in a parameter position (`class`, `include`). These are the hardest lines in the package to read. A template literal with `never` in it is itself `never`, so one helper is enough.
- Evidence: `grep -c 'extends \[never\]' container.ts` → 6. `class` puts a 2-level conditional inside a parameter type.
- Fix (non-breaking; rerun `types.test.ts` to confirm the diagnostics don't change):
  ```ts
  // The first error that is not never; tsc prints it as the expected parameter type.
  type FirstError<A, B> = [A] extends [never] ? B : A;
  type NeedsError<Has, Wants, Who extends string> = FirstError<
    `provide ${Missing<Has, Wants>} before ${Who}`,
    `${Mismatched<Has, Wants>} has the wrong type for ${Who}`
  >;
  type IncludeError<Has, Needs, Provides> = FirstError<
    NeedsError<Has, Needs, "this module">,
    `${keyof Provides & keyof Has & string} is already provided`
  >;
  // class(): cls: C extends new (deps: infer D) => unknown ? FirstError<NeedsError<N & P, D, K>, C> : never
  ```

### NR-5, Major

- Scope: `packages/di/src/container.ts#L205-269`
- Finding: `acquire` builds one key, but the name suggests taking a lock. It returns a one-element box (`readonly [unknown]`) only so that `async` won't adopt a thenable instance. The caller then has to unpack it with `[deps[key]] = await acquire(5 args)`. `build` is also the longest function, because the abort forwarding is written inline.
- Evidence: `): Promise<readonly [unknown]> {` … `// Boxed: an async function would await a class instance that has a then method` … `return [value];`
- Fix: have the function write `deps[key]` itself and return `void`. That removes the box and its comment. Extract the abort forwarding. `build` drops to about 20 LOC at nesting 2:
  ```ts
  for (const [key, provider] of providers) {
    throwIfAborted(starting.signal, key);
    await buildKey(key, provider, deps, starting.signal, disposals); // sets deps[key]
  }
  throwIfAborted(starting.signal, undefined);
  // …finally { stopForwarding(); }   // const stopForwarding = forwardAbort(outer, starting)
  ```

### NR-6, Major

- Scope: `packages/di/src/container.ts#L299-311,L260,L292`
- Finding: `track(key, value, owned)` takes a boolean flag argument and does two jobs: it marks the value as seen (for dedupe), and when `owned` it also registers the value's disposer. The name says neither job.
- Evidence: `disposals.track(key, value, provider.owned)` and `disposals.track(key, value, true)`. With `owned: false` the call only adds the value to `#seen`.
- Fix: split it into `markSeen(value): boolean` and `adopt(key, value)`. Call sites become `provider.owned ? disposals.adopt(key, value) : disposals.markSeen(value)`. Renaming `Disposals` to `DisposalStack` matches the TC39 vocabulary.

### NR-7, Nit

- Scope: `packages/di/src/container.ts#L30-32,L162,L182,L185-202`
- Finding: Each `Step` variant is identified by a structural test (`"module" in step`) plus a `replace` boolean. `#then` sounds like a Promise method.
- Evidence: `return this.#then({ key, provider, replace: true });`; `if ("module" in step) … else if (step.replace && …) … else if (!step.replace && …)`.
- Fix: use a tagged union `{ kind: "provide" | "override"; key; provider } | { kind: "include"; module }`, `switch (step.kind)` in `#collect`, rename `#then` to `#append`, and rename `#open` to `#liveDeps`.

### NR-8, Nit

- Scope: `packages/di/src/container.ts#L91`
- Finding: The comment says "The error types below replace a parameter's type with a sentence", but those types are above it (L37-82). Below it is `Registry`.
- Evidence: L91 comment; `NewKey`/`NeedsError`/`IncludeError` are at L46-82.
- Fix: move it to L36, or merge it into the `FirstError` comment from NR-4.

### NR-9, Nit

- Scope: `packages/di/src/main.ts#L5-6,L32,L64-65,L74`
- Finding: Four names in `main.ts` mislead. `RunSource` doesn't say "registry". `stopped` is an `AbortSignal` named like a boolean. `registry` is a function called once. `serveOnce` suggests an only-once guard, but it means "call serve and catch".
- Evidence: `const stopped = signal ? AbortSignal.any(...)`; `const registry = () => typeof source === "function" ? source(shutdown) : source;`
- Fix: [BREAKING for the type name] rename `RunSource` to `RegistryOrBuilder`, `stopped` to `stopSignal`, `serveOnce` to `callServe`, and inline the `registry` function: `Promise.try(() => (typeof source === "function" ? source(stop) : source).start({ signal }))`.

### NR-10, Nit

- Scope: `packages/di/src/main.ts#L87-93`, `packages/di/src/errors.ts#L46-48`
- Finding: One predicate, "a ContainerError that aborted cleanly", is written twice under two names.
- Evidence: `isCleanStop`: `error instanceof ContainerError && error.reason === "aborted" && !error.suppressed.length`; `isAbort`: `cause instanceof ContainerError … cause.reason === "aborted" && !cause.suppressed.length`.
- Fix: add one internal `isCleanAbort(error)` in errors.ts and use it in both places.

### NR-11, Nit

- Scope: `README.md#L3,L186,L239,L295`, `packages/di/src/container.test.ts#L501,L620,L633,L850`, `packages/di/src/main.test.ts#L111,L118`
- Finding: The README and tests use words that are not in README Terms or the API. "Parts", "component" and "graph" mean provider/key. "Adopts" means `own`, and TC39 `DisposableStack.adopt` means something else. Test titles use stale error names: "fail with disposed", "build error", "rejects missing", plus NestJS's "forRoot".
- Evidence: README L239: "A factory that returns an object it was given … adopts nothing".
- Fix: use "key" or "provider", "owns", and the exact code names (`alreadyDisposed`, `buildFailed`) in docs and test titles. Replace "forRoot style" with "module options".

### NR-12, Nit

- Scope: `packages/di/src/main.ts#L26-30`
- Finding: `run` resolves only 0 or 1, but its type says `number`, so callers need the JSDoc to learn the contract.
- Evidence: `): Promise<number> {` with `let code = 0` and `code = 1` as the only assignments.
- Fix: return `Promise<0 | 1>`; the type then documents the contract.

## Top 3 improvements

1. Rename `reason` to `code`, `needs` to `module`, and shutdown/abort to "stop" (NR-1/2/3): public names go from about 86% to 95% guessable, and consistency from 6 to 8.
2. Add the `FirstError` helper (NR-4): type-level conditionals go from 6 to 1, and the parameter types of `class` and `include` read in one line. Readability +1.
3. In `buildKey`, write `deps[key]`, extract `forwardAbort`, and split `track` (NR-5/6): `build` goes from 32 to about 20 LOC at nesting 2, the box trick disappears, and there are no flag arguments left. Internal names reach about 85%.

## Keep

- The compile-time errors are written as sentences (`provide db before repo`, `db is already provided`): they are the best part of the developer experience here.
- `FactoryContext = { signal, defer, own }`: three small members, and `defer` matches TC39 `DisposableStack.defer`.
- The README Terms section and owned/borrowed table: keep them as the one glossary and point every rename at it.

I measured LOC and nesting by hand from the grep line boundaries, without a tool. I did not type-check the `FirstError` rewrite: it relies on `${never}` reducing to `never` inside a template literal, so run `types.test.ts` before adopting it. I did not read `test/node-smoke.mjs` or `dist/`.
