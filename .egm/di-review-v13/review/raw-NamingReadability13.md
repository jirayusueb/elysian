# @elysian/di review, round 13: names and readability (NR)

The names are mostly good. I found two Major issues that users can see: the error for a declared need says the key "is read" when nothing reads it, and the exported `Startable` type is not used by any signature, so hovers show an internal name instead. Inside `diagnostics.ts`, the type names don't tell you which types return key sets and which return error sentences.

## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | What would make it 10 |
| ----------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| NR-public-names   | 8          | 35 public names: 6 root exports, 6 Registry methods, 3 context members, 4 ContainerError fields, 3 codes, 8 `/main` exports, 5 run options. **32/35 guessable (91%).** Misses: `Startable` (exported, used by no signature; the `RunSource` hover prints `AnyStartable`), `own` (the platform word is `DisposableStack.use`), `source`/`RunSource` (nearly always a registry, and the name does not say so).                                                                                                                                                                                                                             | NR-2, NR-7.           |
| NR-internal-names | 6          | Runtime names are clear: `Disposals.borrow/own/defer/disposeAll`, `forwardAbort`, `rollBack`, `disposeOnce`, `buildKey`, `untilAborted`. The 36 type names in `diagnostics.ts` follow two conventions, each only half applied (`…Keys`, `…Error`). About 11 names mislead or collide: `Conflicting`/`ConflictingRead`, `Mismatched`/`WrongType`, `PassedWhole`, `OptionsBag`, `GenericRegistry`, `ClassTakesDeps`, `AnyKey`, `ContainerFrom` beside `ContainerOf`, `RunSourceOf`, and the `NeverProvided`/`CannotStart`/`UnmetNeeds` triad. 20 of the 36 are `export`ed but used only inside the file.                                   | NR-4, NR-3.           |
| NR-readability    | 7          | Longest function: `run`, main.ts:65-104, 40 lines with the overload (35 for the body). Next are `withStopTimeout` (30) and `include`, `buildContainer`, `buildKey` (29 each). Deepest block nesting is 3 (`buildContainer` try>for>if; `withStopTimeout` function>arm>setTimeout callback). Deepest types: `ConcreteClassError` has 4 nested conditionals plus 2 nested `OrElse`, and `NewKey` has 4. Comment density 18-29% of non-blank lines. 3 uncommented type tricks: `PublicShape`'s `& object` (diagnostics.ts:10), the `(stop: never)` match in `StartableOf` (main.ts:15), and what `FactoryDeps` (diagnostics.ts:121) is for. | NR-5, NR-6.           |
| NR-consistency    | 7          | Most concepts get one word: borrow/own/defer, need/host/module, the platform "abort" mapped to "stop" in `run`, and "got \<type\>" at the end of every TypeError. Four breaks: declared needs are called "read" in the start error (NR-1); "unmet" in tests and the type name vs "never provided" in messages; the README says `Startable` but hovers say `AnyStartable`; `ContainerOf` vs `ContainerFrom`. The test helpers `boom` and `resource` have different signatures in the two test files.                                                                                                                                      | NR-1, NR-2, NR-9.     |

## Findings

### NR-1, Major

- **Scope:** diagnostics.ts:256,260; README.md:499,501; types.test.ts:125,576,597,599,603,656,686,688,705.
- **Finding:** A need that is declared but never read still gets the error "db **is read** but never provided". `UnmetNeeds` builds this sentence for every required need, read or declared. Other messages already say "(read or declared)", so this one is the odd one out. The README makes the same mistake twice: line 499 says "`Needs` are the keys its providers read that nothing provided", and the Terms entry for Provider says it "takes one deps object", which is wrong for `value`.
- **Evidence:** `new Registry<{ db: Db }>().start()` gives `TS2741: Property '"db is read but never provided: …"' is missing in type 'Registry<{ db: Db; }, {}>'`. For seven declared keys the error lists seven "is read" sentences.
- **Fix:** `${K} is needed but never provided: provide it before its first reader, or include() this module in a host that provides it`. "needed" matches `Needs` and `UnmetNeeds`. Update the 9 assertions in types.test.ts and the 2 README lines.
- **[BREAKING]** (type-level text only). Migration: replace `is read but never provided` with `is needed but never provided` in pinned type assertions.

### NR-2, Major

- **Scope:** main.ts:3-12; README.md:382,529.
- **Finding:** The exported generic `Startable<C>` is used by no signature. `RunSource` is built from the unexported `AnyStartable`, so the hover and `dist/main.d.ts:11` show a name users cannot import. Meanwhile the README tells them `source` is a `Startable`.
- **Evidence:** LSP hover on `RunSource` prints `type RunSource = AnyStartable | ((stop: (error?: unknown) => void) => AnyStartable)`. A grep for `Startable\b` outside `AnyStartable` finds only main.ts:4 and the README.
- **Fix:** Delete the interface. Rename `AnyStartable` to an exported `Startable = { start(...args: any): Promise<AsyncDisposable> }` and give it the JSDoc. Probe on a scratch copy: the three test files type-check (exit 0), and the error texts in a 12-case probe are byte-identical.
- **[BREAKING]** Migration: `Startable<C>` becomes `Startable`.

### NR-3, Nit

- **Scope:** main.ts:19,36-38.
- **Finding:** `RunSourceOf` writes `OrElse` out by hand. That makes `diagnostics.ts` and `main.ts` use two idioms for "the sentence, else the accepted type". `ContainerFrom` names the same idea as the public `ContainerOf` with a different suffix.
- **Evidence:** main.ts:36-38 is `[X] extends [never] ? S : X`, which is exactly `OrElse<X, S>` (diagnostics.ts:24).
- **Fix:** `type RunSourceOf<S> = OrElse<NeedsSentence<StartableOf<S>>, S>;` (type-only import, no bundle cost; probe: tests exit 0, identical errors). Rename `ContainerFrom` to `ContainerOfSource`.

### NR-4, Major

- **Scope:** diagnostics.ts, the whole file (36 types).
- **Finding:** The names do not say what a type returns. `Conflicting` (keys, :134) sits next to `ConflictingRead` (a sentence, :131). `Mismatched` (keys, :156) sits next to `WrongType` (a sentence, :164). `PassedWhole` returns keys (:243) while `OptionsBag` returns a sentence (:234). `GenericRegistry` and `ClassTakesDeps` (:194,196) are sentence constants but read like type names. `AnyKey` (:56) reads like "a key of `any`" but is the distributive `keyof`. Both conventions already exist in part: `NamedKeys`/`RequiredKeys` for key sets, `IncludeError`/`ClassError` for sentences. Separately, 20 of the 36 types are `export`ed but used only inside the file, so `container.ts`'s import list no longer shows what the file offers.
- **Evidence:** File line numbers above. Probe: removing `export` from the 20 file-local types keeps the tests at exit 0, and `tsc --declaration --isolatedDeclarations` still emits.
- **Fix:**
  - Key sets get `…Keys`: `ConflictingKeys`, `MismatchedKeys`, `PassedWholeKeys`, `UnprovidedOptionalKeys`, `RepeatedKeys`, `UnionKeys` (was `AnyKey`).
  - Sentences get `…Error`: `ConflictingReadError`, `WrongTypeError`, `OptionsBagError`, `GenericRegistryError`, `ClassTakesDepsError`, `UnmetNeedError` (was `NeverProvided`), `UnmetNeedsError` (was `CannotStart`).
  - Keep `UnmetNeeds`: users see it in TS2741.
  - Drop `export` on the 20 file-local types.
  - Internal only. The one user-visible name, `NewKey<"z", N, P>`, is printed in generic-registry errors, so if it is renamed, update README.md:506,583.

### NR-5, Nit

- **Scope:** diagnostics.ts:207-228.
- **Finding:** `ConcreteClassError` infers `D` a second time even though `DepsOf` (:201) already does. It then repeats `NonNullable<D>` 6 times and `PassedWhole<Has, NonNullable<D>>` twice.
- **Evidence:** Probe rewrite: `ClassError` passes `DepsOf<C>`, and `ConcreteClassError<Has, D, K>` uses `[D] extends [Iterable<unknown>]` and `[D] extends [object]`. Tests exit 0, error texts are identical. The 200-key mixed chain (shape 3) went from 569,081 to 557,310 instantiations (-2%); check time 0.251 s vs 0.256 s, within noise.
- **Fix:** Apply that rewrite (17 lines instead of 23).

### NR-6, Nit

- **Scope:** diagnostics.ts:10.
- **Finding:** The `& object` in `PublicShape` has no comment and no test. It is what rejects `override("e", 1)` when `e` is a class with no public members, because `Omit<Empty, Disposers>` is `{}`. It also appears in every `override` hover: `value: Omit<Db, Disposers> & object`.
- **Evidence:** Removing `& object` keeps all three test files passing (exit 0). With it, `override("e", 1)` fails with "Type 'number' is not assignable to type 'object'". Without it, that line compiles.
- **Fix:** Add a one-line comment ("an empty class's `{}` would accept a primitive") and a `// @ts-expect-error` case in types.test.ts.

### NR-7, Nit

- **Scope:** container.ts:27-31.
- **Finding:** `defer` is the platform word (`DisposableStack.defer`). `own` does what `DisposableStack.use` does, but the JSDoc does not say so, so a reader who knows `await using` cannot map it.
- **Evidence:** container.ts:26 vs :31. `own` disposes the value with its own disposer if it has one, like `use`.
- **Fix:** Add one JSDoc line: "Like `DisposableStack.use`; named `own` so it does not read as Elysia's `.use()`." Keep the name.

### NR-8, Nit

- **Scope:** main.ts:12,142,156,160; README.md:391.
- **Finding:** The `stop` callback type `(error?: unknown) => void` is written out 5 times. A module that declares `stop` has to copy it by hand.
- **Evidence:** grep finds 4 copies in main.ts and 1 in the README queue example.
- **Fix:** Add `type Stop = (error?: unknown) => void` in main.ts. Exporting it, for `new Registry<{ stop: Stop }>()`, is optional.

### NR-9, Nit

- **Scope:** main.test.ts:154,158 vs container.test.ts:40,45.
- **Finding:** The test helpers `boom` and `resource` share names across the two files but have different signatures. In container.test.ts, `boom` is a thrower `(): never`; in main.test.ts, `boom(message)` returns a thrower. `resource` returns an object with a `name` field in one file and without it in the other.
- **Evidence:** The cited lines.
- **Fix:** Rename the main.test.ts helper to `throws(message)`.

## Top 3 improvements

1. **NR-1:** fix the "is read but never provided" sentence so declared needs get a true message. It is the error users of declared needs see most.
2. **NR-2:** fold `AnyStartable` into one exported `Startable`, so hovers, `.d.ts` and README use one name.
3. **NR-4:** apply the `…Keys`/`…Error` convention and drop the 20 file-local exports in `diagnostics.ts`, so a maintainer can tell a key set from a message by its name.

## Keep

- The verbs `value`/`class`/`factory`/`include`/`override`/`start`, and the names `Registry`, `Container`, `ContainerOf`, `FactoryContext`.
- Type errors that are sentences naming the fix (the `OrElse` parameter technique), and the `Disposers` alias so hovers print it by name.
- One `ContainerError` with `code`/`key`/`disposeErrors`, and every misuse TypeError ending "got \<type\>".
- The borrow/own/defer vocabulary, shared by the README, `FactoryContext` and `Disposals`.
- `run`/`runMain`, `stopTimeout`, `stopSignals`, `onError`.
- `Needs`/`Provides` as plain per-step intersections. Do not flatten per step: past rounds recorded TS2589 and exponential checks when they were flattened.

I did not check tree shaking, runtime behaviour, the Node/Deno smoke tests or the four-shape benchmark beyond shape 3. All rename proposals were checked by type-check probes only; nothing was run, and the scratch dir under `/tmp` is deleted.
