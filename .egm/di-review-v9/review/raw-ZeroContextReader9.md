Round 9 review from a reader with no project context. Two things in the README are wrong at runtime, and both reproduce against the real `src`. First, a misspelled deps property produces no runtime error at all. Second, every class receives the whole container object, not only the keys it names. All 5 questions can be answered from the docs alone, but the start-failure story is told three times in different places.

## Scorecard

| Metric                      | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                               | What would make it 10                                                                          |
| --------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| CL-paraphrase               | 8          | I could paraphrase every section. Two parts did not fit together: "Deps object … is the container's shape" (Terms) vs "A deps object a class keeps fills up while start runs" (Limits). Also the options-bag reason, "would receive the whole deps object", is true of every class (CL-2).                              | Say once that all providers share one deps object, and that this object becomes the container. |
| CL-questions                | 9          | **5/5** answered from the docs alone (details below). There is some friction: no snippet catches a `ContainerError`, and rollback is explained in 3 places.                                                                                                                                                             | One short example per question, each in one place.                                             |
| CL-undefined-terms          | 8          | 0 undefined terms; 3 soft gaps: **feature module** (heading and prose, not in Terms), **`stop`** (used in `run` step 3, explained 2 paragraphs later), **"the key's position"** (Override).                                                                                                                             | Define these three where they first appear.                                                    |
| CL-readme-structure         | 6          | 18 `##` sections, 409 lines, 3,690 words. Rollback is told 3 times: "so no connection leaks" ×2, "hands `x` to the container at once" ×2, "is a stop, not a bug" ×2, `disposeErrors` ×5. "When start fails" (L204) and "Errors" (L382) are 178 lines apart. The "Type errors" reference sits before the "Tests" how-to. | Put the how-to sections first and the reference sections last, with one Errors section.        |
| README examples compile/run | 10         | All 10 `ts` blocks pass the given strict `tsc`. That includes the Elysia recipe against elysia 2.0.0-rc.7 and End to end (blocks 8+9 combined). Hello prints `hello world`; the `run` test prints `0`.                                                                                                                  | —                                                                                              |
| Public JSDoc                | 8          | 13 of 16 exports have JSDoc at the type level. Missing: `ContainerErrorCode`, `RunOptions`, `RunMainOptions` (their members are documented).                                                                                                                                                                            | Add a one-line doc to each of the three.                                                       |

## Paraphrase

### What this proposes

`@elysian/di` lets you list your dependencies as an immutable, ordered `Registry`, where each key gets a value, a class, or a factory. You call `start()` once and get back a frozen container: one read-only property per key, plus a hidden async disposer that disposes, in reverse order, only what the container built (or what you handed it with `own`/`defer`). Each class or factory receives one "deps object". The property names it reads are its dependencies. Keys it reads that nothing provides become the registry's **Needs**, and the type checker refuses to start a registry that still has needs. Registries can be combined (`include`) into feature modules; `override` swaps keys for tests. `run`/`runMain` (from `/main`) wrap start → serve → wait for a stop → cleanup → dispose, and turn the result into an exit code.

### How the existing system works, per this document

Providers are built one after another in registration order. Every reader of a key gets the same instance, and no laziness, scopes or transients exist. If a constructor or factory throws, or the signal aborts, `start()` disposes everything built so far (newest first) and rejects with a `ContainerError` whose `code` is `buildFailed`/`aborted`/`disposeFailed`. Needs are checked only by `tsc`; at runtime `start()` builds whatever is registered. `runMain` handles OS signals and keeps Node alive until the run stops. It exits 1 when stopping takes longer than `stopTimeout` or a second signal arrives, and first reports the reason through `onError`.

### Five questions, from the docs only

1. **Share a db across routes:** provide it once with `.class("db", Db)`. "Every reader of a key gets the same object." The Elysia recipe passes the container to each controller. ✔
2. **Swap db in tests:** `.override("db", fake)` before `start()`; the fake needs the public shape. Or test a module alone by providing its needs with `.value`. ✔
3. **Setup fails halfway:** `start()` rolls back (newest first, including `defer`/`own`) and rejects with `ContainerError`. Use `own(x)` when something can throw after `x` is opened. Under `runMain` this means exit 1. ✔ (no catch example)
4. **Split into feature modules:** plain `new Registry()` modules with inferred or declared needs. The host includes shared modules once, then the features; keys get a feature prefix. ✔
5. **Shut down cleanly:** `runMain(registry, serve)`, where `serve` returns a cleanup such as `() => server.stop()`. On SIGTERM/SIGINT the cleanup runs, then the container disposes; add `stopTimeout` for a deadline. Use `await using` for scripts. ✔

## Findings

### CL-1, Major

- **Scope:** "Lifetime and key visibility", L59; Terms → Needs, L41.
- **Finding:** "A typo in a deps property … shows up at `start()`, naming the misspelled key" reads like a runtime error. It is only a type error on the `.start()` line. At runtime `start()` resolves and the property is silently `undefined`. The only warning ("Bun does not type-check, so run `tsc`") sits halfway through a glossary bullet, so a reader running `bun app.ts` will not see it.
- **Evidence:** I ran a probe with `class Svc { constructor(readonly deps: { dbb: Db }) {} }` registered after `db`:
  - Under `bun`: `start()` resolved and `svc.use()` returned `undefined`.
  - Under `tsc`: `TS2741: Property '"dbb is read but never provided: …"' is missing` at the `.start()` call.
- **Fix:** Reword L59 to "a type error on the `.start()` line; at runtime the property is `undefined`". Move "needs are checked by `tsc` only; Bun and Deno run without type-checking" up to Install/Hello as a prerequisite.

### CL-2, Major

- **Scope:** Terms → Deps object (L40); Type errors → options bag (L121); Limits L404.
- **Finding:** The README says a deps object has "the container's shape" and that an options-bag class "would receive the whole deps object, secrets included". At runtime, every class and factory receives the same shared object, and that object becomes the container. Any class can enumerate every key built before it, and later all keys. So the stated reason for rejecting options bags describes every class, and readers cannot see what makes options bags different.
- **Evidence:** The code passes one `deps` to every `provider.build(deps, context)` (`container.ts` `buildContainer`/`buildKey`). In the probe, `class Peek { constructor(deps: { apiKey: string }) }` saw `["secret","apiKey","db"]` in its constructor and `["secret","apiKey","db","peek","svc","later"]` after start. `c.peek.deps === c` was `true`.
- **Fix:** Docs only; this does not reverse the options-bag decision.
  - In Terms: "every provider gets the same object, which becomes the container; a class can see every key, its type shows only the ones it reads".
  - Give the real reason for rejecting options bags, for example: constructors written for options tend to copy or enumerate their argument.

### CL-3, Major

- **Scope:** Whole README structure.
- **Finding:** The start-failure story appears in Ownership, "When start fails" (L204) and "Errors → Start fails" (L390), with sentences repeated almost word for word. The Errors table comes 178 lines after the section that first explains it. Reference material ("Type errors", 16 lines of error sentences) sits between the how-to sections (modules → tests), so a reader building an app has to read the error catalog first.
- **Evidence:** The section list and repetition counts are in the scorecard.
- **Fix:** Use this order: Install, Hello, Terms (one line each), guides (modules, tests, running and shutdown, End to end, Elysia), then reference (Type errors, API, Errors with one rollback paragraph, Limits). Delete "When start fails" and link to Errors from Ownership.

### CL-4, Nit

- **Scope:** "Running a process", step 3.
- **Finding:** "something calls `stop()` or `stop(error)`" comes before any explanation of where `stop` comes from. The `(stop) => startable` source is explained two paragraphs later, and the `run` test example in Tests does not show it.
- **Fix:** In step 3, add: "(`stop` is passed to the source when it is a function; see below)".

### CL-5, Nit

- **Scope:** Option table, `stopTimeout`; `RunMainOptions.stopTimeout` JSDoc.
- **Finding:** Both say the timer starts on "signal, `stop(error)` or failing `serve`". In the code, `watchSource` arms it on any `stop` call, including `stop()` with no error.
- **Evidence:** `main.ts` `watchSource`: `(error) => { stop(error); armStopTimeout(); }`.
- **Fix:** Change the wording to "a signal, any `stop()` call, or a failing `serve`".

### CL-6, Nit

- **Scope:** Terms; Tests L193.
- **Finding:** "Feature module" is used as a term (heading, "Feature modules do not include shared modules") but is missing from Terms. "An override keeps the key's position" does not say position in what; it is build order, which determines what later providers see.
- **Fix:** Add a Terms entry: "Feature module: a module that provides one feature's keys and reads shared keys as needs". Reword the override line to "keeps the key's place in build order".

### CL-7, Nit

- **Scope:** Errors / question 3.
- **Finding:** No example catches a start failure and branches on `code` and `disposeErrors`. Readers have to put the handler together from three prose sections.
- **Fix:** Add a 6-line `try { await registry.start() } catch (e) { if (e instanceof ContainerError && e.code === "aborted") … }` example in Errors.

### CL-8, Nit

- **Scope:** runMain example, End to end, Elysia recipe.
- **Finding:** Every `runMain` example uses `Bun.serve`, Bun globals, or Elysia. The first line promises "Bun, Node (>= 24) and Deno … any framework", but a Node reader gets no runnable process example.
- **Fix:** Make the `runMain` example use `node:http` `createServer`, which also works under Bun and Deno, or use the timer example that End to end already has.

### CL-9, Nit

- **Scope:** Recipe: Elysia.
- **Finding:** `runMain(createRegistry, …)` passes a function that ignores `stop`. A reader may conclude that `ContainerOf` or `runMain` requires a function. Neither does; `ContainerOf<typeof registry>` works too.
- **Fix:** Use `const registry = new Registry()…` and `ContainerOf<typeof registry>`, or add a sentence saying why the recipe uses a function.

### CL-10, Nit

- **Scope:** API table, last row; `errors.ts`; `main.ts`.
- **Finding:** One cell describes 6 types through positional semicolons ("`{ start(options) }`; a startable or …; …"), which is hard to map back to each name. `ContainerErrorCode`, `RunOptions` and `RunMainOptions` have no type-level JSDoc, so hover shows nothing for them.
- **Fix:** Give each type its own row. Add one-line JSDoc to the three types.

## Top 3 improvements

1. **CL-1:** Say plainly that a typo is silent at runtime, and put "run `tsc`" in Install/Hello.
2. **CL-2:** Say that all providers share one deps object, which becomes the container, and give the real reason for the options-bag rule.
3. **CL-3:** Put the how-to sections before the reference sections, with one Errors section instead of the rollback text told three times.

## Keep

- The 12-line Hello, plus the sentence that says how a class's deps map to keys.
- All 10 README code blocks type-check (measured), and the runnable ones print what the README says.
- The "Lifetime and key visibility" table and the Ownership table: each answers its question in one place.
- The type-error sentences that name the fix, and the catalog of them.
- The honest "When to use" section (`AsyncDisposableStack` is enough for a small app, and other libraries cover scopes and lifetimes).

I did not run the Elysia recipe or `runMain` at runtime (both only type-checked), and I did not use Node or Deno. The CL-2 fix is docs only: types are erased at runtime, so the library cannot give each class only the keys it reads.
