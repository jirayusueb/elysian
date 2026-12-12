# @elysian/di comprehension review, round 7 (ZeroContextReader7)

A new reader can answer all 5 questions from the README. Two of the answers have gaps: how to test a module on its own, and how to end a one-shot job under `run`. The biggest problem is a typo in a class's deps. The README says this is a type error, but the error appears at `start()`, not at the line with the typo. The message then says to `include()` a module, which does not fix a typo.

## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                    | What would make it 10                                                        |
| ------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| CL-paraphrase       | 8          | I could paraphrase every section. Two sentences did not connect to anything: "a later read … can also see keys registered after it" (Hello) and "read them without declaring them" (End to end).                                                                                                                                                                                             | Delete or reword those two sentences (CL-5, CL-7).                           |
| CL-questions        | 8          | **5/5 answerable, 2 partial.** Q4 does not cover testing a module on its own (CL-3). Q5 does not cover a job that finishes by itself (CL-2).                                                                                                                                                                                                                                                 | Add one example for each.                                                    |
| CL-undefined-terms  | 7          | **3 undefined:** _deps object_ (central, not in Terms, yet the Container entry is defined through it), _shared module_ (also appears in a type error message), and the `Needs`/`Provides` type parameters (API table and Limits). **2 weak:** _annotated factory_ is used in Terms before Feature modules explains it, and _declaring_ in End to end points to an API that no longer exists. | Add 3 rows to Terms.                                                         |
| CL-readme-structure | 6          | The README is 22,280 bytes; the non-test source is 24,644 bytes (ratio 0.9). The ownership rule is stated in 6 places ("borrowed" ×6). Runtime error codes are split across "When start fails" and "Errors". Type-error lists are split across Feature modules and Tests, and neither is complete. Hello holds 3 explanation topics before Terms.                                            | One ownership section, one errors section, and Hello limited to the example. |
| CL-snippets (extra) | 9          | I extracted all 6 ts blocks and ran `tsc` under strict settings plus `exactOptionalPropertyTypes`. The 5 non-Elysia blocks compile with no errors. The Elysia block fails only because `elysia` is not installed here. Blocks 0, 2 and 4 ran with the output the README states (`hello world`, `["fake"]`, `users: 1`).                                                                      | Run the README snippets in CI.                                               |

## Paraphrase

### What this proposes

- **Registry:** You build an immutable registry by chaining `.value`, `.class` and `.factory` under string keys.
- **Start:** `start()` builds the keys in registration order into a frozen container: one read-only property per key. `await using` disposes the container's owned values in reverse order.
- **Modules:** A registry's "needs" are the keys its classes and annotated factories read but it does not provide. A registry with needs cannot start; it is a module that a host includes after the host provides those keys.
- **Tests:** `override(key, fake)` replaces a key with a value of the same public shape.
- **Running a process:** `@elysian/di/main` adds `run`/`runMain`. They start the registry, call `serve`, wait for a stop, call the cleanup `serve` returned, dispose, and resolve or exit with 0 or 1.

### How the existing system works, per this document

- **Classes and factories:** A class takes one deps object; its property names are the keys it reads. A factory gets the deps plus `{ signal, defer, own }`, and can be async.
- **Ownership:** Results of `class` and `factory` are owned and disposed. `value` and `override` are borrowed. Values are deduplicated by object identity, so nothing is disposed twice.
- **Failure:** Start is all-or-nothing: on a throw or an abort it disposes what it built, newest first, and rejects with a `ContainerError` (`code`, `key`, `cause`, `disposeErrors`).
- **Signals:** The factory `signal` fires only during start. After that, cleanup goes through `defer` or disposers.

### The five questions, answered from the docs alone

1. **Share a db across routes:** register `.class("db", Db)` once. Lifetime says there is one instance per key per start. The Elysia recipe passes the container to each controller. ✔
2. **Swap the db in tests:** call `.override("db", fake)` before `start()`; the fake needs the public shape. For unit tests, call `new X({ db: fake })`. ✔
3. **Setup fails halfway:** "When start fails" covers rollback (newest first), `own` for half-built resources, and the `buildFailed`/`aborted` codes with `cause`. `run` resolves 1. ✔
4. **Split into feature modules:** Feature modules covers `new Registry()` per feature, annotating factory deps, and the host including shared modules once. ◐ Testing a module on its own is not covered.
5. **Shut down cleanly:** `runMain` stops on signals, calls the `serve` cleanup, disposes in reverse, and has `stopTimeout`. ◐ A job that finishes by itself is not covered.

## Findings

### CL-1, Major

- **Scope:** How it works #1, "a missing or mistyped key is a type error".
- **Finding:** Since v7 a misspelled deps key does not cause an error at `.class`/`.factory`. It quietly becomes a need, and the error appears at `start()` with advice about modules. A new reader looks at the wrong line and gets the wrong fix.
- **Evidence:** `/tmp/di-review7-ZeroContextReader7/typo.ts` has `class Repo { constructor(readonly deps: { dbb: Db }) {} }` and `new Registry().class("db", Db).class("repo", Repo)`.
  - The error is on line 5 (`app.start()`), not line 4.
  - It is TS2684, with about 200 characters of `Registry<Flat<{ dbb: Db; }>, Entry<…>>` before the sentence `provide dbb first: include() this registry in one that provides it`.
  - In a single-file app there is nothing to include.
- **Fix:**
  - README: "A key no earlier provider gives becomes a need; `start()` reports it."
  - Message: `provide dbb first: add a provider above, or include() this registry in one that provides it`.
  - Naming the reader (`dbb, read by repo`) would make it a 10. That needs to be measured against tsc cost.

### CL-2, Major

- **Scope:** Running a process, Terms → Serve.
- **Finding:** Nothing says that `serve` resolving does not end the run. A script or migration job that uses `run`/`runMain` hangs until a signal arrives. `serve` gets no `stop`; only providers can reach it, through the `(stop) => registry` form.
- **Evidence:** `job.ts` uses `run(registry, async (c) => { console.log("job done") })`. It printed `job done 1`, then `still waiting after serve resolved` 500 ms later.
- **Fix:**
  - Doc, lowest cost: "`run` waits for a stop even after `serve` resolves. For a script that ends, use `await using c = await registry.start()`."
  - Alternative `[BREAKING]`: pass `stop` as the third argument to `serve`.

### CL-3, Major

- **Scope:** Tests and Feature modules.
- **Finding:** Testing one module on its own is not documented. `usersModule.start()` is a type error (CannotStart), and the Tests section only shows `override`, which works only on keys the registry already provides.
- **Evidence:** `new Registry().value("db", fake).include(usersModule).start()` compiles and runs (`q.ts`). Nothing in the README leads a reader to this.
- **Fix:** Add a 3-line example to Tests: "To test a module, provide its needs with `.value` and include it."

### CL-4, Major

- **Scope:** "Type errors name the fix" list (Feature modules).
- **Finding:** The v7 module pattern depends on annotating factory deps, but the most likely first mistake gets a plain compiler error with no fix in it. The list is also incomplete.
- **Evidence:**
  - `new Registry().factory("orders", ({ db }) => db)` gives `TS2339: Property 'db' does not exist on type 'Readonly<{}>'`.
  - These messages exist in the source but are not in the README: `a key must be one string literal`, `then is reserved: pick another key`, and `X is already provided: prefix it, or override() it in tests` (the single-provider form).
- **Fix:** List every sentence in one place. Add a row: "`Property 'db' does not exist on type 'Readonly<{}>'`: annotate the factory's deps, `({ db }: { db: Db })`."

### CL-5, Nit

- **Scope:** Hello → "Which keys a class sees", second sentence.
- **Finding:** "A later read (after start) can also see keys registered after it" describes something only reachable by going around the types (CL-1 shows that declaring a later key is a type error). It reads like a feature.
- **Fix:** Delete it, or recast it as a warning: "do not rely on it".

### CL-6, Nit

- **Scope:** Terms.
- **Finding:** These terms are used but not defined:
  - _deps object_: central to the library; Container's definition depends on it.
  - _shared module_: used in prose and in the `already provided` message.
  - `Needs`/`Provides`: appear in `Container<Provides>` and in Limits `Registry<Needs, Provides>`. Only the JSDoc explains them.
- **Fix:** Add 3 rows to Terms, with _deps object_ first.

### CL-7, Nit

- **Scope:** End to end.
- **Finding:** The test and production code share one program. `await using test` never disposes, because `runMain` calls `process.exit` before the module scope ends. "Read them without declaring them" refers to an API a new reader never saw, and the `orders` module in the same example does annotate its deps.
- **Fix:** Put the test in its own block. Replace the phrase with "with no list of needs; they are inferred".

### CL-8, Nit

- **Scope:** Recipe: Elysia.
- **Finding:** The text says "`db` is a shared resource every controller reads", but the controller reads `createTodo`. The recipe also passes `createRegistry` in the function form `(stop) => …`, which Running a process says is for when a provider must end the run. Nothing calls `stop` here.
- **Fix:** Reword to "every use case reads `db`". Say that the function form here exists only for `ContainerOf<typeof createRegistry>`, or pass `createRegistry()`.

### CL-9, Nit

- **Scope:** Whole README.
- **Finding:** Content is repeated:
  - Ownership: Terms → Own, How it works #4, the ownership table, the Rule, the API rows, and Tests.
  - Abort semantics: How it works #5, When start fails, and the Errors table.
  - At 0.9× the source size, readers re-read the same rules.
- **Fix:** One "Ownership" section (the table and the Rule). Merge "When start fails" into "Errors".

### CL-10, Nit

- **Scope:** Hello.
- **Finding:** Lifetime, key visibility and the comparison with hand-wiring and other DI libraries sit under Hello, before Terms. The comparison uses _module_, _host_ and _override_ before Terms defines them. None of the three shows up as a heading in the table of contents.
- **Fix:** Keep only the example and the deps-object sentence in Hello. Move the rest after Terms, under its own heading.

### CL-11, Nit

- **Scope:** Running a process and the JSDoc.
- **Finding:**
  - Step 3 lists only `options.signal` and `stop(error)`. It leaves out `stop()` with no error and a failing `serve`.
  - Table row 4's "(`stop(error)` gives 1 as above)" is hard to parse.
  - `include`'s JSDoc says "its needs it does not get here become needs", which is hard to read.
  - `RunMainOptions.onError` and `ContainerErrorCode` have no JSDoc.
- **Fix:**
  - Step 3: "until a stop: `options.signal`, `stop(error?)`, or `serve` failing".
  - Table: give `stop(error)` during start its own row.
  - `include` JSDoc: "Adds a module's providers. Keys the module reads that this registry does not provide yet become this registry's needs."

## Top 3 improvements

1. **CL-1 + CL-4:** Make the needs mechanism visible where the mistake happens. The README should say a missing key becomes a need that `start()` reports. The start error should offer "add a provider" as well as `include()`. Every type-error sentence, plus the unannotated-factory TS2339, should be in one list.
2. **CL-3 + CL-2:** Add two short recipes, "test one module" and "a script that ends", to close the two partial answers.
3. **CL-9 + CL-10 + CL-6:** Reorder the README: Hello (example only) → Terms (add deps object, shared module, Needs/Provides) → Ownership → Modules → Tests → Errors → Run → Recipes → API → Limits. Then remove the repeated text.

## Keep

- **Terms section:** short, one line per concept, and nearly complete.
- **Ownership table:** organised by the situation you are in ("You have"), with `own` versus `defer` and the one-line Rule.
- **Errors table:** each code has a "Fix" column and a definition of `key`. The `disposeErrors` behaviour is stated precisely.
- **Snippets:** they compile under strict settings and run with the output they state.
- **Limits:** honest, including the note that a generic function over a registry cannot add or override keys.

I did not check the Elysia recipe at runtime (`elysia` is not installed here), the Node/Deno smoke tests, or tree-shaking and bundle size. A fix for CL-1 that names the reading key could make tsc slower; measure that before adopting it.
