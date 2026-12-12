/** What failed: building a key, the start (stopped by its signal), or disposing a key. */
export type ContainerErrorCode = "buildFailed" | "aborted" | "disposeFailed";

/** Every rejection of `start()` and of disposing a container: `code` says what happened, `key` to which key. */
export class ContainerError extends Error {
  readonly code: ContainerErrorCode;
  readonly key: string | undefined;
  /** Dispose failures that followed this error (rollback, or the rest of `dispose()`), in dispose order. */
  readonly disposeErrors: readonly ContainerError[];

  constructor(
    code: ContainerErrorCode,
    key: string | undefined,
    cause?: unknown,
    disposeErrors: readonly ContainerError[] = [],
  ) {
    super(
      `${code}${key === undefined ? "" : ` "${key}"`}${messageOf(cause)}`,
      cause === undefined ? undefined : { cause },
    );
    this.name = "ContainerError";
    this.code = code;
    this.key = key;
    this.disposeErrors = disposeErrors;
  }
}

// Only an Error's message joins ours: a thrown plain object may hold secrets, so it stays in `cause`.
function messageOf(cause: unknown): string {
  if (!(cause instanceof Error)) return "";
  try {
    return `: ${cause.message}`;
  } catch {
    // A `message` getter that throws must not turn a start failure into a raw TypeError.
    return "";
  }
}

/** @internal A provider or `serve` that stopped on the signal: a stop, not a failure. */
export function isCleanStop(cause: unknown, signal: AbortSignal): boolean {
  if (!signal.aborted) return false;
  if (cause === signal.reason) return true;
  try {
    const error = cause as Partial<ContainerError> | undefined;
    // A child container started with this signal, stopped cleanly. By shape, not `instanceof`:
    // a module may bring its own copy of this package.
    if (error?.name === "ContainerError")
      return error.code === "aborted" && !error.disposeErrors?.length;
    // Node APIs reject with their own AbortError whose `cause` is the signal's reason.
    return error?.name === "AbortError";
  } catch {
    return false;
  }
}
