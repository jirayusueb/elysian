## Scorecard

| Metric            | Score 0-10                                    | Measured value / evidence                                                                                                                                                                                                                                                                                                 | What would make it 10                                                                                        |
| ----------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| DX-hello          | 9                                             | The README Hello block is 8 lines and I copied it unchanged. I had no tokens or decorators to learn. My own app (value, async factory, module, `inject`, override) type-checked clean with tsc on the first try, and `bun` printed `real`, `fake`, `closed`.                                                              | Show the `Greeter` deps-by-key pattern first with a one-line reason. Show a bare `factory` example in Hello. |
| DX-concepts       | 7                                             | The reader has to hold about 12 ideas: Registry, immutable builder, key, provider (value/class/factory), module/host/needs, include, override, start, Container, `get`/`inject`, `defer`/`own`/`signal`, ContainerError codes, `run`/`runMain`, `ContainerOf`. `defer` vs `own` vs `value` ownership needs a 4-row table. | Move `defer`/`own`, `run`/`runMain` and `suppressed` to an "Advanced" page. Core would be 6 ideas.           |
| DX-errors         | 8 of 8 messages readable, 6 of 8 name the fix | Quotes below.                                                                                                                                                                                                                                                                                                             | Fix the `start` module message and the `get` typo message.                                                   |
| DX-runtime-errors | 6                                             | Quotes below. `key` and `code` are good. The `message` is `buildFailed "x": boom`. A class with a missing dep (`nope`) started silently when types were bypassed.                                                                                                                                                         | A `missingDep` check, or a message that names the dependent and the provided keys.                           |
| DX-testing        | 8                                             | `.override("db", { rows: [], query: () => "fake" })` worked first try. A wrong shape gave a precise error. Fakes must carry every public field, which cost me a re-read.                                                                                                                                                  | Allow `Partial` fakes via an opt-in `override(key, fake as Partial)`, or say why the full shape is required. |
| HX                | 7                                             | Friction log below, about 12 min total.                                                                                                                                                                                                                                                                                   | Clearer first-time path for modules and the abort/run docs.                                                  |

DX-errors, tsc text for the 6 mistakes plus 2 extras:

1. Duplicate key: `TS2345: Argument of type '"a"' is not assignable to parameter of type '"a is already provided: prefix it, or override() it in tests"'`. Fix is named. 9/10.
2. Wrong order: `Argument of type 'typeof UserRepo' is not assignable to parameter of type '"provide db before users"'`. Fix is clear. The error lands on the class argument, which is slightly odd but fine. 9/10.
3. Missing dep for module: `Argument of type 'Registry<{ db: Db; }, Entry<"users", UserRepo>>' is not assignable to parameter of type '"provide db before this module"'`. Fix is clear, but the message does not say which module and the leading generic noise is heavy. 7/10.
4. Override of a missing key: `Argument of type '"dbb"' is not assignable to parameter of type '"dbb was never provided"'`. It does not hint at `db`. 7/10.
5. Wrong override type: `Type 'number' is not assignable to type '() => string'`. It is precise and points at the member. 9/10.
6. Start a module: `The 'this' context of type 'Registry<{ db: Db; }, Entry<"users", UserRepo>>' is not assignable to method's 'this' of type 'Registry<{}, Entry<"users", UserRepo>> & "a module cannot start: include() it in a Registry"'`, then 4 more lines of generic mismatch. The fix sentence is there but buried. 5/10.
7. Extra, wrong type for a module need: `parameter of type '"db has the wrong type for this module"'`. It names the key but not the expected type. 7/10.
8. Extra, `get` of an unknown key: `Argument of type '"zz"' is not assignable to parameter of type '"a"'`. It lists only the existing keys. That is the standard TS look and is fine, but the error text does not say "unknown key". 6/10.

DX-runtime-errors, run with bun:

- Factory throws: `true buildFailed x buildFailed "x": boom`. `db` was rolled back and `db closed` printed. Good, but `buildFailed` alone is cryptic compared with `failed to build "x": boom`.
- `get("zz")` throws `missingKey missingKey "zz"`. The message gives no hint about the available keys.
- `get` after dispose: message is only `alreadyDisposed`.
- Duplicate key via a cast: `duplicateKey "a"`.
- A class with a missing dep, cast past the types, started with no error. The `Bad` class received an empty deps object. This matches the README, which says types are the only defence.
- Forgetting `await` on `start()` gives a Promise, and `p.get` is `undefined` with no warning. This is normal for TS.

## Findings

### DX-1, Major

- Scope: `README.md` "Feature modules", `src/container.ts` (the `start` this-guard)
- Finding: Starting a module produces a 5-line error whose fix sentence sits inside an intersection type.
- Evidence: `The 'this' context of type ... is not assignable to method's 'this' of type 'Registry<{}, ...> & "a module cannot start: include() it in a Registry"'`
- Fix: Make `start` absent on module types by returning a distinct `Module<N>` class from `Registry.module`. `[BREAKING]` for types only. Then `um.start` reports `Property 'start' does not exist on type 'Module<...>'`, which is shorter. Or keep the guard but keep the message first.

### DX-2, Major

- Scope: `README.md` "How it works" and "Running a process"
- Finding: Concept load is high for a first-time reader. `own`, `defer`, borrowed vs owned, `suppressed`, `stopTimeout` and `run` vs `runMain` all appear before the user has built a first app.
- Evidence: the README is 309 lines. The ownership table appears before modules and before the Elysia recipe.
- Fix: Move "Running a process" and the ownership table into an "Advanced" section after the Elysia recipe. Lead with Hello, Elysia, Modules, Tests.

### DX-3, Major

- Scope: `README.md` "Recipe: Elysia", `src/container.ts#L379-L382`
- Finding: `inject` is used in the Elysia recipe, but the README never explains why not `container.get`. The recipe also needs a separate `ContainerOf` plus `createRegistry` function to type the app container.
- Evidence: `inject<R>(fn: (deps: P) => R): R` and `type AppContainer = ContainerOf<typeof createRegistry>`
- Fix: Add one sentence ("`inject` gives you a destructurable read-only deps record, so controllers need no `get` calls"). Consider `Container<typeof registry>` as a shorter spelling. `[BREAKING]` for types only.

### DX-4, Major

- Scope: runtime `ContainerError` messages (`src/errors.ts`)
- Finding: Messages are a code plus a key and carry no sentence. A new user reading a stack trace sees `missingKey "zz"` with no hint about the cause or the available keys.
- Evidence: `missingKey missingKey "zz"`, `alreadyDisposed alreadyDisposed`, `buildFailed "x": boom`
- Fix: Add a short English sentence per code: `missingKey: no provider for "zz". Provided: a, db`. `[BREAKING]` for message text only.

### DX-5, Nit

- Scope: `README.md` "Tests"
- Finding: The fake must carry every public field. That was my first unsure moment (the `log: []` line is easy to miss).
- Evidence: `log: string[] = []; // public field: the fake must have it too`
- Fix: Offer a `Partial`-friendly override variant, or show the common case with an interface-typed dep.

### DX-6, Nit

- Scope: type error for an override of a missing key
- Finding: `"dbb was never provided"` has no near-match suggestion.
- Evidence: `Argument of type '"dbb"' is not assignable to parameter of type '"dbb was never provided"'`
- Fix: Include the provided keys: `"dbb was never provided; keys: config, db, users"`.

### DX-7, Nit

- Scope: `README.md` "Feature modules" alias section
- Finding: Needing an alias factory or child container just to rename a key is verbose and was my second unsure point. The README says there is no rename on `include`.
- Evidence: `.factory("db", ({ primaryDb }) => primaryDb)` and the child `usersApp` start.
- Fix: Add `include(module, { db: "primaryDb" })` as an option. `[BREAKING]` only if it changes `include`'s signature, which it need not.

## HX friction log

| Where                                                   | What confused me                                                                                              | Guessed minutes |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------- |
| Hello: "property names of its deps object are the keys" | I had to read this twice before the `{ name: string }` ↔ `.value("name")` link clicked.                       | 2               |
| Modules: `Registry.module<N>()`                         | I did not know whether to write `module<{db: Db}>()` or something with a key string. The example answered it. | 1               |
| Tests: override public shape                            | I wrote `{ query: ... }` first and got a missing `rows` error.                                                | 2               |
| Elysia recipe: `ContainerOf<typeof createRegistry>`     | I wondered if I could pass the registry directly. I kept the function form as shown.                          | 2               |
| `defer` vs `own` vs plain return                        | I re-read the table twice to decide how to dispose `Db`.                                                      | 3               |
| `run` / `runMain`                                       | I skipped it. It is clearly secondary, but it sits before the recipes.                                        | 2               |

## Top 3 improvements

1. Add a readable sentence to each `ContainerError` message and list the available keys on `missingKey`: cuts runtime-error debugging time.
2. Make module types lack `start` (or shorten that error): moves DX-errors from 5 to 8 on that case.
3. Reorder the README (Hello → Elysia → Modules → Tests → Advanced): cuts the concept load and about 5 of the 12 friction minutes.

## Keep

- Type-level error messages that name the fix (`provide db before users`, `a is already provided: prefix it...`).
- Start rollback: a failed factory disposes `db`, and I saw `db closed` printed.
- Hello is 8 lines with no tokens, decorators or codegen.

Skipped: I did not run `run`/`runMain` or the Node smoke test, and I did not read `src/*.ts` beyond `inject`. The 12 minutes of friction are guesses, not measured.
