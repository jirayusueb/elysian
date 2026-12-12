# NR review, round 10 (`@elysian/di`): naming and readability

I found no runtime bugs. One type error gives a wrong reason and a fix nobody can apply (NR-1). The other findings are about naming and readability. Every finding below was reproduced with tsc 7.0.2 against the real `src`, or with `bun test` against a scratch copy (74 of 74 container tests pass). The scratch directory `/tmp/di-review10-NR` is deleted.

## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | What would make it 10                                                                                                                |
| ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| NR-public-names   | 8.5        | 30 of 33 public names guessable (91%). **Misses:** `Serve` (a verb used as a type name), `RunSource` (says nothing about the `(stop) => startable` form), `own` (the platform `DisposableStack` calls this `use`; `defer` already matches the platform). Guessable: `Registry`, `value`, `class`, `factory`, `include`, `override`, `start`, `Container`, `ContainerOf`, `FactoryContext`, `signal`, `defer`, `ContainerError`, `ContainerErrorCode`, `code`, `key`, `disposeErrors`, `buildFailed`, `aborted`, `disposeFailed`, `run`, `runMain`, `Startable`, `ServeCleanup`, `RunOptions`, `RunMainOptions`, `onError`, `stopTimeout`, `stopSignals`.        | `own` is an owner decision, so I am not reversing it. The other two misses are not worth breaking the API for. Close to the ceiling. |
| NR-internal-names | 7.5        | About 58 of 68 internal names are clear (85%). **Misses:** you cannot tell from the name whether a type returns key names or an error sentence (`Mismatched`, `Conflicting`, `PassedWhole`, `NotProvidedOptional` return key names; `OptionsBag`, `WrongType`, `NeverProvided`, `CannotStart`, `ClassTakesDeps`, `ConflictingRead` return sentences). Also `NeedsToProvide`, `addIfNew` (it marks a value as seen and adds no disposer), `containerKey` (a boolean named like a key), and `Provider.owned`, which also decides whether a provider gets a copy of the deps.                                                                                      | NR-3, NR-4 and NR-5                                                                                                                  |
| NR-readability    | 7          | **Longest function:** `run` in main.ts, lines 40-79, 40 lines with 4 closures. **Longest signature:** `factory` in container.ts, lines 289-305, 17 lines with a 3-level conditional written inline in the return type. **Longest type:** `ClassError`, lines 179-196, conditionals nested 4 deep (`NewKey` is also 4 deep). **Uncommented type tricks:** `-?` 3 times (`Conflicting`, `Mismatched`, `PassedWhole`), a trailing `& string` 4 times, `string & {}` in `override` (the comment covers completions, not the trick), and the `ConflictingRead` pass-through in `NeverProvided`. **Removable trick:** the boxed `[built[key]] = await buildKey(...)`. | NR-2 and NR-5, plus one-line comments on `-?` and `& string`                                                                         |
| NR-consistency    | 7.5        | The same mistake (providing a key after something reads it) gets two different sentences, and the `include` one is wrong for declared needs (NR-1). The runtime TypeErrors drop the fix clause that the matching type errors give (NR-6). "code" means both the exit code `0 \| 1` and `ContainerError.code`, but context keeps them apart. The README, terms, tests and API otherwise use one word per concept: deps object, need, module, host, own, serve.                                                                                                                                                                                                   | NR-1 and NR-6                                                                                                                        |

## Findings

### NR-1, Major: the include error says "read" for a declared need and asks for an impossible fix

- **Scope:** `IncludeError`, container.ts:166; README.md:370.
- **Finding:** `new Registry<{ db: Db }>().include(new Registry().class("db", Db))` fails with `db is read before it is provided: include this module earlier`. Nothing reads `db` here; it is only declared. A module also cannot be included earlier than the declaration on `new Registry<…>()`. The same mistake made with a single provider already gets the correct sentence: `db is already a need (read or declared): provide it before its first reader, or leave it to the host`.
- **Evidence:** tsc output `p3.ts(5,36): … parameter of type '"db is read before it is provided: include this module earlier"'`. After the fix below, both the declared case and the read case print the new sentence, and `types.test.ts` still type-checks.
- **Fix:** change line 166 to `` `${keyof ModuleProvides & NamedKeys<Needs> & string} is already a need (read or declared): include this module before its first reader, or leave it to the host` `` and update README.md:370. This only changes the message text; there is no type-level cost.

### NR-2, Nit: drop the boxed return of `buildKey`

- **Scope:** container.ts lines 390-396 and 459-486.
- **Finding:** `buildKey` returns `readonly [unknown]` so that an async function does not adopt a thenable, and the caller destructures it with `[built[key]] = await buildKey(...)`. That needs a comment and a box, yet `buildKey` already receives `built`.
- **Evidence:** I made `buildKey` return `Promise<void>`, typed its `built` parameter as `Record<string, unknown>`, and wrote `built[key] = value` in place of `return [value]`. All 74 container tests pass, including "the class instance is not awaited even with a then method", and tsc is clean.
- **Fix:** write the value into `built` inside `buildKey`, call it as `await buildKey(key, provider, built, startAbort.signal, disposals);`, and delete the "Boxed" comment. Net about -8 lines.

### NR-3, Nit: replace the two `Provider` booleans with one `kind`

- **Scope:** `Provider` at container.ts:236-241; `buildKey` lines 472-479; the 4 places that create providers.
- **Finding:** `owned` decides three things: who disposes the value, whether the provider gets a copy of the deps (`provider.owned ? copy : built`), and, together with `awaits`, which method made the provider. The deps-copy condition reads as "an owned value reads deps", which is not the reason.
- **Evidence:** I replaced both flags with `kind: "value" | "class" | "factory"`, and used `kind === "value"` for "no deps copy, never disposed" and `kind === "factory"` for "awaited". All 74 tests pass and tsc is clean; container.ts goes from 562 to 555 lines. `override` needs `const provider: Provider = …`, otherwise `kind` widens to `string`.
- **Fix:** as above. Internal only.

### NR-4, Nit: rename the type names that show up in error text

- **Scope:** `NeedsToProvide` (container.ts:231), `PublicShape`.
- **Finding:** The error users meet most often ends with `but required in type 'NeedsToProvide<{ db: Db; }>'`, and the README has to say "ignore `NeedsToProvide`". A wrong-shape `override` prints `Omit<Db, unique symbol | unique symbol> & object`.
- **Evidence:** p1.ts(17) shows the `NeedsToProvide` text. In a probe, a named alias `type Disposers = typeof Symbol.dispose | typeof Symbol.asyncDispose` made tsc print `Omit<Db, Disposers> & object`.
- **Fix:** rename `NeedsToProvide` to `UnmetNeeds`, which reuses the existing "Unmet" word, and drop "ignore NeedsToProvide" from the README. Extract `Disposers` for `PublicShape`. Both are alias names only, with no structural change.

### NR-5, Nit: show in each internal type's name whether it returns key names or a sentence

- **Scope:** container.ts lines 112-233.
- **Finding:** `OrElse<OptionsBag<Has, D>, `${PassedWhole<Has, D>} would be…`>` looks parallel, but `OptionsBag` returns a sentence and `PassedWhole` returns key names. The code already has both conventions half-applied: `RequiredKeys`/`NamedKeys` for key names, `IncludeError`/`ClassError` for sentences.
- **Fix:** use `…Keys` for `MismatchedKeys`, `ConflictingKeys`, `PassedWholeKeys` and `UnprovidedOptionalKeys`. Use `…Error` for `WrongTypeError`, `ConflictingReadError`, `NeverProvidedError`, `StartError`, `ClassTakesDepsError` and `OptionsBagError`. Also extract the inline conditional in `factory`'s return type into a named `type FactoryNeeds<Needs, Provides, D>`, which shortens the signature to 9 lines. I measured it on the three required shapes (two runs each):

| Shape                                          | Before                                | After                                 |
| ---------------------------------------------- | ------------------------------------- | ------------------------------------- |
| 60-step chain                                  | 114,841 instantiations, 0.045-0.048 s | 115,043 instantiations, 0.045-0.047 s |
| 200-step chain                                 | 1,011,681 instantiations, 0.81-0.83 s | 1,012,163 instantiations, 0.81-0.85 s |
| 200-key mixed chain                            | 414,907 instantiations, 0.44-0.45 s   | 442,646 instantiations, 0.45 s        |
| Module with 2 needs + 20 unannotated factories | 21,515 instantiations, 0.006 s        | 22,423 instantiations, 0.006-0.007 s  |

Time stays within noise; instantiations rise by up to 7%. `types.test.ts` passes on the changed copy.

### NR-6, Nit: the runtime TypeErrors drop the fix clause the type errors give

- **Scope:** `#add` and `override` in container.ts:331-371.
- **Finding:** plain-JavaScript users get `"a" is already provided`, while TypeScript users get `a is already provided: prefix it, or override() it in tests`. Same for `"b" was never provided`.
- **Fix:** append the same fix clauses to the TypeError messages. Keep the quotes around keys: quotes inside a string-literal type print escaped, so the unquoted type sentences are correct as they are.

### NR-7, Nit: two internal names describe the wrong thing

- **Scope:** `Disposals.addIfNew` at container.ts:523; `containerKey` at main.ts:70.
- **Finding:** `addIfNew` records a value as seen and never adds a disposer; at line 479 its result is thrown away. `containerKey` is a boolean.
- **Fix:** rename them to `markSeen` (returning true the first time) and `isContainerKey`, or better `leftToContainer`.

## Top 3 improvements

1. **NR-1:** correct the include sentence for declared needs, so one mistake gets one sentence.
2. **NR-2 and NR-3:** remove the boxed `buildKey` return and replace the two flags with one `kind`. The build path loses two tricks, and the 74 tests already prove both changes.
3. **NR-4 and NR-5:** rename the aliases that surface in error text (`UnmetNeeds`, `Disposers`), and name every internal type by whether it returns key names or a sentence.

## Keep

- The method names `value`/`class`/`factory`/`include`/`override`/`start`: one word each, and they read as the README's "provider" term.
- The sentence-style errors: every probed one names the key and the fix, for example `db has the wrong type for repo`, `a class takes one deps object: wrap it in factory()`, `b was never provided`.
- What a user sees on hover is clean: `Registry<{}, { readonly db: Db; } & { readonly x: string; }>` and `Container<{ readonly greeter: Greeter; readonly name: string; }>`. No internal alias leaks into a successful hover.
- The `stop…` family (`stop`, `stopTimeout`, `stopSignals`), and `defer`, which matches `DisposableStack.defer`.
- The glossary in the README "Terms" section matches the code and the tests term for term.
- Tree shaking works: `main.js` imports only `isAbort` from the shared `errors.js` chunk, and `sideEffects: false` is set.

I did not review `test/fixtures` or `node-smoke.mjs`, and I did not run the Node or Deno smoke tests. Only NR-1 is a correctness issue, and it affects only the text of a compile-time message.
