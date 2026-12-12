> `NamingReadability8` is running a newer turn. The output below is from its PREVIOUS run (published 6.2s ago), not the current one. Live progress: `history://NamingReadability8`; its next result auto-delivers to its owner.# @elysian/di v8 review: names and readability

The names are clear and consistently used, and tsc hovers resolve to readable flat types. Most problems are in the text users read: the published `.d.ts` loses all 41 comments that explain the type tricks, and the error sentences use different words from the README. None of the findings blocks a merge.

## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | What would make it 10                                                       |
| ----------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| NR-public-names   | 9          | I count 33 public names: 6 exports, 6 methods, `signal`/`defer`/`own`, `code`/`key`/`disposeErrors` and the 3 codes, 8 names in `/main`, and 4 options. 31 of 33 (94%) are guessable. The 2 misses: `RunSource` ("source" is vague; the hover shows `source: RunSource<Container<…>>`, which hides `(stop) => …`), and the `/main` subpath also holds `run`, which never touches `process`. `defer` uses the same word as `DisposableStack.defer`, which is good.                                                                                                   | Give `RunSource` a clearer name or inline it, so the hover shows the union. |
| NR-internal-names | 8          | 40 of 44 internal names (~91%) read without help. Misses: `Known`, `ClassTakesDeps`, `NotProvidedOptional`, `addIfNew`, plus the boolean flag in `#with(key, provider, true)`.                                                                                                                                                                                                                                                                                                                                                                                      | Fix NR-5.                                                                   |
| NR-readability    | 8          | Longest function: `runMain`, 45 lines with its signature (main.ts:111-155). Next: `run` 33, `buildContainer` 28. Maximum nesting is 3. Tricks in the source with no comment: 3 (`has(key) !== replace` as an XOR, the trailing `& string` in `Mismatched`/`NotProvidedOptional`, and `...args: never`). In the shipped `dist/index.d.ts`, all 41 `//` comments are gone (0 left).                                                                                                                                                                                   | Fix NR-1.                                                                   |
| NR-consistency    | 7          | The words are disciplined. Across README and src there are 0 hits for teardown, release, mock, stub, cancel and shutdown. Drifts: the error sentences say "this registry in one that does" but the README says host/module; `include()` and `include` both appear in sentences; the README claims "every mistake names its fix", but 3 of its own bullets don't; the README says the list is cut "past four", but tsc cuts it past five; `Container<P>` in code is `Container<Provides>` in the README; the code says "deadline" where the option is `stopTimeout`. | Fix NR-2, NR-4, NR-6 and NR-7.                                              |

## Findings

### NR-1, Major

- **Scope:** `container.ts:28-151` and the published `dist/index.d.ts`.
- **Finding:** Every explanation of the type tricks is a `//` comment, and the d.ts bundler removes those. A user who uses Go to Definition on `.class` or `.start` lands on lines like `type SingleKey<K extends string, A = K> = {} extends Record<K, 0> ? …`, `0 extends 1 & D`, and the union-to-intersection in `NeedsOf`, with no explanation. These are the same aliases that appear in their errors (`MissingKeys<{ db: Db; }>`).
- **Evidence:** `grep -c '^ *//' src/container.ts` gives 41. In `dist/index.d.ts`, `grep -c '^//'` gives 0, and only 15 `/**` blocks remain. A JSDoc on an alias that is not exported does survive: `Container` and `FactoryContext` keep theirs at d.ts:1-14.
- **Fix:** Turn each alias's comment into `/** … */` above the alias, for example `/** \`A\` unless it is never, then \`B\`: an error sentence, or the next check. */ type OrElse<A, B> = …`. Move the comments that sit inside `NewKey`'s branches up into its JSDoc. This adds a few hundred bytes to the d.ts and nothing at runtime.

### NR-2, Major

- **Scope:** The `NeverProvided` sentence (`container.ts:145-146`), the `IncludeError` sentences, and the README section "Type errors".
- **Finding:** The most common v8 error says "include() this registry in one that does". The README defines **Module** and **Host** for exactly this case, and the sentence uses neither word. Within the sentences, `include()` has parentheses in one place and none in another ("include this module earlier"). The README's opening claim, "Every mistake the types catch names its fix", is contradicted by three of its own bullets: `Property 'db' does not exist on type 'Readonly<{}>'`, `db has the wrong type for repo`, and `nope was never provided`. The 74-character fix tail is also repeated once per missing key.
- **Evidence:** I ran a probe through tsc. A registry with 7 needs gives TS2740 with the full sentence printed 4 times before "and 3 more". A single missing need gives a 250-character TS2741.
- **Fix:** Change the template to `${K} is read but never provided: provide it earlier, or include this module in a host that does`, and drop the `()` from `include()` and `override()` in all the sentences. In the README, change "Every mistake…" to "Most mistakes the types catch name their fix".

### NR-3, Nit `[BREAKING]` (message text only)

- **Scope:** `errors.ts:17` (the message format).
- **Finding:** Every message starts with the camelCase code: `buildFailed "db": boom`. For `aborted`, the key is "the next key not built", so `aborted "next": stop` reads as if the `next` factory aborted, when it never ran. The code is already in `.code`, so the message can be written for a person.
- **Evidence:** The `describe("messages")` cases in `container.test.ts` pin `'aborted "next": stop'` and `'aborted "a": stop'` for a start that was aborted before any key was built.
- **Fix:** Use one sentence per code: `could not build "db": boom`, `start aborted before "next": stop`, `start aborted after the last key`, `could not dispose "a": boom`. Update the cases in `messages` to match.

### NR-4, Nit

- **Scope:** README, "Type errors", first bullet.
- **Finding:** The README says "past four tsc shortens the list with 'and N more'". That is wrong.
- **Evidence:** I measured it. With 5 missing keys, TS2739 lists all 5. With 7, TS2740 lists 4 and then "and 3 more".
- **Fix:** Change it to "past five".

### NR-5, Nit

- **Scope:** Internal names in `container.ts`.
- **Finding:** Four names don't say what they mean:
  - `Known<Needs, Provides>` means "what the next provider can read". `Visible` says that.
  - `ClassTakesDeps` reads like a yes/no check, but it is an error sentence. The other error aliases are `WrongType`, `NeverProvided` and `CannotStart`. `NotADepsObject` fits them.
  - `NotProvidedOptional` reads better as `OptionalUnprovided`.
  - `Disposals.addIfNew` is the README's "borrowed" path, and the call at `buildKey` ignores its return value. `claim(value): boolean` says what it does.

  `#with(key, provider, true)` is a boolean trap, and its body hides an XOR in `this.#providers.has(key) !== replace`.

- **Fix:** Rename the four. Replace `#with(…, true)` with two small methods, `#add` and `#replace`, or at least add one comment on the XOR.

### NR-6, Nit

- **Scope:** `main.ts:101-108`.
- **Finding:** `RunMainOptions.onError` has no JSDoc and copies `RunOptions.onError` by hand, so the hover inside `runMain(…, { onError })` shows no doc. The code also says "deadline" (`armDeadline`, `armed`, and the doc says "forced exit") while the public name is `stopTimeout`.
- **Fix:** Write `export interface RunMainOptions extends Pick<RunOptions, "onError"> { stopSignals?…; stopTimeout?… }`, and rename `armDeadline` to `armStopTimeout`.

### NR-7, Nit

- **Scope:** `container.ts:17`.
- **Finding:** `Container<P extends object>` uses `P`. The README API table writes `Container<Provides>`, and the `Registry` parameter is also named `Provides`. The hover and the d.ts show `P`.
- **Fix:** Write `export type Container<Provides extends object> = Readonly<Provides> & AsyncDisposable;`.

### NR-8, Nit

- **Scope:** `main.test.ts:49, 75, 89…` and the helper at :160.
- **Finding:** The `spawn` callbacks name their parameter `process`, which hides Node's global `process` inside every runMain test. The helper `start(source, serve)` calls `run()`, not `Registry.start`, so `start(...)` in a test is misleading.
- **Fix:** Rename the parameter to `child` and the helper to `startRun`.

## Top 3 improvements

1. **NR-1:** Ship the type-trick explanations as JSDoc, so the d.ts explains itself.
2. **NR-2:** Use the README's words (module, host) in the error sentences, write `include` the same way everywhere, and fix the false "every mistake" claim.
3. **NR-3:** Make the error messages sentences for people, and stop `aborted "next"` pointing at a key that never ran.

## Keep

- **Hovers are clean.** The hover for `needsDb` is `Registry<{ db: Db }, { readonly repo: Repo }>`, `made` is a flat `Container<{…}>`, and the `.factory` hover resolves `deps` with no internal alias names. The v8 choice to keep type params as plain intersections costs nothing visible.
- **Sentence errors.** TS2741 and TS2739 list one sentence per missing key, and `MissingKeys<…>` is a good name to leak into an error.
- **`defer`** uses the same word as `DisposableStack`. `own` fits the README's "Own" / "borrowed" terms.
- **One error class and three codes.** `ContainerError` with `disposeErrors` is easy to guess.
- **Test names read as behaviour** (for example "a factory that ignores the abort still has its result disposed, and the next key is skipped").
- **Clean chunking.** `dist/main.js` imports only `isAbort` from `errors.js`, not the registry.

I did not run the 6-key truncation probe or the positional-class probe (`constructor(db: Db)`, which turns `query` and `close` into needs) because `/tmp` ran out of space (122 MB free, writes failed). My claim about the positional-class result is inferred from the types and the README, not measured. Two things would make the type errors a 10, and neither is cheap: naming the reader in "dbb is read but never provided", and catching the positional-class misuse at `.class()` instead of at `start()`. Both would change what the needs type holds.
