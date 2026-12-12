### SC-1, Blocker

**Scope:** Data shape › Ownership, compared with Success criterion 2.

**Finding:** The draft contradicts itself. Data shape says `class` and `factory` results are owned by default, and it removes the `seen` set. Under those two rules, WL-2 happens by default. Criterion 2 says it is impossible without an explicit policy.

A factory `() => shared` registered in two containers gets disposed by whichever container closes first. Inside one container it gets worse than today: `.factory("alias", ({ owner }) => owner)` and `.factory("fromValue", ({ v }) => v)` dispose the shared object twice. Passing a borrowed `value` through a factory silently makes it owned.

The current suite pins the opposite behavior in `container.test.ts:353` ("an instance reached through another key is disposed once"). The draft does not say whether that test is deleted or kept.

**Evidence:** Probe with `AsyncDisposableStack`, calling `use(shared)` twice and then `disposeAsync()`. Output was `shared disposed times: 2` on both Bun 1.4.4 and Node 26.5.

**Fix:** Pick one rule and write it down.

- (a) Rewrite criterion 2 to say that factories are owned by default, an aliasing factory must declare `{ dispose: false }`, and the test at L353 changes to assert a double dispose. That makes the footgun documented behavior.
- (b) Adopt a factory result only if the stack does not already own it. That needs an identity set, which brings `seen` back under a new name.

Either way, the criterion has to be testable as written.

### SC-2, Blocker

**Scope:** Migration ("A class with `onInit` becomes a `.factory` that constructs then initializes"), plus `examples/clean-architecture`.

**Finding:** The suggested migration does not work for `Database` as written.

**Leak or double dispose:**

- A factory that runs `const db = new Database(d); await db.migrate(); return db` leaks the SQLite handle when the migration throws or is aborted. The result never reaches the stack.
- Today `boot` pushes the instance to `managed` _before_ `onInit`, so a failed init still disposes it.
- If the factory instead calls `scope.defer(() => db[Symbol.dispose]())` before migrating, the returned `db` is also owned by default. It is then closed twice.
- The only correct form is `scope.defer` plus `{ dispose: false }`. The draft never mentions that pattern.

**Test harness:**

- `failing-init.ts`, `honoring-init.ts`, `hung-init.ts` and `slow-init.ts` all patch `Database.prototype.onInit`.
- `honoring-init` also requires that the method receives a signal.
- After the change, nothing calls a method named `onInit`. All four preloads become silent no-ops.
- `main.test.ts` would then fail for the wrong reason, or pass vacuously (for example, `slow-init` exits 0 because nothing ever waits).

**Evidence:**

- `database.ts:27` defines `onInit(): void`, and `:31` defines `[Symbol.dispose]`.
- `slow-init.ts:6` reads `Object.getOwnPropertyDescriptor(Database.prototype, "onInit")!`, which throws once the method is renamed.
- Current `container.ts` runs `managed.push(...)` and then `await run(key, "init", …)`.

**Fix:**

- Write the exact migrated `dbModule` into the draft, e.g. `factory("db", async (d, s) => { const db = new Database(d); s.defer(() => db[Symbol.dispose]()); await db.migrate(s.signal); return db; }, { dispose: false })`, or an equivalent `static open()`.
- Rename the target method in all four preloads, and pass `scope.signal` to it.
- Add a test: a factory init that throws after construction must release the resource exactly once.

### SC-3, Major

**Scope:** Errors (`aborted` and `build` rows), Data shape › Signals, `run`/`runMain`.

**Finding:** Two pieces of abort semantics are missing, and the example's e2e tests depend on both.

**Precedence:**

- `failing-init` throws `Error("migration failed")` _after_ SIGTERM, and expects exit code 1 with the message on stderr.
- `honoring-init` throws `signal.reason`, and expects exit code 0 with empty stderr.
- The draft's rule "aborted when the start signal aborted" classifies both as `aborted`.
- Today's rule (`cause === signal.reason || name === "AbortError"` means aborted, anything else means build) is not carried over.
- The draft also does not say _which_ signal's `reason` is meant. The internal derived signal's reason only equals `options.signal.reason` if the implementation forwards it exactly.

**Race or wait:**

- The draft does not say whether `start()` rejects as soon as the signal aborts or waits for the factory currently running.
- `hung-init` ("a second signal while stopping forces exit 1") only passes if `start` waits.
- If `start` races instead, the in-flight factory's result settles after rollback and nothing owns it.
- `slow-init` also requires an abort check _after_ the result is adopted. Without it, the database is neither disposed nor stopped from listening.

**Reject path:** "Detaches when start settles" does not say whether the internal signal aborts when `start` _rejects_ for a build error. Background work that earlier factories started on `scope.signal` would never be told to stop.

**Evidence:** `main.test.ts:57-69`, `71-82`, `84-97` and `99-113`. The current behavior is the catch clause in `container.ts` `run()`.

**Fix:**

- Specify start as sequential and non-racing: adopt the result, then check the signal.
- Classify the error as `aborted` iff `cause === options.signal.reason` or `cause.name === "AbortError"`. Everything else is `build`, even when the signal has already aborted.
- On rejection, abort the internal signal before rollback.

### SC-4, Major

**Scope:** Data shape › Ownership (`AsyncDisposableStack`), Errors (`dispose` row, `suppressed`).

**Finding:** A raw `AsyncDisposableStack` breaks three guarantees the draft keeps, and the draft names none of the workarounds.

1. **Concurrent `dispose()`.** A second `disposeAsync()` resolves at once, while the first is still releasing, and it never sees the error. This regresses `Promise.all([g.dispose(), g.dispose()])` and the re-entrancy test at L332 (`inner[0]` must be the same promise as `outer`).
2. **Error shape.** Errors come out as a nested `SuppressedError` chain of raw thrown values with no key. Every disposer has to be wrapped to produce `ContainerError("dispose", key)`, and the chain has to be flattened into `suppressed[]`. For a plain `dispose()` with N failures, the draft does not say which failure becomes the top-level `ContainerError` and which `key` it carries.
3. **Ownership detection.** Calling `use()` on a value with no disposer throws `TypeError`, for example `use({})`, and also a primitive token such as `"lease"`. So "owned by default" has to be conditional detection, not a plain `stack.use`.

**Evidence (probe, Bun and Node):**

- `p2 first: p2 ok` printed before `slow release done` and `p1 rejected boom`.
- `multi: SuppressedError a SuppressedError b c`
- `use({}): TypeError …`

**Fix:**

- Memoize the dispose promise: `#disposed ??= …`.
- Wrap each pushed disposer with its key.
- Define the order of `dispose()` errors: the first failure is the top-level error, the rest go in `suppressed` in release order.
- Adopt only when a disposer exists or `options.dispose` is set.
- Re-measure the 3279 B budget after adding these.

### SC-5, Major

**Scope:** `Scope.defer`, Errors ("Every rejection … is a ContainerError").

**Finding:** `scope` can be kept and used after its factory returns, and the draft does not limit `defer` to the start phase.

- A `defer` after `dispose()` or after a rollback throws a native `ReferenceError`, which is outside the error contract.
- A `defer` after `start()` resolves is pushed on top of the stack. That release then runs _before_ the releases of later keys that depend on the same key. Reverse-dependency order is silently broken.

**Evidence:** Probe output: `defer after dispose: ReferenceError AsyncDisposableStack.prototype.defer requires that |this| be a pending AsyncDisposableStack object`. Node gives the same.

**Fix:** Make `defer` valid only while its own factory is running. Any later call throws `ContainerError` (reason `disposed`, or a new one), with a test.

### SC-6, Major

**Scope:** `class<K, V, D>` signature, Type errors (DX-1), Success criterion 3.

**Finding:** Inferring `D` from the constructor regresses cases that type-check today, where `cls: new (deps: N & Q) => V`.

- **Optional deps:** a class taking `{ logger?: Logger }` is rejected with `provide logger before "o"`.
- **Generic classes:** `D` falls back to `object`, which gives `Property 'db' is missing in type '{}'`. That is exactly the DX-1 message the redesign set out to remove.
- **Overloaded constructors:** the check runs against the last overload only.

**Evidence:** tsc probe against the draft signature, using the current `Unmet`:

```
TS2345 … '(new (deps: { logger?: … }) => Optional) & "provide logger before \"o\""'
TS2345 … 'typeof Generic' … 'new (deps: object) => Generic<unknown>' … Property 'db' is missing in type '{}'
TS2345 … 'typeof Over' … "provide other before \"ov\""
```

**Fix:**

- Make `Unmet` skip optional keys: `{} extends Pick<W, K> ? never : …`.
- Document that generic and overloaded classes need `.factory`, or an explicit `class<K, V, D>`.
- Add `@ts-expect-error` and positive cases for each of these.

### SC-7, Major

**Scope:** Data shape › Rename, `include` signature (`Rename`, `Renamed` are undefined).

**Finding:** The rename semantics are underspecified in four ways that change behavior.

1. **Non-injective maps.** `{ a: "x", b: "x" }` type-checks and merges into `x: string | number`, then fails only at runtime with `duplicate`.
2. **The "key-mapping view".** This is necessarily a Proxy or a getter object, which conflicts with "no hidden getters". If only `get` is trapped, `{ ...deps }`, `Object.keys` and `in` show host keys while `deps.logger` shows the renamed key. A module would see two different values for one name.
3. **Nested includes.** The draft does not say whether the maps compose inner-first, or whether `override` inside a renamed module and error `key` fields use module or host names.
4. **Lost messages.** When a rename fixes one problem and leaves another (an unmet need plus a clash), the two branded strings intersect to `never`, and the message disappears.

**Evidence:** tsc probe with a natural `Renamed`:

- `const zx: never = zp.x` gave `Type 'string | number' is not assignable to type 'never'`.
- `host.include(mod)` gave `parameter of type 'never'`, with no "provide" or "already provided" text.

**Fix:**

- Require an injective rename map at the type level.
- Define the view's full set of traps, or materialize a per-module copy.
- State that maps compose inner-first and that errors report host keys.
- Join the two branded messages with a tuple instead of `&`.

### SC-8, Nit

**Scope:** `override(key, value: Fake<P[K]>, options?: Own<P[K]>)`.

**Finding:** The `dispose` callback is typed as receiving the real `P[K]`, but it receives the fake. `override("db", { query() {} }, { dispose: (db) => db.sqlite.close() })` compiles and throws at dispose time. `Fake` is also never defined now that `Lifecycle` is gone.

**Evidence:** The draft signature as written.

**Fix:** Use `Own<Fake<P[K]>>` and define `Fake`.

**Verdict:** fix-then-ship. SC-1 and SC-2 must change in the draft before implementation.

I did not check the 3279 B bundle budget, the semantics of `run`/`shutdownTimeout`, or the README criteria. The probe signatures for `Rename`, `Renamed` and `NeedsMet` are my guesses, because the draft does not define them.
