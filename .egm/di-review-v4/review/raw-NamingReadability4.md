## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | What would make it 10                                                                                                                 |
| ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| NR-public-names   | 7          | I counted 39 public names: 7 classes, functions and types, 9 registry/container methods, 3 context members, 3 error fields, 6 codes, 6 run option fields and types, and the `/main` subpath. About 32 of the 39 (82%) are guessable. **Misses:** `container.inject` (Vue/Angular read it as "get a dep"), `ContainerError.suppressed` (inverted TC39 meaning), `RunSource` (vague), `run` and the `@elysian/di/main` subpath (too generic, and they don't say "process lifecycle"), the unnamed `serve` return value, and `missingKey` used for an override of a key that was never provided. **Borderline:** `FactoryContext.signal` (only live during start). | Every name maps to one idea a newcomer already knows, with no clash with the TC39 vocabulary and no concept left unnamed.             |
| NR-internal-names | 6          | `FirstError` misnames its fallback. `Disposals.adopt` is the public `own` and TC39's `use`. Three vocabularies describe one relation: `N/P`, `Has/Wants` and `N2/P2`. `starting` is a gerund naming an `AbortController`. `#disposed` holds a Promise. `C` means "class" in one place and "return cast" in another.                                                                                                                                                                                                                                                                                                                                             | One word per concept, shared by the public API, the internals and TC39.                                                               |
| NR-readability    | 7          | **Longest functions:** `run` at 33 lines (`main.ts#L26-58`), `buildKey` 28 (`container.ts#L249-276`), `openContext` 26, `build` 24, `runMain` 22. **Max runtime nesting:** 3 (`Disposals.defer`, L328-334: push → async arrow → try/catch). **Max type-level nesting:** 3 (`SingleKey`, L40-47). **Type-trick comments:** 10 exist (L16, 34-35, 37, 39, 52, 54, 63, 72, 93, 153). 4 tricky spots have none: the `start` `this:` type (L166-169), the `ContainerOf` recursion (L83-87), the `include` return type (L144) and the `#append<C>` cast return (L181-185).                                                                                            | Every function under 25 lines, each type trick named by a helper or a one-line comment, and no readonly field mutated through a cast. |
| NR-consistency    | 6          | **The start phase has 3 verbs:** start, "setup" (README L140, L268; `container.ts#L130`) and build. **The thing a key holds has 5 nouns:** "part" (README L3 ×2, test helper used 41×), "component" (`main.test.ts` ×6, fixture ×2), "graph" (×1), "resource", "provider". "deps record" (3×) and "deps object" (5×) are used for the same thing. "Stop-serving function" appears 14× in tests and 0× in the README, which says "the function `serve` returned" instead.                                                                                                                                                                                        | One glossary in the README Terms, used word for word by the code, error messages and test names.                                      |

## Findings

### NR-1, Major

- Scope: `packages/di/src/errors.ts#L16-17`, `packages/di/src/container.ts#L242`, `packages/di/src/container.ts#L396`
- Finding: `suppressed` borrows TC39's word with the opposite meaning. TC39 `SuppressedError.suppressed` is one value: the _earlier_ error that a newer one replaced. Here it is an array of _later_ dispose failures. The field is also declared `readonly` but is filled through a cast in two places.
- Evidence: `readonly suppressed: readonly ContainerError[] = [];` next to `(failure.suppressed as ContainerError[]).push(...)` and `(first.suppressed as ContainerError[]).push(...rest)`.
- Fix: `[BREAKING]` Rename the field to `disposeErrors` (or `laterFailures`) and set it once, without casts:
  ```ts
  class ContainerError extends Error {
    readonly disposeErrors: readonly ContainerError[];
    constructor(code, key, cause?, disposeErrors: readonly ContainerError[] = []) { … }
  }
  ```
  Rollback and `dispose()` then build a new error, or one internal `withDisposeErrors(error, list)` does it, instead of pushing into a readonly field.

### NR-2, Major

- Scope: `packages/di/src/container.ts#L378-384`; used in `examples/clean-architecture/src/bootstrap/app.ts#L14-15`
- Finding: In Vue (`inject(key)`) and Angular (`inject(Token)`), `inject` returns one dependency. Here it means "call `fn` with every dep". A newcomer will try `container.inject("db")`. The method also only wraps a value the container already holds.
- Evidence: `inject<R>(fn: (deps: P) => R): R { return fn(this.#liveDeps() as P); }`. The README needs a sentence to explain it (L198, L273).
- Fix: `[BREAKING]` Replace the method with a read-only property. This deletes a concept, and call sites still read in one line:
  ```ts
  get deps(): Readonly<P> { return this.#liveDeps() as P; } // still throws alreadyDisposed
  new Elysia().use(todosController(c.deps))
  ```
  If a method must stay, `container.with(fn)` reads correctly and clashes with no DI convention.

### NR-3, Major

- Scope: `packages/di/src/main.ts#L8-12`, `packages/di/src/main.ts#L21-24`, `packages/di/src/main.ts#L31-55`; `README.md#L160`
- Finding: The function that `serve` returns is a central concept with no name in the public types. The docs call it "the function `serve` returned" and the tests call it "the stop-serving function" (14×). On top of that, `run` uses five different "stop" names: `stop`, `stopper`, `stopSignal`, `stopServing` and `stopTimeout`.
- Evidence: `=> void | (() => unknown) | Promise<void | (() => unknown)>` and "then calls the function `serve` returned and disposes".
- Fix: Name the concept in the types and use the same phrase in the README:
  ```ts
  /** Stops serving; runs before the container disposes. */
  export type StopServing = () => unknown;
  export type Serve<P> = (
    container,
    signal,
  ) => void | StopServing | Promise<void | StopServing>;
  ```
  Rename the internal `stopper` to `runController`.

### NR-4, Major

- Scope: `README.md#L3`, `README.md#L140`, `README.md#L268`; `packages/di/src/container.ts#L130`; `packages/di/src/main.test.ts#L111`, `packages/di/src/main.test.ts#L118`
- Finding: Several concepts have more than one word. The start phase is called start, setup and build. A key's value is called part, component, graph, resource and provider. The README Terms section defines none of part, component, graph or setup.
- Evidence: "You list your parts" (README L3), "## When setup fails" (L140), "the place for async setup" (container.ts L130), "serve throwing disposes the graph", "stop(error) from a component".
- Fix: Pick one word per concept: **start** for the phase, **build** for one key, **provider** for the registration and **value** for what it yields. Replace the other words in the README, JSDoc and test names. Rename the test helper `part` to `resource`, and add that word to Terms.

### NR-5, Major

- Scope: `packages/di/src/container.ts#L37-38`, `packages/di/src/container.ts#L122`, `packages/di/src/container.ts#L142`
- Finding: `FirstError<A, B>` claims both arguments are errors. At both call sites, though, `B` is the _success_ type (`C`, `M`). A reader has to decode what `FirstError<NeedsError<…>, C>` returns.
- Evidence: `type FirstError<A, B> = [A] extends [never] ? B : A;` is used as `FirstError<NeedsError<N & P, NonNullable<D>, K>, C>`.
- Fix: Rename it so the order reads naturally:
  ```ts
  // The error, or `Ok` when there is none (never).
  type ErrorOr<E, Ok> = [E] extends [never] ? Ok : E;
  cls: … ErrorOr<NeedsError<…>, C>
  ```
  The two places that chain errors become `ErrorOr<NeedsError<…>, ClashError<…>>`.

### NR-6, Nit

- Scope: `packages/di/src/container.ts#L299`, `packages/di/src/container.ts#L321-325`, `packages/di/src/container.ts#L206`, `packages/di/src/container.ts#L357`
- Finding: Four internal names mislead:
  - `Disposals.adopt` implements the public `own`, but TC39's `DisposableStack.adopt(value, onDispose)` is a different operation; the TC39 equivalent of `own` is `use`.
  - `starting` names an `AbortController`.
  - `#disposed` holds a Promise, not a boolean.
  - `markSeen` is a command that also returns a query result.
- Evidence: `own: (value) => { …; disposals.adopt(key, value); … }`, `const starting = new AbortController();`, `#disposed: Promise<void> | undefined;`.
- Fix: Rename `adopt` to `own` (one word with the public API), `starting` to `startController`, `#disposed` to `#disposal`, and `markSeen` to `trackOnce` (returns true on the first sighting).

### NR-7, Nit

- Scope: `packages/di/src/container.ts#L48-80`, `packages/di/src/container.ts#L94-97`, `packages/di/src/container.ts#L141-144`
- Finding: One relationship is named three ways. The class generics are `N/P`, the error types use `Has/Wants`, and `include` uses `N2/P2`. Single letters also show up in user hovers, e.g. `Registry<N, P>`.
- Evidence: `type Missing<Has, Wants>`, `class Registry<in out N …, in out P …>`, `M extends Registry<infer N2, infer P2>`.
- Fix: Use `Needs`/`Provides` everywhere, `Available` for `N & P`, and `ModuleNeeds`/`ModuleProvides` in `include`. Renaming type parameters breaks no user code.

### NR-8, Nit

- Scope: `packages/di/src/main.ts#L26-58`
- Finding: `run` is the longest function (33 lines). It defines three nearly identical closures. The inline lambda at L47-51 is `stop` without the already-stopped guard, and only a comment says why.
- Evidence: `const stop = (error?) => { if (stopSignal.aborted) return; if (error !== undefined) fail(error); stopper.abort(error); };` alongside `(error) => { fail(error); stopper.abort(error); }`.
- Fix: Name the one difference:
  ```ts
  const failAndStop = (error: unknown) => {
    fail(error);
    runController.abort(error);
  };
  const stop = (error?: unknown) => {
    if (stopSignal.aborted) return;
    error === undefined ? runController.abort() : failAndStop(error);
  };
  const stopServing = await callServe(
    serve,
    container,
    stopSignal,
    failAndStop,
  );
  ```

### NR-9, Nit

- Scope: `packages/di/src/container.ts#L165-171`, `packages/di/src/container.ts#L177-185`
- Finding: The hardest type trick has no comment. The `this:` intersection only exists to put the error sentence where users will see it. Also, `#provide<C>` and `#append<C>` infer their return type from the caller's annotation, which is an unchecked cast hidden behind a generic, and they reuse `C`, the letter `class` uses for a constructor.
- Evidence: `this: Registry<{}, P> & ([keyof N] extends [never] ? unknown : "a module cannot start: …")` and `#append<C>(step: Step): C { … return next as C; }`.
- Fix: Add a one-line comment, e.g. `// A module's \`this\` fails to match, so tsc prints the sentence.`Make the cast visible:`#append(step: Step): Registry<any, any>`, with the casts at each public method, or rename the generic to `Next`.

### NR-10, Nit

- Scope: `packages/di/src/container.ts#L187-196`
- Finding: The `if / else if` chain mixes guards with dispatch. The final `else` handles two step kinds: a provide that is not a duplicate, and an override that is present. A reader has to rebuild that from the negations.
- Evidence: `else if (step.kind === "override" && !providers.has(step.key)) throw …; else if (step.kind === "provide" && providers.has(step.key)) throw …; else providers.set(…)`.
- Fix:
  ```ts
  for (const step of this.#steps) {
    if (step.kind === "include") {
      step.module.#collect(providers);
      continue;
    }
    const isNew = !providers.has(step.key);
    if (step.kind === "override" && isNew)
      throw new ContainerError("missingKey", step.key);
    if (step.kind === "provide" && !isNew)
      throw new ContainerError("duplicateKey", step.key);
    providers.set(step.key, step.provider);
  }
  ```

### NR-11, Nit

- Scope: `packages/di/src/container.ts#L48-49`, `packages/di/src/container.ts#L77-80`, `packages/di/src/container.ts#L190-191`
- Finding: The same mistake produces different messages depending on how you hit it.
  - A duplicate key from `.value` says how to fix it; a duplicate from `include` does not.
  - Overriding a key that was never provided says "was never provided" as a type error but `missingKey` at runtime. That runtime code is shared with a `get` miss, which is a different mistake.
- Evidence: `` `${K} is already provided: prefix it, or override() it in tests` `` vs `` `${keyof Provides & keyof Has & string} is already provided` ``. `throw new ContainerError("missingKey", step.key)` for an override.
- Fix: Reuse the full duplicate message in `IncludeError`. Optionally add an `overrideUnknownKey` code, or document that one code covers both cases. `[BREAKING]` only if a code is added.

### NR-12, Nit

- Scope: `packages/di/package.json` (`"./main"`), `packages/di/src/main.ts#L4-6`
- Finding: `@elysian/di/main`, `run` and `RunSource` don't tell a newcomer what they do. "main" sounds like the package's main entry, `run` is the most generic verb there is, and "source" could mean anything.
- Evidence: `export type RunSource<P> = Registry<{}, P> | ((stop) => Registry<{}, P>);`, README L160 "`run(source, serve, options?)` from `@elysian/di/main`".
- Fix: `[BREAKING]` Rename the subpath to `@elysian/di/lifecycle` (or `/process`), `RunSource` to `RegistrySource`, and the parameter `source` to `registry`. `runMain` can stay because Effect uses the same name.

## Top 3 improvements

1. Rename `suppressed` to `disposeErrors` and fill it through the constructor. This fixes the TC39 clash and removes both readonly casts. Expected impact: NR-public-names +1, NR-readability +0.5.
2. Pick one word per concept across code, README and tests: start/build/provider/value, "stop-serving function" as the named `StopServing` type, and "deps object". Expected impact: NR-consistency from 6 to 8.
3. Replace `container.inject(fn)` with a `container.deps` property, and rename `FirstError` to `ErrorOr` plus the `N/P/Has/Wants` type parameters. Expected impact: NR-public-names +1, NR-internal-names from 6 to 8.

## Keep

- The type errors are written as fix-it sentences that share one verb ("provide db before repo", "was never provided", "a module cannot start: include() it in a Registry"). That is best-in-class DX.
- `defer` matches TC39's `DisposableStack.defer` exactly, and `own` avoids the `use` clash with Elysia and React.
- The flat error codes are easy to grep (`buildFailed`, `disposeFailed`, `alreadyDisposed`), and messages follow `code "key": cause`.

I only read the source, tests, fixture and README; I didn't build, run tests or typecheck. The usage claims about Vue, Angular and typed-inject come from memory, not checked against their docs.
