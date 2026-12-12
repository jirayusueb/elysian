## Scorecard

| Metric        | Score | Measured value / evidence                                                                                                                                                                                                                                                    | What would make it 10                                                                            |
| ------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| TS-min-import | 8     | Minified with `bun build --minify --target=node`, bytes (gzip -9). Error class only: 337 (256). `Registry` only: 3004 (1359). value+start+read: 3041 (1376). All six `Registry` methods: 3088 (1400). `run`: 3781 (1608). `runMain`: 4259 (1780). Rolldown agrees within 3%. | Make the error-only floor smaller and keep the rest. The numbers below show little left to gain. |
| TS-dead-code  | 7     | `Registry` methods cannot be shaken, so the fixed core is about 3.0 KB min / 1.36 KB gz. Using all six methods costs only +84 B over `new Registry()` alone. Core ablation below.                                                                                            | Split the core by feature. Saves about 0.4 KB, not worth the cost.                               |
| TS-flags      | 9     | `"sideEffects": false` is correct. The only top-level work is class and function definitions. The `/* @__PURE__ */ new Map()` default argument is annotated. No `import`/`node`/`browser` conditions, which are not needed.                                                  | Nothing needed.                                                                                  |
| TS-dist       | 8     | `index.js` 6331 B, `main.js` 2896 B, `errors.js` 1200 B. Two entry points, `.` and `./main`, share the `errors.js` chunk. No sourcemaps. `.d.ts` files carry no `isAbort` and no `@internal`. `files: ["dist"]` is correct.                                                  | See DI-TS-3 and DI-TS-4.                                                                         |

Type-check cost with `tsc` 7.0.2 (`--extendedDiagnostics`, `--ignoreConfig`, `lib esnext,dom`, strict). The scratch files are in `/tmp/di-review7-TreeShaking/tc/`.

| Case                                                                                                               | Instantiations | Check time |
| ------------------------------------------------------------------------------------------------------------------ | -------------- | ---------- |
| Baseline (one `.value`)                                                                                            | 5k             | 0.005 s    |
| Chain of 100 keys, each class reads the previous key                                                               | 57k            | 0.043 s    |
| Chain of 200 keys                                                                                                  | 108k           | 0.175 s    |
| Chain of 400 keys                                                                                                  | 210k           | 0.913 s    |
| Host that includes 50 modules (200 keys; each module needs the previous one's last key, resolved by include order) | 112k           | 0.062 s    |

- The chain does not scale linearly. 100→200 keys costs 4×, and 200→400 costs 5×, so it is worse than quadratic.
- Instantiation count is close to linear, so the extra time comes from the cost per instantiation growing. That is a guess about the cause. The timings themselves are measured.
- A 50-module host with inferred needs is cheap. 200 real chained keys is already above anything normal use should reach.
- A wrong include order reports the sentence "d1 is read before it is provided: include this module earlier" at the right call. A second TS2684 error follows on `.start`, quoting a long `Entry<…> & … 194 more …` type.

Ablation: bytes saved if the mechanism were removed. Measured in the `runMain` bundle (4236 B baseline for this run; 4259 B for the first run). Treat a few bytes as noise.

| Mechanism                                            | Min B | gz B         |
| ---------------------------------------------------- | ----- | ------------ |
| `forwardAbort` (outer-signal forwarding)             | 126   | 27           |
| `openContext` `assertRunning` (end-of-factory guard) | 124   | 68           |
| `disposeOnce` (idempotence)                          | 104   | 39           |
| `defineProperty` with explicit attributes            | 72    | 29           |
| `rollBack`                                           | 56    | 18           |
| `reservedKey` check                                  | 43    | 21           |
| `seen` dedupe                                        | 27    | 8            |
| `runMain` `stopTimeout` and `watched` wrappers       | 235   | not measured |

The `disposerOf` fallback ablation crashed my script (pattern mismatch), so it has no number.

- Every one of these is under 130 B min and under 70 B gz. Together they are roughly 0.6 KB, a small share of the ~3 KB core.
- No single mechanism is worth reversing. None of them needs a `[REVERSES DECISION]` flag.

## Findings

### TS-1, Nit

- **Scope:** `Registry` shape (`container.ts`)
- **Finding:** The class carries six methods plus `build` and `Disposals` in every import of `Registry`. That is a 3004 B floor, whether the caller uses one method or all six.
- **Evidence:** `.value` only is 3041 B. All six methods is 3088 B. A tiny use costs 3 KB min, 1.36 KB gz.
- **Fix:** Shaking would require standalone functions (`value(registry, key, v)`). That adds only about 50 B of savings for much worse ergonomics. Keep the class. No action.

### TS-2, Nit

- **Scope:** `package.json` exports and dist layout
- **Finding:** `run` and `runMain` live in `./main`. A `run`-only importer pays `Registry` (3 KB) plus `run` (+777 B) only because the user also builds a `Registry`. The split itself is right.
- **Evidence:** `run` bundle is 3781 B, `runMain` is 4259 B (+478 B over `run`). `runMain` is the only code that reads `process`, so Deno and Node need no special handling, and keeping it in a separate entry costs nothing.
- **Fix:** None. Do not fold `runMain` into `run` options, because `process` would then reach every `run` importer. Optional: a leaner `runMain` would save about 235 B, but only by removing `stopTimeout`, which is an owner decision.

### TS-3, Nit

- **Scope:** `dist` hygiene, `package.json`
- **Finding:** `package.json` has no `"main"` or `"module"` field. Only `exports` is set, which is fine for Node >= 24 and modern bundlers. A tool that ignores `exports` cannot resolve the package.
- **Fix:** Optional. Add `"module": "./dist/index.js"` for old resolvers. Skip if the target is Elysia >= 2 only.

### TS-4, Nit

- **Scope:** `dist/main.d.ts`
- **Finding:** Public types stay free of `@types/node`. The comment says so, and `signals` is typed `readonly string[]`. Good. There are no `/// <reference>` lines.
- **Evidence:** `.d.ts` was grepped and contains no `errors` import or `@internal`.
- **Fix:** None. Keep it.

### TS-5, Major (types, not bytes)

- **Scope:** `Registry` type inference with long single chains
- **Finding:** Check time grows worse than quadratic in chain length: 100 keys 0.043 s, 200 keys 0.175 s, 400 keys 0.913 s. The code comment says "hundreds of keys tsc can check". A single 400-key `Registry` is slow, but modules (the 50×4 host above) stay near 0.06 s.
- **Evidence:** The chain figures above. The `host.ts` case shows module composition avoids the growth.
- **Fix:** Document "split large registries into modules; about 200 keys per chain is comfortable". No API change needed. If you want the limit gone, the `Provides & Entry<…>` intersection would need to flatten (`Flat<>`) per step. That is a guess about the cause, and I did not test it.

### TS-6, Nit

- **Scope:** Error messages for wrong include order
- **Finding:** A misordered `include` produces two errors. The first is the clear sentence ("read before it is provided: include this module earlier"). The second, TS2684 on `.start()`, prints a `Registry<Flat<…>, Entry<…> & … 194 more …>` type. This second error is noise that buries the useful first one.
- **Evidence:** Output from `hosterr.ts` (swap of `mod1` and `mod2`).
- **Fix:** This is a cascade from the first error. The failing include should also return the registry unchanged or `never`-typed so only one error appears. This is a type-level change and I did not try it.

## Top 3 improvements

1. Document the chain limit (TS-5). Measured cost rises sharply past ~200 keys in one chain, and modules avoid it.
2. Cut the cascaded second type error after a bad include (TS-6).
3. Optional: add a `"module"` field (TS-3), which is cheap and harmless.

## Keep

- `"sideEffects": false` with no top-level side effects.
- `run` and `runMain` in a separate `./main` entry, so only `runMain` touches `process`.
- Published `.d.ts` free of `@types/node`.
- The class-based `Registry`. Shaking its methods would save only about 50 B and cost ergonomics.
- Every protection mechanism (forwarding, rollback, idempotent dispose, reserved key, `assertRunning`). All together they cost about 0.6 KB min and 0.2 KB gz.

I did not measure Deno, or any bundler other than bun and rolldown. I did not run the repo build or `tsrs`; the type-check numbers come from `tsc` 7.0.2 on a copy of `src` in `/tmp`.
