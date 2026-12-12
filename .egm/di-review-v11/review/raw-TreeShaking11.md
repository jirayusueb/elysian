## Scorecard

| Metric        | Score | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                        | What would make it 10                                                                               |
| ------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| TS-min-import | 7     | Minified bytes, bun / rolldown (gzip in brackets). The one-line `console.log(1)` baseline is 16 B.<br>(a) `ContainerError` only: 323 / 328 [247]. <br>(b) `Registry` only: 3319 / 3295 [1492].<br>(c) value+start+read: 3362 / 3340 [1514].<br>(d) `runMain`: 2013 / 1980 [934].<br>(e) `run`: 1606 / 1562 [768].<br>(f) Registry+runMain: 5128 / 5073 [2128]. bun and rolldown agree within 2%. | Registry under 2.5 KB (see TS-1, TS-2). Everything else is already near the floor.                  |
| TS-dead-code  | 6     | An unused `const unused = new Registry().value("a",1).factory(...)` in a consumer keeps the whole 3381 B (bun) or 3336 B (rolldown). The baseline is 16 B. An unused `import { ContainerError }` drops to 16 B / 24 B.                                                                                                                                                                           | A way for unused registry chains to be removed, or an accepted limit that is documented (see TS-1). |
| TS-flags      | 9     | `sideEffects:false`. dist has no module-level statements: the only top-level lines are `import`, `export` and class or function declarations. The default-arg `new Map()` is marked `/* @__PURE__ */`. `/main` pulls only `errors.js`: a runMain bundle has no `Registry` and no `Disposals`. The exports map has `.`, `./main` and `./package.json`, and `isAbort` is not reachable from it.    | Add a top-level `types` field (see TS-4).                                                           |
| TS-dist       | 8     | Chunks are `index.js` 6833 B, `main.js` 3841 B, `errors.js` 1196 B, shared and un-hashed. dist is unminified, with JSDoc kept, which is right for a library. dist is fresher than `container.ts` (17:18:47 vs 17:18:33). Bundling dist gives the same sizes as bundling src (3332 vs 3319 B for Registry). Node loads `index.js` in 1.54 ms and `main.js` in 0.41 ms cold.                       | See TS-3 and TS-4.                                                                                  |

### Fixed core cost (Registry, minified)

The base is 3.3 KB, about 1.5 KB gzipped. `start` is always included: (c) adds only 43 B over (b).

### Ablation (rolldown-free bun probe on a scratch copy; bytes removed from 3319 B)

| Mechanism removed                                                                | Bytes saved |
| -------------------------------------------------------------------------------- | ----------- |
| Disposals subsystem (rough: `own`, `defer`, `markSeen`, `disposeOnce`, rollback) | 352         |
| `include` body                                                                   | 193         |
| `then` and duplicate-key checks                                                  | 172         |
| `override` body                                                                  | 125         |
| Outer signal forwarding                                                          | 123         |
| `rollBack` alone                                                                 | 123         |
| `defer` and `own` context                                                        | 66          |

The sum of all removable parts is under 1 KB, so the core is lean. Method-level tree shaking cannot happen, because class methods are not shakeable.

### Type-check cost (tsc 7.0.2, check time)

| Shape                                                            | Check time | Instantiations | TS2589 |
| ---------------------------------------------------------------- | ---------- | -------------- | ------ |
| (1) 60-step chain                                                | 0.038 s    | 128,520        | no     |
| (2) 200-step chain                                               | 0.526 s    | 1,118,950      | no     |
| (3) 200-key mixed value/class/factory chain                      | 0.197 s    | 464,518        | no     |
| (4) 2 need-adding factories, then 20 unannotated `(d) => d.prev` | 0.007 s    | 27,200         | no     |
| (5) 200 steps, each reading 2 shared needs and 1 new key         | 0.401 s    | 611,961        | no     |
| (6) host including 50 modules, each with 2 factories             | 0.033 s    | 97,193         | no     |
| Extra: 400-step need-adding chain                                | 3.51 s     | 4.26 M         | no     |
| Extra: 800-step need-adding chain                                | 44.7 s     | 16.7 M         | no     |

- A negative control (`.factory("a",(d:{x:number})=>d.x).start()`) correctly errors with the "never provided" sentence.
- Growth on need-adding chains is superlinear: 60 to 200 to 400 to 800 steps takes 0.04 s, 0.53 s, 3.5 s, 44.7 s.

### Runtime start cost (bun, per-provider deps copy via `Object.assign`)

| Keys | Registry build | `start` | Second `start` |
| ---- | -------------- | ------- | -------------- |
| 200  | 0.3 ms         | 0.8 ms  | 0.4 ms         |
| 2000 | 10.3 ms        | 29.8 ms | 29.3 ms        |
| 5000 | 57.3 ms        | 194 ms  | 193 ms         |

- These runs are 50% value and 50% factory.
- An all-factory chain takes 0.8 ms at 200 keys and 44.2 ms at 2000 keys.
- `start` is quadratic. The cost is the copy in `buildKey` (container.ts, the `Object.assign(Object.create(null), built)` line), plus `built` growing as keys are added.

## Findings

### TS-1, Nit

Scope: `container.ts`, class `Registry` and consumer dead-code elimination.
Finding: an unused module-level chain (`const m = new Registry().value(...)`) stays in the bundle with the whole 3.3 KB `Registry`. Bundlers cannot prove method calls are pure.
Evidence: the unused-chain probe gave 3381 B (bun) and 3336 B (rolldown) against 16 B for the same file without the chain. An unused `ContainerError` import drops to 16 B / 24 B.
Fix: accept it and say so in the README: modules that nothing imports are removed by the bundler, but a registry created and never used is not. The alternative is a functional API, which is a `[BREAKING]` rewrite with no payoff, so I recommend against it.

### TS-2, Nit

Scope: `Registry.start` and the `Disposals` class.
Finding: `start` and the disposal subsystem sit in every bundle that imports `Registry`, even when a consumer never reaches the unwind path.
Evidence: the ablation above. `Disposals` is about 350 B and the `override`, `include` and `then`/duplicate-check paths each save 125 to 193 B.
Fix: none worth the cost. Do not split `Registry` for size. Under 1 KB is removable in total.

### TS-3, Nit

Scope: `Registry.#set`, `buildKey`, `include`.
Finding: three quadratic paths. `#set` copies the Map on every `value` / `class` / `factory` / `include`. `buildKey` copies all keys built so far for every non-value provider. `include` replays every provider through `#add`, which copies the Map again each time.
Evidence: start takes 29.8 ms at 2000 keys and 194 ms at 5000 keys. The Registry build takes 57 ms at 5000 keys. The existing `shortcut:` comment already notes the `#set` copy.
Fix: start-time copying is the isolation design, so keep it. Realistic apps with under 500 keys pay about 1 ms. If it ever matters, give each provider a lazy proxy or a frozen-prefix view instead of a copy, which is a breaking change to the semantics "a class may mutate its argument" (the comment above the `deps` copy in `buildKey`). Not worth it today.

### TS-4, Nit

Scope: `package.json`.
Finding: there is no top-level `types`, `main` or `module` field. TypeScript with `moduleResolution: node10` (and some tools) cannot find the types. `engines` is `node >=24` and `sideEffects:false` is present.
Evidence: package.json read. It has only `exports`.
Fix: add `"types": "./dist/index.d.ts"` only if node10 consumers matter. Otherwise state in the README that bundler/node16+ resolution is required.

### TS-5, Nit

Scope: type-level scaling of long need-adding chains.
Finding: check time grows roughly cubic to quartic with chain length. 200 steps take 0.53 s, 400 steps take 3.5 s and 800 steps take 44.7 s. There is no TS2589, so it is safe at realistic sizes (a 60-step chain takes 38 ms).
Evidence: the table above.
Fix: none needed. A split with `include` keeps modules small. Keep the 60-step and 200-step probes as regression guards.

## Top 3 improvements

1. Document that an unused registry chain is retained by bundlers (TS-1). Nothing in the code needs to change.
2. Decide on the top-level `types` field (TS-4). It is one line, and only node10 resolution benefits.
3. Keep the per-start `Object.assign` copy, and record the measured limit (about 30 ms at 2000 keys) next to the existing `shortcut:` comment (TS-3).

## Keep

- `sideEffects:false`, the `/* @__PURE__ */` default `new Map()`, and no module-level statements.
- The `/main` subpath depends only on `errors.js`, not on `Registry`.
- The shared un-hashed `errors.js` chunk, and the exports map that hides `isAbort`.
- Plain-intersection accumulation in the builder types. All six shapes pass with no TS2589.
- The unannotated-factory guard in `factory`'s return type, which keeps shape (4) at 7 ms.
- The unminified, commented dist.

Not checked: Deno runtime or bundle behavior, esbuild/webpack/Vite output, the `.d.ts` size of dist, `node-smoke.mjs` execution, and tsc cost on a real host with more than 50 modules or on tsc versions other than 7.0.2.
