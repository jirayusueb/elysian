## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | What would make it 10                                                                                                                           |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| WL-coupling      | 7          | Core (`container.ts`, `errors.ts`) has no runtime, console, or brand coupling. The couplings are: `console.error` as the default `onError` (`main.ts#L29`); `process.on` and `process.exit` (`main.ts#L114-L123`, isolated in `/main`); the `"SIGTERM","SIGINT"` defaults; the `@elysian` brand in the package name; the Elysia recipe in the README; `engines.node >=24` for the whole package; a consumer `lib` that needs `dom` or `@types/node` for `AbortSignal`. The type errors are English sentences, but that is compile-time only. At runtime the message is `code "key"`, which is neutral. | A neutral package name. The core declared to work on older runtimes. No console default in `run` (the default lives in `runMain` only).         |
| WL-surface       | 8          | Root exports 4 values/types plus 2 error symbols. `/main` exports 2 functions and 4 types. `Registry` has 8 members and `Container` has 4.                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Hard to shrink further. Remove the second creation form (`Registry.module<N>()` vs `new Registry()`) only if modules get a better shape (WL-1). |
| WL-consistency   | 6          | `value/class/factory` are nouns, while `include/override/start` are verbs. `own` duplicates the platform's `DisposableStack.use`. `/main` is a vague subpath name. `stop(undefined)` is a clean stop but `stop(null)` is a failure (probe: `stop(null) code: 1`).                                                                                                                                                                                                                                                                                                                                      | Align names with `DisposableStack`, rename `/main`, and use one stop sentinel.                                                                  |
| WL-contract      | 6          | Good: all-or-nothing start, LIFO dispose, identity dedupe, idempotent dispose, frozen deps. Gaps: `run` collapses errors to `0\|1`; `process.exit` can drop output; `stopTimeout` ignores internal stops; the factory `signal` is never live after start; the deps record leaks later keys, which contradicts the README; `isAbort` swallows unrelated `AbortError`s.                                                                                                                                                                                                                                  | A `run` that reports its errors, a stop deadline for every stop cause, a lifetime signal, and a deps contract the README states correctly.      |
| WL-extensibility | 4          | Changes that need a fork: hiding a module's internal keys, sharing one module between two modules (probe: `diamond: duplicateKey logger`), renaming on include, generic helpers over `Registry<N,P>` (tsc: `'"logger"' is not assignable to NewKey<"logger", N & P>`), build/dispose instrumentation hooks, and scopes or lazy providers (README Limits).                                                                                                                                                                                                                                              | Include deduped by module identity, private module keys or `expose`, and one lifecycle observer hook.                                           |

## Findings

### WL-1, Major

- Scope: `packages/di/src/container.ts#L140-L149`, `#L187-L196`; `README.md` ("Keys are unique across a registry… There is no rename on `include`")
- Finding: All keys share one global namespace, and every key a module registers becomes public. Two reusable modules that both include a shared `logging` module cannot coexist, so third-party feature modules (the core white-label use case) cannot be composed without hoisting and renaming by hand.
- Evidence: Probe `new Registry().include(a).include(b)` where `a` and `b` both `.include(log)` gives `diamond: duplicateKey logger`. The types also reject it (`IncludeError` → `${...} is already provided`).
- Fix: `[BREAKING]` Make `include` idempotent by module identity. In `#collect`, skip a `Registry` instance that was already collected; at the type level, allow overlap when the key types are identical. Optionally add private keys:
  ```ts
  const logging = Registry.module().factory("logger", makeLogger);
  const users = Registry.module<{ db: Db }>()
    .include(logging)
    .class("usersRepo", Repo)
    .class("users", Users)
    .expose("users"); // only "users" reaches the host
  new Registry().class("db", Db).include(users).include(orders); // logging built once
  ```

### WL-2, Major

- Scope: `packages/di/src/container.ts#L203-L204`, `#L258`; `README.md#L309`
- Finding: Every provider gets the same live deps object, so at runtime a class or module can read every key, including host keys outside its declared `N` and keys registered after it. The README's Limits section says the opposite.
- Evidence: README L309: "a class that reads a key registered after it gets `undefined`." Probe: `class Early { peek = () => this.deps.late }` registered before `.value("late", 42)` returns `b lazy-later-key: 42`. `Registry.module<{}>().factory("m", d => Object.keys(d))` returns `module sees: [ "secret" ]`. `c.inject(d => d)` captured before dispose still reads `42` after dispose.
- Fix: Pass each provider `Object.freeze({ ...deps })` as it is at that moment. The cost is O(n²) property copies, which is trivial for the hundreds of keys tsc can check anyway. This makes L309 true. If you keep the shared object instead, correct L309 and state that the types are the only isolation.

### WL-3, Major

- Scope: `packages/di/src/container.ts#L119-L124`
- Finding: `.class()` with an ordinary third-party constructor that takes positional arguments produces a wall of unreadable type errors instead of the library's own sentence errors. A white-label host registers foreign classes all the time.
- Evidence: `class Redis { constructor(readonly url: string) {} }`, then `r.class("redis", Redis)` gives `` '`provide ${string} before redis` | `provide ${(() => string) & string} before redis` | `provide ${((pos: number) => string) & string}…` `` (the keys of `String.prototype`). A two-parameter constructor gives the raw `new (deps: never) => unknown … Expected 2 or more`.
- Fix: Constrain with `C extends new (deps: infer D extends object) => unknown`. In every other case, return the sentence `"a class takes one deps object: use factory()"`.

### WL-4, Major

- Scope: `packages/di/src/main.ts#L26-L44`
- Finding: `run` claims to be process-neutral, but its only result is a POSIX exit code (`0 | 1`). The errors go to a side channel whose default is `console.error`. Hosts such as test harnesses, workers, or a supervisor that embeds several apps get no error values back unless they wire `onError` themselves.
- Evidence: `Promise<0 | 1>`, plus `{ signal, onError = console.error }`.
- Fix: `[BREAKING]` Return the facts, and map them to an exit code in `runMain` only:
  ```ts
  const { errors } = await run(source, serve, { signal }); // errors: unknown[]; [] = clean
  // runMain: errors.forEach(onError ?? console.error); exit code = errors.length ? 1 : 0
  ```

### WL-5, Major

- Scope: `packages/di/src/main.ts#L114-L123`
- Finding: `runMain` always ends with `process.exit(code)`. Node documents that this exits "even if there are still asynchronous operations pending including I/O to process.stdout", so async loggers or telemetry flushed from `onError` or from disposers can lose their last lines. The signal listeners are also never removed.
- Evidence: `return process.exit(await run(...))`.
- Fix: Set `process.exitCode = code`, remove the listeners, and arm an `unref`'d forced `process.exit(code)` after a grace period. Keep the hard exit for the second signal and for `stopTimeout`.

### WL-6, Major

- Scope: `packages/di/src/main.ts#L98`, `#L113-L119`
- Finding: Only an OS signal arms `stopTimeout`. A stop that starts inside the app, through `stop(error)` or a failing `serve`, followed by a disposer that hangs, keeps the process alive forever even though the host configured a deadline.
- Evidence: The `setTimeout(() => process.exit(1), stopTimeout)` call exists only inside `onSignal`. The internal `stopper` in `run` (`main.ts#L31`) never reaches it.
- Fix: Move the deadline into `run` (`run(..., { signal, stopTimeout })`). It then starts on any stop cause and reports a timeout error. `runMain` just forwards it. This also gives non-process hosts a dispose deadline.

### WL-7, Major

- Scope: `packages/di/src/container.ts#L3-L6`
- Finding: `FactoryContext.signal` only fires during start. A factory that starts long-lived work (a poller, a queue consumer, a stream) must create its own `AbortController` and a `defer`. `signal` is the obvious name for that job, and here it quietly fails to do it.
- Evidence: The probe aborted the factory signal after `dispose()` and printed `false`. The doc comment says "it never fires after the container started."
- Fix: `[BREAKING]` semantics. Make it a lifetime signal: abort it on start failure and at the beginning of `dispose()`, before the disposers run. Today's behaviour is a subset of that, so start-time code keeps working.

### WL-8, Nit

- Scope: `packages/di/src/errors.ts#L46-L58`
- Finding: Once the signal has aborted, `isAbort` treats any error named `AbortError` as a clean stop. A real failure that happens to coincide with a shutdown is dropped: `onError` is not called and the exit code is 0.
- Evidence: In the probe, a factory aborts the outer controller, then throws an unrelated `new DOMException("upstream timeout","AbortError")`. The result is `exit code … 0`, and `onError` was never called.
- Fix: Accept `cause === signal.reason || cause?.cause === signal.reason`. Node's `AbortError` carries `cause = reason`, as the existing comment says. Drop the name check.

### WL-9, Nit

- Scope: `packages/di/src/container.ts#L13`; `package.json#L12-L15`; `packages/di/src/main.ts#L40-L44`
- Finding: Three naming and contract inconsistencies:
  - `own(x)` is the platform's `DisposableStack.prototype.use(x)` under a new name. The library already copied `defer` from the same API.
  - `@elysian/di/main` names a file, not a role.
  - The stop sentinel is `undefined` (`stop(null)` is a failure, probe exit 1).
- Evidence: `readonly own: <T>(value: T) => T` sits next to `defer`, and `"./main"` is the export key.
- Fix: `[BREAKING]` Rename `own` to `use`, or document it as `DisposableStack.use`. Rename `/main` to `/process`. Make `stop()` take no argument and add a separate `fail(error)`.

### WL-10, Nit

- Scope: `package.json#L2`, `#L21-L23`; `README.md` (the "Recipe: Elysia" section and the brand)
- Finding: The library is framework-neutral, but its name and docs tie it to Elysia. `engines >=24` covers the whole package, although by my reading only `main.ts` uses very new APIs (`Promise.try`, `Promise.withResolvers`). That reading is a guess: I did not test the core on Node 20 or 22.
- Evidence: `"name": "@elysian/di"`, `"node": ">=24"`.
- Fix: Use a neutral package name, or keep the scope but move the Elysia recipe below the neutral ones (that part is already fine). Verify that the core runs on Node 20+ and state the minimum per entry point.

## Top 3 improvements

1. Make `include` idempotent by module identity and add optional `expose` for private keys (WL-1). Expected impact: WL-extensibility 4 → 6.
2. Make `run` return its errors and take `stopTimeout` for any stop cause, and have `runMain` use `exitCode` (WL-4, WL-5, WL-6). Expected impact: WL-contract 6 → 8, WL-coupling +1 (the console default moves into `runMain`).
3. Pass per-provider deps snapshots and use a lifetime `signal` (WL-2, WL-7). Expected impact: WL-contract +1, and README L309 becomes true.

## Keep

- Process coupling is quarantined: `run` never touches `process`, and only `runMain` does, behind its own subpath.
- The ownership model: owned vs borrowed, dispose-once by identity, LIFO rollback with `suppressed`, idempotent `dispose()`.
- The immutable `Registry`, whose compile errors are written as fix-it sentences (`provide db before this module`).

I did not check tree-shaking or bundle size, did not check Deno or Windows signal behaviour, did not run the test suite, and did not test the core on Node versions below 24. The positional-constructor error and the `isAbort` false positive are the findings most likely to bite real white-label users.
