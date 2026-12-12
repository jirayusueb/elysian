## Scorecard

| Metric        | Score | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | What would make it 10                                                                                           |
| ------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| TS-min-import | 8     | Same entries via bun and rolldown, minified, in bytes (gzip -9 in brackets): (a) `ContainerError` alone 342/338 [258/251]. (b) `Registry` alone 3545/3511 [1573/1554]. (c) value+start+read 3584/3552 [1594/1575]. (d) `runMain` 5337/5287 [2216/2165]. (e) `run` 4943/4882 [2060/2019]. Through `dist` with rolldown: `ContainerError` 319, `Registry` 3507, `runMain` alone 1952, `run`+`Registry` 4824, `runMain`+`Registry` 5242. Unused imports of everything: 15 bytes, fully removed.                                                                                 | Shrink the fixed 3.5 KB `Registry` floor, or accept it. See TS-1.                                               |
| TS-dead-code  | 7     | Class methods cannot be shaken, so `override`, `include` and `class` ride along with `value`: (f) all methods 3609 vs (c) 3584, and `override` adds +0. The only per-feature cost is in `run`/`runMain`. Ablations on a runMain bundle (full 5414/2253 gz): drop `stopTimeout` -361 (-119 gz); drop the `isAbort` shape logic -140; drop `messageOf` -98; drop the serve-return check -90; drop `assertRunning` -85; drop `forwardAbort` -152 (gz +8, it compresses to nothing); drop the `seen` set -32; drop the per-key deps copy -54; drop rollback `disposeErrors` -39. | A `Registry` floor under 3 KB; nothing in `Registry` that a pure `value`+`start` user pays for.                 |
| TS-flags      | 9     | `package.json` has `"sideEffects": false`. No module has top-level side effects: `#providers = /* @__PURE__ */ new Map()` is annotated, the classes are pure. `exports` has `.` and `./main` with `types` before `default`. Tree shaking worked in both bundlers.                                                                                                                                                                                                                                                                                                            | Add `"module"`/`"main"` fallbacks only if node10 resolution matters (guess: it does not at `engines.node>=24`). |
| TS-dist       | 8     | `dist` is 3 JS chunks: `index.js` 7344, `main.js` 3267, `errors.js` 1196 = 11.8 KB raw, 3.7 KB gzipped together. Unminified, unhashed, no sourcemaps. `d.ts` is clean: `index.d.ts` exports only `Registry`, `ContainerError` and four types. `main.d.ts` exports `run`, `runMain` and the option types. `isAbort` is not in the `d.ts` (`stripInternal`). The `errors.js` chunk is not reachable through the exports map.                                                                                                                                                   | Fix the type-cost curve (TS-2) and the O(n²) runtime (TS-3).                                                    |

Type cost (tsc, `--extendedDiagnostics`, no TS2589 in any shape):

| Shape                                                        | Check time | Instantiations |
| ------------------------------------------------------------ | ---------- | -------------- |
| baseline import only                                         | 0.004s     | 7,083          |
| (1) 60-step need-adding chain                                | 0.038s     | 122k           |
| (2) 200-step need-adding chain                               | 0.526s     | 1.06M          |
| (3) 200-key mixed chain                                      | 0.199s     | 464k           |
| (4) 2 need-adding factories + 20 unannotated `(d) => d.prev` | 0.016s     | 26k            |
| 200-step chain, each reader reads 2 shared needs + 1 new key | 0.666s     | 1.35M          |
| host including 50 modules (each with 2 factories + 1 value)  | 0.046s     | 105k           |
| 400-step chain (probe)                                       | 3.33s      | 4.03M          |
| 400-step shared-needs chain (probe)                          | 3.60s      | 5.12M          |
| 100 unannotated `(d) => d.prev` after 1 need (probe)         | 0.075s     | 168k           |
| host including 200 modules (probe)                           | 0.452s     | 410k           |

Runtime (best of 5, half factories and half values, `new Registry()` then chained `.value`/`.factory`, then `start()`):

| Keys | Registry build | `start()` on Bun | `start()` on Node 26 (bundled) |
| ---- | -------------- | ---------------- | ------------------------------ |
| 200  | 0.15 ms        | 0.20 ms          | 1.15 ms                        |
| 2000 | 10.2 ms        | 21.7 ms          | 133 ms                         |
| 5000 | 47 ms          | 140 ms           | 899 ms                         |

On Node, registry build is 0.63 ms at 200 keys, 55 ms at 2000, and 365 ms at 5000.

## Findings

### TS-1, Nit

Scope: `Registry` fixed cost.
Finding: Using any part of `Registry` costs about 3.5 KB minified (1.6 KB gzipped). Only the error class alone (340 B) and `run`/`runMain` can be shaken. `run` costs +1.3 KB on top of `Registry` and `runMain` costs +1.7 KB. `withStopTimeout` is the largest single mechanism, at 361 B of the 5.4 KB runMain bundle.
Evidence: bundles (b) to (e) above; the stopTimeout ablation.
Fix: Nothing needed. Splitting `include`/`override` out of the class would save nothing (f vs c). I would not trade the fluent API for bytes.

### TS-2, Nit

Scope: type-check cost curve.
Finding: Cost grows about quadratically with chain length. 60 to 200 steps is 14x the time (0.038s to 0.526s), and 200 to 400 steps is 6.3x (3.3s). It stays clean: no TS2589 at 400 steps, 200 included modules, or 100 unannotated factories. Realistic hosts (50 modules) cost 0.05s.
Evidence: table above.
Fix: Only matters for single chains of 300 or more keys. The advice is to split into modules and `include` them: 200 keys as 200 modules cost 0.45s against 0.53s for the 200-step chain. That is not enough to justify a design change. Keep the README advice "modules over giant chains" (guess: it is already there).

### TS-3, Major

Scope: runtime `start()` and registry build are O(n²).
Finding: Two copies run once per key. `buildKey` does `Object.assign(Object.create(null), built)` for every class or factory (`container.ts` `buildKey`, the `deps` line). `#with` does `new Map(this.#providers)` on every chained call. A value-only registry starts in 0.32 ms at 2000 keys, so the deps copy is the whole cost: factories take 21.7 ms at 2000 and 140 ms at 5000 on Bun, and 133 ms and 900 ms on Node. Build is quadratic too: 10 ms at 2000 keys and 47 ms at 5000. The repo code already marks the build copy with `shortcut:`, but the deps copy is not marked.
Evidence: the runtime table; the value-only probe (0.32 ms at 2000, 0.63 ms at 5000).
Fix: Not a blocker, since typical apps have 20 to 200 keys (0.2 ms on Bun). If it matters: `Object.create(built)` gives each key a prototype-chained view in O(1). `{...deps}`, `Object.keys(deps)` and `hasOwn` would then see nothing, so this is a behavior change. Gate it on an owner decision [BREAKING] for anyone spreading deps; migration: spread nothing, read keys by name. Add a `shortcut:` comment on the deps copy at minimum.

### TS-4, Nit

Scope: `package.json` and `dist` hygiene.
Finding: There are no `main`/`module` fallbacks and no `repository`, `license` or `description` fields (white label), and no sourcemaps in `dist`. `engines.node` is `>=24`. This is consistent with `Promise.try` and `Promise.withResolvers`. `runMain` uses the `process` global, so Deno needs node compat and browsers are unsupported. That is acceptable, but `./main` is the only entry that is not runtime-agnostic, and the split is correct.
Evidence: `package.json`; `main.ts` `process.on`/`process.exit`.
Fix: Add the metadata fields at publish time. Skip the `main`/`module` fields.

## Top 3 improvements

1. Mark the O(n²) deps copy in `buildKey` with a `shortcut:` comment, with its measured cost (2000 keys: 22 ms on Bun, 133 ms on Node). Or make it a prototype view with a [BREAKING] note (TS-3).
2. Document the "split into modules" advice with the type-check curve (200-step chain 0.5s, 400-step chain 3.3s, 50 modules 0.05s) (TS-2).
3. Do not spend effort on bundle size: 3.5 KB for `Registry` and 5.2 KB for `runMain` plus `Registry`, with no dead weight and 15 bytes when unused (TS-1).

## Keep

- `"sideEffects": false`, plus the `/* @__PURE__ */` on the Map field initializer.
- The `./main` subpath. Importing only the core `Registry` pulls no `run` or `runMain` code (`Registry` bundle 3.5 KB against 5.3 KB with `runMain`).
- `ContainerError` in its own chunk: 340 B standalone, and `isAbort` is not exported through the public `d.ts`.
- The accumulation types (plain intersections, flatten once in `start()`): no TS2589 at 400 steps.
- Methods on the `Registry` class. They shake no further anyway (`override` adds +0 B).

Not checked: Deno runtime start cost, bundlers other than bun and rolldown (webpack, esbuild, Rollup), the `include`-guard ablation (my regex did not apply), and whether `dist` matches a fresh build (I did not run the repo build, so `dist` was read as-is).
