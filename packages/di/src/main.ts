import { isCleanStop } from "./errors";
import type { OrElse } from "./diagnostics";

/**
 * What `run` starts: a `Registry` with no needs, or any object whose `start({ signal })` resolves a
 * disposable container. A registry with needs is not one: its `start` options are a sentence.
 */
// Property syntax: a method's parameter would be checked bivariantly and accept wider options.
export type Startable = {
  start: (options: { signal: AbortSignal }) => Promise<AsyncDisposable>;
};
// `run`'s own constraint, looser than `Startable`: a registry with needs must reach
// `CheckedStartable`, so the first error line is the sentence naming its missing keys.
type AnyStartable = { start(...args: any): Promise<AsyncDisposable> };
/** The container `S` starts into. */
type StartedContainer<S> = S extends {
  start(...args: any): Promise<infer C extends AsyncDisposable>;
}
  ? C
  : never;
// A registry with needs types `start`'s options as the sentence naming them. `string extends O`: a
// custom `start(options: string)` is not a sentence. Per union member: `cond ? ready : needy` fails.
type UnmetNeedsErrorOf<S> = S extends { start(options?: infer O): unknown }
  ? [O] extends [string]
    ? string extends O
      ? never
      : O
    : never
  : never;
type CheckedStartable<S> = OrElse<UnmetNeedsErrorOf<S>, S & Startable>;

/** Called once the run stops, before the container disposes: `() => server.stop()`. */
export type ServeCleanup = () => unknown;

/** Serves until `signal` aborts; may return a `ServeCleanup`. */
export type Serve<C> = (
  container: C,
  signal: AbortSignal,
) => void | ServeCleanup | Promise<void | ServeCleanup>;

/** Options of `run`. */
export interface RunOptions {
  /**
   * The one way to stop the run: the cleanup `serve` returned runs, then the container disposes.
   * Aborted with an `Error` (not an `AbortError` or `TimeoutError`), the run fails: `onError` gets
   * it, and it resolves 1. Required: without it, only a failing `serve` would end the run.
   */
  signal: AbortSignal;
  /** Receives every failure; defaults to `console.error`. */
  onError?: ((error: unknown) => void) | undefined;
  /** Milliseconds from any stop until `run` stops waiting and resolves 1. Default: no limit. */
  stopTimeout?: number | undefined;
}

/**
 * Starts `startable`, calls `serve`, waits for `signal`, then runs the cleanup `serve` returned and
 * disposes. Resolves 0, or 1 when start, `serve`, the cleanup or a disposer failed, `signal` was
 * aborted with an `Error`, or the stop took longer than `stopTimeout`. Never touches `process`.
 */
export function run<S extends AnyStartable>(
  startable: CheckedStartable<S>,
  serve: Serve<StartedContainer<S>>,
  options: RunOptions,
): Promise<0 | 1>;
export async function run(
  startable: AnyStartable,
  serve: Serve<AsyncDisposable>,
  options: RunOptions,
): Promise<0 | 1> {
  // Plain JavaScript: without a signal the run would hang instead of rejecting.
  if (!(options?.signal instanceof AbortSignal))
    throw new TypeError(
      "run() needs { signal }: the AbortSignal that stops it",
    );
  const { signal, onError = console.error, stopTimeout } = options;
  // Aborted by `run` itself when `serve` fails; `signal` is the caller's.
  const failAbort = new AbortController();
  const runSignal = AbortSignal.any([signal, failAbort.signal]);
  let code: 0 | 1 = 0;
  const fail = (error: unknown) => {
    code = 1;
    onError(error);
  };
  const onStop = () => {
    if (isFailure(signal.reason)) fail(signal.reason);
  };
  if (signal.aborted) onStop();
  else signal.addEventListener("abort", onStop, { once: true });
  const lifecycle = async (): Promise<0 | 1> => {
    const container = await startContainer(startable, runSignal, fail);
    if (!container) return code;
    const cleanup = await callServe(serve, container, runSignal, (error) => {
      fail(error);
      failAbort.abort(error);
    });
    await untilAborted(runSignal);
    if (cleanup) await Promise.try(cleanup).catch(fail);
    await Promise.try(() => container[Symbol.asyncDispose]()).catch(fail);
    return code;
  };
  try {
    if (stopTimeout === undefined) return await lifecycle();
    return await withStopTimeout(lifecycle(), runSignal, stopTimeout, fail);
  } finally {
    signal.removeEventListener("abort", onStop);
  }
}

// `abort(error)` fails the run; `abort()`, `AbortSignal.timeout()` or a non-Error reason stops it.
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

// A start stopped by the signal, with a clean rollback, is not a failure: a failing reason is
// reported once, by `run`'s abort listener.
function startContainer(
  startable: AnyStartable,
  signal: AbortSignal,
  fail: (error: unknown) => void,
): Promise<AsyncDisposable | void> {
  return Promise.try(() => startable.start({ signal })).catch(
    (error: unknown) => {
      if (!isCleanStop(error, signal)) fail(error);
    },
  );
}

// A serve that stops on the signal stops cleanly; any other rejection fails, even after a stop.
function callServe<C>(
  serve: Serve<C>,
  container: C,
  signal: AbortSignal,
  fail: (error: unknown) => void,
): Promise<ServeCleanup | void> {
  return Promise.try(serve, container, signal).then(
    (cleanup: unknown) => {
      if (cleanup === undefined || typeof cleanup === "function")
        return cleanup as ServeCleanup | undefined;
      // Plain JavaScript, or a server returned instead of a function: reported at once.
      fail(
        new TypeError(
          `serve must return a cleanup function or nothing, got ${cleanup === null ? "null" : typeof cleanup}`,
        ),
      );
    },
    (error: unknown) => {
      if (!isCleanStop(error, signal)) fail(error);
    },
  );
}

function untilAborted(signal: AbortSignal): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  if (signal.aborted) resolve();
  else signal.addEventListener("abort", () => resolve(), { once: true });
  return promise;
}

/** Options of `runMain`: those of `run` with `signal` optional, plus the OS signals that stop the run. */
export interface RunMainOptions extends Omit<RunOptions, "signal"> {
  /** Stops the run too, like an OS signal. */
  signal?: AbortSignal | undefined;
  /** Signals that stop the run; a second one exits 1 at once. Default SIGTERM and SIGINT. */
  // `string`, not `NodeJS.Signals`: the published types must not need @types/node.
  stopSignals?: readonly string[] | undefined;
}

/** `run()` for a process: stops on `stopSignals` or `signal`, then exits with its code. Bun, Node and Deno. */
export function runMain<S extends AnyStartable>(
  startable: CheckedStartable<S>,
  serve: Serve<StartedContainer<S>>,
  options?: RunMainOptions,
): Promise<never>;
export async function runMain(
  startable: AnyStartable,
  serve: Serve<AsyncDisposable>,
  {
    signal,
    stopSignals = ["SIGTERM", "SIGINT"],
    stopTimeout,
    onError = console.error,
  }: RunMainOptions = {},
): Promise<never> {
  const osAbort = new AbortController();
  const runSignal = signal
    ? AbortSignal.any([signal, osAbort.signal])
    : osAbort.signal;
  const onSignal = (name: string) => {
    if (!osAbort.signal.aborted) return osAbort.abort(name);
    // A forced exit says why: an operator sees the cause, not a bare exit code 1.
    onError(new Error(`second ${name} while stopping`));
    process.exit(1);
  };
  // After an OS stop the combined signal is already aborted: `run` would not see a later
  // `abort(error)` from a provider, so it is reported here.
  let lateCode: 0 | 1 = 0;
  const onLateAbort = () => {
    if (!osAbort.signal.aborted || !isFailure(signal?.reason)) return;
    lateCode = 1;
    onError(signal?.reason);
  };
  signal?.addEventListener("abort", onLateAbort, { once: true });
  // Node exits (code 13) once nothing holds the event loop: keep it until the run stops.
  const keepAlive = setInterval(() => {}, 2 ** 31 - 1);
  try {
    for (const name of stopSignals) process.on(name, onSignal);
    const options = { signal: runSignal, onError, stopTimeout };
    const code = await run(startable, serve, options);
    return process.exit(code || lateCode);
  } finally {
    // Cleared on a rejection too (a throwing `onError`, an invalid signal), or a caught failure hangs.
    clearInterval(keepAlive);
    signal?.removeEventListener("abort", onLateAbort);
  }
}
