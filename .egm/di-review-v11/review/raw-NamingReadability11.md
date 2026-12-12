The names are mostly good. I found one Major issue: `FactoryContext.signal` reads like a lifetime signal, but it only covers `start()`. Everything else is internal naming or wording drift, and none of it is a blocker.

## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | What would make it 10                                        |
| ----------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| NR-public-names   | 8          | About 29 of 32 public names (91%) are guessable from their names (Registry, value, class, factory, include, override, start, Container, ContainerOf, FactoryContext, defer, own, ContainerError, code values, key, disposeErrors, run, runMain, Startable, RunSource, Serve, ServeCleanup, RunOptions, RunMainOptions, signal ×3, onError, stopTimeout, stopSignals). Misses: `FactoryContext.signal` (start-only lifetime; probe: `factory signal aborted after dispose: false`), `own` (the platform name is `DisposableStack.use`, but the behaviour differs, so it is acceptable), and the code `aborted` (the other two are `buildFailed` and `disposeFailed`).                                   | Rename the start-only signal (NR-1).                         |
| NR-internal-names | 7          | 36 type aliases and 12 runtime helpers. Misleading names: `ReadsAllKnown` (container.ts:129) means "reads only known keys"; `markSeen` (container.ts:556) returns "was new"; `Unmet` (:87) and `UnmetNeeds` (:261) share a root but are two concepts; `#set` (:411) builds a new registry. Error-sentence types use three naming styles: `IncludeError`/`ClassError`, `WrongType`/`NeverProvided`/`CannotStart`, and `ClassTakesDeps`/`GenericRegistry`/`OptionsBag`/`PassedWhole`.                                                                                                                                                                                                                    | NR-3 renames and one suffix rule for the sentence types.     |
| NR-readability    | 7          | Longest function: `run`, 40 lines including the signature (main.ts:42-81), with 3 closures. In container.ts the longest are `buildKey` and `buildContainer` at 29 lines each. Deepest closure nesting is 3 (withStopTimeout → arm → setTimeout callback). Deepest type nesting is 5 conditionals (`NewKey` :59-70, `ClassError` :209-227). 2 type tricks have no comment: the conflict-sentence pass-through in `NeverProvided` (:253-255) and the any-guard `[unknown] extends [Provides]` in `IncludeError` (:186). The published `factory` signature repeats `ReadsAllKnown<D, Needs, Provides> extends true` twice, and `[RequiredKeys<Needs>] extends [never]` appears 3 times (:24, :386, :389). | Name the repeated conditionals (NR-4). Comment the 2 tricks. |
| NR-consistency    | 7          | One concept, two or three words: "reverse order" (README 4) / "newest first" (src 4, README 1) / "reverse build order" (test 1); "borrowed" (README 4, src 0) / "given" (src 3, tests 7). "host" appears 23 times in the README and in 4 error sentences but is not in Terms. The Terms entry for Needs leaves out declared needs, while the errors say "(read or declared)". Sentence drift: "before its reader" (:256) vs "before its first reader" (:66, :194). `boom` has two shapes across the test files (container.test.ts:40, main.test.ts:154).                                                                                                                                               | NR-5 and NR-6.                                               |

## Findings

### NR-1, Major [BREAKING]

**Scope:** `FactoryContext.signal` (container.ts:5-6), README:105.

**Finding:** Users meet three signals with the same name: `RunOptions.signal`, `serve(container, signal)` and `FactoryContext.signal`. The first two last for the whole run. The factory one stops mattering once `start()` resolves. A user who passes it to a background loop or an `addEventListener("abort")` expects the loop to end at dispose, and it never does. The README needs a paragraph plus an `AbortController` + `defer` workaround to explain this, which shows the name alone does not carry the lifetime.

**Evidence:** Scratch probe (start, dispose, then read `signal.aborted`) printed `factory signal aborted after dispose: false`. The doc comment says "Aborts while `start()` runs only" (container.ts:5).

**Fix:** Rename the field to `startSignal`, so call sites read `factory("db", async ({ url }, { startSignal, own }) => …)`. Update the README, tests and the doc comment. Runtime behaviour does not change.

### NR-2, Major

**Scope:** `ClassError` (container.ts:209), the `class()` constraint (:302).

**Finding:** `.class("a", AbstractClass)` gives the error "a class takes one deps object: wrap it in factory()". The abstract class already takes one deps object, so this points the user at the wrong fix.

**Evidence:** In scratch, `abstract class A { constructor(readonly d: { x: number }) {} }` followed by `.value("x", 1).class("a", A)` gave TS2345 with `"a class takes one deps object: wrap it in factory()"`. A patched copy of `container.ts` gave `"an abstract class cannot be built: provide a concrete subclass"`. The repo's types.test.ts compiled with 0 errors against the patched copy. Check time on the 200-key mixed shape was 0.19 s for both the original and the patched copy.

**Fix:** Change the constraint to `C extends abstract new (...args: never) => unknown`, make `DepsOf` match `abstract new`, and start `ClassError` with `C extends new (...args: never) => unknown ? <current body> : "an abstract class cannot be built: provide a concrete subclass"`.

### NR-3, Nit

**Scope:** Internal names in container.ts.

**Finding:**

- `ReadsAllKnown` (:129) is true when D reads _only_ keys that are already known (needs or provided), with matching types. The name says it reads _all_ of them. A reader trying to understand the exponential-cost guard in `factory` gets the wrong model.
- `markSeen` (:556) returns `false` when the value was already seen, so `if (!this.markSeen(value)) return` (:566) reads as a double negative.
- `Unmet` (new needs from one read) and `UnmetNeeds` (the error object shown at start) share a root but mean different things.
- `#set` returns a new registry.

**Evidence:** Lines cited above. The comment at :126-127 says "adds no key and that `Needs & Provides` satisfies".

**Fix:** Rename `ReadsAllKnown` → `ReadsOnlyKnown`, `markSeen` → `firstSeen`, `Unmet` → `NewNeeds` (and `UnmetNamed` → `NewNamedNeeds`), `#set` → `#with`. Keep `UnmetNeeds`: users see it in error text, and it reads well there.

### NR-4, Nit

**Scope:** The `factory` and `start` signatures (container.ts:319-337, :383-391).

**Finding:** The published `index.d.ts` hover for `factory` is one line of about 420 characters that contains `ReadsAllKnown<D, Needs, Provides> extends true ? …` twice. `start` repeats `[RequiredKeys<Needs>] extends [never]` twice, and `ContainerOf` repeats it a third time.

**Evidence:** dist/index.d.ts, the `factory<K extends string, V, D…` line. In a scratch A/B with `type FactoryDeps<D, Needs, Provides, K>` and `type FactoryNeeds<D, Needs, Provides>`:

- Check times were the same within noise: 200-step chain 0.517-0.525 s → 0.514-0.544 s, 200-key mixed 0.185-0.191 s → 0.191-0.204 s, module shape 0.006-0.008 s → 0.006 s.
- The error text was byte-identical.

**Fix:** Add `FactoryDeps` / `FactoryNeeds` and use them in `factory`. Add `type HasNoRequiredNeeds<Needs> = [RequiredKeys<Needs>] extends [never]`-style aliases, or one `StartThis<Needs>`, for the three uses. Add a one-line why-comment on `NeverProvided`'s `K extends ConflictingRead<string>` pass-through (without it, a conflict key would be printed as a second sentence wrapped inside the first) and on `IncludeError`'s any-guard.

### NR-5, Nit

**Scope:** README Terms (:65-76), with the type-error sentences as evidence.

**Finding:**

- "host" appears in 4 type-error sentences ("leave it to the host", "a host that provides it", "the concrete host") and 23 times in the README, but it is never defined.
- The Terms entry for Needs ("keys … no earlier provider gives") leaves out declared needs, while two error sentences say "(read or declared)".

**Evidence:** README:72, container.ts:66, :194, :256; grep counts above.

**Fix:** Add a term: "**Host**: the registry that includes a module and provides its needs; the one you start." Extend Needs with: "…, plus keys declared with `new Registry<{ db: Db }>()`."

### NR-6, Nit

**Scope:** README, src comments, tests, error sentences.

**Finding:** Several concepts are named two or three ways:

- Dispose order: "reverse order" / "newest first" / "reverse build order".
- Non-owned values: "borrowed" (README) vs "given" (src: "already built or given", :555, :565; tests: 7 uses).
- Error sentences: "before its reader" (:256) vs "before its first reader" (:66, :194).
- Test helper `boom` is `() => never` in container.test.ts:40 but `(message) => () => never` in main.test.ts:154.

**Evidence:** Grep counts in the scorecard.

**Fix:** Use "newest first" everywhere (it is the most exact) and "borrowed" everywhere. Change :256 to "before its first reader". Rename the main.test.ts helper to `throws(message)`.

### NR-7, Nit

**Scope:** Generic-registry errors (README:430, :495).

**Finding:** The README quotes the "a generic Registry cannot add keys…" sentence. In scratch, that sentence appears only for `Registry<any, any>`. A truly generic `Registry<N, P>` prints internal types instead, and the README's Limits entry covers exactly this generic case without quoting any error text.

**Evidence:**

- `x.value("z", 1)` → `not assignable to parameter of type 'NewKey<"z", N, P>'`.
- `r.override("z", 1)` → `'"z" extends keyof P ? keyof P & "z" : "z was never provided"'`.

**Fix:** In README Type errors, add: "`NewKey<"z", N, P>` or an unresolved `extends keyof P` type: a method call on a generic `Registry<N, P>`; see Limits." A types-only fix is not possible without resolving N and P.

## Top 3 improvements

1. NR-1: rename `signal` → `startSignal` [BREAKING]. This removes the README workaround paragraph and the most likely lifetime bug in user code.
2. NR-2: a separate sentence for abstract classes. The fix is measured as cost-neutral and passes types.test.ts.
3. NR-3 + NR-4: rename `ReadsAllKnown` → `ReadsOnlyKnown` and name the two `factory` conditionals. This makes the hardest-to-read signature in the package scan cleanly, at no measured type cost.

## Keep

- The "key: fix" error sentences as parameter types. Every probe for duplicates, needs, `then`, union keys, options bags, positional constructors and wrong types printed its fix inline.
- `UnmetNeeds<…>` with one property per missing key: TS2739 lists every missing need (3 sentences in the probe).
- `PublicShape` / `Disposers`: the error prints `Omit<F, Disposers>`, which is readable.
- The verb set `value`/`class`/`factory`/`include`/`override`/`start`, and `defer`, which matches `DisposableStack.defer`.
- `own` over `use`: it skips duplicates and does nothing for values without a disposer, so the platform name would mislead.
- The `@internal` constructor: it is stripped in dist, so the public `new Registry()` takes no arguments.
- Plain-intersection `Provides`/`Needs` (per the TS2589 lesson), even though registry hovers show `{…} & {…} & …` chains.

I did not check the Node/Deno smoke tests, the runtime test suite, the tree-shaking bundle size (I only read the existing dist), or editor completion lists. The A/B checks used patched copies of `container.ts` in a scratch directory, now deleted; the repo is untouched. Risk: NR-1 breaks every factory that destructures `signal`.
