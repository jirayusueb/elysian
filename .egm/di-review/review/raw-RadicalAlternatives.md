## Scorecard

Each score shows the current design first, then a guessed score for the recommended Shape B (see ALT-1).

| Metric                  | Score 0-10      | Measured value / evidence                                                                                                                                                                                                                        | What would make it 10                                                                        |
| ----------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| DX                      | 7 → 8 (guess)   | A missing dep, a duplicate key and a misplaced module give readable errors (tsc probe). The most common mistake, wrong order, gives `Property 'db' is missing in type '{}'` and does not mention order. A chain of 600 keys took 2.0 s in tsc 7. | Branded order errors like `use()` has. Typing that scales linearly. One way to init a dep.   |
| HX (docs, mental model) | 6 → 8 (guess)   | The README is 367 lines. Its Rules section has 12 bullets of edge semantics: identity dedupe, primitives, abort classification, disposing after a failed `onInit`.                                                                               | One lifecycle rule: "an async factory inits; `defer` or `Symbol.asyncDispose` disposes".     |
| Naming                  | 6 → 8 (guess)   | `Container` is the builder, not the container. `ResolutionError` also covers `init`/`dispose` failures. `onInit` is a house convention. `call` does not say what it does.                                                                        | `graph()` → `Graph`, `module<N>()`, `GraphError`, only standard dispose symbols.             |
| Readability (source)    | 7 → 8 (guess)   | 388 compact lines. Dense type machinery: `One`, `New`, `Unmet`, `Clash`, `Shape`, `in out` variance. The deps object is a getter trap.                                                                                                           | Remove `Shape`/`Lifecycle`/`seen` (Shape B removes them).                                    |
| White label             | 8 → 9 (guess)   | No Elysia import in core. `runMain` sits on a subpath. It calls the duck-typed `onInit` on foreign objects returned by factories.                                                                                                                | Lifecycle through standard protocols only. Runner core that does not touch `process`.        |
| Interface               | 7 → 8 (guess)   | Small surface, but 2 ways to init (`onInit`, async factory), 3 ways to dispose (option, asyncDispose, dispose), 2 accessors (`get`, `call`), and a union first parameter on `runMain`.                                                           | One way per concern.                                                                         |
| Clarity                 | 7 → 8 (guess)   | Builder typed by keys provided so far: the type always says what is available.                                                                                                                                                                   | Keep. Fix the order error text.                                                              |
| Low complexity          | 6 → 8 (guess)   | `seen` set, `Shape` excludes lifecycle keys, abort heuristic `name === "AbortError"`, linked list of steps with recursive module collection.                                                                                                     | Shape B removes about 4 of these mechanisms.                                                 |
| Tree shaking            | 8 → 8–9 (guess) | Core is 3279 B min / 1523 B gzip (parent's measurement). `ResolutionError` alone is 206 B. `runMain` sits on its own subpath. No `sideEffects` field. The class methods cannot be shaken, but they are part of the 3.3 KB core anyway.           | Add `"sideEffects": false`. Splitting the class into functions is not worth it at this size. |

## Findings

### ALT-1, Major — Three radical shapes and a recommendation

- Scope: `packages/di/src/container.ts#L64-L183`, `README.md#L1-L367`
- Finding: Each key in the builder sees only the keys before it, which is what a sequence of `const` statements already does. So the library adds value in three places only: lifecycle (ordered init, rollback, reverse dispose, abort), `override()` by key, and handing every class the deps object automatically. The redesign should keep these three and remove everything else.
- Evidence: "Registration order is dependency order, and start builds strictly in that order. A class receives the deps registered before it" (`README.md#L294`).
- Fix: three shapes were compared. **Recommend B.**

**Shape A — record of layers (`.add({...})`).** Keys in the same layer start in parallel.

```ts
import { graph, value, cls } from "@elysian/di";
const app = (config: { port: number }) =>
  graph()
    .add({ config: value(config) })
    .add({ db: cls(Database), cache: cls(Redis) }) // same layer: init runs in parallel
    .add({ todos: cls(TodoRepository) })
    .add({ createTodo: cls(CreateTodo) });
export const todosModule = { todos: cls(TodoRepository) }; // a module is a plain record
```

Gains: start time becomes the longest init instead of the sum of all inits. A layer is one type step: a 600-key prototype type-checked in 0.10 s against 2.0 s for the current chain (prototype, not equivalent). Modules are plain objects with no invariant annotation. `value`/`cls` are standalone functions, so they tree-shake. Loses: a key cannot read a key in its own layer, so users think in layers instead of lines. Secondary trade-off: init order inside a layer is not deterministic. Rollback must wait for siblings still running and aggregate failures that happen at the same time. My prototype also failed inference on one key in the last layer (`'d.k580' is of type 'unknown'`), so typing the record shape is fragile.

**Shape B (recommended) — keep the ordered chain; init and dispose through acquire/release.**

```ts
import { graph } from "@elysian/di";
import { runMain } from "@elysian/di/main";
const app = (config: { port: number }) =>
  graph()
    .value("config", config)
    .factory("db", async ({ config }, { signal, defer }) => {
      const db = await Database.connect(config, signal); // an async factory is the init
      defer(() => db.close()); // or rely on db[Symbol.asyncDispose]
      return db;
    })
    .class("todos", TodoRepository) // .class only constructs; no onInit
    .class("createTodo", CreateTodo);
type App = GraphOf<typeof app>; // accepts a builder or a function returning one
await runMain(app(config), (g) => {
  const server = createApp(g.deps).listen(g.deps.config.port);
  return () => server.stop();
});
```

Gains: removes `Lifecycle`, `onInit`, the lifecycle exclusion in `Shape`, the `seen` identity set, the primitives rule, the "disposer must tolerate a failed onInit" rule, and the `init` reason. Dispose order is simply the order of `defer` calls. Keeps the chain's precise types and its error messages. Loses: a class that needs async init can no longer register with one `.class()` line; it needs a `static connect()` and a `.factory`. Secondary trade-off: init code moves into the composition root, which is more code there and less self-contained in the class.

**Shape C — no container: plain code plus a `scope()` helper (pure DI).**

```ts
export async function compose(
  config: Config,
  signal: AbortSignal,
  o: Partial<App> = {},
) {
  const s = scope(signal); // an AsyncDisposableStack-like object
  try {
    const db = o.db ?? s.own(await Database.connect(config, signal));
    const todos = o.todos ?? new TodoRepository({ db });
    return s.release({
      config,
      db,
      todos,
      createTodo: new CreateTodo({ todos }),
    });
  } catch (e) {
    await s.dispose();
    throw e;
  }
}
```

Gains: no string keys and no type machinery, rename-symbol refactors work, and the core would be about 0.4 KB (guess). Loses: every constructor is wired by hand, every override is a hand-written `o.x ??`, and modules have no typed needs. Node 22, the stated minimum, has no `await using`, so the `try` block stays. Secondary trade-off: about 1 line of boilerplate per key, growing with the graph. **This rebuilds the problem the library solves**, so C is rejected.

### ALT-2, Major — Two ways to init and three ways to dispose; the extra ones add rules and do no extra work

- Scope: `src/container.ts#L6-L16`, `src/container.ts#L194-L280`, `README.md#L298-L303`
- Finding: An async factory can already do everything `onInit` does, including in-order awaiting with the signal. `onInit` adds a second path, and with it the `seen` set, the `Shape` exclusion and three README rules.
- Evidence: `const seen = new Set<unknown>();` (L196); "A disposer must tolerate an instance whose `onInit` failed or was skipped by an abort" (README); "Equal primitives from two factories are separate resources" (L275, README L300).
- Fix: Shape B. Drop `onInit` and the `dispose` option in favour of `defer`, and keep auto-dispose through the standard `Symbol.asyncDispose`/`Symbol.dispose` only. `[BREAKING]`

### ALT-3, Major — `onInit` is duck-typed on any factory result, including objects from other libraries

- Scope: `src/container.ts#L262-L273`
- Finding: Any object a factory returns that has an `onInit` method gets it called with an `AbortSignal`. This happens even when the object is an SDK client whose `onInit` means something else. That is a white-label hazard: a naming convention of this house is applied to code the house does not own.
- Evidence: `const { onInit } = value as Lifecycle; return typeof onInit === "function" ? onInit.call(value, signal) : undefined;`
- Fix: ALT-2 removes it. Smaller fix: call `onInit` only for `.class` providers, never for `.factory` results. `[BREAKING]`

### ALT-4, Major — The most frequent mistake (wrong order) gets the least helpful error

- Scope: `src/container.ts#L91-L102` (`class`), `#L108-L120` (`factory`)
- Finding: `use()` gets a branded message telling the user what to do; `.class`/`.factory` in the wrong order get a raw assignability error.
- Evidence (tsc 7 probe, `new Container().class("repo", Repo).class("db", Db)`): `Argument of type 'typeof Repo' is not assignable to parameter of type 'new (deps: {}) => Repo'. … Property 'db' is missing in type '{}'`. Compare `use()`: `"provide db before this module, with the type it needs"`.
- Fix: infer `C extends new (deps: infer D) => infer V` and intersect the parameter with `` `provide ${Unmet<N & Q, D>} before "${K}"` `` the same way `use()` does. Not breaking.

### ALT-5, Major — `runMain` mixes process policy into its logic, so it can only be tested in a subprocess

- Scope: `src/main.ts#L10-L63`, `src/main.test.ts#L48`
- Finding: Signal registration, `console.error`, `process.exitCode` and `process.exit()` are woven into the run logic. It cannot be embedded in another host or tested in-process, and the `(shutdown) => builder` overload makes the first parameter a union.
- Evidence: `return process.exit();` (L41, L62); `typeof builder === "function" ? builder(shutdown) : builder` (L37); the tests use `Bun.spawn(["bun", fixture, scenario]` (test L48).
- Fix: invert control. Put `run(builder, serve, { lifetime: AbortController }): Promise<number>` (the exit code) in core, with no `process`. `@elysian/di/main` becomes about 6 lines: wire signals to `lifetime.abort()`, then `process.exit(await run(...))`. Components that trigger shutdown get `.value("lifetime", lifetime)`, which removes the overload. Cost: one more public function and one `new AbortController()` line for users. `[BREAKING]`

### ALT-6, Major — Names describe the wrong thing

- Scope: `src/container.ts#L69`, `#L76`, `#L331`; `src/errors.ts#L1-L30`
- Finding: `Container` is the immutable builder and `Graph` is the started container, which reverses the meaning readers expect. `ResolutionError` is thrown for constructor, init and dispose failures, which are not resolution failures.
- Evidence: `export class Container<…>` / "Immutable builder of a typed graph"; reasons `"construct" | "init" | "dispose"` under `ResolutionError`.
- Fix: `graph()` (a factory function, no `new`) → `GraphBuilder`, `Container.needs<N>()` → `module<N>()`, `ResolutionError` → `GraphError`. `[BREAKING]`

### ALT-7, Nit — "Ordered start" is implemented as "fully serial start"

- Scope: `src/container.ts#L250-L280`
- Finding: Start time is the sum of every `onInit` or async factory latency, including resources that do not depend on each other (database, cache, queue). This is an unexamined trade of determinism against start latency.
- Evidence: `for (const [key, provider] of providers) { … await run(key, "construct" …); … await run(key, "init" …)`.
- Fix: add an opt-in parallel group `.parallel({ db: …, cache: … })` (the Dynamics pattern, Shape A as one method), or explicitly document "serial by design". Cost: concurrent rollback, `AggregateError` for simultaneous failures, nondeterministic init order inside a group.

### ALT-8, Nit — Type-check cost grows with chain length; the README accepts this as a limit

- Scope: `README.md#L187`
- Finding: Each step builds a new intersection type, and the README turns this into a 300-key ceiling.
- Evidence: README: "tsc 7 checks 1000 keys in one chain in ~8.4 s". My probe: a 600-key `.factory` chain took 2.0 s; a 600-key layered-record prototype took 0.10 s (not equivalent; one inference failure).
- Fix: modules already mitigate this (Segmentation). Optionally flatten `Q & Entry<K,V>` every N steps, or use ALT-7's record groups. This is a guess and needs a benchmark first.

### ALT-9, Nit — `Graph` has two accessors plus a `locked` mode; `call(fn)` is the same as `fn(deps)`

- Scope: `src/container.ts#L346-L387`
- Finding: `get(key)` and `call(fn)` both only read the frozen deps object. The comment says `call` exists only to move where the type error appears, and passing `g.deps` as an argument already puts the error at the call site.
- Evidence: `call<R, D extends object = P>(this: Graph<NoInfer<D>>, fn: (deps: D) => R): R { return fn(this.#open() as D); }`
- Fix: one getter, `get deps(): Readonly<P>`, which keeps the `locked` check. Usage: `todosController(g.deps)` and `g.deps.config.port`. `[BREAKING]`

### ALT-10, Nit — Typing modules and the graph takes too much ceremony

- Scope: `src/container.ts#L61-L72`, `README.md#L160-L172`
- Finding: Because of `in out` variance, an exported module annotation must repeat its needs and outputs exactly. The main example also needs `GraphOf<ReturnType<typeof createContainer>>`.
- Evidence: `export const todosModule: Container<{ readonly db: Database }, { readonly todos: TodoRepository }> = Container.needs<{ db: Database }>()…`; "An exported module annotation must state exactly its needs".
- Fix: make `GraphOf<T>` also accept `(...a) => Builder`. Keep `in out` (it catches real errors), but give the README a `ModuleOf<typeof m>` helper so `isolatedDeclarations` users write `ModuleOf<…>` once.

### ALT-11, Nit — These contradictions are real limits, not false compromises; do not redesign them

- Scope: `src/container.ts#L33-L58`, `#L64-L183`
- Finding: Order as dependency is a hard limit: with no reflection metadata or declared dep lists, order can only come from declaration order, and the types turn a wrong order into a compile error. String keys are checked by the type system and the deps object is structural. "Class vs tree shaking" does not matter at 1.5 KB gzip.
- Evidence: the probe catches every misuse at compile time; the core is 3279 B min.
- Fix: none. Add `"sideEffects": false` to `package.json` for bundlers that need it.

## Top 3 improvements

1. Shape B lifecycle (ALT-2 and ALT-3): one way to init, standard ways to dispose. Low complexity 6→8, HX 6→8, white label 8→9 (guesses).
2. Split `runMain` into a pure `run()` returning an exit code plus a thin process adapter (ALT-5). Interface 7→8, white label +1, testable in-process.
3. Rename `Container`/`ResolutionError`/`needs` and add a branded order error (ALT-6 and ALT-4). Naming 6→8, DX 7→8.

## Keep

- The ordered, immutable chain typed by the keys provided so far: it gives compile-time order, duplicate and missing checks with no codegen or decorators.
- Abortable start with reverse-order rollback and an `AggregateError` that keeps every failure.
- One named deps object per class: unit tests stay `new CreateTodo({ todos: fake })` with no container.

I did not check: whether Shape B's bundle size actually drops (guess), Deno behaviour, or a real tsc benchmark of record-group typing; the 0.10 s prototype is not equivalent and had one inference failure. Risk: Shape B makes classes that need async init move their init into a factory or a `static connect()`, which changes every example and README section that uses `onInit`.
