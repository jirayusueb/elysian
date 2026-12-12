## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | What would make it 10                                                                                                                                        |
| ------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CL-paraphrase       | 7          | Self-rated. I could rebuild the builder → start → graph → dispose model from the README alone. I needed source to understand four things: (a) what "deduplicated by identity" means (`README.md#L300` against `container.ts#L211-L212,L257-L263`); (b) that `g.call` only passes the deps object along and adds nothing at runtime beyond type checking (`container.ts#L345-L353`); (c) that each key holds one instance per started graph, which the README never says directly; (d) that a "module" is the same `Container` class with unmet needs. | Add a 5-line glossary and a one-sentence lifetime rule ("one instance per key per `start()`"), and spell out the dedupe rule.                                |
| CL-questions        | 4.5 / 5    | Q1 yes, Q2 yes, Q3 yes (but the answer sits under "Without runMain", `#L107-L109`), Q4 partly (the README does not say how a feature module adds routes), Q5 yes (the answer is spread over 5 sections).                                                                                                                                                                                                                                                                                                                                              | Put lifetime, failure, and shutdown each under its own heading. Show one feature that has both a module and a controller.                                    |
| CL-undefined-terms  | 13         | deps object (implicit), key, builder vs `Container` vs module, provider, managed, composition root, port, `forRoot`, controller, guard / `"plugin"`-scoped hook, `locked`, deduplicated, tsc 7. TC39 explicit resource management is assumed, never named or linked.                                                                                                                                                                                                                                                                                  | Define each term inline or in a Terms block, and link TC39 explicit resource management, `AbortSignal`, and Elysia.                                          |
| CL-readme-structure | 5          | 367 lines, 2303 words, 13 headings. Quick start begins at L9 (good), but it is a 55-line Elysia app followed by an exit-code paragraph. The core semantics come late: start and rollback at L107, Rules at L294 (80% of the file). No install section, no API index, and "why this" comes last (L363).                                                                                                                                                                                                                                                | Order: install, a 10-line framework-free hello, how it works (lifecycle and rules), API table, then modules, tests, Elysia, runMain, errors, and comparison. |

## Paraphrase

**What it is.** A small container for wiring the objects in an app. It uses no decorators and no `reflect-metadata`. You register named keys one at a time on an immutable builder (`Container`), and each call returns a new builder whose type includes the new key. There are three ways to register a key:

- `.value` stores a plain value that is never managed.
- `.class` takes a class whose constructor receives a single object with all earlier keys.
- `.factory` takes a function, sync or async.

`await builder.start({ signal })` builds every key in registration order and calls each instance's `onInit(signal)` before the next key is built. It returns a `Graph`, which has `get(key)`, `call(fn)` (passes all deps to a function, used to build Elysia plugins), and `dispose()` (runs disposers in reverse build order). A "module" is a builder created with `Container.needs<Deps>()`, which declares keys it expects from the outside, and you add it with `.use()`. Tests replace a key with `.override(key, fake)`. `runMain` from `@elysian/di/main` runs a whole process: it handles signals, starts the graph, serves, tears down, disposes, and calls `process.exit`.

**Who it is for.** TypeScript backend developers, mostly on Elysia, who want type-checked wiring with no codegen step. Developers coming from NestJS are a clear secondary audience.

**Mental model.** builder (immutable, typed by the keys so far) → `start()` (ordered build, `onInit`, abortable, rolls back on failure) → `Graph` (frozen; every key holds one instance) → `dispose()` (reverse order, idempotent, collects errors).

**The 5 most important rules (my reading)**

1. Registration order is dependency order. A provider can only read keys registered before it, and the types enforce this.
2. Keys are global and unique string literals. Registering a key twice is a type error. To replace a key, use `override()`, which stores a plain value that is never initialized or disposed.
3. Lifecycle is detected by method name. An object with an `onInit(signal)` method gets it called during start. An object with `[Symbol.asyncDispose]` or `[Symbol.dispose]` (or a factory with a `dispose` option) is disposed in reverse order. Values registered with `.value` and overrides are never managed.
4. If start fails or is aborted, everything built so far is disposed, including the instance whose `onInit` threw. Disposers must therefore handle an instance that was never fully initialized.
5. There are no scopes: no request, transient, or lazy lifetimes. Request data goes through Elysia `.derive()` and method arguments.

### Reader questions (docs only)

| #   | Question                   | Answered? | Where / gap                                                                                                                                                                                                                                |
| --- | -------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Share a db across routes   | Yes       | `.class("db", Database)`, then `g.call(({ db }) => …)`. The README never states the "one instance per graph" rule; I inferred it from `#L109` and `#L367`.                                                                                 |
| 2   | Swap the db in tests       | Yes       | `#L213-L246`: `override()` before `start()`, or construct directly with fakes. The README does not say how to replace a key with a fake that needs its own lifecycle (by my reading the answer is "you can't": `useClass` is unsupported). |
| 3   | Init fails halfway         | Yes       | `#L107-L108`: reverse rollback, then rejection, possibly with an `AggregateError`. The paragraph sits under the "Without runMain" heading, where few readers will look.                                                                    |
| 4   | Split into feature modules | Partly    | `#L134-L187` covers the DI side. It does not show how a module adds its routes or controllers, and "keep module files in the composition root" (`#L136`) seems to argue against feature folders.                                           |
| 5   | Shut down cleanly          | Yes       | Spread across `#L66`, `#L70-L105`, `#L198-L209`, `#L302-L303`, and `#L306-L347`.                                                                                                                                                           |

## Findings

### CL-1, Major

- Scope: `README.md#L107-L109`, `README.md#L294-L304`
- Finding: The central contract (build order, `onInit` timing, rollback, immutability) is a bold paragraph inside the "Without runMain" subsection, and the Rules section comes at 80% of the file. A reader who skips the `runMain`-alternative section never learns how `start` behaves.
- Evidence: `### Without runMain` (L70), then `**Start** builds each key in registration order…` (L107) and `The builder is immutable…` (L109).
- Fix: Add a `## How it works` section right after a short quick start. It should hold the start, rollback, and dispose paragraph, the 5 rules, and an API table: `value`, `class`, `factory`, `use`, `override`, `start`, `needs`, `get`, `call`, `dispose`.

### CL-2, Major

- Scope: `README.md#L9-L66`
- Finding: The "Quick start" is not quick. In 55 lines it introduces DI, `onInit`, `Symbol.asyncDispose`, `#private` fields, `GraphOf<ReturnType<typeof …>>`, Elysia plugins, `g.call`, and `runMain` with a teardown callback. It then follows with a paragraph of exit-code rules. No minimal hello-world exists.
- Evidence: L66: "A signal during startup rolls back and exits 0 … A second signal exits 1 at once … `runMain` always ends with `process.exit()`."
- Fix: Open with about 10 lines that use no framework, for example:
  ```ts
  const g = await new Container()
    .value("url", "db://x")
    .class("db", Database)
    .start();
  g.get("db");
  await g.dispose();
  ```
  Move the Elysia and `runMain` app to a later `## With Elysia` / `## Running a process` section, and the exit-code paragraph into `runMain`'s own section.

### CL-3, Major

- Scope: `README.md#L5`, `README.md#L136`, `src/container.ts#L62-L71`
- Finding: One class has three names (`Container`, "builder", "module"). The thing most DI libraries call the container, the object you resolve from, is named `Graph` here. A reader arriving from awilix or tsyringe will try `container.get()`, and that method does not exist.
- Evidence: "You provide keys on an immutable `Container` builder" (L5); "A module is a `Container.needs<N>()` chain" (L136); JSDoc: "Immutable builder of a typed graph… `N` are the keys a module needs".
- Fix: At minimum, add a Terms block: builder = `Container`, module = builder with needs, graph = started container. [BREAKING] Better: give each role a distinct name. Sketch:
  ```ts
  const app = registry().class("db", Database);          // was new Container()
  const todos = module<{ db: Database }>().class(...);    // was Container.needs<>()
  const c = await app.use(todos).start();                 // Graph stays, or rename to Container
  ```

### CL-4, Major

- Scope: `README.md#L18-L21`, `README.md#L46-L47`, `src/container.ts#L12-L16`
- Finding: The lifecycle protocol is never stated as a contract. The fact that a method named `onInit` is detected and called, and the order in which disposers are chosen, first appear as code comments. "Managed" is never defined. TC39 explicit resource management (`Symbol.asyncDispose`, `await using`) is assumed and never named or linked.
- Evidence: `async onInit(_signal: AbortSignal) {} // open the connection` (L19); `.class("db", Database) // onInit / dispose managed` (L46). `Lifecycle` is not exported.
- Fix: Add a `## Lifecycle` section with the interface (`onInit?(signal)`, `[Symbol.asyncDispose]?()`, `[Symbol.dispose]?()`), one table showing which registration kinds are managed (value: no, class: yes, factory: yes, override: no), and a link to the explicit resource management proposal or the MDN `using` page. Consider exporting the type.

### CL-5, Major

- Scope: `README.md#L300`, `src/container.ts#L211-L212,L257-L263`
- Finding: "Only objects and functions are deduplicated by identity" does not say what gets deduplicated. From the source, the rule is: a factory that returns an object already in the graph does not get a second `onInit` or a second disposer. A reader cannot work this out from the README.
- Evidence: README L300 is the only mention. The source comment says "a provider returning one it was given adopts no lifecycle".
- Fix: Replace L300 with: "A factory that returns an object already in the graph (`({ db }) => db`) is an alias: it gets no second `onInit` or disposer. Primitive results are never treated as aliases."

### CL-6, Major

- Scope: `README.md#L136`, `#L179`, `#L187`, `#L288`, `src/container.ts#L345`
- Finding: Several project- or pattern-specific terms are used without definition, and two conflict with nearby text. "Port" (hexagonal architecture) appears a few lines after `config.port` meant a network port. "Composition root" appears in the section that is supposed to encourage feature modules. NestJS jargon is used before the NestJS section.
- Evidence: "Keep module files in the composition root" (L136); "`(d): Logger => new ConsoleLogger(d)) // typed as its port`" (L179); "`forRoot(options)` is a function returning a module" (L136); "inside a `g.call` controller; the guard's hook must be `"plugin"`-scoped" (L288); "tsc 7 checks 1000 keys…" (L187); JSDoc "for controllers" (container.ts L345).
- Fix: Replace "port" with "typed as the `Logger` interface". Define "composition root" as "the file that calls `start()`" or drop it. Rename `forRoot` to `todosModule(options)` (a module factory). Explain "controller" as "a function `deps => Elysia plugin`". Write "TypeScript 7 (native tsc)". Move the guard row into the Elysia section, with an example.

### CL-7, Major

- Scope: `README.md#L3`, `#L9-L64`, `#L248-L278`, `#L280-L292`
- Finding: The intro sells a runtime-neutral library ("Bun, Node and Deno (edge and browser bundles load too)") and never mentions Elysia. Yet the first and largest example requires Elysia, which is never introduced or linked, and `g.call`'s whole purpose is explained in Elysia terms. Readers who don't use Elysia hit a wall in the first example. Elysia readers are never told this is the intended pairing.
- Evidence: L3 contains no "Elysia". L14 has `import { Elysia, t } from "elysia";`.
- Fix: Decide the audience in the first line, e.g. "Typed DI for TypeScript apps, with first-class Elysia wiring". Keep the core examples framework-free and collect the Elysia material (controllers, request scope, guards) in one `## Elysia` section with a link to Elysia.

### CL-8, Major

- Scope: `README.md#L1-L8`, `#L363-L367`
- Finding: There is no install section, and the reasons to pick this library over alternatives come last, in three bullets. The `lib` / `@types` requirement (L7) appears before any code, while the "why" appears after 360 lines.
- Evidence: No match for `install|bun add|npm i` in the README. "## Compared to iti / typed-inject / awilix" is at L363.
- Fix: After L3, add `bun add @elysian/di` and a 3-line "Why": compile-time missing-dependency errors, ordered abortable lifecycle with rollback, no decorators or codegen. Then the `lib` note.

### CL-9, Nit

- Scope: `README.md#L189-L211`
- Finding: "Smaller graphs" covers four unrelated topics: no partial start, borrowing across graphs, `await using` on Node 22 versus 24, and how to import `Graph` / `GraphOf`. The disposal example under it is about scoping, not graph size.
- Evidence: L198 is `` `await using g = await builder.start()` disposes on scope exit `` inside "Smaller graphs"; L211 covers `GraphOf`.
- Fix: Move `await using` and try/finally to a "Shutdown" section and `GraphOf` to the API table. Keep only partial start and borrowing under "Multiple graphs".

### CL-10, Nit

- Scope: `src/errors.ts#L1-L30`, `src/container.ts#L383-L386`
- Finding: The error names don't match what they report. `reason: "locked"` prints "graph disposed". The `construct` reason covers factories, and the message calls them "provider", a term the README never defines. `ResolutionError` also covers dispose and use-after-dispose, which are not resolution failures.
- Evidence: `throw new ResolutionError("locked", [], "graph disposed")`; `` `${what} threw` `` with `what = "provider"`.
- Fix: [BREAKING] Rename `locked` to `disposed`, `construct` to `build`, and `ResolutionError` to `ContainerError`, or define "resolution" and "provider" in the README.

### CL-11, Nit

- Scope: `src/container.ts#L48-L50`
- Finding: The compile-time duplicate-key message points app code toward `override()`, a test API. The runtime message for the same mistake gives better advice ("prefix keys by feature").
- Evidence: `` `${K} is already provided: use override()` `` versus L180-181 `"…prefix keys by feature, or use override() in tests"`.
- Fix: `` `${K} is already provided: use another key, or override() to replace it in tests` ``.

### CL-12, Nit

- Scope: `src/container.ts#L66-L71`, `#L333`
- Finding: Single-letter generics stand for the same concept under different letters: `Container<N, Q>` versus `Graph<P>`. A reader hovering over a type in the editor has to decode them.
- Evidence: `in out N extends object = {}, in out Q extends object = {}` and `export class Graph<out P extends object>`.
- Fix: Use `Container<Needs, Provides>` and `Graph<Provides>`. This is type-only and does not change runtime.

## Top 3 improvements

1. Restructure the README: install → 10-line framework-free hello → "How it works" (lifecycle, rules, API table) → topics. Expected: CL-readme-structure 5→8 and CL-questions to 5/5.
2. Add a Terms block and a Lifecycle contract section, and fix the dedupe sentence and the "port", "composition root", and "controller" jargon. Expected: CL-undefined-terms 13→≤3 and CL-paraphrase 7→9.
3. Give builder, module, and started graph distinct names, and align the error reason names ([BREAKING]). Expected: newcomers' "where is `container.get`" confusion goes away, and error messages read in plain words.

## Keep

- The `Rules` and `Errors` reason table: specific, testable statements, each with the message text quoted (`README.md#L294-L361`).
- Compile-time errors written as readable sentences (`provide db before this module, with the type it needs`, `a module cannot start: apply it with use()`).
- The "Coming from NestJS" mapping table, which gives one audience a fast way in.

I did not check whether the README examples compile or whether the error messages appear exactly as quoted at runtime; I read only the README and source. The scores are one reader's judgement, not measurements.
