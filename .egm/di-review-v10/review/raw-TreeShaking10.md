## Scorecard

| Metric        | Score | Measured                                                                                                                                                                                | What would make it 10                                                                         |
| ------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| TS-min-import | 8     | Sizes below, `bun build --minify --target=node` (rolldown dist: 0–60 B smaller). Every method is on the `Registry` class, so it is all-or-nothing: `new Registry()` alone costs 3.1 KB. | Nothing material. A 10 would mean splitting `Registry` into functions, which is not worth it. |
| TS-dead-code  | 9     | Unused import of `Registry` or `run` → 16 B (bun), 24 B (rolldown). Nothing leaks.                                                                                                      | Keep it so.                                                                                   |
| TS-flags      | 9     | `sideEffects:false` is correct: no top-level effects in any file. The exports map has `.`, `./main` and `./package.json`, each with `types` before `default`.                           | Add a top-level `types` fallback, a nit.                                                      |
| TS-dist       | 7     | `index.js` 6620 B, `main.js` 3707 B, `errors.js` 1196 B; shared chunk, no duplication. Not minified, JSDoc kept (6272 B unminified vs 3110 B minified for `Registry`).                  | Fix TS-1 (start cost).                                                                        |

Minified sizes from `src` (dist is within ±15 B of these):

| Case                       | Minified | gzip   |
| -------------------------- | -------- | ------ |
| (a) `ContainerError` only  | 323 B    | 247 B  |
| (b) `Registry` only        | 3110 B   | 1378 B |
| (c) `.value().start()`     | 3153 B   | 1401 B |
| (d) `runMain` + `Registry` | 4855 B   | 1990 B |
| (e) `run` + `Registry`     | 4448 B   | 1829 B |
| `run` alone                | 1542 B   | 739 B  |

`runMain` adds about 400 B on top of `run`.

Type-check cost (tsc 7.0.2, wall time including startup; each run showed no errors and no TS2589). I added a deliberate error to the 200-step need chain, the 20-factory shape and the 50-module host. Each one is reported, so the checks are real.

| Shape                                                                                            | Time   | TS2589 |
| ------------------------------------------------------------------------------------------------ | ------ | ------ |
| 60-step need chain                                                                               | 0.16 s | no     |
| 200-step need chain                                                                              | 0.85 s | no     |
| 200-key mixed value/class/factory chain                                                          | 0.50 s | no     |
| 2 need-adding factories + 20 unannotated `(d) => d.prev`                                         | 0.07 s | no     |
| Host with 50 modules (each: 1 need-adding factory, 1 value, 1 factory), `include` ×50, `start()` | 0.10 s | no     |
| Host with 50 modules × 20 unannotated factories each (1000 keys)                                 | 0.86 s | no     |

The new type-level needs are fine on all four shapes.

Ablation of the (c) bundle, 3153 B baseline; the numbers are rough because the shared helpers can't be removed cleanly:

- `include` removed: −61 B
- `override` removed: −137 B
- `defer` removed: −17 B
- `assertRunning` removed: −8 B
- `rollBack` removed: −123 B
- `disposeOnce` removed: −143 B
- `forwardAbort` removed: −152 B

For `run` (1542 B baseline):

- `stopTimeout` removed: −359 B (23%)
- `serve` cleanup removed: −153 B
- `(stop) =>` source form removed: −29 B

Runtime start cost, `bun src` and `node` after `bun build --target=node`, with an alternating value/factory chain:

| Keys | Bun with copy | Bun without copy (per-provider copy removed) | Node with copy |
| ---- | ------------- | -------------------------------------------- | -------------- |
| 200  | 0.30 ms       | 0.33 ms                                      | 1.4 ms         |
| 2000 | 22 ms         | 0.59 ms                                      | 135 ms         |
| 5000 | 140 ms        | 0.69 ms                                      | 900 ms         |

`Registry` construction is also quadratic: 7.9 ms at 2000 keys, 41 ms at 5000 (Bun).

## Findings

### TS-1, Major

- **Scope:** `container.ts`, `buildKey`.
- **Finding:** the per-provider deps copy (`Object.assign(Object.create(null), built)` for every `class` and `factory`) makes `start()` quadratic in the number of keys. It also creates a null-prototype dictionary object per provider.
- **Evidence:** the table above. At 2000 owned keys the copy costs 37× on Bun (22 ms vs 0.6 ms) and 135 ms on Node. At 200 keys it is 1–1.4 ms, which is negligible. A 50-module host rarely goes past about 300 keys, so this is a ceiling problem, not a daily one.
- **Fix:** give each provider a lazy snapshot. For example, build the container once, and give each provider a `Proxy` or a `Object.create(built)` view limited to keys before its index, or record `keyCount` and check it in a getter. Or document the 1000-key limit. The shortcut comment on `#providers` copying covers only `Registry`, not this copy.

### TS-2, Nit

- **Scope:** `#set`, `include`.
- **Finding:** `new Map(this.#providers).set(...)` on every step is quadratic too. It cost 41 ms for 5000 keys on Bun, so it is fine in practice. `include` of an N-provider module through `reduce` copies the map N times.
- **Evidence:** the build timings above.
- **Fix:** `include` could build one Map in a single pass. This is optional and has no bundle cost.

### TS-3, Nit

- **Scope:** `package.json`.
- **Finding:** no top-level `types` (or `main`) fallback for tools that ignore `exports` (`moduleResolution: node10`). `files` ships `dist` only, with no sourcemaps.
- **Fix:** add `"types": "./dist/index.d.ts"` if node10 consumers matter. Otherwise leave it.

### TS-4, Nit

- **Scope:** dist.
- **Finding:** `dist/*.js` is unminified with all JSDoc (6620 B vs 3153 B minified for the `Registry` path). That is fine for a library, because the consumer's bundler minifies. A raw Node/Deno consumer without a bundler loads about 10.3 KB for `index.js` + `errors.js`.
- **Fix:** none needed.

### TS-5, Nit

- **Scope:** `runMain` and `stopTimeout`.
- **Finding:** `stopTimeout` is the biggest single piece of `run` (359 B, 23% of `run`), paid by every `run` user, including those who never set it.
- **Evidence:** ablation above.
- **Fix:** none. The owner decided to keep it. It could live in a separate `withStopTimeout` export if it ever matters.

## Top 3 improvements

1. Replace the per-provider deps copy with a lazy view, or document the key limit (TS-1).
2. Build `include` in a single pass (TS-2).
3. Add a top-level `types` fallback (TS-3).

## Keep

- `sideEffects:false`, and a real zero-cost unused import: 16 B.
- `errors.ts` as a separate chunk: `ContainerError` alone is 323 B, and `run` shares it without duplicating it.
- Exports map with `./main` split off.
- The type-level design: 200-step chains and the 50-module host all check in under 1 s with no TS2589.

## Not checked

- Deno.
- The real `bunup` build config.
- Exact byte costs for helpers that are not independently removable (the ablation is rough).
- Scratch `/tmp/di-review10-TreeShaking/` is still on disk, not deleted.
