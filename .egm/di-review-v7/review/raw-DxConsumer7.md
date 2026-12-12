## Scorecard

| Metric            | Score            | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | To reach 10                                                                                                                                  |
| ----------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| DX-hello          | 9                | The README's Hello block is 8 lines and the intent is clear. Two unsure moments: why `constructor(readonly deps: {…})` takes an object, not positional arguments (explained one paragraph later), and what "frozen object" means for `container.greeter`.                                                                                                                                                                                                                                                          | Put one line before the code: "a class takes ONE deps object".                                                                               |
| DX-concepts       | 6                | I count 14 things to learn: Registry, Container, Key, Provider, Module, Host, Override, Own/borrowed, Serve, Needs (inferred), `own`, `defer`, `signal`, `include`. Beyond those, you must also learn the `Startable`/`RunSource` types, the `ContainerError` codes, and rollback. The Terms and How-it-works lists are good. Ownership is the heaviest idea: `value` is borrowed, `class`/`factory` are owned, `own(x)` and `defer` exist, and the 4-row table is needed.                                         | Reduce the surface by making `defer` and `own` one concept, or move them to an "Advanced: resource cleanup" section after Hello and Modules. |
| DX-errors         | 4/6 name the fix | See the quotes below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Fix the first-line problem for #6, and add a compile error for #3 at the `include` site.                                                     |
| DX-runtime-errors | 8                | `buildFailed db Error: migrate boom` has the code, key and cause. `own(db)` closed the Db after migrate failed ("db closed" printed). `run` called `onError` with `ContainerError: buildFailed "db": migrate boom` and returned exit 1.                                                                                                                                                                                                                                                                            | The `cause` is not in the `.message` when it is a non-Error. That is documented, so it is fine.                                              |
| DX-testing        | 7                | `override("db", {url, migrate, query})` worked, and the fake needed only the public shape. Friction: my first fake failed with `Type '() => Promise<void>' is not assignable to type '(_s: AbortSignal) => Promise<never>'`. This happened because my real `migrate` only throws, so TypeScript inferred `Promise<never>`. That is an artifact of my sample, but the message gives no hint that the real method's inferred type is the cause. The fake also needs every public field (`url`), which is documented. | An optional `Partial`-style override, or a documented helper for faking.                                                                     |
| HX                | ≈15 min, a guess | About 5 min for the README, 5 for the app, and 5 for the type errors.                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                                                                                              |

## DX-errors: first line of each tsc error

1. **Duplicate key: names the fix.** `Argument of type '"db"' is not assignable to parameter of type '"db is already provided: prefix it, or override() it in tests"'`.
2. **Wrong order: partly names the fix.** `"db is read before it is provided: move it up"`. It is reported at the `.class("db")` call, which is the provider you would have to move. The ambiguity is that the message says "read before provided", but the actual fix is to put `db` before `repo`. That is right but terse, so I count it as a pass.
3. **Host missing a module's need: fails the "names the fix" test.**
   - `new Registry().include(mod)` compiles with no error. The error appears only at `.start()`, which is a different place from the mistake.
   - At `start()` the message is `The 'this' context of type 'Registry<…>' is not assignable to method's 'this' of type '… & "provide db first: include() this registry in one that provides it"'`.
   - The fix text sits at the end of a long first line. The wording is also misleading: "include() this registry in one that provides it" suggests wrapping this registry in a host, but my host was the registry that lacked `db`.
   - README line: "a type error when a module needs a key its host lacks". In practice the error appears late, at `start`.
4. **Override of an unknown key: names the fix.** `"dbb" is not assignable to "dbb was never provided"`. The README says to check the spelling, and the message does give the key.
5. **Override with the wrong type: names the fix.** `Type 'number' is not assignable to type '() => string'` is the plain TypeScript error. It is at the right place, but it does not say which key or which member. In the editor the squiggle sits on `query`, so a developer can find it.
6. **Start or run with needs left: fails the "names the fix" test.**
   - `start()` gives the same `'this' context` error as #3.
   - `run(mod, …)` gives `Argument of type 'Registry<…>' is not assignable to parameter of type 'RunSource<Container<…>>'`. The "provide db first" text sits five lines down in a nested "Types of parameter 'options'" chain, and that chain is misleading because it talks about `options`. A new user would never see the fix.

Two more mistakes I made:

- **Wrong type at include.** `value("db","str").include(mod)` gives `"db has the wrong type for this module"`. It names the key, but the message does not say what type the module expected. README line 1 of the error list is accurate.
- **Never-returning method.** My `migrate` only throws, so its inferred return type is `Promise<never>`. The fake then fails to type-check. The cause was my code, but the message does not say so.

## Findings

### DX-1, Major

- **Scope:** the start/run "needs" error.
- **Finding:** the fix is hidden. In #6, the `run()` error has the useful text only at the bottom of a 5-line nested chain whose lines are about `options`. For `start()`, the message is in the `this` constraint.
- **Evidence:** `bad.ts` lines 18 and 19.
- **Fix:** surface the sentence in the first line. For example, make `RunSource` reject a registry with needs through a single branded parameter type. A "needs" check on `include` would also catch #3 early; see DX-2.

### DX-2, Major

- **Scope:** `include`.
- **Finding:** including a module whose need the host lacks compiles, and the error lands later at `start()`. The README promises the error ("a type error when a module needs a key its host lacks") but does not say when it appears.
- **Evidence:** `bad.ts` line 12 compiles clean. `bad2.ts` line 6 errors only at `host.start()`. The error also comes before any other host `include` that might still provide the key, so this is deliberate for chaining. A developer who builds modules in a function and returns the registry sees the error far from the mistake.
- **Fix:** document the timing in the README. Also consider using the message "this registry still needs db (from usersModule): provide it before start()". The current text is inverted.

### DX-3, Nit

- **Scope:** message wording for the order error.
- **Finding:** `db is read before it is provided: move it up` does not say who reads it (`repo`). I had to look at my own code. README line: "also `move it up` for a single provider".
- **Evidence:** `bad.ts` line 9.
- **Fix:** `db is read by repo before it is provided: move db up`.

### DX-4, Nit

- **Scope:** override errors.
- **Finding:** `Type 'number' is not assignable to type '() => string'` does not name the key or member. The README quotes the same plain TypeScript message.
- **Evidence:** `bad.ts` line 16.
- **Fix:** none cheap. Document that the squiggle sits on the bad member, as in the README, and leave it.

### DX-5, Nit

- **Scope:** test fakes.
- **Finding:** overrides need every public field. A fake for a class with 10 public members is 10 members. Developers will reach for `as any`.
- **Evidence:** the README says "every public member, data fields included". `Promise<never>` for throw-only methods in sample code compounds this.
- **Fix:** document an escape hatch, for example `override(key, fake as Partial<…>)`, or a `fake<T>()` helper. Neither exists.

### DX-6, Nit

- **Scope:** README structure.
- **Finding:** the Hello example is clear, but `defer`/`own`/borrowed ownership arrive early (How it works, items 4 and 5, and the 4-row table) before Modules. A new reader hits "disposes" rules before they have a reason to care.
- **Fix:** keep them, but add a one-line pointer from Hello.

## Top 3 improvements

1. Put the "needs" message in the first line for `start`/`run` (DX-1, DX-2).
2. Name the reader in the order error (DX-3).
3. Document an easier fake for tests (DX-5).

## Keep

- Hello is short and the container is just the deps object.
- Duplicate-key and unknown-key messages name the fix in the first line.
- `own(x)` closed the Db after a failed migrate, with no leak. `run` returned 1 and called `onError` with a good message.
- The error `code`/`key`/`cause` fields on `ContainerError`.

I did not check the editor hover text, only the tsc output. HX is a guess.
