# @elysian/di round 9: naming and readability review (NR)

The main problems are in the docs and the error text, not the runtime. One README section contradicts the code. One type-error sentence is wrong when a need is declared. The `/main` subpath splits imports and saves no bytes, and the type that appears in every start error uses a word that matches nothing else.

## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                       | What would make it 10                            |
| ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| NR-public-names   | 8          | 33 public names (2 entry points, `Registry` and its 7 methods, the 3 `FactoryContext` members, the `ContainerError` fields and 3 codes, 6 main types, and the option fields). 30 are easy to guess. Misses: the `@elysian/di/main` subpath (where `runMain` lives), `RunSource` (it does not say "source of what"), and the code `aborted`, which has no phase word while `buildFailed` and `disposeFailed` do. | Export `run` and `runMain` from the root (NR-3). |
| NR-internal-names | 7          | About 46 internal names. 7 misses: `#with` with a `replace` flag, `addIfNew`, `starting` (main.ts calls the same role `runAbort`), `PassedWhole`, `NotProvidedOptional`, `MissingKeys`, which users see, and sentence-returning aliases that look like key aliases (`NewKey`, `SingleKey`, `WrongType`, `OptionsBag`).                                                                                          | NR-4, NR-6, NR-8, NR-9, NR-10.                   |
| NR-readability    | 7          | Longest function: `runMain`, 49 lines with its signature (`run` 33, `buildContainer` 29). Runtime nesting is at most 3. `ClassError` nests 5 conditional levels plus 2 `OrElse` levels. 2 type tricks have no comment. The index-signature filter is written out 3 times.                                                                                                                                       | NR-7, NR-11, NR-12.                              |
| NR-consistency    | 6          | The README rollback text contradicts the code (reproduced). 2 of 15 type-error sentences have no fix clause, and 2 are missing from the README list. "before its reader" and "before its first reader" both appear. Calls are written as `include()` in some sentences and as bare `include` in others. `MissingKeys` sits next to "needs".                                                                     | NR-1, NR-2, NR-4, NR-5.                          |

## Findings

### NR-1, Major: the "When start fails" README section contradicts the code and repeats "Errors"

- **Scope:** README.md lines 204-211 against `rollBack` in container.ts.
- **Finding:** Line 210 says that when rollback hits more than one failure, the new error "keeps the first failure's code, key and cause and lists the rest", and that "with a single failure you get that error unchanged". `rollBack` actually keeps the start failure and puts every rollback dispose failure in `disposeErrors`. One rollback failure still produces a new error. Line 394 in "Errors" gets this right, so the README gives two answers. The rollback paragraph, the `own(x)` bullet and the `aborted` text are all written twice.
- **Evidence:** I ran a factory `a` with a throwing `Symbol.dispose`, followed by a throwing factory `bad`. It printed `buildFailed bad buildFailed "bad": first 1 disposeFailed "a": dispose a`, so `disposeErrors.length` is 1 and the error was not returned unchanged. The container test "a failed rollback is in disposeErrors, after the buildFailed error" asserts the same shape.
- **Fix:** Delete README lines 204-211 and leave "Errors" as the only source. The Ownership section already links to `#errors`.

### NR-2, Major: "is read before it is provided" is wrong for a declared need

- **Scope:** the `NewKey` type, second branch (`[K] extends [NamedKeys<Needs>]`).
- **Finding:** `new Registry<{ db: Db }>().class("db", Db)` reports `db is read before it is provided: provide it before its first reader, or leave it to the host`. No provider read `db`. It was declared, so neither suggested fix fits: the real fix is to remove the declaration.
- **Evidence:** a tsc probe gave `TS2345 … '"db is read before it is provided: provide it before its first reader, or leave it to the host"'`.
- **Fix:** Use one sentence that is true for both cases, for example `` `${K} is already a need (read or declared): provide it before its first reader, or leave it to the host` ``. Update the README "Type errors" line to match.

### NR-3, Major `[BREAKING]`: the `@elysian/di/main` subpath costs an extra import and saves no bytes

- **Scope:** the `exports["./main"]` entry in package.json, index.ts, the README (5 snippets import from two paths), `examples/clean-architecture/src/main.ts`, `main.test.ts`, `types.test.ts`.
- **Finding:** Readers have to learn that `run` lives under "main", a word that usually means the package entry point. main.ts imports nothing from Node and reads `process` only when `runMain` is called, so it can live in the root.
- **Evidence:** I bundled with `bun build --minify` and an entry that re-exports both files. Importing only `Registry` gave 3085 bytes with the merged root and 3085 bytes with the split root, and no `SIGTERM` or `stopTimeout` code survived. Importing `runMain` gave 4531 bytes. That other bundlers behave the same under `sideEffects: false` is `[INFERENCE]`.
- **Fix:** Export `run`, `runMain` and their types from `index.ts`, drop `./main`, and update the 5 consumers listed above.

### NR-4, Nit: `MissingKeys` appears in every start error and the README says to ignore it

- **Scope:** the `MissingKeys` type and README "Type errors" ("ignore `MissingKeys`").
- **Finding:** Users see TS2741 `…required in type 'MissingKeys<{ db: Db; }>'`. The README calls these "Needs", internally they are `Unmet`, and the sentence says "never provided": three words for one thing. If the name read as an instruction, the README would not need to explain it away.
- **Evidence:** the probe printed `required in type 'MissingKeys<{ db: Db; }>'`. With two missing keys it prints `MissingKeys<{ db: Db; } & { other: number; }>`.
- **Fix:** Rename it to `NeedsToProvide`. The type is not exported, so nothing public breaks. Then delete the "ignore `MissingKeys`" sentence from the README.

### NR-5, Nit: the error sentences break their own "problem: fix" pattern

- **Scope:** `WrongType`, the `override` key sentence, `NeverProvided` against `NewKey`, and README "Type errors".
- **Finding:**
  - 13 of 15 sentences follow `problem: fix`. `` `${K} has the wrong type for ${Who}` `` and `` `${K} was never provided` `` have no fix clause.
  - "provide it before its reader" (`NeverProvided`) and "provide it before its first reader" (`NewKey`) say the same thing differently.
  - Four sentences write the call with parentheses (`override()`, `include()`, `factory()`) and two do not ("include this module earlier", "include a shared module once").
  - "a key must be one string literal" and "then is reserved: pick another key" are not in the README "Type errors" list.
- **Fix:**
  - Change the wrong-type sentence to `` `${…} has the wrong type for ${Who}: give it the type ${Who} reads` ``. It reads correctly for both "this module" and a key.
  - Change the override sentence to `` `${K} was never provided: check the spelling` ``.
  - Use "first reader" in both places and always write `include()`.
  - Add the two missing bullets to the README.

### NR-6, Nit: alias names don't show whether they return a sentence or keys

- **Scope:** the type helpers in container.ts.
- **Finding:** Inside `ClassError`, `WrongType` returns a sentence, `OptionsBag` returns a sentence and `PassedWhole` returns keys, all side by side. `NewKey` and `SingleKey` return a sentence or `K`, but their names promise a key. `ConflictingRead` (a sentence) and `Conflicting` (keys) differ by one word. `ClassError` and `IncludeError` already use the `…Error` suffix that the others lack.
- **Fix:**
  - Add `Error` to every alias that returns a sentence: `WrongTypeError`, `ConflictingReadError`, `NeverProvidedError`, `OptionsBagError`, `ClassTakesDepsError`, `CannotStartError`.
  - Rename `NewKey` to `NewKeyOrError` and `SingleKey` to `SingleKeyOrError`.
  - Rename `PassedWhole` to `WholeArgumentKeys` and `NotProvidedOptional` to `OptionalUnprovidedKeys`.
  - This is internal only. Instantiated hovers resolve the aliases: an LSP hover on `.class("repo", Repo)` shows the resolved types, not the alias names.

### NR-7, Nit: the index-signature filter is written out three times

- **Scope:** `NamedKeys`, `Unmet` and `RequiredKeys`.
- **Finding:** The same `string extends K ? never : number extends K ? never : K` appears three times, spread over 5 to 7 lines each.
- **Evidence:** I added `type NamedKey<K> = string extends K ? never : number extends K ? never : K;` and used it in all three, in a /tmp copy.
  - `types.test.ts` still type-checks.
  - 200-step object-valued chain that adds a need at each step: 0.893/0.884 s originally against 0.887/0.893 s with the helper. Instantiations went from 1,165,742 to 1,206,446 (+3.5%).
  - 60 steps: 0.046 s against 0.047 s.
  - So the time is the same, within noise.
- **Fix:** Add `NamedKey<K>` and write `K in keyof T as NamedKey<K>`, `K extends keyof Has ? never : NamedKey<K>`, and `{} extends Pick<T, K> ? never : NamedKey<K>`. That removes about 14 lines.

### NR-8, Nit: `disposals.addIfNew(value)` hides that the value is borrowed

- **Scope:** `Disposals.addIfNew` and the `else disposals.addIfNew(value)` call in `buildKey`.
- **Finding:** "add if new" doesn't say what it adds to. A reader can take it to mean the value gets disposed. In fact it records a `value`/`override` result so that a later factory returning the same object does not dispose it. The README already has the word for this: "borrowed".
- **Fix:** Rename it to `markSeen(value): boolean` and comment the call site with "borrowed: never disposed, even if a later factory returns it". `own` keeps `if (!this.markSeen(value)) return;`.

### NR-9, Nit: `#with(key, provider, replace = false)` is a boolean trap with an XOR inside

- **Scope:** `Registry.#with`, and `this.#with(key, provider, true)` in `override`.
- **Finding:** `this.#providers.has(key) !== replace` packs two checks into one comparison, and `true` at the call site says nothing.
- **Fix:** Split it into `#add(key, provider)`, which throws when the key is already provided, and `#replace(key, provider)`, which throws when it was never provided. Both call a 1-line `#set` that copies the map. The `then` check stays in `#add`.

### NR-10, Nit: one role has two names

- **Scope:** `starting` (an `AbortController`) in container.ts and `runAbort` in main.ts.
- **Finding:** `starting` reads like a boolean, but it is the controller that aborts the start. main.ts names the same pattern `runAbort`.
- **Fix:** Rename `starting` to `startAbort`. `rollBack(failure, startAbort, disposals)` then reads correctly.

### NR-11, Nit: 2 type tricks have no "why" comment

- **Scope:** `PublicShape` and the `start` default parameter.
- **Finding:** `PublicShape` passes functions through unchanged (because `Omit` would drop call signatures) and adds `& object`. Neither is explained. The `= {} as never` default in `start` exists because the parameter type may be a sentence string, and nothing says so.
- **Fix:** Add one comment line to each: "functions stay whole: `Omit` would drop their call signature", and "`as never`: when the registry has needs, the parameter type is a sentence".

### NR-12, Nit: `runMain` is the longest function at 49 lines

- **Scope:** `runMain` in main.ts.
- **Finding:** `runMain` holds four concerns: forced exit, a one-shot deadline (`armed` plus `armStopTimeout`), signal handling, and keep-alive.
- **Fix:** Extract `stopDeadline(ms, forceExit): () => void`, which holds the `armed` flag and the `setTimeout` and keeps the "not unref'd" comment. That cuts `runMain` to about 35 lines and keeps the deadline logic in one place.

## Top 3 improvements

1. **NR-1:** delete the duplicate "When start fails" section, which documents rollback errors wrongly.
2. **NR-3:** export `run` and `runMain` from the root. Bundles stay byte-identical and the extra import path goes away.
3. **NR-2 and NR-5:** make every type-error sentence true and actionable. That covers the declared-need case, the fix clauses for the wrong-type and override sentences, and the README list.

## Keep

- The method verbs `value`, `class`, `factory`, `include`, `override` and `start` are short, easy to guess, and match the README Terms.
- `FactoryContext` with `{ signal, defer, own }`: `own` makes sense next to the README's "borrowed".
- `ContainerError` with `code`, `key` and `disposeErrors`, a message of the form `code "key": cause`, and the rule that only an `Error`'s message joins the text.
- The sentence errors: 12 of the 13 I probed say exactly what to do, and `ContainerOf` gives the same sentence as `start()`.
- The reasoning comments on `in out`, `AddNeeds`, `Flat` and the `this:` typing of `start`.
- Runtime code nests at most 3 deep, and the small helpers (`forwardAbort`, `openContext`, `disposerOf`) are well named.

I did not check signature help shown before arguments are typed (only the instantiated hover), other bundlers (esbuild, rollup) for NR-3, or the `dist/` output. NR-3 is breaking and also touches `examples/clean-architecture/src/main.ts`. The scratch directory `/tmp/di-review9-NR` has been deleted.
