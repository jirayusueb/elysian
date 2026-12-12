## Scorecard

| Metric             | Score | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | What would make it 10                                                                                                                                            |
| ------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TS-min-import      | 9     | `bun build --minify --target=node`, bytes / gzip. (a) `ContainerError` only: 323 / 247. (b) `Registry` only: 3541 / 1575. (c) value+start+read: 3584 / 1598. (d) `runMain`: 5639 / 2283. (e) `run`: 5033 / 2080. `run` alone: 1696 / 792. Rolldown, same entries: 319 / 3507 / 3552 / 5584 / 4976 / 1662. Rolldown is within 1.5% of Bun.                                                                                                                                                                                                                                                | `run` and `runMain` cost about 1.5 KB and 2.1 KB on top of `Registry`. Split `stopTimeout` out only if bytes matter.                                             |
| TS-dead-code       | 8     | Importing only `ContainerError` drops `Registry`, `Disposals` and the diagnostics (323 B, from both `src` and `dist`). Methods on `Registry` cannot be shaken: (b) vs (c) differ by 43 B, so unused `value`/`class`/`factory`/`include`/`override` still ship. Ablations (Bun-minified `Registry` entry, base 3541 B): drop the `assertRunning` guards -8 B; drop `Disposals` dedupe by identity -49 B; drop the error-message cause suffix -98 B. `stopTimeout` support in `run`: -406 B min, -130 B gz (5627 to 5221). Nothing is big enough to be worth cutting for size.             | A functional split would let each verb shake (about -200 B for a `value`-only host, `guess`). Not worth the DX cost.                                             |
| TS-flags           | 9     | `"sideEffects": false`. `new Map()` is annotated `/* @__PURE__ */` in dist. No top-level statements besides class and function declarations. `process` and `setInterval` are touched only inside `runMain`. `type: module`. `engines.node >=24`, needed for `Promise.try`. Per source: `Promise.withResolvers` needs Node 22, `AbortSignal.any` needs Node 20.3. `files: ["dist"]`.                                                                                                                                                                                                      | Add `license` and `repository` before publish (white label, `guess`).                                                                                            |
| TS-dist            | 8     | Exports map: `.` and `./main`, each with `types` before `default`, plus `./package.json`. `dist/errors.js` (1196 B) is a shared chunk, so `ContainerError` has one identity across both entries. This matters for `instanceof`. `index.js` is 7344 B and `main.js` is 3786 B unminified. `index.d.ts` imports `./container.js` and `main.d.ts` imports `OrElse` from it; both resolve to `container.d.ts`, which is present. No source maps and no `.d.ts.map`.                                                                                                                          | Ship source maps or `declarationMap` so go-to-definition lands in `src`. `dist` has no `container.js`; confirm the `.d.ts` chunk naming is stable across builds. |
| TS-types (extra)   | 8     | `tsc --extendedDiagnostics`, no errors and no TS2589 on any shape. (1) 60-step chain: 0.038 s, 121,852 instantiations. (2) 200-step chain: 0.513 s, 1,060,132. (3) 200-key mixed chain: 0.185 s, 390,684. (4) module with 2 need-adding factories then 20 unannotated `(d) => d.prev`: 0.006 s, 23,275. (5) 200 steps each reading two shared needs and one new key: 0.441 s, 934,601. (6) host with 50 two-factory modules, `include` x50, `start`: 0.037 s, 102,241. Going from 60 to 200 steps costs 8.7x for 3.3x steps, so growth is superlinear (about n^1.8). Still 0.5 s at 200. | Chain cost is superlinear, but no real module reaches 200 steps.                                                                                                 |
| TS-runtime (extra) | 6     | Bun `start()`: 200 keys value/factory/class 0.2 / 0.7 / 0.4 ms; 2000 keys value 0.6 ms, factory 42 ms, class 48 ms. Node on `dist`: 200 keys factory 2.3 ms, class 2.4 ms; 2000 keys factory 260 ms, class 283 ms, value 0.3 ms. Building the registry costs 13 ms (Bun) and 60 ms (Node) at 2000 keys, 55 ms and 378 ms at 5000: `#providers` is copied on every step, which is quadratic.                                                                                                                                                                                              | A per-provider deps view that is not an O(n) copy. This is the known `shortcut:` comment in `src/container.ts`.                                                  |

## Findings

### TS-1, Nit

Scope: `src/container.ts` `buildKey`.
Finding: Each factory and class provider gets `Object.assign(Object.create(null), built)`, which is quadratic. It costs 260 ms at 2000 keys on Node. The shortcut comment says "fine below ~500 keys", and the data agrees: at 200 keys the cost is 2.3 ms.
Evidence: `node dist` probe at 2000 keys: 260 ms for factories, 283 ms for classes, 0.3 ms for values.
Fix: Keep as is. If it ever matters, hand providers a frozen snapshot per dependency tier. No `[BREAKING]` change is needed.

### TS-2, Nit

Scope: `Registry#add`, registry construction.
Finding: Registry construction is also quadratic. 2000 `value()` calls take 60 ms on Node and 13 ms on Bun; 5000 take 378 ms and 55 ms. It is not in the start path.
Evidence: `build.mjs` probe.
Fix: Keep as is, or share a persistent linked list internally. The cost of 2000 keys already matches the type-check ceiling.

### TS-3, Nit

Scope: `dist/*.d.ts` and sourcemaps.
Finding: No `.map` files ship. Go-to-definition from a consumer lands in `.d.ts` only.
Evidence: `ls dist` shows `container.d.ts`, `errors.js`, `index.d.ts`, `index.js`, `main.d.ts`, `main.js` only.
Fix: Enable `declarationMap` and `sourcemap` in the bunup config, or accept it.

### TS-4, Nit

Scope: `package.json`.
Finding: There is no `license`, `repository` or `description`. `README` ships by npm default. Not a size issue.
Evidence: `package.json` read.
Fix: Owner-only choice: add them at publish time.

## Top 3 improvements

1. Keep the bundle as is. The error class alone is 323 B, `Registry` is 3.5 KB, `run` is 1.7 KB, and `sideEffects: false` plus `@__PURE__` works on both Bun and Rolldown.
2. If a large host (1000+ keys) is real, replace the per-provider copy in `buildKey`. It costs 260 ms at 2000 keys on Node.
3. Add source maps or declaration maps before publish.

## Keep

- The shared `errors.js` chunk, so `ContainerError` is one class across both entries.
- `"sideEffects": false` and the `/* @__PURE__ */ new Map()` annotation.
- `process`, `setInterval` and signal use only inside `runMain`, so `run` stays portable.
- Types and runtime split: diagnostics cost 0 bytes at runtime.
- The `[ReadonlyNeeds & Provides]` guard and the plain-intersection builder types: 200 steps give no TS2589 and finish in about 0.5 s.

Not checked: browser, Deno and Cloudflare bundles (`runMain` needs `process`), minifier differences beyond Bun and Rolldown (esbuild, terser), the `tsc` timings with `--incremental`, and `test:node` / `test:deno`, which I did not run. `dist` freshness against `src` was not diffed beyond file timestamps (both 18:21).
