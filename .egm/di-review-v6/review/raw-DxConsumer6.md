## Scorecard

| Metric            | Score 0-10                                       | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                        | What would make it 10                                                                                                                                                           |
| ----------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DX-hello          | 8                                                | The Hello example is 8 lines and reads clearly. I wrote `app.ts` from the README and it type-checked on the first try (0 tsc errors). I paused once at "Register dependencies first: a class sees only the keys registered before it". The `{ name: string }` deps shape is not obvious until the next sentence.                                                                                 | Show a one-line `// deps keys = property names` comment inside the Hello code.                                                                                                  |
| DX-concepts       | 6                                                | I count about 14 terms to learn: Registry, Container, Deps object, Key, Provider, Module, host, need, owned, borrowed, Signals, `defer`, `own`, `override`, `Startable`/`RunSource`/`Serve`/`StopServing`. The Terms section lists "Signals" and "Owned/borrowed", but `defer`/`own` are only explained further down.                                                                            | Cut the first-hour set to 6: Registry, `.value`/`.class`/`.factory`, container, module, `override`, `runMain`. Move `own`/`defer`/signals/`Startable` to an "Advanced" section. |
| DX-errors         | 5/6 name the fix (7 of the 8 error probes I ran) | Quotes are below.                                                                                                                                                                                                                                                                                                                                                                                | Make the `override` wrong-type error name the key. Name a fix in the "module cannot start" error.                                                                               |
| DX-runtime-errors | 8                                                | `ContainerError buildFailed "db": migrate boom`, with `code=buildFailed`, `key=db`, `cause.message="migrate boom"`, `disposeErrors=[]`. It names the key and the real cause. The Db opened before `migrate` threw, and `own()` disposed it. I did not verify the disposal beyond the README claim. Gap: a bare `bun run` crash prints the Bun stack from `container.ts#L295` before the message. | Print the `cause` stack, not the library's `throw` site, or document `error.cause` for logging.                                                                                 |
| DX-testing        | 7                                                | `.override("db", {url, closed, migrate, query})` type-checked. A fake that skips `migrate` or `closed` would fail, so the "full public shape" rule applies. A fake needs `url`, `closed`, `migrate` and `query`: 4 members to fake a Db with 1 method I care about. That costs time.                                                                                                             | Allow a `DeepPartial`/`Partial` fake with an explicit opt-in, or document `Pick<>` deps types as the main path, which the README does only for unit tests.                      |
| HX                | about 25 min friction (guess)                    | About 10 min on the `own`/`defer` distinction and the "factory returns the resource" rule. About 5 min working out how the module alias and shared `db` fit together. About 5 min on `runMain`'s source form (`createRegistry` function vs a registry). About 5 min on the override public-shape rule.                                                                                           | One end-to-end example app in the README: config, a Db whose setup can fail, two modules sharing a logger, a test override, `runMain`. It is the same shape as my `app.ts`.     |

**DX-errors, first line of each tsc error:**

1. **Duplicate key.** `Argument of type '"db"' is not assignable to parameter of type '"db is already provided: prefix it, or override() it in tests"'`. It names the fix: yes.
2. **Wrong order or missing dep.** `Argument of type 'typeof Repo' is not assignable to parameter of type '"provide db before repo"'`. It names the fix: yes.
3. **Module needs a key the host lacks.** `Argument of type 'Registry<{ db: Db; }, Entry<"r", Repo>>' is not assignable to parameter of type '"provide db before this module"'`. It names the fix: yes. The argument type text is noisy.
4. **Override of an unknown key.** `Argument of type '"nope"' is not assignable to parameter of type '"nope was never provided"'`. It names the fix: partly. It says what is wrong but not "check the spelling" (the README does).
5. **Override with the wrong type.** `Type 'string' is not assignable to type 'number'`. It names the fix: no. It does not name the key or the member. Tsc's position column points at the member, so an editor shows it in place. The README's quoted `number is not assignable to () => string` is not what tsc printed here. That was my small `q(){return 1}` case, but the README promise "with the fix in the message" does not hold.
6. **Start a module.** `The 'this' context of type 'Registry<{ db: Db; }, …>' is not assignable to method's 'this' of type 'Registry<{}, …> & "a module cannot start: include() it in a Registry"'`. It names the fix: yes, but the message is buried in a long chain, and the text I quote is in the first line only partly.

Extra: the same module included twice reports `Argument … is not assignable to parameter of type '"r is already provided"'`, with no fix named. Providing the same key again with a different class (a plain extra key) raised no error, as it should.

## Findings

### DX-1, Major

- **Scope:** type-level errors for `override`.
- **Finding:** a wrong-type override does not name the key or the expected type.
- **Evidence:** m5.ts: `error TS2322: Type 'string' is not assignable to type 'number'.` Source `.override("db",{q:()=>"s"})`.
- **Fix:** none needed for the message text, since TS owns it. Better to put the key in the parameter type so tsc reports `Type '() => string' is not assignable to type '() => number'` on the `db` member, or document that the error is at the member.

### DX-2, Major

- **Scope:** README Terms/concepts.
- **Finding:** the first-hour learner has too many concepts before the first useful app (about 14 terms listed above).
- **Evidence:** the "Terms" section defines Signals, Owned/borrowed and Deps object before the "How it works" table introduces `defer` and `own`.
- **Fix:** an "Advanced" split as in the scorecard.

### DX-3, Major

- **Scope:** README is missing one realistic full example.
- **Finding:** `Db` with failing async setup, shared logger across two modules, test override and `runMain` are all documented separately, so I assembled them by hand. It worked because the pieces compose, but I had to guess that `base` must be included before `users`.
- **Evidence:** my `app.ts` compiles with `.include(base).include(users).include(orders)`.
- **Fix:** one 40-line walkthrough in the README.

### DX-4, Nit

- **Scope:** runtime error output.
- **Finding:** an uncaught `ContainerError` from `bun run` prints the library `throw` site (`container.ts:295`) first, and the user's `migrate boom` stack only through `cause`.
- **Evidence:** the first lines of `bun run app.ts` output show `container.ts` source around `throw new ContainerError(code, key, cause)`.
- **Fix:** note in the README that logging should print `error.cause`, or keep the cause stack.

### DX-5, Nit

- **Scope:** README override text.
- **Finding:** the quoted error `number is not assignable to () => string` is not the message tsc printed for my case (`Type 'string' is not assignable to type 'number'`).
- **Evidence:** m5.ts versus README "Two mistakes fail at compile time".
- **Fix:** paste a real tsc line.

### DX-6, Nit

- **Scope:** README override section on fake size.
- **Finding:** an e2e fake must carry every public member, including data fields. A fake for a real `Db` needed 4 members.
- **Evidence:** `app.ts` bottom `override("db", {...})`.
- **Fix:** recommend typing deps as `Pick<Db, "query">`, so the override fake needs only what consumers read. I did not test whether `override` then accepts a smaller fake, so this is a guess.

## Top 3 improvements

1. Add one runnable end-to-end example (DX-3).
2. Split beginner and advanced concepts (DX-2).
3. Make the override wrong-type error name the key, and paste real tsc output into the README (DX-1, DX-5).

## Keep

- Plain `new Registry().class(...)` with deps typed from constructors; no tokens.
- Type errors that carry the fix as a string literal ("provide db before repo", "db is already provided: …").
- `ContainerError` with `code`/`key`/`cause`, and `own()` rolling back a half-built Db.
- `runMain(createRegistry, serve)` as a single entry point.

I skipped a Node/Deno run and did not check what happens when a factory fails during `runMain` (exit code). Scratch files are in `/tmp/di-review6-DxConsumer/`.
