## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | What would make it 10                                                                           |
| ----------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| NR-public-names   | 7          | About 33 of 38 public names (87%) are guessable. **Misses:** `Scope` (readers will think of a lifetime scope), `Own<V>` (it is an options bag, not an ownership marker), the reasons `build` and `dispose` (`dispose` is one letter from `disposed`), and `RunSource`. **Partial:** `factory` (in Inversify, `toFactory` binds a function that _is_ a factory), `Serve` (a type named with a verb). `class` clashes with a JS keyword, but it is clear in use, so keep it.                               | Rename `Scope`, `Own`, `RunSource` and the reasons. That leaves no misses.                      |
| NR-internal-names | 6          | About 35 of 50 internal names (70%) are guessable. **Misses:** `Close`, `Flat`, `Clash`/`Collide`, `Target`, `#then`, `renamed` (a function), `adoptLater`, `#mark`, `openScope`, `policy`, `guard`, `close` (a function), `#open`, `serveOnce`. **Partial:** `compose`, `closer`, `check`, the `registry` thunk, `build` (a function), `SingleKey`.                                                                                                                                                     | One verb family for disposal, names that say what each function returns, and no shadowed names. |
| NR-readability    | 6          | Longest functions: `openScope` 32 LOC (`container.ts#L355-386`), `run` 31 (`main.ts#L26-56`), `build` 30 (`#L273-302`), `#collect` 30 (`#L211-240`). Max block nesting is 3 (`#collect`: method→for→if). Max closure depth is 4 (`renamed`: fn→`build`→Proxy handler→`get`). Conditional types nest 3 deep (`SingleKey`, `IncludeError`). Only 5 of 12 type-level helpers have a comment. The start path has 9 hops: `start`→`#collect`→`build`→`acquire`→`openScope`→`adopt*`→`closer`→`guard`→`close`. | No function over 20 LOC, no comma-operator bodies, and a one-line comment on every type trick.  |
| NR-consistency    | 5          | Ending a value's life uses 4 words: dispose (README 34 hits, src 56), close (16/47), release (2/11), teardown (4/8). Ownership uses 3: own, adopt, borrowed. "Scope" has 3 meanings in one README (L30, L172, L294 plus the `Scope` type). The two "already provided" messages are worded differently.                                                                                                                                                                                                   | One word per concept in code, errors and README, plus a Terms entry for each.                   |

## Findings

### NR-1, Major

- Scope: `packages/di/src/container.ts#L3-15`, `README.md#L294`
- Finding: The exported type `Scope` is the factory's toolkit (signal/defer/own). In DI vocabulary, "scope" means a lifetime scope, and the README itself says "No scopes" and "There are no request scopes". In the same README, "scope exit" at L30 means a JS block scope.
- Evidence: `export interface Scope {` vs README L294 `- No scopes, no transient or lazy providers` and L172 `There are no request scopes.` Elysia also uses "scoped" in hook options (`as: "scoped"`) [INFERENCE from Elysia 1.x; not checked against v2].
- Fix: [BREAKING] Rename to `FactoryContext` (the `Factory` prefix keeps it apart from Elysia's `Context`). Rename `openScope` to `openFactoryContext`, and change README `(deps, scope)` to `(deps, ctx)`.

```ts
.factory("db", async (deps, { signal, own, defer }: FactoryContext) => …)
```

### NR-2, Major

- Scope: `packages/di/src/container.ts#L17-25`, `#L122,133,149,177`
- Finding: `Own<V>` is the type of `options?`. A newcomer reads it as a marker that says a value is owned. It also takes the word "own" away from `Scope.own`, which is a different concept.
- Evidence: `options?: Own<V>,` is used in all 4 verbs, and README L72 has to explain it: "Types of … the `{ dispose }` option".
- Fix: [BREAKING] Rename it `ProviderOptions<V>`. This matches the existing `RunOptions`/`RunMainOptions` pattern and leaves room for more options later.

### NR-3, Major

- Scope: `packages/di/src/errors.ts#L1-2,L19-22`; `container.ts#L345,410-414,420-428,500`
- Finding: The reasons mix grammatical forms: adjective (`duplicate`, `missing`), bare verb (`build`, `dispose`) and participle (`aborted`, `disposed`). `dispose` and `disposed` differ by one letter but mean opposite things. The `${reason}: ` prefix makes every message repeat itself.
- Evidence: Pinned messages in `container.test.ts#L953-1020`: `'build: building "a" threw: boom'`, `'dispose: disposing "a" threw: boom'`, `"disposed: the container is disposed"`, `"aborted: start aborted at start: stop"`. In the last one, "at start" means "before any key".
- Fix: [BREAKING] Rename the reasons to `duplicateKey | missingKey | buildFailed | aborted | disposeFailed | alreadyDisposed`. Drop the prefix from the message (it is already in `reason` and `name`). Word the no-key case as `start aborted before the first key`.

### NR-4, Major

- Scope: `README.md#L3,37,41-50,52`; `container.ts#L35,397-403,431`; `main.ts#L11`
- Finding: The end of a value's life has four names (dispose, close, release, teardown). Ownership has three (own, adopt, borrowed). "Module" is the README concept, but the API calls it `needs`. Readers cannot tell whether these are different mechanisms.
- Evidence: README L37 says "`dispose()` closes what the container owns". L50 says "which also adopts a `value`". Internally there is `type Close`, `closer()`, `close(stack)` and `Owner.adopt`. README L3 calls the units "parts", but Terms defines only Key and Provider.
- Fix: Use **dispose** everywhere: README prose, `Close`→`Disposal`, `closer`→`disposerOf`, `close(stack)`→`disposeAll`. Use **own** everywhere: `adopt`→`own`, README "adopts"→"owns". Keep `release` only as the parameter name of `defer`, as in `DisposableStack`. Use "teardown" only for the `serve` return value, and add it to Terms. Replace "parts" with "keys".

### NR-5, Major

- Scope: `packages/di/src/container.ts#L355-386`, `#L316-319`
- Finding: `openScope` is the hardest code in the package to read. It uses comma-operator arrow bodies, a curried `policy` that returns a thunk that returns a `Close`, and a `close` parameter that shadows the module function `close` (L431). `adoptLater` adopts _now_; only the disposal policy is decided later.
- Evidence: `defer: (release) => (check(), owner.stack.defer(guard(key, release))),` and `const policy = (owned: unknown) => () => result?.value === owned ? close : undefined;`
- Fix: Rewrite with plain statements and named answers.

```ts
const assertOpen = () => {
  if (settled)
    throw new TypeError(
      `the context of "${key}" is used after its factory settled`,
    );
};
const disposalOf = (value: unknown): Disposal =>
  returned?.value === value ? disposal : undefined;
const ctx: FactoryContext = {
  signal,
  defer(release) {
    assertOpen();
    owner.stack.defer(reportingDisposeOf(key, release));
  },
  own(value) {
    assertOpen();
    owner.ownDecidingLater(key, value, () => disposalOf(value));
    return value;
  },
};
```

### NR-6, Major

- Scope: `packages/di/src/container.ts#L52-65,77-78`, `#L130-133,160-166,189-192`
- Finding: Only 5 of 12 type-level helpers explain their trick. The densest one, `SingleKey`, has no comment: `{} extends Record<K,0>` detects a wide `string`, and `[A] extends [K]` detects a union. The library's main pattern also has no explanation anywhere: it intersects a parameter with a string literal so the literal shows up as the error message.
- Evidence: `type SingleKey<K extends string, A = K> = {} extends Record<K, 0> ? "a key must be one string literal" : K extends unknown ? [A] extends [K] ? K : "a key must be one string literal" : never;` It has 3 conditional levels and the same message twice.
- Fix: Split it into named predicates. I checked this version with `tsc --strict` on `"a"`, `string`, `"a"|"b"` and `` `x${string}` ``, and it gives the same results. Add one comment above `class()`: `// A failing check intersects the parameter with a string literal, so the literal becomes the compile error.`

```ts
type IsWide<K extends string> = {} extends Record<K, 0> ? true : false;
type IsUnion<K, All = K> = K extends unknown
  ? [All] extends [K]
    ? false
    : true
  : never;
type SingleKey<K extends string> = true extends IsWide<K> | IsUnion<K>
  ? "a key must be one string literal"
  : K;
```

### NR-7, Nit

- Scope: `packages/di/src/container.ts#L65,79-85`
- Finding: `Clash` and `Collide` are synonyms used for two different concepts. `Clash` means keys that two sets share. `Collide` means module keys that a rename maps onto the same name.
- Evidence: `type Clash<A, B> = keyof A & keyof B & string;` vs `// Provided keys a rename maps onto the same name.` above `type Collide<P2, R>`
- Fix: Rename them `SharedKeys<A, B>` and `RenameCollisions<P, R>`. Also rename `Target`→`RenamedKey` and the generic `H`/`W` in `Unmet`→`Have`/`Want`.

### NR-8, Nit

- Scope: `packages/di/src/container.ts#L309-327`, `#L405-418`
- Finding: `#mark` changes state _and_ returns a boolean, so `if (!this.#mark(value)) return;` reads backwards. `guard` does not guard anything; it wraps a release so that a throw becomes `ContainerError("dispose", key)`.
- Evidence: `#mark(value: unknown): boolean { if (this.#seen.has(value)) return false; … return true; }` and `function guard(key: string, release: () => unknown)`
- Fix: `#mark`→`#claim` (with the doc "true the first time a value is seen"). `guard`→`reportingDisposeOf(key, release)`.

### NR-9, Nit

- Scope: `packages/di/src/container.ts#L273-302`
- Finding: `build` does three things in 30 lines: forward the outer abort, build each key, and roll back. Its local `AbortController` is named `start`, the same as the public method. The loop variable for a key is named `next`. The function `build` also shares its name with `Provider.build` and the reason `"build"`.
- Evidence: `const start = new AbortController();` and `for (const [next, provider] of providers) { … key = next;`
- Fix: Extract the steps and give them their own names.

```ts
async function buildContainer(providers, outer) {
  const deps = Object.create(null),
    owner = new Owner(),
    starting = new AbortController();
  const unlink = forwardAbort(outer, starting);
  try {
    await buildEach(providers, deps, starting.signal, owner);
  } catch (error) {
    throw await rollBack(error as ContainerError, starting, owner);
  } finally {
    unlink();
  }
  return new Container(deps, owner.stack);
}
```

### NR-10, Nit

- Scope: `packages/di/src/main.ts#L5-12`, `#L58-87`
- Finding: Three names in `main.ts` are unclear. `RunSource` says nothing about its two shapes (a registry, or a function that takes `shutdown` and returns one). `serveOnce` suggests an idempotence guard, but it only calls `serve` and sorts its rejection. `registry` is a thunk named like a value.
- Evidence: `export type RunSource<P extends object> = Registry<{}, P> | ((shutdown: …) => Registry<{}, P>);` and `const registry = () => typeof source === "function" ? source(shutdown) : source;`
- Fix: [BREAKING] `RunSource`→`RegistrySource`. `serveOnce`→`serveReportingFailure`. `registry`→`resolveRegistry`. Export a `Teardown = () => unknown` type and use it in `Serve`.

### NR-11, Nit

- Scope: `packages/di/src/container.ts#L64,204-208,254-271`
- Finding: `Flat` sounds like the lib type `FlatArray` and `Array.prototype.flat`, but it only simplifies a type for display. `#then` sounds like `Promise.then`. The function `renamed()` returns a provider adapter, while the type `Renamed<T,R>` remaps keys: one name for two concepts.
- Evidence: `type Flat<T> = { [K in keyof T]: T[K] };`, `#then<C>(step: Step): C`, `function renamed(provider: Provider, toHost: …): Provider`
- Fix: `Flat`→`Simplify` (the common community name). `#then`→`#append`. `renamed()`→`readingHostKeys()`. `compose`→`composeRename`.

### NR-12, Nit

- Scope: `packages/di/src/main.ts#L80-85` vs `container.ts#L388-395`
- Finding: The same predicate ("the error is this signal's reason, or an `AbortError`, after the abort") exists twice under two names: `isAbort` and an inline `stopped`.
- Evidence: `signal.aborted && (error === signal.reason || (error as Error | undefined)?.name === "AbortError")` appears in both files.
- Fix: Move `isAbort` into `errors.ts`, which `main.ts` already imports. That gives one name and one definition. The size cost is under 100 B [INFERENCE, not measured].

## Top 3 improvements

1. Rename `Scope`→`FactoryContext`, `Own`→`ProviderOptions` and the error reasons (NR-1/2/3): NR-public-names goes from 7 to about 9.
2. Use one disposal word (dispose) and one ownership word (own) across code, errors and README (NR-4): NR-consistency goes from 5 to about 8.
3. Rewrite `openScope` and `build` as plain statements with named helpers, and comment `SingleKey` and the error-literal pattern (NR-5/6/9): NR-readability goes from 6 to about 8, with the longest function at about 20 LOC.

## Keep

- The verb chain `value / class / factory / include / override / start` reads like a sentence, and each verb does one thing.
- The compile errors are written as sentences (`provide db before repo`, `a module cannot start: include() it in a Registry`).
- `ContainerOf<typeof createRegistry>` and `Registry.needs<{ db: Db }>()` are short and easy to guess, and the consumer example already uses them cleanly.

I reviewed names and readability only. I did not check the runtime behaviour, the bundle size after the renames, or Elysia v2's actual hook vocabulary. All renames marked [BREAKING] also need updates to the README, the tests that pin messages (`container.test.ts#L953-1020`) and `examples/clean-architecture`.
