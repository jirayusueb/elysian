## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                            | What would make it 10                                                                                     |
| -------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| CX-loc         | 7          | 590 non-comment source lines. `container.ts` has 404: 152 are types only, 97 are `Registry`, 155 are runtime functions. `main.ts` has 138, `errors.ts` 41, `index.ts` 7. Tests are 2274 lines and the README 435.                                                                                                                                                                                                    | Cut about 23 lines (CX-2, CX-4, CX-5). The other ~150 type lines are the sentence errors the owner chose. |
| CX-type-tricks | 5          | 31 type aliases and about 45 conditional branches in `container.ts:1-227`. Tricks used: `in out` variance, a typed `this` on `start`, `0 extends 1 & D` to detect `any`, union-to-intersection, `${never}` collapse, `{} extends Pick` for optional keys, and about 14 error sentences. One cost hotspot measured (CX-1). The `Conflicting` check costs about 3% and the class guards about 5% (measured, see Keep). | Skip `WrongType` on unannotated factories (CX-1).                                                         |
| CX-branches    | 7          | Branch tokens (`if`, `?:`, `??`, `&&`, `\|\|`, `catch`): container runtime 33, `main.ts` 23, `errors.ts` 12. About 9 of them only serve CX-2 and CX-4.                                                                                                                                                                                                                                                               | Delete the cleanup branches from CX-2 and the defensive `try/catch` from CX-4.                            |
| CX-concepts    | 6          | 14 public exports (6 from `.`, 8 from `/main`). 13 README terms. 3 cleanup forms (function, `AsyncDisposable`, `Disposable`) plus a "container key is skipped" rule. 3 error codes. 3 ways an error counts as an abort.                                                                                                                                                                                              | One cleanup form (a function). Fold the "Feature module", "Shared module" and "Host" terms into "Module". |

## Findings

### CX-1, Major

- **Scope:** `container.ts`, the `factory()` parameter `deps: OrElse<WrongType<Provides, D, K>, D>`.
- **Finding:** When the factory is unannotated, `D` defaults to `Readonly<Needs & Provides>`. `WrongType` then compares every key `Provides` has with itself, which can never fail. The work is O(n) per step, so O(n²) over a chain, and it buys nothing.
- **Evidence:** tsc 7.0.2 check time, 3 runs each:

  | Benchmark                                     | Now                                           | With the guard                                  |
  | --------------------------------------------- | --------------------------------------------- | ----------------------------------------------- |
  | 200-key mixed value/class/factory chain       | 0.437 / 0.442 / 0.450 s (423k instantiations) | 0.186 / 0.189 / 0.203 s (272k), **2.3x faster** |
  | 200-step need-adding chain                    | 0.786–0.800 s                                 | 0.804–0.806 s (+2%)                             |
  | 60-step chain                                 | 0.043 s                                       | 0.052 s (101k → 108k instantiations)            |
  | Module shape (2 need-adding + 20 unannotated) | 0.006 s                                       | 0.005 s                                         |

  Removing the check outright gives 0.154 s on the mixed chain, so it accounts for 65% of that check time. With the guard, `types.test.ts` and `container.test.ts` still pass tsc clean, so every `@ts-expect-error` still fires. The negative probe still reports `a has the wrong type for f`.

- **Fix:**
  ```ts
  deps: [Readonly<Needs & Provides>] extends [D] ? D : OrElse<WrongType<Provides, D, K>, D>
  ```
  This is exact. `WrongType` can only report a key when the full deps object is not assignable to `D`, so skipping it when it is assignable loses nothing. The same comparison already sits in the return type, so tsc reuses it (hence only +2% on the 200-step chain). Not breaking.

### CX-2, Major

- **Scope:** `main.ts`: the `ServeCleanup` disposable arms, `runCleanup`, and the `containerKey` rule. README "Running a process", step 4.
- **Finding:** This is the v10 "serve may return a disposable" change. It adds two more cleanup forms, and then a special rule: a disposable that is also a container key is skipped. The rule exists only because the disposable form exists.
  - The package's target users don't benefit. Measured on Bun 1.4: `new Elysia().listen(0)` returns the Elysia instance, which has neither `Symbol.dispose` nor `Symbol.asyncDispose`. `Bun.serve()` does have `Symbol.dispose`.
  - The example app still writes `return () => app.stop()`.
  - What it saves the user is writing `() => server.close()` once.
  - **Counter-argument:** returning `createServer(...).listen(port)` directly from a `node:http` handler is idiomatic, and returning an Elysia instance is a type error (verified), so the form is safe.
- **Evidence:** About 14 code lines, 1 exported type, 3 README sentences and 2 tests, all to support one extra spelling.
- **Fix:** `[BREAKING]` Make the return type `void | (() => unknown) | Promise<...>`. Delete `runCleanup` and `containerKey`, and always call the returned function. That removes one concept and the special rule.

### CX-3, Nit

- **Scope:** `main.ts`, `runCleanup`, compared with `disposerOf` in `container.ts`.
- **Finding:** Both look up the disposer the same way (`asyncDispose ?? dispose`), but they behave differently. `disposerOf` ignores a disposer that is not a function. `runCleanup` calls it and throws a `TypeError`, which then becomes exit code 1.
- **Fix:** This goes away with CX-2. If CX-2 is not taken, move `disposerOf` into `errors.ts` (`main.ts` already imports that file) and reuse it.

### CX-4, Nit

- **Scope:** `errors.ts`: the `try/catch` in `isAbort` and the `try/catch` in `messageOf`.
- **Finding:** Both guard against error objects whose `name` or `message` getter throws. Nothing in normal use produces such a value; it takes a Proxy or a deliberately hostile getter.
- **What happens without them:** the start still rejects, and the rollback still runs from `buildContainer`'s `catch`. The rejection would be a raw `TypeError` instead of a `ContainerError`.
- **Fix:** Delete both (about 7 lines and 1 test). Keep the shape check in `isAbort`: it is the only abort check, not just a guard for duplicate package copies.

### CX-5, Nit

- **Scope:** `container.ts`, the first branch of `ContainerOf` (`R extends (...args) => infer B`).
- **Finding:** This gives two spellings for one thing. The example app already writes `ContainerOf<ReturnType<typeof createRegistry>>` (as `AppRegistry`).
- **Fix:** `[BREAKING]` Accept only a `Registry`, and update the README recipe to use `ReturnType`.

### CX-6, Nit

- **Scope:** README "Limits": "200 steps of need-adding factories type-check in about 0.5 s with tsc 7".
- **Evidence:** Measured 0.785–0.800 s check time (0.9 s wall) for exactly that shape on this machine.
- **Fix:** Say "under 1 s", or quote the measured number with the hardware.

### CX-7, Nit

- **Scope:** README "Terms" (13 entries).
- **Finding:** "Feature module", "Shared module" and "Host" exist only in the docs; the code has none of them. "Publishing a module" repeats the same rules a third time.
- **Fix:** Keep one "Module" term. Move the guidance on prefixed keys and on including shared modules once into the Feature modules section.

## Top 3 improvements

1. **CX-1:** the `WrongType` guard. One conditional, 2.3x faster type-checking of mixed chains, no change in behavior.
2. **CX-2:** a cleanup function as the only cleanup form. This deletes `runCleanup`, the container-key rule, and one exported concept.
3. **CX-4 and CX-5:** delete the defensive `try/catch` blocks and the second `ContainerOf` spelling.

**Smallest version:** with every owner decision kept, the README use cases need about **567 non-comment lines**, down from 590. Nothing new has to be added. The only big remaining lever is the sentence-style type errors, about 150 type lines. Removing them would reverse an owner decision, I am not recommending it, and the "about 400 lines" without them is a guess.

## Keep

- **A separate deps copy per provider (v10).** Start takes 1.1 ms at 200 keys, about the same as passing the shared object. It only grows quadratically beyond what tsc can check anyway: 49 ms at 2000 keys, 300 ms at 5000 (measured).
- **The `Conflicting` check in `AddNeeds`.** Removing it saves only about 3% on the 200-step chain (0.813 → 0.786 s).
- **The class guards (`ClassError`).** They cost about 5% on the mixed chain (0.44 → 0.417 s without them).
- **Copying the `Registry` `Map` on every step.** Building a 2000-key registry takes 21 ms.
- **The hand-written `Disposals`, `disposeOnce` (dispose can be called twice safely), the null-prototype container, and the reserved `then` key.** Each is a few lines that prevent a real bug.
- **The example app's own type-check:** 0.049 s.

Not checked: Node and Deno runtime behavior, and whether `Bun.serve`'s dispose stops the server gracefully. Risk: I briefly created and deleted a probe file at `examples/clean-architecture/.srv-probe-simplicity10.ts` so it could resolve `elysia`, which broke the read-only rule on the repo. It is gone, and the scratch folder `/tmp/di-review10-Simplicity10` is deleted.
