# ALT review, round 7: `@elysian/di` v7 (Inventive Catalyst)

The main false compromise is still in place. The code avoids per-step `Flat` because of a TS2589 limit that no longer applies. I measured this on TS 7.0.2 and TS 5.9.3. Because of it, every hover and every error message prints `Registry<Flat<…> & Flat<…>, Entry<"a",A> & Entry<…> & …>`.

I prototyped the top three grafts together: about 12 changed lines, all type-level. The diff is in `/tmp/di-review7-RadicalAlternatives7/proposal.diff` and the sources are in `flat4/`.

- **Type tests:** `types.test.ts` passes on TS 7.0.2 and on TS 5.9.3. It has 73 `@ts-expect-error` lines, so the existing expected errors still fire.
- **Example:** `examples/clean-architecture` src and tests type-check against the prototype.
- **Runtime tests:** results match the unchanged code: 95 pass and the same 10 fail. All 10 failures are the `runMain` subprocess tests, and they fail on the unchanged copy in the scratch folder too, so the cause is the folder, not the change.

## Scorecard

| Metric         | Now | Proposal (guess) | Measured value / evidence                                                                                                                                                                            | What would make it 10                                          |
| -------------- | --- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| DX             | 8   | 9                | Zero setup and `.class` registration with no tokens. But a module factory that reads one host key must annotate every key it reads, local ones too: `dbModule` repeats `schema: readonly string[]`   | Host keys declared once per module (ALT-2)                     |
| HX             | 5   | 8                | Errors print `Registry<Flat<{…}> & Flat<{…}> & Flat<{…}>, Entry<"repo0", R0> & Entry<"use0", U0> & Entry<...>>`, cut off after 3 entries. `start()` on a module gives a 3-line error                 | Plain-object type params (ALT-1); one-line guard error (ALT-3) |
| Naming         | 8   | 8                | `Registry`, `include`, `override`, `own`, `defer` are clear. `@elysian/di/main` has 6 type nouns (`Startable`, `RunSource`, `Serve`, `ServeCleanup`, `RunOptions`, `RunMainOptions`) for 2 functions | Fewer exported nouns in `main`                                 |
| Readability    | 7   | 7                | Before line 155 of 440 in `container.ts`, the file is all type-level checks: 22 type aliases                                                                                                         | Move the checks to their own file (ALT-6)                      |
| White label    | 8   | 8                | No framework imports. `run` imports `ContainerError` through `isAbort` (`main.ts` → `errors.ts`)                                                                                                     | Recognise an abort without `ContainerError` (ALT-5)            |
| Interface      | 8   | 9                | 6 builder methods. The constructor generic `Needs` is public but only half works (ALT-2)                                                                                                             | ALT-2                                                          |
| Clarity        | 7   | 8                | Unannotated factory deps = keys provided so far; annotated = needs inferred. Declared needs are invisible to unannotated factories                                                                   | ALT-2                                                          |
| Low complexity | 6   | 6                | 22 type aliases; `start` is guarded twice (`this` and `options`)                                                                                                                                     | Accept the cost: the sentence-error decision is kept           |
| Tree shaking   | 8   | 8                | `sideEffects: false`, 2 entry points. `index` is 3,018 B min / 1,364 B gz; `main` is 1,764 B min / 836 B gz. Class methods can't be shaken, so `override` ships to production                        | Not worth acting on at 1.4 KB gz                               |

## Not contradictions (limits of the system, no transform proposed)

- **Registration order equals dependency order.** Types are erased at runtime, constructors read their deps synchronously, and factories are async. Without metadata (decorators or codegen, both rejected), the runtime can't recover dependency order. The types already enforce the order. This is a fixed limit.
- **Copying the provider list on every step (quadratic).** Measured: 100 keys build in 0.27 ms, 400 in 1.84 ms, 1000 in 3.47 ms. The `shortcut:` comment is honest; keep it.
- **Type-check scaling (unchanged code, TS 7).** Check time is 0.040 s at 100 chained keys, 0.176 s at 200, and 0.502 s for 200 included modules (401 keys). No action needed.

## Findings

### ALT-1, Major

- **Scope:** `container.ts`, the `Flat` and `AddNeeds` types, and the return types of `value`, `class` and `factory`.
- **False compromise:** the comment "Kept as one flat intersection: nesting `Flat` per step overflows tsc (TS2589) near 50 keys". It treats readable types and type-check depth as a trade-off you can't avoid.
- **Evidence:** I wrapped every step in a distributive `type Flat<T> = T extends unknown ? { [K in keyof T]: T[K] } : never` and ran the stress tests:

  | Case                            | Compiler | Now     | With per-step `Flat` |
  | ------------------------------- | -------- | ------- | -------------------- |
  | 200 chained keys                | TS 7     | 0.176 s | 0.086 s              |
  | 200 included modules (401 keys) | TS 7     | 0.502 s | 0.383 s              |
  | 200 chained keys                | TS 5.9.3 | 0.48 s  | 0.27 s               |
  | 200 included modules            | TS 5.9.3 | 1.26 s  | 0.85 s               |

  No TS2589 in any run. Error and hover text becomes `Registry<{ db: Db; url: string; }, { readonly n: number; readonly repo: Repo; }>`.

- **Proposed resolution:** Preliminary action. Normalise the type at each step: about 6 lines, and delete the stale comment. Not breaking: the types have the same structure.
- **Secondary liabilities:**
  - Instantiations rise about 1.75× (107,860 → 188,714 at 200 keys), even though check time falls.
  - Hovers list keys newest first (`n` before `repo`), not in registration order. Order carries meaning here, so a reader could take it as build order.

### ALT-2, Major

- **Scope:** `factory`'s default `D`, `class` and `factory` type checks, and `bootstrap/modules/db.ts`.
- **False compromise:** inferred needs cost a full annotation. To read one host key, a module factory must annotate every key it reads and repeat the types of keys the module itself just provided (`deps: { config: AppConfig; schema: readonly string[] }`).
- **Latent trap (measured):** `new Registry<{ config: Cfg }>()` compiles today. It makes the module unable to start and demands `config` from the host. But an unannotated factory then fails with `TS2339: Property 'config' does not exist on type 'Readonly<{}>'`.
- **Proposed resolution:** Preliminary action, 4 changed lines. Set default `D = Readonly<Needs & Provides>`, run `WrongType` and `ClassError` against `Needs & Provides`, and use `Unmet<Needs & Provides, …>` so a need already listed is not added again. Inference keeps working, and once one class has inferred `db`, later unannotated factories can read it too.

  `dbModule` becomes:

  ```ts
  new Registry<{ config: AppConfig }>()
    .value("schema", [userTable, sessionTable, todoTable])
    .factory("db", async (deps, { own, signal }) => …)
  ```

  The probe passes: declared needs readable; wrong type rejected on the class; wrong host type rejected; order error still fires.

- **Not breaking:** unannotated factories now see a superset of what they saw before.
- **Secondary liabilities:**
  - Two ways to state a need (declared or inferred). This partly revisits v7's removal of `Registry.module`. The counter-argument is that the generic already exists and half works today.
  - Declaring a need and later providing it in the same module gives "read before it is provided: move it up", which is slightly off for a declared key.

### ALT-3, Nit

- **Scope:** the `this` parameter of `start`.
- **False compromise:** `this: Registry<Needs, Provides> & (…)` repeats the whole registry type inside the error.
- **Evidence:** the error for `mod.start()` drops from 3 nested lines to 1: `this context … not assignable to '"provide db first: …" | "provide url first: …"'`.
- **Proposed resolution:** `this: [RequiredKeys<Needs>] extends [never] ? unknown : CannotStart<Needs>`, plus `(this as Registry<Needs, Provides>).#providers` in the body. Not breaking.
- **Secondary liabilities:** one internal cast. The `run(module)` error stays 5 levels deep, with the sentence on the last line, because `Startable` is structural.

### ALT-4, Nit

- **Scope:** the `build()` loop.
- **False compromise:** a fixed order is treated as needing a serial start, so start time is the sum of all factory times rather than the longest. For example, a db, a cache and a broker each taking 50 ms start in about 150 ms instead of about 50 ms. That figure is arithmetic, not measured in an app.
- **Proposed resolution:** Dynamics. Let `include(a, b)` take several modules and build those siblings concurrently. The existing `NeedsOf`/`ProvidesOf` and "read before it is provided" checks already prove whether the siblings are independent.
- **Secondary liabilities:**
  - Dispose order between siblings becomes nondeterministic, though it still respects dependencies.
  - Two real failures at once have no home: `ContainerError` only has `disposeErrors`.
  - About 30 more lines of runtime code (guess). Speed is not one of the focus axes, so do this only on a measured slow start.

### ALT-5, Nit

- **Scope:** `main.ts` → `isAbort` → `instanceof ContainerError`.
- **False compromise:** `run` is described as working with any `Startable`, but it treats only this library's aborted error as a clean stop. Another `Startable`'s rollback counts as clean only if it rejects with `signal.reason` or an error named `AbortError`.
- **Proposed resolution:** Extraction. Recognise a clean stop by `error.cause === signal.reason` with no dispose errors, instead of checking the class.
- **Secondary liabilities:** a duck-typed check can produce false positives. The size gain is small: `ContainerError` is 336 B min.

### ALT-6, Nit

- **Scope:** `container.ts` layout.
- **False compromise:** the type checks and the runtime live in one file. 154 of 440 lines come before any runtime code.
- **Proposed resolution:** Extraction. Move the 22 type aliases into an internal `checks.ts`.
- **Secondary liability:** one more hop when using go-to-definition.

### ALT-7, Nit (advisory: do not act now)

- **Scope:** the single flat key namespace.
- **False compromise:** wiring by property name forces every module's internals to become public container keys. The example's `AppContainer` has 18 keys. Prefixing is manual: `todoRepo`, `userRepo`, `sessionRepo`.
- **Proposed resolution:** Segmentation. Give each module its own deps object chained by prototype to the host's, plus an export list.
- **Strongest counter-argument:** the flat namespace is what makes the `currentUser` port free to wire, and `flow.test.ts` overrides `userRepo`, a key internal to auth. A scoped design breaks both and the idea that the container is the deps object. Duplicate keys are already compile-time errors that name the fix, so the remaining cost is naming only.

## Top 3 improvements

1. **ALT-1:** per-step distributive `Flat`. It makes every hover and error readable, type-checks faster on TS 7 and 5.9, and is prototyped and passing.
2. **ALT-2:** let unannotated factories and classes read `Needs`. This fixes the declared-needs trap and removes repeated annotations; prototyped.
3. **ALT-3:** a `this` guard that is just the sentence, for a one-line `start()` error; prototyped.

If all three land, a module would state its host keys either by inference or once at the top, the registry type would show as two plain objects, and every guard error would be one line, with no new runtime code.

## Keep

- Sentence-style errors, the `in out` variance (a registry with needs can't start), and the `then` reserved-key guard.
- Rollback newest first, with `disposeErrors` collecting the rest, plus the identity-based dedupe that makes `own` and aliasing safe.
- The container is the deps object, so functions typed `(deps: { db })` accept it, and `ContainerOf` accepts either a registry or a function that returns one.
- `run` never touches `process`; `runMain` is a thin wrapper around it.
- `sideEffects: false` with two entry points, and the honest `shortcut:` comment on the quadratic copy.

---

I did not test `@elysian/di/main` under Deno or Node, and the speed-up in ALT-4 is arithmetic, not measured in an app. The ALT-1 trade-off to know about: hovers list keys newest first, which a reader could mistake for build order.
