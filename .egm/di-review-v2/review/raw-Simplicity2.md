## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | What would make it 10                                                                                                     |
| -------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| CX-loc         | 6          | Code lines, not counting blanks or comments: container.ts 395, main.ts 109, errors.ts 22, index.ts 8, **534 total**. About **440** would still cover every core README use case (see CX-1 to CX-5, CX-7).                                                                                                                                                                                                                                                                                                                      | Delete rename, `own`, the `(shutdown) => registry` source, and the SuppressedError adapter. Target ≤ 450.                 |
| CX-type-tricks | 6          | 12 named helpers (`PublicShape`, `SingleKey`, `NewKey`, `Entry`, `Flat`, `Clash`, `Unmet`, `Target`, `Renamed`, `Collide`, `IncludeError`, `ContainerOf`), 3 inline conditional guards (`class`, `include`, `start` `this`) and 2 variance annotations. 7 helpers pay for themselves: `Unmet`, `NewKey`, `SingleKey`, `Entry`, `Flat`, `ContainerOf`, `PublicShape`. 4 exist only for rename (`Target`, `Renamed`, `Collide`, most of `IncludeError`). The `start` guard only changes the error message (I checked: see CX-6). | Remove the rename types so `IncludeError` becomes `Unmet` plus `Clash`. Keep the rest.                                    |
| CX-branches    | 5          | Counted by hand: start/build path ≈ 34 decision points (`#collect` 5, `compose` 3, Proxy 2, `build` 6, `acquire`/`isAbort` 4, `openScope` 2, `Owner` 5, `closer` 5, `guard`/`aborted` 2). Dispose path ≈ 10. `run` + `runMain` ≈ 17. A grep for `if`, `?`, `&&`, `\|\|` and `catch` tokens finds 21 in container.ts L196-302, 25 in L303-446, and 21 in main.ts.                                                                                                                                                               | Start ≈ 22, dispose ≈ 5, run ≈ 10, reached by dropping rename, `own` policy, flattening and the source-function branches. |
| CX-concepts    | 5          | About 18 public concepts: Registry, module/`needs`, Container, get/inject, Scope.signal, Scope.defer, Scope.own (plus its policy that depends on the return value), the `Own` 3-state option, the ownership table, identity dedupe, rename, override/PublicShape, the order rule, ContainerOf, ContainerError (6 reasons + `suppressed`), run, runMain, RunSource function form, Serve (signal **and** teardown), RunMainOptions. About 11 are needed.                                                                         | Drop `own`, rename and the RunSource function form, and pick one way to stop `serve`.                                     |

## Findings

### CX-1, Major

- Scope: `packages/di/src/container.ts#L77-93`, `#L159-171`, `#L210-271`; `container.test.ts#L864-951`; `README.md#L39`
- Finding: include-rename is the largest piece of code you can delete. It costs 4 type helpers, about 30 runtime lines (`compose`, the `renamed` Proxy, the `toHost` branches in `#collect`) and 7 tests. It also leaks: inside a renamed module, deps becomes a Proxy that breaks spread and `Object.keys`. The only real consumer never renames.
- Evidence: `// shortcut: reads and \`in\` only, a spread or Object.keys sees nothing`. README L39: "Inside a renamed module it is a view that supports reads and `in`, not spread or `Object.keys`". `rg '\.include\(' examples/clean-architecture` returns 4 includes with no second argument.
- Fix: `[BREAKING]` Remove the `rename` parameter. `IncludeError` shrinks to `Unmet<H, N2>` plus `Clash<P2, H>`. Two instances of one module (rare) become a module factory `(prefix) => …`, or explicit keys in the host. This also removes the deps-view caveat, so every provider sees a plain object.

### CX-2, Major

- Scope: `packages/di/src/container.ts#L9-14`, `#L315-319`, `#L369-385`; `container.test.ts#L233-298`; `README.md#L52`, `#L203-227`
- Finding: `scope.own` reimplements `DisposableStack.prototype.move()` from the ERM standard that the library already requires. It needs a lazy policy closure (`adoptLater`, `policy`, `result?.value === owned`) and a rule users must memorise: "If the factory returns that value, it closes once, by the factory's dispose option; otherwise by its own disposer".
- Evidence: `const policy = (owned: unknown) => () => result?.value === owned ? close : undefined;`. The only consumer use is `scope.own(new Database(deps))` before `migrate`, which is exactly the `move()` idiom.
- Fix: `[BREAKING]` Delete `own`. `Scope` becomes `{ signal, defer }`. Document the platform idiom:
  ```ts
  .factory("db", async (deps, { signal }) => {
    await using stack = new AsyncDisposableStack();
    const db = stack.use(new Database(deps));
    await db.migrate(signal); // throws → stack closes db
    stack.move();             // success → container owns db as a factory result
    return db;
  })
  ```
  Tests: rewrite or delete the 5 `own` tests. Keep the identity `#seen` set: it still covers aliasing (`.factory("b", d => d.a)`).

### CX-3, Major

- Scope: `packages/di/src/main.ts#L31-33`, `#L65-69`, `#L85-98`; `main.test.ts#L109`, `#L323-376`
- Finding: the `(shutdown) => registry` source form repeats what the `signal` option already does. A provider can stop the run through an `AbortController` the caller passes as both a value and `signal`. The function form adds a union type, a second start path, and an inversion where the registry receives a callback from its own runner.
- Evidence: `export type RunSource<P> = Registry<{}, P> | ((shutdown: (error?: unknown) => void) => Registry<{}, P>);` next to `RunOptions.signal`. The consumer calls `runMain(createRegistry(config), …)` and never uses the function form.
- Fix: `[BREAKING]` `run(registry, serve, { signal, onError })`. For a component-triggered stop with an error: `const stop = new AbortController(); registry.value("stop", stop)` plus `{ signal: stop.signal }`. Code 1 then comes from `stop.abort(error)` with a non-undefined reason, or from an explicit `onError` call. Rewrite 4 tests.

### CX-4, Major

- Scope: `packages/di/src/container.ts#L304-328`, `#L405-418`, `#L430-445`, `#L482-491`
- Finding: the library uses `AsyncDisposableStack`, then reverses its error shape. `flatten` unpicks nested `SuppressedError` chains back into a flat `ContainerError[]`. Every release also gets a `guard` wrapper so stack errors are re-typed. Storing the releases in a plain array is shorter and removes the adapter.
- Evidence: `return error instanceof SuppressedError ? [...flatten(error.suppressed), ...flatten(error.error)] : [error as ContainerError];`
- Fix: no API change. Use `releases: Array<{ key, run }>`; dispose runs `for (const r of releases.reverse()) try { await r.run() } catch (e) { errors.push(new ContainerError("dispose", r.key, …, e)) }`. This deletes `guard`, `close` and `flatten`, about 12 net lines and 2 branches.

### CX-5, Major

- Scope: `packages/di/src/container.ts#L388-395`; `packages/di/src/main.ts#L100-114`, `#L116-123`
- Finding: the "was this an abort?" heuristic is copied in two files. It decides the exit code, which matters to orchestrators. Three rules overlap: a throw after abort becomes `build` unless `name === "AbortError"`, then `isCleanStop` checks `reason` plus `suppressed.length`.
- Evidence: container.ts `signal.aborted && (cause === signal.reason || (cause as Error | undefined)?.name === "AbortError")`. main.ts L108-111 repeats the same expression.
- Fix: write one `isAbort(cause, signal)` and share it, or simplify to "signal aborted ⇒ `aborted`". The second option deletes the README rows at L275-276 and tests L713-745. The risk: a real bug thrown during a requested stop would exit 0. I lean to sharing the helper.

### CX-6, Nit

- Scope: `packages/di/src/container.ts#L188-194`
- Finding: the conditional `this` type on `start` is redundant for safety. `in out N` invariance already rejects `module.start()`, so the guard only adds a friendlier message.
- Evidence: I copied the file to /tmp, replaced the guard with `this: Registry<{}, P>`, and ran `tsc` on `// @ts-expect-error … m.start()` for a `needs<{db:number}>()` module. It exited 0, so the error still fires.
- Fix: keep it only if the message is worth 4 lines. Otherwise use `this: Registry<{}, P>`. No behaviour change.

### CX-7, Nit

- Scope: `packages/di/src/container.ts#L49-50`, `#L204-217`; `container.test.ts#L131`
- Finding: the linked-list builder (with a reverse walk to avoid stack overflow) serves a 100k-key chain. README Limits already says hundreds of keys strain the type-checker. A copied readonly array is simpler at any realistic size.
- Evidence: `// The builder chain, newest step first; walked in a loop so long chains cannot overflow the stack.` and test "a chain of 100k keys starts".
- Fix: `#steps: readonly Step[]`, `next.#steps = [...this.#steps, step]`. Delete `Link`, the walk-and-reverse, and the 100k test. Internal change only.

### CX-8, Nit

- Scope: `packages/di/src/main.ts#L35-39`, `#L132-137`, `#L155-156`
- Finding: `serve` has two ways to stop: the `signal` argument and a returned teardown. `runMain` adds `shutdownTimeout`, although orchestrators already enforce a kill deadline and a second signal already forces exit 1.
- Evidence: `(container, signal) => void | (() => unknown) | Promise<…>` and `shutdownTimeout?: number`.
- Fix: `[BREAKING]` Keep the teardown return and drop the `signal` parameter, or keep the signal and drop the teardown. Remove `shutdownTimeout` until someone asks for it.

## Top 3 improvements

1. Delete include-rename (CX-1): about −45 LOC, −4 type helpers, −5 branches, −1 concept, −7 tests, and the Proxy caveat goes away.
2. Delete `scope.own` in favour of `AsyncDisposableStack.move()` (CX-2): about −16 LOC, −1 concept, and the ownership rules shrink to "class/factory owned, value/override borrowed".
3. Drop the RunSource function form and pick one `serve` stop channel (CX-3, CX-8): about −15 LOC, −2 concepts, and a `run(registry, serve, { signal })` that cannot be misread.

Smallest version that keeps every core README use case: `Registry{value,class,factory,include,override,start}`, `Registry.needs`, `Container{get,inject,dispose}`, `Scope{signal,defer}`, `{dispose}` option, `ContainerError`, `run`/`runMain`. That comes to about **440 code lines**: container ≈ 320, main ≈ 93, errors 22, index 8. It is 17% smaller, with about 18 → 11 concepts.

## Keep

- One deps object, with `Unmet`-driven "provide X before Y" errors and `.class("k", Cls)` registration without tokens.
- Ordered, abortable start with rollback in reverse order and idempotent reverse-order dispose behind one `ContainerError` type.
- `run` (no `process`, testable) is split from `runMain` on a side-effect-free `/main` subpath.

What I did not check: whether the code still builds and how tree-shaking changes after these deletions. The LOC numbers after each deletion are estimates, not measurements. Main risk: CX-5 option 2 (signal aborted ⇒ clean stop) could hide a real failure behind exit 0, so I lean to the shared helper.
