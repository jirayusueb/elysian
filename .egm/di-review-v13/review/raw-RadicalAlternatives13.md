The main contradiction is that the container already disposes newest first, yet `run` adds a second lifecycle (`serve` plus a returned cleanup) just to stop the server before the container disposes. I prototyped the fix: make the server the last key. It type-checks, runs the real example end to end, and costs almost nothing on the four type-cost shapes.

## Scorecard

| Metric                | Current, 0-10 | Proposal (guess) | Measured value / evidence                                                                                                                                                                                                                                                                | What would make it 10                                                   |
| --------------------- | ------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| DX                    | 7             | 8                | Type errors name their fix: `run(needy)` gives TS2345 with the "db is read but never provided" sentence. But `/main` adds its own rules: serve must return a function or nothing, serve must settle when the signal aborts, and serve gets its own exit-code rows (`README.md:332-347`). | One stop path and one cleanup path.                                     |
| HX (human experience) | 6             | 7                | The README is 589 lines, and 19 of them are about serve.                                                                                                                                                                                                                                 | Running a process explained in about 10 lines.                          |
| Naming                | 7             | 8                | `/main` exports 6 type names: `Startable`, `RunSource`, `Serve`, `ServeCleanup`, `RunOptions`, `RunMainOptions`.                                                                                                                                                                         | `Serve` and `ServeCleanup` gone.                                        |
| Readability           | 7             | 7.5              | `main.ts` is 233 lines; the prototype is 176.                                                                                                                                                                                                                                            |                                                                         |
| White label           | 7             | 7                | The error strings name `@elysian/di` (`container.ts:131`). This is not affected by the proposal.                                                                                                                                                                                         |                                                                         |
| Interface             | 6             | 8                | There are two cleanup channels (`defer` and the serve cleanup). `ContainerOf` also carries the right to dispose: a factory's deps object cannot be passed where `ContainerOf<R>` is expected (probe gave TS2345, `Property '[Symbol.asyncDispose]' is missing`).                         | One cleanup channel, and the container type app code uses is keys only. |
| Clarity               | 7             | 8                | "Waits for a stop even after serve resolves" and "the cleanup runs before dispose" are extra ordering rules you have to learn.                                                                                                                                                           | The ordering rule is just "newest first".                               |
| Low complexity        | 6             | 7                | `callServe`, `ContainerFrom`, the TypeError for a wrong serve return, and 18 cleanup-related lines in `main.test.ts`.                                                                                                                                                                    |                                                                         |
| Tree shaking          | 9             | 9                | `sideEffects: false`, and the diagnostics are types only. `/main` minified: 2000 B (936 gz) now, 1690 B (821 gz) in the prototype.                                                                                                                                                       | Unused registry chains are kept in the bundle (a documented limit).     |

## Findings

### ALT-1, Major [BREAKING]: `serve` repeats ordering the container already guarantees

- **Scope:** `main.ts` (`run`, `runMain`, `Serve`, `ServeCleanup`, `callServe`), and the README sections "Running a process" and "Recipe: Elysia".
- **False compromise:** the design accepts that "the server must stop before the container disposes" needs its own callback, a returned cleanup, a TypeError when serve returns a server, and extra exit-code rows. The container already disposes newest first. If the server is the newest key, it stops first with no extra machinery.
- **Resolution pattern:** Segmentation plus self-service. The server (or worker) becomes a provider. It starts last, and `defer(() => server.stop())` stops it first. `run(source, options)` then does three things: start, wait, dispose.
- **Evidence (prototype):**
  - Dispose order: `[ "server stopped", "db closed" ]`.
  - The real clean-architecture app on the prototype: `register 201`, then `exit 0` on SIGTERM, then the port is closed.
  - A port already in use now fails the start with the key named: `buildFailed "server": Failed to start server. Is port 56549 in use?`, exit 1.
  - A background loop that fails ends the run with exit 1 through the `(stop) =>` source.
  - The needs sentence is still on the first line of the `run(needy)` error.
- **Secondary liabilities:**
  - Before, serve ran only after every key was built. Now a key added after the server would start after `listen`, and a failure there means the server accepted requests briefly before rollback. The rule "the serving key goes last" is in the docs only; the types cannot enforce it.
  - Long-running work no longer gets a run signal. It has to make an `AbortController` and abort it in `defer`, which is already documented.
  - Hello-world gets a few tokens longer.
- **Fix, one-line migration:** `runMain(r, (c) => { …; return () => x.stop() })` becomes `runMain(r.factory("server", (c, { defer }) => { …; defer(() => x.stop()); return x }))`.

### ALT-2, Major [BREAKING]: `ContainerOf` mixes "read the keys" with "may dispose"

- **Scope:** `container.ts:34-46`, `examples/clean-architecture/src/bootstrap/app.ts:8`.
- **False compromise:** "one container type" means app code (`createApp(c: AppContainer)`) is typed with the right to dispose, and the deps object a factory receives is not assignable to it (TS2345 above). The README already says spreading the container copies the keys but not the right to dispose. The type does not follow that rule.
- **Resolution pattern:** Segmentation. `Container<P> = Readonly<P>` is the keys only, and `start()` returns `Container<…> & AsyncDisposable`.
- **Evidence:** with this change, the example's `createApp(c)` type-checks inside a factory: 0 errors, 132,794 instantiations, check time 0.033 s.
- **Secondary liabilities:** code that stores `ContainerOf` values and disposes them breaks (`tests/e2e/eden.test.ts:17`, `const open: AppContainer[]`).
- **Fix, one-line migration:** type such lists `AsyncDisposable[]`, or `ContainerOf<R> & AsyncDisposable`.

### ALT-3, Nit: `(stop) => source` becomes the only way a provider can end the run

- **Scope:** `RunSource`.
- **Finding:** once ALT-1 lands, `stop(error)` is how background work fails a run, so this form gets more use. I considered putting `stop` on `FactoryContext` and rejected it: a container started with plain `start()` would get a `stop` that silently does nothing.
- **Fix:** none. Keep the function form, and document the worker pattern (`loop.catch(stop)` plus `defer`) next to the server pattern.

### Bounds, not contradictions (no transform proposed)

- **Manual ordering of modules, sequential async factories, `class()` getting every earlier key:** all three come from one rule: there is no reflection and no metadata. At runtime the library cannot know a provider's reads. Reordering or parallelising automatically would need decorators or a manifest, which this project rejects.
- **Copying the deps object for each provider (quadratic):** 1 ms at 200 keys (README). A prototype-chained snapshot would make each step O(1), but `{...deps}` and `Object.keys(deps)` would then see nothing. Not worth it at real app sizes.

## Type cost (tsc 7.0.2, median of 3 runs)

| Shape                                                                                             | Current: instantiations / check time | Prototype: instantiations / check time |
| ------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------- |
| 1. 60-step need-adding chain                                                                      | 124,777 / 0.040 s                    | 124,472 / 0.038 s                      |
| 2. 200-step need-adding chain                                                                     | 1,063,057 / 0.513 s                  | 1,062,752 / 0.515 s                    |
| 3. 200-key mixed chain                                                                            | 392,525 / 0.184 s                    | 392,220 / 0.184 s                      |
| 4. Module with needs plus 20 unannotated factories                                                | 28,252 / 0.007 s                     | 27,947 / 0.007 s                       |
| 5. Shape 3 plus the run call: `run(r, serve)` now, `run(r.factory("server", …))` in the prototype | 395,878 / 0.187 s                    | 402,319 / 0.193 s (+1.6%)              |

## Prototype

`container.ts` diff:

```diff
-/** A started registry: every key as a read-only property, plus `[Symbol.asyncDispose]` for `await using`. */
-export type Container<Provides extends object> = Readonly<Provides> &
-  AsyncDisposable;
+/** What app code and factories read: every key as a read-only property. `start()` adds `[Symbol.asyncDispose]`. */
+export type Container<Provides extends object> = Readonly<Provides>;
@@ start
-  ): Promise<Container<Flat<Provides>>> {
+  ): Promise<Container<Flat<Provides>> & AsyncDisposable> {
-    return container as Container<Flat<Provides>>;
+    return container as Container<Flat<Provides>> & AsyncDisposable;
```

`main.ts`, full:

```ts
import { isAbort } from "./errors";

/** What `run` starts: a `Registry` with no needs, or anything else that starts into a disposable container. */
export interface Startable {
  start(options: {
    signal?: AbortSignal | undefined;
  }): Promise<AsyncDisposable>;
}

// `any` arguments: a registry types `this` and `options` by its needs, so no narrower shape fits.
type AnyStartable = { start(...args: any): Promise<AsyncDisposable> };
/** A startable, or a function that gets `stop(error?)` so a provider can stop the run. */
export type RunSource =
  AnyStartable | ((stop: (error?: unknown) => void) => AnyStartable);
type StartableOf<S> = S extends { start(...args: any): unknown }
  ? S
  : S extends (stop: never) => infer T
    ? T
    : never;
// A registry with needs types `start`'s options as the sentence naming them: lifted to the
// argument, so the first error line names the missing keys.
type NeedsSentence<T> = T extends { start(options?: infer O): unknown }
  ? [O] extends [string]
    ? string extends O
      ? never
      : O
    : never
  : never;
type RunSourceOf<S> = [NeedsSentence<StartableOf<S>>] extends [never]
  ? S
  : NeedsSentence<StartableOf<S>>;

/** Options of `run`. */
export interface RunOptions {
  /** Stops the run: the container disposes, newest key first. */
  signal?: AbortSignal | undefined;
  /** Receives every failure; defaults to `console.error`. */
  onError?: ((error: unknown) => void) | undefined;
  /** Milliseconds from any stop until `run` stops waiting and resolves 1. Default: no limit. */
  stopTimeout?: number | undefined;
}

/**
 * Starts the source, waits for `signal` or `stop(error)`, then disposes the container. What serves
 * (a server, a worker) is the last key: it starts last and, disposed newest first, stops first.
 * Resolves 0, or 1 when start or a disposer failed, `stop` got an error, or the stop took longer
 * than `stopTimeout`. Never touches `process`.
 */
export function run<S extends RunSource>(
  source: RunSourceOf<S>,
  options?: RunOptions,
): Promise<0 | 1>;
export async function run(
  source: RunSource,
  { signal, onError = console.error, stopTimeout }: RunOptions = {},
): Promise<0 | 1> {
  const runAbort = new AbortController();
  const runSignal = signal
    ? AbortSignal.any([signal, runAbort.signal])
    : runAbort.signal;
  let code: 0 | 1 = 0;
  const fail = (error: unknown) => {
    code = 1;
    onError(error);
  };
  const stop = (error?: unknown) => {
    if (runSignal.aborted) return;
    if (error !== undefined) fail(error);
    runAbort.abort(error);
  };
  const lifecycle = async (): Promise<0 | 1> => {
    const container = await startContainer(source, stop, runSignal, fail);
    if (!container) return code;
    await untilAborted(runSignal);
    await Promise.try(() => container[Symbol.asyncDispose]()).catch(fail);
    return code;
  };
  if (stopTimeout === undefined) return lifecycle();
  return withStopTimeout(lifecycle(), runSignal, stopTimeout, fail);
}

// Resolves 1 once `stopTimeout` ms passed since the first stop, even while start or a disposer
// still hangs.
async function withStopTimeout(
  lifecycle: Promise<0 | 1>,
  signal: AbortSignal,
  stopTimeout: number,
  fail: (error: unknown) => void,
): Promise<0 | 1> {
  const timedOut = Promise.withResolvers<1>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Not unref'd: a hung stop holding no handle would let Node drain and exit 0 first.
  const arm = () => {
    timer = setTimeout(() => {
      timedOut.resolve(1);
      const error = new Error(
        `stop took longer than stopTimeout (${stopTimeout} ms)`,
      );
      error.name = "TimeoutError";
      fail(error);
    }, stopTimeout);
  };
  if (signal.aborted) arm();
  else signal.addEventListener("abort", arm, { once: true });
  try {
    return await Promise.race([lifecycle, timedOut.promise]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", arm);
  }
}

// A start stopped by the signal, with a clean rollback, is not a failure.
function startContainer(
  source: RunSource,
  stop: (error?: unknown) => void,
  signal: AbortSignal,
  fail: (error: unknown) => void,
): Promise<AsyncDisposable | void> {
  return Promise.try(() => startableOf(source, stop).start({ signal })).catch(
    (error: unknown) => {
      if (!isAbort(error, signal)) fail(error);
    },
  );
}

// The `start` method first: a class with a static `start` is a startable, not `(stop) => …`.
function startableOf(
  source: RunSource,
  stop: (error?: unknown) => void,
): AnyStartable {
  return typeof (source as Partial<AnyStartable>).start === "function"
    ? (source as AnyStartable)
    : (source as (stop: (error?: unknown) => void) => AnyStartable)(stop);
}

function untilAborted(signal: AbortSignal): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  if (signal.aborted) resolve();
  else signal.addEventListener("abort", () => resolve(), { once: true });
  return promise;
}

/** Options of `runMain`: those of `run` except `signal`, plus the OS signals that stop the run. */
export interface RunMainOptions extends Omit<RunOptions, "signal"> {
  /** Signals that stop the run; a second one exits 1 at once. Default SIGTERM and SIGINT. */
  stopSignals?: readonly string[] | undefined;
}

/** `run()` for a process: stops on `stopSignals`, then exits with its code. Bun, Node and Deno. */
export function runMain<S extends RunSource>(
  source: RunSourceOf<S>,
  options?: RunMainOptions,
): Promise<never>;
export async function runMain(
  source: RunSource,
  {
    stopSignals = ["SIGTERM", "SIGINT"],
    stopTimeout,
    onError = console.error,
  }: RunMainOptions = {},
): Promise<never> {
  const runAbort = new AbortController();
  const onSignal = (name: string) => {
    if (!runAbort.signal.aborted) return runAbort.abort(name);
    onError(new Error(`second ${name} while stopping`));
    process.exit(1);
  };
  // Node exits (code 13) once nothing holds the event loop: keep it until the run stops.
  const keepAlive = setInterval(() => {}, 2 ** 31 - 1);
  try {
    for (const name of stopSignals) process.on(name, onSignal);
    const options = { signal: runAbort.signal, onError, stopTimeout };
    return process.exit(await run(source as never, options));
  } finally {
    clearInterval(keepAlive);
  }
}
```

Example `src/main.ts` on the prototype (this is the version that ran end to end):

```ts
await runMain(
  createRegistry(config).factory("server", (c, { defer }) => {
    // Bun's default body limit is 128 MB; no request here needs more than a few KB.
    const app = createApp(c).listen({
      port: config.port,
      maxRequestBodySize: 64 * 1024,
    });
    defer(() => app.stop()); // the newest key: stops before db closes
    console.log(`listening on :${app.server?.port}`);
    return app;
  }),
);
```

## Top 3 improvements

1. **ALT-1:** remove `serve`. The serving thing becomes the last key, cleaned up with `defer`. This removes `Serve`, `ServeCleanup`, `callServe`, a TypeError and two exit-code rows.
2. **ALT-2:** `ContainerOf` becomes the keys only, and `start()` adds `AsyncDisposable`. App code and factories then share one type.
3. **README:** replace "Running a process" with two short patterns: a server as the last key, and a worker as `loop.catch(stop)` plus `defer`.

## Keep

- Building and disposing in registration order (it is what makes ALT-1 free).
- The error sentences on the first line, including the needs sentence lifted onto `run`'s argument.
- `Registry` being immutable.
- The `(stop) =>` source form, `stopTimeout`, the second-signal exit, and the keep-alive in `runMain`.
- The separate `/main` entry and `sideEffects: false`.

What I did not check: Node and Deno runs of the prototype, how much of `main.test.ts` (49 serve lines) needs rewriting, and the README rewrite. Risk: the type system cannot enforce "the server key goes last". The scratch dir is deleted.
