## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | What would make it 10                                                  |
| -------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| CX-loc         | 4          | 454 code lines (container 289, errors 46, main 119) and 1,582 test lines across `container.test.ts`, `main.test.ts` and `types.test.ts`. I wrote a prototype at `/tmp/di-review6-Simplicity6/mini.ts`. It covers the README's container use cases (hello, modules, alias, override, own, rollback, abort, idempotent dispose) in **134 code lines** after prettier, against 335 for container+errors today. A runtime smoke test passed: reverse dispose, alias disposed once, `disposeFailed`/`buildFailed` codes. A `runMain` with signals, exit code and `await using` takes about 20 lines. Total ≈155 vs 454 (−65%). | Core ≤150 lines; `main` ≤30.                                           |
| CX-type-tricks | 4          | `container.ts` has 14 type aliases. Seven of them only build error sentences (`OrElse`, `SingleKey`, `NewKey`, `Missing`, `Mismatched`, `NeedsError`, `IncludeError`), plus `ClassTakesDeps`, a `(string & {})` completion hack, a guard on `this` and the same guard again on the options parameter. With plain assignability, the prototype catches all 9 misuse cases I tried using native tsc errors and 2 small template/conditional types (measured with `tsc --strict`).                                                                                                                                           | Rely on native assignability errors, with at most 2 conditional types. |
| CX-branches    | 5          | Across the 3 files: `if` 27, `?` 33, `try` 9. About ten of these exist only for hostile inputs: `message` getters that throw, `name` getters that throw, writes that bypass the types through casts.                                                                                                                                                                                                                                                                                                                                                                                                                      | Branch only on states real code produces.                              |
| CX-concepts    | 5          | 14 public exports (6 core, 8 in `main`), 6 error codes (3 of them reachable only through casts or plain JS), 3 signals with different lifetimes (README "Terms"), 3 disposal tools (`own`, `defer`, borrowed `value`), 2 ways to stop (`signal`, `stop(error)`). The consumer uses `Registry`, `module`, `value`, `class`, `factory`, `include`, `override`, `own`, `signal`, `ContainerOf` and `runMain(registry, serve)`, and nothing else.                                                                                                                                                                             | About 9 exports, 3–4 codes, 1 signal, 1 disposal tool.                 |

## Findings

### CX-1, Major

- **Scope:** `packages/di/src/container.ts#L36-L92`, `#L120-L131`, `#L169-L178`, `#L180-L189`.
- **Finding:** A layer of error-sentence types sits on top of checks that TypeScript already does by assignability. Its main job is better error wording, and part of it makes the editor worse: the override hack puts a fake key in completions.
- **Evidence:**
  - `type NeedsError<Has, Wants, Who extends string> = OrElse<\`provide ${Missing<Has, Wants>} before ${Who}\`, …>`
  - `// Completions also offer "<typed> was never provided": the price of the sentence error.`
  - The start guard is duplicated: `// Guarded too: a structural { start(options) } target skips the this check (run(module)).`
  - In the prototype, `cls: C extends new (deps: Readonly<N & P>) => unknown` produces these native errors (measured):
    - `Property 'db' is missing in type 'Readonly<{}>' but required in type '{ db: Db; }'`
    - `Type 'number' is not assignable to type 'Db'`
    - `'"nope"' is not assignable to parameter of type '"db" | "repo"'` for override
    - a this-type error for `module.start()`, and a parameter mismatch for a positional constructor
  - `types.test.ts` has 13 sentence assertions that would need rewriting.
- **Fix:**
  - Replace `Missing`/`Mismatched`/`NeedsError`/`OrElse`/`ClassTakesDeps`/`SingleKey` with constraint-based signatures.
  - Keep one `NewKey` (`K extends keyof Has | "then" ? \`${K} is taken\` : K`).
  - Make `include` a single conditional: `[N & P] extends [N2] ? unknown : "provide this module's needs first"`.
  - Use `override<K extends keyof P & string>` with no hack.
  - What you lose: the hint "wrap it in .factory()", and the type-level duplicate check across `include` (the runtime `duplicateKey` still catches it).
  - Changes error text only; no runtime API change.

### CX-2, Major

- **Scope:** `container.ts#L248-L276` (`rollBack`, `disposeOnce`), `#L330-L374` (`Disposals`, `disposerOf`), and `errors.ts#L16-L17`, `#L28` (`disposeErrors`).
- **Finding:** These about 60 lines re-implement `AsyncDisposableStack`, which is native on all three target runtimes. The README even names it as the alternative.
- **Evidence:**
  - `typeof AsyncDisposableStack` is `function` on Bun, on Node v26.5 and on Deno 2.9.8 (measured). Node 24.0 support is `[INFERENCE]` from its V8 13.6.
  - Native `disposeAsync()` disposes newest first, continues past failures, runs each callback once when called concurrently, resolves a re-entrant call without deadlock, and throws `ReferenceError` when `defer` is called after disposal (measured with `/tmp/di-review6-Simplicity6/re.mjs`).
  - `await using container` already wraps errors from the scope body in `SuppressedError`, so the flat `disposeErrors` list is a second convention next to the platform's.
- **Fix:** `[BREAKING]`
  - One `AsyncDisposableStack` per start. Each disposer wraps its error as `ContainerError("disposeFailed", key, cause)`.
  - Several failures surface as the native `SuppressedError` chain. Remove `disposeErrors`.
  - Keep the `seen` Set for the alias dedupe.
  - Add `disposed ??= stack.disposeAsync()` if a second caller must wait for the first dispose to finish. The native call resolves at once for a concurrent caller (measured: `runs 1`).

### CX-3, Major

- **Scope:** `main.ts#L4-L11` (`Startable`, `RunSource`), `#L125-L137` (`watchedSource`), `container.ts#L183-L188`.
- **Finding:** Two features have no consumer, and they force guard code into the core:
  - The structural `Startable` lets `run` accept any `{ start(options) }`.
  - The `(stop) => startable` form threads a callback into registry construction.
- **Evidence:**
  - The consumer calls `runMain(createRegistry(config), (c) => …)` (`examples/clean-architecture/src/main.ts#L8`).
  - A grep for `(stop)`, `Startable` or `stopTimeout` in the consumer's `src` finds nothing.
  - The options-parameter guard in `start` exists only because of `Startable`.
- **Fix:** `[BREAKING]`
  - `run(registry: Registry<{}, P>, serve, { signal })`. Delete `Startable`, `RunSource` and the options guard.
  - A provider that needs to stop the run gets an `AbortController` as a `.value("shutdown", ac)` and calls `ac.abort(error)`. `run` treats a non-signal reason as exit 1.

### CX-4, Major

- **Scope:** `main.ts#L101-L152`, `main.test.ts` (509 lines, 29 tests).
- **Finding:** A process supervisor grew inside a DI package:
  - a `stopTimeout` deadline armed from three places (`armDeadline` in the signal handler, the source wrapper and the serve wrapper)
  - double-signal exit
  - `onError`
  - the `StopServing`, `RunOptions` and `RunMainOptions` types

  `stopTimeout` duplicates what orchestrators already do: they send SIGKILL after their grace period.

- **Evidence:**
  - `// The deadline also arms on stop() from a provider, even during a start that hangs.`
  - Three tests exist only for `stopTimeout` combinations.
  - The hand-written equivalent is about 8 lines: `await using c = await r.start({ signal }); const stop = await serve(c, signal); await aborted(signal); await stop?.()`.
- **Fix:** `[BREAKING]`
  - `runMain(registry, serve, { signals? })` as a wrapper of about 15 lines around `run` of about 20.
  - Keep the second-signal `exit(1)` (one line, useful in dev).
  - Drop `stopTimeout` and `onError` (use `console.error`), and inline `StopServing` as `() => unknown`.
  - Exports in `main` go from 8 to 2.

### CX-5, Major

- **Scope:** `errors.ts#L47-L60` (`isAbort`), `container.ts#L225-L247` (internal `starting` controller, `forwardAbort`), `#L297-L298`.
- **Finding:** Telling `aborted` apart from `buildFailed` depends on heuristics:
  - the error's `name === "AbortError"`, read inside a try/catch in case the getter throws
  - a nested child `ContainerError`
  - a rule that a plain error thrown after the abort counts as a bug

  On top of that there is a second controller, so the factory signal "never fires after start". The README needs a "Signals" term to explain three signals with different lifetimes.

- **Evidence:**
  - `return (cause as Error | undefined)?.name === "AbortError";` inside a `try`.
  - README "Terms": "`start({ signal })` stops a start; `FactoryContext.signal` fires only while start runs; the `signal` passed to `serve` aborts on stop."
  - Builds are sequential (`for … await buildKey`), so when a key fails, no sibling work is in flight for the extra controller to cancel.
- **Fix:** `[BREAKING]`
  - Rule: `code = signal?.aborted ? "aborted" : "buildFailed"`.
  - Pass the outer signal straight to factories and delete `forwardAbort`, `starting` and `isAbort`'s name sniffing.
  - Cost: a real bug that happens during a shutdown is reported as `aborted` (exit 0).
  - Guess: the "never fires after start" rule protects factory background loops that keep the signal. That is an unstated use case; under `runMain` those loops would then stop at shutdown, which is arguably what you want.

### CX-6, Major

- **Scope:** `container.ts#L3-L14` (`defer`), `#L302-L328` (`openContext`, `assertRunning`), README table rows "defer(fn)".
- **Finding:** `defer` duplicates `own`, so there are two tools for one job.
- **Evidence:**
  - `own({ [Symbol.asyncDispose]: fn })`, or `own(new AsyncDisposableStack()).defer(fn)`, does the same thing.
  - The consumer uses only `context.own` and `context.signal` (`examples/clean-architecture/src/bootstrap/modules/db.ts#L13-L16`).
  - `container.test.ts` has 22 `defer` mentions.
- **Fix:** `[BREAKING]`
  - `FactoryContext = { signal, own }`.
  - With CX-2, a late `own` after dispose already throws the native `ReferenceError`. The `running` flag only guards against an `own` between start and dispose, which still disposes correctly. Drop the flag (about 20 lines).

### CX-7, Nit

- **Scope:** `errors.ts#L1-L7`, `container.ts#L191-L197`, README "Errors" table.
- **Finding:** Half of the error codes (`duplicateKey`, `missingKey`, `reservedKey`) are reachable "only via a cast or plain JavaScript", according to the README's own table. They still each get a row in the public union and in the docs.
- **Evidence:** `| missingKey | override of a key never provided. Thrown by the registry call (only via a cast or JS). |`
- **Fix:** `[BREAKING]` Use one code, `invalidKey`, with a message saying why. Or keep `duplicateKey` only: plain-JS `include` overlap is the one realistic case.

### CX-8, Nit

- **Scope:** `errors.ts#L36-L45` (`messageOf` try/catch), `errors.ts#L56-L59`.
- **Finding:** Defensive code against `Error` objects whose `message` or `name` getter throws. Real code never produces these.
- **Evidence:**
  - `// A message getter that throws must not turn a start failure into a raw TypeError.`
  - The test "an error whose message getter throws still rolls back as buildFailed" pins it.
- **Fix:** `cause instanceof Error ? \`: ${cause.message}\` : ""`. Delete the test.

### CX-9, Nit

- **Scope:** `container.ts#L19-L24`.
- **Finding:** `ContainerOf` also accepts a function type. The real consumer still writes `ContainerOf<ReturnType<typeof createRegistry>>` through an alias (`examples/clean-architecture/src/bootstrap/container.ts#L18-L19`).
- **Fix:** `[BREAKING]` (type-only) Accept registries only. `ReturnType` is the standard way to get there.

## Top 3 improvements

1. **Swap the hand-written disposal engine for `AsyncDisposableStack` (CX-2) and fold `defer` into `own` (CX-6).** About −80 lines and one fewer concept, and the error shape becomes the platform's `SuppressedError`.
2. **Shrink `@elysian/di/main` to `run(registry, serve, {signal})` plus a thin `runMain` (CX-3, CX-4, CX-5).** From 119 lines and 8 exports to about 35 lines and 2 exports, with one signal concept instead of three.
3. **Let tsc's native assignability errors replace the sentence-type layer (CX-1).** 14 type aliases become about 4, and the fake completion entry goes away. The errors name the exact missing key and the type mismatch, which the prototype confirmed on 9 of 9 misuse cases.

## Keep

- An immutable builder where order is dependency order, with no tokens and no decorators. Wiring by deps-object key keeps classes framework-free, and the consumer's unit tests need no container.
- The container is the deps object, frozen, with a non-enumerable `asyncDispose`, so it passes straight to `(deps: {db}) => …` handlers.
- Ownership split: `class`/`factory` results are owned, `value`/`override` are borrowed, and the `seen` dedupe makes the alias factory safe.
- `override` with `PublicShape`: fakes don't need `#private` members or disposers. The consumer's e2e tests use it heavily.
- `in out` variance on `Registry<N, P>`: one mechanism makes `module.start()` and missing needs type errors.
- `own` plus all-or-nothing rollback: this is what the consumer's `db` factory actually needs.

I only checked the prototype for container-level type errors and a runtime smoke test; I didn't run the package's test suite on it. The ~20-line `runMain` is a sketch, and Node 24.0 `AsyncDisposableStack` support is inferred: I only measured Node v26.5. Risk: CX-2 and CX-5 change observable error shapes (`disposeErrors` → `SuppressedError`; a bug during shutdown is reported as `aborted`), so any caller that matches on them breaks.
