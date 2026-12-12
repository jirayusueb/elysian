# ALT review, round 8 (Inventive Catalyst)

The design trades away two things without saying so:

- **Declared needs do not limit anything.** A module whose needs you declare still picks up a new need from any typo. The error then shows at the host's `start()`, in `main.ts`, not where the typo is.
- **A class that takes a provided value as its only constructor argument gets an error about the wrong thing.** The error names that value's members as missing keys.

I prototyped fixes for both in `/tmp/di-review8-RadicalAlternatives8/proto/container.ts`. Both are type-only, about 20 lines. All existing `types.test.ts` cases still pass against the prototype, including the 60-step chain where each object-valued factory adds a need.

## Scorecard

| Metric         | Current | Proposal (guess) | Measured value / evidence                                                                                                                                                 | What would make it 10                                                         |
| -------------- | ------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| DX             | 8       | 8.5              | Needs are inferred, errors are sentences, `override` and `runMain` work. Typos in declared modules and positional classes give errors far from the cause (ALT-1, ALT-2).  | ALT-1 + ALT-2                                                                 |
| HX             | 8       | 8.5              | The README covers both pitfalls in prose, but the user still has to know them.                                                                                            | The types state the rule, so the prose can go                                 |
| Naming         | 8       | 8                | `value/class/factory/include/override/own/defer` are plain verbs. The proposal adds `InferredNeeds`, which reads well in hover: `Registry<InferredNeeds & { db: Db }, …>` | —                                                                             |
| Readability    | 6       | 6                | `container.ts` is 461 lines; lines 1–152 are type machinery (24 type aliases)                                                                                             | Fewer error branches; this conflicts with the decision to use sentence errors |
| White label    | 9       | 9                | No dependencies, no decorators. One code path for Bun, Node and Deno. Classes import nothing from the library.                                                            | —                                                                             |
| Interface      | 8       | 8.5              | 6 methods, plus `run`/`runMain` on a separate subpath. "Declaring is optional" means a declaration does not constrain.                                                    | Declared means closed (ALT-1)                                                 |
| Clarity        | 7       | 8                | Declared and inferred needs merge without a visible difference                                                                                                            | ALT-1                                                                         |
| Low complexity | 6       | 5.5              | Proposal adds about 20 type lines and about 1–4% more instantiations (917,631 → 956,744 with ALT-1 only, 957,733 with ALT-1 + ALT-2)                                      | —                                                                             |
| Tree shaking   | 8       | 8                | `index` is 3,080 B minified / 1,391 B gzip; `main` is 1,768 / 837. Importing only `ContainerError` costs 323 B, with no `Registry` code included. `sideEffects: false`.   | Not worth more at 1.4 KB                                                      |

## Findings

### ALT-1, Major — declared needs do not constrain the registry (easy inference versus where the error appears)

- **Scope:** `Registry` type params, `AddNeeds`, the README "Feature modules" section.
- **False compromise:** inference keeps modules free of declarations, and the README treats the price as unavoidable: "A typo in a deps property is therefore not a type error where you wrote it". The price applies even when the author has already declared the module's needs. `new Registry<{ db: Db }>()` only adds to the inferred set, so a declaration never acts as a contract.
- **Evidence (tsc 7.0.2, measured):** on the current code, `new Registry<{ db: Db }>().class("repo", TypoRepo /* reads dbb */)` and an annotated factory reading `logr` give **no error at the module**. One TS2739 appears at the host's `start()` (`loc_cur.ts:13`). In the example app, that is `main.ts`, two files away from the typo. In `cur/scen.ts`, 4 of the 4 `@ts-expect-error` lines for these cases come back "unused".
- **Proposed resolution (Inversion: the declaration becomes the contract):** make the default `Needs` a marker, `type InferredNeeds = { readonly [inferred]?: never }`. A declared `Needs` replaces the marker, so it is closed. In a closed registry, any read that is neither provided nor declared is an error where it is written: `"dbb is neither provided nor declared: provide it first, or declare it in new Registry<{ ... }>()"`. The check covers `class`, `factory` and `include`. `Unmet` skips symbol keys so the marker never becomes a need. As a side effect, `new Registry<{}>()` gives a closed root, where a missing need is reported at the `include` line instead of at `start()`.
- **Measured (prototype):**
  - All `types.test.ts` cases pass, including the 60-step open chain of object-valued, need-adding factories.
  - That 60-step open chain, included in a host that provides `n1…n60`, starts, and `host.k60: { a: number }` keeps its type.
  - A 60-step **closed** chain with 60 declared object-valued needs passes too, and a 61st undeclared read gives the new sentence. No TS2589.
  - Check time rises from 0.503 s to 0.519 s on `types.test.ts`.
  - The example's `dbModule` (declares `config`, reads `config` and `schema`) still type-checks by the same rule. I reasoned this from the rule; I did not compile it.
- **Secondary liabilities:** `[BREAKING]` for declared modules that read keys they did not declare: each one must add the key to its declaration. `new Registry<{}>()` closing the registry while `new Registry()` stays open is subtle, so the README must say it. Users who write the inferred `Needs` type out by hand must now write `InferredNeeds & …` (`in out` variance). Instantiations rise by about 4%.

### ALT-2, Major — a positional constructor turns the value's members into needs

- **Scope:** `ClassError`.
- **False compromise:** the README warns that `constructor(db: Db)` "makes every member of `Db` a need: take a deps object instead". So the fix is written in the docs but missing from the type error. Measured on current code: `.class("db", Db).class("p", Positional)` gives `"query is read but never provided…"`. That names a method of `Db`, not the mistake. This is the default constructor style for anyone coming from NestJS or InversifyJS.
- **Proposed resolution (Blessing in disguise: turn the confusing error into a diagnosis):** when a class has unmet reads and a provided value already has the shape of its whole argument, report that instead. The prototype gives `"db would be its whole argument: take a deps object ({ db: ... })"`. The class `Svc` taking `{ db, name }` is still accepted as an ordinary module class, and every `types.test.ts` case still passes.
- **Secondary liabilities:** this is a heuristic. A false positive needs a class that legitimately needs a host key while some provided value structurally matches its whole deps type; I judge that rare. It does not fire in a module where the value is not provided yet, so the old message stays there. Suggested wording: `"Positional takes db itself: …"`.

### ALT-3, Nit — async factories run one after another (deterministic order versus startup time)

- **Scope:** `buildContainer`.
- **Evidence:** two independent factories that each `await sleep(100)` make `start()` take **202 ms** (measured). The README does not mention this.
- **Not a removable contradiction in general:** at runtime the library cannot see what a provider reads, because types are erased. So the order is a system bound, not a false compromise.
- **Proposed resolution (Segmentation, documented only):** add a README line: put independent I/O in one `factory` that uses `Promise.all` and `own()`s each result.
- **Secondary liabilities:** a built-in parallel group would need concurrent rollback and abort fan-out, which is complexity this library avoids. I do not recommend building it.

### ALT-4, Nit — controllers receive the right to dispose the container

- **Scope:** `examples/clean-architecture/src/bootstrap/app.ts` (`createApp(c: AppContainer)`).
- **Finding:** `AppContainer` includes `[Symbol.asyncDispose]`, so any controller handed the whole container can dispose the app. The README's own recipe destructures instead (`({ createTodo }: { createTodo: CreateTodo })`).
- **Proposed resolution:** in the example, type `createApp`'s parameter as `Readonly<…>` with the disposer omitted, or pass `Pick<AppContainer, …>`.
- **Secondary liabilities:** one more type alias in the example.

### Checked and not findings

- **The ordered registry** ("move it up"): it is the bound described in ALT-3, not a false compromise.
- **Diamond modules:** a module states what it needs instead of bundling shared modules, and that already resolves the diamond.
- **Error handling in `run`:** every failure goes to `onError` and makes the exit code 1, so failures are not only logged. `stopTimeout` with no default is safe against data loss.
- **The `(stop) => registry` source:** no measured cost worth reversing the decision.

## Top 3 improvements

1. **ALT-1:** declared needs are closed. Prototype is type-checked, and both the 60-step open chain and the 60-step closed chain pass.
2. **ALT-2:** detect a positional constructor and name the fix in the type error.
3. **README:** document `new Registry<{}>()` as the closed root and the `Promise.all` factory for independent I/O (ALT-3).

## Keep

- Inference for undeclared modules, sentence-style errors, and `in out` variance.
- Plain intersections with no per-step `Flat`. The prototype keeps them, and 60 steps pass.
- `own`/`defer`, and all-or-nothing start with `disposeErrors`.
- `@elysian/di/main` as a separate, tree-shakeable entry: importing only `ContainerError` pulls in 323 B and no `Registry` code.
- No dependencies and the same code path on all three runtimes.

---

**Not checked:** I did not compile the example app or run the runtime test suites against the prototype; the changes are type-only, so runtime code is untouched. The `ALT-2` wording is a suggestion.

**Risk:** ALT-1 is `[BREAKING]` for any declared module that reads keys it did not declare. Scratch files are in `/tmp/di-review8-RadicalAlternatives8/` (`cur/`, `proto/`, `scen.ts`, `pos.ts`, about 100 KB); delete them when done.
