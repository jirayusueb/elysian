## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                | What would make it 10                                                                                                                                   |
| ------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CL-paraphrase       | 8          | I could paraphrase every section. Two places do not connect: the recipes never shut down what they start (`README.md#L254-L257`), and `run`/`runMain` never appear in a framework recipe.                                                                                                                                                                                                                                                                                | Each recipe runs start → serve → shutdown, so every section links to the next.                                                                          |
| CL-questions        | 7          | **3/5 answered fully, 2/5 partly.** Q1 share db: Elysia recipe plus `inject` (L219-L258). Q2 swap in tests: `override` (L106-L138). Q3 fails halfway: rollback, `own`, codes (L140-L156). Q4 modules: **partial**, because two features that include the same shared module hit `duplicateKey` and the README does not cover this. Q5 shutdown: **partial**, because the pieces (`await using`, `dispose`, `runMain`) are there but no example joins them with a server. | Document a shared-module (diamond) rule and end the Elysia recipe with `runMain`.                                                                       |
| CL-undefined-terms  | 7          | **5:** "deps object"/"deps record" (two names, not in Terms); "the signal" (L38, used before any signal is introduced; the API has four different signals); "stop" (a signal abort, `stop()` and `stop(error)` behave differently); "tokens" (L5); "child container" (L93). "Provider", "borrowed" and "host" are used from L34 but defined only at L295-L302.                                                                                                           | One name for deps, listed in Terms. Named signals. Terms placed before "How it works".                                                                  |
| CL-readme-structure | 6          | Headings: Intro → Install → Hello → How it works → Feature modules → Tests → When setup fails → Running a process → Recipes → API → Errors → Terms → Limits. The glossary comes last. `inject` first appears at L198. `start({ signal })` first appears in the API table (L271). A constraint for module authors sits in Limits (L310).                                                                                                                                  | Hello → Terms → How it works (with `inject` and `start({signal})`) → Modules (with its limits) → Tests → Failure → Shutdown (with recipes) → Reference. |

## Paraphrase

**What this library is and who it is for.** It is a small, type-checked dependency-injection container for TypeScript server code on Bun or Node (the README also claims Deno). It is for developers who want typed wiring, ordered cleanup and test swaps without decorators or codegen. It has no framework coupling; Elysia is only one recipe.

**Mental model.** You build an immutable `Registry` by chaining `.value`, `.class` and `.factory`. Each call adds one string-keyed provider. `start()` builds every key in registration order and gives back a `Container`. The container hands values out through `get(key)` or `inject(fn)`, and `dispose()` (or `await using`) tears down what it owns, newest first. A **module** is a registry that declares the keys it needs from the registry that `include`s it. `@elysian/di/main` adds `run`/`runMain`, which run a process: start, serve, wait for a stop, stop serving, dispose, and return an exit code.

**The 5 most important rules.**

1. A class constructor takes exactly one object. Its property names are the keys it reads. There are no positional arguments.
2. Registration order is build order. A provider sees only keys registered before it, and type errors enforce this.
3. The container owns `class`/`factory` results (and anything passed to `own`/`defer`) and disposes them in reverse order. It never disposes `value` or `override` results, which are borrowed.
4. `start()` is all-or-nothing. On a throw or an abort it disposes what it built and rejects with a `ContainerError` whose `code` says what happened.
5. Keys are unique across the whole composed registry and cannot be renamed on `include`. Include a module after the keys it needs.

**How the existing system works, per this document.** Each `start()` creates one frozen, read-only deps record that all providers share. Factories get `{ signal, defer, own }`, which work only while the factory runs. Errors carry `code`, `key`, `cause` and `suppressed`.

## Findings

### CL-1, Major

- Scope: `packages/di/README.md#L164-L166`, `packages/di/src/main.ts#L22-L25`
- Finding: "A stop during start resolves 0" is wrong when the stop is `stop(error)`, which is the exact call the `runMain` example at L176 tells readers to use.
- Evidence: My scratch run (`/tmp/di-review4-ZeroContextReader4/a.ts`) printed `stop(error) during start -> 1` and `stop() during start -> 0`. The code in `main.ts#L41-L45` calls `fail(error)` (so `code = 1`) before it aborts.
- Fix: Reword in both places: "A stop by `signal` or by `stop()` during start resolves 0; `stop(error)` resolves 1."

### CL-2, Major

- Scope: `packages/di/README.md#L219-L258`, `#L158-L192`
- Finding: The Elysia recipe starts the container and calls `.listen(3000)` but never disposes. The `Db[Symbol.asyncDispose]` it defines never runs. A reader asking "how do I shut down cleanly?" has to combine this recipe with "Running a process" on their own.
- Evidence: L256-L257: `const container = await createRegistry().start(); createApp(container).listen(3000);`
- Fix: End the recipe with the supported path:
  ```ts
  await runMain(createRegistry, (container) => {
    const app = createApp(container).listen(3000);
    return () => app.stop();
  });
  ```

### CL-3, Major

- Scope: `packages/di/README.md#L38`, `#L48`, `#L162`, `#L185`, `#L271`; `src/container.ts#L5`; `src/main.ts#L16`
- Finding: The word "signal" names four different things, and the first mention (L38, "the signal aborts") comes before any signal is introduced. The four are: the `start({ signal })` option (shown only in the API table), `FactoryContext.signal` (aborts only during start), `serve`'s `signal` (aborts on stop), and the `run` option `signal`.
- Evidence: L38 "If a provider throws or the signal aborts". L48 "`signal` aborts only while `start()` runs". L162 "`serve`'s `signal` aborts on stop".
- Fix: Show `start({ signal })` in rule 5 with a one-line example. In the prose, call them "the start signal" and "the run signal", and say which signal each callback receives.

### CL-4, Major

- Scope: `packages/di/README.md#L30`, `#L34`, `#L36`, `#L198`, `#L295-L302`
- Finding: The central concept has two names ("deps object" at L30 and L34, "deps record" at L36 and L198), and neither appears in Terms. Its most important constraint (one constructor argument, property names are keys) is in a prose line under Hello, not in the numbered rules.
- Evidence: L30 "the property names of its deps object are the keys … There are no positional constructor arguments."
- Fix: Pick one name ("deps"), add it to Terms, and make it rule 1 of "How it works".

### CL-5, Major

- Scope: `packages/di/README.md#L32-L48`, `#L196-L198`, `#L293-L302`
- Finding: The section order makes the reader read ahead. "Provider", "borrowed" and "host" are used from L34 and defined at L295-L302. `inject`, the main integration verb, first appears in Recipes (L198). The README never says when to use `get` and when to use `inject`; Hello uses `get` and the recipes use `inject`.
- Evidence: L34 "each add one provider"; L37 "those are borrowed"; Terms begins at L293.
- Fix: Move Terms to just after Hello, add `inject` to "How it works", and add one line of guidance: "`inject` at the app edge; `get` in scripts and tests."

### CL-6, Major

- Scope: `packages/di/README.md#L53`, `#L73`
- Finding: "Modules can include modules" invites a diamond: feature A and feature B both include a shared `dbModule`. That fails, and nothing tells the reader to declare a shared dependency as a need instead. Q4 (split into feature modules) is therefore only partly answered.
- Evidence: My scratch run printed `double include: duplicateKey "x"` for `new Registry().include(m).include(m)`. The type-level check is `IncludeError … "is already provided"` (`src/container.ts#L83-L86`).
- Fix: Add one rule: "Include a shared module once, at the root. Features declare it as a need: `Registry.module<{ db: Database }>()`."

### CL-7, Major

- Scope: `packages/di/README.md#L3`, `#L12`; `src/main.ts#L102`; `package.json#L20-L25`
- Finding: Deno support is claimed in the intro, the install line and the `runMain` JSDoc, but nothing tests it. The only runtime script is `test:node`, and `engines` lists only node. A reader cannot tell whether the Deno claim is verified. Whether Deno actually breaks is a guess I did not test.
- Evidence: `"scripts": { "test:node": "node test/node-smoke.mjs" }`. A grep for "deno" in `src`, `test` and `package.json` matched only the JSDoc line.
- Fix: Add a Deno smoke test, or drop Deno from the claims.

### CL-8, Nit

- Scope: `packages/di/README.md#L5`
- Finding: The comparison paragraph comes before Hello and uses vocabulary from other DI libraries ("tokens", "lifetimes", "scopes", "transient") and features the reader has not seen yet (`override`, modules, `ContainerError.code`).
- Evidence: "Direct class registration (`.class("repo", Repo)`) needs no tokens."
- Fix: Move it to an "Alternatives" section near Limits. Keep one line in the intro: "No scopes or lazy providers; see Limits."

### CL-9, Nit

- Scope: `packages/di/README.md#L40-L48`
- Finding: The ownership table uses `defer(fn)` and `own(x)` before the factory signature that provides them (L48). The "Use" column value "nothing" reads like a missing cell.
- Evidence: L42: `| A class or factory result with its own disposer | nothing | yes …`
- Fix: Put the `factory(key, (deps, { signal, defer, own }) => …)` line above the table, and change "nothing" to "just return it".

### CL-10, Nit

- Scope: `packages/di/README.md#L160`, `#L260-L278`; `src/main.ts#L5`, `#L9`, `#L14`, `#L96`
- Finding: The value that `serve` returns has no name ("the function `serve` returned", "that function"). The exported types `RunSource`, `Serve`, `RunOptions` and `RunMainOptions` are not in the API table.
- Evidence: L160 "calls the function `serve` returned (e.g. `server.stop()`)".
- Fix: Name it in both prose and types (for example `stopServing`), and list the four types under `@elysian/di/main`.

### CL-11, Nit

- Scope: `packages/di/README.md#L93-L101`, `#L310`
- Finding: Option (b), the "child container", depends on a mechanism the README never states: the inner `Container` is disposed because it has `[Symbol.asyncDispose]` and a factory returned it. Separately, the rule that a generic function over `Registry<N, P>` cannot add keys matters to module authors but sits in Limits.
- Evidence: L93 "the host owns and disposes it." L310 "a generic function over `Registry<N, P>` cannot add or override keys."
- Fix: Add one clause to (b), "a `Container` is async-disposable, so returning it from a factory makes the host own it", and move the L310 rule into Feature modules.

## Top 3 improvements

1. Make each recipe go start → serve → shutdown with `runMain`, and fix the "stop during start" sentence (CL-1, CL-2). Expected: CL-questions from 3/5 to 4/5, CL-paraphrase from 8 to 9.
2. Move a short glossary (with "deps") above "How it works", name the four signals, and introduce `inject` and `start({ signal })` in the rules (CL-3, CL-4, CL-5). Expected: CL-undefined-terms from 5 to about 1, CL-readme-structure from 6 to 8.
3. Add a "shared module: include once at the root, declare it as a need" rule to Feature modules (CL-6). Expected: CL-questions to 5/5.

## Keep

- The Errors table with its `code`, When, `key` and Fix columns, and messages built as code, then key, then cause (`README.md#L280-L291`). A fresh reader can act on it directly.
- Hello in about 10 lines, followed by five numbered "How it works" rules. This is the right shape; it only needs the glossary moved above it.
- Compile-time errors that state the fix, quoted word for word in Tests (`README.md#L134-L137`, `src/container.ts#L45-L47`).

I did not run the package's own test suite or check the dist typings, and Deno is untested.
