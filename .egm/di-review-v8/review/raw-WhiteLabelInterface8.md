# @elysian/di, round 8 white-label review (WhiteLabelInterface8)

The core has no imports and does not depend on Elysia. Its contract has four holes I could measure. The largest is that a need's type depends on the order of providers, and the fix for it also makes type checking much cheaper. The second is that the explicit `Provides` type argument lets a program claim a key it never provides.

Probe files are in `/tmp/di-review8-WhiteLabelInterface8/` (`t1`–`t5`, `merge.ts`, `chain-orig.ts`, `chain-alt.ts`, `alt/`). Unless I say otherwise, every result was run with the tsc 7.0.2 command from the brief, or with `bun` for runtime behaviour.

## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                           | What would make it 10                                                                            |
| ---------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| WL-coupling      | 8          | **Core (`.`):** 0 imports. It uses `AbortController`, `Symbol.asyncDispose`/`dispose` and `Object.defineProperty`. It reserves `then`, which is the Promise protocol leaking into the key namespace. **`./main`:** uses the globals `process.on`, `process.exit` and `console.error`, plus `Promise.try` (ES2025), `AbortSignal.any` and a ref'd `setTimeout`. **Brand:** only the `@elysian` scope and the README's Elysia recipe. | A short "Publishing a module" note (see WL-4). Nothing in the code needs to change.              |
| WL-surface       | 8          | 4 runtime exports (`Registry`, `ContainerError`, `run`, `runMain`), 6 methods, 10 type exports. The constructor is stripped from the `.d.ts` (checked in `dist/index.d.ts`).                                                                                                                                                                                                                                                        | Drop `ServeCleanup`, a name for `() => unknown`. Fold `RunSource` and `Startable` into one name. |
| WL-consistency   | 6          | A need's type depends on the order of readers (WL-1). `run` takes `signal` but `runMain` does not (WL-8). The `aborted` error names a key that did not cause the abort (WL-9).                                                                                                                                                                                                                                                      | WL-1 and WL-8.                                                                                   |
| WL-contract      | 5          | `new Registry<{}, {db: Db}>().start()` type-checks and `c.db` is `undefined`. An options-bag class gets `secret`, itself and `Symbol.asyncDispose`. `String(container)` throws "No default value". `JSON.stringify(container)` throws on the cycle whenever a class keeps its deps.                                                                                                                                                 | WL-2, WL-3, WL-7.                                                                                |
| WL-extensibility | 4          | Changes that need a fork or a cast: (1) two vendor modules that provide the same key, a type error and a runtime `TypeError`; (2) a module with a key or need name the host chooses (TS2345 on `` `${P}Db` ``); (3) a generic helper over `Registry` (TS2345 on `withLogger`); (4) scopes or lifetimes; (5) an override that needs deps or async setup.                                                                             | WL-4 and WL-5. Lifetimes are out of scope by design.                                             |

## Findings

### WL-1, Major: a need's type depends on reader order, and the error points the wrong way

- **Scope:** `container.ts:116-123` (`IncludeError`), `:190-238` (`class`, `factory`, `include` all check readers against `Known<Needs, Provides>`).
- **Finding:** once a key is a need, the first reader fixes its type. A later reader that wants a wider type fails with "db has the wrong type for writer", even though nothing provides `db` yet. The README recommends this exact shape ("Type deps as interfaces or `Pick<Repo, "method">`"). When the wider reader also reads the narrower reader's key, moving it up is impossible. The only way out is to declare the widest type up front.
- **Evidence:** `Reader {db: Pick<Db,"q">}` then `Writer {db: Pick<Db,"q"|"w">}`:
  - `.class` gives TS2345 "db has the wrong type for writer".
  - `.include(readMod).include(writeMod)` gives "db has the wrong type for this module".
  - The reverse include order compiles.
  - The same happens with factories (`Pick` then `Db`).
- **Fix:** check readers against `Provides` only, and let a re-read need intersect: `Unmet<Provides, D>` feeding `AddNeeds`. That is 6 one-line replacements of `Known<Needs, Provides>` with `Provides`, applied in `alt/container.ts`. Measured on that patch:
  - `merge.ts`: widening in both orders compiles, and the host still gets the error when it provides the narrower `db`.
  - Required 60-step object-valued, need-adding chain: no TS2589. Instantiations drop from 883,402 to 107,481 and check time from 0.491 s to 0.045 s.
  - `types.test.ts`: only line 464 changes. `new Registry<{db: number}>().class("repo", Repo)` no longer errors at the class; it errors at the host, which must provide `number & Db`. That loss of locality is the cost.

### WL-2, Major `[BREAKING]` (type level only): `new Registry<Needs, Provides>()` lets a program claim keys it never provides

- **Scope:** `container.ts:154-157`, the class type parameters, now that v8 tells users to pass `Needs` explicitly.
- **Finding:** v8 teaches `new Registry<{ config: Cfg }>()`. The second type parameter can be passed the same way, and it claims keys that nothing provides.
- **Evidence:** `t5.ts` compiles with no error. At runtime it prints `lie: undefined` for `c.db`.
- **Fix:** export the value with a one-parameter construct signature and the class as a type: `export const Registry: new <Needs extends object = {}>() => RegistryClass<Needs, {}>`, plus `export type Registry<N, P> = RegistryClass<N, P>`. In `t4.ts`, `new R()`, `new R<{cfg}>()`, `instanceof` and type annotations all still work, while `new R<{}, {db}>()` fails with TS2558 "Expected 0-1 type arguments". No call site changes.

### WL-3, Major `[BREAKING]`: a class receives the whole live container, so an options-bag class with a provided key leaks it

- **Scope:** `container.ts:274-275`, `ClassError`/`NotProvidedOptional` at `:147-160`.
- **Finding:** v8 rejects an optional key that nothing provides, but it accepts the same options bag once the host happens to provide that key. Take a third-party `Client(opts?: {port?: number})` in a host with an HTTP `port`. It silently gets the HTTP port and every other key, including secrets. It also gets the container's `Symbol.asyncDispose`, so it can dispose everything. If it spreads or logs its options, those secrets go with it.
- **Evidence:** in `t3.ts`, `Object.keys(client.o)` is `["secret","port","client"]` and `typeof o[Symbol.asyncDispose]` is `"function"`. `JSON.stringify` throws on the cycle.
- **Fix:** extend the owner's rule. If the deps type has at least one key and no required key, that is an options bag: reject it whether or not the keys are provided ("…is an options bag: wrap the class in factory()"). The cost is that a class whose injected deps are all optional must use `factory`. This is an inferred fix; I did not measure it.

### WL-4, Major: vendor modules have no collision story, so the fix is a fork

- **Scope:** README "Feature modules", the `NewKey` check on generic keys.
- **Finding:**
  - Keys are one flat namespace of strings, and `include` has no rename (owner decision).
  - Generic keys are rejected, so a vendor cannot let the host pick a prefix.
  - Two published modules that each provide `logger` cannot be included in one host. That is a type error and a runtime `TypeError`, and only a fork resolves it.
  - Making need names host-chosen fails too: a factory with generic deps errors.
- **Evidence:** `t4.ts` gives "logger is already provided". ``value(`${p}Db`, 1)`` gives TS2345 `NewKey<`${Pre}Db`,…>`. The cast form ``value<`${P}Mailer`, …>(`${p}Mailer` as any, …)`` compiles and runs (`aMailer` and `bMailer` both work). `needsDb<K>(k)` gives TS2345.
- **Fix:** with no API change, add a README section for publishing a module:
  - provide only keys with a vendor prefix;
  - read shared keys (`logger`, `db`) as needs, never provide them;
  - if the host should pick the prefix, use the one-cast pattern above.

  I do not reverse the no-rename decision. Its measured cost only appears once two vendors break this convention.

### WL-5, Nit: no generic helper can be written over `Registry`

- **Evidence:** `withLogger<N, P>(r: Registry<N, P>) { return r.value("logger", console) }` fails with TS2345. A parameter typed `Registry<{}, {db}>` rejects a registry that has more keys, because of `in out`. The README admits this.
- **Fix:** keep "use `include`". Add a one-line example of a cast-typed helper (`<R extends Registry<any, any>>(r: R): R`) for test tooling.

### WL-6, Nit: a class with one positional class-instance argument gets a misleading error

- **Evidence:** `Svc(db: Db)` turns every member of `Db` into a need, and `start` reports "host is read but never provided", "q is read but never provided". The user wrote `db`.
- **Fix:** add to the `NeverProvided` sentence: "…, or its reader takes a positional argument: wrap it in factory()".

### WL-7, Nit: the null-prototype container breaks common stringification

- **Evidence:** `String(container)` and template literals throw "No default value". `instanceof Object` is `false`. `JSON.stringify` throws on the cycle when any class keeps its deps.
- **Fix:** add a "Limits" line to the README. The null prototype is what makes the keys `constructor` and `__proto__` safe, so keep it.

### WL-8, Nit: `runMain` has no `signal` option

- **Finding:** `run` takes `signal`; `runMain` does not. A supervisor or test harness cannot stop `runMain` without sending an OS signal.
- **Fix:** accept `signal` and combine it with `AbortSignal.any([signal, runAbort.signal])`.

### WL-9, Nit: `aborted` names the next key, not the factory that ignored the signal

- **Evidence:** a factory that sleeps 300 ms without honouring the signal, aborted at 10 ms, gives `aborted "next"` after 302 ms. The slow key is the one that kept start waiting.
- **Fix:** when the abort is first seen after a key resolves, report that key.

### WL-10, Nit: `override` keeps the original provider's needs and takes values only

- **Evidence:** `withNeed.override("real", fake).start()` still needs `url` (TS2741). A fake cannot read other keys or be owned.
- **Fix:** document both. Do not add a factory form unless someone asks for it.

### WL-11, Nit: a declared index-signature need blocks every key

- **Evidence:** `new Registry<Record<string, number>>().factory("sum", …)` gives "sum is read before it is provided: move it up".
- **Fix:** in `NewKey`, test `[K] extends [keyof Needs]` against the literal keys only, the same filter `Unmet` already applies.

## Top 3 improvements

1. **WL-1:** check readers against `Provides` only. Six line edits; measured to remove the order trap and cut instantiations by about 8× on the required 60-step chain.
2. **WL-2:** export a construct signature that takes only `Needs`. Explicit `Provides` cannot lie any more, and no call site changes.
3. **WL-3 and WL-4:** reject all-optional options bags outright, and document how to publish a module (vendor prefix, read shared keys as needs, never provide them).

## Keep

- The core has zero imports, `sideEffects: false`, and the constructor is stripped from the `.d.ts`.
- Third-party classes are rejected with sentences that name the fix (all measured): `Date`, `URL`, `Map`, `Error`, the positional `Pool`, and `EventEmitter` ("captureRejections is optional…").
- Nested and union modules work: a union of modules makes the host provide what every member needs, and the start error lists each missing key.
- Disposal works as documented:
  - it runs newest first and continues past failures;
  - the first failure comes back with `disposeErrors`, and a thrown non-Error value (`plain-secret`) stays out of the message;
  - `asyncDispose` returns the same promise when called twice;
  - an object shared by two keys is disposed once, and a borrowed `value` aliased by a factory is not disposed;
  - keys stay readable after dispose and writes throw.
- `defer` and `own` throw `TypeError` once their factory has returned.
- Cast-only misuse throws `TypeError`, and two parallel `start()` calls build independent containers.

I did not check: Deno or Windows behaviour of `process.on` in `runMain`, or core on runtimes without `Symbol.asyncDispose`; both are guesses. The WL-3 fix and the generic-key workaround as a supported pattern are not measured either.

Risk: the WL-1 patch moves contradictory need types (`number` vs `Db`) from the reader to the host's include; this breaks the expectation at `types.test.ts:464`.
