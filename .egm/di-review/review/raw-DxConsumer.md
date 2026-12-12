## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                  | What would make it 10                                                                                               |
| ----------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| DX-hello          | 8          | 4 lines: `import`, `class A { constructor(d:{v:number}){} }`, `new Container().value("v",1).class("a",A)`, `await ….start()`. The README's own quick start is about 60 lines because it includes Elysia and `runMain`.                                                                                                                                                                     | Add a 5-line "hello" before the full Quick start.                                                                   |
| DX-concepts       | 6          | Concepts before the first graph, in README order: (1) `Container` builder, (2) one named deps object, (3) `.value` / `.class` / `.factory`, (4) registration order is dependency order, (5) `start()` / `Graph`, (6) `onInit(signal)` / `Symbol.asyncDispose`, (7) `GraphOf` + `g.call`, (8) `runMain`, (9) `lib` needs `esnext`+`dom`. Modules (`needs`/`use`) and `override` come later. | Hello needs 4 of them. Put `runMain`, `GraphOf` and `lib` after "Tests", and teach `value`/`class` before `onInit`. |
| DX-errors         | 5          | 6 mistakes: 3 name the fix, 1 half does, 2 do not (details below).                                                                                                                                                                                                                                                                                                                         | Wrong order and start-a-module should have a headline that states the fix.                                          |
| DX-runtime-errors | 8          | All 4 errors I triggered named the key, the reason and the cause (quotes below). The `construct` / `init` wording is a bit stiff.                                                                                                                                                                                                                                                          | Add the registration index and the chain of earlier keys. Fix the `provider threw` / `onInit threw` wording.        |
| DX-testing        | 8          | One line, `.override("db", {...})`. It fails if the fake omits a public field: `Property 'log' is missing in type '{ query: () => string[]; }'`. Overrides never run `onInit` or dispose, so no cleanup is needed.                                                                                                                                                                         | Offer `override(key, Partial<…>)`, or a `fake<T>()` helper.                                                         |
| HX                | 7          | See the friction log.                                                                                                                                                                                                                                                                                                                                                                      | A task-ordered README and clearer first errors.                                                                     |

**Per-error verdicts (DX-errors)**

1. **Duplicate key.** `Argument of type '"a"' is not assignable to parameter of type 'a is already provided: use override()'`. This names the fix. ✅
2. **Wrong order** (`class('repo', Repo)` before `db`). `Argument of type 'typeof Repo' is not assignable to parameter of type 'new (deps: {}) => Repo'… Property 'db' is missing in type '{}' but required in type '{ db: Db; }'`. This does not say "register db first". ❌ The README tells you the cause only if you read the Rules section.
3. **Missing dep for a module** (`.use(mod)` with no `db`, and with a wrong-typed `db`). `…& "provide db before this module, with the type it needs"`. This names the fix. ✅ The message is at the tail of a long `Container<{db:Db}, Entry<"repo",Repo>>` line. The wrong-type case (`db: 5`) gets the same text, so it does not tell "missing" from "wrong type". Half credit.
4. **Override a missing key.** `Argument of type '"dbb"' is not assignable to parameter of type '"db"'`. A typo is obvious, because the expected keys are listed. It says nothing about "never provided", but you can work it out. ✅
5. **Wrong override type.** `Type 'string' is not assignable to type '() => number'`. This points at the property. ✅ It does not say the override is checked against the public shape.
6. **Start a module.** `The 'this' context of type 'Container<…>' is not assignable to method's 'this' of type 'Container<{}, …> & "a module cannot start: apply it with use()"'`, then 3 nested "types returned by 'value(...)' are incompatible" lines. The fix text is in the headline but buried in noise. ❌ Half credit.

Score: 3 clear, 1 half, 2 unclear. That gives 5/10.

**Runtime errors (DX-runtime-errors).** Quoted as `ResolutionError <reason>: <message>`, with `.path`:

- `duplicate: "a" is already provided; prefix keys by feature, or use override() in tests`
- `missing: cannot override "zz": it was never provided`
- `construct: provider threw: boom`, path `["x"]`
- `init: onInit threw: conn refused`, path `["db"]`

Each one gives a machine-readable `reason`, `path` and `cause`.

Two gaps:

- `provider threw` does not say whether a class or a factory failed, and neither error says where in the order it happened.
- I could not trigger `order` with a class that only stores `deps`. A class that reads `deps.db` in its constructor throws `order`, per the `container.ts` getters. The `order` rule is therefore invisible for lazy readers, so a class that stores `deps` and reads it later, after start, never gets that protection.

## Findings

### DX-1, Major

- Scope: `README.md` (Quick start) and `src/container.ts#L129-L142`
- Finding: Wrong order (mistake 2) is the most common mistake in a registration-order DI, and its type error never says "register `db` before `repo`". The README explains it only in the Rules section.
- Evidence: `Property 'db' is missing in type '{}' but required in type '{ db: Db; }'`.
- Fix: Make `class`/`factory` return a branded message when the deps are not satisfied. For example, constrain `cls` to `new (deps: N & Q) => V` and, on failure, add `& \`register ${Unmet<N&Q, ConstructorParameters<C>[0]>} before this key\``. This is the same trick `use()` already uses. Also add one plain sentence to the Quick start: "a class can depend only on keys registered above it".

### DX-2, Major

- Scope: `src/container.ts#L151-L166`
- Finding: `start()` on a module gives a 6-line nested TS message. The fix text is only in the headline.
- Evidence: `The 'this' context … is not assignable to method's 'this' of type 'Container<{}, …> & "a module cannot start: apply it with use()"'` followed by `The types returned by 'value(...)' are incompatible`.
- Fix: Split the `needs` case into its own overload, or make `start` return a branded error type when `keyof N` is not `never`. For example, `start(...): [keyof N] extends [never] ? Promise<Graph<…>> : "provide X before start"`, which names the missing keys. `[BREAKING]` only for the signature.

### DX-3, Major

- Scope: `README.md#L1-L70`
- Finding: The README front-loads Elysia, `runMain`, `GraphOf` and `g.call` before the first container is shown. A reader cannot see the core (`value`, `class`, `start`) on its own.
- Evidence: The Quick start is about 60 lines and uses 9 concepts. My real first graph needed 4 lines.
- Fix: Put a 5-line hello before it:

```ts
const g = await new Container().value("port", 3000).class("api", Api).start();
g.get("api");
```

Then move `runMain` and the Elysia wiring into their own section.

### DX-4, Major

- Scope: `README.md` (Without runMain block, about L75-L100) and `src/main.ts`
- Finding: The "Without runMain" block is 22 lines of signal and exit handling that a user must copy correctly. The default path (`runMain`) lives in a second import (`@elysian/di/main`) that is easy to miss.
- Evidence: `process.on("SIGTERM", onSignal)` … `if (error !== stop.signal.reason)` … `process.exit()`.
- Fix: Keep one short example. For apps that do not want `runMain`, say "use `await using`" and show the Node 22 try/finally. Remove the hand-rolled signal block, or move it to a docs page.

### DX-5, Major

- Scope: `src/container.ts#L130-L138` (the `Shape<T>` override type), `README.md` "Tests"
- Finding: An override must cover every public member, including data fields. The README says "private and #private members need not be faked", which suggests only the methods you use. My `Db` had a public `log: string[]` field, and the override failed with `Property 'log' is missing`.
- Evidence: `Argument of type '{ query: () => string[]; }' is not assignable to parameter of type 'Pick<Db, "log" | "query"> & object'`.
- Fix: Document it ("public fields too"). Or offer `override(key, Partial<Shape<T>>)` where the fake type is loose. Alternatively, add `fake<Db>({ query })` to cast. `[BREAKING]` only if `override` is tightened.

### DX-6, Major

- Scope: `README.md` "Tests"
- Finding: `Pick<Repo, "method">` as the dep type is the recommended style, but every example in the README types deps as the class (`{ db: Database }`) and also tests with `override`.
- Evidence: The README Tests section shows `override("db", { query: () => "fake" })` while the class takes `deps: { db: Database }`.
- Fix: Use `Pick<>` or an interface in the Quick start, so the unit-test advice is visible from the first example.

### DX-7, Nit

- Scope: `src/container.ts#L158-L166` (class constructor `deps: N & Q`)
- Finding: Every class must be written as `readonly #deps…; constructor(deps){ this.#deps = deps }`. That is 3 lines of boilerplate per class. TS parameter properties (`constructor(private deps: {db: Db})`) work as well, and the README never mentions them.
- Evidence: Every class in the README repeats the 3-line `#deps` pattern.
- Fix: Add one example with `constructor(private readonly deps: { db: Database }) {}` (erasable-syntax-only projects cannot, so say so).

### DX-8, Nit

- Scope: `src/container.ts#L255-L262` (`ResolutionError` messages)
- Finding: Runtime messages do not say whether a class or a factory failed, or where in the order it failed.
- Evidence: `construct: provider threw: boom (x)`, `init: onInit threw: conn refused`.
- Fix: Say `factory "x" threw: boom` / `class "db" onInit threw: conn refused`, and add the registration index.

### DX-9, Nit

- Scope: `README.md` header
- Finding: The `lib` requirement ("`esnext` and `dom`") only appears in the header prose. A user with a Node-only tsconfig will see errors on `AbortSignal` or `Symbol.asyncDispose`. I passed `--lib esnext,dom` to tsc without trying the alternative.
- Evidence: "`compilerOptions.lib` needs `esnext` and `dom`, or `@types/node` ≥ 20 / `bun-types`". My first `tsc` run (before I set `--lib`) was not captured, so I did not see the actual error text. [guess] It would be a bare "Cannot find name 'AbortSignal'".
- Fix: Add a "Troubleshooting" line quoting the actual error.

### DX-10, Nit

- Scope: `README.md` keys rule ("Keys are unique… prefix them by feature")
- Finding: Unique keys across modules are a real hazard in a large app. Modules `use`d together can clash, and the README's answer is "prefix by feature" convention, not a tool.
- Evidence: `${Clash<Q2, N & Q>} is already provided` is the only message, and it does not name the module.
- Fix: Have `forRoot` / module authors take a `prefix`, or allow `use(module, { prefix })` / `use(namespace("todos", module))`. `[BREAKING]` only if adopted.

## Top 3 improvements

1. Branded "register X before this key" message on `class`/`factory` (DX-1), and a clean message for starting a module (DX-2): moves DX-errors from 5 to about 8.
2. A 5-line hello at the top of the README, then Elysia and `runMain` (DX-3, DX-4): moves DX-concepts from 6 to about 8 and the HX score from 7 to 8.
3. Document or loosen the override shape rule for public fields (DX-5) and show `Pick<>`-typed deps in the first example (DX-6): moves DX-testing from 8 to 9.

## Friction log (HX)

| Where                      | What happened                                                                                                                                                                                   | Guess |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Quick start                | Elysia, `GraphOf`, `g.call`, `runMain` before any plain container.                                                                                                                              | 5 min |
| `#deps` pattern            | Wrote the 3-line constructor for each class. Wondered whether parameter properties work.                                                                                                        | 2 min |
| `Container.needs<N>()`     | I could write the module from the README, but the exported annotation type (`Container<{…}, {…}>`) is a long explicit form I had to copy. A wrong annotation gave a compile error with no hint. | 5 min |
| Mistake 2 (wrong order)    | Read the headline, saw `{}`, did not see "register first". Found it in the Rules section.                                                                                                       | 4 min |
| Mistake 6 (start a module) | Four nested lines before I found the fix text in the headline.                                                                                                                                  | 3 min |
| Override with `log` field  | Expected a partial fake, got a full-shape requirement.                                                                                                                                          | 3 min |
| Runtime vs types           | Did not know that a class that only stores `deps` bypasses the `order` check.                                                                                                                   | 2 min |

Overall: I was comfortable after about 20 minutes. The core idea is easy to learn and I would use it. The friction is mostly in message wording and README ordering, not in the API.

## Keep

- The deps-object constructor (`constructor(deps: { db: Db })`) plus `override()` for tests: plain classes with no decorators.
- `ResolutionError` with `reason`, `path` and `cause`: machine-readable and easy to assert on.
- Rollback on failed start, in reverse build order, and the `dispose()` that runs every disposer.

I did not run the Node smoke test or `runMain`. I read `src/main.ts` not at all, so the `runMain` runtime behavior is judged from the README only. All type-error text above came from the repo's `tsc` (`node_modules/.bin/tsc`) against the source.
