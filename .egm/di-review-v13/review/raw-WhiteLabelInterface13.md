## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                        | What would make it 10                                                                                                                                                                                  |
| ---------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| WL-coupling      | 6          | 8 couplings, listed below                                                                                                                                                                                                                                                                                                                                                                                                                                        | Cross-copy `include` gets a type sentence. A published module is one facade key. `run` stops through a platform `AbortController`, not a library callback.                                             |
| WL-surface       | 8          | 14 exports: index has 6 (`Registry`, `Container`, `ContainerOf`, `FactoryContext`, `ContainerError`, `ContainerErrorCode`), main has 8. `Registry` has 6 methods, `FactoryContext` has 3 members, there are 3 error codes. Bundle: Registry-only use is 3574 B min (1588 gz). `run` alone is 1570 B (753 gz) and does not pull in `Registry`.                                                                                                                    | Drop `RunSource` and the `(stop) => source` form (WL-2): 13 exports and one fewer concept.                                                                                                             |
| WL-consistency   | 7          | The two stop channels disagree (WL-2). README tells vendors to prefix every need, but its own `stop` example leaves `stop` unprefixed (WL-5). Runtime messages quote keys (`"db" is already provided`) and type sentences do not (minor).                                                                                                                                                                                                                        | One stop channel. Examples follow the prefix rule.                                                                                                                                                     |
| WL-contract      | 7          | `signal.abort(new Error)` gives exit 0 and never calls `onError` (probe). A second package copy gives a cryptic type error (probe). The README child recipe exposes the child's inputs and its disposer (probe). Strong points: start is all-or-nothing, dispose runs newest first, errors carry codes.                                                                                                                                                          | Fix WL-1, WL-2 and WL-3.                                                                                                                                                                               |
| WL-extensibility | 5          | These need a fork today: lazy, transient or scoped lifetimes; rename or namespace on `include`; decorating a key a module provides; typed generic helpers or framework sugar over `Registry` (subclasses are not kept, and a generic `Registry<N,P>` or `Registry<any,any>` cannot add keys, see the GenericRegistry error in the probe); `override` with a factory (a fake that reads deps or needs disposal); per-key build hooks for tracing; parallel start. | Keep the scope small on purpose. Document the "module factory + include" plugin pattern as the only extension point (README does this partly). The cross-copy fix (WL-3) is the one gap worth closing. |

**WL-coupling list**

1. Package identity. The `#providers` brand makes vendor and host need one copy, both at the type level and at runtime.
2. Keys form one global namespace. Vendors must prefix every key, and the host writes one alias factory per need. `include` has no rename.
3. No diamonds. A module that includes a shared module cannot be included next to another module that does the same (`db is already provided: include a shared module once…`, probe). The host has to assemble the transitive set of shared modules itself, like npm peerDependencies. This is defensible and the error explains it.
4. A class's constructor property names are the container's key names.
5. Every internal key of a vendor module becomes host-visible. It shows in `ContainerOf`, the override surface, every later `class()` deps copy, and `JSON.stringify(container)` (probe: `{"secret":"s3cr3t",…}`).
6. `runMain` depends on `process` globals and calls `process.exit`.
7. Ending a run from a provider depends on the `(stop) => source` callback plus a `stop` key convention.
8. `isAbort` recognises a `ContainerError` by `name === "ContainerError"` (errors.ts:47). Any other library's error with that name and `code: "aborted"` would count as a clean stop (guess, not probed).

## Findings

### WL-1, Major

**Scope:** README.md:220 "Isolating a vendor module".

**Finding:** The recipe returns the whole child container as `payments`. Every reader of `payments` then gets the child's inputs (`apiKey`, a secret) and its `[Symbol.asyncDispose]`, so any consumer can dispose a resource the host owns while the host is still running. This is the README's only encapsulation recipe, and it leaks exactly what it is meant to hide.

**Evidence:** probe printed `G: child keys [ "apiKey", "charge" ] function`. Calling `c.payments[Symbol.asyncDispose]()` from the consumer ran the child's `defer` before the host disposed.

**Fix (docs only):**

```ts
.factory("payments", async ({ stripeKey }, { signal, own }) => {
  const child = own(await new Registry().value("apiKey", stripeKey).include(paymentsModule).start({ signal }));
  return { charge: child.charge };
})
```

`own` still disposes the child, because the facade it returns has no disposer. Also state the cost: the host can no longer `override` the vendor's internal keys.

### WL-2, Major [BREAKING option]

**Scope:** main.ts:76-88 (`run` signal and `stop`); main.ts:195 (`RunMainOptions` omits `signal`); `RunSource`.

**Finding:** `run` has two stop channels that disagree. `stop(error)` exits 1 and calls `onError`. `options.signal.abort(error)` exits 0 and the error is silently dropped. `serve` also cannot end the run itself: a batch job has to use the `(stop) => registry.value("stop", stop)` form and read `stop` back from the container. The callback form also forces extra machinery and its comments: `RunSource`, `StartableOf`, `startableOf`, and the "a class with a static `start`" disambiguation.

**Evidence:** probe `ac.abort(new Error("broker lost"))` printed `abort(Error) -> 0 0`, that is exit 0 and zero `onError` calls.

**Fix:**

- **Minimal, non-breaking:** treat an `options.signal` abort reason that is an `Error` and not an `AbortError` as a failure. Report it through `onError` and exit 1.
- **Full [BREAKING]:** delete `RunSource` and the `(stop) => startable` form. `run` and `runMain` accept `signal`, and an `Error` reason means failure. Modules depend on a platform `AbortController`, and `serve` closes over it. Migration in one line: `run((stop) => r.value("stop", stop), serve)` becomes `const stop = new AbortController(); run(r.value("stop", stop), serve, { signal: stop.signal })`, and modules call `stop.abort(error)`.
- **Counter-argument:** sorting failures by the type of the reason is implicit, while `stop(error)` is explicit. It does match how `fetch` and streams treat `signal.reason`.

### WL-3, Major

**Scope:** container.ts:115 (`include<M extends Registry<any, any>>`).

**Finding:** A module built by a second copy of the package gets a good runtime sentence but a cryptic type error. The type error is the one vendors hit first, in the editor.

**Evidence:** `t2.ts(8,37): … not assignable to parameter of type 'Registry<any, any>'. Property '#providers' in type 'Registry' refers to a different member that cannot be accessed from within type 'Registry'.` At runtime the same call throws `this module comes from another copy of @elysian/di: list it in peerDependencies and dedupe` (probe).

**Fix:** loosen the constraint to `M extends object` and make the parameter's false branch the same sentence. I patched a scratch copy this way and it printed `…not assignable to parameter of type '"this module comes from another copy of @elysian/di: list it in peerDependencies and dedupe"'`, while a normal include still type-checked. Refine it with `M extends { start(...a: any): any } ? <copy sentence> : "include() takes a Registry"`. Type cost of this change: not measured. Run `types.test.ts`.

### WL-4, Nit

**Scope:** README.md:159 "Publishing a module".

**Finding:** The recommended plugin shape exposes vendor internals (`stripeClient`) as host keys. They pollute the namespace, can be overridden, are copied into every later `class()` deps object, and get serialized with the container (coupling item 5).

**Evidence:** the README example provides both `stripeClient` and `stripeCharge`. The probe printed the full JSON of the container, secrets included.

**Fix (docs):** make the default plugin shape one facade key per vendor. Build the internals inside that one factory with `own`. Keep the split-module shape only for "the host must wrap the client".

### WL-5, Nit

**Scope:** README.md:391 (`queueModule` needs an unprefixed `stop`).

**Finding:** This contradicts the rule at :159 that a shared module prefixes every key it provides or needs. Two vendors that both need `stop` with different types would conflict.

**Evidence:** README text.

**Fix:** name it `queueStop`, or remove the issue entirely with WL-2.

### WL-6, Nit

**Scope:** container.ts:130.

**Finding:** The brand string `@elysian/di` appears in a runtime message. A white-label re-export would show it to its own users.

**Evidence:** grep; it is the only occurrence.

**Fix:** accept it, or reword to "another copy of this DI package (check peerDependencies)".

### WL-7, Nit

**Scope:** README Limits; generic helpers.

**Finding:** A function that takes "any registry providing at least `db`" is impossible because `in out` variance makes `Registry` invariant. The error is noisy, and its elaboration even points at `value(...).class(...)`.

**Evidence:** probe `needsDb(new Registry().value("db",1).value("x",2))` printed `The types returned by 'value(...).class(...)' are incompatible … { readonly [x: string]: any; }`.

**Fix:** none in code. The variance is right. The Limits section already says to use a module and `include`.

## Top 3 improvements

1. **WL-2:** one stop channel. At minimum, report `signal.abort(Error)` as exit 1. Better, replace `(stop) => source` with a platform `AbortController` [BREAKING].
2. **WL-1:** in the child-container recipe, return a facade, not the child container.
3. **WL-3:** give a second package copy a type sentence through `include<M extends object>`. Verified on a scratch copy.

## Keep

- `@elysian/di/main` depends only on the `Startable` shape and `isAbort`. `run` bundles without `Registry` (1570 B min).
- Declaration emit for vendor modules is clean and readable: `Registry<{ stripeLogger: Logger }, { readonly stripeClient: StripeSdk } & …>`. Hand-annotated module types type-check for `isolatedDeclarations` users.
- Start is all-or-nothing. A factory that ignored the abort is named as the key (`aborted "slow": bye`). Later keys are not built. Earlier keys are disposed.
- Dispose order is newest first. The first failure is on top and the rest are in `disposeErrors`. A non-`Error` cause never enters the message. Dispose is idempotent and returns the same promise.
- Ownership: identity dedupe means an aliased key disposes once (probe: once). `value` and `override` are never disposed.
- The `class()` guards against third-party misuse: options bags, positional args, iterables and abstract classes. Diamonds and vendor need clashes fail loudly with fix sentences, at the type level and at runtime.
- `serve` rejects a returned non-function at runtime (exit 1) and at the type level (TS2322).
- `runMain` on Node 26: SIGTERM ran cleanup, then disposed, then exited 0. A throwing `serve` exited 1 after disposing. A hung cleanup hit `stopTimeout` and exited 1 with an error named `TimeoutError`.

I did not check Deno, type-check cost of the four chain shapes or of the WL-3 change, the full test suite, or the `stopTimeout` path where the cleanup hangs and `run` (not `runMain`) leaves the container undisposed in the background. WL-2's full option is breaking for every `(stop) => source` user.
