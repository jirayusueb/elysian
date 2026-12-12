## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | What would make it 10                                                                                                                                          |
| ---------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WL-coupling      | 7          | `rg 'elysia\|Bun\.\|process\.\|Deno' src` matches only `process` in `main.ts` (L126, L129, L133, L149), which is behind the `/main` subpath. Remaining coupling: the `@elysian/` brand; README recipes built on `Bun.serve` and Elysia; the reserved key `then`; ESM-only `exports` (only `default`); `lib: esnext` required for disposables; the sentence errors only make sense when read as tsc diagnostics.                                                                                                                                                                                                   | A neutral package name. Make the fetch and Elysia recipes secondary, with no `Bun.*` in the core examples.                                                     |
| WL-surface       | 8          | Root exports 2 runtime values (`Registry`, `ContainerError`) and 4 types. `/main` exports 2 functions and 6 types. `Registry` has 7 members, `FactoryContext` has 3 fields, and there are 6 error codes.                                                                                                                                                                                                                                                                                                                                                                                                          | Fold `RunSource` and `StopServing` into the signatures. `ContainerOf<module>` silently returns `never` (probe: `Property 'x' does not exist on type 'never'`). |
| WL-consistency   | 6          | `Registry` throws `ContainerError`. `missingKey` means "override of an unknown key". `defer` and `own` throw `TypeError`. There is `start` but no `stop` (stopping is `[Symbol.asyncDispose]`). Ownership depends on the method (`value` is borrowed, `factory` is owned), and no borrowed factory exists.                                                                                                                                                                                                                                                                                                        | One error class name that matches the builder. A code like `notProvided`. Context misuse raises a coded error. Ownership is chosen explicitly, not by method.  |
| WL-contract      | 5          | Probes showed that `.class` hands a third-party options class the whole live deps object, secrets included. `.class("map", Map)` compiles, then fails with `buildFailed "map": Type error`. A factory that returns a shared singleton gets it disposed once by every container (2 disposals for 2 starts). Abort only works if the factory cooperates (it took 402 ms where a 50 ms abort was asked for). Keys stay readable after dispose.                                                                                                                                                                       | `.class` rejects option-bag, iterable and `any` constructors. Borrowing is explicit. `run` has a deadline.                                                     |
| WL-extensibility | 4          | Generic code does not compile: a `Registry<{}, {db}>` parameter rejects a registry that has more keys; `R extends Registry<{}, {db}>` fails; `Registry<any, any>.start()` fails; `override("db", …)` fails inside a function generic over `P`. A module with a parameterised key needs `as never` plus `as unknown as`. There is no rename, and a shared module can't be included twice. `override` takes values only. A fork is needed for: provider wrapping (tracing or timing), lazy, transient or scoped providers, parallel build, introspection (list of keys, dependency graph), and override-by-factory. | A public "provides at least `P`" type. A key-generic module API. Rename and alias on `include`. Override that accepts a factory. A single build hook.          |

## Findings

### WL-1, Major

- **Scope:** `src/container.ts#L123-L133`, README L30.
- **Finding:** `.class` accepts any constructor whose first parameter is an object type, then calls `new cls(deps)` with the **entire, live, shared** deps object. Third-party classes that take an all-optional options bag (Redis or pg-style clients, `EventEmitter`, `Map`) compile and then quietly read unrelated keys. They also hold a reference to every secret in the container. "Only the types isolate" (README L49) offers no protection against third-party code.
- **Evidence:** The type guard only checks `NonNullable<D> extends object ? OrElse<NeedsError<…>, C>` (L126-127). Probe: `new Registry().value("port", 3000).value("password", "hunter2").value("secret","s").class("redis", RedisLike)` compiles. At runtime `opts` keys were `[port, password, secret, redis]` and `port: 3000`, so the HTTP port leaked into the Redis port. `class("map", Map)`, `class("ac", AbortController)` and a `declare class Loose { constructor(...args: any[]) }` all compile with no error, and `Map` fails at start with `buildFailed "map": Type error`.
- **Fix:** Tighten `ClassTakesDeps`:
  - Reject when `D` is `any`, an array or `Iterable`.
  - Reject when `D` has any optional key that `Has` does not provide. Message: `"<k> is optional and not provided: wrap it in .factory()"`.

  Zero-argument classes still pass, because `D` is `unknown`. `[BREAKING]` for code that relied on this, which is the intent.

### WL-2, Major

- **Scope:** `src/container.ts#L137-L142` and `#L284`; README L60.
- **Finding:** Every `factory` result is owned. If a factory returns an object it did not create (a pool from a cache, a process-wide logger, a client shared by tests), every container disposes it, and nothing in the factory API can opt out. The only workaround is the indirect alias pattern `.value(x)` then `.factory(({x}) => x)`.
- **Evidence:** `{ build, awaits: true, owned: true }` (L142). Probe: one `globalPool` was returned by a factory, and two start/dispose cycles produced the output `global pool disposed 2 times`.
- **Fix:** Add `borrow` to `FactoryContext`: `borrow: (v) => (disposals.markSeen(v), v)`, about 3 lines that reuse the existing dedupe. Add a row for it to the README ownership table. This is non-breaking.

### WL-3, Major

- **Scope:** `src/container.ts#L47-L56` (`NewKey`), `#L96-L99` (`in out P`), `#L159-L163`; README L299.
- **Finding:** The sentence-error types and the invariance on both type parameters make the library impossible to extend generically. A third party cannot write `withTracing(registry)`, a test helper like `startWithFakeDb(registry)`, or a function that takes "any registry providing `db`". The README answer ("make it a module") does not cover helpers that need to **start** or **override**.
- **Evidence:** Probes:
  - `function needsDb(r: Registry<{}, { db: Db }>)` called with `app` (which provides `db` and `port`) gives TS2345.
  - `R extends Registry<{}, {db: Db}>` gives TS2345.
  - `anyReg(r: Registry<any, any>) { r.start() }` gives TS2684 with `"a module cannot start…"`.
  - `fake<P extends {db: Db}>(r: Registry<{}, P>) { r.override("db", …) }` gives TS2345 on the deferred conditional.
  - `withLogger(r).value("logger", …)` gives TS2345.
- **Fix:** Export a covariant read-side view, for example `interface Provides<P> { start(o?): Promise<Container<P>>; override<K extends keyof P>(k: K, v: PublicShape<P[K]>): Provides<P> }`, and have `Registry` implement it. Helpers take `Provides<{db: Db}>`. Keep the sentence errors on the concrete builder only. `[BREAKING]` only if `override`'s signature changes.

### WL-4, Major

- **Scope:** `src/container.ts#L47-L56`, `#L146-L156`; README L87.
- **Finding:** A reusable module cannot be parameterised by key, and `include` has no rename. A library can't ship a `postgresModule` that a host mounts twice (primary and replica) or under the host's naming scheme. Every white-label module therefore hard-codes its key names, and they will collide across vendors.
- **Evidence:** `function dbModule<K extends string>(key: K) { return Registry.module().class(key, Db) }` gives `TS2345: Argument of type 'K' is not assignable to parameter of type 'NewKey<K, {}>'`. The only thing that compiles is `class(key as never, Db) as unknown as Registry<{}, {readonly [_ in K]: Db}>`, which I checked. README L87: "There is no rename on `include`."
- **Fix (redesign):**
  - Short term: accept a generic `K` by short-circuiting `NewKey` when `string extends K` cannot be decided. Alternatively, document a typed helper `Registry.module().as<K>()`.
  - Long term: `include(module, { as: { db: "primaryDb" }, from: { config: "pgConfig" } })`. At runtime, build the module against a renamed deps view. A plain object built from the mapping is enough; no Proxy is needed. `[BREAKING]` for `include`'s signature.

### WL-5, Major

- **Scope:** `src/container.ts#L81`, `#L190-L195`; README L68.
- **Finding:** Diamond composition is rejected even when both sides include the **same module object**. So a third-party module can't bundle its own dependencies (a logger or config module). Two vendor modules that both include `loggerModule` can't be used together. Every library has to push every shared dependency up into declared needs.
- **Evidence:** `users = module().include(shared)…` and `orders = module().include(shared)…`, then `new Registry().include(users).include(orders)` gives `TS2345 … '"db is already provided"'`. At runtime, `#set` throws `duplicateKey` whenever `has(key)`, without comparing providers (L192-193).
- **Fix:** Make `include` idempotent per provider identity. At runtime, skip a key when `this.#providers.get(key) === provider`. At the type level, allow the overlap when `Has[K]` and `Provides[K]` are mutually assignable, and let the runtime identity check throw for genuinely different providers. This is non-breaking (it only loosens).

### WL-6, Major

- **Scope:** `src/container.ts#L159-L167`.
- **Finding:** `override` only accepts a ready value: it is always borrowed and built eagerly outside the container. A fake that needs other keys (a fake repo that uses the real clock), async setup (a testcontainer database) or owned disposal can't be expressed. The caller has to rebuild the registry, which defeats the purpose of overrides in end-to-end tests.
- **Evidence:** `const provider = { build: () => value, awaits: false, owned: false }` (L165).
- **Fix:** Add `override.factory(key, make)` and `override.class(key, Cls)`, implemented by reusing the same `Provider` builders with `replace = true`. An alternative is `override(key, { factory })`. `[BREAKING]` only if `override`'s single shape changes.

### WL-7, Nit

- **Scope:** `src/errors.ts#L1-L7`, `src/container.ts#L191-L193`, `#L310`.
- **Finding:** The naming is inconsistent.
  - The builder is `Registry`, but its throws are `ContainerError`.
  - `missingKey` sounds like a dependency missing at build time, but it means "override of a key never provided".
  - `defer` and `own` misuse throws a bare `TypeError`, even though the README says every failure is a coded `ContainerError`.
  - `start` has no `stop`; stopping is done through `[Symbol.asyncDispose]`.
- **Evidence:** `throw new ContainerError(replace ? "missingKey" : "duplicateKey", key)`; `throw new TypeError(\`defer() and own() of "${key}" work only while its factory runs\`)`.
- **Fix:** Rename the code `missingKey` to `notProvided`, add a code `contextClosed`, and rename the class to `DiError` or `RegistryError`. `[BREAKING]`

### WL-8, Nit

- **Scope:** `src/container.ts#L18-L23`.
- **Finding:** `ContainerOf` silently gives `never` for a module (`N ≠ {}`) and for any non-registry input. A typo or a module ends up as `never` instead of a readable error.
- **Evidence:** `type MC = ContainerOf<typeof Registry.module<{db}>().value("x",1)>`, then `mc.x` gives `Property 'x' does not exist on type 'never'`.
- **Fix:** Use the same sentence-error approach: `"a module has no container: include() it"`.

### WL-9, Nit

- **Scope:** `src/container.ts#L208-L212`, `src/main.ts#L36-L67`.
- **Finding:** Cancellation only works if the factory cooperates. A factory that ignores `signal` delays the abort until it settles. If it never settles, `start` and `run` hang forever, and only `runMain` has a `stopTimeout`. The error then names the _next_ key, not the one that hung.
- **Evidence:** Probe: abort at 50 ms against a 400 ms factory that ignored the signal gave `aborted next after ms 402`.
- **Fix:** Document "cancellation is cooperative" in Terms. Move `stopTimeout` into `run` so process-neutral hosts (tests, workers) get the same deadline. `[BREAKING]` for the option location.

### WL-10, Nit

- **Scope:** `package.json` (name, `exports`), README L1 and the Elysia recipe.
- **Finding:** On white-label grounds, the core imports no framework, but the brand and the docs point to Elysia and Bun. The package is ESM-only with only a `default` condition, and `then` is a reserved key because of thenable assimilation.
- **Evidence:** `"name": "@elysian/di"`. Exports have only `"default"`. `if (key === "then") throw new ContainerError("reservedKey", key)` (L191).
- **Fix:** Publish under a neutral name, or say "framework-neutral" up front. Put the plain `fetch` and `node:http` recipe first. The `then` restriction is acceptable; keep it.

## Top 3 improvements

1. **WL-1:** Close the `.class` option-bag hole. It is the only silent misconfiguration, it exposes secrets, and the fix is type-level only.
2. **WL-3 and WL-4 together:** Add a covariant `Provides<P>` view plus key-generic or renamable modules. Without them, third parties can't write helpers or ship reusable modules without double casts.
3. **WL-2:** Add `context.borrow` (about 3 lines, reusing `markSeen`) so factories can return shared resources without double disposal across containers.

## Keep

- No runtime dependencies, and no framework import in the core. `process` is isolated behind `/main`, and `run` never touches it.
- The container is the deps object: `(deps: { db: Db }) => …` accepts it directly, so handlers stay library-agnostic.
- Rollback and dispose semantics: dispose runs newest first, continues past failures, aggregates them in `disposeErrors`, and is idempotent (the probe showed order `[c, b, a]`, and a second dispose returned the same rejection). `own` and `defer` are scoped to the factory's run.
- The sentence-style type errors on the concrete builder (`provide db before this module`, `db is already provided`) are good DX. Keep them; just don't let them leak into generic code (WL-3).

I did not run the Node or Deno smoke tests, the suggested fixes, or any build or size measurements. Probes live in `/tmp/di-review6-WhiteLabelInterface6/` (type-checked with tsc 7.0.2, run on Bun 1.4.4). My claim that browsers lack `Symbol.asyncDispose` is a guess and is not included as a finding.
