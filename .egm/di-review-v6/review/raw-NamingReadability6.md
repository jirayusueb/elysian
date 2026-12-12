## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | What would make it 10    |
| ----------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| NR-public-names   | 8          | 37 public names: 6 index exports, 7 `Registry` members, 3 `FactoryContext` members, 3 `ContainerError` fields, 6 error codes, 8 `main` exports and 4 options. **Clear misses: 4 of 37, so ~89% guessable.** They are `Registry.module<N>()`, which reads as "a module that provides N" when it actually needs N; `missingKey`, which reads as "a dependency is missing at start" when it means an override of an unknown key; `StopServing`, a verb phrase used as the name of a cleanup-function type; and `RunSource`, a "source" of what? Borderline: `own` (the standard explicit-resource-management API calls this `use`) and `signals`, which are OS signals while `signal` means an AbortSignal everywhere else. | Fix NR-2, NR-3 and NR-4. |
| NR-internal-names | 7          | Misses: `#set` returns a new registry; `#set<C>` is a hidden cast; `Disposals.adopt` means the public `own` (and clashes with the standard `DisposableStack.adopt`); `markSeen` returns a boolean; main.ts has five `stop*` names in one function; `C` means three different things; `N2`/`P2`; `Flat` (the common name is `Simplify`).                                                                                                                                                                                                                                                                                                                                                                                  | NR-3, NR-5, NR-6.        |
| NR-readability    | 7          | Longest function including signature: `runMain` main.ts#L171-212, **42 lines**. Then `run` #L94-126 (33) and `build` container.ts#L198-225 (28). `start` is 15 lines, 12 of them signature. Max nesting: runtime 3 (`runMain` → ternary → arrow → arrow, #L195-202); type-level 4 (`class` param → `OrElse` → `NeedsError` → `OrElse`, container.ts#L125-129). **6 uncommented type tricks** (NR-8). Repeated literals: 3 (NR-7).                                                                                                                                                                                                                                                                                        | NR-6, NR-7, NR-8.        |
| NR-consistency    | 6          | One concept, several words: "unknown key" (tests) = `missingKey` (code) = "was never provided" (type error). A collision with a _need_ is reported as "already provided". "Module" has two spellings: `new Registry()` and `Registry.module()`. "Stop" has 3 meanings. `own` and `adopt` mean the same thing. The include clash message drops the fix hint that the other messages carry.                                                                                                                                                                                                                                                                                                                                | NR-1, NR-2, NR-9, NR-10. |

## Findings

### NR-1, Major

- **Scope:** type error messages, `NewKey` (container.ts#L47-52, used at #L116, 124, 138).
- **Finding:** providing a key that the module _needs_ produces a wrong and contradictory message. It says the key "is already provided", but the key is only needed. The suggested fix, `override()`, then fails with the opposite claim.
- **Evidence:** `NewKey<K, N & P>` merges needs and provides. I ran a probe in /tmp with tsc:
  - `Registry.module<{ db: Db }>().value("db", new Db())` → `parameter of type '"db is already provided: prefix it, or override() it in tests"'`
  - `Registry.module<{ db: Db }>().override("db", new Db())` → `'"db was never provided"'`. This happens because `override` checks only `keyof P` (#L159-161).
- **Fix:** non-breaking. Pass the two sets separately: `NewKey<K, N, P>`. When `[K] extends [keyof N]`, return `` `${K} is a need of this module: remove it from module<…>() or pick another key` ``. Keep the current sentence for `keyof P`.

### NR-2, Major

- **Scope:** `ContainerErrorCode` (errors.ts#L1-7), container.ts#L193, README#L289, tests.
- **Finding:** `missingKey` reads as the most common DI failure: a dependency that is missing at start. That case is a type error. The code is only thrown for `override()` of a key that was never provided, and the codebase itself calls that an "unknown key".
- **Evidence:** test names say `"override of an unknown key throws missingKey"` (container.test.ts#L944) and the messages table says `"override of an unknown key"` (#L1052). The type error says `"${K} was never provided"` (container.ts#L161).
- **Fix:** `[BREAKING]` rename the code to `unknownKey`. All four places then use one word.

### NR-3, Major

- **Scope:** main.ts#L73, #L94-126; container.ts#L206.
- **Finding:** "stop" names three different things: ending the run (`stop(error)`), the server-shutdown hook (`StopServing`/`stopServing`) and the deadline (`stopTimeout`). Inside `run`, the reader has to tell apart `stop`, `stopper`, `stopSignal` and `stopServing`. Add `stopForwarding` in `build` and that makes 5 `stop*` names. `StopServing` is a verb phrase used as a type name for a returned function.
- **Evidence:** main.ts#L99-124: `const stopper = new AbortController(); const stopSignal = …; const stop = …; const stopServing = await callServe(…)`.
- **Fix:** keep `stop` for one meaning only: ending the run.
  - `[BREAKING]` `StopServing` → `ServeCleanup`. The README already describes it as "the function `serve` returned".
  - Internal: `stopper` → `runAbort`, `stopSignal` → `runSignal`, `stopServing` → `cleanup`, `stopForwarding` → `unforward`.

### NR-4, Major

- **Scope:** public generics: `Registry<N, P>` (container.ts#L97-100), `module<N>` (#L110), `ContainerOf`, `Container<P>`, and `C` in main.ts.
- **Finding:** single-letter type parameters on the main public class. Hovering `Registry.module` shows `module<N extends object = {}>(): Registry<N, {}>`. Nothing says `N` means _needs_, so `Registry.module<{ db: Db }>()` reads as "a module with db". `C` also means three things: a class constructor (#L123), the return of `#set` (#L190) and a container (main.ts#L64).
- **Evidence:** the docstring at #L94-95 has to explain "`N` are the keys a module needs … `P` the keys it provides". The README Limits section (#L299) writes `Registry<N, P>`.
- **Fix:** non-breaking. Rename to `Registry<Needs, Provides>`, `module<Needs>()`, `Container<Provides>`, `class<K, Class>` and `run<Container>`. Then the hover explains itself and the #L94-95 sentence can go.

### NR-5, Nit

- **Scope:** `Disposals` (container.ts#L330-367).
- **Finding:** the internal `adopt(key, value)` is exactly the public `own`. In the standard explicit-resource-management API, `DisposableStack.adopt(value, onDispose)` means something else. `markSeen` sounds like a command but returns "was new".
- **Evidence:** #L320-323: `own: (value) => { …; disposals.adopt(key, value); … }`. #L335: `markSeen(value: unknown): boolean`.
- **Fix:** rename `adopt` → `own`. Rename `markSeen` → `addIfNew`; the boolean then reads naturally, as `if (!this.addIfNew(value)) return;`.

### NR-6, Nit

- **Scope:** `#set` (container.ts#L190-195), `include` (#L146-156).
- **Finding:**
  - `#set` never sets anything: it returns a new registry. Its `<C>` return type lets each caller pick any type, which is an unannounced cast.
  - `include` writes its return type twice: once in the signature (#L150) and again as a trailing `as` (#L155).
  - `N2`/`P2` are opaque names.
- **Evidence:** `#set<C>(key: string, provider: Provider, replace = false): C { … as C; }`.
- **Fix:** non-breaking. `#with(key, provider, replace = false): Registry<any, any>`. `any` arguments satisfy the `in out` check in both directions, so callers need no cast and the #L155 `as` can go. Name the inferred types `infer Needs2, infer Provides2`, or extract `type ProvidesOf<M> = M extends Registry<any, infer P> ? P : never`.

### NR-7, Nit

- **Scope:** error-sentence literals.
- **Finding:** two error sentences are copied twice each, against the file's own pattern of naming them, as in `type ClassTakesDeps` (#L83).
- **Evidence:** `"a module cannot start: include() it in a Registry"` at #L178 and #L182. `"a key must be one string literal"` at #L41 and #L45.
- **Fix:** add `type ModuleCannotStart = "…"` and `type OneLiteralKey = "…"`, and use them at both places each.

### NR-8, Nit

- **Scope:** uncommented type tricks in container.ts.
- **Finding:** six type tricks have no comment explaining them:
  - `(string & {})` at #L159. The comment there covers the completion side effect, not why `& {}` keeps literal completions.
  - `{} as never` default at #L182.
  - `& string` at #L64 and #L73.
  - `& object` at #L30.
  - `NonNullable<D>` at #L126. It makes an optional deps parameter accepted.
  - `Registry<{}, infer P>` at #L22. Because the class is invariant, `ContainerOf<typeof someModule>` silently becomes `never` with no message.
- **Evidence:** the lines above.
- **Fix:** add one `//` line for each. For #L22, give modules an error sentence instead of `never`: `: R extends Registry<any, any> ? "a module has no container: include() it" : never`.

### NR-9, Nit

- **Scope:** `IncludeError` (container.ts#L79-82).
- **Finding:** the include clash message drops the fix hint. Every other sentence error has one.
- **Evidence:** in the probe, `new Registry().value("x", 2).include(m)` → `'"x is already provided"'`. Compare `NewKey`'s `"…already provided: prefix it, or override() it in tests"`. The fix the README gives (#L68) is "declare the shared keys as needs".
- **Fix:** `` `${…} is already provided: make it a need of the module, or prefix it` ``.

### NR-10, Nit

- **Scope:** README#L66, container.test.ts#L891, consumer `examples/clean-architecture/src/bootstrap/modules/core.ts#L10`.
- **Finding:** a module with no needs has two spellings, `Registry.module()` and `new Registry()`. The consumer and the README each use a different one. One test title also claims something the test does not do.
- **Evidence:**
  - README: `const sharedModule = Registry.module().class("db", Database)`.
  - Consumer: `export const coreModule = new Registry()`.
  - Test title: `"a module may be a function returning a module (factory function style)"`. The test only calls `include(makeModule(7))`; `include` never receives a function.
- **Fix:** in the README, use `Registry.module<Needs>()` only when there are needs, and `new Registry()` otherwise. Retitle the test: `"a module built by a function can take arguments"`.

### NR-11, Nit

- **Scope:** hovers of every registry (`Entry`, `Flat`, container.ts#L53-55).
- **Finding:** the internal name `Entry` shows up in every registry hover and error, while `Flat` is applied only at `start`. `Flat` is also a non-standard name; type-fest and the community call this `Simplify`.
- **Evidence:** the probe printed `Registry<{}, Entry<"x", number>>` and `Entry<"repo", Repo> & Entry<any, any>`.
- **Fix:** rename `Flat` → `Simplify`. Optionally flatten `P` once per `include` (not per step, because of the type-check cost of 2k-key chains; that cost is a guess and I did not measure it).

## Top 3 improvements

1. **NR-1 + NR-9:** make every type error true and give it a fix that works. Today the need-collision hint points to a method that then rejects the same key.
2. **NR-2 + NR-4:** `unknownKey`, and `Registry<Needs, Provides>`. One rename each, and the error code and the hover read without the docs.
3. **NR-3:** keep "stop" for one meaning (end the run). `StopServing` → `ServeCleanup`, and rename the `stop*` locals in `run`.

## Keep

- The verbs `value` / `class` / `factory` / `include` / `override` / `start` are short, standard and guessable.
- The error sentence becomes the parameter type, so tsc prints the fix (`"provide db before repo"`). Comments explain the reason (#L33-34).
- `FactoryContext { signal, defer, own }` maps onto the README's owned/borrowed terms. `defer` matches `DisposableStack.defer`.
- One `ContainerError` with a `code` union, plus a README table with When / `key` / Fix columns.
- The comments explain _why_, not _what_: #L49 (`then`), #L182 (no unref), #L257 (the dispose deadlock), #L337 (primitives).
- Test titles are sentences that describe behaviour.

I did not read the full bodies of container.test.ts and main.test.ts (only their titles, helpers and the messages table), main-scenario.ts, or the consumer beyond grep. I checked the type-error findings with tsc on a scratch probe in `/tmp/di-review6-NR`. The hover and type-check cost of flattening `P` per step (NR-11) is a guess I did not measure.
