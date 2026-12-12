## Scorecard

| Metric                 | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | What would make it 10                                                                                                                                         |
| ---------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CX-loc                 | 5          | 703 code lines in src, not counting tests (blank and comment lines excluded): container.ts 287, diagnostics.ts 189, main.ts 179, errors.ts 41, index.ts 7. I built a prototype in /tmp that covers the README use cases: 250 (container + types) + 121 (main) + 41 (errors.ts reused unchanged), about 412 lines, roughly 41% less. It is formatted with prettier at 80 columns. It passed a probe of README cases (Hello, modules, declared needs, alias dedupe, override public shape, own/defer rollback, error codes, pre-abort, `run` with `(stop)`, signal stop) under tsc and bun: printed `ok`. | Drop the diagnostics and `Startable` generality listed below. Target about 420 lines.                                                                         |
| CX-type-tricks         | 4          | diagnostics.ts exports 36 helper types and has 59 `extends` lines. container.ts and main.ts add 30 more. The prototype has 37 in total. Tricks with no README use case: `0 extends 1 & D` any-detection, iterable detection, `[unknown] extends [Provides]` any-detection, union-to-intersection `NeedsOf`, `WithoutRepeats`, `NamedKey` index-signature handling, `NeedsSentence` with its `string extends O` guard, a sentence-typed `start` options parameter, and a sentence-typed `override` key.                                                                                                  | Keep one sentence for each mistake that is common or that tsc reports badly. Let tsc's own message handle the rest.                                           |
| CX-branches            | 6          | About 67 runtime conditionals in container/main/errors (grep of `if (`, `?`, `??`, `&&`, `\|\|`, `catch`) against about 32 in the prototype. The filter is approximate.                                                                                                                                                                                                                                                                                                                                                                                                                                 | Use `AbortSignal.any` instead of `forwardAbort`, closures instead of the `Disposals` class, and drop the structural `startableOf` dispatch.                   |
| CX-concepts            | 6          | 14 public exports (6 from index, 8 from main). README Terms lists 13 terms. A source has 3 forms (Registry, `(stop) => startable`, any `Startable`). Disposal has 3 paths (return, `own`, `defer`). Docs: README.md is 590 lines.                                                                                                                                                                                                                                                                                                                                                                       | Accept only a Registry or `(stop) => Registry` as a source. Remove `Startable` and `RunSource` from exports. Cut the README sections for dropped diagnostics. |
| Type cost (supporting) | 7          | Real check time / instantiations: shape1 0.041 s / 127k, shape2 0.545 s / 1.12M, shape3 0.263 s / 468k, shape4 0.007 s / 27k. Prototype: 0.028 / 67k, 0.432 / 549k, 0.239 / 281k, 0.006 / 21k. A copy of real src with only the `Conflicting` and `WithoutRepeats` checks removed: shape2 0.475 s / 869k, so those two checks cost about 22% of instantiations on long chains.                                                                                                                                                                                                                          | The diagnostics cuts below.                                                                                                                                   |
| Tree shaking / size    | 8          | `sideEffects: false`, `/main` is a separate entry, and diagnostics.ts is types only. `bun build --minify`: index 3577 B (1588 B gz), prototype 2441 B (1201 B gz). main 1963 B, prototype 1648 B.                                                                                                                                                                                                                                                                                                                                                                                                       | Already fine. The class methods cannot shake individually, which costs little at this size.                                                                   |

## Findings

### CX-1, Major [BREAKING]

**Scope:** main.ts `Startable`, `AnyStartable`, `RunSource`, `StartableOf`, `ContainerFrom`, `NeedsSentence`, `RunSourceOf`, `startableOf`; container.ts `start` options parameter typed as `CannotStart<Needs>`.

**Finding:** `run` accepts any structural `{ start(options) }`, and that is YAGNI. No consumer uses it: `examples/clean-architecture/src/main.ts` passes a Registry. In the README it appears only as an "Advanced" paragraph. Supporting it pulled in more machinery:

- a second needs guard on `start`'s `options` parameter, because the comment says a structural target skips the `this` check;
- `NeedsSentence` with a `string extends O` escape;
- a runtime heuristic for a class with a static `start` (main.test.ts:599).

**Evidence:** The prototype's `run<S extends Registry | ((stop) => Registry)>(source: ContainerOf<RegistryOf<S>> extends infer C extends string ? C : S, ...)` reuses `ContainerOf` and gives the same first-line error: `Argument of type 'Registry<…{ db: Db; }…>' is not assignable to parameter of type '"db is read but never provided: …"'` (probe E2). Its runtime dispatch is `typeof source === "function" ? source(stop) : source`.

**Fix:** Type `source` as Registry or `(stop) => Registry`. Delete `Startable`, `RunSource`, `StartableOf`, `NeedsSentence` and the sentence type on `start`'s `options`. Keep the `(stop)` form: the README queue example needs `stop(error)` to end the run with exit 1, and an outer `AbortSignal` cannot express that.

### CX-2, Major

**Scope:** diagnostics.ts `ClassError`, `ConcreteClassError`, `ClassTakesDeps`, `OptionsBag`, `NotProvidedOptional`, about 45 lines.

**Finding:** These cover three cases:

- **Abstract class.** tsc already explains it. The prototype prints `Cannot assign an abstract constructor type to a non-abstract constructor type` (probe E6).
- **`any` or iterable deps (`.class("m", Map)`).** Rare. `guess`.
- **Options bag.** The README's reason is "would receive the whole deps object, secrets included". But `buildKey` gives every class a copy of all earlier keys (container.ts, `Object.assign(Object.create(null), built)`), and the README says so: "`class()` gives a class a copy of all earlier keys". A class with required `{ db }` receives the secrets just the same, so the check gives no real secrecy and only flags optional-key semantics.

**Evidence:** Probe: `class Opts { constructor(o: { secret?: string } = {}) }` is rejected by the real package and accepted by the prototype. Both behave the same at runtime.

**Fix:** Delete these. Keep `PassedWhole` (`constructor(db: Db)`): without it, every member of `Db` shows up as a confusing need at `start()`. That is a common migration mistake from positional-DI frameworks (`guess`).

### CX-3, Major

**Scope:** diagnostics.ts `Conflicting`, `ConflictingRead`, `Repeated`, `WithoutRepeats`, the `NeedsOf` never branch, and the `NeverProvided` passthrough, about 30 lines.

**Finding:** Conflict detection runs on every step to catch a rare mistake: two readers of one need with incompatible literal types. Without it the mistake is still a type error at `start()`, only with a worse message (prototype: `this context … UnmetNeeds<never>`). `WithoutRepeats` only changes how hover text prints.

**Evidence:** Removing just these two checks cut shape2 from 1.12M to 869k instantiations and from 0.545 s to 0.475 s.

**Fix:** Delete `WithoutRepeats`, which is cosmetic. Keeping `Conflicting` is a judgment call: it costs about 22% of type-check time on long chains to improve one rare message. The strongest counter-argument for keeping it: when it fires, the fallback message is cryptic.

### CX-4, Nit

**Scope:** container.ts `override` key type `` `${K} was never provided` ``.

**Finding:** The comment in the source says the sentence pollutes completions. Plain `K extends keyof Provides & string` gives `Argument of type '"dbb"' is not assignable to parameter of type '"db"'` (probe E4), which already lists the valid keys.

**Fix [BREAKING, message only]:** Use the plain constraint.

### CX-5, Nit

**Scope:** diagnostics.ts `GenericRegistry` (any-detection), the union half of `SingleKey`, `NamedKey`/`NamedKeys`/`NewNamedNeeds` (index-signature deps), and the `ContainerOf` function form.

**Finding:** Each one guards a fringe shape: a `Registry<any, any>` parameter, a union key, `Record<string, X> & { db }` deps, or a function in place of `ReturnType<…>`. The consumer uses none of them.

**Fix:** Keep one line, `string extends K ? "a key must be one string literal" : K`, because a dynamic `string` key is plausible. Drop the rest. In the README, use `ContainerOf<ReturnType<typeof createRegistry>>`.

### CX-6, Nit

**Scope:** `include(a | b)` support (`NeedsOf` union-to-intersection, `AnyKey`).

**Finding:** README "Choosing a module at runtime" shows two modules with the same keys. Those have identical types (`Registry<{}, { readonly cache: Cache }>`), so the union collapses and needs none of this. The machinery only serves modules with different keys, which produce a union container that has to be narrowed with `in`.

**Fix:** Either reject a non-collapsing union with one sentence, or keep `NeedsOf` (8 lines). Do not drop it silently: without it, a union include under-reports needs, which is unsound (`guess`, based on how `keyof` behaves on a union).

### CX-7, Nit

**Scope:** container.ts `forwardAbort` (10 lines) and the `Disposals` class (about 40 lines).

**Finding:** main.ts already uses `AbortSignal.any([signal, runAbort.signal])`; container.ts hand-rolls the same thing, so the package has two conventions. The prototype also replaces `Disposals` with three closures (`defer`, `own`, `disposeAll`) in about 15 lines with the same behavior: the rollback order `["deferred", "owned"]` and the alias dedupe passed the probe.

**Fix:** Use `const signal = outer ? AbortSignal.any([outer, failed.signal]) : failed.signal`. The closures are optional.

### CX-8, Nit

**Scope:** errors.ts `messageOf` and the try/catch in `isAbort`, guarding against a `message` or `name` getter that throws.

**Finding:** This is defensive code for an exotic state.

**Fix:** It is cheap, so keep it or drop it. It is listed only for completeness.

## Top 3 improvements

1. **CX-1:** accept only a Registry or `(stop) => Registry` as the run source. This removes 6 types and 2 exports, one duplicated needs guard, and one runtime heuristic.
2. **CX-2 + CX-3:** cut the class-misuse sentences and `WithoutRepeats`. Decide on `Conflicting` explicitly. This removes about 75 diagnostics lines and about 22% or more of long-chain type-check work, and the README "Type errors" list shrinks from 14 bullets to about 8.
3. **CX-4 + CX-7:** let tsc list the valid override keys, and use `AbortSignal.any` in container.ts as main.ts does.

## Keep

- **Core API:** `value`/`class`/`factory`/`include`/`override`/`start`. Needs are inferred from constructor and annotated-factory deps.
- **`this`-typed `start` with `UnmetNeeds`:** one sentence per missing key.
- **The `ReadsOnlyKnown` guard on unannotated factories:** shape4 is 0.005 to 0.007 s with it. Memory notes put it at 59 s without it.
- **Plain-intersection `Provides`/`Needs`, flattened once:** this avoids TS2589.
- **`WrongType`/`Mismatched` mapped over `keyof Wants`:** in the prototype, mapping over `keyof Wants & keyof Has` instead raised shape2 from 549k to 6.18M instantiations.
- **`PassedWhole`.**
- **`FactoryContext` `{ signal, defer, own }`:** `own` is the only short way to dispose a resource opened before a later throw. The consumer's `dbModule` uses it.
- **Identity dedupe of disposals:** for aliases and own-then-return.
- **The reserved `then` key, the frozen null-prototype container, and `disposeOnce` reentrancy.**
- **`ContainerError` with `key` and `disposeErrors`:** `SuppressedError`/`AggregateError` would lose the key.
- **`run`/`runMain`:** `stopTimeout`, the second-signal forced exit, the keepAlive interval, and the `(stop)` form.
- **The separate `/main` entry and `sideEffects: false`.**

Not checked: IDE completions (the CX-4 completions claim comes from the source comment, not a probe), Deno/Node runtime parity of the prototype, hover output in the emitted `.d.ts`, and the repo test suites. The prototype is roughly 412 lines because it drops the diagnostics listed above. Restoring `PassedWhole`, the string-key check, `NeedsOf` and `Conflicting` brings it to about 450 (`guess`). The /tmp scratch directory has been deleted.
