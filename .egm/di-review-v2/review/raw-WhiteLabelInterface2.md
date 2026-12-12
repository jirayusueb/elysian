## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | What would make it 10                                                                                                                       |
| ---------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| WL-coupling      | 7          | **Core: 2 couplings.** It needs the native `AsyncDisposableStack` and `SuppressedError` globals (`container.ts#L306`, `#L431-L445`). MDN marks `AsyncDisposableStack` "Limited availability… not Baseline" ([MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/AsyncDisposableStack)). `AbortSignal`/`AbortController` are web standards and fine. The core has no Elysia, Bun, `process` or console. **`/main`: 4 couplings:** `process.on`, `process.exit`, the `NodeJS.Signals` type in the published d.ts, and `console.error` as the default. **Brand:** only the `@elysian` scope and the Elysia recipe in the README. | Use an internal release stack instead of the native one. Make `/main` types type-check without `@types/node`. Make `run` silent by default. |
| WL-surface       | 8          | 13 exports: 7 from core (`Registry`, `Container`, `ContainerError`, `ContainerOf`, `Own`, `Scope`, `ContainerErrorReason`) and 6 from `/main`. `Registry` has 7 members and `Container` has 3 plus `asyncDispose`. A signature has at most 3 generics (`class<K,V,D>`, `include<N2,P2,R>`). Parameter types are intersected with string-literal error types. `Container`'s constructor is public in the d.ts.                                                                                                                                                                                                                                                    | Export `Container` as a type only. Fold `override` into the three verbs.                                                                    |
| WL-consistency   | 6          | `value`, `class` and `factory` share `(key, x, { dispose })`. `include` takes its rename map as a bare second argument. `override` is a fourth verb that takes only a value. `factory` gets `(deps, scope)`, `serve` gets `(container, signal)`, and `RunSource` passes `shutdown` through a curried `(shutdown) => registry`. The default owner differs by verb.                                                                                                                                                                                                                                                                                                | One option bag per verb (`{ dispose, replace }`) and one context object for `factory` and `serve`.                                          |
| WL-contract      | 6          | Good: the `reason` codes are stable, `dispose` is idempotent, rollback runs in reverse, and `suppressed` keeps its order. Holes: rollback crashes on an error that is not a `ContainerError` (probe 1). The `aborted` key is wrong (probe 3). A module's deps behave differently when renamed (probe 10). `scope.signal` gives no lifetime signal. `run` returns a process exit code.                                                                                                                                                                                                                                                                            | Normalize every failure to `ContainerError`. Make `scope.signal` a lifetime signal. Make `run` return its failures.                         |
| WL-extensibility | 4          | Without forking you cannot: observe build or dispose per key; override a key with a `factory` or `class`; list the keys of a registry or container; register keys from a loop (probe: TS2345 `"a key must be one string literal"`); or report a failure from `serve` after it has returned.                                                                                                                                                                                                                                                                                                                                                                      | Add `replace` on the verbs, one `observe` hook on `start`, `shutdown` in the `serve` context, and a documented pattern for dynamic keys.    |

## Findings

### WL-1, Major

- Scope: `packages/di/src/container.ts#L284-L297`, `#L397-L403`
- Finding: The rollback assumes that every error is a `ContainerError`. When the disposer lookup throws (a Proxy client or a throwing getter), or `isAbort` reads a throwing `name`, the code throws a `TypeError`. That `TypeError` replaces the original error, and nothing that was already built gets closed.
- Evidence: `const failure = error as ContainerError; … failure.suppressed.push(...)`. Probe: `.class("ok", Ok).class("weird", Weird)` where `Weird` has `get [Symbol.asyncDispose]() { throw … }` → `TypeError undefined is not an object (evaluating 'failure.suppressed.push') … closed= []`. `Ok` leaked.
- Fix: Normalize in the catch: `const failure = error instanceof ContainerError ? error : new ContainerError("build", key, \`building "${key}" threw\`, error)`. Or move `owner.adopt`and`isAbort`inside`acquire`'s try.

### WL-2, Major

- Scope: `packages/di/src/container.ts#L305-L307`, `#L430-L445`, `#L453-L456`
- Finding: The core needs the native `AsyncDisposableStack` and `SuppressedError`, which are not Baseline. Then it flattens the `SuppressedError` chain back into an array, so the native stack gives nothing. It also puts `AsyncDisposableStack` into the public d.ts through `Container`'s constructor.
- Evidence: `readonly stack = new AsyncDisposableStack();` and `error instanceof SuppressedError ? [...flatten(error.suppressed), ...flatten(error.error)]`. From `dist/container-*.d.ts:69`: `constructor(deps: Record<string, unknown>, stack: AsyncDisposableStack);`.
- Fix: Replace it with a plain release list:
  ```ts
  const releases: (() => Promise<void>)[] = [];
  async function closeAll(): Promise<ContainerError[]> {
    const errors: ContainerError[] = [];
    for (const release of releases.splice(0).reverse())
      try {
        await release();
      } catch (e) {
        errors.push(e as ContainerError);
      }
    return errors;
  }
  ```
  This removes `flatten` and the two native globals, and should make the bundle smaller (not measured). Keep `[Symbol.asyncDispose]` on `Container`, because `await using` already implies an ERM-capable runtime.

### WL-3, Major

- Scope: `packages/di/src/main.ts#L105-L111`, `#L124`
- Finding: The published `main.d.ts` uses the `NodeJS` namespace, but the package does not depend on `@types/node`. Strict consumers (Deno, Workers, `types: []`, `skipLibCheck: false`) get a type error from the d.ts when they import `@elysian/di/main`.
- Evidence: Probe with `tsc` 7.0.2, `lib: ["esnext","dom"]`, `types: []`: `dist/main.d.ts(20,22): error TS2503: Cannot find namespace 'NodeJS'.`
- Fix: Use `signals?: readonly string[]` (`process.on` accepts a string event), or a local literal union.

### WL-4, Major

- Scope: `packages/di/src/container.ts#L254-L268`
- Finding: Inside a module, `deps` is a plain object when the host includes it as-is, but an empty-target Proxy when the host renames it. A third-party module author therefore cannot predict what `{...deps}`, `Object.keys(deps)`, logging, or a schema-validate-the-deps call will see. Whether the module works depends on how the host included it.
- Evidence: Probe: `Registry.needs<{db:number}>().factory("k", d => ({...d}))` included with `{ db: "main" }` → `get("k")` is `{}`. The shortcut is admitted in the code: `// shortcut: reads and \`in\` only, a spread or Object.keys sees nothing`.
- Fix: At build time, materialize a null-prototype object with one enumerable getter per visible key. Unrenamed host keys pass through, and each `from → to` rename becomes a getter `from` that reads `deps[to]`. Spread and `Object.keys` then behave the same whether or not the host renames.

### WL-5, Major

- Scope: `packages/di/src/container.ts#L3-L15`, `#L478-L490`
- Finding: `scope.signal` only fires while `start()` runs. A factory that starts long-lived work (a poller, an `addEventListener(..., { signal })`, a stream) has no lifetime signal and needs a `defer(() => ac.abort())` for each piece. The platform's own idiom is to tie the signal to the resource's lifetime. On a failed start, the code already does "stop work, then close resources" (`start.abort(failure)` before `close`). `dispose()` does not.
- Evidence: `/** Aborts while \`start()\` runs only; it never fires after the container started. */`
- Fix `[BREAKING]` (semantics): `Container` keeps the start `AbortController`. `dispose()` first calls `abort(new ContainerError("disposed", …))` and then runs the releases. Document `scope.signal` as "aborts when start fails or dispose begins".

### WL-6, Major

- Scope: `packages/di/src/container.ts#L173-L182`
- Finding: `override` only accepts a ready value. A replacement that needs deps, async setup, or a scope (a containerized test database, a white-label tenant's own mailer) means rebuilding the registry or forking. It is also a fourth verb with its own defaults.
- Evidence: `override<K extends keyof P & string>(key: K, value: PublicShape<P[K]>, options?)`. The README says: "no `useClass`-style overrides".
- Fix `[BREAKING]`: delete `override` and add `replace` to the three verbs:
  ```ts
  registry
    .value("db", fakeDb, { replace: true })
    .factory("mailer", async (deps, { signal }) => connectMailpit(signal), {
      replace: true,
    });
  // replace: true ⇒ K extends keyof P, V extends PublicShape<P[K]>; position kept
  ```

### WL-7, Major

- Scope: `packages/di/src/container.ts#L190-L201`, `#L335-L354`
- Finding: There is no extension point for watching the lifecycle. Per-key startup timing, tracing spans, or "what failed to close" metrics all mean wrapping every provider by hand. A host cannot list keys either: there is no `has` or `keys`, and the provider list is private.
- Evidence: `start` accepts only `{ signal }`. `Container` exposes only `get`, `inject` and `dispose`.
- Fix: Add one optional hook, which costs nothing when unused:
  ```ts
  await registry.start({
    signal,
    observe: (e: {
      key: string;
      phase: "build" | "dispose";
      ms: number;
      error?: ContainerError;
    }) => {},
  });
  ```

### WL-8, Major

- Scope: `packages/di/src/main.ts#L5-L12`, `#L14-L30`
- Finding: `run` claims it "never touches `process`", but it returns a process exit code (`0 | 1`) and logs to `console` by default. That shape suits a CLI, not a worker, a test, or an embedding host. `serve` cannot report a failure after it returns, because only `RunSource`'s curried `(shutdown) => registry` receives `shutdown`.
- Evidence: `{ signal, onError = console.error }: RunOptions = {}): Promise<number>`, and `Serve = (container, signal) => …`.
- Fix `[BREAKING]`:
  ```ts
  type Serve<P> = (c: Container<P>, ctx: { signal: AbortSignal; shutdown(error?: unknown): void }) => Teardown | void | Promise<…>;
  run(source, serve, { signal, onError? }): Promise<{ errors: unknown[] }>; // silent by default
  runMain(...) // console.error each error, exit errors.length ? 1 : 0
  ```

### WL-9, Nit

- Scope: `packages/di/src/container.ts#L52-L63`
- Finding: Keys must be single string literals, so a white-label host cannot register plugins in a loop without `as any`. Symbol keys are blocked at the type level, although they work at runtime (probe 7).
- Evidence: Probe: `for (const p of plugins) r = r.factory(p.name, p.make)` → `TS2345: Argument of type 'string' is not assignable to parameter of type '"a key must be one string literal"'`.
- Fix: Add a README "dynamic plugins" recipe (one module per plugin, or one `value("plugins", map)`) so the restriction reads as intended rather than a wall.

### WL-10, Nit

- Scope: `packages/di/src/container.ts#L278`, `#L474-L476`
- Finding: `inject` passes the container's live internal deps object, which is the same object that classes hold. Untyped or third-party code can rewire every consumer.
- Evidence: Probe: `c.inject(d => { d.n = 2 })` → `get("n") === 2`, and `inject(d => d) === a.deps` is `true`.
- Fix: Call `Object.freeze(deps)` after the build loop succeeds.

### WL-11, Nit

- Scope: `packages/di/src/container.ts#L286-L291`
- Finding: When a factory ignores an abort and resolves, `aborted.key` names the key that already finished, not one that was "being built" as the README says.
- Evidence: Probe: `x` calls `ac.abort()` and returns 1 → `reason aborted key x`, and `y` never starts.
- Fix: Throw with the next key that will not run, or document `key` as "the last key that started".

### WL-12, Nit

- Scope: `packages/di/src/container.ts#L453-L456`, `packages/di/src/errors.ts#L9`, `container.ts#L225-L229`
- Finding: Three implementation details and opinions leak into public artifacts:
  - `Container` is exported as a value with a public, forgeable constructor that is only marked `@internal`.
  - `suppressed` is a mutable array.
  - Runtime messages carry the library's advice ("prefix keys by feature, or override() it in tests"). A white-label host shows that text to its own users.
- Evidence: `readonly suppressed: ContainerError[] = [];` and `` `"${key}" is already provided; prefix keys by feature, or override() it in tests` ``.
- Fix: Export `type Container` only. Make `suppressed` a `readonly ContainerError[]`. Keep messages factual (`"${key}" is already provided`) and put the advice in the docs.

## Top 3 improvements

1. WL-1 and WL-2: an internal release list plus normalized failures. Expected impact: WL-coupling 7→9, WL-contract 6→7.5, smaller core bundle (not measured).
2. WL-5 and WL-8: a lifetime `scope.signal`, a `serve(container, { signal, shutdown })` context, and `run` returning its errors. Expected impact: WL-consistency 6→8, WL-contract 7.5→8.5.
3. WL-6 and WL-7: `{ replace: true }` on the verbs instead of `override`, plus one `observe` hook. Expected impact: WL-extensibility 4→7, surface down by one verb.

## Keep

- The core imports no framework, `process` or console; all process handling stays in the `/main` subpath, and `run` is usable without `process`.
- `ContainerError` with a closed `reason` union, `key`, ordered `suppressed`, and non-Error causes kept out of `message`.
- Ownership by identity (borrowed vs owned, closed at most once per container) and reverse-order rollback when a start fails or is aborted.

Not checked: Deno/Workers runtime behavior (only type-level probes), and bundle-size gains from WL-2 (not measured). Risk: WL-5 and WL-6 change behavior, so tests that depend on `scope.signal` staying quiet after start, or on `override`, must be updated.
