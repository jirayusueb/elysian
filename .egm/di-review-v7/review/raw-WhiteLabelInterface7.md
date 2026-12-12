# @elysian/di, round 7 white-label review (WhiteLabelInterface7)

I ran the probes in `/tmp/di-review7-WhiteLabelInterface7/`, type-checked them with `tsrs` 7.1.0-rc.3, and ran the runtime probes on Bun 1.4.4 and Node 26.5.

The main problem: v7 now reports every missing key only at `start()`, and in a few cases that error names the wrong key and suggests the wrong fix.

## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | What would make it 10                         |
| ---------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| WL-coupling      | 8          | `src/` never mentions Bun, Elysia or the brand. `process` is used only in `/main` (`runMain`). `runMain` exited 0 on Node 26 and on Deno. The real coupling is the "one deps object" constructor rule: `Pg(url, opts)`, `URL` and `Map` are rejected correctly, but `Svc(db: Db)` and `Wrapper(d: Date)` are accepted and then fail with misleading errors (WL-1). Lists: runtime: `Symbol.asyncDispose`, `Promise.try`, `AbortSignal.any`, `Promise.withResolvers`; `/main` only: `process.on`/`process.exit`, `setTimeout`, `console.error`; types: lib `esnext` plus `dom` or `@types/node`. | Catch the positional-instance mistake (WL-1). |
| WL-surface       | 9          | 4 runtime exports (`Registry`, `ContainerError`, `run`, `runMain`), 6 Registry methods, 3 `FactoryContext` members, 10 exported types. Bundle size (bun build --minify): `Registry` alone 3004 B raw / 1360 B gzip, `ContainerError` alone 251 B gzip, `run` alone 648 B gzip, everything 1772 B gzip. `sideEffects: false`. Type-check time: 100-key chain 0.015 s, 300-key chain 0.157 s with 160k instantiations.                                                                                                                                                                            | Nothing worth adding.                         |
| WL-consistency   | 7          | Methods all name what they provide (`value`, `class`, `factory`). Problems: `ContainerError` is thrown by `Registry` calls before any container exists; `start()` rejects with code `buildFailed`; the `serve` name assumes a server; the `CannotStart` sentence tells a root registry to "include() this registry in one that provides it".                                                                                                                                                                                                                                                    | WL-8.                                         |
| WL-contract      | 6          | Ordering, duplicate and wrong-type errors appear at the call site with a sentence. But a missing key now errors only at `start()`, sometimes naming the wrong key and the wrong fix (WL-1). Any provider can dispose the whole container through its own deps (WL-4). A value seen first as borrowed stays borrowed even when a factory returns it (WL-6).                                                                                                                                                                                                                                      | WL-1 and WL-4.                                |
| WL-extensibility | 4          | No generic key helpers, no generic dep-key helpers, no "any registry that provides db" parameter (Registry is invariant), and published modules need hand-written types under `isolatedDeclarations`. What needs a fork: a generic plugin without casts, introspection (key list, graph, per-key timing hook), subclassing (`#with` hard-codes `new Registry`), symbol keys, and scopes, transient or lazy lifetimes.                                                                                                                                                                           | WL-2 and WL-3.                                |

## Findings

### WL-1, Major: v7 reports every missing key only at `start()`, and the message can name the wrong key and the wrong fix

- **Scope:** `container.ts` `Unmet`, `AddNeeds`, `CannotStart`, `ClassError`; `start` `this` check.
- **Finding:** Needs are now inferred, so a key that is never provided is no longer an error where it is read. The error appears at `.start()` (or deep inside `run()`), which may be in another file. Two cases are actively misleading:
  - **Positional dependency.** `class Svc { constructor(readonly db: Db) {} }` is the most common mistake, and anyone used to other DI libraries will make it. `.class("svc", Svc)` compiles. `Db`'s methods become needs, and the error is `provide q first: include() this registry in one that provides it`, naming a key nobody wrote.
  - **Root registry typo.** For a root registry, "include() this registry in one that provides it" is the wrong fix.
- **Evidence:**
  - `types5.ts`: a feature module with `Svc` compiles; the host fails at line 7 `.start()` with `provide q first…`.
  - `types1.ts` P5e: the same happens in a single root registry.
  - `class Wrapper { constructor(d: Date) {} }` produces `toLocaleString is optional and not provided`, then `provide valueOf first`.
- **Fix:**
  - Reword `CannotStart` so it covers both cases: `` `${K} is read but never provided: provide it before its reader, or include() this registry in one that does` ``.
  - In `ClassError`, when none of `D`'s keys are provided yet and some required, unprovided key of `D` is a method on `D`'s prototype chain, treat it as positional. This is a heuristic, but a deps object almost never needs a method-typed key that nothing provides. Return `a class takes one deps object: wrap it in .factory()`.
  - Naming the reader in the error would need a third type parameter. I don't think that cost is worth it.

### WL-2, Major: no way to write reusable or third-party modules and helpers without casts

- **Scope:** the `NewKey` parameter check, `in out` variance, `isolatedDeclarations`, the README "Limits" section.
- **Finding:**
  - A plugin author can't write `cacheModule(key)` (generic key) or `repoModule(dbKey)` (generic dep key). The check on the key parameter waits until `K` is known, so a generic `K` is always rejected.
  - Because `Registry` is invariant, a test helper typed `<R extends Registry<{}, { db: Db }>>` rejects every real registry that provides more than `db`.
  - Under `isolatedDeclarations` (which the repo itself uses), every exported module needs an explicit type, and the README doesn't show how to write one.
- **Evidence:**
  - `types2.ts` G1: `K is not assignable to NewKey<K,{},{}>`.
  - G4: generic `Record<K, Db>` deps fail.
  - g7 and `types3.ts` g5: invariance rejects a registry with an extra key `a`.
  - `iso/mod.ts`: TS9010 on an unannotated exported module. The hand-written form `Registry<{ db: Db; logger: Logger }, { readonly repo: Repo }>` does type-check and works with `include`, so a fix is possible.
- **Fix:** Add a README section, "Publishing a module", covering:
  - the plain-object annotation above;
  - the generic-key cast: `new Registry().value(key as never, v) as unknown as Registry<{}, Record<K, V>>`;
  - accepting "any registry" as `Startable` or `ContainerOf`, not `Registry<…>`.

  Doc-only, no API change. Changing the variance would bring back the soundness hole that `in out` closes.

### WL-3, Major: two modules that include the same shared module can't be combined

- **Scope:** `include`, `IncludeError`, and `#with`'s duplicate check.
- **Finding:** If module A and module B each include `loggerModule`, a host can't include both. The rule "feature modules do not include shared modules" works for one app. It fails for third-party modules: each must expose everything it depends on for the app to provide, so no module can be self-contained.
- **Evidence:** `types1.ts` P2: `db is already provided: include a shared module once…` when `midA` and `midB` both include `shared`.
- **Fix:** Make `include` idempotent for the _same provider object_. At runtime, skip a key whose provider is the same object (`===`) as the one already registered, and throw `duplicateKey` otherwise. At the type level, allow the key when `ModuleProvides[K]` and `Provides[K]` are the same type.
- **Strongest counter-argument:** two _different_ providers with the same type would then fail only at runtime when the registry is built, not at compile time. Rare, but the guarantee gets weaker.
- Not `[BREAKING]`: it only makes code valid that was rejected before.

### WL-4, Nit: every provider can dispose the whole container and see every key

- **Scope:** `build()`: the container is the deps object itself.
- **Finding:** `Symbol.asyncDispose` is defined on the same object that every class keeps as `deps`. Any provider, including a third-party class, can therefore:
  - call `deps[Symbol.asyncDispose]()`;
  - enumerate every key, including keys registered after it;
  - in the options-bag case, receive the whole container as its options.

  The comment "a spread copies deps, not the right to dispose them" is defeated because providers hold the object itself, not a spread.

- **Evidence:** `rt1.ts` probe 4: `Evil.kill()` disposed the container (`["dispose r"]`), and `Object.keys(deps)` returned `["r","evil"]`.
- **Fix:** Return a separate frozen container, built once: `Object.defineProperties(Object.create(null), Object.getOwnPropertyDescriptors(deps))` plus the dispose symbol. Leave the dispose symbol off `deps`. The cost is one O(n) copy per start. The cost here: the README line "The container is the deps object" changes.

### WL-5, Nit: `` `${container}` `` throws, and `JSON.stringify(container)` dumps every dependency

- **Scope:** `Object.create(null)` in `build`.
- **Evidence:** `rt1.ts` probe 3: `TypeError: No default value`. `JSON.stringify` printed every key's value. A logger formatting `{ container }` would leak config values or secrets.
- **Fix:** Add a non-enumerable `[Symbol.toStringTag]: "Container"` and `toJSON() { return Object.keys(this) }`. Or document that the container must not be logged.

### WL-6, Nit: a value first seen as borrowed is never disposed, even when a factory later returns it

- **Scope:** `Disposals.addIfNew` and `Disposals.own`.
- **Evidence:** `rt1.ts` probes 6b and 9: `.value("pool", pool).factory("p2", () => pool)` disposed nothing. The same happens with `.override("b", shared)` placed before an owning factory.
- **Fix:** Keep the behaviour: the README rename recipe needs it. But add one line: "whoever registers an object first decides whether it is borrowed or owned". As written, the README says factory results are always owned.

### WL-7, Nit [REVERSES DECISION]: `run()` has no deadline

- **Scope:** `main.ts` `run` and `RunOptions`.
- **Evidence:** `rt1.ts` probe 8: a factory that ignores `signal` leaves `run(…, { signal })` still pending 100 ms after the abort. It would wait forever. Only `runMain` has `stopTimeout`. Tests and hosts that handle signals themselves (workers, Electron, other frameworks) have no deadline at all.
- **Fix:** Move `stopTimeout` into `RunOptions`. When it expires, `run` resolves 1 and reports a coded error to `onError`. `runMain` passes the option through and keeps `process.exit`.

### WL-8, Nit: naming

- `ContainerError` is thrown by `Registry` methods (`duplicateKey`, `unknownKey`, `reservedKey`) before any container exists.
- `start()` rejects with the code `buildFailed`.
- `Serve` and `ServeCleanup` assume a server, but CLIs and queue consumers use the same slot.
- **Fix `[BREAKING]`** (cheap now, at 0.0.0):
  - `ContainerError` → `DiError`, or keep the name and document the scope;
  - `buildFailed` → `startFailed`;
  - `serve` → `main` or `work`.

  The renames are low value. Do them only together with another breaking change.

### WL-9, Nit: `run()` with a registry that has needs shows a 6-level error with the sentence buried

- **Evidence:** `types3.ts:27`: the `CannotStart` sentence appears only at depth 4, after `RunSource` and `Startable` mismatch lines.
- **Fix:** In `run` and `runMain`, check the source for a `Registry` with needs before the structural `Startable` check, so the sentence is the first line of the error.

### WL-10, Nit: `ContainerOf` silently gives `never` for an async factory

- **Evidence:** `types2.ts` C1: `ContainerOf<async () => Registry>` is `never`. The first error only appears where code reads a property: `Property 'x' does not exist on type 'never'`.
- **Fix:** Unwrap `Awaited`, or return the sentence `"ContainerOf takes a registry or a function returning one"` instead of `never`.

### WL-11, Nit: `.value("now", () => 1)` is typed `() => 1`

- **Evidence:** `types4.ts`: the container's type is `Entry<"now", () => 1>`, so `override("now", () => 2)` fails. The return value keeps its literal type `1` because it is inferred straight into the type parameter `V`.
- **Fix:** Document the workaround: annotate the function's return type.

## Top 3 improvements

1. **WL-1:** a correct missing-key message plus the positional-class check. This repairs the main cost of v7: an error at `start()` that may be in another file.
2. **WL-2:** a "Publishing a module" README section, with the hand-written annotation and the generic-key cast. Doc-only; it unblocks third-party module authors.
3. **WL-3:** idempotent `include` of the same provider object. It is what lets independent modules be self-contained and still combined.

## Keep

- Sentence type errors at the call site for ordering, duplicates and wrong types. Including modules in a diamond shape, nested modules and union modules all checked correctly. A union of modules needs the needs of every member (P4b: `provide logger first`).
- The rollback order: own, then defer, then the value, newest first (probe 1d). `disposeErrors` keeps the first failure's code (probes 2 and 5). Repeated dispose calls return the same rejection.
- `/main` as a separate entry point. `process` never leaks into `index`. `run` takes any `Startable`, so it isn't tied to `Registry`.
- The type-level rejection of options-bag classes, `any`, iterables and `Map`. It stops a third-party class from silently receiving the whole container as its options.
- Tree-shaking: 1.36 KB gzip for `Registry` alone.

I did not check Cloudflare Workers or browsers: the probe without `process` was broken by a local harness hook, so `run` working without `process` comes from reading the code, not from a run. I did not check overloaded third-party constructors beyond `Date`.

The probes and their files are in `/tmp/di-review7-WhiteLabelInterface7/`.
