## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                       | What would make it 10                                                                                                 |
| ------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| CL-paraphrase       | 9          | I could paraphrase every section. The one part that does not connect is "The plugin shape is a module factory" (README:161), where "factory" no longer means `.factory()`.                                                                                                                                                                                                      | Stop using "factory" for two different things (CL-1).                                                                 |
| CL-questions        | 9 (5/5)    | All five questions can be answered from the docs alone. I checked each answer with a probe under `/tmp` (deleted afterwards): Q1 `same db: true`, Q2 `fake`, Q3 `buildFailed "db": migrate buildFailed db [ "db disposed" ]`, Q4 `object`, Q5 `0 [ "serving", "cleanup", "db disposed" ]`. Q4 is the hard one: the most likely beginner mistake gets a raw TS2339 error (CL-2). | Make one way of declaring needs the default in Feature modules, and link the TS2339 fix from there.                   |
| CL-undefined-terms  | 7          | 3 undefined: "borrowed" (98, 155), "module factory / plugin shape" (161), "need-adding steps" (579). 1 forward reference without a link: "the keys you declare" (71) is only defined at 257. Defined in place and fine: deps object, needs, host, module, public shape, port, Startable, cleanup, exit code.                                                                    | Define "borrowed" in Ownership, rename "module factory", add a link from line 71 to 257, and reword line 579.         |
| CL-readme-structure | 6          | 589 lines, 5162 words, 17 `ts` blocks. Terms (66) comes after Quickstart (42), and Quickstart already uses module, `include` and `runMain`. Four "Advanced" subsections sit inside the learning path (102, 220, 257, 380). Contents has two navigation lines (21, 23).                                                                                                          | Put Terms before Hello, merge the two TOC lines, and move the Advanced subsections into one chapter after End to end. |

## Paraphrase

### What this proposes

`@elysian/di` is a typed DI library with no dependencies. You build an immutable `Registry` by chaining `value`, `class`, `factory` and `include`, and each call returns a new registry. `start()` builds each key in order and resolves a frozen container that holds one instance per key. The container disposes what it built (classes and factory results, plus anything passed to `defer` or `own`), newest first, through `await using`. A registry that reads keys nobody provides has "needs", and `tsc` refuses to start it until a host registry provides them. `override()` swaps in fakes for tests. `@elysian/di/main` adds `run` and `runMain`: start, call `serve(container, signal)`, wait for a stop, run the cleanup, dispose, and return an exit code of 0 or 1.

### How the existing system works, per this document

Without the library you wire things by hand with `AsyncDisposableStack`, and you get no test overrides, no checks on needs and no coded errors (README:9). Inside the library, a provider gets a shallow copy of the keys built before it, so it cannot see later keys (77). A failed start rolls back everything it built before it rejects with a `ContainerError` (`buildFailed`, `aborted` or `disposeFailed`), and that error carries `key`, `cause` and `disposeErrors` (533-565). Mistakes that only a cast or plain JavaScript can make throw a `TypeError` (566-575).

### The five questions, answered from the docs alone

1. **Share a db across routes**: provide it once with `.class("db", Db)`. Every reader gets the same instance for each `start()` (77). Hand the container to the controllers in `serve` (Recipe: Elysia, 463). Probe: `same db: true`.
2. **Swap the db in tests**: use `app.override("db", fake).start()`. The fake needs every public member, including data fields (290). To test one module, provide its needs with `.value` and then include it (265-281). Probe: `fake`. The fake needed the public field `id`, as the docs say.
3. **Setup fails halfway**: start rolls back newest first and then rejects with `buildFailed "db": <cause>`. Use `own(x)` for a resource opened before a later throw (99-100, 562). `run` resolves 1 in this case (333). Probe: the db was disposed and the code and key were correct.
4. **Split into feature modules**: a module is `new Registry()`. Include the shared modules once, first, then the features, and prefix keys by feature (106-155). Probe: compiles and runs.
5. **Shut down cleanly**: use `runMain(app, serve)`. On SIGTERM or SIGINT it runs `serve`'s returned cleanup, then disposes newest first, then exits. `stopTimeout` caps how long that takes, and a second signal exits 1 (319-345). Probe: order was `serving, cleanup, db disposed`, exit 0.

## Findings

### CL-1, Major

- **Scope**: README:161 "The plugin shape is a module factory that takes options", README:467 "the function that builds it", the heading "Advanced: the factory context" (102).
- **Finding**: "factory" means two things. It is the `.factory()` provider kind, and it is also a plain function that returns a `Registry` (`stripeModule(options)`, `createRegistry`). "Plugin" is used once and never defined. A new reader of line 161 will look for a `.factory()` call that returns a module.
- **Evidence**: README:161, 163-181 (`stripeModule` is `(options) => new Registry()...`, not a `.factory`).
- **Fix**: Reword line 161 as "To take options, export a function that returns a module: `stripeModule({ apiKey })`." Drop "plugin" and "module factory". Not breaking.

### CL-2, Major

- **Scope**: Feature modules (106-155) and "Advanced: declared needs" (257-259).
- **Finding**: The question "how do I split into modules" has the worst first-error experience in the library. An unannotated factory in a module that reads a host key fails with the raw `Property 'db' does not exist on type 'Readonly<{}>'`. It is the only common mistake whose error is not one of the library's fix sentences. Line 108 also shows three ways to declare a need (class reads it, annotated factory, `Registry<{...}>`) and does not say which one to use by default. Declared needs, which make unannotated factories work, are labelled Advanced and placed after Publishing.
- **Evidence**: probe `new Registry().factory("users", ({ db }) => db)` gave `TS2339: Property 'db' does not exist on type 'Readonly<{}>'`. README:141-146 lists the three styles with no recommendation, and README:259 says "Declaring is optional."
- **Fix**: In Feature modules, recommend `new Registry<{ db: Db }>()` for a module that reads host keys: it states the module's contract at the top and makes unannotated factories type-check. Move the 257-259 text there, show the other two styles as alternatives, and link the TS2339 line in Type errors (502) from there. Docs only.

### CL-3, Major

- **Scope**: README structure as a whole.
- **Finding**: The learning order and the reference order are mixed together. Quickstart (42) uses `include`, module, `factory` and `runMain` before Terms (66) defines them. "Advanced" material sits between beginner sections: the factory context sits between Ownership and Feature modules, child containers (220) sit inside Publishing, and declared needs (257) sit just before Tests. Contents gives two navigation lines, one by task (21) and one full TOC (23).
- **Evidence**: heading list at lines 1-587, 5162 words, 1983 words before Tests (261).
- **Fix**: Order the sections as Install, Terms, Hello, Quickstart, Feature modules, Tests, Running a process, End to end, Recipe, then one Advanced chapter (factory context, declared needs, isolating a vendor module, custom sources), then the reference sections (Type errors, API, Errors, Limits). Keep one Contents line.

### CL-4, Nit

- **Scope**: README:366-376 ("`runMain` and tests").
- **Finding**: Three paragraphs earlier (319), `stop` is the function `run` passes to a source. The test example then names an `AbortController` `stop` and calls `stop.abort()`. A new reader will try `stop.abort()` on the `(stop) => registry` argument.
- **Evidence**: README:368 `const stop = new AbortController();`, README:319 and 384-401 `stop(error)`.
- **Fix**: Rename it `const controller = new AbortController()`.

### CL-5, Nit

- **Scope**: README:98, 155.
- **Finding**: "Borrowed" works as a term ("a borrowed value stays borrowed"), but it is only implied by the table row "A borrowed object … `.value(key, x)` … never".
- **Evidence**: grep `borrow` in README returns only lines 98 and 155.
- **Fix**: Add one sentence to Ownership: "Borrowed: provided with `value` or `override`; the container never disposes it."

### CL-6, Nit

- **Scope**: `src/main.ts:4` `Startable`, `main.ts:9-12`, README:382 and 529.
- **Finding**: The README says "`source` is a `Startable`", and `Startable<C>` is exported. No signature uses it, though. `run` takes `RunSource`, which is built on the unexported `AnyStartable`. Hover and errors never mention `Startable`.
- **Evidence**: grep shows `Startable\b` declared only at main.ts:4. Probe `run({}, ...)` gave `Argument of type '{}' is not assignable to parameter of type 'RunSource'`.
- **Fix**: `[BREAKING]` Remove the `Startable` export and describe `source` in terms of `RunSource`. Migration: replace `Startable<C>` with `RunSource`, or with an inline `{ start(o: { signal?: AbortSignal }): Promise<C> }`. Alternative that does not break anything: build `RunSource` from `Startable<AsyncDisposable>` if the `this`-typed `start` still fits (guess, not probed).

### CL-7, Nit

- **Scope**: README:40 (Hello) compared with README:100 (Ownership).
- **Finding**: Hello says a class's "property names are the keys it reads". A new reader takes that to mean the class receives only those keys. At runtime it receives a copy of every earlier key (100, and container.ts buildKey `Object.assign(Object.create(null), built)`). The secrets consequence is stated only in Ownership and Type errors (509).
- **Evidence**: README:40, 100; src/container.ts, buildKey.
- **Fix**: Append to line 40: "(at runtime it gets every earlier key; wrap third-party classes in `factory()`)".

### CL-8, Nit

- **Scope**: Running a process (317-336) and the factory context (104).
- **Finding**: There are two signals. `FactoryContext.signal` never aborts after start, while `serve`'s signal aborts on a stop. If a factory starts a background poller, the answer to "how do I stop it at shutdown" (`defer(() => ac.abort())`) is only in the Advanced paragraph under Ownership, not in Running a process.
- **Evidence**: README:104, 319-336.
- **Fix**: Add one sentence to step 5 at line 333: "dispose runs every `defer`; to stop a factory's background task, see [the factory context](#advanced-the-factory-context)."

### CL-9, Nit

- **Scope**: README:579.
- **Finding**: "need-adding steps" is undefined. The reader cannot tell whether it counts every provider or only the ones that add needs.
- **Fix**: "the number of providers that add needs (classes and annotated factories that read unprovided keys)".

## Top 3 improvements

1. CL-2: make declared needs the default for modules and link the TS2339 fix. This fixes the one common path that ends in a raw TS error.
2. CL-3: put Terms first, gather all Advanced material into one chapter, and keep one TOC.
3. CL-1 and CL-4: stop reusing "factory" and `stop` for different things.

## Keep

- The Terms list, and the table in "Lifetime and key visibility" that maps where a key is provided to what happens.
- The Ownership table that maps what you have to which call to use.
- The Errors section: message format `code "key": cause`, the code/when/key/fix table, and the TypeError message table. Probe Q3 matched it exactly.
- The `run` outcome table with exit codes, and the numbered steps of `run`.
- Type errors written as sentences that name the fix (`db is read but never provided: ...`).
- End to end split into `app.ts`, `app.test.ts` and `main.ts`, and the honest comparison in "When to use".

I did not check: type-cost shapes, bundle or tree-shaking size, the Deno and Node runs, every README snippet compiling, or JSDoc on `diagnostics.ts` types beyond their doc lines. Risk: the CL-6 alternative of building `RunSource` from `Startable` is a guess, not probed.
