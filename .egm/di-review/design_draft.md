# Design: @elysian/di v2 surface

Consumers: TypeScript backend teams wiring services with no codegen and no decorators. The core targets any framework. Elysia is a recipe, not a dependency. Maintainers get a smaller core with one error type and one lifecycle path.

Decisions D1 to D4 come from `goldfish_review_report.md`. The review metrics in `review/consolidated_review_report.md` are the success bar.

## Public API

```ts
// @elysian/di
export class Registry<in out N extends object = {}, in out P extends object = {}> {
  static needs<N extends object>(): Registry<N>;
  value<K extends string, V>(key: New<K, N & P>, value: V, options?: Own<V>): Registry<N, P & Entry<K, V>>;
  class<K extends string, V, D extends object>(key: New<K, N & P>, cls: (new (deps: D) => V) & NeedsMet<N & P, D, K>, options?: Own<V>): Registry<N, P & Entry<K, V>>;
  factory<K extends string, V>(key: New<K, N & P>, make: (deps: N & P, scope: Scope) => V, options?: Own<Awaited<V>>): Registry<N, P & Entry<K, Awaited<V>>>;
  include<N2 extends object, P2 extends object, const R extends Rename<N2, P2> = {}>(module: Registry<N2, P2> & NeedsMet/Clash checks over Renamed<.., R>, rename?: R): Registry<N, P & Renamed<P2, R>>;
  override<K extends keyof P & string>(key: K, value: Fake<P[K]>, options?: Own<P[K]>): Registry<N, P>;
  start(options?: { signal?: AbortSignal }): Promise<Container<P>>; // only when N is {}
}
export interface Scope { readonly signal: AbortSignal; defer(release: () => unknown): void; own<T>(value: T): T } // valid only while its factory runs (SC-5)
type Own<V> = { dispose?: ((value: V) => unknown) | false };
export class Container<out P extends object> {
  get<K extends keyof P & string>(key: K): P[K];
  inject<R>(fn: (deps: P) => R): R;
  dispose(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
}
export type ContainerOf<R>;
export class ContainerError extends Error {
  reason: "duplicate" | "missing" | "build" | "dispose" | "disposed" | "aborted";
  key: string | undefined;
  suppressed: readonly ContainerError[]; // disposal failures during rollback or dispose()
}

// @elysian/di/main
export function run(registry | ((shutdown) => registry), serve, options?: { signal?: AbortSignal; onError?: (e: unknown) => void }): Promise<number>; // exit code, never touches process
export function runMain(same, options?: { signals?: readonly NodeJS.Signals[]; shutdownTimeout?: number; onError? }): Promise<never>;
```

## Data shape

- Builder: immutable linked list of steps (`value` / `make` provider with `dispose` policy, `module` with an optional rename map, `override`). Kept: it is cheap and keeps `start()` linear.
- Start: deps is a null-prototype object filled in build order. No hidden getters, no `preventExtensions`, no `order` reason (D4, CX-2).
- Ownership: one `AsyncDisposableStack` per started container. `class` and `factory` results are owned by default (`Symbol.asyncDispose ?? Symbol.dispose`); `options.dispose` replaces that, `false` borrows. `value` and `override` are borrowed by default; `options.dispose` adopts them. `scope.defer` and `scope.own` push onto the same stack, so release order is reverse acquisition order. No `onInit` (D2). An object closes at most once per container, and a provider returning an object it was given adopts nothing (SC-1); sharing across containers needs `{ dispose: false }`.
- Abort: start is sequential; a factory's result is adopted, then the signal is checked. A throw is `aborted` only when the signal aborted and the cause is `signal.reason` or named `AbortError`; anything else is `build` (SC-3). On failure the internal signal aborts before rollback.
- Signals: `start` derives an internal start signal from `options.signal` and detaches it when start settles. `scope.signal` never fires after `start()` resolves. Lifetime cancellation belongs to the host (`run` passes its own signal to `serve`).
- Rename: `include(module, { moduleKey: "hostKey" })`. A module's providers read deps through a key-mapping view only when a rename is in effect. Provided keys are registered under the host name.

## Errors

Every rejection of `start()`, `dispose()` and every throw of `get()` is a `ContainerError`.

| reason    | when                                                     | key                         | cause            |
| --------- | -------------------------------------------------------- | --------------------------- | ---------------- |
| duplicate | a key is provided twice (runtime path for JS and casts)  | the key                     | none             |
| missing   | `override` of an unprovided key, `get` of an unknown key | the key                     | none             |
| build     | a constructor or factory threw                           | the key                     | the thrown value |
| aborted   | the start signal aborted                                 | the key being built, if any | `signal.reason`  |
| dispose   | a release threw                                          | the key                     | the thrown value |
| disposed  | `get` / `inject` after `dispose()`                       | none                        | none             |

The message is `<reason>: <plain sentence> ("key")` plus `cause.message` when the cause is an `Error`. Thrown non-Error values are never stringified into the message (WL-6).

## Type errors

- `class` infers the constructor's deps type and reports `provide <keys> before "<key>"` when the registry lacks them (DX-1).
- `include` reports `provide <keys> before this module` and `<keys> is already provided` against renamed keys.
- `start()` on a module reports `a module cannot start: include() it in a Registry`.

## Package

- `"sideEffects": false`, `engines.node >= 24` (AsyncDisposableStack, `await using`).
- Entries unchanged: `.` and `./main`.

## Migration

`Container` to `Registry`, `Graph` to `Container`, `GraphOf` to `ContainerOf`, `use` to `include`, `call` to `inject`, `ResolutionError` to `ContainerError`. A class with `onInit` becomes a `.factory` that constructs then initializes; `examples/clean-architecture` migrates in the same change.

## Success criteria

1. `bun fmt --check && bun run lint && bun run typecheck && bun test && bun run --filter @elysian/di test:node` pass.
2. WL-2: a foreign object is never called by a house convention (no `onInit`); an object shared by two containers stays open with `{ dispose: false }`; inside one container it closes once; a factory that `own()`s a resource then throws closes it once.
3. Wrong-order `class` registration produces a type error naming the missing key and the word "before".
4. Every `start()` rejection in tests is `instanceof ContainerError`; aborted starts have `reason === "aborted"`.
5. `run()` is tested in-process with no `process` listener added.
6. Metrics re-measured: longest function 30 LOC or fewer, `Container`-import bundle at or below the baseline 3279 B min, README has install, a hello of 10 lines or fewer before any framework code, and a Terms block.
