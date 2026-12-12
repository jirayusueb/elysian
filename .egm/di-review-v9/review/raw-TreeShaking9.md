## Scorecard

| Metric                  | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | What would make it 10                                                                                                            |
| ----------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| TS-min-import           | 8          | `bun build --minify --target=node` / rolldown 1.x, entries import from `dist`. Bytes are min / gzip. (a) `ContainerError` only: 333 / 250 (rolldown 333 / 245). (b) `Registry` only: 3062 / 1386 (rolldown 3042 / 1390). (c) value+start+read: 3100 / 1406. (d) `runMain` + Registry: 4530 / 1919 (rolldown 4439 / 1909). (e) `run` + Registry: 3838 / 1633. `run` alone with a custom source: 1318 / 656. Both bundlers agree within 3%.                                                                                                                                                                                  | The Registry class is a ~3 KB floor no matter which method is used. That is inherent (see TS-1).                                 |
| TS-dead-code            | 9          | An error-only import drops the whole container (333 B, no `Registry`). `main` imports only `isAbort`, so `run` never pulls the Registry (1318 B). A `.value`-only program costs the same as value+factory+class (3127 vs 3100 B), so method-level shaking is nil, as expected for a class. Each mechanism is worth only 40–200 B minified. Measured by editing dist/index.js and re-minifying: `forwardAbort` 152 B, `openContext` (defer/own) 237 B, `isAbort` 208 B, seen-set dedupe 42 B, `Symbol.dispose` fallback 23 B.                                                                                               | Nothing worth cutting.                                                                                                           |
| TS-flags                | 9          | `"sideEffects": false` is correct: no top-level statements in dist other than declarations (checked). Exports map has `.` and `./main`, each with `types` before `default`. `./package.json` is exported. The shared `errors.js` chunk is not in the exports map, so it cannot be deep-imported. `engines` is `node>=24`. `files` is `["dist"]`. `isolatedDeclarations` is on at the root.                                                                                                                                                                                                                                 | A top-level `types`/`module` fallback is not needed for the target resolvers.                                                    |
| TS-dist                 | 8          | Shipped: index.js 6.5 KB, main.js 3.3 KB, errors.js 1.2 KB, index.d.ts 11 KB, main.d.ts 2.2 KB. Dist is unminified and keeps JSDoc, which is right for a library. `isAbort` is `@internal` but has no `.d.ts` exposure (grep finds none in the d.ts). `main.d.ts` avoids `NodeJS.Signals` and needs no `@types/node`. The files are small, ESM only, with no source maps.                                                                                                                                                                                                                                                  | See TS-2 and TS-3.                                                                                                               |
| Type-check cost (extra) | 7          | tsc 7.0.2, `--extendedDiagnostics`, **no TS2589 anywhere**. 200-key mixed chain (value/class/factory with deps): 0.66 s check, 640k instantiations. Need chain, 60 steps (+ a provider registry + `include` + `start`): 0.055 s, 140k instantiations. Need chain, 100 steps: 0.16 s, 333k. Need chain, 200 steps: 0.85 s, 1.18M. Need chain, 400 steps: 5.6 s, 4.43M. 200-step chain alone, no include or start: 0.69 s, so the chain is the cost, not `include`. Host with 50 modules (3 keys each, shared base need): 0.050 s, 134k. All programs type-check, and a deliberate wrong type is rejected (the checks bite). | Need-chain cost grows superlinearly: 60 to 100 is 3x, 100 to 200 is 5x, 200 to 400 is 6.6x. No fix is required below ~200 steps. |

## Findings

### TS-1, Nit

- Scope: `Registry` class, bundle floor.
- Finding: Using only `new Registry().value(...)` costs the same as using every method (3127 vs 3100 B min). Instance methods are not shakeable, and `Disposals`, `buildKey` and `rollBack` ride along because `start` needs them.
- Evidence: (b) 3062 B vs the full-method program g, 3127 B. Ablations are small: the biggest single mechanism is `openContext` at 237 B.
- Fix: none worth the API cost. Splitting into functions (`value(reg, k, v)`) would save under 1 KB and hurt the chained type inference. Keep it.

### TS-2, Nit

- Scope: dist, `@internal` JSDoc and the shared chunk.
- Finding: `isAbort` is exported from the `errors.js` chunk with an `@internal` tag. The two entries share the chunk through a renamed export (`n`, `t`), so a bundler cannot inline it into either entry. It is 1.2 KB and loaded once. This is fine, but any consumer who deep-imports `@elysian/di/dist/errors.js` is blocked only by the exports map, not by the file.
- Evidence: `dist/errors.js:35` `export { isAbort as n, ContainerError as t }`, and the exports map lists only `.`, `./main` and `./package.json`.
- Fix: none required.

### TS-3, Nit

- Scope: type cost of need chains.
- Finding: Check time is superlinear in the number of steps that each add a need (0.055 s at 60, 0.85 s at 200, 5.6 s at 400). The cost sits in the builder chain, not in `include`/`start`. It is within the owner's accepted limit, since there is no TS2589 and 200 steps takes under 1 s.
- Evidence: the 200-step chain alone checks in 0.69 s of the 0.85 s total. It is reproducible with `.factory("kN", (d: { nN: { a: number } }) => ({ a: d.nN.a }))` against the real `src/index.ts`.
- Fix: none, because the owner has ruled out flattening. A real host with 50 modules is cheap (0.05 s), so splitting into modules is the natural mitigation. Say this in the README.

### TS-4, Nit

- Scope: `runMain`, runtime cost.
- Finding: `runMain` adds about 700 B min over `run` (4530 vs 3838 B), which is acceptable. It references the global `process` at call time only, and `main.js` has no top-level side effect.
- Evidence: bundle (d) vs (e).
- Fix: none.

## Top 3 improvements

1. Document in the README that a long builder chain is costly to type-check: 400 steps takes 5.6 s, and splitting into modules with `include` keeps cost low (50 modules took 0.05 s).
2. Keep the Registry as a class and accept the ~3 KB floor: no ablation or restructuring saves more than ~240 B.
3. Keep `"sideEffects": false` and the two-entry layout, so `run` and the error class stay independently importable.

## Keep

- `sideEffects: false` plus the exports map with `types` first.
- The shared-chunk layout: an error-only import costs 333 B, and `run` does not pull the Registry.
- Unminified dist with JSDoc, no `@types/node` requirement in `main.d.ts`.
- Per-step plain intersections (no TS2589 on any chain I built).

I did not test the bundlers' behaviour in the Deno runtime, only Bun and rolldown output sizes. Scratch directory deleted.
