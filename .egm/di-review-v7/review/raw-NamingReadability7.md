# @elysian/di round 7 review: names and readability (NR)

I found no blockers. Two Major problems hurt the developer experience most. First, the start error for a registry with several needs names only one of the missing keys. Second, every hover of a container shows the internal type names `Flat` and `Entry`. I tested both fixes in scratch, on a copy of the package in `/tmp/di-review7-NR/pkg`. The tsc check on that copy, `types.test.ts` included, ends with no errors. The other findings are naming and consistency problems.

How I checked: I read every file in `src/` and the README. I ran 17 type errors on purpose through tsc 7.0.2 and read hovers through the LSP. I did not run `bun test` or the runtime suites.

## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                      | What would make it 10                         |
| ----------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| NR-public-names   | 8          | 33 of 37 public names are guessable (89%). Misses: `signals`, which clashes with `signal`; `RunSource` ("source" of what?); `ContainerError`, which a `Registry` also throws (`duplicateKey`, `unknownKey`, `reservedKey`) before any container exists; `own`, where the standard `DisposableStack` uses `use`/`adopt` for the same behaviour (an owner decision, so not raised as a finding). | Fix NR-3 below.                               |
| NR-internal-names | 8          | About 50 names, 6 misses: `Flat` (it does not flatten, see NR-2), `addIfNew` (used to mean "borrow"), `#with(…, true)` (a bare boolean argument), `watched` next to `watchedSource`, the module-level `build` next to `Provider.build`, and error-sentence types with mixed suffixes (`IncludeError`, `ClassError` next to `WrongType`, `CannotStart`, `ClassTakesDeps`).                      | NR-7.                                         |
| NR-readability    | 7          | Longest function: `runMain`, 42 lines with its signature, 4 closures, one closure inside another (`main.ts:111-152`). Next: `run` 33, `build` 28, `buildKey` 28. Deepest runtime nesting: 3 (`build`: try > for > if). Deepest type: `ClassError`, 5 nested conditionals. `start()` has an 11-line signature for one optional parameter. 4 type tricks have no comment (NR-8).                 | Comment or name the tricks. Shrink `runMain`. |
| NR-consistency    | 6          | `signal` and `signals` name two concepts in one options family. One function has three names: `ServeCleanup`, "cleanup" (13 uses in code and README) and "stop-serving function" (18 uses in tests and fixture). 3 test names describe the old v6 shape. Error sentences mix `.factory()` with `override()` and `include()`.                                                                   | NR-3, NR-4, NR-5, NR-10.                      |
| NR-errors-hovers  | 6          | 15 of 17 probed type errors lead with a sentence that names the fix. The other 2 are plain structural errors, which is fine. The registry-with-needs error names 1 of 3 missing keys, and its first line is cut off. All hovers show the internal names `Flat` and `Entry`.                                                                                                                    | NR-1, NR-2.                                   |

## Findings

### NR-1, Major

- **Scope:** `Registry.start` `this` parameter, `container.ts:243-248`, and `CannotStart` at `container.ts:139`.
- **Finding:** When a registry has several needs, the error does not list them all. The `this` type is a union of one sentence per key. tsc cuts the first line short and then explains only one member of the union, so the user reads "provide url first" while `db` and `port` are also missing.
- **Evidence:** For a registry with the needs `db`, `url` and `port`, tsc printed `…& ("provide db first: … " | "provide port first: …" | "provide url first: include() this registry in one that provide...'`. The next line reads `…is not assignable to type '"provide url first: include() this registry in one that provides it"'`.
- **Fix:** Turn the sentences into property names, so the error lists every key. I tested this in scratch and `types.test.ts` still passes:
  ```ts
  type MissingKeys<Needs> = {
    readonly [
      K in RequiredKeys<Needs> &
        string as `provide ${K} first: include() this registry in one that provides it`
    ]: Needs[K];
  };
  // start(this: [RequiredKeys<Needs>] extends [never] ? Registry<Needs, Provides> : MissingKeys<Needs>, …)
  // body: build((this as Registry<Needs, Provides>).#providers, signal)
  ```
  The new output is one line, TS2739: `…is missing the following properties…: "provide db first: …", "provide port first: …", "provide url first: …"`. Nothing in the public API changes.

### NR-2, Major

- **Scope:** `Container<Flat<Provides>>` at `container.ts:24` and `:249`, `Entry` at `:58`, and the `Flat` comment at `:59`.
- **Finding:** The comment on `Flat` says it shows `{ a: A; b: B }` in hovers. It does not: tsc prints the names of instantiated type aliases. Every hover of a container, which is how users discover its keys, shows two internal names.
- **Evidence:** LSP hover today: `const c2: Container<Flat<Entry<"db", Db> & Entry<"repo", Repo> & Entry<"n", number>>>`. A registry hover: `Registry<Flat<{ db: Db; }> & Flat<{ url…}>, Entry<"repo", Repo> & …>`.
- **Fix:** Write the mapped types inline in the signatures.
  - In `value`, `class` and `factory`, use `Provides & { readonly [_ in K]: V }`.
  - In `start` and `ContainerOf`, use `{ readonly [K in keyof Provides]: Provides[K] } & AsyncDisposable`.
  - Delete the false comment. Keep the `Container` export for users.

  I tested this in scratch: the hover becomes `{ readonly db: Db; readonly n: number; readonly repo: Repo } & AsyncDisposable`. `types.test.ts` passes, and a 120-key chain type-checks in 0.12 s. It is not breaking, because the types are structurally the same.

### NR-3, Major `[BREAKING]`

- **Scope:** `RunMainOptions.signals` at `main.ts:104`, next to `RunOptions.signal`.
- **Finding:** One word names two concepts: an `AbortSignal` and a list of OS signal names. Both appear in the same README options table.
- **Evidence:** Writing `runMain(src, serve, { signal: ac.signal })` makes tsc reply `'signal' does not exist in type 'RunMainOptions'. Did you mean to write 'signals'?`. That hint points the user to the wrong concept.
- **Fix:** Rename `signals` to `stopSignals`. It then pairs with `stopTimeout`. Update the README table and the fixture.

### NR-4, Nit

- **Scope:** `main.test.ts` test names (lines 81, 125, 130, 142, 189, 380), `test/fixtures/main-scenario.ts`, and `types.test.ts` `stopServing`.
- **Finding:** The function `serve` returns has three names. The public type is `ServeCleanup` and the README says "cleanup function", but the tests and fixture say "stop-serving function" 18 times.
- **Fix:** Use "cleanup" everywhere.

### NR-5, Nit

- **Scope:** `container.test.ts:881`, `:891`, `:897`.
- **Finding:** These test names still describe the old v6 design.
  - "a module declares needs": v7 infers needs.
  - "a module may be a function returning a module": `include` takes a registry, and the test only calls a helper.
  - "a plain registry can be included as a module": every module is a plain registry now.
- **Fix:** Merge them into one test: "include adds a module's keys after the host's; each start builds separate instances". Delete the other two.

### NR-6, Nit

- **Scope:** `types.test.ts`, 8 lines at 179-183 and 357-368.
- **Finding:** These lines are tombstones. They pin that removed names no longer exist (`get`, `inject`, `dispose`, `Registry.module`, `Graph`, `Scope`, `Own`, `suppressed`). They only record past renames, so the file is longer to read and checks nothing a user can see.
- **Fix:** Delete them.

### NR-7, Nit

- **Scope:** Internal names: `Disposals.addIfNew` (`container.ts:351`, `:401`), `#with(key, provider, true)` (`:233`), `watched` (`main.ts:144`), and the module-level `build` (`:264`).
- **Finding:** These names hide what the code does.
  - `addIfNew` marks a borrowed value as seen, and its return value is thrown away.
  - `true` in `#with` is a bare boolean argument.
  - `watched` sits next to `watchedSource`.
  - The module-level `build(providers)` has the same name as `Provider.build(deps)`.
- **Fix:**
  - Add `borrow(value)` for the borrowed case, which returns nothing, and keep a private check in `own`.
  - Rename `watched` to `watchedServe`.
  - Rename `build` to `buildContainer`.
  - Split `#with` into `#add` and `#replace`, or pass `{ replace: true }`.

### NR-8, Nit

- **Scope:** Type tricks without comments: `0 extends 1 & D` (`container.ts:128`), `{} extends Pick<T, K>` (`:76`, `:107`), and the trailing `& string` in `Mismatched` and `NotProvidedOptional`.
- **Finding:** Readers must know these idioms already. `0 extends 1 & D` checks for `any`, and `{} extends Pick<T, K>` checks for an optional key.
- **Fix:** Name them: `type IsAny<T> = 0 extends 1 & T ? true : false;` and `type IsOptional<T, K extends keyof T> = {} extends Pick<T, K> ? true : false;`. Or add one line of comment to each.

### NR-9, Nit

- **Scope:** JSDoc of `include` (`container.ts:210`) and the README Terms section.
- **Finding:** The JSDoc reads "a module; its needs it does not get here become needs". The sentence cannot be parsed. "Needs" is the central v7 concept (a type parameter, the error sentences, `CannotStart`), but the Terms section does not define it.
- **Fix:**
  - JSDoc: "Adds a module's providers after this registry's. Keys the module reads that this registry has not provided yet become this registry's needs."
  - README Terms: add "**Needs**: keys a registry's classes and annotated factories read but it does not provide. A registry with needs cannot start."

### NR-10, Nit

- **Scope:** The error sentences `ClassTakesDeps`, `ClassError` and `NewKey`, and the `CannotStart` sentence.
- **Finding:** Methods are written two ways: `.factory()` in two sentences, `override()` and `include()` in the others.
- **Fix:** Pick one form, for example `factory()` without the dot, and use it in every sentence.

## Top 3 improvements

1. NR-1: list every missing key in the start error. The fix is tested, keeps the API, and affects the main v7 error.
2. NR-2: show the container's real keys in hovers. The fix is tested and keeps the API.
3. NR-3: rename `signals` to `stopSignals`. Today the tsc hint sends users to the wrong option.

## Keep

- Error sentences that name the fix (`db is read before it is provided: move it up`, `then is reserved: pick another key`). 15 of 17 probes led with the fix.
- The method set `value`, `class`, `factory`, `include`, `override`, `start`: short, one verb each, guessable.
- The error code names follow one pattern: key problems as `…Key`, phase failures as `…Failed`.
- The runtime code is shallow (nesting at most 3), and the comments on the non-obvious runtime choices explain why.
- `FactoryContext` with `signal`, `defer` and `own`: it is small, and the README table for choosing between them is clear.

I did not run `bun test` or the Node and Deno smoke tests, and I measured hovers only with tsgo 7.0.2. With the NR-2 fix, the hover lists keys in a different order from registration order (`db, n, repo`), so it may be worth checking whether that bothers users.
