## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                               | What would make it 10                                                                                                                             |
| ------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| CL-paraphrase       | 9          | I could paraphrase every section. One sentence does not connect to anything around it (CL-4).                                                                                                                                                                                                                           | Remove or explain the line "a function typed `(deps: { db: Db })` also accepts the container".                                                    |
| CL-questions        | 9          | **5/5** answered from the docs alone. Q2 and Q4 each have a trap the docs do not mention (CL-1, CL-2). I checked the answers with probes: same instance across routes `same db: true`; rollback `buildFailed "b": boom`, earlier key disposed.                                                                          | Document the `.value` fake rule and fix the union-include sentence.                                                                               |
| CL-undefined-terms  | 7          | **4** terms: _host_ / _host registry_, _declared need_ (first used at README:88, defined at :115), the _`stop` key_ convention, _the run_.                                                                                                                                                                              | Add "Host" and "Declare" to Terms, say `stop` is an ordinary key name, and define "run".                                                          |
| CL-readme-structure | 6          | 502 lines, 4352 words, 18 sections. Contents leaves out "When to use", "Publishing a module" and "Contributing". The first paragraph of Feature modules is one 695-character line holding 4 separate ideas. All 14 `ts` snippets type-check: 13 directly, and the Elysia one after I linked the example's node_modules. | Complete the Contents, move "When to use" above Install, split the dense paragraphs, and put the plain override example before the interface tip. |

## Paraphrase

### What this proposes

`@elysian/di` is a typed dependency-injection container with no decorators, codegen or runtime dependencies. You add keyed providers to an immutable `Registry` with `value` (a ready object you keep ownership of), `class` (`new Cls(deps)`) or `factory` (a function that may be async). `start()` builds them in order and returns a frozen container. That container disposes the things it built in reverse order when you call `await using` or `[Symbol.asyncDispose]()`. Any key a provider reads but the registry does not provide becomes a compile-time "need", so a registry can be a "module" that a host registry `include`s after providing those keys. `override` swaps a key for a fake in tests. `@elysian/di/main` adds `run` and `runMain`: start the registry, call `serve`, wait for a stop (an AbortSignal, `stop(error)`, or OS signals), run serve's cleanup, dispose the container, and return or exit with 0 or 1.

### How the existing system works, per this document

There is exactly one instance per key per `start()`. A provider sees a copy of the keys built before it and never a later key. Needs are checked only by `tsc`: at runtime a missing need is just `undefined`. If start fails, it disposes everything already built (including `own`ed and `defer`red values) and rejects with a `ContainerError` whose code is `buildFailed` or `aborted`. If dispose fails, every disposer still runs and the call rejects with `disposeFailed`, listing any further failures in `disposeErrors`.

## Findings

### CL-1, Major

- **Scope:** Tests, "To test one module alone, provide its needs with `.value`" (README ~186-204).
- **Finding:** The two documented ways to fake a dependency follow different shape rules, and the docs mention only one. `override` accepts the "public shape", so `#private` fields can be left out. A `.value` fake placed before `include` must match the need's full type. If the real class has a `#private` field, a reader who follows the module-test recipe gets an error that does not say what to do.
- **Evidence:** In a probe with `class Db { #url = "x"; query = () => this.#url }`, the call `new Registry().value("db", { query: () => "fake" }).include(todosModule)` fails with `TS2345 ... not assignable to parameter of type '"db has the wrong type for this module"'`. The README's example Db has no private field, which hides the problem.
- **Fix:** Add one line to the module-test recipe: "a `.value` fake must match the need's full type; type the need as an interface or `Pick<Db, ...>`, or use `override`". The alternative is to make `include` compare needs against `PublicShape`. That is not breaking, but it would need a type-cost check.

### CL-2, Major

- **Scope:** Feature modules: "`include(cond ? a : b)` needs what both modules need and provides what either provides", plus the `redisModule` / `memoryModule` example.
- **Finding:** "Provides what either provides" reads as if both keys become available. In fact the container type is a union, so `c.cache` does not compile until you narrow it. The example also gives the two modules different keys (`cache` and `cacheStats`). That is the opposite of the usual pattern, where you choose between two implementations of the same key. A reader cannot tell from the example what to do next.
- **Evidence:** `ContainerOf<typeof chosen>` is `Container<{ readonly cache: string } | { readonly cacheStats: number }>` (probe, TS2322 output).
- **Fix:** Rewrite the example so both modules provide the same key, e.g. `cache: Cache`, which is the case that gives a usable type. Then add: "different keys give a union container: narrow with `"k" in c`".

### CL-3, Major

- **Scope:** README structure as a whole.
- **Finding:**
  - "When to use" sits after Quickstart, so the reader decides whether to use the library after installing it.
  - The Contents list omits "When to use", "Publishing a module" and "Contributing".
  - The first paragraph of Feature modules is a single 695-character line covering shared vs feature modules, need inference, include order and union include.
  - In Tests, the advanced interface tip (`DbPort`) comes before the basic override example (`Database`).
  - Running step 3 defines `stop` in the middle of a numbered step.
  - Step 4 spends three sentences on a disposable-ownership edge case.
- **Evidence:** Section list from `grep '^## '`: Install at line 7, When to use at line 61. Paragraph length measured with awk (695). README:213-237 shows the two override blocks in that order.
- **Fix:** Order the sections as Why/When, Install, Hello, Quickstart, Terms. Generate the Contents from the headings. Split Feature modules into "Shared vs feature modules", "How needs are inferred" and "Choosing a module at runtime". Move the `stop` definition to the paragraph after the list and the step-4 caveat to Ownership.

### CL-4, Nit

- **Scope:** Lifetime and key visibility, README:80.
- **Finding:** The sentence "...so it cannot see later keys or change what others see; a function typed `(deps: { db: Db })` also accepts the container" ends with a clause that connects to nothing before or after it. Why would I pass the container to a function? The Elysia recipe (`todosController(container)`) is the only place that explains it.
- **Evidence:** I could not paraphrase that clause until I reached README:379.
- **Fix:** Move the clause into the Elysia recipe as "the container satisfies any deps object type, so pass it to controllers directly", or delete it.

### CL-5, Nit

- **Scope:** Undefined terms: _host_ (Terms defines Module "added to a host registry" but never defines host), _declared_ (first used at README:88 in an error message, defined at :115), _`stop` key_ (README:147 says a module "declares `stop`" as if the name were reserved; the example shows it is just a key the host provides), _the run_ (used throughout Running and never defined).
- **Finding:** A first-time reader has to guess whether `stop` is special and what "declared" means at the point where each word first appears.
- **Evidence:** The line references above.
- **Fix:** Add three entries to Terms: Host ("the registry that includes a module and provides its needs"), Declare ("`new Registry<{ db: Db }>()`"), Run ("one `run()` call, from start to its exit code"). In Running, say `stop` is an ordinary key name.

### CL-6, Nit

- **Scope:** Quickstart.
- **Finding:** The script prints and then never exits by itself. The comment does mention SIGTERM and SIGINT, but a newcomer running it will think it hung.
- **Evidence:** `timeout 3 bun quickstart.ts` printed `hello at ...` and then hit the timeout: `exit=124 after 3s`.
- **Fix:** Add `// press Ctrl-C to stop` or point to the Hello block for one-shot scripts.

### CL-7, Nit

- **Scope:** JSDoc in `src/container.ts`.
- **Finding:**
  - `FactoryContext.signal` (container.ts:5) says "Aborts while `start()` runs only" and leaves out that it also aborts when another key fails. The README states this (Ownership), so hover text is less informative than the docs.
  - The `Registry` constructor's doc `/** @internal Use new Registry(). */` (container.ts:285) sits on the very constructor it tells you to call, and its parameter type `Provider` is not exported.
- **Evidence:** container.ts:5 and :285-286.
- **Fix:** For `signal`: "Aborts when start is stopped or any key fails; never after start resolves." For the constructor: mark only the parameter as internal ("`providers`: internal; call `new Registry()` with no argument").

## Top 3 improvements

1. CL-1: document that a `.value` fake must match the need's full type (or relax it to the public shape). Readers who follow the module-test recipe with a real class hit this.
2. CL-2: rewrite the union-include example so both modules provide the same key, and say what different keys produce.
3. CL-3: reorder the README (When to use first, full Contents) and break up the Feature modules and Running paragraphs.

## Keep

- The Terms glossary, the Ownership table ("You have / Use / Disposed by") and the exit-code table. These answered Q3 and Q5 without any guessing.
- The Type errors section that quotes each tsc sentence together with its fix.
- Snippets you can run as written: all 14 type-check, and the ones I ran print the outputs the README shows (`hello world`, `1`, `0`, `["fake"]`).
- The Errors section's message format, `buildFailed "db": migrate`, and the rule that a thrown non-Error value is kept in `cause` and never put into the message.

Not checked: type-cost shapes (not part of this assignment), the Node/Deno smoke tests, the `dist` d.ts output, and behavior under a second OS signal. The Elysia snippet type-checked only after I linked `examples/clean-architecture/node_modules`. The scratch dir `/tmp/di-review11-ZeroContextReader11` is deleted.
