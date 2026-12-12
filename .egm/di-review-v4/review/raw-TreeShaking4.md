## Scorecard

| Metric        | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | What would make it 10                                                                                                                                                                                               |
| ------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TS-min-import | 6          | Minified bytes, min/gzip (bun and rolldown agree within 1%). `ContainerError` only: 310/245. `Registry` only: 3370/1442 (bun), 3355/1465 (rolldown). `Registry` with `.value().start().get`: 3423/1469. `runMain`: 1517/750. `run`: 1212/633. `src` and `dist` give the same sizes, so the build adds nothing. The weak point is that `Registry` is one class, so a `value`-only user pays for everything.                                                                                                                                                                                       | Shrink the fixed core. The levers are the `FactoryContext` machinery and the abort forwarding (see TS-3). Move the less common methods out of the class so a bundler can drop them, or accept ~3.3 kB as the floor. |
| TS-dead-code  | 7          | Nothing is dead. Ablation of `src/container.ts` (bytes removed from the 3370 B `Registry` import): `include`+`override` −157; all five methods (`value`, `class`, `factory`, `include`, `override`) −365; `forwardAbort` −123; the `seen` set −42; `defineProperty`+`freeze` −87; the `openContext` guard −121; simplified `messageOf` −33. Each saving is 1–4%, and every cut drops a documented guarantee. `main.ts` is separate and a `Registry` user does not pay for it.                                                                                                                    | Make the methods individually shakeable (TS-2). That is the only real dead-code risk.                                                                                                                               |
| TS-flags      | 9          | `package.json#L5`: `"sideEffects": false`. There are no top-level side effects: `grep` of dist shows only class and function declarations. `type: module` is set. `main.js` imports only `isAbort`, so there is no `errors.js` duplication. The runtime has no dependencies. The exports map has `types` first, then `default`. It lacks a `main`/`module` fallback, which is fine for Node ≥24. It has `./package.json`.                                                                                                                                                                        | Nothing blocking. Optional: add `"default"` conditions only as already present.                                                                                                                                     |
| TS-dist       | 8          | `dist/errors.js` 1113 B, `dist/index.js` 7232 B, `dist/main.js` 2390 B. The sizes are 5–7 kB raw because the JSDoc comments are kept. They minify to 489, 3411 and 1537 B. `rolldown.config.ts` uses an unhashed `[name].js` and one shared `errors.js` chunk. `index` and `main` share it, so `ContainerError` has one identity across the `@elysian/di` and `@elysian/di/main` entries (this matters for `instanceof` and `isAbort`). No source maps are shipped, so a debugger shows only the built JS. `dist/container.d.ts` exposes `Container`'s `/** @internal */ constructor` at L66–67. | Ship `.js.map` and `declarationMap`, or skip them on purpose. Add `stripInternal` so the internal constructor leaves the public types.                                                                              |

## Findings

### TS-1, Nit

- Scope: `packages/di/package.json#L1-L24`, `packages/di/dist/container.d.ts#L66-L67`
- Finding: `Container`'s constructor is marked `@internal` in source, but the published `.d.ts` still shows it, so users see `new Container(deps, disposeAll)` in autocomplete. `dist/*.js` has no source maps, so a debugger shows only the built JS.
- Evidence: `66:  /** @internal */` then `67:  constructor(deps: Readonly<Record<string, unknown>>, disposeAll: () => Promise<ContainerError[]>);`
- Fix: strip internals in the dts build (oxc `stripInternal`). This is a bundler-config change, not a feature cut. Or make the constructor `private`, which `#`-style fields allow. Decide on sourcemaps: either ship them or document why not.

### TS-2, Major

- Scope: `packages/di/src/container.ts#L121-L205`
- Finding: `Registry` is one class, and class methods are never tree-shaken. Every importer pays for `class`, `factory`, `include`, `override` and `module` even if they only call `.value()`. This is the only structural shaking limit in the package.
- Evidence: removing all five provider methods saves 365 B of 3370 (11%). `include`+`override` alone saves 157 B. A `value`-only entry costs 3423 B, which is above the `Registry`-only 3370 B.
- Fix: `[BREAKING]` if you want it shakeable. Use free functions that return steps, composed by one `createRegistry(...steps)`:

```ts
import { createRegistry, value, factory } from "@elysian/di";
const c = await createRegistry(value("a", 1), factory("db", mk)).start();
```

The gain is at most ~0.4 kB, and it costs the chaining DX and the type-state carried by `Registry<N,P>`. [INFERENCE] I do not recommend it. 365 B does not justify the DX loss, so treat this as accept-and-document.

### TS-3, Nit

- Scope: `packages/di/src/container.ts#L260-L303`
- Finding: the `FactoryContext` wrapper (`openContext`/`end`/`assertRunning`) and abort forwarding together account for about 240 B (7%) of the fixed core.
- Evidence: a simplified `openContext` (no guard) gives 3249 B (−121); a no-op `forwardAbort` gives 3247 B (−123). Both guard against documented misuse.
- Fix: keep them. The late-call guard and the signal forwarding are behavior, not bloat. Only consider cutting `markSeen`'s `typeof` branch (−42 B overall) if you drop the dedupe-once guarantee. I do not recommend that.

### TS-4, Nit

- Scope: `packages/di/src/main.ts#L124`, `packages/di/src/errors.ts#L38-L58`
- Finding: `main.ts` is cleanly separate (1.2–1.5 kB), imports only the `isAbort` chunk, and uses no `node:` imports. `runMain` touches `process` only at call time. `isAbort` is `@internal` but exported from `errors.ts`; it is not re-exported from `index.ts`, so it is not public API.
- Evidence: `index.ts` exports only `ContainerError` and `ContainerErrorCode`. The `main.js` import line is `import { n as isAbort } from "./errors.js"`.
- Fix: none needed. Keep this boundary.

## Top 3 improvements

1. Add `stripInternal` to the dts build so `Container`'s internal constructor leaves the public types (a type-surface cleanup, no byte change).
2. Do not split `Registry` into functions: the gain is ≤365 B of 3.4 kB and it breaks the chaining DX. Document 3.4 kB as the fixed cost instead.
3. Decide on shipping source maps and `declarationMap` in `dist` (a debugging gain, 0 B in the consumer bundle).

## Keep

- `sideEffects: false` with zero top-level effects, and the `@elysian/di/main` subpath that keeps `run`/`runMain` out of the core import.
- The shared unhashed `errors.js` chunk, so `ContainerError` has one identity across both entries.
- No runtime dependencies. The whole package, including `run` and `runMain`, minifies to about 4.9 kB across the two entries.

I measured with `bun build --minify --target=node` and rolldown from `node_modules/.bin`. Scratch files are in `/tmp/di-review4-TreeShaking/`. I did not run the repo build. The ablations were copies in scratch and I did not run tests on them, so they show size only. `Object.freeze` was ablated together with `defineProperty`, so I cannot split their individual savings.
