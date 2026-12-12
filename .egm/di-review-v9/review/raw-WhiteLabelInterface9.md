# Round 9 white-label review of `@elysian/di`

I found two Major problems. First, every provider gets the container itself as its deps object, so a third-party class that edits its config object changes the container. Second, `include` and abort detection only work when there is exactly one copy of the package. Both reproduce against the real `src` or `dist`. I also found a type hole with union modules, which a small fix closes at about 5–7% more type instantiations and no measurable slowdown.

## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | What would make it 10                                                                                          |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| WL-coupling      | 8          | `container.ts` imports only `./errors`. It needs these runtime features: `Map`, `AbortController`, `Symbol.asyncDispose` and `Symbol.dispose`. `main.ts` uses `process`, `setInterval`, `Promise.try`, `AbortSignal.any`, `console.error` and the `name === "AbortError"` convention. `runMain` passed with exit 0 and the forced exit-1 path passed on Node 26.5, Bun 1.4.4 and Deno 2.9.8 (6/6 runs). Other coupling: the `@elysian` package scope suggests Elysia; the README uses `Bun.serve` and an Elysia recipe; the class name `Registry` clashes with prom-client's `Registry`. `isAbort` depends on `instanceof ContainerError`, so it only works with one copy of the package (WL-2). | Check aborts by shape, not by class. Say that modules list the package as a peer dependency.                   |
| WL-surface       | 8          | 2 entry points and 14 exported names (6 in `.`, 8 in `/main`). `Registry` has 6 methods; `FactoryContext` has 3 members. There are 3 error codes and about 13 type-error sentences. The README is 409 lines.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Nothing to cut. The `Serve` cleanup could reuse the disposal protocol instead of its own function type (WL-6). |
| WL-consistency   | 6          | Clashing reads get three different messages, depending on whether the types are literals (WL-4). The union-module hole is in WL-3. Options bags are rejected because the class would get "secrets", but classes with a required config object get every key too (WL-1).                                                                                                                                                                                                                                                                                                                                                                                                                          | One rule per concept: clashes, keys across union branches, and cleanup through the disposal protocol.          |
| WL-contract      | 6          | The README promises a container that is "a frozen object with one read-only property per key". A class that edits its config breaks this: `Object.keys(c)` gave `["region","timeout","tp","x"]`. Aborts are misread when two copies of the package meet (exit 1 instead of 0).                                                                                                                                                                                                                                                                                                                                                                                                                   | Give each provider its own deps view, and check aborts by shape.                                               |
| WL-extensibility | 5          | A generic helper `<N,P>(r: Registry<N,P>) => r.value("logger",…)` fails with `NewKey<"logger",N,P>`. `<R extends Registry<any,any>>` says every key "is already provided". `R extends Registry<{}, {db: Db}>` rejects a real registry because the type parameters are `in out`. You cannot wrap an existing key; `override` only takes a value. `Startable` is the one clean extension point.                                                                                                                                                                                                                                                                                                    | Document "plugins are modules" as the extension model. A wrap-a-key method is optional.                        |

## Findings

### WL-1, Major

- **Scope:** `container.ts` `buildContainer`/`buildKey`. One `deps` object is passed to every provider, and that same object becomes the container.
- **Finding:** Third-party classes get the half-built container by identity, not a deps view. The common idiom `cfg.timeout ??= 1000` writes an untyped, enumerable key into the container. What I saw:
  - A class with `constructor(cfg: { region: string })` produced a container with keys `["region","timeout","tp","x"]`, and `c.timeout === 1000`.
  - A later factory read the injected value (`reader saw 1000`), while `container.timeout` was later silently replaced with `5`.
  - Writing to a provided key fails with `buildFailed "lib": Attempted to assign to readonly property.`, which points away from the real cause.
  - `c.tp.cfg === c` is `true`, so `dbPassword` reaches any config class.
- **Fix:** Pass each provider a frozen snapshot: `build(Object.freeze({ ...deps }), context)`.
  - Measured cost at start: 0.75 ms on Bun and 3.6 ms on Node for 200 keys. It only runs once, at start.
  - It removes the Limits bullet saying "a deps object a class keeps fills up". The types already forbid relying on that.
  - **[BREAKING]** at runtime only for code that casts: `container.test.ts:101` ("sees later keys once started") relies on this behavior and must flip.

### WL-2, Major

- **Scope:** `include` (`module.#providers`), `errors.ts` `isAbort` (`instanceof ContainerError`), and the README section "Publishing a module".
- **Finding:** A published module is the white-label use case. Its package may pull a second copy of `@elysian/di` (a version mismatch, or a dependency instead of a peer dependency).
  - Including it then throws a raw error. Node: `TypeError: Cannot read private member #providers…`. Bun: `Cannot access invalid private field`.
  - tsc does report this, but cryptically: `Property '#private' … refers to a different member`.
  - Worse, `run` from copy A with a registry from copy B turns a clean abort into a failure: `other copy exit 1 ['aborted "slow": This operation was aborted']`. The same-copy control run exits `0 []`. The same applies to any custom `Startable`, whose abort contract is not documented.
- **Fix:**
  - In `isAbort`, check `cause?.name === "ContainerError" && cause.code === "aborted" && !cause.disposeErrors?.length` instead of `instanceof`.
  - README, "Publishing a module": list `@elysian/di` in `peerDependencies`.
  - Document that a `Startable` must reject with `signal.reason`, an `AbortError`, or a `ContainerError` with code `aborted`.

### WL-3, Nit

- **Scope:** `NewKey` (`[K] extends [keyof Provides]`).
- **Finding:** After `include(flag ? a : b)`, where `a` provides `x` and `b` provides `y`, the call `.value("x", 3)` type-checks, because `keyof (A|B)` contains only the shared keys. At runtime it throws `TypeError "x" is already provided`. `include` itself is safe, because it distributes over `M` and catches the duplicate.
- **Fix:** Use `type AnyKey<T> = T extends unknown ? keyof T : never` and test `[K] extends [AnyKey<Provides>]`.
  - The type error appears as expected.
  - Cost on the required chain shape (object-valued factories that each add a need, then a host and an include):
    - 60 steps: 140,077 → 147,264 instantiations (+5.1%); check time 0.052 s → 0.052–0.056 s.
    - 200 steps: 1,179,297 → 1,259,284 (+6.8%); check time 0.84 s → 0.85 s.

### WL-4, Nit

- **Scope:** `AddNeeds` gate (`[Needs & More] extends [never]`).
- **Finding:** The "conflicting types" sentence only fires when the intersection collapses to `never`, which happens with literal types. With `{port: number}` and `{port: string}` you instead get "port is read but never provided" at start, or "port has the wrong type for this module" at the host. The README's own definition ("types nothing satisfies at once") covers this case.
- **Fix:** Gate on `[Conflicting<Needs, More>] extends [never] ? Needs & More : {…sentence…}`.
  - Both cases then give "is read with conflicting types". Readers whose types can intersect (`Pick<Db,"q">` and `Db`) still pass.
  - Cost: 60 steps +8.7% instantiations, check 0.052 → 0.058 s. 200 steps +10.6%, check 0.84 → 0.93 s. The gate is in the return type, not in parameter position.
  - [INFERENCE] Many readers of the same need would cost more; I did not measure that.

### WL-5, Nit

- **Scope:** Extension model (`override`, `in out`, README "Limits").
- **Finding:** An integration package can only ship a module. Measured failures:
  - No generic registry helper type-checks (see the WL-extensibility row).
  - Patching `NewKey` with `NamedKeys` makes the `Registry<any, any>` case compile, but the result is `any`, so nothing stays typed. Cost: +16% / +21% instantiations. Not worth it.
  - Wrapping an existing key (tracing, a caching decorator) has no path, because `override` takes a value and cannot see the original.
- **Fix:** No code change. In the README, state "extensions are modules; a module needs the key it wraps under another name (`rawDb`) and provides `db`".

### WL-6, Nit

- **Scope:** `Serve` and `ServeCleanup` in `main.ts`.
- **Finding:** The library uses `Symbol.(async)Dispose` everywhere except in `serve`. Returning Node's `http.Server`, which implements `[Symbol.asyncDispose]`, is a type error: `Server … is not assignable to … void | ServeCleanup`. When no type check runs, the server is never closed (`server closed? false`).
- **Fix:** Also accept `Disposable | AsyncDisposable` as the return value and dispose it in place of calling the cleanup. Additive.

## Top 3 improvements

1. WL-1: give each provider a frozen deps snapshot. This protects the container contract and removes a Limits bullet, for under 4 ms per start.
2. WL-2: check aborts by shape, and document peer dependencies and the `Startable` abort contract. Without this, published modules and custom startables break.
3. WL-3 and WL-4: one rule each for union keys and clashing reads. Measured cost is +5–11% instantiations and at most +10% check time on 60- and 200-step chains.

## Keep

- `/main` is a separate entry point. The core never touches `process`, and the shared `errors.js` chunk keeps the core tree-shakable.
- `Startable` / `RunSource` let any `{ start }` object run.
- The `runMain` forced-exit messages were the same on all three runtimes.
- `ContainerError` messages leave out non-`Error` causes (`{"code":"buildFailed","key":"x",…}`).
- Disposal is idempotent: a second dispose gives the same rejection, and keys stay readable on the frozen container.
- An object provided under two keys is disposed only once (`G disposed 1`).
- `aborted "slow": bye` names the key being built when the abort was seen.
- Positional, options-bag, any/iterable and single-instance-parameter classes get specific error sentences. Diamond includes are rejected with a sentence that tells you how to fix it.

I did not check browser or edge runtimes where `Symbol.asyncDispose` is missing ([INFERENCE]: disposal would silently do nothing), or stdout cut off by `process.exit` on macOS pipes. The scratch directory has been deleted, and nothing in the repo was modified.
