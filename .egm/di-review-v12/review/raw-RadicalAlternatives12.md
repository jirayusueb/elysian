## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                             | What would make it 10                                                         |
| -------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| DX             | 8          | Needs are inferred from deps types. Mistakes produce sentence errors. A fake is one `override` line. One trap: `run(createA)` with `createA = (port = 3000) => …` fails with "Types of parameters 'port' and 'stop' are incompatible", and the user never wrote `stop` (probe pa.ts). | `run` takes one kind of source (ALT-1).                                       |
| HX             | 7          | Every needs error carries `UnmetNeeds<…>` noise, and README:§Type errors tells the reader to ignore it. README is 590 lines. Two sections (README:324, 339-360) teach the `(stop) =>` form.                                                                                           | Drop the stop form so the run section gets shorter.                           |
| Naming         | 8          | `Registry` / `Container` / `value` / `class` / `factory` / `include` / `override` / `start` are clear. `RunSource` and `Startable` are two names for "what run takes", and the internal `stop` shows up in errors.                                                                    | One source type (`Startable`).                                                |
| Readability    | 6          | diagnostics.ts is 265 lines of nested conditional types. container.ts is 378 lines.                                                                                                                                                                                                   | (guess) Bounded: the type layer is the product.                               |
| White label    | 6          | A published module cannot let the host pick key names: a generic `K` gives 2 errors (wl.ts: `Argument of type 'K' is not assignable to … NewKey…`). The workaround compiles and runs only with 2 casts (wl2.ts printed `audit x`).                                                    | A documented recipe for host-named keys (ALT-2).                              |
| Interface      | 7          | `run` takes `Startable \| (stop) => Startable` (main.ts:10-12, runtime branch main.ts:161-168). `runMain` cannot take a `signal` (`Omit<RunOptions,"signal">`, main.ts:191).                                                                                                          | ALT-1.                                                                        |
| Clarity        | 7          | README:500 passes `createRegistry` itself to `runMain`. That works only because the stop form calls it with `stop`.                                                                                                                                                                   | ALT-1 makes it `createRegistry()`.                                            |
| Low complexity | 6          | The runtime is small. The type layer needs 95 `@ts-expect-error`/assertions to hold (types.test.ts).                                                                                                                                                                                  | (guess) Bounded, see ALT-4.                                                   |
| Tree shaking   | 9          | Minified: index 3577 B, `/main` 1963 B. Importing only `ContainerError` gives 323 B, so `Registry` is dropped. `sideEffects: false`.                                                                                                                                                  | An unused chain stays in the bundle (README Limits); this is a bundler limit. |

Proposal (ALT-1 + ALT-2 + ALT-5), predicted, **guess**: DX 8.5, HX 7.5, naming 8.5, readability 6.5, white label 7, interface 8, clarity 8, low complexity 6.5, tree shaking 9.

## Findings

### ALT-1, Major [BREAKING]

- **Scope:** `@elysian/di/main`: `run`, `runMain`, `RunSource`.
- **False compromise:** the design assumes that letting a provider end the run requires a second source shape, `(stop) => startable`, unioned with `Startable`. The union costs:
  - the exported `RunSource` type, `StartableOf`, and a runtime `typeof source.start` branch (main.ts:161);
  - an error that names a parameter the user never wrote;
  - a README recipe that works by accident: `runMain(createRegistry, …)` at README:500;
  - a function with rest args silently receives `stop` (probe: `(...args) => …` saw its first arg as `function`).
- **Evidence:** pa.ts errors above. The stop form appears in 3 tests (main.test.ts:431-485) and README:324, 339-360, 389, 500, 542.
- **Proposed resolution (Inversion):** the caller owns the stop. A provider stops the run through an `AbortController` that the host creates. `run` treats an abort reason that is an `Error` (other than `AbortError` / `TimeoutError`) as a failure. `runMain` gets `signal`. Usage:
  ```ts
  const stop = new AbortController();
  await runMain(
    createRegistry(config).value("stop", (e?: unknown) => stop.abort(e)),
    serve,
    { signal: stop.signal },
  );
  ```
- **Prototype:** full code is below. 5 scratch bun tests covered the same paths as the 3 stop-form tests: `abort(error)` after serve gives 1 and the order is serve, error, cleanup, dispose; `abort()` gives 0; `abort(error)` during start gives 1, rolls back and reports once; a string reason and a timeout give 0; a late abort after a serve failure is not reported twice. **5/5 pass.** `run(needsDb)` still puts the needs sentence on the first line. `run(createA)` now fails with "not assignable to parameter of type 'AnyStartable'", with no mention of `stop`.
- **Type cost:** neutral. Through `run`, shape 3: 471,344 → 471,224 instantiations, 0.231 → 0.232 s. Shape 4: 30,340 → 30,203, 0.008 s both. Shapes 1 and 2 have needs, so they never reach `run`.
- **Secondary liabilities:**
  - The main.test.ts:294-309 contract flips: `controller.abort(new Error("stop"))` from outside resolves 1 where it now resolves 0. The rule for which abort reasons count as failures is implicit, so it needs a README line.
  - Line count does not drop: 229 → 233. The gain is one source shape and one fewer exported type, not fewer lines.
  - The `run` JSDoc still mentions `stop(error)` and must be rewritten.

### ALT-2, Major

- **Scope:** README §Publishing a module, white label.
- **False compromise:** README assumes host-chosen names must go through vendor prefixes plus one alias factory per need, and that a module can never let the host name its keys.
- **Evidence:**
  - `<K extends string>(key: K) => new Registry().value(key, 0)` fails with TS2345 against `NewKey<…>`.
  - A generic deps key `{ [_ in L]: Logger }` fails with TS2345 against `FactoryDeps<…>` (wl.ts).
  - `include() takes no rename argument` is pinned on purpose (types.test.ts:266).
  - A cast-based module compiles. The host gets `c.audit` typed, and a missing `log` is an error at `start()` (wl2.ts). It runs.
- **Proposed resolution (Intermediary at the module boundary):** document one sanctioned recipe:
  ```ts
  export const auditModule = <K extends string, L extends string>(keys: {
    provide: K;
    logger: L;
  }) =>
    new Registry().factory(
      keys.provide as never,
      (d: Record<string, unknown>) => {
        const logger = d[keys.logger] as Logger;
        return (m: string) => logger.info(`audit ${m}`);
      },
    ) as unknown as Registry<
      { readonly [_ in L]: Logger },
      { readonly [_ in K]: (m: string) => void }
    >;
  ```
- **Secondary liabilities:** the two casts turn off the module's internal checks, so the author owns their correctness. It is a second convention next to prefix + alias. Keep prefix + alias as the default.

### ALT-3, Nit

- **Scope:** `buildContainer`, the sequential `await buildKey` loop (container.ts:213-220).
- **False compromise:** deterministic ordered build is traded against startup latency. Independent I/O costs the sum of the waits, not the longest one (guess, from the loop shape). The README workaround (`Promise.all` in one factory) merges resources under one key, so you lose a separate `override` for each.
- **Proposed resolution (Segmentation):** a concurrent group whose members read only keys built before the group. A failure aborts the siblings through the existing start signal.
- **Secondary liabilities:** one more method; group members cannot read each other; the dispose order inside a group needs a rule. Not prototyped. Adopt only if startup latency is a reported pain.

### ALT-4, Nit (measured, do not adopt)

- **Scope:** type layer: `Needs` per step versus a raw `Reads` ledger. In the ledger, a registry records what its providers read and computes needs (reads minus provides) only at `start`, `include` and `ContainerOf`.
- **Hypothesis:** computing `NewNeeds` / `WithoutRepeats` at each step is a cost that is not needed.
- **Evidence** (tsc 7.0.2, 3 runs each, base → prototype):

| Shape                       | Instantiations      | Check time             |
| --------------------------- | ------------------- | ---------------------- |
| 1 (60-step chain)           | 127,293 → 92,198    | 0.039 → 0.031 s        |
| 2 (200-step chain)          | 1,120,103 → 722,268 | 0.522 → 0.432 s (-17%) |
| 3 (200-key mixed)           | 465,986 → 493,030   | 0.233 → 0.238 s        |
| 4 (module + 20 unannotated) | 26,830 → 28,304     | 0.008 s both           |

- types.test.ts passes except one case. A class that reads its own key used to fail at `start`. The ledger needed a new `ReadsItself` check, which moves that error to the provider.
- **Cost:** errors get worse. A start error printed `Registry<{ db: Db; clock: … }, …>`; with the ledger it prints `Registry<{ db: Db; clock: … } & { repo: Repo; clock: … }, …>`. That shows keys the registry already provides, and `clock` twice. The helper count does not drop either (6 new types replace 6 old ones).
- **Verdict:** keep the current design. Prototype diff, for the record:
  - `class` → `AddReads<Needs, DepsOf<C>>`;
  - `factory` → `FactoryReads<D, Needs, Provides>`;
  - `include` → `AddReads<Needs, ModuleNeedsOf<M>>`;
  - `start` / `ContainerOf` use `UnmetKeys<Reads, Provides> = Exclude<RequiredKeys<Reads>, keyof Provides>`;
  - `ReadsItself<D, K> = K extends NamedKeys<D> ? \`${K} reads itself: it would get undefined\` : never`.

### ALT-5, Nit

- **Scope:** `RunMainOptions extends Omit<RunOptions, "signal">` (main.ts:191).
- **Finding:** `runMain` cannot be stopped from code, only by OS signals or the stop form. Even if ALT-1 is rejected, accepting `signal` is an additive change that breaks nothing: `AbortSignal.any([signal, runAbort.signal])`, already in the prototype.
- **Secondary liabilities:** one more option. A second OS signal after a code stop needs two signals to force the exit.

### No false compromise detected

- **Quadratic registry copies:** measured at 2000 keys: chain 9.9 ms, `include` 10.0 ms, `start` of values 1.0 ms. At 200 keys everything is ≤ 0.4 ms.
- **`class()` receiving every earlier key:** this follows from "no decorators, no codegen". The OptionsBag and PassedWhole guards are the right bound.

## Prototype (ALT-1): full `main.ts`

```ts
import { isAbort } from "./errors";

/** What `run` starts: a `Registry` with no needs, or anything else that starts into a disposable container. */
export interface Startable<C extends AsyncDisposable> {
  start(options: { signal?: AbortSignal | undefined }): Promise<C>;
}

// `any` arguments: a registry types `this` and `options` by its needs, so no narrower shape fits.
type AnyStartable = { start(...args: any): Promise<AsyncDisposable> };
/** The container `S` starts into. */
type ContainerFrom<S> = S extends {
  start(...args: any): Promise<infer C extends AsyncDisposable>;
}
  ? C
  : never;
// A registry with needs types `start`'s options as the sentence naming them: lifted to the
// argument, so the first error line names the missing keys. `string extends O`: a custom
// `start(options: string)` is not a sentence.
// Per union member: `cond ? ready : needy` must fail too.
type NeedsSentence<T> = T extends { start(options?: infer O): unknown }
  ? [O] extends [string]
    ? string extends O
      ? never
      : O
    : never
  : never;
type RunSourceOf<S> = [NeedsSentence<S>] extends [never] ? S : NeedsSentence<S>;

/** Run once the run stops, before the container disposes: `() => server.stop()`. */
export type ServeCleanup = () => unknown;

/** Serves until `signal` aborts; may return a `ServeCleanup`. */
export type Serve<C extends AsyncDisposable> = (
  container: C,
  signal: AbortSignal,
) => void | ServeCleanup | Promise<void | ServeCleanup>;

/** Options of `run`. */
export interface RunOptions {
  /**
   * Stops the run: the cleanup `serve` returned runs, then the container disposes. An `Error`
   * reason (`controller.abort(error)`) that is not an `AbortError` or `TimeoutError` is a failure:
   * `onError` gets it and the run resolves 1.
   */
  signal?: AbortSignal | undefined;
  /** Receives every failure; defaults to `console.error`. */
  onError?: ((error: unknown) => void) | undefined;
  /** Milliseconds from any stop until `run` stops waiting and resolves 1. Default: no limit. */
  stopTimeout?: number | undefined;
}

export function run<S extends AnyStartable>(
  source: RunSourceOf<S>,
  serve: Serve<ContainerFrom<S>>,
  options?: RunOptions,
): Promise<0 | 1>;
export async function run(
  source: AnyStartable,
  serve: Serve<AsyncDisposable>,
  { signal, onError = console.error, stopTimeout }: RunOptions = {},
): Promise<0 | 1> {
  const runAbort = new AbortController();
  const runSignal = runAbort.signal;
  let code: 0 | 1 = 0;
  const fail = (error: unknown) => {
    code = 1;
    onError(error);
  };
  // The first stop wins: the outer signal, or a `serve` that failed.
  const stop = (reason: unknown, failed: boolean) => {
    if (runSignal.aborted) return;
    if (failed) fail(reason);
    runAbort.abort(reason);
  };
  const onOuterAbort = () => stop(signal!.reason, isFailure(signal!.reason));
  if (signal?.aborted) onOuterAbort();
  else signal?.addEventListener("abort", onOuterAbort, { once: true });
  const lifecycle = async (): Promise<0 | 1> => {
    const container = await startContainer(source, runSignal, fail);
    if (!container) return code;
    const cleanup = await callServe(serve, container, runSignal, (error) => {
      // Reported even after a stop: stop() ignores calls once stopped.
      if (runSignal.aborted) fail(error);
      else stop(error, true);
    });
    await untilAborted(runSignal);
    if (typeof cleanup === "function")
      await Promise.try(cleanup as ServeCleanup).catch(fail);
    // Plain JavaScript, or a server returned as before: never dropped silently.
    else if (cleanup !== undefined)
      fail(
        new TypeError(
          `serve must return a cleanup function or nothing, got ${typeof cleanup}`,
        ),
      );
    await Promise.try(() => container[Symbol.asyncDispose]()).catch(fail);
    return code;
  };
  try {
    if (stopTimeout === undefined) return await lifecycle();
    return await withStopTimeout(lifecycle(), runSignal, stopTimeout, fail);
  } finally {
    signal?.removeEventListener("abort", onOuterAbort);
  }
}

// `controller.abort(error)` stops with a failure; `abort()`, a timeout or a reason that is not an
// Error (a signal name) is a clean stop.
function isFailure(reason: unknown): boolean {
  return (
    reason instanceof Error &&
    reason.name !== "AbortError" &&
    reason.name !== "TimeoutError"
  );
}

// Resolves 1 once `stopTimeout` ms passed since the first stop, even while start, the cleanup or a
// disposer still hangs.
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
      // Resolved first: an `onError` that throws must not leave `run` hanging.
      timedOut.resolve(1);
      const error = new Error(
        `stop took longer than stopTimeout (${stopTimeout} ms)`,
      );
      // The platform's name for a timeout, so an error tracker can match it without the text.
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
  source: AnyStartable,
  signal: AbortSignal,
  fail: (error: unknown) => void,
): Promise<AsyncDisposable | void> {
  return Promise.try(() => source.start({ signal })).catch((error: unknown) => {
    if (!isAbort(error, signal)) fail(error);
  });
}

// A serve that stops on the signal stops cleanly; any other rejection fails, even after a stop.
function callServe<C extends AsyncDisposable>(
  serve: Serve<C>,
  container: C,
  signal: AbortSignal,
  fail: (error: unknown) => void,
): Promise<unknown> {
  return Promise.try(serve, container, signal).catch((error: unknown) => {
    if (!isAbort(error, signal)) fail(error);
  });
}

function untilAborted(signal: AbortSignal): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  if (signal.aborted) resolve();
  else signal.addEventListener("abort", () => resolve(), { once: true });
  return promise;
}

/** Options of `runMain`: those of `run`, plus the OS signals that stop the run. */
export interface RunMainOptions extends RunOptions {
  /** Signals that stop the run; a second one exits 1 at once. Default SIGTERM and SIGINT. */
  // `string`, not `NodeJS.Signals`: the published types must not need @types/node.
  stopSignals?: readonly string[] | undefined;
}

/** `run()` for a process: stops on `stopSignals`, then exits with its code. Bun, Node and Deno. */
export function runMain<S extends AnyStartable>(
  source: RunSourceOf<S>,
  serve: Serve<ContainerFrom<S>>,
  options?: RunMainOptions,
): Promise<never>;
export async function runMain(
  source: AnyStartable,
  serve: Serve<AsyncDisposable>,
  {
    stopSignals = ["SIGTERM", "SIGINT"],
    signal,
    stopTimeout,
    onError = console.error,
  }: RunMainOptions = {},
): Promise<never> {
  const runAbort = new AbortController();
  const onSignal = (name: string) => {
    if (!runAbort.signal.aborted) return runAbort.abort(name);
    // A forced exit says why: an operator sees the cause, not a bare exit code 1.
    onError(new Error(`second ${name} while stopping`));
    process.exit(1);
  };
  // Node exits (code 13) once nothing holds the event loop: keep it until the run stops.
  const keepAlive = setInterval(() => {}, 2 ** 31 - 1);
  try {
    for (const name of stopSignals) process.on(name, onSignal);
    const stopped = signal
      ? AbortSignal.any([signal, runAbort.signal])
      : runAbort.signal;
    const options = { signal: stopped, onError, stopTimeout };
    return process.exit(await run(source, serve, options));
  } finally {
    // Cleared on a rejection too (a throwing `onError`, an invalid signal), or a caught failure hangs.
    clearInterval(keepAlive);
  }
}
```

## Top 3 improvements

1. **ALT-1 [BREAKING]:** remove the `(stop) => startable` source. The caller owns an `AbortController`, and an `Error` reason counts as a failure. Update README:324, 339-360, 389, 500 (`runMain(createRegistry(), …)`), 542, and main.test.ts:294-309 and 431-485.
2. **ALT-2:** add a recipe for host-named keys (cast-based) to §Publishing a module, labelled as unchecked inside the module.
3. **ALT-5:** add `signal` to `runMain`. It needs no breaking change, so it is worth doing even if ALT-1 is rejected.

## Keep

- **Per-step `Needs` (AddNeeds / WithoutRepeats):** the measured alternative (ALT-4) is 17% faster on 200 steps but prints worse errors.
- **Sentence-typed errors**, and the `this`-typed `start` that puts the missing keys on the first error line.
- **The `/main` split and `sideEffects: false`:** an import of only `ContainerError` is 323 B.
- **Ordered build and the per-provider deps copy:** 1.0 ms for 2000 values; 2000-key chain and include each about 10 ms.
- **One `ContainerError` with `code`, `key` and `disposeErrors`**; the frozen container with a null prototype; the `value` / `class` / `factory` trio.

Not checked: Deno/Node runtimes for the prototype (I ran Bun 1.4.4 only); the full main.test.ts suite against the prototype, beyond 5 scratch tests that mirror it; the tsrs typecheck; IDE hover beyond tsc error text; startup latency for ALT-3 (not measured). Scratch dir `/tmp/di-review12-RadicalAlternatives12` is deleted.
