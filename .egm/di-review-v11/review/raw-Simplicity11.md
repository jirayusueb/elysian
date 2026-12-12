## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                 | What would make it 10                                                                                                                  |
| -------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| CX-loc         | 6          | src (tests excluded): 857 lines in total, 629 of them code (container 431, main 150, errors 41, index 7). I wrote a smaller version in scratch at 426 code lines (286/110/23/7, bun fmt). Against that version, 108 of 111 runtime tests pass, and the clean-architecture consumer (src plus 3 e2e test files) type-checks with 0 errors. | Delete CX-1, CX-2, CX-3 and CX-5. That brings code to about 520 lines (`guess`) and keeps the DX diagnostics.                          |
| CX-type-tricks | 5          | container.ts: 36 type aliases, 56 conditional types, 15 mapped types, 10 `infer`, 10 template-literal types (ast-grep count). The smaller version: 24 / 32 / 7 / 5 / 8. Type instantiations, original → smaller: shape1 124,915→71,252; shape2 1,115,345→590,652 (0.546 s→0.460 s); shape3 386,482→283,555; shape4 17,836→14,553.         | No check runs once per chain step unless it changes a result. Conflict detection moves to start time (CX-1).                           |
| CX-branches    | 7          | Runtime branch points (if, ternary, catch, `??`, `&&`, `\|\|`, `?.`): 64 in the original, 53 in the smaller version. Most of the drop is the disposable-cleanup path and the defensive `try`s.                                                                                                                                            | Delete `runCleanup` and the `leftToContainer` check (CX-2), and the getter-guard `try`s (CX-5).                                        |
| CX-concepts    | 6          | 14 public exports (6 in index, 8 in main), 10 README terms, about 15 distinct type-error sentences, 4 runtime `TypeError`s, 3 error codes. Two extra rules have to be explained: the serve cleanup can be a disposable, with a container-key exception, and index-signature deps are allowed. README is 502 lines.                        | Drop the disposable cleanup and its 3-sentence README caveat (CX-2) and the index-signature rule (CX-3). Fix the union example (CX-6). |

## Findings

### CX-1, Major

- **Scope:** `container.ts` `AddNeeds`, `Conflicting`, `Repeated`, `WithoutRepeats` (about lines 107-140).
- **Finding:** Every need-adding step runs two mapped types over `keyof More & keyof Needs`.
  - `Conflicting` only picks the error _sentence_. Without it, a conflicting need still blocks `start()`.
  - `WithoutRepeats` only keeps hovers from showing `{db} & {db}` twice. No test asserts that.
- **Evidence:**
  - With both removed, `types.test.ts` lines 297 and 632 still fail to compile, but with "port is read but never provided" instead of "conflicting". No other assertion changed.
  - I then moved the check to start time:
    ```ts
    type Unready<N, K> = [N[K]] extends [never]
      ? Conflict<K>
      : NeverProvided<K>;
    ```
    plus `[Needs] extends [never] ? Conflict<"a key">` in `CannotStart`. A probe then printed `"port is read with conflicting types: give every reader of it one type"` on both `start()` and `ContainerOf`.
  - For the literal-collapse case (`"fast"` against `"slow"`) it prints `"a key is read with conflicting types…"`, so that case loses the key name.
  - Shape2 instantiations roughly halved in the smaller version. That build also has other deletions, so how much of the drop is CX-1 alone is a `guess`.
- **Fix:** Make `AddNeeds = [keyof More] extends [never] ? Needs : Needs & More`. Do conflict detection once, in `CannotStart`/`UnmetNeeds`. Delete `Repeated` and `WithoutRepeats`. This is not breaking, apart from message text.

### CX-2, Major [BREAKING]

- **Scope:** `main.ts` `ServeCleanup` (lines 12-18), the `leftToContainer` block (66-71), `runCleanup` (82-88); README "Running a process", step 4.
- **Finding:** `serve` can return a disposable as well as a function. Supporting that needs:
  - an identity scan, `Object.values(container).includes(cleanup)`;
  - a rule that a disposable which is a container key is left to the container;
  - a README caveat that a `.value` disposable is never closed.

  That is one concept and three edge rules, and all it saves is writing `() => server.close()`.

- **Evidence:**
  - The consumer `examples/clean-architecture/src/main.ts` returns `() => app.stop()`.
  - Restricting `ServeCleanup` to `() => unknown` breaks only `run > a disposable returned by serve…` and `run > a container key returned by serve…`, plus 2 type errors in `main.test.ts` (lines 606 and 619).
- **Fix:** Define `type ServeCleanup = () => unknown` and run it with `if (cleanup) await Promise.try(cleanup).catch(fail)`. The README Node example becomes `const s = createServer(...).listen(port); return () => s.close()`.

### CX-3, Major [BREAKING]

- **Scope:** `NamedKey`, `NamedKeys`, `UnmetNamed`, and the index-signature branches of `Unmet`/`RequiredKeys`.
- **Finding:** This code exists so that a provider reading `Record<string, unknown>` works, along with a declared `Registry<Record<string, number>>`. That contradicts the library's own options-bag rule ("would get the whole deps object, secrets included"). A reader with an index signature is exactly a reader that gets every key. The library supports a service-locator shape that it rejects elsewhere.
- **Evidence:**
  - Removing the machinery changes only `types.test.ts` lines 319, 605, 637 and 640.
  - No README use case or consumer file reads an index signature (grep of `examples/clean-architecture`: none).
- **Fix:** Delete the machinery. Reject `string extends keyof D` deps with the same "wrap it in factory()" sentence `ClassTakesDeps` uses, or leave them as ordinary errors.

### CX-4, Nit

- **Scope:** the README rationale for `OptionsBag`.
- **Finding:** Every class gets a full copy of all earlier keys, through `Object.assign(Object.create(null), built)` in `buildKey`. So a `Repo` storing `readonly deps` holds `config` and every other secret. The options-bag check does not limit what a class can _reach_. It stops a class from _interpreting_ the extra keys as options.
- **Evidence:** `container.ts` `buildKey`, the deps copy.
- **Fix:** Keep the check. Reword the reason: "an options bag reads keys it does not name", not "secrets included".

### CX-5, Nit

- **Scope:** the `try/catch` in `errors.ts` `messageOf` and in `isAbort`.
- **Finding:** Both guard against a `message` or `name` getter that throws. That only happens with hostile objects.
- **Evidence:** With them gone, only `start failure > an error whose message getter throws still rolls back as buildFailed` fails. `errors.ts` goes from 41 to 23 code lines in the smaller version.
- **Fix:** Use `cause instanceof Error ? \`: ${cause.message}\` : ""`and drop both`try`s.

### CX-6, Nit

- **Scope:** README "Feature modules", lines 113-118.
- **Finding:** The `include(cond ? a : b)` example uses modules that provide _different_ keys (`cache` and `cacheStats`). The host cannot read either key without narrowing, so the example shows a useless union. The real use case is two adapters for one key.
- **Evidence:** A probe of `include(rand ? classModule("cache", Redis) : classModule("cache", Mem))` gives `c.cache: Mem | Redis` in the original. Without `NeedsOf`/`AnyKey` (my smaller version) it is a TS2345, so union support does earn its roughly 10 lines.
- **Fix:** Keep the union support. Change the example to two adapters of `cache`, each typed as a port (`(): CachePort => new Redis()`).

## Top 3 improvements

1. **CX-1:** move conflict detection to start time and delete the per-step `Conflicting`/`WithoutRepeats`. This cuts type cost with no API change.
2. **CX-2 [BREAKING]:** the serve cleanup becomes a function only. This deletes the identity scan, `runCleanup`, and a README caveat.
3. **CX-3 [BREAKING]:** drop index-signature deps support. That removes 3 aliases and 2 conditional branches, and the options-bag rule stops contradicting itself.

**Smallest version that covers the README:** 426 code lines, against 629 now. It keeps `value`, `class`, `factory` (signal/defer/own), `include`, `override`, `start` with rollback, idempotent reverse dispose, `ContainerError`, and `run`/`runMain` with `stop`, `stopTimeout` and `stopSignals`. It drops CX-1, CX-2, CX-3, CX-5, union include, union-key rejection, `OptionsBag` and `PassedWhole`. I recommend restoring the last four, which costs about 60 lines (`guess`), because they catch real mistakes with clear messages.

## Keep

- An immutable `Registry`, where `override` keeps the key's position in the build order.
- One deps object per class, with needs inferred from the constructor.
- Error sentences used as parameter types.
- The `ReadsAllKnown` guard on unannotated factories, and plain-intersection accumulation with `Flat` applied only in `Container` (see the TS2589 and exponential-cost lessons).
- The `Disposals` seen-set, which the alias factory and the `own`-then-return pattern need.
- All-or-nothing start with rollback, and `disposeOnce` returning one promise.
- `/main` as a separate entry: `main.ts` imports only `isAbort`, so core users never load it.
- The `runMain` keep-alive timer and the exit on a second signal.
- `stopTimeout`. Orchestrators already enforce a grace period, but it is still how you get a logged exit 1 before SIGKILL.
- `SingleKey`: a union key would make the container claim both keys exist when only one is built at runtime.

Not checked: Node and Deno runs of the smaller version, `noUncheckedIndexedAccess` and `isolatedDeclarations` against it, the consumer's runtime e2e tests against it, and how much of the type-cost drop each deletion causes on its own. Scratch dir `/tmp/di-review11-Simplicity11` is deleted.
