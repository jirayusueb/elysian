## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | What would make it 10                                                           |
| ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| NR-public-names   | 8          | 30 of 33 public names are guessable (91%). I counted the 6 index exports, the 6 Registry verbs, `signal`/`defer`/`own`, the `code`/`key`/`disposeErrors` fields, the 3 error codes, the 8 `/main` exports and the 4 option names. **Misses:** (1) the first type parameter of `new Registry<{ config: AppConfig }>()` declares needs, but nothing at the call site says so (examples/clean-architecture/src/bootstrap/modules/db.ts:9), and the in-repo hover on `new Registry` shows `providers?: ReadonlyMap<string, Provider>` plus "@internal Use `new Registry()`" (probe). (2) `own`: the platform word is `AsyncDisposableStack.use`, and `own` behaves differently: `own({a:1})` is accepted while `stack.use({})` throws TypeError (probe). (3) `/main` exports both `Startable` and `RunSource`, and no signature references `Startable`. | Fix NR-6 and NR-7, and add a one-line note on `own` that relates it to `use`.   |
| NR-internal-names | 7          | Most runtime names are clear: `#add`/`#with`, `openContext` → `{context,end}`, `rollBack`, `disposeOnce`, `forwardAbort`, `isAbort`. **Misses:** `disposals.firstSeen(value)` is a query name used as a statement (container.ts:294). `WithoutRepeats` does not remove repeats (diagnostics.ts:103). Diagnostics calls the same thing `Has` in 7 types and `Provides` in 4. Sentence-valued types have no naming convention: `GenericRegistry`, `OptionsBag`, `WrongType`, `ClassTakesDeps` vs `IncludeError`, `ClassError`. main.ts has `ContainerFrom<S>` next to the public `ContainerOf<R>`.                                                                                                                                                                                                                                                    | Fix NR-2, NR-3 and NR-5.                                                        |
| NR-readability    | 7          | **Longest function:** `run` at main.ts:65-112, 48 lines including its overload, with 3 closures (`fail`, `stop`, `lifecycle`). Next: `withStopTimeout` 30, `buildKey` 29, `buildContainer` 29, `include` 29. **Max runtime nesting:** 5 indent levels (container.ts:134, main.ts:104). **Type level:** 5 nested conditionals in `ConcreteClassError`. **Uncommented type tricks:** `-?` at 4 sites (diagnostics.ts:101,133,155,245), `}[keyof …] & string` at 4 sites (136,160,178,252), the contravariant union-to-intersection in `NeedsOf` (141-143, comment gives the effect, not the mechanism), and a redundant branch in `WithoutRepeats` (103-108).                                                                                                                                                                                         | Fix NR-1, NR-2 and NR-4: `run` drops to about 39 lines and loses a cast.        |
| NR-consistency    | 8          | One word per concept in API, README and tests. A grep across 8 files finds no `mock`/`stub`/`teardown`; "cleanup" appears only in the serve context, and `own`/`borrow` mean the same thing in README and code. Type sentences match the runtime TypeError texts (probe: `a is already provided: prefix it, or override() it in tests`, `then is reserved: pick another key`). **Misses:** the type sentence `b was never provided` drops the fix that the runtime text `"b" was never provided: check the spelling` gives (deliberate, see container.ts:151). "never provided" names two different errors (an unmet need at start, and override of a missing key). `Has`/`Provides` (NR-5).                                                                                                                                                        | Fix NR-5. Optionally make the override type sentence `b is not a provided key`. |

## Findings

### NR-1, Nit

**Scope:** main.ts:89-111 (`run`'s `lifecycle`), main.ts:172-181 (`callServe`).

**Finding:** `run` checks what `serve` returned only after the stop. A plain JavaScript `serve` that returns an object (for example `(c) => app.listen(3000)`) runs fine, and the TypeError appears only at shutdown. A clean SIGTERM then exits 1, and the server's cleanup never runs. The deferred check also makes `run` the longest function and needs the `cleanup as ServeCleanup` cast.

**Evidence:** I ran `run(registry, () => ({ close() {} }) as never, { signal })` and logged errors at two points. While serving: 0 errors. After `abort()`: code 1 and `[TypeError: serve must return a cleanup function or nothing, got object]`. TypeScript users get a type error instead (`{ close(): void; }` is not assignable to `void | Promise<void | ServeCleanup> | ServeCleanup`), so this affects JS only. The test at main.test.ts:190 checks only the final code and error, not when the error appears, so it still passes after this change.

**Fix:** validate where the result appears. `lifecycle` then does `if (cleanup) await Promise.try(cleanup).catch(fail);` and loses 8 lines and the cast.

```ts
function callServe<C extends AsyncDisposable>(
  serve: Serve<C>,
  container: C,
  signal: AbortSignal,
  fail: (error: unknown) => void,
): Promise<ServeCleanup | void> {
  return Promise.try(serve, container, signal).then(
    (cleanup) => {
      if (cleanup === undefined || typeof cleanup === "function")
        return cleanup;
      // Plain JavaScript, or a server returned as before: reported at once, not at shutdown.
      fail(
        new TypeError(
          `serve must return a cleanup function or nothing, got ${typeof cleanup}`,
        ),
      );
    },
    (error: unknown) => {
      if (!isAbort(error, signal)) fail(error);
    },
  );
}
```

### NR-2, Nit

**Scope:** diagnostics.ts:98-108.

**Finding:** the first conditional in `WithoutRepeats` is redundant. `AddNeeds` already ensured `keyof More` is not `never`, so when `Repeated` is `never`, the `Exclude` test already returns `Needs & More`. The name is also wrong: the type never removes repeats. It skips a step only when every key in it repeats.

**Evidence:** I tested a scratch copy with only the second conditional. `types.test.ts` gives 0 errors with both copies, so every `@ts-expect-error` still fires. Check times over 3 runs each (base vs alternative):

| Shape                                          | Base                    | Alternative             |
| ---------------------------------------------- | ----------------------- | ----------------------- |
| 200-step factory chain                         | 0.537 / 0.532 / 0.529 s | 0.519 / 0.528 / 0.531 s |
| 150 readers sharing two needs                  | 0.228 / 0.229 / 0.237 s | 0.226 / 0.222 / 0.223 s |
| module with 2 needs + 20 unannotated factories | 0.006 / 0.008 / 0.006 s | 0.008 / 0.006 / 0.008 s |
| types.test.ts                                  | 0.088 s                 | 0.086-0.088 s           |

**Fix:**

```ts
// Adds `More` unless every key of it is a repeat that `Needs` already satisfies.
export type AddUnlessRepeated<Needs, More> = [
  Exclude<keyof More, Repeated<Needs, More>>,
] extends [never]
  ? Needs
  : Needs & More;
```

### NR-3, Nit

**Scope:** container.ts:294 and 337-351 (`Disposals`).

**Finding:** `if (provider.kind === "value") disposals.firstSeen(value);` calls a predicate and throws away its result. The call is made only for its side effect, which is marking the value as borrowed. A reader has to open `Disposals` to understand the line.

**Evidence:** `firstSeen(value): boolean` (container.ts:339). Its only other caller is `own` (container.ts:349).

**Fix:** add `borrow(value: unknown): void { this.#firstSeen(value); }`, make `#firstSeen` private, and change the call at line 294 to `disposals.borrow(value)`. This matches the README's own/borrow terms.

### NR-4, Nit

**Scope:** diagnostics.ts header (lines 1-16).

**Finding:** three idioms repeat without explanation: `-?` on mapped index types, `}[keyof X] & string`, and the `(x: T) => 0` contravariant inference in `NeedsOf`. The file explains every unusual trick except these.

**Evidence:** `-?` at diagnostics.ts:101,133,155,245. `& string` at 136,160,178,252. `NeedsOf` at 141-143; its comment says "the union becomes an intersection" but not how.

**Fix:** add one comment block after the existing header: "`{ [K in …]-?: … }[keyof X]` collects the mapped values; `-?` keeps an optional key from adding `undefined`; `& string` drops symbol keys so the result fits a template literal. `(x: T) => 0` inferred back is the usual union-to-intersection: function parameters are contravariant."

### NR-5, Nit

**Scope:** diagnostics.ts type parameter names and sentence-type names.

**Finding 1:** the keys provided so far are called `Has` in `NewNeeds`, `Mismatched`, `WrongType`, `NotProvidedOptional`, `ClassError`, `OptionsBag` and `PassedWhole`. They are called `Provides` in `ReadsOnlyKnown`, `FactoryDeps`, `FactoryNeeds` and `IncludeError`, and at every call site in container.ts.

**Finding 2:** types that evaluate to an error sentence have no shared suffix. `GenericRegistry` reads like a registry type, and `OptionsBag` reads like a bag type, but both are strings.

**Evidence:** for example, diagnostics.ts:68 `NewNeeds<Has, Wants>` vs 112 `ReadsOnlyKnown<D, Needs, Provides>`. diagnostics.ts:197 `GenericRegistry = "a generic Registry cannot add keys: …"`.

**Fix:** rename `Has` to `Provides` everywhere. Give every sentence-valued type an `…Error` suffix: `GenericRegistryError`, `OptionsBagError`, `WrongTypeError`, `ClassTakesDepsError`, `ConflictingReadError`, `NeverProvidedError`. These types are internal, so users see no change.

### NR-6, Nit [BREAKING]

**Scope:** main.ts:3-12, README.md:542.

**Finding:** `/main` exports two names for one concept. `Startable<C>` appears in no signature: `run` constrains on `RunSource`, which is built from the private `AnyStartable`. So the README API table lists `Startable` and `RunSource` side by side, but a hover on `run` never shows `Startable` (hover probe: `run<…>(source: Registry<…>, serve: Serve<Container<…>>, options?: RunOptions)`). Nothing outside main.ts uses `RunSource` (grep of examples/ and src/).

**Fix:** keep `Startable`, which is the interface implementers need (a Registry is assignable to it, probe). Stop exporting `RunSource`, and drop it from the README API row.

### NR-7, Nit

**Scope:** container.ts:55-70 and 194-196.

**Finding 1:** the most common hover in the workspace, on `new Registry<{ db: Db }>()`, shows `(providers?: ReadonlyMap<string, Provider>)` and "@internal Use `new Registry()`". It does not explain that the type argument declares needs. The published d.ts strips the constructor (dist/index.d.ts:115-116), but the examples resolve `@elysian/di` to src through tsconfig `paths`.

**Finding 2:** the class doc never mentions declared needs either, so readers of db.ts:9 have to know the positional order `Registry<Needs, Provides>`.

**Evidence:** I hovered a scratch file that imports src. A scratch class with no explicit constructor hovers as `constructor X<{ db: number }>()` plus the class doc.

**Fix:** delete the constructor, and build the new registry inside `#with` instead. Then add to the class doc: "`new Registry<{ db: Db }>()` declares needs up front."

```ts
  #providers: ReadonlyMap<string, Provider> = new Map();
  #with(key: string, provider: Provider): Registry<any, any> {
    const next = new Registry();
    next.#providers = new Map(this.#providers).set(key, provider);
    return next;
  }
```

## Top 3 improvements

1. **NR-1:** report a bad `serve` return when `serve` returns, not at shutdown. This also takes about 9 lines and a cast out of `run`.
2. **NR-7:** remove the public constructor parameter and document declared needs on the class. The hover at every `new Registry<…>()` then explains itself.
3. **NR-2 + NR-4:** collapse the redundant `WithoutRepeats` branch, with equal check time and 0 type-test regressions, and explain the three repeated type idioms in one comment.

## Keep

- The verbs `value`, `class`, `factory`, `include`, `override`, `start`, and the platform words `defer`, `signal`, `[Symbol.asyncDispose]`.
- Type-error sentences that match the runtime TypeError texts word for word, with the fix after the colon. This includes the `this:`-typed `start` that lists one sentence per missing key.
- The own/borrow vocabulary, shared by README, JSDoc and code.
- The `ContainerError` shape (`code`, `key`, `cause`, `disposeErrors`) and the `buildFailed "db": migrate` message format.
- Flat, readable hovers: `Container<{ readonly db: Db; … }>`, and `override(key: "db", value: Omit<Db, Disposers> & object)`.
- `#add`/`#with`, `openContext` → `{ context, end }`, `rollBack`, `disposeOnce`.

I did not check tree shaking or bundle output, runtime performance, Deno/Node smoke tests, or type cost beyond the WithoutRepeats comparison above (no 200-key mixed value/class/factory chain). I read container.test.ts and main.test.ts through their helpers and test names, not every assertion. The scratch directory is deleted.
