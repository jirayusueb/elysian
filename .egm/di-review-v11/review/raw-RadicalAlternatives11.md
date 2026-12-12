## Scorecard

Arrows show the score now and a predicted score if ALT-1, ALT-3 and ALT-4 land. Every predicted score is a guess.

| Metric         | Score 0-10    | Measured value / evidence                                                                                                                                                                                                                                                                                                    | What would make it 10                                                                                                               |
| -------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| DX             | 8 → 9 (guess) | Feature modules need no annotations: `authModule` is 7 bare `.class()` calls and its needs come from the constructors. On the main path, though, `runMain(createRegistry(config))` with a missing module gives a 6-line, 2413-character TS2345. The sentence naming the fix sits at elaboration depth 5 (probe p1, line 14). | Put the needs sentence on the first error line of `run`/`runMain` (ALT-1).                                                          |
| HX             | 7 → 8 (guess) | `.start()` errors name the fix on line 1. README:424 says "`run(registry)` and `ContainerOf<registry>` give the same sentence", which is false for `run` as shown above. README:424 also has to tell readers to ignore `UnmetNeeds`.                                                                                         | ALT-1 makes the README:424 claim true.                                                                                              |
| Naming         | 8             | `value/class/factory/include/override/start`, `own/defer/signal`, `run/runMain/serve/stop` are verbs from the domain, and the error codes are `buildFailed/aborted/disposeFailed`.                                                                                                                                           | `RunSource<C>` and `Startable<C>` carry a container parameter that callers never write by hand.                                     |
| Readability    | 6 → 7 (guess) | `container.ts` has 595 lines with 36 type aliases. About 186 of the code lines in lines 15-278 are type-level diagnostics, placed before the 250-line runtime.                                                                                                                                                               | Put the diagnostics in their own type-only file (ALT-3).                                                                            |
| White label    | 8             | Domain classes never import the library: the example's use cases are plain classes. There are three naming seams: the `xRaw` convention for decoration (README:151, :494), need-key names that a host must adopt (no rename, README:145), and the `stop` key convention.                                                     | A `decorate` that removes the need for `xRaw` (ALT-2).                                                                              |
| Interface      | 8             | Six builder methods plus `start`, two runners and one error class.                                                                                                                                                                                                                                                           | No change needed. ALT-1 also makes `RunSource` non-generic.                                                                         |
| Clarity        | 7             | Each type guard has a comment with its measured reason. The total load is still high: a reader must know `OrElse`, `NewKey`, `AddNeeds`, `ReadsAllKnown` and others to follow one signature.                                                                                                                                 | ALT-3.                                                                                                                              |
| Low complexity | 5 → 6 (guess) | 36 type aliases. The runtime is small: `Registry` is 1502 B gzip.                                                                                                                                                                                                                                                            | ALT-3 moves the complexity out of sight but does not delete it. Deleting it means giving up sentence errors, which is not worth it. |
| Tree shaking   | 9             | `bun build --minify`: importing only `Registry` gives 3338 B (1502 B gzip). Only `ContainerError`: 323 B (247 B gzip). Only `run` from `/main`: 1606 B (767 B gzip), without the `ContainerError` class (the `isAbort` check matches by name). `sideEffects: false`.                                                         | Class methods cannot be shaken, but every method is core, so there is nothing to gain.                                              |

## Findings

### ALT-1, Major `[BREAKING: explicit type args only]`

- **Scope:** `src/main.ts` `run`/`runMain` signatures; the example's `src/main.ts`.
- **False compromise:** a trade between two goals:
  - **Decoupling:** `/main` knows nothing of `Registry`, only the structural `Startable`.
  - **Diagnostic quality:** with that decoupling, a registry with needs fails `run` through a 5-level structural elaboration (`Types of property 'start' are incompatible` → `Types of parameters 'options'...` → sentence). The README treats this as if the sentence were already there.
- **Proposed resolution: Inversion.**
  - `Registry.start` already publishes the diagnostic as the type of its `options` parameter. `run` can read that type structurally, with no import, and lift it to the argument type.
  - Prototype: in scratch, 3 private helper types (about 25 lines) plus one overload per runner:
    ```ts
    type RunSourceOf<S> =
      StartableOf<S> extends { start(options?: infer O): unknown }
        ? [O] extends [string]
          ? string extends O
            ? S
            : O
          : S
        : S;
    export function run<S extends AnySource>(
      source: RunSourceOf<S>,
      serve: Serve<ContainerFrom<S>>,
      options?: RunOptions,
    ): Promise<0 | 1>;
    ```
    `ContainerFrom<S>` uses `Promise<infer C extends AsyncDisposable>`, so the container still prints as `Container<{ ... }>`.
- **Evidence (measured):**
  - The 60-step needs chain passed to `run`: currently 6 lines / 2413 chars with no sentence on line 1. Prototype: 1 line / 692 chars, `...not assignable to parameter of type '"n0 is read but never provided: ..."'`.
  - Type cost with `run(...)` added to each shape:

    | Shape         | Instantiations now → prototype | Check time now → prototype |
    | ------------- | ------------------------------ | -------------------------- |
    | (1) 60-step   | 142,765 → 143,283              | 0.043 → 0.042 s            |
    | (2) 200-step  | 1,249,395 → 1,250,473          | 0.550 → 0.541 s            |
    | (3) 200 mixed | 140,611 → 141,346              | 0.152 → 0.153 s            |
    | (4) module    | 28,789 → 29,286                | 0.010 → 0.008 s            |

    That is +0.4% instantiations at most; the time differences are within noise.

  - Parity probes:
    - Still accepted: a plain registry, `(stop) => registry` with `stop` contextually typed, the `createRegistry` function form, and a custom startable.
    - Still rejected, as before: `run(42)`, `run(() => 42)`, and a startable whose container is not `AsyncDisposable`.
  - Copies of `main.test.ts`, `types.test.ts` and `container.test.ts` type-check cleanly against the prototype, with no unused `@ts-expect-error`.
  - Runtime tests of `main.test.ts`: 26 pass and 10 fail in the scratch copy. The unchanged source fails the same 10 in scratch, because those tests spawn child processes, so the failures come from the environment, not the prototype.
- **Fix:**
  - Graft the overloads, drop `async` from the overload signatures, and export `AnySource` as a non-generic `RunSource`.
  - Share `StartableOf` with `ContainerOf`.
  - Explicit `run<MyContainer>(...)` calls stop compiling: that is the break.
- **Secondary liabilities:** one more layer of conditional types in `main.ts`. The overload's generic is now the source type, not the container type. Hovering `run` shows `RunSourceOf<S>`.

### ALT-2, Nit

- **Scope:** README "Publishing a module" (:151) and Limits (:494).
- **False compromise:** banning duplicate keys (safety) costs decoration. Every published module must guess that someone will wrap it and publish `stripeClientRaw` as well. The library's vocabulary leaks into vendor APIs.
- **Proposed resolution: Intermediary.** Add `.decorate(key, (inner, deps) => wrapper)`. It replaces the provider in place, like `override`, so earlier and later readers agree. The inner provider keeps ownership of its value. The wrapper is owned only if it has its own disposer (the existing `markSeen` dedupe covers this).
- **Secondary liabilities:** one more method. Placing it in position limits `deps` to the keys before the original provider (guess: this needs a new `NewKey`-style sentence). Stacked decorators make the build order harder to trace. No consumer needs this today, so ship it only on demand.

### ALT-3, Nit

- **Scope:** `src/container.ts` lines 15-278.
- **False compromise:** sentence errors are traded for readability. The 36 type aliases sit between the imports and the runtime class.
- **Proposed resolution: Segmentation.** Move every non-exported diagnostic type (`OrElse` through `UnmetNeeds`) into a type-only `src/diagnostics.ts`. `container.ts` keeps the public types, `Registry` and the runtime. The ALT-1 helpers go into the same file.
- **Secondary liabilities:** readers have to jump between files to read one signature. Bundle size is unchanged (type-only), but this measurement was not run.

### ALT-4, Nit

- **Scope:** `buildContainer` (null-prototype `built`); README:497.
- **False compromise:** safe keys (`__proto__` and `toString` work as plain keys) are traded against being able to print the container. Probe: `` `${container}` `` throws `No default value`. The README lists this as a limit.
- **Proposed resolution: Preliminary action.** Define a non-enumerable `[Symbol.toPrimitive]` (and `Symbol.toStringTag`) next to `Symbol.asyncDispose`. Symbol keys cannot collide with string keys, and spreads skip them.
- **Secondary liabilities:** one more hidden symbol on a frozen object, and the README limit line has to change.

**Checked, not false compromises:**

- Sequential async factories (README:498) and the "provide before first reader" ordering are hard limits of the system. The runtime does not know what each provider reads: class deps exist only as types, and there is no reflection or codegen. So there is no way to sort or parallelise without the build step the user rejected.
- Type cost: all four shapes check in ≤ 0.55 s, so there is no type-cost trade left to fix.

## Top 3 improvements

1. **ALT-1:** `run`/`runMain` show the needs sentence on the first line. Prototyped and measured: +0.4% instantiations, 1 error line instead of 6.
2. **ALT-3:** split the diagnostic types out of `container.ts` so the runtime reads top-down.
3. **ALT-4:** make the container printable through symbol-keyed `toPrimitive`; a two-line graft that removes one Limits line.

## Keep

- Domain classes that never import the library; one deps object per class.
- Sentence-typed parameters as the error channel.
- `Needs` and `Provides` stay plain intersections, with the `ReadsAllKnown` guard (lessons from TS2589 and the exponential type blow-up).
- The immutable registry, the deterministic build order, and disposal newest-first.
- The `own`/`defer`/`signal` context.
- `isAbort` that matches by shape, not `instanceof`.
- `sideEffects: false` and the `/main` split.
- `ContainerOf` accepting the registry factory function.

I did not check: Node or Deno runtime behaviour of the prototype, how the prototype's declaration emit / `isolatedDeclarations` handle `AnySource` (not exported in the prototype), editor hover rendering, a prototype of ALT-2, or bundle sizes after ALT-3. The scratch directory has been deleted.
