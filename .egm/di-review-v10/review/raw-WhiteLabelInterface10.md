## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | What would make it 10                                                                                                                                                  |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WL-coupling      | 8          | **Core (`index`)** imports nothing. It needs ES2024+, `AbortController`/`AbortSignal` (types need `dom` or `@types/node`), `Symbol.asyncDispose`/`Symbol.dispose`, and null-prototype objects. **`main`** uses the `process` global (in `runMain` only), `Promise.try`, `AbortSignal.any`, `Promise.withResolvers`, and `console.error` as the default `onError`. Brand coupling is limited to the package name and one Elysia recipe in the README; nothing imports a framework. I ran `runMain` on Node 26.5 and Deno 2.9.8 with SIGTERM: exit 0, order `server closed → db disposed`. With `stopTimeout` it exits 1 and reports through `onError`; a second signal exits 1 with `second SIGINT while stopping`. | Nothing needed for the targets it names. Engines without `Symbol.asyncDispose` (Safari) fail silently because nothing detects it, but those runtimes are out of scope. |
| WL-surface       | 8          | 14 exported names (index 6, main 8). `Registry` has 6 methods, `FactoryContext` 3 members, `ContainerError` 3 fields. Minified sizes: `import {Registry}` 3127 B (1395 gz), `{ContainerError}` 328 B, `{run}` 1542 B and does not pull in `Registry`.                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Hide internal type aliases (`NewKey`, `AddNeeds`, …) from hovers. Owned by the DX reviewers.                                                                           |
| WL-consistency   | 7          | Ownership rules hold: owned = `class`/`factory`/`own`, borrowed = `value`/`override`. Three inconsistencies: (1) a cleanup returned by `serve` that is a container key runs if it is a function and is skipped if it is a disposable; (2) failures raised by `run` itself are plain `Error`s with no code, while start and dispose failures carry codes; (3) `isAbort` recognises `ContainerError` by shape, but the README tells users to use `instanceof` (across two copies it returned `false`).                                                                                                                                                                                                               | WL-3, WL-4, WL-2.                                                                                                                                                      |
| WL-contract      | 7          | The sentence errors were accurate in every case I probed: missing needs across nested and declared modules list both keys; union modules turn into an intersection of needs; clashing reads are caught; `EventEmitter`, `Map`, `URL`, `Date` get the right sentence; serve returning a non-disposable is rejected. Two exceptions: a generic `Registry<any, any>` gets a false sentence, and two package copies crash with an engine message.                                                                                                                                                                                                                                                                      | WL-1, WL-2.                                                                                                                                                            |
| WL-extensibility | 6          | Open points: `Startable` (a hand-made `{ start() }` ran under `run`), modules wired through needs (a diamond through needs starts), and module factories (functions that return a configured module). **Needs a fork:** wrapping or decorating a key that some module provides, per-key build hooks (timing or tracing at start), lazy/transient/scoped lifetimes, parallel start, symbol keys, generic helpers that add, include or override keys. Measured: `include` and `override` inside a function generic over `P extends { db: Db }` both fail.                                                                                                                                                            | Document the decoration gap. The remaining gaps are deliberate.                                                                                                        |

## Findings

### WL-1, Major

- **Scope:** `container.ts` `NewKey` (and `include`) on a generic `Registry<any, any>`.
- **Finding:** In a white-label plugin helper such as `function addHealth<R extends Registry<any, any>>(r: R) { return r.class("health", …) }`, tsc reports `"health is already provided: prefix it, or override() it in tests"`. That is false: there is no duplicate. `AnyKey<any>` covers every key, so every key counts as already provided. The README Limits section says generic helpers cannot add keys, but the error sends the integrator after a duplicate that does not exist.
- **Evidence:** I reproduced it against the real `src`: `addHealth` and `(x as Registry<any, any>).value("z", 1)` both give the "already provided" sentence. With the generic `Registry<N, P>` form you get an unreadable `NewKey<"logger", N, P>`.
- **Fix:** Add a first branch to `NewKey`: `[unknown] extends [Provides] ? "a generic Registry cannot add keys: export a module and include() it in the concrete host" : …`. Do not use `0 extends 1 & Provides`. I measured it: because `Provides extends object`, tsc collapses `1 & Provides` to `never`, so that guard never fires.
  - The guarded copy gave the new sentence on both probes.
  - Cost (best of 5, wall time, load average ~5):

    | Benchmark      | Before  | After   |
    | -------------- | ------- | ------- |
    | 60-step chain  | 0.109 s | 0.112 s |
    | 200-step chain | 0.857 s | 0.864 s |
    | 200-key mixed  | 0.520 s | 0.528 s |
    | Needs module   | 0.074 s | 0.079 s |

    All differences are within noise. Not breaking.

### WL-2, Major

- **Scope:** `Registry.include` (`module.#providers`); README "Publishing a module" and "Errors".
- **Finding:** A published module built against another copy of `@elysian/di` (version skew, or a vendor who listed it in `dependencies`) cannot be included. At runtime the engine throws its own private-field error, and the message never says "two copies". The README pushes users to `error instanceof ContainerError`, while the library's own `isAbort` avoids `instanceof` for exactly this reason.
- **Evidence:** Two copies of `src`, host `.include(vendorModule)`:
  - Bun: `TypeError Cannot access invalid private field (evaluating 'module.#providers')`.
  - tsc: `Property '#providers' in type 'Registry' refers to a different member…`.
  - A vendor-copy start failure checked with the host's class: `instanceof ContainerError` → `false`.
- **Fix:** Put the brand check `if (!(#providers in module)) throw new TypeError("this module comes from another copy of @elysian/di: list it in peerDependencies and dedupe")` in `include` before it reads. In the README Errors section, note that `instanceof` holds only with one copy. Not breaking, about 2 lines.

### WL-3, Nit

- **Scope:** `main.ts` `run`: the `containerKey` check; the `ServeCleanup` JSDoc.
- **Finding:** An identity heuristic decides whether a returned cleanup runs: `Object.values(container).includes(cleanup)`. Container-key functions run; container-key disposables are skipped. That includes a borrowed `.value` disposable, which the container never disposes either, so nothing cleans it up. The rule is written in the README but not in the JSDoc of `ServeCleanup`, `Serve` or `run`, which is what an integrator sees on hover.
- **Evidence:** `serve` returned `c.srv`, where `srv` is `.value({[Symbol.dispose]})`: disposed 0 times. A non-key disposable was disposed once. A container-key function ran once.
- **Fix:** Copy the rule into the `ServeCleanup` JSDoc ("a disposable that is a container key is skipped; return only what serve made"). Leave the heuristic in place: dropping it would close an owned `http.Server` twice, and Node rejects the second close (`ERR_SERVER_NOT_RUNNING`, from what I know of Node's API; I did not run it).

### WL-4, Nit

- **Scope:** `main.ts` `withStopTimeout`, `runMain` `onSignal`.
- **Finding:** `onError` receives coded `ContainerError`s, raw `serve` or `stop(error)` values, and two run-level failures (`stop took longer than stopTimeout (N ms)`, `second SIGTERM while stopping`) that are plain `Error`s. A host that sends errors to an error tracker with tags has to match those two by message text.
- **Fix:** Give them a stable `name`, e.g. `error.name = "TimeoutError"` for the timeout, which follows the platform's own convention. That adds no exports. Not breaking.

### WL-5, Nit

- **Scope:** Type contract for published modules (`AddNeeds` → `Conflicting`).
- **Finding:** When two readers inside a vendor module read one need with types that cannot both hold, the vendor's own tsc passes, because the module never starts by itself. The error first appears at the consumer's `.start()`, as `mode is read with conflicting types…`, on a line the consumer does not own.
- **Evidence:** A module `p(d: {mode:"fast"})`, `q(d: {mode:"slow"})` compiles. A host `.value("mode","fast").include(clash).start()` gets TS2741 with that sentence.
- **Fix:** Docs only: in "Publishing a module", tell vendors to type-test their module with a host that provides its needs. Moving the check into parameter position is ruled out (the owner measured about 15x on long chains).

### WL-6, Nit

- **Scope:** README "Deps object" term and the options-bag sentences.
- **Finding:** The options-bag rule says such a class "would receive the whole deps object, secrets included". But every class and every factory gets a copy of every earlier key, so the rule protects no secret that a required-key class does not already see. The rule's real value is catching an optional key that stays `undefined` at runtime. Separately, the deps copy has a null prototype, and the README documents that only for the container: a third-party class that calls `opts.hasOwnProperty(…)` throws.
- **Evidence:** `Object.keys(deps)` inside a provider → `["a", "secret", …]`. `deps.hasOwnProperty("a")` → `TypeError … is not a function`.
- **Fix:** Reword the sentence and the README to say "an optional key nothing provides would silently be undefined", and add "null prototype" to the Deps object term. Not breaking.

### WL-7, Nit

- **Scope:** README Limits; `override`.
- **Finding:** You cannot decorate a key that a module provides, for example to add tracing or caching on a vendor's `stripeClient` so the vendor's own readers get the wrapped version. `override` takes a fixed value: it cannot read the original or any deps. A new key such as `tracedStripe` does not reach the module's internal readers. Today that needs a fork, or a vendor that exposes a raw key.
- **Fix:** Do not add an API. Add one line to Limits ("no decoration of a provided key; modules that want wrapping should read a raw key such as `stripeClientRaw`"). For tests whose fake needs other deps or a lifecycle, the existing route is to override the upstream config key (for example `dbUrl`), which the README could say in one line.

### WL-8, Nit

- **Scope:** README Limits: "200 steps … about 0.5 s with tsc 7".
- **Finding:** This number does not match what I measured.
- **Evidence:** A 200-step need-adding chain gave `Check time: 0.795s`, `Instantiations: 883227` (tsc 7.0.2, `--extendedDiagnostics`). The machine was under load (average 5.3, other agents running), so the 0.5 s figure might hold on an idle machine; I did not verify that.
- **Fix:** Re-measure on an idle machine and state the hardware, or write "under 1 s".

## Top 3 improvements

1. **WL-2:** Make the two-copies failure explicit in `include` and correct the `instanceof` advice. This is the most likely failure in an ecosystem of published modules, and the fix is about 2 lines.
2. **WL-1:** Stop the false "already provided" sentence in generic helpers with the `[unknown] extends [Provides]` guard. Its cost on all three required benchmarks was within noise.
3. **WL-3 + WL-6:** Move the cleanup-skip rule and the null-prototype deps into the JSDoc and README, where integrators read them.

## Keep

- **Needs instead of nested includes.** Two feature modules that read `db`, plus one shared include in the host, start fine. This gives diamond composition without deduplication logic. Needs from declared, inferred, nested and union modules all surfaced correctly.
- **Core with zero imports.** `main` does not pull `Registry` into the bundle (1542 B minified), and `run` never touches `process`. `runMain` works on Node and Deno as tested.
- **`Startable` is structural.** A hand-made `{ start() }` ran and disposed under `run`.
- **Start abort and rollback.** A provider that ignores the signal reports `aborted "slow"` with the cause kept, and its earlier resources are disposed. A stop during start resolves 0.
- **Dispose errors.** All disposers run, newest first, and `disposeErrors` keeps the order. A non-Error thrown value (`"B-secret"`) stays out of the message.
- **Overrides keep their position and stay borrowed.** The fake's disposer was not called.

I did not check: Windows signal behaviour (my guess is that `process.on("SIGTERM")` under Deno on Windows may throw), browser or worker runtimes, the double-close error of Node `http.Server`, or the type-check timing on an idle machine. The scratch directory is deleted.
