## Scorecard

| Metric        | Score | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | What would make it 10                                                                                                                                                            |
| ------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TS-min-import | 9     | `bun build --minify --target=node --format=esm`, rolldown `--minify` in parentheses. Empty module: 16 B (15). (a) `ContainerError` only: 323 B (319), 247 B gz, so `Registry` and `main` are fully dropped. (b) `Registry` only: 3550 B (3516), 1576 B gz. (c) `Registry` + `value` + `start` + read: 3593 B (3561), 1599 B gz. (d) `runMain`: 1948 B (1917), 903 B gz. (e) `run`: 1541 B (1499), 736 B gz. (f) `Registry` + `run`: 4887 B (4822), 2040 B gz. An unused `import { Registry, ContainerError }` bundles to 15 B.                                                                                                                                                                                                                                                                                                                         | Cut the fixed core, which is the single class `Registry` at about 3.5 KB. The ablation below shows no cheap cuts.                                                                |
| TS-dead-code  | 8     | Core cost is fixed at about 3.5 KB. Bundler agrees on both engines. Ablation on `Registry`+`value`+`start` (3561 B base, rolldown): remove `include()` body -413 B (3148); remove `override()` -125 B (3436); remove the `then` and duplicate guards in `#add` -172 B (3389); remove rollBack and forwardAbort -289 B (3272); remove `defer`/`own`/`openContext` -265 B (3296); drop the per-provider deps copy -45 B (3516). `include`, `override`, `defer`/`own` and `rollBack` stay in the bundle even when a user never calls them, because they are methods and bundlers cannot shake methods. A user's top-level `new Registry().value(...)` is not removable: bundling a module that exports two registries and uses one kept both `new Registry()` calls and the whole library (3566 B). No `/* @__PURE__ */` can fix that for a method chain. | Split `include`, `override` and the dispose machinery out of the class so only users of them pay. That is a breaking API change for about 800 B and probably not worth it.       |
| TS-flags      | 8     | `"sideEffects": false` is correct. There is no top-level code in `src/` except class and function declarations. `console.error` and `process.*` appear only inside functions. An unused import shakes to nothing. `engines.node >=24` matches `Promise.try`, `Promise.withResolvers` and `AbortSignal.any`. Gaps: the exports map has only `types` + `default`, with no `main` or `module` fallback, so `moduleResolution: node10` consumers cannot resolve the root. There is no `description`, `license`, `repository` or `peerDependencies`. The error text points users at `peerDependencies`, yet this package declares none. `"version": "0.0.0"`. `dist/` is git-ignored, and `files` is `["dist"]` only.                                                                                                                                       | Add `license`, `repository` and `description`. Decide `private: true` until the first release. Add a `main` fallback only if node10 resolution is a target (`guess`: it is not). |
| TS-dist       | 9     | `dist/` is `index.js` 7159 B (2417 B gz), `main.js` 3197 B (1114 B gz), shared chunk `errors.js` 1196 B (603 B gz), plus `index.d.ts` 12942 B and `main.d.ts` 2915 B. Bundling `dist` gives identical sizes to bundling `src`: (a) 319 B, (b) 3516 B, (d) 1917 B, (e) 1499 B. `index.js` imports `./errors.js` and `main.js` imports `./errors.js`, so `ContainerError`/`isAbort` ship once and `main` does not pull in `Registry`. `index.d.ts` hides the `@internal` constructor and leaks no `Provider` type. `dist` is unminified with JSDoc, which is correct for a library. Node 26.5 cold import of both entries: 0.7 to 1.3 ms. Nothing in `dist` is stale against `src`.                                                                                                                                                                      | Nothing meaningful.                                                                                                                                                              |

Type-check costs (tsc 7.0.2, `--extendedDiagnostics`; TS2589 and other errors: none in any shape):

| Shape                                                                              | Check time | Instantiations | Memory       |
| ---------------------------------------------------------------------------------- | ---------- | -------------- | ------------ |
| 1. 60-step need-adding factory chain                                               | 0.050 s    | 143,347        | 74 MB        |
| 2. 200-step need-adding factory chain                                              | 0.550 s    | 1,256,837      | 111 MB       |
| 3. 200-key mixed value/class/factory chain, with `start()`                         | 0.185 s    | 313,948        | 89 MB        |
| 4. module with 2 need-adding factories, then 20 unannotated `(d) => d.prev`        | 0.007 s    | 25,408         | 68 MB        |
| 5. 200 steps, each reader reads 2 shared needs and 1 new key                       | 0.647 s    | 1,407,704      | 126 MB       |
| 6. host with 50 `include`d modules (2 factories each), `c.b49.b` typed as `number` | 0.033 s    | 96,420         | 74 MB        |
| extra: 100-step chain of shape 2                                                   | 0.109 s    | 310,937        | not captured |
| extra: 400-step chain of shape 2                                                   | 3.19 s     | 4,279,787      | not captured |

Runtime start cost, per-provider deps copy (Bun, `performance.now`):

| Keys | Registry build | `start` with factories | `start` with values only |
| ---- | -------------- | ---------------------- | ------------------------ |
| 200  | 0.3 ms         | 0.8 ms                 | 0.1 ms                   |
| 2000 | 10.6 ms        | 42.7 ms                | 0.6 ms                   |

## Findings

### TS-1, Nit

- **Scope:** `container.ts` `buildKey`, the `Object.assign(Object.create(null), built)` deps copy.
- **Finding:** Start cost for factory and class keys is quadratic. Going from 200 to 2000 keys, factory `start` goes from 0.8 ms to 42.7 ms, about 53x for 10x the keys. Value-only `start` stays linear (0.1 to 0.6 ms). The copy costs only 45 B of bundle, so it is cheap in size but not in time. It is irrelevant below about 500 keys, and the `#providers` map copy per step has the same shape (10.6 ms at 2000 keys).
- **Evidence:** the `rt.ts` run above. The `shortcut:` comment in the source already states the limit.
- **Fix:** none needed. If it ever matters, hand providers a lazy `Proxy` or frozen view instead of a copy, which breaks the "class may normalize its argument in place" promise.

### TS-2, Nit

- **Scope:** type cost scaling.
- **Finding:** chain type-check cost is superlinear. 60/100/200/400 steps give 143k, 311k, 1.26M and 4.28M instantiations; time at 400 steps is 3.19 s, against 0.11 s at 100. That is roughly n^1.9 to n^2.2, but there is no TS2589 at any size tested, and a realistic module of 20 to 60 keys costs 0.007 to 0.05 s. A 50-module host is cheap (0.033 s) because `include` adds one intersection per module rather than per key.
- **Evidence:** the table above.
- **Fix:** none. Keep the guidance "split into modules and `include`" in the README.

### TS-3, Nit

- **Scope:** `package.json` exports and metadata.
- **Finding:** the exports map has no fallback for old resolvers, and there are no `license`, `repository`, `description` or `peerDependencies` fields. The `include()` error message says "list it in peerDependencies", which a consumer's `package.json` can do, but this package gives no hint of why or how.
- **Evidence:** `package.json` read in full.
- **Fix:** add the missing metadata fields. `[BREAKING]` only if a `main` or `module` fallback were added, and it would not be.

### TS-4, Nit

- **Scope:** shaking of method-chain registries.
- **Finding:** a library module that exports two `Registry` chains keeps both when only one is imported, because the `.value()` calls are method calls the bundler treats as possibly side-effecting. This is inherent to the fluent API; `sideEffects: false` does not help once the module itself is imported.
- **Evidence:** a `g.ts` importing only `other` from a module exporting `db` and `other` produced 3566 B with both calls retained (`guess`: `db` was retained, I did not diff the output).
- **Fix:** no change is worth making. If it ever matters, note in the README that `/* @__PURE__ */` can be added at the start of the chain.

## Top 3 improvements

1. Add `license`, `repository`, `description` and `peerDependencies` or a note on why not (TS-3). It is cheap and removes the one dangling reference in `include()`'s error text.
2. Keep the current size and tree-shake profile and add a CI size check. Fixed core is 3.5 KB minified (1.6 KB gz) for `Registry` and 1.5 KB for `run`. A byte budget in `check` would stop regressions.
3. Document the type-cost envelope: 200 chained keys in one module is about 0.6 s. The README should say "split a module past roughly 100 keys" rather than leave it to be found at 400 keys (3.2 s).

## Keep

- `"sideEffects": false` with no top-level code.
- `errors.js` as a shared chunk, so `ContainerError` is importable alone (323 B) and `main` never pulls `Registry`.
- Two entry points, `.` and `./main`, so `run` and `runMain` (about 1.5 to 1.9 KB) cost nothing for users who do not import them.
- The type-only `diagnostics.ts`, which contributes zero runtime bytes.
- `include` as the unit for composing hosts: 50 modules cost 0.033 s in tsc.
- The guard on the `factory` default `D` against feeding `ReadonlyNeeds & Provides` back into `AddNeeds`. Shape 4 stays at 0.007 s.
- No per-step `Flat` in the builder. There is no TS2589 on any 200-step shape.

Not checked: Deno runtime, the Node `test:node` smoke test, `bunup` output flags and config, behaviour under the real repo `tsconfig`, and webpack, esbuild or terser results.
