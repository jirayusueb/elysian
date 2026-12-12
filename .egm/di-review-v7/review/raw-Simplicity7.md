Measured scratch work is in `/tmp/di-review7-Simplicity7/`. The repo was only read, never changed.

**Headline:** there's little left to cut. The runtime is already near the smallest version that covers the README's use cases. Most of the remaining weight is in the type-level error sentences. The highest-value finding is a type bug: including a union of modules is rejected even when the host provides every need, and the test that should catch this passes for the wrong reason.

## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | What would make it 10                                                                                              |
| -------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| CX-loc         | 7          | Code lines, excluding comments and blanks: container.ts 343, main.ts 119, errors.ts 46, index.ts 7, total 515. Comment lines: 101. Tests: 1953 lines (3.8× the code). README: 327 lines. My sketch at `/tmp/di-review7-Simplicity7/src/container.ts` has the same features minus the cuts below in 253 code lines (not formatted; about 265 formatted, a guess). Of the 90 lines it saves, about 30 come from real cuts. The rest come from merging four helpers into `build`, which does not make it easier to read.                                  | About 480 lines: make the cuts in CX-1/2/3 and keep the helpers.                                                   |
| CX-type-tricks | 5          | container.ts has 22 type aliases (100 of its 343 lines), 35 lines with a conditional, 10 `infer`, 8 template-literal error sentences and 11 `[X] extends [never]` guards. It also uses `in out` variance, and both the `this:` parameter and the `options` parameter of `start` repeat the same guard. The sketch has 19 aliases, 28 conditional lines and 4 `infer`. Type-check time with tsc 7.0.2 on a chain of `.class` calls: 50 keys 0.06 s, 150 keys 0.14 s, 300 keys 0.52 s. That grows faster than the key count, and the sketch is the same. | Every type trick backs an error sentence a user can see, and there is none that is broken (see CX-1).              |
| CX-branches    | 7          | Places where the code branches at runtime (`if`, `?:`, `??`, `?.`, `catch`): container 29, main 15, errors 9. The sketch's container has 24.                                                                                                                                                                                                                                                                                                                                                                                                           | Remove the guards that only defend against values that break TypeScript's types (CX-5).                            |
| CX-concepts    | 6          | 14 exports (6 in index, 8 in `/main`), 6 registry methods, 3 factory-context members (`signal`, `defer`, `own`), 6 error codes, 4 run options and 9 README "Terms", so about 33 names to learn.                                                                                                                                                                                                                                                                                                                                                        | About 28: 3 error codes instead of 6 (CX-2), and one rule for optional reads instead of two (CX-3).                |
| Tree shaking   | 9          | Minified with `bun build`: `import {Registry}` 3032 B (1369 B gzip), `runMain` 1757 B, `ContainerError` alone 331 B. `sideEffects: false`, and `./main` is a separate entry.                                                                                                                                                                                                                                                                                                                                                                           | Nothing worth doing. `Registry` is one class, so its methods can't be removed one by one, but it is already small. |

## Findings

### CX-1, Major: including a union of modules is broken, and its type test passes for the wrong reason

- **Scope:** `NeedsOf`, `ProvidesOf` and the conditional parameter of `include` in container.ts. The test at `types.test.ts` around lines 271-274.
- **Finding:** `NeedsOf` is meant to make a union of modules need what every member needs. In practice the current code rejects any union, including one whose host provides everything. The only test is a negative `@ts-expect-error` check, which passes for the wrong reason. A valid union is never tested.
- **Evidence:** In `/tmp/.../perf/u.ts`, `new Registry().class("db", Db).include(Math.random()>.5 ? repoModule : valueModule)` fails with TS2345 ("Types of parameters 'options' and 'options' are incompatible"). The sketch's `include` compiles the valid case and still rejects `new Registry().include(either)` when `either` needs `db`.
- **Fix:** Use `include<MN extends object, MP extends object>(module: OrElse<IncludeError<Needs, Provides, MN, MP>, Registry<MN, MP>>): Registry<AddNeeds<Needs, Unmet<Provides, MN>>, Provides & MP>`. Delete `NeedsOf` and `ProvidesOf`, which removes 2 aliases and 6 `infer`. Add a test where a valid union compiles. The rest of `types.test.ts` compiles against the sketch, except the intended cuts. Breaks nothing for users.

### CX-2, Major: errors that only a cast or plain JavaScript can cause are `ContainerError` codes

- **Scope:** `ContainerErrorCode` in errors.ts lines 1-7, `#with` in container.ts, and three rows of the README Errors table.
- **Finding:** `duplicateKey`, `unknownKey` and `reservedKey` can only be reached through a cast or untyped JavaScript; the README says so itself. They are programmer mistakes, not failures anyone handles by `code`. The library is also inconsistent here: a misused `defer()` or `own()` already throws `TypeError` (in `openContext`). The extra codes double the union every `catch` has to consider (6 codes instead of 3) and add 3 README rows about states TypeScript users can't reach.
- **Evidence:** The sketch throws `TypeError` in `#with`. 68 of 76 container tests pass, and the 8 failures are exactly these codes, plus one case where they appear as the `cause`. All 29 main tests pass.
- **Fix `[BREAKING]`:** Throw `TypeError` with the same message text. `ContainerErrorCode` becomes `"buildFailed" | "aborted" | "disposeFailed"`. Delete the 3 README rows.

### CX-3, Major: `.class` and an annotated `.factory` treat an optional read differently

- **Scope:** `NotProvidedOptional` and the `ClassError` branch that uses it. `types.test.ts` lines 88-93 against lines 276-285.
- **Finding:** v7's needs inference already turns an unprovided optional key into an optional need, which keeps its type check and its order check. That is how annotated factories behave. A class that reads the same key is a type error ("is optional and not provided"). So there are two rules for one situation, with an extra alias and README sentence to explain the difference.
- **Strongest counter-argument:** a class with an options bag (`{ verbose?: boolean }`) would silently receive the deps object. But the factory path already accepts exactly that, and if a host later provides `verbose`, it is still checked as "read before it is provided" or "has the wrong type".
- **Fix `[BREAKING]` (it accepts more code, it rejects none it accepted before):** Delete `NotProvidedOptional` and its branch, so classes get optional needs like factories do. Remove that line from the README's list of errors. In the sketch, only the two intended `@ts-expect-error` lines (90 and 92) go unused.

### CX-4, Nit: `Provider` uses two booleans for three states

- **Scope:** `Provider { awaits, owned }`.
- **Finding:** Two booleans allow 4 combinations, and 3 are used: value/override (`false/false`), class (`false/true`), factory (`true/true`). `awaits: true, owned: false` can't happen but can be written.
- **Fix:** Use `kind: "borrowed" | "class" | "factory"`, as in the sketch. This is internal only.

### CX-5, Nit: defensive code for values that break TypeScript's types

- **Scope:** The `try/catch` in `messageOf`, the `try/catch` in `isAbort` around reading `name`, and the explicit `writable` / `configurable` attributes in `buildKey`. The tests at container.test.ts lines 131, 600 and 622.
- **Finding:** These guard against an `Error` whose `message` getter throws and against keys written early through a cast. That is about 10 lines of code plus about 50 lines of tests, for inputs the types already forbid.
- **Counter-argument:** each guard is cheap, and dropping one changes a crash into a less clear error. Remove them only if the goal is to shrink the line count, not as a correctness fix.

## Smallest version covering the README

- **container.ts:** 253 code lines measured (not formatted). Cuts: `NeedsOf`/`ProvidesOf`, `NotProvidedOptional`, the function branch of `ContainerOf`, the 3 misuse codes, and `kind` instead of the two booleans. It keeps needs inference, every other error sentence, `own`/`defer`/`signal`, rollback, dispose-once and deduplication of shared values.
- **errors.ts:** 43 lines. **main.ts:** unchanged at 119, because of the owner's decision.
- **Total:** about 415 lines against 515 today (−19%).
- **Checks run on the sketch:** 68/76 container tests pass, and every failure is one of the intended changes. 29/29 main tests pass. `types.test.ts` compiles except the 4 intended cuts (`NotProvidedOptional` ×2, `ContainerOf` from a function ×2).

**Deliberately not proposed (`[REVERSES DECISION]`):** replacing `Startable | (stop) => Startable` with a single `({ signal, stop }) => Promise<C>` source. It would save about 20 lines (the `RunSource` and `Startable` types, the options guard on `start`, the `watchedSource` branch and the function branch of `ContainerOf`). But the common call would grow from `runMain(registry, serve)` to `runMain((o) => registry.start(o), serve)`. Saving 20 lines doesn't justify making the main use case worse, so the decision stands.

## Top 3 improvements

1. **CX-1:** Fix `include` for unions by inferring `MN`/`MP` directly, delete `NeedsOf`/`ProvidesOf`, and add a test where a valid union compiles.
2. **CX-2:** Make the cast-only misuse errors `TypeError`, cutting `ContainerErrorCode` to 3 codes.
3. **CX-3:** Use one rule for optional reads by deleting `NotProvidedOptional`.

## Keep

- Needs inferred from what classes and factories read, with `in out` variance plus `CannotStart`. It's what lets a module stand alone without a declaration.
- The error sentences, `PublicShape` for fakes in `override`, and the `"then"` reservation.
- The set of already-seen values in `Disposals`, so an alias factory or a value shared between keys is not disposed twice.
- The `starting` controller with `forwardAbort`. It looks like `AbortSignal.any` could replace it, but `any` can't detach, and that would break "the signal never fires after start".
- `disposeOnce` waiting one tick, and the separate `./main` entry.
- Copying the provider map on every step: it is quadratic, but type-checking a 300-key chain already takes 0.52 s.

I didn't type-check `examples/clean-architecture` against the sketch, I didn't time `tsrs`, and the formatted line count of the sketch is a guess. Risk: the CX-1 fix is checked only on the one union case in `u.ts`; other union shapes are untested.
