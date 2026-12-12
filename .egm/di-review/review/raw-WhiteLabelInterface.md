## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | What would make it 10                                                                                                     |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| WL-coupling      | 7          | Core (`dist/index.js`) has 0 references to `process`, `console`, `Bun` or `Elysia`. I found 6 couplings: (1) lifecycle found by duck-typing the method name `onInit`; (2) English text built into `message`/`detail` and into the `AggregateError` messages; (3) `JSON.stringify` of thrown objects puts them into messages; (4) the `@elysian` brand in the package name; (5) Elysia in the JSDoc for `Graph.call` and in 4 README examples (quick start, "Without runMain", request scope, NestJS table); (6) `runMain` uses `process.on` SIGTERM/SIGINT, `process.exit` ×3, `process.exitCode` and `console.error`, but only in the `./main` subpath | Lifecycle ownership the user can turn off, neutral docs, and `runMain` that can be configured or lives in its own package |
| WL-surface       | 8          | 6 public symbols: 3 runtime (`Container`, `ResolutionError`, `runMain`) and 3 type (`Graph`, `GraphOf`, `ResolutionReason`). Generic parameters per signature: class 2, methods ≤2 (`<K,V>`, `<N2,Q2>`, `<R,D>`), `runMain` 1. But the emitted d.ts shows 8 internal helpers in hovers (`Shape`, `Lifecycle`, `Managed`, `One`, `New`, `Entry`, `Clash`, `Unmet`) and a public `Graph` constructor                                                                                                                                                                                                                                                      | Strip internals, and give the two-parameter module type a name                                                            |
| WL-consistency   | 7          | `value/class/factory/override` all take `(key, thing)`, but only `factory` has options. `class` cannot take `dispose`, and `override` takes values only. There are two ways to begin a chain: `new Container()` and `Container.needs<N>()`                                                                                                                                                                                                                                                                                                                                                                                                              | The same trailing `{ init?, dispose? }` options on every provider verb, and overrides that accept any provider form       |
| WL-contract      | 5          | `start()` rejects with 3 shapes (probe b). The `signal` given to `start` silently becomes a lifetime signal (probe c). Borrowed results get disposed (probe a)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | One rejection type, a documented meaning for each signal, and an explicit ownership rule                                  |
| WL-extensibility | 4          | Without a fork you cannot: rename or namespace a third-party module's keys, opt out of `onInit` or of disposal, give a test fake a lifecycle, observe start or dispose per key, set a shutdown timeout, or use `runMain` outside a Node-like process                                                                                                                                                                                                                                                                                                                                                                                                    | Key remapping in `use`, lifecycle options, and an options object for `runMain`                                            |

## Findings

### WL-1, Major

- Scope: `packages/di/src/container.ts#L120-L131`, `README.md` "Feature modules"
- Finding: Module keys share one global namespace, and `use()` has no way to rename them. A reusable or vendor module therefore decides key names for every host. Two vendors that both need or provide `logger` or `db` cannot be combined without a fork.
- Evidence: `use<N2, Q2>(module: ... & ([Clash<Q2, N & Q>] extends [never] ? unknown : \`${Clash<Q2, N & Q>} is already provided\`))`; README: "Keys are unique: prefix them by feature (`todosRepo`, `usersRepo`)". That convention only works when you write every module yourself.
- Fix: Add key mapping to `use`. Inside the module keys keep their names; outside they are remapped:
  ```ts
  new Container().class("primaryDb", Db).use(authModule, {
    needs: { db: "primaryDb" },
    provides: { users: "authUsers" },
  });
  ```
  The change is additive at runtime. The type of `use` changes.

### WL-2, Major

- Scope: `packages/di/src/container.ts#L12-L16`, `#L265-L273`, `#L105-L118`
- Finding: Lifecycle depends on duck-typing every result. Any factory result with `onInit` or `Symbol.(async)dispose` is initialized and disposed, even when the graph did not create it. Any class that happens to have a method named `onInit` gets that method called with an `AbortSignal`. There is no opt-out.
- Evidence: Probe (a): two graphs whose factory is `() => shared` gave `init 2 disposed 1`, so g2 still holds a disposed instance. Probe (e): a third-party class `Sdk` with an unrelated `onInit(x)` logged `Sdk.onInit called with [object AbortSignal]`.
- Fix: Make ownership explicit: `factory(key, make, { dispose: false })` skips adoption. Add an `init` option next to `dispose` so a host can map an existing `connect()` or `start()` method, and allow `init: false`. Keep `Symbol.dispose` detection, because it is a TC39 standard. `onInit` stays the default, but it can now be overridden.

### WL-3, Major

- Scope: `packages/di/src/container.ts#L145-L157`, `packages/di/src/main.ts#L36-L49`
- Finding: The `signal` passed to `start()` is documented as start-cancellation. It also reaches every `onInit` and `make`, and it stays live after start resolves. `runMain` passes the same signal to `serve`. So listeners attached in `onInit` fire at shutdown, before teardown and `dispose()`. Hosts cannot tell which meaning applies.
- Evidence: Probe (c): `onInit(s){ s.addEventListener("abort", ...) }`, then `ac2.abort()` after start returned, printed `onInit signal fires after start: true`. The README says only "Pass `signal` to anything that can stop early."
- Fix: Pick one meaning and give it a name. I suggest: the start signal cancels only the start. The graph owns a lifetime signal, `graph.signal`, which aborts as the first step of `dispose()`. Providers receive `AbortSignal.any([startSignal, lifetime])` during start. `[BREAKING]` for the semantics.

### WL-4, Major

- Scope: `packages/di/src/container.ts#L224-L246`, `#L280-L287`, `#L370-L376`; `packages/di/src/errors.ts#L1-L28`
- Finding: `start()` rejects with a `ResolutionError`, with a raw `signal.reason` of any type, or with an `AggregateError([error, ...])`. The README's own `error !== stop.signal.reason` check treats "aborted, then a rollback disposer failed" as a new failure. `dispose()` wraps even a single failure in an `AggregateError`. The name `ResolutionError` also covers `construct`, `init` and `dispose`, and those are not resolution failures.
- Evidence: Probe (b): `e === ac.signal.reason` gave `false AggregateError ["STOP", "ResolutionError: dispose: dispose threw: close fail (x)"]`.
- Fix: `[BREAKING]` Use one error type with an `"aborted"` reason. The original error goes in `cause` and rollback failures go in a field, which follows the explicit resource management model:
  ```ts
  class ContainerError extends Error {
    reason:
      | "missing"
      | "duplicate"
      | "order"
      | "disposed"
      | "construct"
      | "init"
      | "dispose"
      | "aborted";
    path: readonly string[];
    cause?: unknown; // original error or signal.reason
    suppressed: readonly unknown[]; // rollback/dispose failures
  }
  ```
  A host then checks `e.reason === "aborted"` and nothing else.

### WL-5, Major

- Scope: `packages/di/src/main.ts#L10-L63`
- Finding: `runMain` is a process supervisor with nothing configurable. The signals are fixed to SIGTERM/SIGINT, errors go to `console.error`, the function always calls `process.exit`, and it returns `Promise<never>`. There is no shutdown deadline, so a disposer that hangs blocks until a second signal arrives. It cannot run in Workers or serverless, cannot be embedded under another supervisor, and cannot be tested in-process. Tree-shaking already works: `dist/index.js` contains 0 `process` references.
- Evidence: `const fail = (error) => { console.error(error); process.exitCode = 1; }`; `process.on("SIGTERM", onSignal); process.on("SIGINT", onSignal);`; `return process.exit();`
- Fix: Split it into a pure core and a thin wrapper. Either keep the subpath or move it to its own package:
  ```ts
  // pure: no process, returns an exit code
  export function run<Q>(
    builder,
    serve,
    opts: {
      signal: AbortSignal;
      onError?(e: unknown): void;
      timeoutMs?: number;
    },
  ): Promise<0 | 1>;
  // thin Node/Bun/Deno wrapper
  export async function runMain(
    builder,
    serve,
    opts?: { signals?: NodeJS.Signals[]; onError?; timeoutMs? },
  ): Promise<never>;
  ```

### WL-6, Major

- Scope: `packages/di/src/container.ts#L319-L329`, `packages/di/src/main.ts#L20-L22`
- Finding: `describe()` runs `JSON.stringify` on a thrown non-Error object and puts the result into `message`. `runMain` then sends that message to `console.error`. Credentials in a thrown config or driver object end up in logs.
- Evidence: Probe (d): `construct: provider threw: {"code":"EAUTH","config":{"password":"hunter2"}} (db)`.
- Fix: Put only a type tag in the message (`provider threw: [object Object]`, or `cause.constructor.name`) and keep the original value only on `.cause`. Messages stay English, and hosts map `reason` + `path`, which are already structured.

### WL-7, Major

- Scope: `packages/di/src/container.ts#L89-L118`, `#L133-L139`
- Finding: The provider verbs have different shapes. `factory` takes `{ dispose }`, `class` takes no options, and `override` accepts only a value. So a class with a non-standard close method needs a factory wrapper, and a test fake that needs `onInit` or dispose (an in-memory DB, for example) cannot be written. The README lists "`useClass` overrides" as not supported.
- Evidence: `class<K, V>(key, cls)` has no third parameter. The `override` JSDoc says: "Never initialized or disposed".
- Fix: Give `value`, `class` and `factory` the same trailing options `{ init?, dispose? }` (see WL-2). Let `override(key, provider)` accept the same forms: `override("db", { class: FakeDb })` or `override("db", { factory: ... })`, with the value form as the default. `[BREAKING]` for the `override` signature if it becomes a union.

### WL-8, Nit

- Scope: `packages/di/src/container.ts#L357-L368`, `README.md#L1-L60`, `README.md#L250-L287`
- Finding: Core is framework-neutral, but the docs present it as an Elysia library. The JSDoc for `Graph.call` uses `app.use(g.call(todosController))`. The quick start, "Without runMain" and request-scope sections all import `elysia`, and the package name is `@elysian/di`. A Hono or Express team will read this as "not for us".
- Evidence: `README.md#L14` `import { Elysia, t } from "elysia";`; `#L250` "Per-request values go in Elysia `.derive()`".
- Fix: Use a quick start with no framework (`node:http` or a plain worker loop). Move the Elysia, Hono and Express adapters into one "Frameworks" section. If white-label use is a goal, consider a neutral package name before 1.0.

### WL-9, Nit

- Scope: `dist/container-CaAjIbEU.d.ts`, `packages/di/src/container.ts#L69-L72`, `#L336-L340`
- Finding: The type surface exposes internals. Hovers show `One`, `New`, `Unmet`, `Shape` and `Managed`. The literal strings in type errors (`"a key must be one string literal"`) work as an undocumented contract. `Graph`'s constructor is public in d.ts, marked only by an `@internal` JSDoc tag. Because of `in out` invariance, adding one need to a published module breaks every consumer who wrote an exact `Container<N, Q>` annotation. For a reusable module that is a semver hazard.
- Evidence: README: "An exported module annotation must state exactly its needs: more or fewer keys, or looser types, is a compile error."
- Fix: Turn on `stripInternal` or use a module-private constructor token. Export a `Module<Needs, Provides>` alias as the stable name, and document that needs are part of a module's semver contract. Consider renaming the builder: it is called `Container`, but the runtime container is `Graph`.

### WL-10, Nit

- Scope: `packages/di/src/container.ts#L145-L157`, `#L331-L376`
- Finding: Startup and shutdown have no observation point. A platform team cannot emit per-key timing or tracing spans, or log "disposing X", without wrapping every provider by hand. `Graph` is exported as a type only, so it also has no `has()` or key list.
- Evidence: `start(options: { signal?: AbortSignal } = {})` is the only option.
- Fix: Add one optional callback, `start({ signal, onStep?(e: { key, phase: "construct"|"init"|"dispose", ms, error? }) })`. Skip it unless a host asks for it.

## Top 3 improvements

1. Explicit lifecycle ownership with the same options on every verb (WL-2 + WL-7): `{ init?, dispose? | false }` on value/class/factory/override. Expected: WL-contract 5→7, WL-consistency 7→9, WL-extensibility 4→6.
2. One start/dispose error contract plus separate start and lifetime signals (WL-4 + WL-3). Expected: WL-contract 7→9, and the README's error-handling snippet shrinks to a single check.
3. Key remapping in `use()`, plus a pure `run()` core under a `runMain` that takes options (WL-1 + WL-5). Expected: WL-extensibility 6→8, WL-coupling 7→9.

## Keep

- One named, string-keyed deps object, with registration order checked at the type level. It is readable and destructurable, and it needs no tokens or decorators.
- An immutable builder, an ordered and abortable start with reverse-order rollback, and an idempotent `dispose()` that runs every disposer.
- A core with zero runtime coupling (`dist/index.js` has 0 `process`, `console`, `Bun` or `Elysia` references), with the process concerns kept in a separate subpath.

Not checked: the type-level shape of the sketched APIs (no tsc runs), and browser or edge engines without `Symbol.asyncDispose`. Scratch probes are in `/tmp/di-review-WhiteLabelInterface/probe.ts`; the repo was not changed.
