## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | What would make it 10                                                                                               |
| ------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| CL-paraphrase       | 8          | Self-rated. I was unsure about four things: (a) does a deps property name have to equal the registry key? The README only implies it (`README.md#L30` "one named deps object"). (b) Which wins when a factory both calls `own(x)` and returns `x`: its `dispose` option or `x`'s own disposer? I only worked it out from `README.md#L52`. (c) Can a module include another module? The README doesn't say; I had to read the source (`container.ts` `#collect` recurses). (d) What is an "exported module annotation" (`README.md#L103`)?                                                                                                                                   | State the key↔property rule outright. Add one cleanup decision table and one module-options example.                |
| CL-questions        | 8          | **5/5 answered from the docs alone, with gaps in 2.** (1) Share a db: yes, "one instance per `start()`" `#L36` plus the Elysia recipe. (2) Swap the db in tests: yes, `override` or direct construction `#L105-132`. (3) Setup fails halfway: yes, "Rollback" `#L54` plus `own` `#L52`. (4) Feature modules: mostly. `needs`/`include`/`rename` are covered, but "pass options via a function" has no example, and the annotation rule and nesting are unclear. (5) Clean shutdown: mostly. `runMain`, the teardown and `await using` are covered, but there is no example that wires `shutdown` into a provider, and the README never says what `serve`'s `signal` is for. | Add an example for module options and one for a provider that calls `shutdown`.                                     |
| CL-undefined-terms  | 6          | **8 undefined:** _verb_, _adopt(s)_, _view_, _exported module annotation_, _types are bypassed_, _`useClass`-style_, _iti / typed-inject / awilix_ (no links), _settled_ (in a runtime error). **3 used before their definition:** _borrowed_ (`#L45` → `#L287`), _host_ (`#L65` → `#L286`), _renamed module_ (`#L39` → `#L76`). **1 dead term:** _Composition root_ (`#L288`) is defined but never used. **2 name collisions:** `Scope` vs "no scopes", `Own<V>` vs `own()`.                                                                                                                                                                                               | Define each term where it is first used, or drop it. Rename the two colliding types.                                |
| CL-readme-structure | 6          | 296 lines. The install and runnable "Hello" are at L7-30, which is good. Then comes "How it works" (L32-54): four dense rule paragraphs, ~600 words, placed before the API table and before the common tasks. "Why this library" sits inside Terms at L290, the second-to-last section.                                                                                                                                                                                                                                                                                                                                                                                     | Order: intro → why → Hello → common tasks (modules, tests, recipes, run) → lifecycle rules → API → errors → limits. |

## Paraphrase

### What this proposes

`@elysian/di` is a typed dependency-injection (DI) library for TypeScript server code on Bun, Node ≥24 and Deno. It is not tied to any framework; Elysia appears only as one recipe. You chain calls on an immutable `Registry` (`value`, `class`, `factory`, `include`, `override`), then `await start()` it to get a `Container`. The container holds exactly one instance per key and closes them in reverse order when it is disposed. It is for people who want compile-time-checked wiring without decorators, `reflect-metadata` or codegen, and who want ordered async startup with rollback.

### How the existing system works, per this document

Each class takes a single deps object, and its property names are the registry keys (I inferred this; the README doesn't state it). Five rules matter most:

1. **Registration order is dependency order.** A provider sees only earlier keys, and the type checker rejects the wrong order.
2. **The container closes what it built.** It closes `class` and `factory` results through `Symbol.(async)Dispose`. It never closes `value` or `override` unless you pass `{ dispose: fn }`.
3. **Async setup goes in `factory`.** It receives `{ signal, defer, own }`, which are valid only while the factory runs.
4. **A failed or aborted `start()` rolls back.** It closes the already-built keys in reverse, then rejects with `ContainerError` (`build` or `aborted`).
5. **Modules come from `Registry.needs<N>()`.** They declare the keys they need, and `include(module, rename?)` adds them; keys are global, so you prefix or rename.

`runMain`/`run` from `@elysian/di/main` wrap start → serve → wait for a stop → teardown → dispose → exit code.

## Findings

### CL-1, Major

- Scope: `src/container.ts#L4-16`, `README.md#L72`, `README.md#L170-172`, `README.md#L294`
- Finding: The type of the factory's second argument is named `Scope`, but the README says three times that the library has no scopes. In most DI libraries "scope" means a lifetime such as request or transient, so a new reader will look for scoped lifetimes in this type.
- Evidence: `export interface Scope {` vs "There are no request scopes." (`#L172`) and "No scopes, no transient or lazy providers" (`#L294`). The runtime error repeats it: `the scope of "${key}" is used after its factory settled` (`container.ts#L366`).
- Fix: [BREAKING] Rename it to a name that describes setup, not lifetime:
  ```ts
  export interface FactoryContext { signal; defer; own }
  .factory("db", async (deps, { signal, own }: FactoryContext) => …)
  ```

### CL-2, Major

- Scope: `src/container.ts#L132-137` (`class` constraint), compared with `IncludeError`
- Finding: Providing a key with the **wrong type** gives the same message as not providing it. The reader is told to add a key that is already there. `include` already adds "with the type it needs"; `class` does not.
- Evidence: I compiled `new Registry().value("db", "x").class("repo", Repo)` with tsc and got `Argument of type 'typeof Repo' is not assignable to parameter of type '… & "provide db before repo"'`. That is identical to the missing-key case. The module `start()` error also leaks noise: `Entry<"repo", Repo> & Entry<any, any>`.
- Fix: Split `Unmet` into a missing part and a mismatched part: `"provide db before repo"` vs `"db has the wrong type for repo"`. At the least, reuse the `include` wording: `provide db before repo, with the type it needs`. Not breaking.

### CL-3, Major

- Scope: `README.md#L30`, `README.md#L39`
- Finding: The README never states the central rule: the property names of the deps object are the registry keys, and that is the only way wiring happens. "Named deps object" is ambiguous.
- Evidence: "A class takes one named deps object." The match between `deps.name` and `.value("name", …)` is visible only in the example.
- Fix: Add one sentence after Hello: "Each class takes one object whose property names are registry keys: `.value("name", …)` becomes `deps.name`."

### CL-4, Major

- Scope: `README.md#L41-52`, `src/container.ts#L18-26`
- Finding: There are four cleanup mechanisms: the value's own disposer, the `{ dispose }` option, `scope.own`, and `scope.defer`. The README explains how they interact in dense prose, uses undefined verbs, and gives no rule for which one to pick. "Every verb" is also wrong: `include` and `start` take no `{ dispose }`.
- Evidence: "Every verb takes a trailing `{ dispose }` option. A function closes the value instead (…which also adopts a `value`)… a provider that returns an object it was given … adopts nothing." "Adopt" is never defined.
- Fix: Replace the paragraph with a decision table:

  | I have                               | Use                         |
  | ------------------------------------ | --------------------------- |
  | a class with `[Symbol.asyncDispose]` | `.class`, nothing else      |
  | an object closed by a method         | `{ dispose: x => x.end() }` |
  | an init step that can fail           | `own()` in a factory        |
  | an extra cleanup                     | `defer()`                   |

  Say "value, class, factory and override take `{ dispose }`" instead of "every verb". Replace "adopts" with "takes ownership of". Whether one mechanism can be removed is a question for the Simplicity reviewer.

### CL-5, Major

- Scope: `README.md#L32-54`, `README.md#L280-290`
- Finding: The section order works against a new reader. Dense lifecycle rules come before the API and the common tasks. Terms come at the end, after their first use. The one-paragraph pitch ("Why this library") is hidden inside Terms.
- Evidence: "Why this library" is at `#L290` of 296. _borrowed_ is first used at `#L45` but defined at `#L287`. _Composition root_ (`#L288`) never appears anywhere else.
- Fix: Move "Why" directly under the intro. Move Terms (minus the dead _Composition root_) before "How it works", or define each term inline. Move Ownership, Async setup and Rollback below Recipes, under a "Lifecycle" heading.

### CL-6, Major

- Scope: `README.md#L103`, `README.md#L78`
- Finding: Two module rules can't be acted on from the docs: "exported module annotation" and "a function that returns a module is how you pass options". Neither has an example, and the README doesn't say whether modules can include modules.
- Evidence: "An exported module annotation must state exactly what it needs." It is unclear whether this means an explicit `Registry<N, P>` type annotation, or when one is required (`isolatedDeclarations`? public `.d.ts`?).
- Fix: Add an example:
  ```ts
  export const users = (opts: {
    table: string;
  }): Registry<{ db: Database }, { users: UserRepo }> =>
    Registry.needs<{ db: Database }>()
      .value("usersTable", opts.table)
      .class("users", UserRepo);
  ```
  Then say: "Without an annotation TypeScript infers it; with one, `N` must match exactly (no extra or looser needs)." Also state whether modules can be nested.

### CL-7, Major

- Scope: `README.md#L241-256`, `src/main.ts#L4-12`
- Finding: The README never shows how a provider receives `shutdown`, or what `serve`'s `signal` is for. Those are the two hooks behind "shut down cleanly".
- Evidence: "`source` is a registry, or `(shutdown) => registry` when a part must stop the process." No example registers `shutdown` as a key. `serve(container, signal)` is listed but `signal` is never explained; it is explained only in JSDoc ("Serves until `signal` aborts").
- Fix: Add:
  ```ts
  await runMain(
    (shutdown) =>
      new Registry().value("shutdown", shutdown).class("worker", Worker),
    serve,
  );
  ```
  Add one line: "`signal` aborts when a stop begins; pass it to long-running loops."

### CL-8, Nit

- Scope: `src/container.ts#L362-368`
- Finding: The runtime `TypeError` uses internal vocabulary ("scope", "settled") and does not name the call that failed.
- Evidence: `the scope of "${key}" is used after its factory settled`
- Fix: `own() or defer() for "${key}" was called after its factory returned; call them before returning`.

### CL-9, Nit

- Scope: `README.md#L273-274`, `README.md#L296`
- Finding: "Types are bypassed" is undefined. The reader can't tell whether it means `as any`, plain JS callers or `@ts-ignore`. The `missing` case for `get` is reachable only in the same way, and the README doesn't say so.
- Evidence: "A key provided twice (reachable only when types are bypassed)."
- Fix: "…only from untyped code (plain JS, `as any`, `@ts-ignore`)", and use the same wording in the `missing` row.

### CL-10, Nit

- Scope: `README.md#L39`
- Finding: The Order rule refers to a "renamed module" whose deps are a "view". That depends on concepts introduced 37 lines later, and _view_ is jargon.
- Evidence: "Inside a renamed module it is a view that supports reads and `in`, not spread or `Object.keys`."
- Fix: Move the sentence to Feature modules and reword it: "With `rename`, the module's deps object is a proxy: `deps.db` and `"db" in deps` work; spread and `Object.keys` see nothing."

### CL-11, Nit

- Scope: `README.md#L5`, `dist/main.d.ts#L20`, `README.md#L290`, `README.md#L294`
- Finding: Some knowledge is assumed. The `/main` types need `@types/node` or bun-types for `NodeJS.Signals`, but the README says Node types are needed only for `AbortSignal`. The README names "iti, typed-inject and awilix" without links, and "`useClass`-style overrides" assumes NestJS or Angular knowledge.
- Evidence: `signals?: readonly NodeJS.Signals[]` in `dist/main.d.ts:20`. The README line reads "(and `dom` or `@types/node` for `AbortSignal`)".
- Fix: "`@elysian/di/main` also needs `@types/node` or `bun-types`." Link the three libraries. Rewrite the limit as "no overriding a key with a different class; override takes a ready value".

### CL-12, Nit

- Scope: `src/container.ts#L18-26`, `README.md#L72`
- Finding: `Own<V>` (the type of the options object) and `own()` (a factory function) share a name but mean different things. A reader will assume they are related.
- Evidence: "`Scope`, `Own<V>` | Types of the factory's second argument and of the `{ dispose }` option."
- Fix: [BREAKING] Rename `Own<V>` to `DisposeOption<V>`.

## Top 3 improvements

1. Reorder the README (Why → Hello → tasks → lifecycle → API) and state the key = deps-property rule outright. Expected: CL-readme-structure 6→8, CL-paraphrase 8→9.
2. Replace the ownership prose with a "which cleanup do I use" table, and rename `Scope`/`Own` to non-colliding names. Expected: CL-undefined-terms 6→8 (removes _verb_, _adopt_ and both collisions).
3. Separate "wrong type" from "missing" in the `class` type error, and add module-options and `shutdown` wiring examples. Expected: CL-questions 8→10 and fewer false "provide X" errors.

## Keep

- The runnable 10-line Hello right after Install, with `await using`.
- Plain-English type-error strings such as `provide db before repo` and `a module cannot start: include() it in a Registry`. They are readable inside tsc output.
- The Errors table (`reason` / When / `key`) and the single `ContainerError` type. Together they make failures easy to look up.

I didn't read the tests, the `clean-architecture` example or `.egm/`, and I checked type errors only with `tsc --strict` (not the repo's `tsrs`). My scratch files are in `/tmp/di-review2-ZeroContextReader2`; nothing in the repo was touched.
