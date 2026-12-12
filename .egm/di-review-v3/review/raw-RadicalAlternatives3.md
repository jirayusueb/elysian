## Scorecard

| Metric             | Score 0-10                             | Measured value / evidence                                                                                                                                                                                                             | What would make it 10                                                       |
| ------------------ | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| ALT-DX             | 7 now, 8 predicted for Shape C (guess) | Errors are typed sentences (`provide db before repo`). `override` is used 10 times in `examples/.../tests/e2e/flow.test.ts`. Friction: each module repeats its needs by hand (ALT-1), and there are two ways to read a value (ALT-2). | Module needs inferred from the classes; the container is the deps object.   |
| ALT-HX             | 7 now, 8 predicted (guess)             | The README has 296 lines and needs a 4-row ownership table plus a 6-row error table (`README.md#L230-L276`).                                                                                                                          | Fewer concepts, so less text to read.                                       |
| ALT-naming         | 7 now, 8 predicted (guess)             | `inject(fn)` only calls `fn(deps)` (`container.ts#L368-L370`). `Registry.needs<N>()` is a constructor, but its name reads like a query.                                                                                               | `todosController(app)` needs no verb at all. `Registry.module()`.           |
| ALT-readability    | 6 now, 6 predicted (guess)             | `container.ts#L37-L82` has about 45 lines of type-level checks (`SingleKey`, `NewKey`, `Missing`, `Mismatched`, `NeedsError`, `IncludeError`). The runtime code is clean.                                                             | Cannot reach 10 while order is checked by the types. This cost is accepted. |
| ALT-white label    | 8 now, 9 predicted (guess)             | Not tied to a framework; Elysia appears only as a recipe. `run` is typed against `Registry` (`main.ts#L4-L12`).                                                                                                                       | Make `run` and `runMain` accept any object that can start and be disposed.  |
| ALT-interface      | 7 now, 8 predicted (guess)             | 11 public members (verbs, start, get, inject, dispose, run, runMain), plus `FactoryContext` with 3 members.                                                                                                                           | Remove `get`, `inject` and the `Container` class.                           |
| ALT-clarity        | 7 now, 8 predicted (guess)             | The rule "registration order is dependency order" (`README.md#L228`) is clear and enforced by the types.                                                                                                                              | Same rule, with module needs inferred.                                      |
| ALT-low complexity | 6 now, 7 predicted (guess)             | There are 2 module roots (`new Registry()` in `core.ts#L10`, `Registry.needs<{}>()` in `README.md#L60`) and 2 ways to read a value.                                                                                                   | One way to start a module, one way to read a value.                         |
| ALT-tree shaking   | 8 now, 8 predicted (guess)             | Importing only `Registry`: 3210 B min. `sideEffects:false`. `/main` is a separate subpath. Verbs are class methods and cannot be dropped, but each is small.                                                                          | Not worth a redesign: the build and dispose engine is the floor.            |

## Findings

### ALT-1, Major

- Scope: `examples/clean-architecture/src/features/todos/module.ts#L1-L18`, `features/auth/module.ts#L1-L21`, `packages/di/src/container.ts#L104-L107`
- Finding: The design trades checking a module on its own against keeping one source of truth. Each module states its needs a second time, even though the constructors' deps types already state them. Both feature modules repeat the same 4-key block, and they import port types only to fill it in.
- Evidence: `Registry.needs<{ readonly db: Database; readonly clock: Clock; readonly ids: IdGenerator; readonly eventPublisher: EventPublisher; }>()` appears in both the auth and todos modules. Their `import type { Clock, EventPublisher, IdGenerator }` and `import type { Database }` lines exist only for that block.
- Fix: Inversion. Let a module collect its needs from the classes it registers: `class(k, C)` returns `Registry<Flat<N & Omit<D, keyof P>>, P & {k: I}>`. `include` keeps the current check. I wrote a prototype in `/tmp/di-review3-RadicalAlternatives3/infer.ts` and compiled it. It inferred needs `{ db; clock }`, and the host that lacked `clock` failed with `"provide clock"`. `[BREAKING]` `Registry.needs<N>()` becomes `Registry.module()`; an explicit `N` stays optional. Secondary cost: a typo in a constructor's deps becomes a silent need and fails only at the `include` site. A factory's `deps` parameter needs an annotation inside a module.

### ALT-2, Major

- Scope: `container.ts#L339-L395`, `README.md#L121-L150`, `examples/.../bootstrap/app.ts#L13-L15`
- Finding: `Container` wraps a plain record and offers two ways to read it. `get(key)` adds a runtime `missingKey` check that the types already make impossible. `inject(fn)` is `fn(deps)` under a misleading name. The wrapper's only extra is the `alreadyDisposed` guard.
- Evidence: `inject<R>(fn: (deps: P) => R): R { return fn(this.#open() as P); }`. The consumer uses `c.get("logger")` and `c.inject(authController)`, 19 `.get(`/`.inject(` calls in total.
- Fix: `[BREAKING]` `start()` resolves the deps record itself with `[Symbol.asyncDispose]` added; a symbol key cannot collide with a string key. Reads become `app.logger` and `todosController(app)`. `ContainerOf` becomes `DepsOf`. Secondary cost: you can still read values after dispose (the `alreadyDisposed` check is gone); `await using` limits this to a scope. You lose one error reason.

### ALT-3, Major

- Scope: `main.ts#L4-L12`, `main.ts#L58-L71`
- Finding: The process runner is a generic lifecycle: start, serve, wait for a signal, stop serving, dispose. It is still typed against `Registry` and `ContainerOf<Registry<{},P>>`, so it cannot run anything else.
- Evidence: `export type RunSource<P extends object> = Registry<{}, P> | ((shutdown: ...) => Registry<{}, P>);`
- Fix: `[BREAKING]` Type it structurally: `type Startable<T> = { start(o: { signal?: AbortSignal }): Promise<T & AsyncDisposable> }`. A `Registry` already matches this type. Secondary cost: the `Serve` parameter types get one more level of generic indirection.

### ALT-4, Major (recommended shape, C: keep the ordered builder, drop the wrapper)

- Scope: whole public API
- Finding: Combines ALT-1, ALT-2 and ALT-3. It keeps the most valuable invariant: order checked at compile time, and cycles as type errors.
- Evidence: Usage equivalent to the README Elysia recipe plus async init and an override:

```ts
import { Registry, type DepsOf } from "@elysian/di";
export const todosModule = Registry.module() // needs inferred: { todos: TodoRepo }
  .class("createTodo", CreateTodo);
const createRegistry = (config: Config) =>
  new Registry()
    .value("config", config)
    .class("todos", TodoRepo)
    .factory("db", async ({ config }, { own, signal }) => {
      const db = own(new Database(config));
      await db.migrate(signal);
      return db;
    })
    .include(todosModule);
export type AppDeps = DepsOf<typeof createRegistry>;
await using app = await createRegistry(cfg).start(); // app IS the deps
new Elysia().use(todosController(app)); // was c.inject(...)
app.config.port; // was c.get("config")
await createRegistry(cfg).override("db", fakeDb).start();
```

- Fix: Gains: DX (no repeated needs blocks; 15 lines removed from the consumer), naming (no `inject`), interface (`Container`, `get` and `inject` removed), white label (`run` is structural). Losses: the `alreadyDisposed` guard; needs are now implicit. Secondary trade-off: you see a module's needs by hovering over it or when `include` fails, not in its source.

### ALT-5, Major (rejected shape, A: plain-object spec, no ordering)

- Scope: `container.ts#L98-L203`
- Finding: This shape avoids the quadratic chain cost. The check is one flat mapped type instead of a nested intersection per step. It breaks two invariants. First, a class and an arrow factory cannot be told apart at runtime, so wrappers come back. Second, nothing records a constructor's deps at runtime, so the build order must still come from property order. An out-of-order key is then caught only when the app starts, not by the compiler, and cycles are no longer type errors.
- Evidence: Prototype `/tmp/.../spec.ts`. On 300 chained keys: 13,547 instantiations and 0.006 s check time, versus 127,896 and 0.455 s for the current chain. A missing key fails with `"repo needs db"`. A wrong type fails with `never`, which is a poor message.

```ts
const core = { config: value(config), todos: TodoRepo };
const todos = { createTodo: CreateTodo };
const db = {
  db: factory(async ({ config }: { config: Config }, { own, signal }) => {
    const d = own(new Database(config));
    await d.migrate(signal);
    return d;
  }),
};
await using app = await compose(core, db, todos).start();
new Elysia().use(todosController(app));
await compose(core, db, todos).override({ db: fakeDb }).start();
```

- Fix: Do not adopt it. It removes the README's main promise: "A missing or mistyped dependency is a TypeScript error", including order. Secondary trade-off if adopted: a runtime proxy that fails fast on a read-before-build, plus `value`/`factory` wrappers.

### ALT-6, Major (baseline shape, B: no container)

- Scope: product positioning, `README.md#L5`
- Finding: This is the ideal final result to measure against. The platform already provides rollback and ordering. `await using stack = new AsyncDisposableStack()` plus `stack.move()` rolls back on a throw and chains failures as `SuppressedError`. TypeScript's use-before-declaration error checks order, and an object literal checks missing deps. I ran `typeof AsyncDisposableStack` on Bun 1.4.4 and Node 26.5 and got `function` on both; Node 24 is [INFERENCE].

```ts
export async function startApp(
  config: Config,
  o: Partial<AppDeps> = {},
  signal?: AbortSignal,
) {
  await using stack = new AsyncDisposableStack();
  const todos = o.todos ?? new TodoRepo();
  const db = o.db ?? stack.use(new Database(config));
  if (!o.db) await db.migrate(signal);
  const createTodo = new CreateTodo({ todos });
  const owned = stack.move();
  return {
    config,
    todos,
    db,
    createTodo,
    [Symbol.asyncDispose]: () => owned.disposeAsync(),
  };
}
```

- Fix: Keep the library, because it beats this baseline. You would lose overrides (each one hand-written as `o.x ?? ...`), the include check of a module's needs, and `ContainerError` `reason`/`key`. The README should say this in one line, to justify the library against plain code. Secondary trade-off of B: about one line of plumbing per key, and every override must be planned in advance.

### ALT-7, Nit

- Scope: `README.md#L294`, `container.ts#L113-L139`
- Finding: "Very long chains slow type-checking" is presented as a law. I measured it: it grows superlinearly but stays small at realistic sizes.
- Evidence: Check time and instantiations by chain length:

  | Keys | Check time | Instantiations |
  | ---- | ---------- | -------------- |
  | 50   | 0.012 s    | 23,896         |
  | 150  | 0.095 s    | 65,496         |
  | 300  | 0.455 s    | 127,896        |

- Fix: Replace the vague limit with these numbers and "split above about 150 keys". Do not redesign. Segmentation into modules already bounds the cost.

### ALT-8, Nit

- Scope: `container.ts#L155-L163`
- Finding: The sentence errors are good, but on `override` they put a fake key in the completions (the code admits this). The sentence only gets in the way here.
- Evidence: `// Completions also offer "<typed> was never provided": the price of the sentence error.`
- Fix: Use `override<K extends keyof P & string>(key: K, ...)`. TypeScript's own error then lists the valid keys, which beats the sentence for a typo. [INFERENCE: not compiled.]

### ALT-9, Nit

- Scope: `README.md#L59-L60` vs `examples/.../bootstrap/modules/core.ts#L10`
- Finding: There are two ways to start a module that has no needs: `Registry.needs<{}>()` (README) and `new Registry()` (consumer). Both work, which makes readers ask whether they differ.
- Evidence: `Registry.needs<{}>().value("smtpUrl", ...)` vs `export const coreModule = new Registry().class("clock", SystemClock)`
- Fix: After ALT-1, use one root. Prefer `new Registry()` everywhere, with needs inferred.

## Top 3 improvements

1. Infer module needs (ALT-1). DX +1 and low complexity +1. It removes the repeated 4-key blocks and the type-only imports from every feature module.
2. Make the started container the deps object (ALT-2). Interface +1, naming +1, readability of consumer code +1. `get`, `inject` and `Container` go away.
3. Type `run`/`runMain` structurally (ALT-3). White label +1: the runner works for any resource that can start and be disposed.

## Keep

- Registration order as dependency order, checked by the types, with cycles as compile errors. Shape A shows what is lost without it.
- Rollback on a failed start and disposal in reverse order, including `own`/`defer` and `ContainerError.suppressed`.
- Typed `override` with the public shape, for end-to-end tests (10 uses in the consumer).

Not checked: the ALT-8 signature change and Shape C's real byte savings are not compiled or measured. The type-cost numbers come from synthetic linear chains, not the real consumer graph. Risk: ALT-2 removes the `alreadyDisposed` error, so a read after dispose returns stale values with no error.
