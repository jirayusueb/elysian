## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | What would make it 10                                                          |
| ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| NR-public-names   | 9          | 28 of 31 public names are guessable (90%). Near-misses: `own` (a DisposableStack user guesses `use` or `adopt`; the `container.ts` JSDoc explains why it avoids Elysia's `.use()`), `runMain` (only makes sense if you read "main" as the entry point), `aborted` (the other two codes use the `<verb>Failed` shape). Parameter-level misses: `run(source, …)` and `override(key, value)`, where the README says `fake`.                                                                                                                                                                                                                                                          | Rename the two parameters (NR-4). No rename of an exported name earns a break. |
| NR-internal-names | 7          | One unmet-needs sentence has 4 names (NR-2). `Has`/`Wants` mean `Provides`/reads: 29 and 20 uses in `diagnostics.ts` (NR-5). `isAbort` actually means "clean stop", `#firstSeen` changes state, and `lateFailure` holds an exit code (NR-6). Controller names follow one pattern: `startAbort`/`failAbort`/`osAbort`.                                                                                                                                                                                                                                                                                                                                                             | NR-2, NR-5, NR-6.                                                              |
| NR-readability    | 8          | Longest function including its signature: `runMain`, 42 lines (main.ts:199-240; 47 with the overload). Next is `include`, 36 lines, and 19 of them are an inline 3-level conditional parameter type. Deepest runtime nesting is 3 (`buildContainer`: try > for > if). Deepest type nesting is 4 inline (`NewKey`) and 7 through aliases. Uncommented type tricks: 2. The `[A] extends [B]` wrap that stops distribution is used 30 times and is not in the idiom header at diagnostics.ts:15-20. `SingleKey<K, A = K>` copies K so it does not distribute, and the comment only hints at that. `[RequiredKeys<Needs>] extends [never]` appears 3 times (container.ts:47,176,179). | NR-3, NR-7.                                                                    |
| NR-consistency    | 8          | Two words for one concept: "source" (src 13 uses, main.test.ts:323 "is a source") and "startable" (main.test.ts:653, README "Custom startables"). README mixes "disposal failures" (1) and "dispose failures" (2). The runtime TypeError quotes the key (`"db" is already provided`) and the type sentence does not (`db is already provided`), so grepping for one misses the other. I left that alone because tsc would print an escaped `\"` inside a literal type. The two exported container types do not compose (NR-1).                                                                                                                                                    | NR-1, NR-4, NR-8.                                                              |

## Findings

### NR-1, Major

**Scope:** `src/main.ts:32` (`Serve`), `src/main.ts:156` (`callServe`).

**Finding:** `Serve<C extends AsyncDisposable>` rejects the package's own public container type. A user who types a serve function separately with `Serve<ContainerOf<typeof app>>` gets an error about `AsyncDisposable` instead of a working type.

**Evidence:** the probe `export const serve1: Serve<AppContainer> = ({ port }) => {}`, where `AppContainer = ContainerOf<typeof createRegistry>`, fails:
`TS2741: Property '[Symbol.asyncDispose]' is missing in type 'Readonly<{ readonly port: number; }>' but required in type 'AsyncDisposable'`.
On a /tmp copy with `export type Serve<C> = (` the probe passes, and `types.test.ts`, `container.test.ts` and `main.test.ts` all type-check with exit 0.

**Fix:** `export type Serve<C> = (container: C, signal: AbortSignal) => …`. Drop the constraint on `callServe` too. It only relaxes the type, so nothing breaks.

### NR-2, Nit

**Scope:** `src/diagnostics.ts:255-267`, `src/main.ts:19`.

**Finding:** One sentence, "k is needed but never provided", has four type names: `UnmetNeedError<K>`, `UnmetNeedsError<Needs>`, `UnmetNeeds<Needs>` and, in main.ts, `NeedsSentence<S>`. The first three differ by one letter. main.ts also uses a different suffix ("Sentence") from diagnostics.ts ("Error").

**Evidence:** On the /tmp copy, `export type UnmetNeedsError<Needs> = keyof UnmetNeeds<Needs>;` gave an error diff against the original probe (18 mistakes) that differed only in the file name. All 3 test files type-checked.

**Fix:** Define `UnmetNeedsError` as `keyof UnmetNeeds<Needs>`, which removes one hand-written derivation. Rename `NeedsSentence` to `UnmetNeedsErrorOf<S>`. Keep `UnmetNeeds`: users see it in TS2741 output and it reads well there.

### NR-3, Nit

**Scope:** `src/container.ts:120-140`.

**Finding:** `include` is the only builder method that writes its check inline: a 3-level conditional in the parameter. `value`, `class` and `factory` each delegate to a named alias in diagnostics.ts (`NewKey`, `ClassError`, `FactoryDeps`).

**Evidence:** On the /tmp copy, I moved the conditional to `export type IncludeArg<M, Needs, Provides>` in diagnostics.ts, with the two comments kept, and the parameter became `module: IncludeArg<M, Needs, Provides>`. M still infers, the error texts are byte-identical to the original probe, and all 3 test files pass tsc. With this change `include` drops from 36 to about 18 lines.

**Fix:** Move the conditional as described. On a generic host, the error then prints `IncludeArg<…>`, which matches the documented `NewKey<"z", N, P>`.

### NR-4, Nit

**Scope:** `src/main.ts:52,57,62,145-150,195,200,233`, README "Running a process" step 1, `main.test.ts:323`.

**Finding:** The `run`/`runMain` parameter `source` adds a fourth noun next to Registry, Module and Host. Its type is `Startable`, and the README Terms list never defines "source". Separately, the `override` parameter is named `value`, but the README API table and Tests section call it `fake`.

**Evidence:** "source": 13 uses in src, 11 in the README. Tests use both "is a source" (323) and "is a startable" (653). `override(key, value: PublicShape<…>)` is at container.ts:160.

**Fix:** Rename the parameter to `startable` and `override`'s second parameter to `fake`. Parameter names are not part of the API, so nothing breaks. Update README step 1 and the test name to match.

### NR-5, Nit

**Scope:** `src/diagnostics.ts` (`NewNeeds`, `MismatchedKeys`, `WrongTypeError`, `UnprovidedOptionalKeys`, `ClassError`, `ConcreteClassError`, `OptionsBagError`, `PassedWholeKeys`).

**Finding:** `Has` is always the `Provides` argument at every call site (`NewNeeds<Provides, …>`, `ClassError<Provides, C, K>`, `WrongTypeError<Provides, ModuleNeeds, …>`). The same file also uses `Needs`/`Provides`/`More` elsewhere, so a reader has to map two vocabularies onto each other.

**Evidence:** 29 uses of `Has` and 20 of `Wants`.

**Fix:** Rename `Has` to `Provides` and `Wants` to `Reads`.

### NR-6, Nit

**Scope:** `src/errors.ts:40`, `src/container.ts:357`, `src/main.ts:221`.

**Finding:** Three internal names do not say what the code does:

- `isAbort` returns false for an `aborted` ContainerError that has `disposeErrors`. It really means "is a clean stop".
- `#firstSeen(value)` adds the value to a Set but reads like a getter.
- `lateFailure: 0 | 1` holds an exit code.

**Evidence:** errors.ts:47-48 (`return error.code === "aborted" && !error.disposeErrors?.length`); container.ts:357-362; main.ts:234 (`code || lateFailure`). 12 sites in total.

**Fix:** Rename them to `isCleanStop`, `#markSeen` and `lateCode`.

### NR-7, Nit

**Scope:** `src/diagnostics.ts:15-20`, `src/diagnostics.ts:29`.

**Finding:** The "Repeated idioms" header lists three tricks. It leaves out the one the file uses most: wrapping `[A] extends [B]` so the check does not distribute (30 uses across src). The `A = K` default in `SingleKey` keeps an undistributed copy of the union, and the comment does not say so.

**Fix:** Add one line to the header ("`[A] extends [B]` compares whole types: a bare type parameter would distribute over a union"). Add one line on `SingleKey` ("`A` is `K` before distribution").

### NR-8, Nit

**Scope:** `src/main.ts:28`, README "Errors".

**Finding:** The `ServeCleanup` JSDoc reads "Run once the run stops", which uses "run" as both verb and noun. The README calls `disposeErrors` "further disposal failures" but says "dispose failure" twice elsewhere.

**Fix:** Change the JSDoc to "Called once the run stops, before the container disposes." Use "dispose failures" throughout the README.

## Top 3 improvements

1. NR-1: drop the `AsyncDisposable` constraint on `Serve`, so `Serve<ContainerOf<…>>` compiles. It is the only finding a user hits as a compile error.
2. NR-3 together with NR-2: move `include`'s check into `IncludeArg` and define `UnmetNeedsError` as `keyof UnmetNeeds`. Both were tested on the /tmp copy and leave every error text unchanged.
3. NR-4 together with NR-5: one noun per concept (`startable`, `fake`, `Provides`/`Reads`).

## Keep

- Every exported name, the method verbs (`value`/`class`/`factory`/`include`/`override`/`start`) and `defer`/`own`. No rename earns a `[BREAKING]` cost, so I propose none.
- The "`<key> <problem>: <fix>`" sentence shape of the type errors. All 18 probed mistakes print a sentence a user can act on.
- The declaration-emitted hover types are readable: `Registry<{ db: Db }, { readonly repo: Repo }>`, and the started container flattens once.
- The `xAbort` naming for AbortControllers, and comments that explain why the code is shaped the way it is (`in out`, `this:` typing, the null prototype).

I did not check type-cost timings on the four benchmark shapes. My guess is that NR-2 and NR-3 change no chain type, but I did not measure it. I also did not run bun tests, check tree shaking, or read `test/fixtures/*`. The /tmp scratch directory is deleted.
