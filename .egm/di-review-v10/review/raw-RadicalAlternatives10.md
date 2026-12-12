# @elysian/di round 10: contradictions review (ALT)

The top proposal is a two-part type-level change, prototyped in scratch and checked with tsc 7.0.2:

- It cuts check time 1.5–2.1× on the long chains.
- It stops `Needs` from listing the same key again for every repeated reader.
- `types.test.ts`, `container.test.ts` and `main.test.ts` all still type-check with 0 errors.

I found one runtime bug, and it reproduces against the real `src`: a callable `Startable` is called as if it were the `(stop) => …` form.

## Scorecard

| Metric         | Current | Proposal (guess) | Measured value / evidence                                                                                                                                                             | What would make it 10                                                                                                                     |
| -------------- | ------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| DX             | 8       | 8.5              | Mixed 200-key chain: 0.51 s check time (0.24 s with ALT-1). Need-adding 200-step chain: 0.79 s, while the README says about 0.5 s.                                                    | Faster checks (ALT-1). A clearer error for an unannotated factory in a module with no declared needs: today it is TS2339 `…Readonly<{}>`. |
| HX             | 7       | 8                | The emitted type of the example `authModule` lists `db` 2×, `ids` 2× and `clock` 3× in `Needs`. A 6-class start error prints `{cfg}&{db}&{cfg}&{db}`.                                 | ALT-2 (dedupe); an error prefix that does not print the whole `Registry<…>`.                                                              |
| Naming         | 8       | 8                | `Registry`/`value`/`class`/`factory`/`include`/`override`, `run`/`serve`/`stop` are clear. `FactoryContext.signal` only aborts during start, but the name suggests a lifetime signal. | ALT-3                                                                                                                                     |
| Readability    | 6       | 6                | `container.ts` is 562 lines and about 245 of them are about 25 type helpers that come before the runtime code.                                                                        | ALT-5 (move the checks to their own file)                                                                                                 |
| White label    | 9       | 9                | No dependencies, works with any framework; `process` is only used in `/main`.                                                                                                         | Nothing structural                                                                                                                        |
| Interface      | 8       | 8.5              | Small surface. `RunSource` picks its branch with `typeof` (ALT-4 bug).                                                                                                                | ALT-4                                                                                                                                     |
| Clarity        | 8       | 8                | The README covers every error and exit code, but it is dense (435 lines).                                                                                                             | Fix the stale Limits number (ALT-6)                                                                                                       |
| Low complexity | 6       | 6                | The type checks are most of the complexity. The proposal adds 2 helpers (about 15 lines) and removes one nested conditional.                                                          | ALT-5                                                                                                                                     |
| Tree shaking   | 9       | 9                | Measured with `bun build --minify`, gzip: index 1387 B, main 917 B, `ContainerError` alone 244 B (`Registry` dropped).                                                                | Nothing needed at this size                                                                                                               |

## Findings

### ALT-1, Major: the unannotated-deps guard runs its expensive test first

- **Scope:** `factory`, both the `deps` parameter and the return type.
- **False compromise:** "type safety costs about 0.5–0.8 s at 200 keys" is taken as a given.
  - The return guard first runs `[Readonly<Needs & Provides>] extends [D]`. That is an O(keys) check of every key against `D`, and it runs even when `D` reads a brand-new key and so can never be the default.
  - The parameter always runs `WrongType<Provides, D, K>`, even when `D` is the default. In that case it walks all n keys and can never fail.
- **Evidence (ablations):**
  - Removing the return guard: chain200 dropped from 0.79 s to 0.45 s.
  - Removing `WrongType`: mixed200 dropped from 0.51 s to 0.19 s.
- **Proposed resolution:** do the cheap key check first, then the expensive one. The parameter reuses the same cached result.
  ```ts
  type ReadsAllKnown<D, Needs, Provides> = [
    Exclude<keyof D, keyof Needs | AnyKey<Provides>>,
  ] extends [never]
    ? [Readonly<Needs & Provides>] extends [D]
      ? true
      : false
    : false;
  // param:  deps: ReadsAllKnown<D, Needs, Provides> extends true ? D : OrElse<WrongType<Provides, D, K>, D>
  // return: ReadsAllKnown<D, Needs, Provides> extends true ? Needs : AddNeeds<Needs, Unmet<Provides, D>>
  ```
  - The return logic is the same as today: two AND conditions in a different order.
  - The parameter skips `WrongType` only when `Needs & Provides` fits `D`. In that case every provided key in `D` already has a fitting type, so `WrongType` would find nothing.
- **Measured (tsc 7.0.2, check time, median of 2–3 runs):**

| Shape                                                | Baseline | ALT-1   | ALT-1+2 |
| ---------------------------------------------------- | -------- | ------- | ------- |
| 60-step need-adding factory chain                    | 0.045 s  | 0.035 s | 0.036 s |
| 200-step need-adding factory chain                   | 0.785 s  | 0.50 s  | 0.52 s  |
| 200-key mixed value/class/factory                    | 0.51 s   | 0.255 s | 0.245 s |
| Module with 2 needs + 20 unannotated `(d) => d.prev` | 0.007 s  | 0.006 s | 0.006 s |
| `types.test.ts`                                      | 0.070 s  | 0.056 s | 0.062 s |

- The wrong-type sentence is the same before and after: `(deps: "db has the wrong type for b", …)`.
- A variant that tested subtyping first saved nothing on chain200 and broke 2 `@ts-expect-error` lines, so I dropped it.
- **Secondary liabilities:** one more helper type. A `D` that lists every known key and adds nothing new still pays both checks (rare).

### ALT-2, Major: `Needs` grows by one copy of a key for every reader

- **Scope:** `AddNeeds`, which `class`, annotated `factory` and `include` all use.
- **False compromise:** "Needs are plain intersections for performance" also makes them repeat. `Unmet` removes keys that are already provided, but not keys that are already needed.
- **Evidence:**
  - The emitted declaration of the example's `authModule` has `{db}&{db}&{ids,clock,eventPublisher}&{ids,clock}&{clock}`.
  - The start error for 6 classes reads `Registry<{ cfg: string; } & { db: number; } & { cfg: string; } & { db: number; }, …>`.
- **Proposed resolution (Segmentation of the needs set):** after the conflict check, drop each key that `Needs` already satisfies (`[Needs[K]] extends [More[K]]`). Intersection still holds for a wider reader that comes after a narrower one: `Pick<Db,…>` then `Db` keeps both.
  ```ts
  type Repeated<Needs, More> = {
    [K in keyof More & keyof Needs]-?: [Needs[K]] extends [More[K]] ? K : never;
  }[keyof More & keyof Needs];
  // AddNeeds: … ? [Repeated] extends [never] ? Needs & More
  //   : [Exclude<keyof More, Repeated>] extends [never] ? Needs : Needs & Omit<More, Repeated>
  ```
- **Measured:**
  - The same error now prints `Registry<{ cfg: string; } & { db: number; }, …>`.
  - A new 80-class module where every class reads `db`, `logger` and `clock`: check time 0.065 s → 0.057 s, instantiations 235k → 183k.
  - The four type-cost shapes are in the ALT-1+2 column above; chain200 costs +4% over ALT-1 alone.
  - All three test files type-check with 0 errors.
- **Secondary liabilities:** one more mapped type per step, plus an `Omit` node in the hover when a read is only partly repeated.

### ALT-3, Nit: `FactoryContext.signal` only covers start, so long-lived tasks need boilerplate

- **Scope:** `FactoryContext`, `openContext`.
- **False compromise:** "signal aborts only during start" means any long-lived task needs `const ac = new AbortController(); defer(() => ac.abort())`.
- **Proposed resolution (Preliminary action):** give each factory key its own controller.
  - It aborts when start aborts (forwarded).
  - It also aborts at that key's own disposal turn: register it as the key's first disposer, so with newest-first order it runs after the key's other disposers.
  - Resources whose lifetime is tied to the signal then end in dependency order.
  - `[BREAKING]`: this changes when the signal fires.
- **Secondary liabilities:** one AbortController per factory key; a semantic break for code that assumed the signal never fires after start. If you do not want the semantic change, the cheaper option is renaming it `startSignal` (`[BREAKING]` name only).

### ALT-4, Nit: a callable `Startable` is invoked as `(stop) => startable` (reproduced)

- **Scope:** `main.ts`, `startContainer`.
- **Evidence:** `class Boot { static async start() {…} }; run(Boot, …)` type-checks with no errors. At runtime it fails with `onError: TypeError: Cannot call a class constructor Boot without |new|` and exits 1, because the branch tests `typeof source === "function"`.
- **Fix:** check the startable shape first:
  ```ts
  typeof (source as Startable<C>).start === "function" ? source : source(stop);
  ```
- **Secondary liabilities:** none at runtime. A function that also has a `start` property would then be treated as a startable, which is the documented shape anyway.

### ALT-5, Nit: the type checks and the runtime share one file

- **Scope:** `container.ts`, lines 30–245.
- **Finding:** a reader has to scroll past about 25 type helpers that hold the error sentences before reaching `Registry`.
- **Fix (Segmentation):** move the helpers into a types-only `checks.ts` and import them with `import type`. The bundle cost is 0 bytes because the file is erased.
- **Secondary liabilities:** one more file and one more go-to-definition jump.

### ALT-6, Nit: the README's Limits number is stale

- **Finding:** the README says 200 need-adding steps check in "about 0.5 s". The current code took 0.78–0.79 s here (tsc 7.0.2, this machine); with ALT-1 it is 0.50 s.
- **Fix:** apply ALT-1, or update the number and say which machine it was measured on.

## Top 3 improvements

1. **ALT-1:** check the keys before the assignability test in `factory`. The mixed chain checks 2.1× faster and the need-adding chain 1.6× faster, with no change to semantics or error messages.
2. **ALT-2:** stop `Needs` from repeating keys. Hover types and start errors get shorter, and a module that reads the same needs again checks 12% faster.
3. **ALT-4:** pick the `RunSource` branch by checking for a `start` method. This fixes a silent exit 1 that the types allow.

## Keep

- **Sequential async start.** This is a real limit, not a false compromise. Each deps object is a synchronous snapshot, and the runtime cannot know what a provider reads, so it cannot build in parallel safely. `Promise.all` inside one factory plus `own` is the right workaround.
- **Immutable registry and the copy of deps per provider.** Both are O(n²), but measured cheap: building a 200-key registry takes 0.32 ms and starting it 0.49 ms; at 1000 keys, 3.5 ms and 11 ms. There is nothing to fix.
- **The plain-intersection accumulator, needs checked in the return type, and the guard against feeding the default deps back into needs.** ALT-1 and ALT-2 both work within all three constraints.
- **`/main` as a separate entry point and `sideEffects: false`.** Bundles are 1.4 KB and 0.9 KB gzipped.

I did not check the emitted hover of the real example under ALT-2, because its `@elysian/di` import resolves to the package and I didn't redirect it; the synthetic 6-class case is what shows the dedupe. ALT-3's cost to people already using the signal is a guess, not measured. Scratch files are deleted.
