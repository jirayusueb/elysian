## Scorecard

| Metric        | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                  | What would make it 10                                                                   |
| ------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| TS-min-import | 8          | Min bytes / gzip bytes:<br>- (a) `ContainerError` only: bun 301/246, rolldown 297/239.<br>- (b) `Registry` only: bun 3210/1388, rolldown 3210/1408.<br>- (d) `runMain`: bun 1649/801, rolldown 1628/804.<br>- (e) `run`: bun 1340/680, rolldown 1325/692.<br>- dist is within 5 B of src on bun and identical on rolldown. | A `Registry` import under about 2.5 KB. See TS-3.                                       |
| TS-dead-code  | 5          | Case (c) is `new Registry().value('a',1).start()` plus `get`: bun 3260/1414, rolldown 3262/1433. That is only 50 B above case (b). Nothing in `Registry` can be shaken. Guess: about 450-600 B (15-18%) is unused in (c).                                                                                                  | Move the optional features out of the class. See TS-1.                                  |
| TS-flags      | 9          | `"sideEffects": false` is true. `/* @__PURE__ */` appears on the `new Map` in the output. `isAbort` is shaken out of case (a). No top-level side effects. The exports map has `types` first, a `./main` subpath and `./package.json`.                                                                                      | Add `"license"` and `"repository"` before publishing. These are not tree-shaking flags. |
| TS-dist       | 7          | `index.js` holds `Registry` and `Container`, and `errors.js` holds the shared chunk. `main.js` does not duplicate container code. The type chunk is named `container.d.ts`, and `index.d.ts` imports `./container.js`, which does not exist.                                                                               | Name chunks after their contents. See TS-4.                                             |

## Findings

### TS-1, Major

- Scope: `packages/di/src/container.ts#L128-L208`
- Finding: `Registry` is one class, and method shaking is impossible. A user who only calls `.value()` and `.start()` also ships `class`, `factory`, `include`, `override`, `needs`, the module and replace branches of `#collect`, `inject`, and `[Symbol.asyncDispose]`.
- Evidence: the minified output of case (c) contains `static needs(){…}class(e,t){…}factory(e,t){…}include(e){…}override(e,t){…}` and the `#collect` branches. Case (c) minus case (b) is only +50 B (3260 vs 3210), so the whole class is paid for. Guess: those unused parts weigh about 450-600 B.
- Fix: [BREAKING] Add a standalone provider-builder function for each optional method. The chain would then pay only for what it imports:

```ts
import { registry, value, factory } from "@elysian/di";
const r = registry(value("a", 1), factory("b", make)); // include()/override() as separate imports
```

- The cost is a worse chained-builder feel and harder type inference. The saving is a guess of about 20% of `Registry`.
- The cheaper option is to keep the class and accept the cost. At 3.2 KB it is small, and this redesign probably isn't worth it.

### TS-2, Nit

- Scope: `packages/di/src/errors.ts#L18-L45`
- Finding: `ContainerError` is not larger because it shares a module with `isAbort`. `isAbort` is shaken out of case (a), and the 301 B comes from `messageOf` and the class itself.
- Evidence: the case (a) output (rolldown, 297 B) contains `function e(e){if(!(e instanceof Error))return``;try{return`: ${e.message}`}catch{…}}` and the class, with no `isAbort`. I did not measure the size before `messageOf` was added.
- Fix: none needed. Optionally drop the `try/catch` in `messageOf`, which saves about 25 B (guess). That trades away protection against a throwing `message` getter, so I would keep it.

### TS-3, Nit

- Scope: `packages/di/src/container.ts#L212-L262`
- Finding: `build`, `acquire`, `openContext` and `rollBack` always ship, even though `defer`, `own` and `signal` are used by few factories. The mandatory core, `isAbort`, `ContainerError`, `Disposals`, `disposerOf` and `Container`, is about 2.4 KB (guess, from the output layout).
- Evidence: `isAbort` is present in the case (c) output because `acquire` calls it.
- Fix: no clean cut without breaking the API. Guess: a lazy `FactoryContext` that only builds `defer` and `own` for `factory()` would save about 150 B. Skip it.

### TS-4, Nit

- Scope: `packages/di/dist/index.d.ts#L1`, `packages/di/dist/index.js#L1`
- Finding: the `.d.ts` chunk is named `container.d.ts` and bundles `ContainerError` too, while the JS chunks are `index.js` and `errors.js`. The names don't match across the two sets.
- Evidence: `import { a as ContainerError, … } from "./container.js"` in `index.d.ts`, while `dist/container.js` doesn't exist. This resolves to `container.d.ts` in TypeScript, so it works.
- Fix: this is cosmetic, and `chunkFileNames: "[name].js"` already keeps the names stable. If wanted, make `errors` its own entry so both sets get an `errors.*` chunk.

## Top 3 improvements

1. TS-1: split `Registry` into per-method imports. Guess: about 20% off the minimum import, with a heavy cost to the builder chain's ergonomics. I would not do it unless 3.2 KB matters.
2. TS-2: drop `messageOf`'s `try/catch`. About 25 B, not worth it.
3. TS-4: align the `.d.ts` and `.js` chunk names. This is clarity only, with no byte impact.

## Keep

- `"sideEffects": false`, the clean exports map, and the `./main` subpath. `main.js` imports only the shared `errors.js` and never `Registry`.
- `ContainerError` at 301 B for a standalone import, and `isAbort` shaken out of it.
- Private `#` fields and a top-level-side-effect-free class definition. Both bun and rolldown produce nearly identical sizes, so the code does not depend on one bundler.

Skipped: esbuild was not installed in the repo, so I measured bun and rolldown only. The estimates marked as guesses are not prototyped.
