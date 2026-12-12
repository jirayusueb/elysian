## Scorecard

Verdict: no false compromise found in the core design. The biggest trade-off is that registration order is also build and dispose order. That is a system bound, not an avoidable compromise. I built an order-free redesign, type-checked it, ran it and measured it. It failed on dispose order, so I recommend against it.

| Metric         | Score 0-10              | Measured value / evidence                                                                                                                                                                                                                                          | What would make it 10                                                                      |
| -------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| DX             | 8 (prototype: 7, guess) | The consumer wiring is small: `bootstrap/container.ts` is 19 lines, `main.ts` 14, and each feature module 1 to 2 lines per key. Wrong wiring gives a one-sentence type error. The prototype turns construction-time reads of later keys into runtime start errors. | Say in the README why order matters (ALT-1).                                               |
| HX             | 7 (prototype: 6, guess) | A module's hover type shows its real needs: `Registry<{ db: Database } & { ids; clock; eventPublisher }, …>`. The prototype shows the raw reads instead: `{ db } & { db } & { userRepo; … } & { …; } …`. The ordering rule is never explained.                     | The ALT-1 sentence: order is what keeps a reader alive until after what it reads.          |
| Naming         | 8 (8, guess)            | `Registry`/`Container`, `include` (not Elysia's `use`), `own`/`defer`, `buildFailed`/`aborted`/`disposeFailed` are all clear.                                                                                                                                      | Nothing needed.                                                                            |
| Readability    | 7 (7.5, guess)          | container.ts 394 lines, diagnostics.ts 267 lines of type-level code, main.ts 240.                                                                                                                                                                                  | Only helps if a design deletes type code without losing safety; none survived the probes.  |
| White label    | 7 (7, guess)            | Another copy of the package is accepted by `isAbort` (errors.ts:43-46) but rejected by `include` (container.ts:128-139).                                                                                                                                           | A consistent stance on duplicate copies (ALT-6).                                           |
| Interface      | 8 (7.5, guess)          | Six registry methods, `run`/`runMain`. Generic `Registry<N,P>` helpers are still unsupported (Limits).                                                                                                                                                             | Accept that limit. The prototype does not remove it either (`NewKey` still guards `any`).  |
| Clarity        | 7 (6, guess)            | The ordering rule is stated three times but never explained (README:98, :174, :498).                                                                                                                                                                               | ALT-1.                                                                                     |
| Low complexity | 5.5 (6.5, guess)        | 267 lines of diagnostics. The prototype cuts the type section to 70 lines plus the reused ClassError family, about 35% fewer type lines.                                                                                                                           | Not reachable without dropping order safety, and type-check time does not improve (ALT-3). |
| Tree shaking   | 8 (8, guess)            | `bun build --minify`: importing only `ContainerError` is 328 B (251 gz). A started `Registry` is 3574 B (1593 gz). An unused chain stays at 3553 B. `/main` is 2317 B and separate.                                                                                | Users would have to write their own pure annotations. Not worth it.                        |

## Findings

### ALT-1, Major

- **Scope**: README, "Lifetime and key visibility" and "Feature modules".
- **Finding**: The README states the rule "include a module after the keys it needs" / "provide it before its first reader" as if it were arbitrary. It never says that registration order is build order and that dispose runs in reverse. That fact is what guarantees `repo` is disposed while `db` is still open. Without the reason, a reader sees a hand-sorting chore and wants an order-free design. That design breaks disposal (ALT-2).
- **Evidence**: grep finds "newest first" at README:3, 44, 92, 518, 554 and the ordering rule at 98, 174, 498. No line connects the two.
- **Fix**: Add one sentence under "Lifetime and key visibility": "Registration order is build order, and dispose runs in reverse: a reader comes after what it reads, so it is disposed while its dependencies are still open." Not breaking.

### ALT-2, Major (advisory: refuted redesign)

- **Scope**: The `Registry` type model and `buildContainer` (container.ts:194-300).
- **False compromise tested**: "Order safety requires the human to sort providers by hand."
- **Proposed resolution (Inversion)**: `Needs` becomes the raw set of reads, checked once at `start`/`include`/`ContainerOf`. Every provider gets one shared, frozen, getter-backed view of the container. A getter for a key not built yet throws. Reads made after start (most classes, e.g. `Authenticate` reads `this.deps.sessionRepo` inside `execute`) work in any order. Method-time cycles work.
- **Evidence** (prototype below; tsc 7.0.2; Bun):
  - **What works**: order-free building runs (`include(users).class("db")`, with `repo` before `db`, gives `q db://x`). A method-time cycle A↔B runs. `run()` from the current `main.ts` drives the prototype (exit 0). The clean-architecture `container.ts` type-checks unchanged. All sentence errors still fire: unmet, wrong type, conflicting reads, duplicate, positional class, TS2339, three unmet keys giving TS2739.
  - **Dispose order (fails)**: `dispose order: db closed, repo closed`. `db` was built after `repo`, so it is disposed before `repo`, which still holds it. Without runtime knowledge of what each class reads, nothing can reorder this. That makes the current ordering a system bound.
  - **Type cost (no gain)**, median of 3 runs, check time and instantiations:

    | Shape                                 | Current            | Prototype        |
    | ------------------------------------- | ------------------ | ---------------- |
    | (1) 60-step chain                     | 0.037 s, 121,852   | 0.029 s, 47,829  |
    | (2) 200-step chain                    | 0.525 s, 1,060,132 | 0.531 s, 329,789 |
    | (2) + `ContainerOf`                   | 0.531 s, 1,193,072 | 0.485 s, 378,301 |
    | (3) 200-key mixed + start             | 0.277 s, 563,222   | 0.254 s, 512,584 |
    | (4) module + 20 unannotated factories | 0.008 s, 27,567    | 0.005 s, 21,026  |

    Instantiations drop by about 70%, but check time on (2) does not move.

  - **Runtime**: start with 2000 keys: 43.4 ms current vs 0.56 ms prototype. But 5e6 two-level `deps` reads take 8.1 ms vs 57.2 ms: a getter read costs about 5 ns more, on every request, forever. Spreading `{ ...deps }` during construction throws on the first key not built yet.
  - **Hover**: module types show their raw reads instead of their real needs (see HX).
- **Secondary liabilities**: dependencies are disposed before their dependents; construction-time order errors move from compile time to start time; wrong-type errors move from the provider line to the `start()` line; reads are slower.
- **Fix**: Do not adopt. Keep ordered build and dispose. Record the reason through ALT-1.

### ALT-3, Nit

- **Scope**: diagnostics.ts (`AddNeeds`, `NewNeeds`, `FactoryDeps`), the per-step checks.
- **Finding**: Per-step sentence checks are not what drives type-check time. Moving every check to the boundary (prototype) leaves shape (2) at 0.531 s vs 0.525 s. A 200-key chain with no needs at all already takes 0.179 s in the current design. The cost comes from long chains of growing intersections, not from the sentences.
- **Evidence**: the table in ALT-2, plus plain200 at 0.179 s / 615,042 instantiations.
- **Fix**: Keep per-step sentences. They give the error at the offending line, and moving them buys nothing measurable.

### ALT-4, Nit

- **Scope**: README "Limits", second bullet.
- **Finding**: The README says to "split into modules past about 100 keys" without numbers. Measured: 200 need-adding factories in one chain take 0.525 s; the same 200 as four 50-key modules included by a host take 0.126 s (368,142 instantiations), about 4x faster. Splitting is the right fix (Segmentation); the README should give the number.
- **Fix**: Change the bullet to: "200 need-adding steps in one chain check in about 0.5 s, and in four modules of 50 in about 0.13 s." Not breaking.

### ALT-5, Nit

- **Scope**: `buildKey`, the per-provider copy (container.ts:296-301 `shortcut:`).
- **False compromise considered**: isolation (a copy per provider) vs. O(n) start.
- **Evidence**: a shared getter view starts in 0.56 ms vs 43.4 ms at 2000 keys, but reads cost about 5 ns more each, and in-place normalization (`options.timeout ??= 1000`, the stated reason for not freezing) would leak between providers. At 200 keys the copy costs about 1 ms (README).
- **Fix**: None. The existing `shortcut:` comment is accurate.

### ALT-6, Nit

- **Scope**: errors.ts:43-46 vs container.ts:128-139 (`AnotherCopyError`).
- **Finding**: `isAbort` recognizes a `ContainerError` from another copy of the package by its shape ("a module may bring its own copy"), while `include` rejects modules from another copy. The two are inconsistent about duplicate copies.
- **Proposed resolution (Intermediary)**: a versioned `Symbol.for("@elysian/di/providers@1")` protocol instead of the `#providers` brand.
- **Secondary liabilities**: anyone can read a registry's providers; the provider shape becomes a cross-version contract forever; the type brand would still be nominal (`#private` in two `.d.ts` files) and would need a phantom structural brand. That costs more than the dedupe advice saves.
- **Fix**: Keep the current behavior. Add one comment at errors.ts:43 saying that tolerating another copy here is deliberate because `include` already reports it.

## Top 3 improvements

1. ALT-1: one README sentence connecting registration order to safe disposal. It turns a chore into an invariant users understand.
2. ALT-4: put the measured module-split speedup in Limits (0.5 s to 0.13 s at 200 need-adding keys).
3. ALT-6: one comment that settles the duplicate-copy inconsistency, with no code change.

## Keep

- Ordered build and newest-first dispose, and the type-level ordering errors ("already a need"). ALT-2 shows that removing them disposes `db` before `repo`.
- Per-step sentence diagnostics. They cost nothing measurable (ALT-3) and point at the offending line.
- The per-provider deps copy: plain data reads, and isolation for in-place normalization (ALT-5).
- `Needs`/`Provides` as plain intersections, the unannotated-factory guard, and needs shown as real needs on hover.
- Separate `/main` entry, `sideEffects: false`, diagnostics as types only (328 B for `ContainerError` alone).

### Prototype (`proto.ts`, rejected; it reuses the unchanged helpers from src)

```ts
// Prototype: order-free registry. Needs accumulate as raw reads; every key check runs once, at
// start()/include()/ContainerOf. Providers share one read-only live view instead of a per-provider copy.
import {
  ContainerError,
  isAbort,
} from "/Users/jirayu/Sandbox/elysian/packages/di/src/errors.ts";
import type { FactoryContext } from "/Users/jirayu/Sandbox/elysian/packages/di/src/container.ts";
import type {
  AnotherCopyError,
  ClassError,
  DepsOf,
  Flat,
  GenericRegistryError,
  OrElse,
  PublicShape,
} from "/Users/jirayu/Sandbox/elysian/packages/di/src/diagnostics.ts";

export type { FactoryContext };
export type Container<Provides extends object> = Readonly<Provides>;

// ---- types: per step only "is this key new"; everything else is checked once in StartErrors ----
type UnionKeys<T> = T extends unknown ? keyof T : never;
type SingleKey<K extends string, A = K> =
  {} extends Record<K, 0>
    ? "a key must be one string literal"
    : K extends unknown
      ? [A] extends [K]
        ? K
        : "a key must be one string literal"
      : never;
type NewKey<K extends string, Provides> = [unknown] extends [Provides]
  ? GenericRegistryError
  : [K] extends [UnionKeys<Provides>]
    ? `${K} is already provided: prefix it, or override() it in tests`
    : [K] extends ["then"]
      ? "then is reserved: pick another key"
      : SingleKey<K>;
type ConflictError<K extends string> =
  `${K} is read with conflicting types: give every reader of it one type`;
// Keys whose readers want types nothing satisfies at once ("fast" and "slow"): `{ mode: "fast" } &
// { mode: "slow" }` reduces to `never`, which would hide every need, so the step records a sentence.
type Conflicts<Needs, D> = {
  [K in keyof D & keyof Needs]-?: [Needs[K] & D[K]] extends [never] ? K : never;
}[keyof D & keyof Needs] &
  string;
type AddReads<Needs, D> = [keyof D] extends [never]
  ? Needs
  : [Conflicts<Needs, D>] extends [never]
    ? Needs & D
    : Needs & {
        readonly [K in Conflicts<Needs, D> as ConflictError<K>]: never;
      };
// An unannotated factory reads `Needs & Provides` itself: adding it again would grow the type each step.
type FactoryReads<Needs, Provides, D> = [Readonly<Needs & Provides>] extends [D]
  ? Needs
  : AddReads<Needs, D>;
type Provided<P, K> = P extends unknown
  ? K extends keyof P
    ? P[K]
    : never
  : never;
type NamedKey<K> = string extends K ? never : number extends K ? never : K;
// One sentence per key that breaks the start: never provided, conflicting readers, or wrong type.
type KeyError<Needs, Provides, K extends keyof Needs & string> = [K] extends [
  UnionKeys<Provides>,
]
  ? [Provided<Provides, K>] extends [Needs[K]]
    ? never
    : `${K} has the wrong type: provide the type every reader reads`
  : {} extends Pick<Needs, K>
    ? never // optional and not provided
    : K extends ConflictError<string>
      ? K
      : `${K} is needed but never provided: provide it, or include() this module in a host that provides it`;
export type StartErrors<Needs, Provides> = {
  [K in keyof Needs & string]-?: [NamedKey<K>] extends [never]
    ? never
    : KeyError<Needs, Provides, K>;
}[keyof Needs & string];
type StartCheck<Needs, Provides> = {
  readonly [S in StartErrors<Needs, Provides>]: S;
};
// A union of modules reads what every member reads.
type NeedsOf<M> = (
  M extends Registry<infer N, any> ? (n: N) => 0 : never
) extends (n: infer All) => 0
  ? All
  : never;
type ProvidesOf<M> = M extends Registry<any, infer P> ? P : never;

export type ContainerOf<R> = R extends (...args: never[]) => infer B
  ? ContainerOf<Awaited<B>>
  : R extends Registry<infer Needs, infer Provides>
    ? OrElse<StartErrors<Needs, Provides>, Container<Flat<Provides>>>
    : never;

type Provider = {
  build: (deps: object, context: FactoryContext) => unknown;
  kind: "value" | "class" | "factory";
};

/**
 * Immutable list of providers. `Needs`: every key its providers read (declared or inferred);
 * what `Provides` lacks must come from the host. Order does not matter for reads made after
 * start; a read during construction must come after the key's provider, or start fails.
 */
export class Registry<
  in out Needs extends object = {},
  in out Provides extends object = {},
> {
  #providers: ReadonlyMap<string, Provider> = new Map();

  value<K extends string, V>(
    key: NewKey<K, Provides>,
    value: V,
  ): Registry<Needs, Provides & { readonly [_ in K]: V }> {
    return this.#add(key, { build: () => value, kind: "value" });
  }

  class<K extends string, C extends abstract new (...args: never) => unknown>(
    key: NewKey<K, Provides>,
    cls: OrElse<ClassError<Provides, C, K>, C>,
  ): Registry<
    AddReads<Needs, DepsOf<C>>,
    Provides & { readonly [_ in K]: InstanceType<C> }
  > {
    const build = (deps: object) =>
      new (cls as new (deps: object) => unknown)(deps);
    return this.#add(key, { build, kind: "class" });
  }

  factory<K extends string, V, D extends object = Readonly<Needs & Provides>>(
    key: NewKey<K, Provides>,
    make: (deps: D, context: FactoryContext) => V,
  ): Registry<
    FactoryReads<Needs, Provides, D>,
    Provides & { readonly [_ in K]: Awaited<V> }
  > {
    return this.#add(key, {
      build: make as Provider["build"],
      kind: "factory",
    });
  }

  include<M extends object>(
    module: [unknown] extends [Provides]
      ? GenericRegistryError
      : M extends Registry<any, infer MP>
        ? OrElse<
            `${keyof MP & UnionKeys<Provides> & string} is already provided: include a shared module once, or prefix the key`,
            M
          >
        : M extends { start(...args: never): unknown }
          ? AnotherCopyError
          : "include() takes a Registry",
  ): Registry<Needs & NeedsOf<M>, Provides & ProvidesOf<M>> {
    if (
      typeof module !== "object" ||
      module === null ||
      !(#providers in module)
    )
      throw new TypeError(
        typeof (module as { start?: unknown } | null)?.start === "function"
          ? ("this module comes from another copy of @elysian/di: list it in peerDependencies and dedupe" satisfies AnotherCopyError)
          : `include() takes a Registry, got ${module === null ? "null" : typeof module}`,
      );
    let next: Registry<any, any> = this;
    for (const [key, provider] of (module as Registry<any, any>).#providers) {
      if (this.#providers.has(key))
        throw new TypeError(
          `"${key}" is already provided: include a shared module once, or prefix the key`,
        );
      next = next.#add(key, provider);
    }
    return next;
  }

  override<K extends keyof Provides & string>(
    key: K,
    value: PublicShape<Provides[K]>,
  ): Registry<Needs, Provides> {
    if (!this.#providers.has(key))
      throw new TypeError(`"${key}" was never provided: check the spelling`);
    return this.#with(key, { build: () => value, kind: "value" });
  }

  async start(
    this: [StartErrors<Needs, Provides>] extends [never]
      ? object
      : StartCheck<Needs, Provides>,
    options: [StartErrors<Needs, Provides>] extends [never]
      ? { signal?: AbortSignal | undefined }
      : StartErrors<Needs, Provides> = {} as never,
  ): Promise<Container<Flat<Provides>> & AsyncDisposable> {
    const { signal } = options as { signal?: AbortSignal | undefined };
    const providers = (this as Registry<Needs, Provides>).#providers;
    return (await buildContainer(providers, signal)) as Container<
      Flat<Provides>
    > &
      AsyncDisposable;
  }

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

// ---- runtime: one shared read-only view; getters throw for a key read before it is built ----
async function buildContainer(
  providers: ReadonlyMap<string, Provider>,
  outer: AbortSignal | undefined,
): Promise<AsyncDisposable> {
  const built: Record<string, unknown> = Object.create(null);
  let building: string | undefined;
  const view: Record<string, unknown> = Object.create(null);
  for (const key of providers.keys())
    Object.defineProperty(view, key, {
      enumerable: true,
      get() {
        if (key in built) return built[key];
        throw new TypeError(
          `"${key}" is read before it is built: provide it before "${building}", or read it after start`,
        );
      },
    });
  Object.freeze(view);
  const disposals = new Disposals();
  const startAbort = new AbortController();
  const forward = () => startAbort.abort(outer!.reason);
  if (outer?.aborted) forward();
  else outer?.addEventListener("abort", forward, { once: true });
  try {
    if (startAbort.signal.aborted)
      throw new ContainerError("aborted", undefined, startAbort.signal.reason);
    for (const [key, provider] of providers) {
      building = key;
      await buildKey(key, provider, built, view, startAbort.signal, disposals);
      if (startAbort.signal.aborted)
        throw new ContainerError("aborted", key, startAbort.signal.reason);
    }
  } catch (error) {
    const failure = error as ContainerError;
    startAbort.abort(failure);
    const disposeErrors = await disposals.disposeAll();
    throw disposeErrors.length
      ? new ContainerError(
          failure.code,
          failure.key,
          failure.cause,
          disposeErrors,
        )
      : failure;
  } finally {
    outer?.removeEventListener("abort", forward);
  }
  // The container is its own object: a provider holding the view cannot reach the disposer.
  const container = Object.assign(Object.create(null), built);
  let disposed: Promise<void> | undefined;
  Object.defineProperty(container, Symbol.asyncDispose, {
    value: () =>
      (disposed ??= Promise.resolve()
        .then(() => disposals.disposeAll())
        .then(([first, ...rest]) => {
          if (!first) return;
          throw rest.length
            ? new ContainerError(first.code, first.key, first.cause, rest)
            : first;
        })),
  });
  return Object.freeze(container);
}

async function buildKey(
  key: string,
  provider: Provider,
  built: Record<string, unknown>,
  view: object,
  signal: AbortSignal,
  disposals: Disposals,
): Promise<void> {
  let running = true;
  const assertRunning = () => {
    if (!running)
      throw new TypeError(
        `defer() and own() of "${key}" work only while its factory runs`,
      );
  };
  const context: FactoryContext = {
    signal,
    defer: (dispose) => (assertRunning(), disposals.defer(key, dispose)),
    own: (value) => (assertRunning(), disposals.own(key, value), value),
  };
  try {
    let value = provider.build(view, context);
    if (provider.kind === "factory") value = await value;
    if (provider.kind === "value") disposals.borrow(value);
    else disposals.own(key, value);
    built[key] = value;
  } catch (cause) {
    throw new ContainerError(
      isAbort(cause, signal) ? "aborted" : "buildFailed",
      key,
      cause,
    );
  } finally {
    running = false;
  }
}

class Disposals {
  readonly #disposers: (() => Promise<void>)[] = [];
  readonly #seen = new Set<unknown>();
  borrow(value: unknown): void {
    this.#firstSeen(value);
  }
  #firstSeen(value: unknown): boolean {
    if (this.#seen.has(value)) return false;
    if (typeof value === "object" || typeof value === "function")
      this.#seen.add(value);
    return true;
  }
  own(key: string, value: unknown): void {
    if (!this.#firstSeen(value) || value == null) return;
    const d = value as Partial<AsyncDisposable & Disposable>;
    const dispose = d[Symbol.asyncDispose] ?? d[Symbol.dispose];
    if (typeof dispose === "function")
      this.defer(key, () => dispose.call(value));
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
  async disposeAll(): Promise<ContainerError[]> {
    const failures: ContainerError[] = [];
    for (const dispose of this.#disposers.splice(0).reverse())
      await dispose().catch((error: ContainerError) => failures.push(error));
    return failures;
  }
}
```

The probe output behind ALT-2:

- `2 early read: buildFailed x | buildFailed "x": "db" is read before it is built: provide it before "x", or read it after start`
- `3 rollback: buildFailed "boom": nope | disposed: db closed`
- `4 view has disposer: false | frozen: true`
- `6 method-time cycle: b`
- `7 exit code: 0`

The scratch directory `/tmp/di-review14-RadicalAlternatives14` has been deleted.

Not checked: the full test suites, Node and Deno runtime behaviour of the prototype, tsc versions other than 7.0.2, and union-of-modules needs that conflict in the prototype. Shape 3 used my own value/class/factory mix (every third key, with the unannotated factory reading the value two keys earlier), so other mixes may give different numbers.
