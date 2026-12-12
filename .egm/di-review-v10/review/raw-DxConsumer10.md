## Scorecard

| Metric            | Score                    | Evidence                                                                                                                                                                                                                                                                              | What would make it 10                                                                                                                      |
| ----------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| DX-hello          | 8                        | The README's Hello ran first time. The "end to end" example, rewritten as my own app, also ran: test override, `run` exit 0, `runMain` stopped by SIGINT, `db closed` printed once each time.                                                                                         | Hello shows only `.value` and `.class`. Add a 3-line `factory` + `runMain` hello, since that is what an Elysia developer will copy next.   |
| DX-concepts       | 5                        | The README's Terms section lists 11 terms: Registry, Container, Key, Provider, Deps object, Needs, Module, Feature module, Shared module, Host, Override, Own, Serve. Counting the factory context's `defer`/`own`/`signal` and `stop`, it is about 15 ideas before a first real app. | Cut or merge. "Feature module", "Shared module" and "Host" are one idea, "a module". "Needs" and "Deps object" can be taught by example.   |
| DX-errors         | 5 of 6 name the fix      | Quotes below.                                                                                                                                                                                                                                                                         | Mistake 5 should name the key and the fix. Mistake 4 should offer a nearest key. Mistake 3b should be a short error.                       |
| DX-runtime-errors | 8                        | A `FAIL=1` run printed `buildFailed "db": migrate boom`, with `code` and `key` set. `db closed` printed, so `own` closed the Db that failed after opening. `run` returned exit 1.                                                                                                     | The uncaught stack frame points at library internals (`throw new ContainerError`), not my `migrate`. Chain the cause in the printed stack. |
| DX-testing        | 8                        | The `override("db", {url, migrate, query})` fake compiled and ran. A missing public field is a type error.                                                                                                                                                                            | The unit-test section is clear. The "public shape" rule is easy to miss in the override section.                                           |
| HX                | about 25 minutes (guess) | Reading the README took about 10. Writing the app took about 10, mostly working out `own` versus `defer`. I spent about 5 on error messages, mostly 3b.                                                                                                                               | See findings.                                                                                                                              |

## DX-errors: first line of each tsc error

1. **Duplicate key.** `Argument of type '"a"' is not assignable to parameter of type '"a is already provided: prefix it, or override() it in tests"'.` It names the fix. ✔
2. **Wrong order.** `Argument of type '"db"' is not assignable to parameter of type '"db is already a need (read or declared): provide it before its first reader, or leave it to the host"'.` It names the fix. ✔
3. **Host missing a module's need.** `Type 'Registry<{ db: Db; logger: Logger; }, …>' is missing the following properties from type 'NeedsToProvide<{ db: Db; logger: Logger; }>': "db is read but never provided: provide it before its reader, or include() this module in a host that provides it", "logger is read…"`. It names the fix, but only after the type noise. ✔
   - **3b.** `run(registryWithNeeds)` gives a 5-line cascade through `RunSource`, `Startable` and a `start` parameter mismatch. The sentence is there, but sits inside "options" parameter noise. The README says it gives "the same sentence". ✔ (weak)
4. **Override unknown key.** `Argument of type '"dbb"' is not assignable to parameter of type '"dbb was never provided"'.` It says the problem but not the fix. The README adds "check the spelling". ✘ in the message itself.
5. **Override wrong type.** `Type 'number' is not assignable to type '(_: string) => string[]'.` It names no key and no fix. ✘
6. **Start a registry that still has needs.** `Property '"db is read but never provided: provide it before its reader, or include() this module in a host that provides it"' is missing in type 'Registry<{ db: Db; }, …>' but required in type 'NeedsToProvide<{ db: Db; }>'.` It names the fix. The `Property '"…"'` quoting is odd, and the README tells you to ignore `NeedsToProvide`. ✔
7. **Extra: `include(users).include(shared)`.** `…not assignable to parameter of type '"db is read before it is provided: include this module earlier" | "logger is read before…"'`. It names the fix. ✔

## Findings

### DX-1, Major

- **Scope:** README structure, first-use path.
- **Finding:** The README opens with Hello, then "When to use", then 13 Terms and a visibility table before the first module example. The factory and `runMain` hello, which is what an Elysia developer needs, only shows up in "End to end" at about line 250.
- **Evidence:** I made the first working runnable app after reading to line 300.
- **Fix:** Put a short Quickstart (value, class, factory, include, `runMain`) before Terms. Shrink Terms to about 6.

### DX-2, Major

- **Scope:** Error text for mistakes 4 and 5.
- **Finding:** `override` of an unknown key says only `"dbb was never provided"`, with no "did you mean". A wrong-type fake gives a bare `number is not assignable…` with no key or fix. The README documents both as footnotes.
- **Fix:** Put the key into the wrong-type message. Say `override("dbb"): no such key; keys: dbUrl | logger | db` if the type machinery allows (measure it).

### DX-3, Major

- **Scope:** `run(registryWithNeeds)` error (mistake 3b).
- **Finding:** The missing-need error becomes a 5-line `RunSource` → `Startable` → `start` options mismatch. The sentence is buried in a union on the `options` parameter.
- **Fix:** Give `run` an overload or a conditional parameter type so the first line is the "never provided" sentence, as `start()` does. Measure it first.

### DX-4, Nit

- **Scope:** Uncaught start failure stack.
- **Finding:** Under `FAIL=1` the printed `ContainerError` shows library source lines, not the factory that threw. The `cause` is not printed in the first view. The message does include `migrate boom`.
- **Fix:** Make the stack include `cause`, or put the cause stack frame first.

### DX-5, Nit

- **Scope:** `own` versus `defer`.
- **Finding:** The README table is good. In the factory I still hesitated between `own(new Db())` and just returning it. The rule "wrap in `own` only if something after construction can throw" is in a paragraph, not in the type docs.
- **Fix:** Put a one-line TSDoc on `FactoryContext.own` and `defer`.

### DX-6, Nit

- **Scope:** Type-error README entries.
- **Finding:** The README tells the reader to "ignore `NeedsToProvide`" in `Property '"…"' is missing…`. That is an admission that the quoted form is odd. It still reads well enough once told.
- **Fix:** If possible, make the sentence the property name without the `Property '"…"'` wrapper.

## Top 3 improvements

1. Move a Quickstart with `factory` and `runMain` ahead of Terms, and shrink Terms.
2. Make `override` errors (unknown key, wrong type) name the key and the fix.
3. Make `run(registryWithNeeds)` give the same one-sentence error as `start()`.

## Keep

- Needs are inferred from annotated factories and class constructors, so modules need no declaration.
- Sentence-style type errors that name the fix for duplicate key, wrong order, missing host need and include order.
- `own` closing a Db that fails after opening: `db closed` printed once on the failed start.
- `override(...)` with a public-shape fake, and `run` with an `AbortController` for process tests.
- `runMain` with `stopTimeout` worked on SIGINT, exit 0.

I did not check the later parts of types.test.ts or the Deno and Node smoke tests. My HX minutes are a guess, not a timed session.

Scratch directory `/tmp/di-review10-DxConsumer/` still exists. I did not delete it.
