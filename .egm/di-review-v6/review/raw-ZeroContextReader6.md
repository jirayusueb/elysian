## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                       | What would make it 10                                                                   |
| ------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| CL-paraphrase       | 8          | I could paraphrase every section. Two places stop it from fitting together: the rule for which keys a class can see (CL-2), and what counts as a "module" (CL-3).                                                                                                                               | State each rule once, and make every statement match the code.                          |
| CL-questions        | 8 (5/5)    | All five questions can be answered from the docs. Two answers take inference: Q1 (is there one shared instance?) and Q2 (the fake must also copy public data fields).                                                                                                                           | Say the lifetime in plain words. Add a self-contained unit-test example.                |
| CL-undefined-terms  | 7          | **7** gaps. Only 1 term is never defined anywhere: "keeps the key's position" (L110). The other 6 are used before their definition or outside their section: `own` (L42), `serve` (L43), module/host/override (L32), `stop` (L159), `CreateTodo`/`fakeTodos`/`Repo` (L108), "needs" (L41).      | Define each term before or where it is first used. Take behavior out of the Terms list. |
| CL-readme-structure | 6          | 301 lines with 13 sections. The order works: Hello → concepts → guides → reference. But the same rules repeat: the signal rule appears 3×, the `own` explanation 3×, the visibility rule 3×. L30 packs 6 rules into one paragraph, and L159 runs a 6-step lifecycle through one sentence chain. | One home per rule. A numbered lifecycle for `run`. Put "Why not" after the concepts.    |

## Paraphrase

### What this proposes

`@elysian/di` is a dependency-injection library with no decorators. You add providers to an immutable `Registry`, one string key at a time: `.value` (borrowed), `.class` (built as `new Cls(deps)`, owned) and `.factory` (may be async, gets `{signal, defer, own}`, owned). `start()` builds the keys in registration order and returns a frozen object, the container, with one property per key. Disposing it disposes owned values newest-first, and the container is itself the deps object that handlers take. Registries can be composed with `include` (modules declare `needs` through `Registry.module<N>()`), and a key can be swapped for a fake with `override` in tests. A separate subpath, `@elysian/di/main`, adds a process lifecycle: `run` and `runMain` do start → serve → wait for stop → stopServing → dispose, and return an exit code.

### How the existing system works, per this document

Type checking alone makes sure every provider reads only keys registered before it. At runtime they all share one deps object that fills up as start proceeds. If any provider fails during start, start disposes everything built so far and rejects with a `ContainerError`. The error carries `code`, `key`, `cause` and `disposeErrors`. Each key gets one value per start, and starting twice gives two independent containers. There are no scopes, transient or lazy providers, or cycles.

## Five questions (from the docs alone)

| #   | Question                   | Answered?          | Where / friction                                                                                                                                                                                               |
| --- | -------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Share a db across routes   | Yes, by inference  | The Elysia recipe at L220 says "`db` is a shared resource every controller reads", and Limits at L297 says "no transient". No line says "each key is built once and every reader gets the same object" (CL-1). |
| Q2  | Swap db in tests           | Yes                | `override` (L110–L138) and the compile-time error messages are clear. Friction: the unit-test line L108 uses undefined names, and the fake must copy public data fields (`log: []`).                           |
| Q3  | Setup fails halfway        | Yes                | L140–L155: rollback, `own`, `aborted` vs `buildFailed`, `disposeErrors`. The best-covered topic.                                                                                                               |
| Q4  | Split into feature modules | Yes, with friction | L64–L104 covers the diamond rule and the alias. L104 makes a false claim (CL-3).                                                                                                                               |
| Q5  | Shut down cleanly          | Yes                | `await using` (L30), `run`/`runMain` (L157–L191) and the `stopTimeout` table. L159 is dense (CL-5).                                                                                                            |

## Findings

### CL-1, Major

- **Scope**: "How it works" item 3 (README.md#L49), plus L220 and L297.
- **Finding**: The README never says the lifetime in positive words, even though it is the first thing anyone asks of a DI library. The heading "One instance per `start()`" can be misread as "one container per start". The body only talks about two separate containers and the shared deps object.
- **Evidence**: L49: "**One instance per `start()`.** Start the same registry twice and you get two separate containers." The singleton behavior has to be pieced together from L220 ("shared resource every controller reads") and L297 ("No … transient").
- **Fix**: Change the first sentence of item 3 to: "Each key is built once per start; every provider and handler that reads `db` gets that same object. Starting again builds a new set."

### CL-2, Major

- **Scope**: README.md#L30, #L49, #L301.
- **Finding**: The README says three different things about which keys a class can see. L30 says, without qualification, that a class sees only earlier keys. L49 and L301 then say that at runtime it also sees later keys. A new reader takes L30 at its word and learns otherwise only at the end.
- **Evidence**: L30: "a class sees only the keys registered before it". L49: "A class that keeps it and reads a key after start also sees keys registered after it: only the types isolate." L301 repeats L49.
- **Fix**: State the rule once, under How it works #2: "The types let a provider read only earlier keys; at runtime the shared deps object fills up as start proceeds." At L30 say "a class can _read_ only earlier keys". Delete L301. If a runtime guarantee is wanted instead, that is `[BREAKING]` (behavior only): give each provider its own frozen snapshot of the earlier keys.

### CL-3, Major

- **Scope**: README.md#L41, #L66, #L104; container.ts#L97-L100.
- **Finding**: The definition of "module" does not hold together, and "A module cannot `start()`" is false for a module with no needs. `Registry.module()` with no type argument is the same as `new Registry()`, so a reader cannot tell what makes something a module.
- **Evidence**: L104: "A module cannot `start()`". Probe `/tmp/di-review6-ZeroContextReader6/probe.ts`: `await Registry.module().class("db", Database).start()` type-checks with no error. Only the module that declares needs fails (TS2684). L41 defines a module as "a registry that declares needs", yet the `sharedModule` example at L77 declares none.
- **Fix**: Rewrite as: "A module is any registry you `include`. A registry that declares needs cannot `start()`." As an optional `[BREAKING]` change, rename `Registry.module<N>()` to a name that says what it does, such as `Registry.needs<N>()`, and drop the zero-argument use from the docs.

### CL-4, Major

- **Scope**: "Why not" (README.md#L32) and Terms (L34–L43).
- **Finding**: Both sections use concepts before they are defined. "Why not" appears before Terms and relies on module, host and override. Terms names `own` and `serve` before either is introduced. "Signals" is three behavior rules, not a term.
- **Evidence**: L32: "a type error when a module needs a key its host lacks". "host" is first defined at L66. L42: "(`class`, `factory`, `own`)". `own` is explained at L57–L60. L43: "the `signal` passed to `serve` aborts on stop". `serve` first appears at L159.
- **Fix**: Move "Why not" after How it works, or to the end. Remove "Signals" from Terms; its three rules already appear at L62, L148 and L161. In Owned/borrowed, refer to `own` as "see How it works".

### CL-5, Major

- **Scope**: Running a process (README.md#L159-L161).
- **Finding**: One paragraph carries a 6-step lifecycle plus 4 exit-code rules. It uses `stop` before L161 explains where `stop` comes from, and introduces `StopServing` inline.
- **Evidence**: L159: "starts the source, calls `serve(container, signal)`, waits until `options.signal` aborts or something calls `stop(error)`, calls the `StopServing` function `serve` returned …, then disposes. … 1 if start, `serve`, that function or a disposer failed, or `stop` got an error. A stop during start resolves 0 for `stop()` or the signal, and 1 for `stop(error)`."
- **Fix**: Introduce `source`/`stop` first. Then give a numbered lifecycle: 1 start, 2 serve, 3 wait, 4 stopServing, 5 dispose. Then a 2-row exit-code table: 0 for a clean stop or a signal; 1 for any failure or `stop(error)`.

### CL-6, Nit

- **Scope**: Hello follow-up paragraph (README.md#L30).
- **Finding**: One paragraph holds 6 separate rules: ordering, deps keys, no positional constructor arguments, `await using`, manual dispose, and container-as-deps. This is a lot for a first read.
- **Evidence**: L30 is one 95-word paragraph.
- **Fix**: Keep two sentences: the deps-object convention and `await using`. The ordering rule already lives in How it works #2. Move container-as-deps to the recipes, where it is used.

### CL-7, Nit

- **Scope**: README.md#L55-L62, #L144-L150, #L43; container.ts#L5.
- **Finding**: The same rule is stated in several places, and that is already producing contradictions (CL-2). `own` is explained 3×: the table, the "Rule:" line and the first bullet of "When start fails". Signal-only-during-start appears 3×. In the disposal table, "Use: nothing" reads like a missing cell.
- **Evidence**: L60: "Rule: returning a resource from a factory is enough, unless …". L144: "`own(x)` hands `x` to the container at once …" sits under the start-failure heading. L55: "| nothing |".
- **Fix**: Keep the table, changing "nothing" to "just return it". Move the L144 code sample next to the table and delete the bullet.

### CL-8, Nit

- **Scope**: Tests (README.md#L108-L110).
- **Finding**: The unit-test advice uses names that the section never defines (`CreateTodo` first appears in the Elysia recipe, about 120 lines later). "keeps the key's position" is never defined; it means the key's slot in build order.
- **Evidence**: L108: "`new CreateTodo({ todos: fakeTodos })`… `Pick<Repo, \"method\">`". L110: "keeps the key's position".
- **Fix**: Add a 4-line self-contained unit-test snippet. Change the L110 wording to "is built at the same point in the order as the key it replaces".

### CL-9, Nit

- **Scope**: JSDoc in container.ts#L16, main.ts#L29, main.ts#L107.
- **Finding**: The JSDoc and the README disagree. `Container` is called "A started registry", but it has none of the registry methods; the README calls it "the started, frozen deps object" (L39). The `run` JSDoc says "Starts the registry", but the source can be any `Startable` or a function. `RunMainOptions.onError` has no JSDoc, while `RunOptions.onError` (main.ts#L24) does.
- **Evidence**: container.ts#L16: "/** A started registry: every key as a read-only property …". main.ts#L29: " * Starts the registry, calls `serve` …".
- **Fix**: Change container.ts#L16 to "What `start()` resolves: …" and main.ts#L29 to "Starts `source`". Copy the `onError` doc to main.ts#L107.

### CL-10, Nit

- **Scope**: README.md#L5.
- **Finding**: The second line of the intro is a contributor detail (the monorepo `bun run --filter` command). It ties a neutral user-facing README to this repository's build tooling.
- **Evidence**: L5: "Deno is verified by `bun run --filter @elysian/di test:deno` (runs `test/node-smoke.mjs` under Deno)."
- **Fix**: Remove it, or move it to a contributing note. L3 already lists Deno.

### CL-11, Nit

- **Scope**: Errors table (README.md#L284-L286).
- **Finding**: "(only via a cast or plain JavaScript)" reads like a hidden runtime condition. It actually means that TypeScript already rejects this at compile time.
- **Evidence**: "A key provided twice. Thrown by the registry call (only via a cast or plain JavaScript)."
- **Fix**: Change it to "A type error in TypeScript; thrown at runtime only for casts or plain JS."

### CL-12, Nit

- **Scope**: The error you get from starting a module that declares needs (container.ts#L175-L183).
- **Finding**: The fix message is there, but it is buried inside TS2684 together with 4 lines of variance noise. A new user may stop reading before they reach it.
- **Evidence**: Probe output: "The 'this' context of type 'Registry<{ db: Database; }, …>' is not assignable to method's 'this' of type 'Registry<{}, …> & \"a module cannot start: include() it in a Registry\"'. Type … The types returned by 'value(...)' are incompatible … Property 'db' is missing …"
- **Fix**: At L104, show the user what tsc prints ("look for `a module cannot start`"). Otherwise leave as is; the `this`-typing tradeoff is documented in the code.

## Top 3 improvements

1. Give each rule exactly one home. Fix the class-visibility contradiction (CL-2) and the false claim that a module cannot start (CL-3). Then delete the repeated statements of `own`, signal and visibility (CL-7).
2. State the lifetime in plain words under How it works #3 (CL-1). This answers the most common DI question directly.
3. Restructure "Running a process" into a numbered lifecycle plus an exit-code table, defining `stop` first (CL-5). Also move "Why not" and "Signals" out of the way of the concepts (CL-4).

## Keep

- The `You have | Use | Disposed by` table at L53–L58: it settles the decision quickly.
- The API table at L262–L280 and the Errors table at L282–L293. Both give a code, a key and a fix for every row, so they work as reference.
- The compile-time error sentences shown inside the docs (L104, L134–L137). Readers learn the fix before they hit the error.
- The Terms list as an idea, and an honest Limits section that names the alternatives (iti, typed-inject, awilix).
- The Hello example runs as written and needs nothing defined elsewhere.

I did not compile any README snippets except the module-start probe, and I did not read the tests or the example app. The claim that you can `override` a key that came from an included module is my inference from how `include` merges `P`; I did not test it.
