## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                 | What would make it 10                                                                                                     |
| ---------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| WL-coupling      | 8          | Core (`index`) imports no framework or runtime. I counted 3 soft couplings in core: the `@elysian` scope, an Elysia idiom in JSDoc (`container.ts#L365`), and the English `TypeError` text (`#L280-281`). `/main` has 5: `process` (`main.ts#L572-579`), `console.error` as the default sink (`#L478`), POSIX signal names (`#L565`), the exit-code `number` returned by `run`, and a runtime floor from `Promise.try`/`AbortSignal.any`. | Make the `Container` constructor and JSDoc neutral, and add a non-Elysia recipe. `/main` can stay as the process adapter. |
| WL-surface       | 8          | 12 public symbols, 6 per entry point. Generic params per signature: Registry 2, value/class/factory 2, include/override/get/inject/run/runMain 1, about 1.4 on average. The `Container` constructor is public in the published types (`dist/container.d.ts#L62-63`).                                                                                                                                                                      | Make `Container` type-only and the `suppressed` array readonly.                                                           |
| WL-consistency   | 6          | `value`/`class`/`factory` are nouns that take `(key, x)`. `include`/`override`/`start` are verbs. `override` accepts only a value, while a provider can be a class or a factory. There are two ways to construct: `new Registry()` and `Registry.needs<N>()`.                                                                                                                                                                             | `override` should take the same shape as `factory`.                                                                       |
| WL-contract      | 6          | The `reason` codes, rollback order and `suppressed` are well documented. Three rules are broken: the deps object is shared and writable (probe), `defer`/`own` throw a `TypeError` outside the "one error type", and `run` returns only 0 or 1.                                                                                                                                                                                           | Make the deps record read-only and frozen, and state every exception type the API can throw.                              |
| WL-extensibility | 4          | A module cannot let the host choose the key names it needs (tsc probe). There is no rename on `include`. `override` cannot build a fake from deps. A factory's result is always owned. There is no hook to trace build or dispose.                                                                                                                                                                                                        | Make needed keys parameterizable, use a factory-shaped `override`, and add an opt-out from ownership.                     |

## Findings

### WL-1, Major

- Scope: `packages/di/src/container.ts#L209-226`, `#L368-370`
- Finding: Every class, every factory and `inject()` get the same live, writable deps record. Any consumer can change what every other consumer and `get()` see, and can read keys it never declared, including keys registered after it. The library promises one instance per key, but this record breaks that promise.
- Evidence: A probe class `Spy` with `(deps as any).a = 999` in its constructor made `get a after Spy mutation: 999`. Then `c.inject((d:any)=>{d.a=42})` made `get a after inject mutation: 42`. Also `Reader sees later key 'secret': s3 [ "a","spy","r","secret" ]`, and `c.get("r").deps === c.inject(d=>d)` is `true`.
- Fix: Define each key as it is built so it cannot be written or deleted, and freeze the record when start finishes. The change is a few lines and not breaking, except for code that already mutates the record.
  ```ts
  const [value] = await acquire(
    key,
    provider,
    deps,
    starting.signal,
    disposals,
  );
  Object.defineProperty(deps, key, { value, enumerable: true });
  // after the loop:
  Object.freeze(deps);
  ```

### WL-2, Major

- Scope: `packages/di/src/container.ts#L46-48`, `#L110-113`, `#L144-153`. README "Feature modules": "There is no rename on `include`".
- Finding: Keys form one global string namespace, and a module cannot be told which key names to use. If a vendor or shared module provides `logger` and the host already has one, the host can only fork the module. A module whose _needed_ key is generic fails even when the key it _provides_ is a literal.
- Evidence: `<K extends string>(key: K) => Registry.needs<{}>().value(key, …)` gives `TS2345: Argument of type 'K' is not assignable to parameter of type 'NewKey<K, {}>'`. The only way through is the undocumented cast `.value<K, Logger>(key as never, …)`. `Registry.needs<Record<K, object>>().class("repo", Repo)` gives `'"repo"' is not assignable to parameter of type 'NewKey<"repo", Record<K, object>>'`. At runtime the collision reports `duplicateKey logger`.
- Fix: The cheap fix is to document the explicit-generic pattern for keys a module provides. For needed keys, there is the alternative `[BREAKING]` design below. The strongest argument against it is that it breaks the rule that property name equals key inside the module, so the module's providers need a remapped view of the deps.
  ```ts
  host.include(vendorModule, { rename: { logger: "vendorLogger" } });
  ```

### WL-3, Major

- Scope: `packages/di/src/index.ts#L1-6`, `packages/di/src/container.ts#L345-352`, `packages/di/dist/container.d.ts#L62-63`
- Finding: `Container` is exported as a value, and the `@internal` constructor still appears in the published `.d.ts`. Anyone can create a container that skips start, ownership and disposal, and the internal shape `(deps, disposeAll)` becomes public API.
- Evidence: `new Container<{x:number}>({x:5} as any, async()=>[])` gives `forged container: 5 true`. In the repo, `Container` is only used as a type (`types.test.ts#L2,220`).
- Fix: `[BREAKING]` Use `export { type Container }`. If a runtime brand is ever needed, add a static `Container.is(x)` and do not expose the constructor.

### WL-4, Major

- Scope: `packages/di/src/container.ts#L155-163`. README Limits: "no `useClass`-style overrides".
- Finding: `override` takes only a ready value, so it does not match `factory`/`class`. An end-to-end test fake that needs other keys, async setup or cleanup, such as an in-memory DB that depends on `config`, has to be built outside the registry. The container never disposes it.
- Evidence: `const provider = { build: () => value, awaits: false, owned: false };`
- Fix: `[BREAKING]` Give `override` one form, the same shape as `factory`, and dispose its result like a factory's. A plain fake becomes `() => fake`.
  ```ts
  override<K extends keyof P & string>(key: K, make: (deps: N & P, ctx: FactoryContext) => PublicShape<P[K]> | Promise<PublicShape<P[K]>>): Registry<N, P>
  ```

### WL-5, Nit

- Scope: `packages/di/src/container.ts#L135-142`, `#L304-311`
- Finding: Ownership is fixed by which method registers the key. There is no async provider whose result is borrowed. A factory that fetches an object owned by an SDK, such as `await sdk.getPool()`, gets that object disposed.
- Evidence: For `factory("pool", () => shared)`, after `dispose()` the probe printed `shared closed by container: true`.
- Fix: `[BREAKING]` Option: factory results are borrowed unless passed through `own()`. This also removes the alias special case from `#seen`. The argument against it: a user who forgets `own()` leaks the resource, and `class` would still be owned implicitly. At minimum, document the workaround (`.value(key, await sdk.getPool())` in the composition root).

### WL-6, Nit

- Scope: `packages/di/src/errors.ts#L37`, `packages/di/src/container.ts#L278-282`
- Finding: The doc says "Every failure of a registry or a container" is a `ContainerError`, but a late `defer`/`own` throws a plain `TypeError`. A host that dispatches on `instanceof ContainerError` misses this case.
- Evidence: The probe printed `4 TypeError defer() and own() of "k" work only while its factory runs`.
- Fix: Narrow the doc on `errors.ts#L37` to "every rejection of start/dispose and throw of get/inject". Keep the `TypeError`, since this is a programmer error.

### WL-7, Nit

- Scope: `packages/di/src/errors.ts#L22`
- Finding: `suppressed` is a mutable public array, so a consumer can corrupt it. A probe even pushed the error into itself. It is also a second convention next to the platform's `SuppressedError`, which `await using` already produces around it.
- Evidence: `e8.suppressed.push(e8)` gives `self-suppressed len 1`. `typeof SuppressedError` is `function` on Bun.
- Fix: Type it as `readonly suppressed: readonly ContainerError[]`, and push internally through a module-private helper or a cast.

### WL-8, Nit

- Scope: `packages/di/src/main.ts#L475-505`, `#L579-581`
- Finding: `run` returns a process exit code (0 or 1) even though it is the API that "never touches `process`". It merges start, serve and dispose failures into one code. `runMain` always calls `process.exit`, so the host cannot flush async logs after dispose.
- Evidence: The probe gave `codes: 1 1 [ "buildFailed", "disposeFailed" ]`.
- Fix: Keep this. `run` plus about 10 lines of the host's own signal code is the escape hatch. Document it as the white-label path, and make `onError` the only source of detail.

### WL-9, Nit

- Scope: `packages/di/src/errors.ts#L38-49`
- Finding: `isAbort` treats any `AbortError` as a clean stop once the start signal has aborted, even an error from an unrelated signal such as a fetch timeout. When that happens, `run` exits 0.
- Evidence: A factory that aborts the start signal and then throws its own `AbortError("other timeout")` gives `abort class: aborted`.
- Fix: Accept only `cause === signal.reason`, or a `ContainerError` with `aborted` and an empty `suppressed`. Drop the name heuristic, or document it as intended.

### WL-10, Nit

- Scope: `packages/di/src/container.ts#L365`, README "Recipes" and "Running a process"
- Finding: Core JSDoc teaches the Elysia idiom (`app.use(container.inject(todosController))`), the only framework recipe is for Elysia, and the `runMain` example uses `Bun.serve`. A Hono, Express or worker user sees no example for their stack.
- Evidence: JSDoc text `e.g. a controller: \`app.use(container.inject(todosController))\``
- Fix: Use a neutral JSDoc, `container.inject(({ db }) => makeHandler(db))`, and add one `node:http` or `fetch`-handler recipe.

### WL-11, Nit

- Scope: `packages/di/src/main.ts#L478`, `#L531`
- Finding: The default error sink is `console.error`, and there is a hard-coded English fallback, `"serve threw undefined"`. Both are output a host did not choose.
- Evidence: `{ signal, onError = console.error }: RunOptions = {}`
- Fix: These are acceptable for a process adapter. Document that every library output goes through `onError`.

## Top 3 improvements

1. WL-1: Make the deps record read-only and freeze it. This closes the identity and ownership hole and moves WL-contract from 6 to 8.
2. WL-4 plus WL-3: Give `override` the same shape as `factory`, and make `Container` type-only. This moves WL-consistency from 6 to 8 and WL-surface from 8 to 9.
3. WL-2: Document how a module can take a host-chosen key, or add rename on `include`. This moves WL-extensibility from 4 to 6 or more.

## Keep

- Core has zero framework or runtime dependencies, and the process-specific `runMain` lives in a separate `/main` subpath.
- `ContainerError` uses stable machine-readable `reason` codes and the message `reason "key": cause` for Error causes only, so a host can map errors to its own wording.
- Disposal uses the standard `Symbol.dispose`/`asyncDispose` and `await using`, and rollback disposes in reverse order.

I did not check the tree-shaking numbers or Deno support for `process.on("SIGTERM")` (a guess). I also did not check the `Symbol.asyncDispose` fallback on runtimes that lack it.
