## Scorecard

| Metric         | Score 0-10                      | Measured value / evidence                                                                                                                                                                                                                                                                                                             | What would make it 10                                                                                             |
| -------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| DX             | Current 7 / Shape A 8.5 (guess) | Type errors state the fix. Two costs fall on the user: providers must be listed in dependency order by hand, and each module lists its needs twice (`features/auth/module.ts#L16-21` repeats keys the constructors already declare). Tests have to type the registry: `flow.test.ts#L14` `override?: (b: AppRegistry) => AppRegistry` | Needs inferred from the providers, no hand-sorting, and override as a plain object                                |
| HX             | Current 6 / Shape A 7.5 (guess) | A reader must learn 16 terms: Registry, module, host, include, override, owned, borrowed, defer, own, signal, Container, get, inject, ContainerOf, run, runMain. README is 309 lines                                                                                                                                                  | Fewer concepts: a module is a plain record, and a container is that record plus a dispose method                  |
| Naming         | Current 7 / Shape A 8 (guess)   | `inject(fn)` injects nothing. It only calls `fn(deps)` (`container.ts#L382-384`)                                                                                                                                                                                                                                                      | Delete `inject`. Every other name holds up                                                                        |
| Readability    | Current 7 / Shape A 7 (guess)   | 15 type aliases (`container.ts#L17-87`) and `in out` variance. The comments carry the logic                                                                                                                                                                                                                                           | Fewer type layers. Shape A moves the complexity into runtime getters instead, so readability stays about the same |
| White label    | Current 9 / Shape A 9 (guess)   | No framework imports. `process` is used only under `/main`                                                                                                                                                                                                                                                                            | Already near 10                                                                                                   |
| Interface      | Current 6 / Shape A 8 (guess)   | Values are read two ways (`get` and `inject`). `override` is a chain method whose error is a template-literal string and adds a junk completion (`container.ts#L152-154`). `start` needs a `this:` type. Generic functions over `Registry<N,P>` cannot add keys (README#L308)                                                         | One way to read a value (property access) and one way to override (`start({ override })`)                         |
| Clarity        | Current 7 / Shape A 7.5 (guess) | The rule is "a provider sees only earlier keys". At runtime that is false for lazy readers, because the deps object keeps filling during start (`container.ts#L203`)                                                                                                                                                                  | One rule that the types and the runtime both follow                                                               |
| Low complexity | Current 5 / Shape A 6.5 (guess) | Type-check of a 400-key chain: **0.871 s, 148,374 instantiations**. Same graph as a record: **0.012 s, 39,222**. At 150 keys: 0.087 s vs 0.006 s. Copying steps is quadratic (`#L98`)                                                                                                                                                 | No generic type that grows with each call in the chain                                                            |
| Tree shaking   | Current 7 / Shape A 8.5 (guess) | Importing only `Registry` costs 3370 B; a class's methods cannot be shaken out. My Shape A prototype entry is 1512 B min / 751 B gzip, **not a like-for-like comparison** (no signal forwarding, no `suppressed`, no full error codes)                                                                                                | Free functions (`value`, `factory`, `start`), so an unused `override` path costs nothing                          |

## Findings

### ALT-1, Major

- Scope: `packages/di/src/container.ts#L94-L197`, README#L35, README#L306-307
- Finding: The design accepts that compile-time completeness checking requires a hand-sorted chain. That trade is avoidable. The ordering is enforced by the types, while the runtime already tolerates lazy reads of later keys. The chain also drives type-check cost up quickly as keys are added.
- Evidence: `// Each provider sees the keys built before it; a deps object kept by a class fills up as start goes on.` (`#L203`). The consumer's use cases store `deps` and read it only inside methods (`create-todo.ts#L12-20`). Measured with tsc 7.0.2: chain 0.871 s vs record 0.012 s at 400 keys.
- Fix [BREAKING], recommended **Shape A, record graph**. I prototyped it in `/tmp/di-review4-RadicalAlternatives4/graph.ts` and it type-checks with `tsc` exit 0.
  ```ts
  import { start, value, factory, type Provides } from "@elysian/di";
  export const coreModule = {
    clock: SystemClock,
    ids: CryptoIds,
    logger: ConsoleLogger,
  };
  export const dbModule = {
    db: factory(async (deps: { config: AppConfig }, { own, signal }) => {
      const db = own(new Database(deps));
      await db.migrate(signal);
      return db;
    }),
  };
  export const authModule = {
    registerUser: RegisterUser,
    userRepo: SqliteUserRepository,
  }; // any order
  export const app = (config: AppConfig) =>
    [{ config: value(config) }, coreModule, dbModule, authModule] as const;
  export type AppDeps = Provides<typeof app>;

  await using c = await start(app(config)); // c.logger, authController(c)
  await using t = await start(app(cfg), {
    override: { clock: { now: () => 42 } },
  });
  ```
  - **Mechanism (Preliminary action + Inversion):** a lazy getter per key builds a sync provider the first time something reads it. Async factories run first, in the order listed. After a key is built, its getter is replaced by a data property, so request paths pay nothing.
  - **What runs:** with `RegisterUser` listed before `UserRepo` and reading it in its constructor, it builds. An eager cycle rejects with `cycle a`. A lazy cycle works (`c.l1.x === c.l2`). Disposal runs (`"db closed"`).
  - **Type errors (verified):** `"users needs db"`, `"clock is provided twice"`, `"db: config has the wrong type"`, `"then is reserved: a container is awaited"`. An override typo gives the native TS2353 `'nope' does not exist`. A bad override shape gives TS2322 `number is not assignable to () => number`.
  - **Secondary liabilities:**
    - Type errors land on the `start(...)` call, not on the provider's line. The message still names both keys.
    - Factories must annotate their deps parameter. Without the fix below, an unannotated `({ n }) => …` was silently `any` (verified). Making the `Provider` brand a method with an `unknown` constraint closed that hole: it now gives TS2339 `Property 'n' does not exist on type '{}'` (verified).
    - Async factories still depend on list order: a factory listed before one it reads rejects with `notReady n` (verified).
    - Cycles are caught only at runtime.
    - The key `then` is reserved.
- Alternatives considered:
  - **Shape B, keep the chain and shrink the surface:**
    ```ts
    export const authModule = Registry.module() // needs inferred
      .class("userRepo", SqliteUserRepository)
      .class("registerUser", RegisterUser);
    await using c = await new Registry()
      .value("config", cfg)
      .include(dbModule)
      .include(authModule)
      .start({ override: { logger: fake } });
    authController(c);
    ```
    - Gains: inline factories stay contextually typed, and errors stay on the provider's line. Needs are no longer listed twice, and `get`/`inject` go away.
    - Losses: order stays manual, and type-check cost stays (0.87 s at 400 keys).
    - Secondary cost: a typo in a deps type becomes an inferred "need" and only surfaces at `include`.
  - **Shape C, no container: one `compose(async ({ own, signal }) => { … return { db, users } })` over `AsyncDisposableStack`:**
    - Gains: native inference, about 300 B (guess), the most neutral option.
    - Losses: every key in tests needs a hand-written `fake.x ?? new X(...)`, there is no completeness check for modules, and deps objects are repeated per constructor. The consumer uses `override` about 10 times in `flow.test.ts`, so this regresses DX.

### ALT-2, Major

- Scope: `examples/clean-architecture/src/features/auth/module.ts#L16-21`, `features/todos/module.ts#L13-18`, `container.ts#L101-104`
- Finding: The constructors already declare every need. Typing `Registry.module<N>()` by hand is a second copy of the same fact, and `in out` variance (`#L93`) makes the two copies agree exactly or fail to compile.
- Evidence: both modules repeat `db, clock, ids, eventPublisher`. Each of those is already a constructor parameter type.
- Fix [BREAKING]: infer needs as the union of provider deps minus the keys the module provides. Shape A does this (no `module<N>` exists). Shape B can do it within the chain. Liability: a module's contract becomes implicit, so add an optional `satisfies` for teams that want it written out.

### ALT-3, Major

- Scope: `container.ts#L353-409`, `examples/clean-architecture/src/bootstrap/app.ts#L13-15`
- Finding: `Container` is a wrapper around the frozen deps record. `inject(fn)` is just `fn(deps)`, and `get(k)` is just `deps[k]` with a guard.
- Evidence: `inject<R>(fn: (deps: P) => R): R { return fn(this.#liveDeps() as P); }`
- Fix [BREAKING]: make `start()` resolve `Object.freeze(deps)` with a non-enumerable `[Symbol.asyncDispose]`. Then `c.inject(authController)` becomes `authController(c)`, and `ContainerOf` becomes `Provides<…>`. This deletes `get`, `inject`, the `Container` class, and the `alreadyDisposed` code. Liability: no use-after-dispose guard, and the key `then` must be rejected at the type level because a record with `then` is thenable. The prototype does this.

### ALT-4, Major

- Scope: `container.ts#L151-159`, `tests/e2e/flow.test.ts#L14-16`
- Finding: `override` is a chain method, so tests must import and thread the registry type. Its error is a template-literal string that also shows up as a fake completion.
- Evidence: `// Completions also offer "<typed> was never provided": the price of the sentence error.`
- Fix [BREAKING]: `start(graph, { override: { key: fake } })`, typed as `Partial<PublicShape<…>>`. The compiler's own excess-property and assignability errors replace the custom message (verified TS2353 and TS2322). Liability: the overrides object is checked once as a whole, not one call at a time.

### ALT-5, Major

- Scope: README#L308, `container.ts#L93-97`
- Finding: "A generic function over `Registry<N, P>` cannot add or override keys" is a consequence of the chain's invariance, not a fundamental limit.
- Evidence: README#L308.
- Fix: Shape A removes the limit, because modules are plain records that ordinary generic code can spread and build. Liability: spreading two records (`{...a, ...b}`) skips the duplicate check, so the docs must say "pass an array".

### ALT-6, Nit

- Scope: `container.ts#L337-343`, `main.ts#L520-523`
- Finding: Dispose runs one disposer at a time with no deadline. `run()` without `runMain` waits forever on a hung disposer. Only `runMain` has `stopTimeout`.
- Evidence: `for (const dispose of this.#disposers.splice(0).reverse()) await dispose()…`
- Fix: add a `stopTimeout` option to `run` (Beforehand cushioning). Liability: after the deadline, resources may be left half-disposed. Report that through `onError`.

### ALT-7, Nit

- Scope: `container.ts#L94-197`, `index.ts`
- Finding: The `Registry` class bundles `include`, `override` and `module` even when the app never uses them (3370 B).
- Evidence: parent's baseline. The prototype's free-function entry is 1512 B / 751 B gzip, but not at feature parity.
- Fix [BREAKING]: export free functions `value`, `factory`, `start`. Liability: nothing to chain, so method discovery through autocomplete is lost.

## Top 3 improvements

1. Shape A record graph (ALT-1): type-check at 400 keys goes from 0.871 s to 0.012 s (measured), no manual ordering for classes, and a module needs no type annotation. Expected: low complexity +1.5, DX +1.5.
2. Container is the frozen deps record plus `Symbol.asyncDispose` (ALT-3). It deletes 4 public symbols and makes `inject` unnecessary. Expected: interface +1.5, naming +1. This works with either shape.
3. Override as a `start` option checked by native TS errors (ALT-4). Tests stop depending on the registry type. Expected: DX +0.5, interface +0.5.

## Keep

- The ownership model: `own`, `defer`, borrowed `value`/override, rollback newest-first with `suppressed`.
- `ContainerError.code` and the rule that a non-`Error` cause never goes into the message.
- `run`/`runMain` split on the `/main` subpath (`run` never touches `process`); `sideEffects: false`; no decorators, no reflect-metadata.

What I did not check: the prototype has no signal forwarding during start, no `ContainerError` parity with `suppressed`, and no Node smoke test. The bundle size and the "guess" scores are not like-for-like. The main risk in Shape A is that async factories still run in list order (`notReady`), and cycles show up only when `start()` runs. All scratch files are in `/tmp/di-review4-RadicalAlternatives4/`.
