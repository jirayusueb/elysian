## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | What would make it 10                                                                                                                                                        |
| -------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CX-loc         | 5          | Non-test source is 483 lines, about 388 of them code: `container.ts` 388 total (307 code), `errors.ts` 30, `main.ts` 63, `index.ts` 2. The README is 367 lines, nearly as long as the code, because it lists edge semantics one by one. A working prototype (`/tmp/di-review-Simplicity/min/container.ts`) covers value, class, factory, modules, override, ordered start with `onInit`, abort rollback, reverse dispose, identity dedupe, duplicate checks and `locked`/`missing` in **127 dense lines**. My estimate at the repo's print width is about 170, not formatted.                                                                      | About 250 lines in total: container about 170, errors about 20, main about 45                                                                                                |
| CX-type-tricks | 5          | There are 12 type-level constructs: `Shape`, `One`, `New`, `Entry`, `Clash`, `Unmet`, `GraphOf`, two inline conditionals in `use()`, the `this` guard on `start`, the `this: Graph<NoInfer<D>>` on `call`, and the flattening mapped type, which appears 3 times. I deleted each one in `/tmp` and ran `tsrs` on `types.test.ts`. Dropping `Shape` breaks 5 cases, `One`/`New` 5, the `use` conditionals 3, `in out` 3, the `start` guard 1, and the `call` `this` trick **0**. About 7 of the 12 earn their cost. 5 of them (`Unmet`, `Clash`, the `start` guard, `N` variance, `needs`) exist only because modules are values and not functions. | Keep `Shape` and `Entry` (plus `GraphOf` and `in out`, which cost little); move modules to functions; delete `One`, `Clash`, `Unmet`, the `start` guard and the `call` trick |
| CX-branches    | 6          | I counted decision points by hand. `boot`: about 21 (the getter's 3-way message 3, abort check 3, order pass-through 3, manage check 3, typeof checks 3, implicit `throwIfAborted` 2, outer catch and ternary 2, other 2). `disposeAll`: 4. `#collect`: 4. `runMain`: 11. Total about 40, of which about 31 are essential.                                                                                                                                                                                                                                                                                                                         | Delete order tracking (−6 in boot) and the module branch in `#collect` (−1), and return from `runMain` instead of exiting                                                    |
| CX-concepts    | 5          | About 21 public concepts: Container, module (`needs`/`N`), `use`, `value`, `class`, `factory`, the factory `dispose` option, `override`, `start`+signal, Graph, `get`, `call`, `dispose`/`asyncDispose`, `GraphOf`, `onInit`, the Symbol disposers, `ResolutionError` with 7 reasons + `path` + `detail`, `runMain`, serve/teardown, `shutdown`, and the builder-function form.                                                                                                                                                                                                                                                                    | About 16: modules become plain functions, `ResolutionError` drops to 4 reasons (`start`/`missing`/`dispose`/`locked`), and `detail` is removed                               |

## Findings

### CX-1, Major

- Scope: `packages/di/src/container.ts#L41-L58`, `#L68-L78`, `#L119-L130`, `#L145-L149`, `#L165-L171`
- Finding: A builder with two type parameters (`N` = needs, `Q` = provides), together with `needs`/`use`, `Unmet`, `Clash`, `One`, `New`, the `in out` on `N` and the `this`-typed guard on `start`, is the cost of two choices: modules are _values_, and duplicate keys are rejected at compile time through conditional types. Conditional types defer inside generic functions, so the simple design (a module is a function) is impossible today.
- Evidence: I measured it. `const repoModule = <Q extends { db: Db }>(c: Container<{}, Q>) => c.class("repo", Repo)` fails with `TS2345: Argument of type '"repo"' is not assignable to parameter of type 'New<"repo", {} & Q>'`. With `key: K` instead, the same function module compiles, and a missing need is still a type error. Only `@ts-expect-error` lines in `types.test.ts` changed (L77-91 dup/literal, L81/83/160 use, L93 start guard, L151-157 variance).
- Fix: `[BREAKING]` Use one type parameter and make modules functions. A duplicate key becomes the existing runtime `duplicate` error (`container.ts#L174-L181`), which fires on the first `start()` in every test or boot. The cost is DX: a missing need shows TypeScript's structural error (`Type 'Container<Entry<"x", number>>' is not assignable to type 'Container<{ db: Db; }>'`, 3rd line of the message) instead of `provide db before this module`. The prototype passes a self-check (wiring, thenable class, function-module type error, override, dispose order, duplicate, abort rollback).
  ```ts
  export class Container<in out P extends object = {}> {
    value<K extends string, V>(key: K, value: V): Container<P & Entry<K, V>>;
    class<K extends string, V>(
      key: K,
      cls: new (deps: P) => V,
    ): Container<P & Entry<K, V>>;
    factory<K extends string, V>(
      key: K,
      make: (deps: P, signal: AbortSignal) => V,
      options?: { dispose?: (v: Awaited<V>) => unknown },
    ): Container<P & Entry<K, Awaited<V>>>;
    use<R>(module: (c: this) => R): R {
      return module(this);
    }
    override<K extends keyof P & string>(
      key: K,
      value: Shape<P[K]>,
    ): Container<P>;
    start(options?: { signal?: AbortSignal }): Promise<Graph<P>>;
  }
  export const todosModule = <P extends { db: Database; clock: Clock }>(
    c: Container<P>,
  ) =>
    c.class("todoRepo", SqliteTodoRepository).class("createTodo", CreateTodo);
  ```

### CX-2, Major

- Scope: `packages/di/src/container.ts#L191-L214`, `#L222`, `#L233-L239`, `#L247`; `packages/di/src/errors.ts#L4`; `README.md#L296`, `#L298`, `#L357`
- Finding: The deps object uses hidden getters, a mutable `building` cursor, a 3-way `order` message, `preventExtensions`, and an "order error passes through" branch in `run`. That is about 35 lines and 1 error reason, and it guards only code that has already bypassed the types (casts, plain JS) or optional deps provided late. Registration order is already enforced at compile time.
- Evidence: `container.ts#L208-L210`: `` `"${key}" is read while "${building}" is built, but "${key}" is provided after it; provide "${key}" first` ``. The README even has to document a "Known limit" for optional deps (L296) that this machinery creates.
- Fix: Use a plain null-prototype object, assign each key as it is built, and `Object.freeze` it after start. The prototype does this. Delete the `order` reason, `building` and the pass-through. Tests that change: `container.test.ts#L190-L201` (add-key → construct), `#L536-L552`, and the three `order` cases in `messages` (L631-L659). If a runtime guard for JS users is still wanted, keep the getters but drop `building` and use one message: `"x" is read before it is built`. That still saves about 15 lines.

### CX-3, Major

- Scope: `packages/di/src/main.ts#L40-L93`; `packages/di/src/main.test.ts#L1-L76`
- Finding: `runMain` returns `Promise<never>` and always calls `process.exit()`. This causes three problems:
  - It cannot be tested in-process: the test file needs a 76-line subprocess and stream harness plus a fixture.
  - A forced exit hides leaked handles after `dispose()`.
  - `serve` is typed as returning `unknown`, so returning the app instead of a stop function is silently ignored. The forced exit then hides the missing teardown.
- Evidence: `main.ts#L44-L48` `) => unknown, ): Promise<never>`; `#L71`/`#L92` `return process.exit();`; `#L87` `if (typeof teardown === "function")`.
- Fix: `[BREAKING]` Return the exit code (`process.exitCode = await runMain(...)`) and keep `process.exit(1)` only for the second signal. Type the return as `serve: (g, signal) => void | (() => unknown) | Promise<void | (() => unknown)>`. Most `main.test.ts` scenarios can then run in-process; the forced-exit path still needs a subprocess.

### CX-4, Nit

- Scope: `packages/di/src/errors.ts#L1-L30`; `packages/di/src/container.ts#L319-L328`
- Finding: `ResolutionError` has 7 reasons. 3 of them (`missing` from typed `get`, `duplicate`, `order`) are reachable only when types are bypassed. `detail` repeats `message`, and `describe()` adds 9 lines to JSON-stringify thrown objects, even though `cause` is already attached.
- Evidence: `errors.ts#L22` builds `message` from `detail`; `container.ts#L243` `` `${what} threw: ${describe(cause)}` `` together with `{ cause }`.
- Fix: `[BREAKING]` Drop `detail` and replace `describe` with `String((cause as Error)?.message ?? cause)`. After CX-2, consider merging `construct`/`init` into one `start` reason. The `messages` case "construct with a thrown object" changes.

### CX-5, Nit

- Scope: `packages/di/src/container.ts#L35-L36`, `#L159-L168`; `container.test.ts#L141-L150`; `README.md#L187`
- Finding: The linked-list builder exists so a 100k-key chain does not overflow the stack or copy O(n²) elements. The README itself recommends splitting graphs above about 300 keys, because tsc needs 8.4 s for 1000 keys. This is speculative scale.
- Evidence: README L187: "Split graphs above about 300 keys into modules: tsc 7 checks 1000 keys in one chain in ~8.4 s".
- Fix: Use a copy-on-write `readonly Step[]` (`[...this.#steps, step]`) and delete `Link`, the reverse loop and the 100k test. At 300 keys that is about 45k element copies, which costs nothing measurable.

### CX-6, Nit

- Scope: `packages/di/src/container.ts#L20-L29`, `#L93`, `#L110-L111`, `#L253-L258`
- Finding: The `make` result is wrapped in a one-element tuple (`readonly [unknown]`) for every provider, values included (`[provider.value]`). This only stops `run`'s generic `await` from awaiting a class instance that has a `then` method. The problem is caused by sending class construction through an async path.
- Evidence: `#L93` `[new cls(deps as N & Q)] as const`; `#L253-L255` `const [value] = "value" in provider ? [provider.value] : await run(...)`.
- Fix: Build class instances synchronously, without `await` (as the prototype does), and await only factories. The tuple type and the destructuring disappear. The `then` test (L130) stays green.

### CX-7, Nit

- Scope: `packages/di/src/container.ts#L357-L367`
- Finding: `call<R, D extends object = P>(this: Graph<NoInfer<D>>, ...)` is meant to report a missing key against the graph, not inside the plugin's route types. No test pins this. Replacing it with `call<R>(fn: (deps: P) => R)` keeps every type test passing, L106 included.
- Evidence: I measured it: the "F" variant in `/tmp/di-review-Simplicity` gives zero `tsrs` errors.
- Fix: Either add a type test that pins the error location (for example `// @ts-expect-error` on the receiver line), or delete the trick.

### CX-8, Nit

- Scope: `packages/di/src/container.ts#L280-L317`
- Finding: `disposeAll` plus the two `AggregateError` shapes re-implement `AsyncDisposableStack`/`SuppressedError`. That standard is in Bun and Node ≥24, but the `engines: node >=22.14` setting blocks it. A failed `start` also rejects with either the raw error or an `AggregateError`, so callers must handle both shapes.
- Evidence: `#L282-L287` `failures.length ? new AggregateError([error, ...failures], ...) : error`.
- Fix: Add `// shortcut: hand-rolled AsyncDisposableStack, switch when Node 22 is dropped (EOL 2027-04)`. No other change now.

### CX-9, Nit

- Scope: `packages/di/src/container.ts#L3-L10`
- Finding: `Shape` earns its cost: dropping it breaks 5 type cases (L128-L164), because fakes would need `#private` members. However, `Pick<T, Exclude<keyof T, K>>` is just `Omit<T, K>`, and the name does not say what the type is for.
- Evidence: `Pick<T, Exclude<keyof T, keyof Lifecycle>> & object`.
- Fix: `Omit<T, keyof Lifecycle> & object` and rename it to `Fake<T>`. Same behaviour; I checked it in the prototype.

## Top 3 improvements

1. CX-2: delete order-tracking getters. About −35 lines, −1 error reason, −5 tests and 3 README rules. CX-loc +1, CX-branches +1; no loss for typed users.
2. CX-1: make modules functions with one type parameter. About −60 type lines and −5 helpers (`One`, `Clash`, `Unmet`, the `start` guard, `needs`). CX-type-tricks +3, CX-concepts +2. The cost is runtime-only duplicate detection and a structural "needs" error message.
3. CX-3: `runMain` returns an exit code and types the teardown. In-process tests, about −60 lines of test harness, and leaked handles become visible. CX-branches +1.

## Keep

- An ordered start that awaits `onInit(signal)` before building the next key, with a reverse-order rollback that runs every disposer (`container.ts#L251-L317`). This is the library's core value.
- `seen` identity dedupe plus "values and overrides are never managed" (`#L195-L196`, `#L265-L277`). It is 4 lines and prevents double-dispose and disposing borrowed or aliased resources (test L353).
- Abort classification that rejects with `signal.reason` (`#L227-L232`). `runMain`'s `error !== stop.signal.reason` check relies on it to exit 0 when a signal arrives during startup.

I did not run the full existing suite against the prototype, check the tree-shaking impact, or format the prototype with the repo's formatter (about 170 lines is an estimate). Risk: CX-1 removes a documented compile-time guarantee (duplicate keys and the readable "provide X before this module" message), so it needs the owner's decision.
