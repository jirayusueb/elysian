## Scorecard

| Metric            | Score 0-10   | Measured value / evidence                                                                                                                                                                                                | What would make it 10                                                                                                                 |
| ----------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| DX-hello          | 9            | The README Hello is 8 lines and reads clearly. My app ran first try on Bun: `run` exits 0 and `runMain` stops on SIGTERM.                                                                                                | Show one `bun run` output line, and say where `@elysian/di/main` comes from in the Install section.                                   |
| DX-concepts       | 6            | 13 terms before the first realistic example: Registry, Container, Key, Provider, Deps object, Needs, Module, Shared module, Host, Override, Own, Serve, plus Startable/RunSource/Serve/ServeCleanup. See the list below. | Merge Module, Shared module and Host into one "module" idea. Introduce Needs, Own and Serve at first use, not in a glossary up front. |
| DX-errors         | 5.5/6        | Five of six first lines name the fix. The sixth names only the key. See the table below.                                                                                                                                 | Make the override-shape error say "missing public member". Add a sentence for `run(registry with needs)`.                             |
| DX-runtime-errors | 7            | A failing migrate printed `ContainerError: buildFailed "db": migrate boom`, with the cause stack below it. `db closed` printed first, so rollback worked. `run` exited 1.                                                | A missing need at runtime stays silent (see DX-RT-1).                                                                                 |
| DX-testing        | 8            | `override("db", fake)` worked. The unit-test and module-test recipes are clear.                                                                                                                                          | A required `closed` field on the fake is a surprise (DX-3).                                                                           |
| HX (guess)        | about 25 min | About 8 min on the README and glossary, 10 min on the module and need rules, 7 min on the errors.                                                                                                                        | Fewer terms, and one error table in the README.                                                                                       |

### Unsure moments while reading (before any code)

- "Module" is just `new Registry()`. I had to infer that "needs" is not something you declare.
- The README says "the host includes shared once, before the features", but nothing in the types stops a feature from doing the include itself. I was not sure whether that is allowed.
- `own` and `defer` appear in the Ownership table with no import line. They only exist in the factory context, which takes a second read to see.
- `ContainerOf<typeof fn>` and `runMain(createRegistry, …)`: I was not sure when to pass a function and when to pass a registry.
- The README says a typo in a deps property shows up "at `start()`, naming the misspelled key". I did not see that (DX-RT-1).
- The `.class(key, Cls)` rule for "one deps object" is easy to miss. I would have written `constructor(db: Db)` first.

## Findings

### DX-1, Major, `run(registry-with-needs)` error buries the fix

- **Scope:** `run(users, …)` and `users.start()`, where `users` has needs.
- **Finding:** `start()` gets a good message. `run()` gives `Argument of type 'Registry<…>' is not assignable to parameter of type 'RunSource<Container<…>>'`. The sentence only appears several indented lines down, inside "Types of parameters 'options' and 'options' are incompatible". A beginner reads the first line and sees no hint.
- **Evidence:** m6 line 3 was measured. The README admits "`run(registry)` … give the same sentence", which is not true for the first line.
- **Fix:** Add a branch to `RunSource` that is only taken when the argument has needs, so the sentence appears in the argument position. Check the cost on the 60- and 200-step chains first.

### DX-2, Major, wrong-order error names no key to move

- **Scope:** `new Registry().include(users).include(shared)`.
- **Finding:** The first line is `Argument of type 'Registry<{}, {...}>' is not assignable to parameter of type '"db is read before it is provided: include this module earlier" | "logger is read before it is provided: include this module earlier"'`. It prints the whole 3-key `Provides` type and a union of sentences. The fix is named, but the one failing line is two screens wide.
- **Evidence:** m2.
- **Fix:** Shorten the printed argument type, for example by putting the sentence first through a branded argument. [INFERENCE] This may not be controllable from the library.

### DX-3, Major, override shape error names no missing member in its first line

- **Scope:** `.override("db", { url, migrate, query })` when the fake lacks a public field.
- **Finding:** The first line is `Argument of type '{ url: string; migrate: …; query: …}' is not assignable to parameter of type 'Omit<Db, unique symbol | unique symbol> & object'`. The missing `closed` only shows on the next line. `Omit<…, unique symbol | unique symbol>` leaks an implementation detail.
- **Evidence:** m5 line 3; my first test, which had `closed` in the fake, compiled.
- **Fix:** A named alias such as `Fake<Db>` so the first line reads `…parameter of type Fake<Db>`. Or a sentence saying "fake is missing public member closed".

### DX-RT-1, Major, a missing need is silent at runtime for a class that only stores deps

- **Scope:** `(users as any).start()` on a module with needs, under Bun (untyped, as plain JavaScript would run it).
- **Finding:** `start()` resolved with no error. The `UserRepo` constructor only stores the deps object, so nothing reads `db`. The README says a typo "shows up at `start()`, naming the misspelled key"; it did not for this class.
- **Evidence:** One run printed nothing. I had deleted the scratch dir before I could re-run it, so I could not capture the exact output. Treat this as observed once.
- **Fix:** Either check at `start()` that each declared class key has a provider (but the library has no declared-need list at runtime), or reword the README to say "if a constructor or factory reads it".

### DX-4, Nit, error `key` and message do not point at the user's line

- **Scope:** `ContainerError: buildFailed "db": migrate boom`.
- **Finding:** The message is good. The first stack frame points into `container.ts:472`. The user's code only appears in the second trace.
- **Fix:** None needed. It is clear enough.

### DX-5, Nit, `dbUrl` "already provided" error does not say which side

- **Scope:** `shared.value("dbUrl", "x")` when `dbUrl` is already provided.
- **Finding:** The first line is `Argument of type '"dbUrl"' is not assignable to parameter of type '"dbUrl is already provided: prefix it, or override() it in tests"'`. It is readable, but it does not say that the second call is the clash, and the original sits earlier in the chain.
- **Fix:** Leave it. The sentence is enough.

## Errors (6 mistakes, first tsc line)

| #   | Mistake                    | First line                                                                                                                                                                                                                                                                     | Names the fix?                                                                     |
| --- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| 1   | Duplicate key              | `Argument of type '"db"' is not assignable to parameter of type '"db is already provided: prefix it, or override() it in tests"'`                                                                                                                                              | Yes                                                                                |
| 2   | Wrong order                | `…parameter of type '"db is read before it is provided: include this module earlier" \| "logger is read before…'`                                                                                                                                                              | Yes, but long                                                                      |
| 3   | Host missing a need        | `Property '"cache is read but never provided: provide it before its reader, or include() this module in a host that provides it"' is missing in type 'Registry<…>'`                                                                                                            | Yes                                                                                |
| 4   | Override of an unknown key | `Argument of type '"dbb"' is not assignable to parameter of type '"dbb was never provided"'`                                                                                                                                                                                   | Partly: it names the key, but the fix ("check the spelling") is only in the README |
| 5   | Override of the wrong type | `Type 'number' is not assignable to type '(sql: string) => string[]'` (wrong member) and `…'Omit<Db, unique symbol \| unique symbol> & object'` (missing member)                                                                                                               | The member name only shows in the line below (DX-3)                                |
| 6   | `start`/`run` with needs   | `start`: `Type 'Registry<…>' is missing the following properties from type 'MissingKeys<…>': "db is read but never provided: provide it before its reader, or include() this module in a host that provides it"`. `run`: `…not assignable to parameter of type 'RunSource<…>'` | `start` yes, `run` no (DX-1)                                                       |

So 4 of 6 name the fix in the first line (1, 2, 3, 6 via `start`), and 2 and 5 do so only partly.

## Runtime errors observed

- **Failing start:** `FAIL=1` made `migrate` throw. The output was `db closed`, then `ContainerError: buildFailed "db": migrate boom` with the cause stack. `run` exited 1. This is correct, and rollback closes the half-opened Db.
- **Stop:** `run` with `options.signal` aborted after 200 ms exited 0. `runMain` stopped on SIGTERM, the container disposed (`db closed`), and the process exited.

## Top 3 improvements

1. **`run()` with needs:** put the sentence in the argument position (DX-1). This is the only path with a hard-to-read error that users are likely to hit.
2. **Override shape error:** use a named alias so the missing member shows in the first line (DX-3).
3. **Concepts:** cut the glossary from 13 terms to about 7 by merging Module, Shared module and Host, and teaching Own and Serve at first use. Also fix or reword the "typo shows at `start()`" claim (DX-RT-1).

## Keep

- Sentence-style errors that name the key and the fix.
- Rollback that disposes the half-opened Db on a failed start. It worked as the README claims.
- `override()` with a plain object and checked shape. It was a one-line test swap.
- `runMain` plus `run` with an abortable signal.

Not checked: Node and Deno runtimes, and any of the type-level performance chains (out of scope for this persona). The scratch dir `/tmp/di-review9-DxConsumer` is deleted.
