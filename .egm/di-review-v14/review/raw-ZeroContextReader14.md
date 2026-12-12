## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                    | What would make it 10                                                                                                                                  |
| ------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CL-paraphrase       | 9          | I could paraphrase every section from the docs alone (below). All 17 `ts` blocks in the README type-check against `src/` under the brief's tsc flags: 0 errors in 17 blocks, Elysia resolved from `examples/clean-architecture/node_modules`. The End-to-end `app.ts` + `app.test.ts` override ran and printed `[ "fake" ]`. The one shaky part is "who may dispose" (CL-4). | Make the disposal-ownership claim match the code.                                                                                                      |
| CL-questions        | 9 (5/5)    | All five questions have answers in the docs (see Answers). There is friction on Q4 (three ways to state needs, and the flagship example ignores the "should declare" advice) and on Q5 (`run` with no `signal` never resolves).                                                                                                                                              | Fix CL-2 and CL-3.                                                                                                                                     |
| CL-undefined-terms  | 8 (3)      | `facade key`, `vendor` / `vendor module`, `Elysia` (no link, no definition; it also appears in the `FactoryContext.own` JSDoc). Every other project term is defined in Terms or inline: Registry, Container, Provider, deps object, Needs, Module, Host, borrowed, Startable, public shape, module function, shared/feature module, need-adding steps.                       | Define the 2 terms, link Elysia, drop Elysia from the core JSDoc.                                                                                      |
| CL-readme-structure | 6          | 580 lines, 15 nav links, plus a second "Where to read" line that repeats the nav. Terms (README:19-53) puts 2 tables before the first line of code at README:55 and uses `context.defer`, `context.own`, `override` with forward links. The Type errors bullet at README:494 is 770 chars. The Deno line in Limits is aimed at maintainers.                                  | Put Hello first, collapse Terms to the 6 one-liners and move the tables down, turn Type errors into a message → fix table, cut the duplicate nav line. |

## Paraphrase

### What this proposes

`@elysian/di` is a typed DI container with no dependencies. You build an immutable `Registry` by chaining `value` (a ready object the container never disposes), `class` (`new Cls(depsObject)`) and `factory` (an async-capable function that gets `deps` plus a context with `signal`, `defer` and `own`). `include` adds a module, `override` swaps a key for a fake in tests, and `start()` builds every key in order into a frozen container that you dispose newest first with `await using`. The type system tracks "needs": keys that providers read but nothing earlier provides. A registry with needs cannot `start()` and becomes a module for a host. The `/main` entry adds `run` and `runMain`. They start the registry, call `serve(container, signal)`, wait for an abort (or OS signals in `runMain`), run the cleanup function `serve` returned, dispose the container, and resolve or exit with 0 or 1.

### How the existing system works, per this document

There is one instance per key per `start()`. Each class or factory gets a shallow copy of the keys built before it, so it cannot see later keys. Start is all-or-nothing: on a throw or an abort, the container disposes everything it already built, newest first, then rejects with a `ContainerError` whose `code` is `buildFailed` or `aborted`, plus `key`, `cause` and `disposeErrors`. Disposal is idempotent and runs every disposer. Misuse that only casts or plain JS can reach throws a `TypeError`, and most type errors are written as sentences that name the fix. There are no scopes, no transient or lazy lifetimes, no renames on include, and no decorating a key that is already provided.

## Answers from the docs alone (CL-questions)

1. **Share a db across routes.** Provide `db` once in the host (`.class("db", Db)`). Lifetime says "one instance per key per start()" (README:30). `runMain` hands the container to `serve`, and each controller takes `Pick<AppContainer, "db" | …>` (Recipe: Elysia). ✔
2. **Swap db in tests.** Use `.override("db", fake)` before `start()`. The fake must have the public shape, data fields included (Tests). To test a single module, use `.value("db", fake).include(module)`. For unit tests, pass fakes straight into the deps object. ✔
3. **Setup fails halfway.** The rollback disposes what was built, newest first, before `start()` rejects. You get `ContainerError` `buildFailed` with `key` and `cause`, and failed disposals land in `disposeErrors` (Errors, "Start fails"). Inside a factory, `own(x)` covers a resource when a later step in the same factory throws. Under `run`, the result is exit 1 and the error goes to `onError`. ✔
4. **Split into feature modules.** Use `new Registry<{ db: Database }>()` modules with feature-prefixed keys. The host includes each shared module once, before the features, and aliases mismatched names with `.factory("db", ({ primaryDb }) => primaryDb)` (Feature modules). ✔ (friction: CL-2)
5. **Shut down cleanly.** `runMain` stops on SIGTERM or SIGINT. Then the cleanup `serve` returned runs, then dispose runs newest first. `stopTimeout` caps the stop, and a second signal exits 1 at once (Running a process, `runMain` and tests). ✔ (friction: CL-3)

## Findings

### CL-1, Major

- **Scope:** README structure, `## Terms` (README:19-53) before `## Hello` (README:55).
- **Finding:** A new reader gets 35 lines of definitions and two tables (the lifetime/visibility matrix and the ownership matrix) before the first line of code. The Ownership table uses `context.defer(fn)`, `context.own(x)` and `override`, and points forward to End to end, before any of those have been shown. The reading order is reference first, tutorial second.
- **Evidence:** README:42-53 uses `context.own` and links `[End to end]`. The first code block is at README:58.
- **Fix:** Order the README as Install → Hello → Quickstart → Terms (only the 6 one-line definitions). Move "Lifetime and key visibility" and "Ownership" under Advanced, or just before Errors. Delete the "Where to read" line (README:17); it repeats the nav at README:7.

### CL-2, Major

- **Scope:** Feature modules (README:100) vs End to end (README:286).
- **Finding:** Feature modules says "A module that reads host keys **should** declare them", then shows three styles side by side (declared, inferred, annotated). End to end, the example a newcomer copies, does the opposite: "a feature module that reads them **without declaring them**" (`new Registry().class("users", Users)`). So a fresh reader cannot tell whether declaring is the rule or one option among three.
- **Evidence:** README:100 vs README:286 and README:318.
- **Fix:** Make End to end follow the advice: `new Registry<{ db: Db; logger: Logger }>().class("users", Users)`. In Feature modules, keep declared as the default and put the other two styles in one sentence ("a class or annotated factory also infers its needs").

### CL-3, Major

- **Scope:** `run(source, serve, options?)`, Running a process step 3 (README:221), `RunOptions.signal` JSDoc.
- **Finding:** `options` and `options.signal` are optional, yet `signal` is "the one stop channel". `await run(registry, serve)` with no signal never resolves once `serve` returns, unless `serve` fails. The signature suggests the opposite. A reader writing a test with `await run(reg, () => {})` gets a hanging test.
- **Evidence:** In a probe, `run(new Registry().value("port", 3000), () => {})` had not settled after 100 ms (`settled: false`). README:221 says "It waits for a stop even after serve resolves".
- **Fix:** `[BREAKING]` Make `signal` required on `run` (`run(source, serve, { signal, ...rest })`); `runMain` keeps it optional because OS signals stop it. Migration: add `{ signal: controller.signal }` to every `run` call.

### CL-4, Nit

- **Scope:** Terms "Container" (README:22), `Container` JSDoc (container.ts:38-41), Recipe "only the code that started the container can dispose it".
- **Finding:** The docs say `[Symbol.asyncDispose]` is "held only by the code that started it". But `run` and `runMain` pass the disposable container to `serve`, so `serve` can dispose it, and the code compiles and runs.
- **Evidence:** In a probe, `run(reg, async (c) => { await c[Symbol.asyncDispose](); }, { signal })` passed tsc and resolved `0`.
- **Fix:** Reword to "not enumerable: a spread or `ContainerOf` drops it; `serve` gets it but `run` disposes for you". Alternatively, type `serve`'s argument as `Container<…>` without the disposer.

### CL-5, Nit

- **Scope:** `vendor` / `vendor module` (first used at README:226 in Running a process, explained by example only in Publishing a module at README:379) and `facade key` (README:381).
- **Finding:** Both are project terms that are never defined. "Facade key" is only shown by example. "Vendor module" is used two sections before the section that implies its meaning.
- **Fix:** Add one Terms line: "**Vendor module**: a module published for other apps; it prefixes every key with its vendor name." Replace "one facade key per vendor" with "one key (`stripe`) that holds the client's public functions".

### CL-6, Nit (white label)

- **Scope:** `FactoryContext.own` JSDoc (container.ts:31-33), Recipe: Elysia.
- **Finding:** The core JSDoc explains a name by reference to another framework ("so it does not read as Elysia's `.use()`"). The package says it "works with any framework", but the hover text in a non-Elysia app mentions Elysia, and the README never links or explains what Elysia is.
- **Fix:** Shorten the JSDoc to "Like `DisposableStack.use`." Link the recipe heading to elysiajs.com.

### CL-7, Nit

- **Scope:** `## Type errors` (README:490-505).
- **Finding:** The first bullet is a single 770-character line holding 3 quoted errors, TS codes and a tsc truncation note. The section has 12 dense bullets in which the message, the trigger and the fix all run together. It is hard to scan when you paste in an error.
- **Evidence:** `sed -n 494p README.md | wc -c` → 770.
- **Fix:** Use a three-column table: message excerpt | cause | fix (the Errors section already does this for `TypeError`).

### CL-8, Nit

- **Scope:** Limits, last bullet (README:580).
- **Finding:** "Deno is verified by `bun run --filter @elysian/di test:deno`" is a note for monorepo contributors. Consumers install `dist` only (`package.json` `files: ["dist"]`), so the `test/` folder is not there for them.
- **Fix:** Move it to CONTRIBUTING, or reduce it to "Tested on Deno."

### CL-9, Nit

- **Scope:** Tests (README:200-203 vs README:191-195), Quickstart comment (README:81).
- **Finding:** "To fake less, provide the key as an interface: `.factory("db", (): DbPort => …)`" repeats the `slim` example 10 lines earlier. In Quickstart, the comment `// a module, added once` reads as if `include` were idempotent.
- **Fix:** Delete the repeated paragraph and keep the `as const` note. Change the comment to `// a module`.

### CL-10, Nit

- **Scope:** Recipe: Elysia, `const createRegistry = () => …; ContainerOf<typeof createRegistry>`.
- **Finding:** The recipe wraps the registry in a function without explaining why. `ContainerOf<typeof registry>` works too (see the API table). A reader may think the function is required.
- **Fix:** Use `const registry = …; type AppContainer = ContainerOf<typeof registry>`, and mention the function form in one clause.

## Top 3 improvements

1. **CL-3 `[BREAKING]`:** make `signal` required on `run`. This removes the one hang a newcomer can hit while following the docs. Migration: add `{ signal }`.
2. **CL-1:** put Hello and Quickstart before Terms, and move the two matrices out of the opening.
3. **CL-2:** make End to end declare its needs so it matches the stated rule.

## Keep

- The Terms one-liners, especially Needs, Module and Host. They make the rest of the document paraphrasable.
- The Errors section: the code / when / key / fix table and the two-case explanation of rollback vs dispose.
- Type-error sentences that name the fix (`db is needed but never provided: …`).
- The positioning paragraph (hand-wiring with `AsyncDisposableStack`, and iti / typed-inject / awilix for what this library leaves out).
- Every README example compiles. Today all 17 blocks type-check; protect that.
- The Limits section's honest numbers (type-check cost, start cost, sequential async).

What I did not check: how type checks scale, tree shaking, runtime behavior beyond 4 probes (override fake, `serve` dispose, `serve` bad return, `run` with no signal) and running blocks 09 and 12, the Deno/Node smoke tests, and `src/*.test.ts`. The scratch folder `/tmp/di-review14-ZeroContextReader14` is deleted.
