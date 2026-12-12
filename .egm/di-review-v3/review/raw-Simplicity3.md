## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | What would make it 10                                                                                                                                   |
| -------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CX-loc         | 5          | 462 non-comment, non-blank source lines (container 305, errors 44, main 106, index 7) out of 589 total. My sketch at `/tmp/di-review3-Simplicity3/min.ts` covers the same README core: value/class/factory/include/override, abortable start with rollback, dispose with alias dedupe, `ContainerError`, `run`/`runMain`. It is **153 dense LOC**, about 210–230 once formatted [INFERENCE: no formatter was available in /tmp]. It passed a smoke run of 5 runtime scenarios. Bundled whole, run included, it is 3143 B min / 1358 B gzip. Today's `Registry` import alone is 3210 / 1377. | About 230 LOC: drop `FactoryContext`, the `shutdown` source, `signals` and `shutdownTimeout`, the defenses against hostile getters, and the linked list |
| CX-type-tricks | 7          | 15 conditional or mapped helpers. 10 are named (`PublicShape`, `SingleKey`, `NewKey`, `Entry`, `Flat`, `Missing`, `Mismatched`, `NeedsError`, `IncludeError`, `ContainerOf`). 5 are inline (the `class` param, the `include` param and return, the `override` key sentence, the `this` of `start`). About 11 earn their cost. The `override` sentence and the function branch of `ContainerOf` do not. `SingleKey` and the `class` sentence partly do.                                                                                                                                      | Keep the sentences only where tsc's own error is unreadable (`NewKey`, `include`). Let tsc speak elsewhere.                                             |
| CX-branches    | 5          | Counted by hand: start/build path ≈27 (`#collect` 3, build 6, `acquire` 3, `isAbort` 5, `openContext` 1, `track` 4, `disposerOf` 3). Dispose path ≈6. Run path ≈18 own, plus `isAbort`. The sketch has ≈10 / 5 / 9.                                                                                                                                                                                                                                                                                                                                                                         | Remove `own`/`defer`, `isCleanStop`, the `shutdown` thunk, and the try/catch around getters                                                             |
| CX-concepts    | 5          | About 30 concepts in the public model: Registry, module/needs, host, 5 verbs, key, the single-literal rule, Container, get, inject, dispose, owned/borrowed, `FactoryContext{signal,defer,own}`, public shape, `ContainerOf` (2 forms), `ContainerError` (6 reasons, suppressed, cause), the order rule, run, runMain, `RunSource`/shutdown, Serve, the stop-serving function, onError, signals, shutdownTimeout, the exit-code rules, the clean-stop rule. About 18 are needed.                                                                                                            | Factory gets `(deps, signal)`. One options type `{signal?, onError?}` on both runners. No source union.                                                 |

## Findings

### CX-1, Major

- Scope: `packages/di/src/container.ts#L3-L14`, `#L271-L297` (`openContext`), `#L300-L330` (`Disposals.defer`/`track`), README `#L159-L181`, `#L233-L241`
- Finding: `FactoryContext` gives three capabilities (`signal`, `defer`, `own`), plus a "valid only while running" guard. `own` and `defer` repeat the platform's `AsyncDisposableStack` (`use` / `defer` / `move`) and the library's own rule that a returned value is owned. They cost a concept, a public type, about 35 LOC, a TypeError path and 11 tests.
- Evidence: `assertRunning … throw new TypeError("defer() and own() of … work only while its factory runs")`. `typeof AsyncDisposableStack` is `function` on Bun 1.4.4 and Node 26. I did not check Node 24.0 [INFERENCE: V8 13.6 ships it]. The sketch's factory, `await using stack = new AsyncDisposableStack(); const db = stack.use(new Db(deps)); …; stack.move(); return db;`, rolled back correctly in the smoke run. The consumer uses only `own` + `signal` (`examples/clean-architecture/src/bootstrap/modules/db.ts#L13-L16`).
- Fix `[BREAKING]`: `factory<K, V>(key, make: (deps: N & P, signal: AbortSignal) => V)`. Delete `FactoryContext`, `openContext` and `Disposals.defer`. A helper that must outlive the factory becomes its own key. Strongest counter: `own(x)` is one line where the stack pattern is three. But the stack pattern is standard JS and removes a whole concept. Tests to rewrite: `container.test.ts#L169-L348` (the 11 "factory context" tests become 3: signal, rollback via stack, alias dedupe).

### CX-2, Major

- Scope: `packages/di/src/main.ts#L5-L6`, `#L37-L41`, `#L57-L68`, README `#L190-L203`
- Finding: The `(shutdown) => registry` source form adds a union type, a thunk, a second stop channel next to `signal`, and the error-vs-no-error rules for `shutdown`. The consumer does not use it (`examples/clean-architecture/src/main.ts#L8`). A user-owned `AbortController` passed as `signal` does the same job.
- Evidence: `export type RunSource<P> = Registry<{}, P> | ((shutdown: (error?: unknown) => void) => Registry<{}, P>)`. In the sketch, `ac.abort(new Error("queue died"))` resolved code 1 and a plain stop resolved code 0. I had to exclude `AbortError` reasons (`signal.reason.name !== "AbortError"`), because the default `abort()` reason is a DOMException that is `instanceof Error`.
- Fix `[BREAKING]`: `run(registry, serve, { signal?, onError? })` and `runMain(registry, serve, { signal?, onError? })`. A provider that must end the process receives the controller as a key (`.value("stop", stop)`). An abort reason that is an `Error` other than `AbortError` exits 1. Delete `RunSource` and `startContainer`. Tests change: `main.test.ts#L369-L423` (the 3 shutdown tests) move to `signal` with a reason.

### CX-3, Major

- Scope: `packages/di/src/main.ts#L103-L108`, `#L116-L128`
- Finding: `signals` and `shutdownTimeout` are speculative options, and the consumer uses neither. Orchestrators (k8s grace period, `docker stop`, systemd `TimeoutStopSec`) already enforce a deadline. A second signal already exits 1.
- Evidence: `if (shutdownTimeout !== undefined) setTimeout(() => process.exit(1), shutdownTimeout);`, and the comment `` `string`, not `NodeJS.Signals` `` exists only for this option.
- Fix `[BREAKING]`: hard-code `SIGTERM`/`SIGINT` and delete both options. Anyone who needs other behavior calls `run` with their own handlers. That is why `run` exists. Tests change: `main.test.ts#L88-L96` and `#L125-L129`, plus the `custom-signal` fixture scenario.

### CX-4, Major

- Scope: `packages/di/src/main.ts#L86-L93` vs `packages/di/src/errors.ts#L43-L49`
- Finding: `isCleanStop` repeats the `ContainerError` branch of `isAbort`. Start only rejects with `reason: "aborted"` when its signal is aborted, so `isAbort(error, signal)` gives the same answer.
- Evidence: `error instanceof ContainerError && error.reason === "aborted" && !error.suppressed.length` appears in both files.
- Fix: in `startContainer`, use `if (!isAbort(error, signal)) fail(error)` and delete `isCleanStop` (8 lines). No test changes.

### CX-5, Major

- Scope: `packages/di/src/container.ts#L155-L163`
- Finding: The `override` key sentence (`(string & {})` plus `` `${K} was never provided` ``) gives no information that tsc's native error lacks. It also adds junk to completions, which the code itself admits.
- Evidence: native error, measured: `Argument of type '"dbb"' is not assignable to parameter of type '"db"'`. Current error: `… to parameter of type '"dbb was never provided"'`. Code comment: `// Completions also offer "<typed> was never provided": the price of the sentence error.`
- Fix: `override<K extends keyof P & string>(key: K, value: PublicShape<P[K]>)`. Update the matching type tests in `types.test.ts`.

### CX-6, Nit

- Scope: `packages/di/src/container.ts#L113-L124` (`class` param), `#L53-L75`
- Finding: For `class`, tsc's native constructor-parameter error is as clear as the sentence, and clearer on a type mismatch: it names both types. The sentence machinery (`Missing`, `Mismatched`, `NeedsError`) still earns its cost for `include`, where tsc's native output is a 15-line dump of method signatures (measured in `/tmp/di-review3-Simplicity3/inc.ts`).
- Evidence: native: `Types of property 'db' are incompatible. Type 'Db' is not assignable to type 'string'.` Sentence: `"db has the wrong type for repo"`, which does not say which type.
- Fix: optional. Keep `NeedsError` for `include` only, and type `class` as `cls: new (deps: N & P) => I`. That removes the `C extends … infer D` conditional.

### CX-7, Nit

- Scope: `packages/di/src/errors.ts#L32-L40`, `#L50-L53`; tests `container.test.ts#L560`, `#L582`
- Finding: Two try/catch blocks and one test guard against `Error` objects whose `message` or `name` getter throws, and another test pins disposer lookup at start time. This is defensive code for states that practically never occur.
- Evidence: `// A \`message\` getter that throws must not turn a start failure into a raw TypeError.`
- Fix: `cause instanceof Error ? \`: ${cause.message}\` : ""`. Reduce `isAbort`to one expression:`signal.aborted && (cause === signal.reason || cause?.name === "AbortError" || (cause instanceof ContainerError && cause.reason === "aborted" && !cause.suppressed.length))`. Delete the two tests.

### CX-8, Nit

- Scope: `packages/di/src/container.ts#L33-L35`, `#L185-L199`; test `container.test.ts#L131`
- Finding: The linked list plus reverse walk supports chains of 100k keys. Typed use cannot reach that: the README already says "hundreds of keys slow type-checking".
- Evidence: README Limits: `Very long chains slow type-checking: split a registry with hundreds of keys into modules.`
- Fix: `readonly #steps: readonly Step[]`, and `next.#steps = [...this.#steps, step]` with a `shortcut:` comment. Delete `Link`. Shrink the 100k test to about 1k or delete it.

### CX-9, Nit

- Scope: `packages/di/src/container.ts#L300-L338`
- Finding: Once CX-1 lands, `Disposals` (array of disposers, identity `Set`, `owned` flag, a primitive special case, `disposerOf`) collapses to a `Map<object, key>` in insertion order. The disposer is read at dispose time.
- Evidence: in the sketch, the class is 17 lines vs about 40 today. The alias dedupe check `c.get("repo").deps.db === c.get("db")` and the single dispose both passed.
- Fix: as described. Tests: `#L432-L453` keep passing. `#L582` goes (see CX-7).

### CX-10, Nit

- Scope: `packages/di/src/container.ts#L85-L89`, README `#L120`
- Finding: `ContainerOf` also accepts a function and recurses on its return type. The consumer writes `ContainerOf<ReturnType<…>>` anyway (`examples/clean-architecture/src/bootstrap/container.ts#L18-L19`).
- Evidence: `R extends (...args: never[]) => infer B ? ContainerOf<B> : …`
- Fix `[BREAKING, types only]`: `ContainerOf<R> = R extends Registry<{}, infer P> ? Container<Flat<P>> : never`.

### CX-11, Nit

- Scope: `packages/di/src/container.ts#L38-L48`
- Finding: `SingleKey` spends 9 lines on two rules. Rejecting `string` matters. Rejecting a union key is edge soundness.
- Evidence: `{} extends Record<K, 0> ? … : K extends unknown ? [A] extends [K] ? K : …`
- Fix: `string extends K ? "a key must be a string literal" : K` inside `NewKey`. If union rejection is dropped, delete its type test.

### CX-12, Nit

- Scope: `packages/di/src/main.ts#L82`, `packages/di/src/index.ts#L2`
- Finding: `error ?? new Error("serve threw undefined")` special-cases one input. Separately, `Container` is exported as a value even though its constructor is `@internal`, which adds a public concept: users can call `new Container`.
- Evidence: `/** @internal Created by \`Registry.start()\`. */ constructor(…)`
- Fix: drop the `??`. Change the export to `export { type Container }` `[BREAKING]` (it is still usable in type positions).

## Top 3 improvements

1. CX-1, replace `FactoryContext` with `(deps, signal)` plus `AsyncDisposableStack`: about −60 LOC, −3 concepts, −1 public type. CX-branches start path goes from about 27 to about 18.
2. CX-2/3/4, one options type `{signal?, onError?}` for both runners, with no `shutdown` source, no `signals`, no `shutdownTimeout`, no `isCleanStop`: about −35 LOC, −4 concepts. Run-path branches go from about 18 to about 9.
3. CX-5/10/11, let tsc speak for `override`, `ContainerOf` and `SingleKey`: −3 type tricks (15 → 12, all earning), clean completions.

## Keep

- Sentence errors for duplicate keys (`NewKey`) and for `include`. I measured tsc's native `include` error as an unreadable dump of method signatures.
- The wiring rule: a class's deps property names are the keys (`.class("repo", Repo)`), with an immutable registry and no tokens or decorators.
- Ordered, abortable start with reverse-order rollback, `suppressed` dispose failures, and identity dedupe so aliases and child containers dispose once.

I did not run the repo's test suite against the sketch, and I did not test the sketch's types for the `start`-on-module error: accessing the property is not enough to trigger it, a call is. Risk: CX-1 and CX-2 assume `AsyncDisposableStack` exists on Node 24.0. I verified it only on Node 26 and Bun 1.4.4.
