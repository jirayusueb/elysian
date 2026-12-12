import { ContainerError, isCleanStop } from "./errors";
import type {
  PublicShape,
  OrElse,
  NewKey,
  Flat,
  NewNeeds,
  RequiredKeys,
  AddNeeds,
  FactoryDeps,
  FactoryNeeds,
  NeedsOf,
  ProvidesOf,
  IncludeArg,
  DepsOf,
  ClassError,
  UnmetNeedsError,
  UnmetNeeds,
  AnotherCopyError,
} from "./diagnostics";

/** What a factory gets besides its deps; valid only while the factory runs. Safe to destructure. */
export interface FactoryContext {
  /** Aborts when start is stopped by its signal or any key fails; never after start resolves. */
  readonly signal: AbortSignal;
  /** Runs `dispose` when the container disposes, or when start fails; newest first, with every other dispose. */
  readonly defer: (dispose: () => unknown) => void;
  /**
   * The container owns `value` from now on and disposes it with its own disposer, even when the
   * factory throws later. Returning it from the factory does not dispose it twice. Like
   * `DisposableStack.use`.
   */
  readonly own: <T>(value: T) => T;
}

/**
 * Every key as a read-only property: what app code reads. `start()` adds
 * `[Symbol.asyncDispose]` (for `await using`), which only the code that started it holds.
 */
export type Container<Provides extends object> = Readonly<Provides>;

/** The keys a registry starts into: `ContainerOf<typeof registry>` or `ContainerOf<typeof createRegistry>`. */
export type ContainerOf<R> = R extends (...args: never[]) => infer B
  ? ContainerOf<Awaited<B>>
  : R extends Registry<infer Needs, infer Provides>
    ? [RequiredKeys<Needs>] extends [never]
      ? Container<Flat<Provides>>
      : UnmetNeedsError<Needs>
    : never;

// `class` and `factory` results are owned (disposed with their own disposer) and read a deps
// copy; only a `factory` result is awaited. `value` and `override` read nothing, own nothing.
type Provider = {
  build: (deps: object, context: FactoryContext) => unknown;
  kind: "value" | "class" | "factory";
};

/**
 * Immutable, ordered list of providers: every method returns a new registry.
 * `Needs` are keys its providers read that it does not provide: the registry that includes it
 * must provide them first. `new Registry<{ db: Db }>()` declares needs up front. `Provides` are
 * the keys it provides. Final: extend it with modules, not subclasses.
 */
// `in out`: a registry with needs is never assignable to one with fewer or looser needs.
export class Registry<
  in out Needs extends object = {},
  in out Provides extends object = {},
> {
  // shortcut: copied on every step (quadratic); fine for the hundreds of keys tsc can check.
  #providers: ReadonlyMap<string, Provider> = new Map();

  /** Provides `value` as `key`. The container never disposes it. */
  value<K extends string, V>(
    key: NewKey<K, Needs, Provides>,
    value: V,
  ): Registry<Needs, Provides & { readonly [_ in K]: V }> {
    return this.#add(key, { build: () => value, kind: "value" });
  }

  /**
   * Builds `new cls(deps)` at start; disposes it with its own disposer. Keys it reads that are
   * neither provided yet nor already needed become needs.
   */
  class<K extends string, C extends abstract new (...args: never) => unknown>(
    key: NewKey<K, Needs, Provides>,
    cls: OrElse<ClassError<Provides, C, K>, C>,
  ): Registry<
    AddNeeds<Needs, NewNeeds<Provides, DepsOf<C>>>,
    Provides & { readonly [_ in K]: InstanceType<C> }
  > {
    const build = (deps: object) =>
      new (cls as new (deps: object) => unknown)(deps);
    return this.#add(key, { build, kind: "class" });
  }

  /**
   * Awaits `make(deps, context)` at start, the place for async setup; disposes the result with its
   * own disposer. Unannotated, `deps` holds the needs and the keys provided so far; annotated, keys
   * it reads that are neither provided yet nor already needed become needs.
   */
  factory<K extends string, V, D extends object = Readonly<Needs & Provides>>(
    key: NewKey<K, Needs, Provides>,
    make: (
      deps: FactoryDeps<D, Needs, Provides, K>,
      context: FactoryContext,
    ) => V,
  ): Registry<
    FactoryNeeds<D, Needs, Provides>,
    Provides & { readonly [_ in K]: Awaited<V> }
  > {
    const build = make as Provider["build"];
    return this.#add(key, { build, kind: "factory" });
  }

  /**
   * Adds a module's providers after this registry's. Keys the module reads that this registry
   * does not provide yet become this registry's needs.
   */
  include<M extends object>(
    module: IncludeArg<M, Needs, Provides>,
  ): Registry<
    AddNeeds<Needs, NewNeeds<Provides, NeedsOf<M>>>,
    Provides & ProvidesOf<M>
  > {
    if (
      typeof module !== "object" ||
      module === null ||
      !(#providers in module)
    )
      throw new TypeError(
        typeof (module as { start?: unknown } | null)?.start === "function"
          ? ("this module comes from another copy of this DI package: list it in peerDependencies and dedupe" satisfies AnotherCopyError)
          : `include() takes a Registry, got ${module === null ? "null" : typeof module}`,
      );
    const providers = [...(module as Registry<any, any>).#providers];
    for (const [key] of providers)
      if (this.#providers.has(key))
        throw new TypeError(
          `"${key}" is already provided: include a shared module once, or prefix the key`,
        );
    return providers.reduce<Registry<any, any>>(
      (next, [key, provider]) => next.#add(key, provider),
      this,
    );
  }

  /** Replaces `key` with `fake`, a value of its public shape, e.g. a test fake. The container never disposes it. */
  // Plain `keyof`: a typo's error lists the provided keys.
  override<K extends keyof Provides & string>(
    key: K,
    fake: PublicShape<Provides[K]>,
  ): Registry<Needs, Provides> {
    const provider: Provider = { build: () => fake, kind: "value" };
    if (!this.#providers.has(key))
      throw new TypeError(`"${key}" was never provided: check the spelling`);
    return this.#with(key, provider);
  }

  /**
   * Builds each key in order and resolves the container: every key as a read-only property.
   * On a throw or an abort it disposes what it built, newest first, then rejects with a
   * `ContainerError` (`buildFailed` or `aborted`).
   */
  async start(
    // Typing `this` puts one sentence per missing key in the error a registry with needs gets.
    // `object`, not `unknown`: an unbound `start()` (`const { start } = registry`) stays an error.
    this: [RequiredKeys<Needs>] extends [never] ? object : UnmetNeeds<Needs>,
    // Guarded too: a structural `{ start(options) }` target skips the `this` check (`run(module)`).
    // `as never`: with needs, the parameter type is a sentence, which `{}` is not.
    options: [RequiredKeys<Needs>] extends [never]
      ? { signal?: AbortSignal | undefined }
      : UnmetNeedsError<Needs> = {} as never,
  ): Promise<Container<Flat<Provides>> & AsyncDisposable> {
    const { signal } = options as { signal?: AbortSignal | undefined };
    const providers = (this as Registry<Needs, Provides>).#providers;
    const container = await buildContainer(providers, signal);
    return container as Container<Flat<Provides>> & AsyncDisposable;
  }

  // Duplicates, `then` and unknown overrides are type errors; these throws catch casts and plain
  // JavaScript, programmer mistakes like a misused `defer()`, so they are a TypeError too.
  #add(key: string, provider: Provider): Registry<any, any> {
    if (key === "then")
      throw new TypeError(`"then" is reserved: pick another key`);
    if (this.#providers.has(key))
      throw new TypeError(
        `"${key}" is already provided: prefix it, or override() it in tests`,
      );
    return this.#with(key, provider);
  }

  #with(key: string, provider: Provider): Registry<any, any> {
    const next = new Registry<any, any>();
    next.#providers = new Map(this.#providers).set(key, provider);
    return next;
  }
}

async function buildContainer(
  providers: ReadonlyMap<string, Provider>,
  outer: AbortSignal | undefined,
): Promise<AsyncDisposable> {
  // Null prototype: a key such as `__proto__` or `toString` is a plain property.
  const built: Record<string | symbol, unknown> = Object.create(null);
  const disposals = new Disposals();
  const startAbort = new AbortController();
  const stopForwarding = forwardAbort(outer, startAbort);
  try {
    if (startAbort.signal.aborted)
      throw new ContainerError("aborted", undefined, startAbort.signal.reason);
    for (const [key, provider] of providers) {
      await buildKey(key, provider, built, startAbort.signal, disposals);
      // A factory that ignored the signal kept start waiting: the abort names its key.
      if (startAbort.signal.aborted)
        throw new ContainerError("aborted", key, startAbort.signal.reason);
    }
  } catch (error) {
    throw await rollBack(error as ContainerError, startAbort, disposals);
  } finally {
    stopForwarding();
  }
  // Not enumerable: a spread of the container copies the keys, not the right to dispose them.
  Object.defineProperty(built, Symbol.asyncDispose, {
    value: disposeOnce(disposals),
  });
  return Object.freeze(built) as unknown as AsyncDisposable;
}

// Aborts `startAbort` when `outer` aborts; returns the function that stops listening.
function forwardAbort(
  outer: AbortSignal | undefined,
  startAbort: AbortController,
): () => void {
  const forward = () => startAbort.abort(outer!.reason);
  if (outer?.aborted) forward();
  else outer?.addEventListener("abort", forward, { once: true });
  return () => outer?.removeEventListener("abort", forward);
}

// Stops work a provider left running, then disposes what start built, newest first.
async function rollBack(
  failure: ContainerError,
  startAbort: AbortController,
  disposals: Disposals,
): Promise<ContainerError> {
  startAbort.abort(failure);
  const disposeErrors = await disposals.disposeAll();
  return disposeErrors.length
    ? new ContainerError(
        failure.code,
        failure.key,
        failure.cause,
        disposeErrors,
      )
    : failure;
}

// Idempotent: every call gets one promise, settled one tick later so a disposer that calls it
// again gets that same promise (awaiting it would deadlock). Rejects with the first failure.
function disposeOnce(disposals: Disposals): () => Promise<void> {
  let disposed: Promise<void> | undefined;
  return () =>
    (disposed ??= Promise.resolve()
      .then(() => disposals.disposeAll())
      .then(([first, ...rest]) => {
        if (!first) return;
        throw rest.length
          ? new ContainerError(first.code, first.key, first.cause, rest)
          : first;
      }));
}

// Writes `built[key]` itself: returning the value from an async function would adopt a class
// instance that has a `then` method.
async function buildKey(
  key: string,
  provider: Provider,
  built: Record<string, unknown>,
  signal: AbortSignal,
  disposals: Disposals,
): Promise<void> {
  const { context, end } = openContext(key, signal, disposals);
  try {
    // Its own copy of the keys built so far: a provider can neither change what others see, nor
    // reach later keys, the container or its disposer. Not frozen: a class may normalize its
    // argument in place (`options.timeout ??= 1000`).
    const deps =
      provider.kind === "value"
        ? built
        : // shortcut: copies every earlier key per provider (quadratic: 22 ms at 2000 keys on Bun,
          // 133 ms on Node); a prototype view would break `{ ...deps }`. Fine below ~500 keys.
          Object.assign(Object.create(null), built);
    let value = provider.build(deps, context);
    // Only factories are awaited: a class instance with a `then` method stays as built.
    if (provider.kind === "factory") value = await value;
    if (provider.kind === "value") disposals.borrow(value);
    else disposals.own(key, value);
    built[key] = value;
  } catch (cause) {
    const code = isCleanStop(cause, signal) ? "aborted" : "buildFailed";
    throw new ContainerError(code, key, cause);
  } finally {
    end();
  }
}

// `end()` makes later `defer` and `own` calls throw: the factory has returned.
function openContext(
  key: string,
  signal: AbortSignal,
  disposals: Disposals,
): { context: FactoryContext; end: () => void } {
  let running = true;
  const assertRunning = () => {
    if (!running)
      throw new TypeError(
        `defer() and own() of "${key}" work only while its factory runs`,
      );
  };
  const context: FactoryContext = {
    signal,
    defer: (dispose) => {
      assertRunning();
      disposals.defer(key, dispose);
    },
    own: (value) => {
      assertRunning();
      disposals.own(key, value);
      return value;
    },
  };
  return { context, end: () => void (running = false) };
}

// What a container disposes; `seen` holds every object it built or borrowed, so each disposes once.
class Disposals {
  readonly #disposers: (() => Promise<void>)[] = [];
  readonly #seen = new Set<unknown>();

  /** Records a value the container must never dispose, nor dispose again through an alias. */
  borrow(value: unknown): void {
    this.#markSeen(value);
  }

  /** Records `value`; true the first time it is built or borrowed. */
  #markSeen(value: unknown): boolean {
    if (this.#seen.has(value)) return false;
    // Equal primitives are distinct resources (two "lease-1" tokens); only identity dedupes.
    if (typeof value === "object" || typeof value === "function")
      this.#seen.add(value);
    return true;
  }

  /** Disposes `value` with its own disposer, unless it was already built or borrowed. */
  own(key: string, value: unknown): void {
    if (!this.#markSeen(value)) return;
    const dispose = disposerOf(value);
    if (dispose) this.defer(key, dispose);
  }

  defer(key: string, dispose: () => unknown): void {
    this.#disposers.push(async () => {
      try {
        await dispose();
      } catch (cause) {
        throw new ContainerError("disposeFailed", key, cause);
      }
    });
  }

  /** Runs every disposer once, newest first, even after a failure; resolves the failures in that order. */
  async disposeAll(): Promise<ContainerError[]> {
    const failures: ContainerError[] = [];
    for (const dispose of this.#disposers.splice(0).reverse())
      await dispose().catch((error: ContainerError) => failures.push(error));
    return failures;
  }
}

function disposerOf(value: unknown): (() => unknown) | undefined {
  if (value == null) return undefined;
  const disposable = value as Partial<AsyncDisposable & Disposable>;
  const dispose = disposable[Symbol.asyncDispose] ?? disposable[Symbol.dispose];
  return typeof dispose === "function" ? () => dispose.call(value) : undefined;
}
