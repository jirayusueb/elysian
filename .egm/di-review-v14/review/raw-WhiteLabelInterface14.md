## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | What would make it 10                                                                         |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| WL-coupling      | 6          | A host and a module must agree on 8 things: (1) the same package copy, enforced by the runtime `#providers` brand; (2) one flat string namespace for keys and need names, with no rename; (3) structural need types, where clashes intersect; (4) include order, so needs come before `include` and module keys come before host readers; (5) no diamonds: the host includes a shared module once and the module cannot bundle it (probe: `include(vendorA).include(vendorB)` → `logger is already provided`); (6) `then` is reserved; (7) at runtime a module's providers get every earlier host key; (8) the consumer's tsconfig must have `strictNullChecks` on (WL-1).                  | Fix (8). Write (7) into the module contract. The other items are deliberate choices.          |
| WL-surface       | 8          | 13 exports (6 from `.`, 7 from `/main`). `Registry` has 6 methods, `FactoryContext` has 3 members, `run` takes 3 options and `runMain` 4. Declaration emit for a vendor module (declared, inferred, mixed and union shapes) was clean: only `Registry<…>` and user types, with no internal alias that cannot be named.                                                                                                                                                                                                                                                                                                                                                                      | Export `StartedContainer`, or make wrappers able to name the container some other way (WL-2). |
| WL-consistency   | 7          | Most of the library is built on ERM, but `serve` cleanup must be a function: returning `Bun.serve()` (has `Symbol.dispose`) or `http.Server` (has `Symbol.asyncDispose`) is a type error, and in JS a `TypeError` with exit 1. The subpath name `/main` collides with the "main entry" convention.                                                                                                                                                                                                                                                                                                                                                                                          | WL-6 and WL-8, or write down why they stay.                                                   |
| WL-contract      | 5          | Runtime contract: the stop matrix (`abort()`, `abort(Error)`, `abort("str")`, `AbortError`, plain object, serve throw/reject, cleanup throw, `stopTimeout`, pre-aborted, abort during start with and without an Error) matched the README on every case. `runMain` gave the same exit codes and order on Node 26 and Bun 1.4.4 (Node bundle), and Deno 2.9.8 exited 0 with the same order. Type contract: breaks under `strictNullChecks: false` (WL-1). `Startable` is unsound for wrappers (WL-2). `run` without `signal` never resolves (WL-3).                                                                                                                                          | WL-1, WL-2, WL-3.                                                                             |
| WL-extensibility | 5          | Works without a fork: custom `Startable`, factory context, child containers, `ContainerOf` of a module function. Needs a fork: new provider kinds (lazy, transient, alias, multi-binding such as "every plugin adds a health check"), decorating a key, renaming needs on `include`, parallel start, runtime listing of keys, needs or order before start, per-key start hooks for tracing, and changing the brand in error text. A typed installer `install(r: Registry<{}, {logger}>)` fails on invariance (`Registry<…& {db}>` is not assignable). A generic `<P extends {logger}>` helper gets `NewKey<…>` errors. A subclass is lost after one step (`instanceof MyRegistry` → false). | Out of scope under "low complexity". At minimum, list these in Limits as "needs a fork".      |

## Findings

### WL-1, Blocker

**Scope:** `src/container.ts:122`, `src/diagnostics.ts:39`, `src/diagnostics.ts:181`. The `any` detection is `[unknown] extends [Provides]`.

**Finding:** With `strictNullChecks` off, `unknown` is assignable to `{}`. An empty `new Registry()` then reads as `Registry<any, any>`, so every key fails with "a generic Registry cannot add keys". TS 5.x has `strict` off by default, so consumers on default settings, legacy projects and apps that turn `strict` off all get bogus errors on the first provider. A white-label library does not control its consumers' tsconfig. The README never says strict is required.

**Evidence:**

- The README Hello example under TS 5.9.3 with default flags: `hello.ts(7,10): Argument of type '"name"' is not assignable to parameter of type '"a generic Registry cannot add keys: …"'`, then `"greeter is already provided"`.
- Reproduced on TS 5.5.4, 5.9.3 and 7.0.2 (`--strict --strictNullChecks false`).
- A 15-line probe got 29 bogus errors with `--strict false` on TS 7.

**Fix:** replace the three checks with `boolean extends (Provides extends never ? true : false)`. Verified in a scratch copy:

- Under `strictNullChecks` off, the probes give the same diagnostics as strict.
- Under strict, the only output change is one printed conditional type in a generic-helper error.
- `types.test.ts` passes.
- `0 extends 1 & Provides` does **not** work here: it never detects `any` inside the `in out` class methods (probe: no error on `R<any>`).

Add a type test compiled with `strictNullChecks: false`. This is not a breaking change.

### WL-2, Major

**Scope:** `src/main.ts:8` (`Startable = { start(...args: any) }`) and the unexported `CheckedSource` / `StartedContainer`.

**Finding:** The needs check for `run` and `runMain` lives only in `CheckedSource`, which is not exported. A white-label wrapper (`launch<S extends Startable>(s: S, …)` or `(...a: Parameters<typeof runMain>) => runMain(...a)`) accepts a registry with needs without any error. That registry then builds `Db` with `url` undefined. Wrappers also cannot type `serve`: `Serve<Awaited<ReturnType<S["start"]>>>` is rejected (TS2345), and only a copy of `StartedContainer` works.

**Evidence:**

- Probe: both `launch(needy)` and `launch2(needy)` compiled.
- With `Startable` narrowed to `{ start(options: { signal: AbortSignal }): Promise<AsyncDisposable> }`, both are rejected. So is the union `flag ? app : needy`. A ready registry, a custom `start(opts)` and a custom `start()` are still accepted.
- Narrowing `run`'s own constraint as well moves the needs sentence from line 1 to line 5 of the error and breaks `types.test.ts:604`.

**Fix:** `[BREAKING]` Export the narrow shape as `Startable` and keep the loose shape internal as `run`'s constraint, so the first-line sentence stays. Export `StartedContainer`. The split combination is a guess: I verified each half on its own, not together. Migration: a custom startable whose `start` takes other parameters must take `{ signal }`.

### WL-3, Major

**Scope:** `RunOptions.signal` (`src/main.ts`, `run`).

**Finding:** The README calls `options.signal` "the one stop channel", yet it is optional. `run(reg, () => {})` type-checks and never resolves unless `serve` fails. In a test this is a hang until the runner times out.

**Evidence:** probe `no signal -> still running` after 30 ms. In `t5.ts`, `run(reg, () => {})` compiled without error.

**Fix:** `[BREAKING]` Make `signal` required in `RunOptions`, and keep it optional in `RunMainOptions`, where OS signals stop the run. Migration: `run(r, serve, { signal: ac.signal })`. Counter-argument: a run meant to end only when `serve` fails. That case can pass `new AbortController().signal` explicitly.

### WL-4, Nit

**Scope:** README "Publishing a module" and "Isolating a vendor module". Runtime deps copy at `src/container.ts:~298`.

**Finding:** Needs exist only in the types. At runtime, every class or factory gets every earlier key. This includes a vendor module's declared or annotated factory, not only the third-party classes the README warns about.

**Evidence:** probe: a vendor class sees `["dbPassword","vendorUrl"]`, and a declared-needs module factory sees the same.

**Fix:** In "Publishing a module", add one sentence: a module's providers receive every host key built before them, so include untrusted modules through the facade. This is not a security boundary, because in-process code can read `process.env` anyway. That is why it is a Nit.

### WL-5, Nit

**Scope:** README "Isolating a vendor module" (the facade recipe).

**Finding:** The recipe is the white-label answer to need-name clashes and diamonds. It has three silent footguns:

- Forgetting `own` leaks the child container.
- Forgetting `{ signal }` makes an abort wait for the child to finish starting.
- Returning `child` instead of a facade puts `[Symbol.asyncDispose]` into a key that every reader can call. This breaks the README's "only the code that started it holds" contract.

**Evidence:**

- `ContainerOf` exposes `Symbol.asyncDispose` on such a key (type probe compiled).
- A sibling factory disposed the vendor child through the key and printed `payments closed`.
- Abort during the child's start was clean: `aborted "payments": aborted "charge"`, then `run` resolved 0.

**Fix:** Add one line to the recipe naming the three rules. Do not add API.

### WL-6, Nit

**Scope:** `package.json` exports `./main`.

**Finding:** `@elysian/di/main` reads like the package's main entry, which is actually `.`. The subpath holds the process runner.

**Evidence:** `package.json` `exports["./main"]`. The README has to explain it every time ("`run(...)` from `@elysian/di/main`").

**Fix:** `[BREAKING]` Rename the subpath to `@elysian/di/run`. Migration: change the import path.

### WL-7, Nit

**Scope:** `AnotherCopyError` (`diagnostics.ts`, and `container.ts:139`).

**Finding:** The brand `@elysian/di` is hard-coded in a message. A white-label framework that bundles or re-exports the library shows its users a package name they never installed.

**Evidence:** `dist/index.js` contains `@elysian/di: list it in peerDependencies and dedupe` once.

**Fix:** Change the wording to "this module comes from another copy of this DI package (Registry)…". The type sentence must change too. This is a minor break for anyone matching the text.

### WL-8, Nit

**Scope:** `Serve` / `callServe` (`src/main.ts`).

**Finding:** Resources use ERM, but `serve` cleanup must be a function.

**Evidence:**

- Both platform servers are disposable: `Bun.Server[Symbol.dispose]` is a function, and so is `http.Server[Symbol.asyncDispose]` on Node 26.
- Returning either is TS2322. In JS it is reported as a `TypeError` with exit 1, and the server keeps running because `run` has no cleanup to call.

**Fix:** Keep the current behavior. Counter-argument that holds: Bun's `[Symbol.dispose]` is `stop(true)`, which drops connections, while the explicit `() => server.stop()` drains them gracefully. Add one README line explaining why a disposable is not accepted.

## Top 3 improvements

1. **WL-1:** replace the three `any` checks with `boolean extends (Provides extends never ? true : false)`. The library then works for every consumer tsconfig. I verified it on TS 5.5, 5.9 and 7.0, and `types.test.ts` stays clean.
2. **WL-2:** export a sound, narrow `Startable` plus `StartedContainer`, so a white-label wrapper keeps the needs check. Keep the loose shape internal so `run`'s first-line sentence stays.
3. **WL-3:** make `signal` required in `run`, so a run can always be stopped.

## Keep

- Declaration emit of vendor modules prints only `Registry<…>` and user types. Keep internal aliases out of inferred return types.
- Detection of a second package copy, both in the types (`AnotherCopyError`) and at runtime. `isAbort` checks by shape, so it works across copies (verified: a cross-copy child facade works and `run` accepts another copy's registry).
- The `run` and `runMain` stop matrix and the order cleanup → dispose → exit, which is identical on Node, Bun and Deno. Also keep the error after a second signal and on `stopTimeout`.
- All-or-nothing start with rollback, and the dispose aggregation: first failure plus `disposeErrors`, newest first, idempotent rejection.
- Sentence-typed errors for clashing reads (`apiKey is read with conflicting types`), wrong types (`for this module`) and third-party class shapes (`Map`, options-bag and positional constructors).
- `override` keeps the key's position and borrows the fake: it is never disposed (probe: `fake disposed? false`).
- A final `Registry` with modules as the only composition unit.

Not checked: the four type-cost shapes (I ran only shape 4 once: 0.010 s check time), Deno with `stopTimeout` or a second signal, Windows signal behavior, and TS 6.0. The combined WL-2 split (loose constraint plus a narrow exported `Startable`) was not compiled as one unit. Scratch `/tmp/di-review14-WhiteLabelInterface14/` has been deleted.
