## Scorecard

| Metric            | Score 0-10              | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                              | What would make it 10                                                                               |
| ----------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| DX-hello          | 8                       | The README Hello is 4 lines of setup, `.value`, `.class`, `.start()`, and 1 line for the class. Count it as 9 lines with the import and a `get`. It needs `await using` and a class that takes a `{ name }` deps object. My app ran first try.                                                                                                                                                                                         | A one-key hello with no class (`.value().start()`), or a `.class` that takes plain positional deps. |
| DX-concepts       | 6                       | 9 concepts before the first container: Registry (immutable builder), key, provider kinds (`value`/`class`/`factory`), the deps-object constructor convention, registration order is dependency order, `start()` is async and returns a Container, `get`/`inject`, `dispose`/`await using`, and borrowed vs owned. Modules, `override`, `own`, `defer` and `signal` come later, but the owned/borrowed table sits before the API table. | Hello needs only 5 concepts. Move ownership and `own`/`defer` out of the first path.                |
| DX-errors         | 5 (4 of 6 name the fix) | See findings DX-1 and DX-2. Wording is good but the first line is often noise.                                                                                                                                                                                                                                                                                                                                                         | Put the instruction in the headline, and have module and start errors point at the missing key.     |
| DX-runtime-errors | 8                       | All 9 triggered errors were `ContainerError` with `reason` and `key`. Messages were actionable. One is odd: `aborted: start aborted at start: The operation was aborted.`                                                                                                                                                                                                                                                              | Fix the "at start" wording, and name the key when abort happens before the first build.             |
| DX-testing        | 9                       | One chained `.override('primary', fake).start()`. The type check forced me to supply every public field (`closed`, `deps`, `connect`), which is a small tax.                                                                                                                                                                                                                                                                           | `Partial` fakes, or an `override` accepting `DeepPartial` with a documented cast.                   |
| HX                | 7                       | About 25 min from README to the working app plus 6 mistakes. Friction log is in DX-3 to DX-6.                                                                                                                                                                                                                                                                                                                                          | Fewer README concepts up front, and clearer module errors.                                          |

## Findings

### DX-1, Major

- Scope: `packages/di/src/container.ts` (module include and start typing); my `bad.ts` line 10
- Finding: Missing dep for a module (case 3) gives the right message, but only inside a `Registry<...> & "..."` intersection. The headline is a wall of generics. It also doesn't say which key is missing, only "provide db before this module".
- Evidence: `Argument of type 'Registry<{ db: Db; }, Entry<"users", UserRepo>>' is not assignable to parameter of type 'Registry<{ db: Db; }, Entry<"users", UserRepo>> & "provide db before this module, with the type it needs"'`. The host in that test had `x` but no `db`. The text does not tell me the host lacks `db`, or that it has the wrong type, if the type is the problem.
- Fix: Compute the missing or mismatched keys and put them in the string: `"module needs db: Db, host has none"` (or `"host db is X, module needs Db"`). Use a template literal type.

### DX-2, Major

- Scope: `container.ts` `override`, `start` on module; `bad.ts` lines 12, 14, 16
- Finding: Case 4 (override missing key) gives only `'"b"' is not assignable to '"a"'`. It does not say that `b` was never provided, and the expected-type union is the list of valid keys. Case 5 (wrong override type) shows `Type 'string' is not assignable to type '() => number'`. That is a standard TS error and is clear enough. Case 6 (start a module) has the string `a module cannot start: include() it in a Registry`, which names the fix. It is buried after a nested 4-level elaboration about `value(...)`.
- Evidence: `error TS2345: Argument of type '"b"' is not assignable to parameter of type '"a"'.` and `Property 'db' is missing in type '{}' but required in type '{ db: Db; }'.`
- Fix: Make `override`'s key parameter `K extends keyof Provided | (\`"${K}" was never provided\`)`-style, or a conditional message. For `start`on a module, move the message to the headline, for example by making`start` a never-returning stub on module types so the first line is the fix.

### DX-3, Nit

- Scope: README `Registry.needs` section, "Terms"
- Finding: I was unsure how the `include` rename argument is read, `{ db: "primaryDb" }`. The comment says module name to host name, but nothing shows what happens to the module's own provided keys (`users`) on rename. Guess: `{ users: "x" }` also renames. About 3 min of doubt.
- Evidence: README comment `// module's "db" is the host's "primaryDb"` and the table row "`rename` maps module key names to host names".
- Fix: One example with a renamed provided key, and state whether unknown rename keys are a type error.

### DX-4, Nit

- Scope: README "Ownership rule" and the `factory` paragraph
- Finding: The `{ dispose }` option and `own()` vs return interplay is dense. "If the factory returns that value, it closes once, by the factory's `dispose` option; otherwise by its own disposer" took 2 reads (about 5 min). I only learned the safe pattern from the Recipe, `own(new Database(deps))` then return.
- Evidence: README async-init recipe, which is clear. The prose paragraph before it is not.
- Fix: Lead with the recipe, then one rule: "wrap with `own` before anything can throw".

### DX-5, Nit

- Scope: `container.ts` abort path; runtime error
- Finding: Pre-aborted signal message is `aborted: start aborted at start: The operation was aborted.` with `key` undefined. "at start" repeats and reads like a bug.
- Evidence: Output line `abort true aborted undefined | aborted: start aborted at start: ...`. The README says key is "the key being built", which here is none.
- Fix: Message `start aborted before building "<first key>"` or drop the "at start". [Message-only change.]

### DX-6, Nit

- Scope: README "Tests"; `override` typing
- Finding: The fake must carry every public member, including data fields and `deps` for a class with `readonly deps`. My fake needed `deps: { url: 'x' }` and `closed: false` even though nothing used them. For a mid-level dev, this was the one friction in tests. The README does warn, in bold.
- Evidence: `override('primary', { closed: false, deps: { url: 'x' }, connect: ..., query: ... })`.
- Fix: Offer `override(key, fake)` accepting `Partial<V>` plus an explicit `.overrideLoose`, or a `Pick`-style helper. [Optional, may trade away safety.]

### DX-7, Nit

- Scope: README "How it works" and "Hello"
- Finding: The README never says that a class gets the deps object of every earlier key, not only the keys it types. That is implied by the order rule but easy to miss. Related friction: classes require a `constructor(readonly deps: {...})` shape, so you cannot have `constructor(private db: Db)`. Hello is clean once you know it, but a new dev's first instinct is positional args.
- Evidence: README "A class takes one named deps object."
- Fix: Add one line to Hello: "not positional arguments, by design: names are the injection keys".

## Top 3 improvements

1. Put the missing key and its needed type in the module and `override` type-error headline (DX-1, DX-2): DX-errors 5 to 8.
2. Reorder the README so ownership, `own`, `defer` and rename come after a first-run path and a first test (DX-4, DX-3): DX-concepts 6 to 8.
3. Fix the `aborted ... at start` message and name the key (DX-5): DX-runtime-errors 8 to 9.

## Keep

- Imperative, fluent `.value().class().factory()`, with type-level `provide db before users` messages that name the fix in plain words.
- `ContainerError` with a `reason` enum, `key`, and a message that names the fix (`prefix keys by feature, or override() it in tests`).
- `override()` before `start()` makes tests a one-line swap, with correct ownership (borrowed, never closed).

Files are in `/tmp/di-review2-DxConsumer/` (`app.ts`, `bad.ts`, `rt.ts`). The app and the runtime errors ran under `bun`. The type errors came from `tsc` with `--types ""`, because `--types bun` did not resolve from `/tmp`. I did not read `container.ts` or `main.ts`. The friction minutes are my own estimates.
