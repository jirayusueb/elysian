## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                     | What would make it 10                                                                                                                                                                |
| ------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CL-paraphrase       | 8          | I could paraphrase every section except "pick one" option 2 (L80-83). I had 4 doubts; probes settled 2 of them, and the README was wrong or silent on both (see Paraphrase).                                                                                                  | Write the mental model as 5 rules near the top. Make "module" mean what the code accepts. Say that `deps` is shared and live.                                                        |
| CL-questions        | 8          | **5/5** answered from the docs alone. Q1 and Q3 needed stitching from 2–4 separate places.                                                                                                                                                                                    | Give each question one place that answers it: a shared resource in the Elysia recipe, and one "When setup fails" section.                                                            |
| CL-undefined-terms  | 6          | **7 undefined**: `onInit` (L159), "adopts" (L239), `N`/`P` of `Registry<N, P>` (L72, L295), "`name` getter" (L243), "exported module annotation" (L86), `useClass`-style (L293), "child container" (L80). **1 dead**: "Composition root" is defined at L289 and used nowhere. | Zero undefined terms, and every glossary term used in the body.                                                                                                                      |
| CL-readme-structure | 6          | Hello is at L15 of 296 lines (2418 words, 15 headings, 4 tables). The mental model ("How it works", Order rule, ownership, Rollback) is at L221–243, about 75% of the way down. `own`, `signal` and child containers are used at L80 and L157-180 before they are explained.  | Hello, then How it works, then Modules, then Tests, then Lifecycle and failure, then Running, then Recipes, then the API, Errors and Terms reference. Keep it about the same length. |

## Paraphrase

**What this proposes.** `@elysian/di` is a small, typed, framework-neutral DI container for TypeScript backends on Bun, Node ≥24 and Deno. It is meant for people who want compile-time-checked wiring with no decorators, tokens or codegen. You chain an immutable `Registry` of named entries:

- `value`: a ready object.
- `class`: built as `new Cls(deps)`, where the constructor takes one deps object.
- `factory`: a function that may be async, and receives `signal`, `defer` and `own`.

`start()` builds every entry in order and returns a `Container` with `get`/`inject`. Disposing the container tears things down in reverse order. A separate subpath, `@elysian/di/main`, has `run`/`runMain`, which wrap a process lifecycle: start, serve, wait for a stop signal or `shutdown(error)`, stop serving, dispose, return or exit with a code.

**How the existing system works, per this document.** The 5 rules:

1. A class's single deps object is the wiring: its property names are the registry keys.
2. Registration order is dependency order, and the types enforce it. Keys are unique across the whole registry and there is no rename.
3. Each key gets one instance per `start()`. There are no scopes, no transient providers and no lazy providers.
4. The container disposes only what it owns: `class`/`factory` results, `own(x)` and `defer(fn)`. It does this in reverse order and at most once per object. `value` and `override` entries are borrowed and never disposed.
5. `start()` is all-or-nothing. A throw or an abort rolls back what was already built and rejects with a `ContainerError` whose `reason` is `buildFailed` or `aborted`.

Modules are registries that declare what they need (`Registry.needs<N>()`) and are `include`d after the host provides those keys.

**Doubts.**

- (a) Can a plain `new Registry()` be included? The README says a module "is a registry made with `Registry.needs<N>()`". A probe shows any registry works.
- (b) Is `deps` a copy? The README says "a plain object that fills". A probe shows one shared, live, mutable object (see CL-2).
- (c) Does `defer` run when start fails? JSDoc says yes. The README table says only "at dispose".
- (d) I could not work out what "exported module annotation must state exactly what it needs" requires.

**Reader questions, from the docs alone.**

1. **Share a db across routes:** register it once, for example `.class("db", Database)`. Every consumer gets the same instance (L225: "one instance per `start()`"), and controllers receive it through `container.inject(fn)` (L149-150). This is inferred: the Elysia recipe has no shared resource.
2. **Swap db in tests:** call `.override("db", fake)` before `start()`. The fake must have the public shape; `#private` members and disposers are not required (L92-115).
3. **Setup fails halfway:** start disposes what it already built in reverse, then rejects with `buildFailed` or `aborted`. Failures during that cleanup go to `suppressed` (L243). Wrap fresh resources in `own()` so a later throw still disposes them (L159, L236). With `run`, the exit code is 1 (L219). This needs 4 places.
4. **Feature modules:** use `Registry.needs<{ db: Database }>().class(...)` and `.include()` it after the needed keys. Prefix keys by feature, and write a function that returns the module when it takes options (L32-86).
5. **Shut down cleanly:** use `await using` or `container.dispose()`, which disposes in reverse and is idempotent (L226). In a process, use `runMain`: SIGTERM/SIGINT, then the stop function returned by `serve`, then dispose, then exit. `shutdownTimeout` forces exit 1 (L184-219).

## Findings

### CL-1, Major

- Scope: `packages/di/README.md#L221-L243` vs `#L32-L183`
- Finding: The mental model comes after content that already depends on it. The rename example uses `signal` and child containers (L80-83), and the async-init recipe uses `own()` (L157-180). `own`, `signal` and rollback are only explained at L236-243, and the Order rule is only stated at L228. A new reader meets these words before their meaning.
- Evidence: L81 `(_deps, { signal }) => replicaRegistry.start({ signal })` comes before L241 "`signal` aborts only while `start()` runs". The H2 order is Install, Hello, Feature modules, Tests, Recipes, Running a process, How it works, API, Errors, Terms, Limits.
- Fix: Move "How it works" (the 4 steps plus the Order rule) right after Hello. Group ownership, `defer`/`own` and Rollback into one "Lifecycle" section before Running and Recipes. Terms can stay as the reference at the end.

### CL-2, Major

- Scope: `packages/di/src/container.ts#L223-L248`, `#L371-L373`; `packages/di/README.md#L228`
- Finding: Every provider gets the same live `deps` object, and the container also holds and hands out that object through `inject`. Any class or injected function can overwrite a key for the whole container. The README calls it "a plain object" and does not say it is shared or writable.
- Evidence: Probe at `/tmp/di-review3-ZeroContextReader3/t.ts`. `class Evil { constructor(readonly deps:{db:Db}) { this.deps.db = {name:"hijacked"} } }` → `c.get("db").name` printed `hijacked`. `c.inject(d => { d.injected = 1 })` → `get("injected")` printed `1`. This compiles with no cast.
- Fix: Call `Object.freeze(deps)` before `new Container(...)`. Still state in the README: "deps is shared and read-only after start". If you also want writes blocked during start, give each provider a frozen view. That is `[BREAKING]` only for code that relies on mutation.

### CL-3, Major

- Scope: `packages/di/README.md#L34`, `#L59-L60`, `#L280`, `#L285`
- Finding: The docs define a module more narrowly than the code behaves. The README says a module "is a registry made with `Registry.needs<N>()`" and shows the ritual `Registry.needs<{}>()`. Any plain `new Registry()` can be included. A reader cannot tell whether `needs<{}>` matters.
- Evidence: Probe: `new Registry().include(new Registry().value("x", 1))` runs and `get("x")` returns `1`.
- Fix: Write "Any registry can be `include`d. Use `Registry.needs<N>()` only when it reads keys from the host." Change `mailModule` to `new Registry().value(...)`. Optionally, if `needs<{}>` adds nothing, reject it at the type level or remove it from the examples.

### CL-4, Major

- Scope: `packages/di/README.md#L65-L84`
- Finding: Option 2 of "When a module needs `db` and the host calls it `primaryDb`, pick one" does not solve that problem. `withReplica` never includes `usersModule`, so the reader cannot see how the module gets its `db`. This is the only section I could not paraphrase.
- Evidence: L81-83 `const withReplica = new Registry().factory("replica", (_deps, { signal }) => replicaRegistry.start({ signal }));`. `usersModule` does not appear in it.
- Fix: Remove option 2 from this section. Move child containers into a separate "Recipe: child container" with a full example that consumes the child (`container.get("replica").get("db")`).

### CL-5, Major

- Scope: `packages/di/README.md#L86`, `#L159`, `#L239`, `#L243`, `#L293`, `#L72`, `#L295`
- Finding: Several terms are used with no definition or link, or point to a history the reader does not have:
  - `onInit`: "A class that used to connect or migrate in `onInit`" refers to an API this package does not have. It reads like a migration note.
  - "adopts nothing": competes with the defined owned/borrowed terms.
  - "A disposer or `name` getter that throws": `name` of what?
  - "An exported module annotation must state exactly what it needs": no example.
  - `useClass`-style: Angular/NestJS jargon with no link.
  - `Registry<N, P>`: the README never says that `N` is "needs" and `P` is "provides". Only JSDoc at `src/container.ts#L101-L104` does.
- Evidence: The quotes above.
- Fix:
  - Remove the `onInit` framing: "Async setup or migrations go in a `factory`."
  - Replace "adopts nothing" with "it stays borrowed".
  - Remove the `name`-getter sentence; it describes an internal edge case.
  - Show a 2-line example of a correct module annotation, for example `const m: Registry<{ db: Db }, { users: UserRepo }> = …`.
  - Define `N`/`P` where `Registry<{}, {…}>` first appears.
  - Write "no `override` with a class" instead of `useClass`.

### CL-6, Major

- Scope: `packages/di/README.md#L159`, `#L230-L243`; `packages/di/src/container.ts#L7-L8`
- Finding: The answer to "setup failed halfway" is spread across 4 places, and the table gets 2 things wrong:
  - The `own(x)` row says "yes, at once", which reads as "disposed immediately".
  - The `defer(fn)` row says only "fn runs at dispose". JSDoc says it also runs "when start fails".
- Evidence: L236 `| own(x) | yes, at once, even if the factory throws later |`; L235 `| defer(fn) | yes, fn runs at dispose |`.
- Fix: Add one "When start fails" subsection: what gets disposed (owned values, `own`, `defer`), what does not (`value`, `override`), the order, the error shape, and the exit code under `run`. Reword the cells: "yes, owned from that call on" and "yes, at dispose or on a failed start".

### CL-7, Nit

- Scope: `packages/di/README.md#L186`, `#L210`, `#L219`
- Finding: The lifecycle of `runMain` is one sentence of 7 steps. `run` is explained after `runMain` even though `runMain` is `run` plus `process`. "The code" means the exit code but never says so.
- Evidence: L186 "It registers signals, starts, calls `serve(container, signal)`, waits for a stop, calls the function `serve` returned ("stops serving"), disposes, then calls `process.exit(code)`." L219 "The code is 0 unless …".
- Fix: Turn the lifecycle into a numbered list. Introduce `run` first and describe `runMain` as "`run` plus signal handlers and `process.exit`". Write "exit code".

### CL-8, Nit

- Scope: `packages/di/README.md#L3-L7`
- Finding: Before the first example, the reader must get through competitor comparisons, the `compilerOptions.lib` setup and a note that `@elysian/di/main` needs no `@types/node`. That last note refers to a subpath not introduced until L184.
- Evidence: L7 "The types of `@elysian/di/main` need no `@types/node`."
- Fix: Keep L3 as the pitch. Move the `lib`/`AbortSignal` requirements under Install as "Requirements". Move the `/main` note into Running a process. Move "Why this library" below Hello.

### CL-9, Nit

- Scope: `packages/di/README.md#L119-L151`
- Finding: The Elysia recipe is the only full app example, yet it shows no shared resource (Q1). It also registers `config`, which nothing reads, and it never calls `start()`. The reader has to guess where the container comes from.
- Evidence: L137 `.value("config", config)` is unused. There is no `await createRegistry(...).start()` anywhere in the recipe.
- Fix: Add a `db` that is read by 2 repos or controllers, with a comment saying it is the same instance. Add `const container = await createRegistry({ port: 3000 }).start(); createApp(container).listen(...)`, or point to `runMain`.

### CL-10, Nit

- Scope: `packages/di/README.md#L274`, `#L273`; `packages/di/src/container.ts#L224-L227`
- Finding: The "When" cell for `aborted` covers only the case where a factory throws the abort. `aborted` also happens when the signal fires between keys, with no throw at all. The "When" cell for `buildFailed` says "threw anything else" but never says else than what.
- Evidence: `if (starting.signal.aborted) throw new ContainerError("aborted", key, …)` runs before the next provider builds.
- Fix: For `aborted`: "start's signal aborted, between keys or inside a factory". For `buildFailed`: "a constructor or factory threw something other than the abort".

### CL-11, Nit

- Scope: `packages/di/src/container.ts#L117`, `#L338-L346`; `packages/di/src/main.ts#L106`; `packages/di/src/index.ts#L2`
- Finding: JSDoc has 3 small problems:
  - On `class`, "after every key it reads" suggests the build order is sorted by dependencies. It is registration order.
  - `RunMainOptions.onError` has no JSDoc, while `RunOptions.onError` has one.
  - `Container` is exported as a value with an `@internal` constructor, so `new Container(...)` shows up in autocomplete.
- Evidence: `/** Builds \`new cls(deps)\` at start, after every key it reads; … */`. `export { Container, … }`.
- Fix: Change the `class` JSDoc to "Builds `new cls(deps)` at start, in registration order". Copy the `onError` JSDoc. Export `Container` as `type`, since users need `ContainerOf`, not the constructor `[BREAKING]`.

### CL-12, Nit

- Scope: `packages/di/README.md#L278-L289`
- Finding: Terms defines "Composition root" and never uses it. "Verb" is already defined inline at L223. The glossary sits at the end, after every term has already been used.
- Evidence: grep finds "Composition root" only at L289.
- Fix: Remove "Composition root", or use it in Running a process. Link each **bold** first use in the body to its entry in Terms.

## Top 3 improvements

1. Reorder the README: Hello, then How it works plus the Order rule, then Modules, then Tests, then Lifecycle and failure, then Running, then Recipes, then reference (CL-1, CL-6, CL-8). Raises CL-readme-structure from 6 to about 9 and CL-questions from 8 to about 10.
2. Fix the module story: "any registry can be included" and a rename section without the broken option 2 (CL-3, CL-4). Raises CL-paraphrase from 8 to about 9.
3. Remove or define the 7 undefined terms and the dead glossary entry, and document or freeze the shared `deps` object (CL-5, CL-2, CL-12). Takes CL-undefined-terms from 6 to about 10 and removes a hidden side effect.

## Keep

- Type errors written as fix sentences. Probe: `"provide name before g"`, `"provide db before this module"`, `"dbb was never provided"`.
- The Errors table with a **Fix** column per `reason`, and messages shaped like `buildFailed "db": migrate`.
- The one-sentence wiring rule under Hello (L30): "The property names of that object are the registry keys, and that is the only wiring".

Not checked: the Deno runtime claim, and whether `inject` excess-key typing matches what the README claims. Risk: CL-2 is a real runtime hole, not just a docs gap.
