## Scorecard

| Metric        | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                   | What would make it 10                                                                                                                          |
| ------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| TS-min-import | 7          | `Registry` is 3933 B min and 1713–1742 B gzip (bun). esbuild gives 3900–3904 B and rolldown 3914 B, from `src` or `dist`. `ContainerError` alone is 234–239 B. `runMain` is 1445 B (esbuild 1411, rolldown 1432). `run` is 1136 B (esbuild 1108, rolldown 1129).                                                                                                                                                                                            | `Registry` under about 3.2 kB through the cuts in TS-1 to TS-4. `Registry` is one class, so a user cannot import less.                         |
| TS-dead-code  | 6          | Case (c), `Registry` with only `.value()` and `.start()` plus `get`, is 4017 B. That is larger than (b) (3933 B), because the harness itself adds code. Cutting `class`, `factory`, `include` and `override` saves 344 B (3933 to 3589), and `inject` plus `[Symbol.asyncDispose]` another 76 B. The module and rename machinery (`#collect`, `compose`, `renamed`, `Proxy`) stays. `#collect` tests `"module" in step`, so a bundler cannot prove it dead. | Split the methods so a minimal user pays for about 2.5 kB.                                                                                     |
| TS-flags      | 9          | `"sideEffects": false` is correct. There is no top-level side effect: only class and function declarations, and no module-level calls. The `exports` map has `.` and `./main`, each with `types` and `default`. All three bundlers shake `ContainerError` out of `main` as expected.                                                                                                                                                                        | Add `./package.json` to `exports`. `/* @__PURE__ */` is not needed.                                                                            |
| TS-dist       | 8          | `dist/` holds `index.js` (8231 B, unminified, with JSDoc kept), `main.js` (2655 B) and one shared `errors-*.js` chunk (571 B). `main.js` imports only `ContainerError` from the chunk and has no copy of `Registry`. `main` uses `import type` for `Registry` and `ContainerOf`, which is why `run` does not pull `container.ts`.                                                                                                                           | Keep a stable, unhashed shared chunk name, or inline errors, so deep-import paths are predictable. The hash changes the file name every build. |

## Findings

### TS-1, Major

- Scope: `src/container.ts#L391-L394`, `src/container.ts#L429-L433`, `src/container.ts#L205-L209`, `src/container.ts#L445`, `src/container.ts#L474-L477` (and `src/errors.ts`)
- Finding: Prose error strings are the largest single cost in the core. Each message is hand-written text inside the minified output.
- Evidence: Replacing the message template literals with `"x"` takes `Registry` from 3933 B to 3674 B (−259 B min, −132 B gzip). Quoted strings include `` `"${key}" is already provided; prefix keys by feature, or override() it in tests` `` and `` `the scope of "${key}" is used after its factory settled` ``.
- Fix: Keep only `reason` and `key` as the contract. Build `message` as `${reason}: ${key}` and keep long hints in the README or a docs-only table. A `reason` to short-text map costs less than eight inline templates. For example `new ContainerError("duplicate", key)`.

### TS-2, Major

- Scope: `src/container.ts#L224-L242` (`renamed` and its `Proxy`)
- Finding: The per-provider rename `Proxy` is paid by every `Registry` user, even one who never calls `include`.
- Evidence: Stubbing `renamed` to return the provider unchanged gives 3766 B (−167 B min, −67 B gzip).
- Fix: Do the rename at collect time. For a module step, remap each provider's key (`toHost(step.key)`) and give it a `reads: Record<string,string>` map that `acquire` uses to build the deps view. Alternatively, drop dep-key renaming and keep only `rename` for provided keys. `[BREAKING]` if the `in`-only view semantics change.

### TS-3, Major

- Scope: `src/container.ts#L336-L350` (`openScope`) and `src/container.ts#L476-L491` (`flatten`)
- Finding: Two small guards add tens of bytes to the fixed core: the use-after-settle `check` and the `SuppressedError` flattening.
- Evidence: Stubbing `check` gives 3849 B (−84 B). Stubbing `flatten` gives 3868 B (−65 B). Removing the `Owner.#seen` identity set gives 3897 B (−36 B). A simpler `isAbort` gives 3893 B (−40 B).
- Fix: Drop the `check` guard, since the doc on `Scope` already says "valid only until the factory settles". Collect disposal failures in an array inside `Owner` instead of going through `AsyncDisposableStack` and `SuppressedError`. The `AsyncDisposableStack` plus `flatten` pair is the heavier design. A hand-rolled `release: (() => unknown)[]` loop is probably about 150 B smaller (guess). `[BREAKING]` for the `check` guard only if a test pins it.

### TS-4, Major

- Scope: `src/container.ts#L136-L178` (`Registry` methods `class`, `factory`, `include`, `override`)
- Finding: A class with methods is not method-shakeable. Case (c) uses `.value()` and `.start()` and still ships every method.
- Evidence: Removing `class`, `factory`, `include` and `override` takes `Registry` from 3933 B to 3589 B (−344 B). `inject` is a further 30 B and `[Symbol.asyncDispose]` another 46 B.
- Fix: `[BREAKING]` Use standalone functions that take the registry as their first argument, or a registry that holds only `value`, `factory` and `start`. For example `import { registry, value, factory } from "@elysian/di"; registry(value("db", x), factory("svc", fn))`. Unused providers are then shaken. Keep a chainable facade as an optional second entry if the DX is wanted.

### TS-5, Nit

- Scope: `src/container.ts#L289-L303`, `src/container.ts#L224-L242`
- Finding: Module support (`Step.module`, `compose`, `renamed`, `#collect` recursion) is not shakeable. Users who never call `include` still receive it, in addition to the `renamed` `Proxy` from TS-2.
- Evidence: Cases (b) and (c) are 3933 B and 4017 B and both include these. The 167 B figure in TS-2 is `renamed` alone.
- Fix: Put modules behind a second subpath such as `@elysian/di/modules`, or use the function API from TS-4 so `include` is a separate export.

### TS-6, Nit

- Scope: `dist/index.js#L1-L278`, `dist/main.js#L1`, `package.json#L9-L18`
- Finding: The `exports` map is fine. The shared chunk name `errors-B39x_15H.js` is hashed, so it changes on every build.
- Evidence: `import { t as ContainerError } from "./errors-B39x_15H.js"`. There is no `./package.json` export.
- Fix: Set `output.chunkFileNames: "[name].js"` in `rolldown.config.ts`, and add `"./package.json": "./package.json"`.

### TS-7, Nit

- Scope: `src/errors.ts#L1-L27`
- Finding: `ContainerError` is minimal and shaken correctly.
- Evidence: 234 B min.
- Fix: None. Do not grow it.

## Top 3 improvements

1. Cut the error message text down to `reason: key` and move the hint prose to docs (TS-1). About −260 B min, −130 B gzip.
2. Replace the rename `Proxy` with a collect-time remap and drop the `check` guard (TS-2, TS-3). About −250 B min.
3. Split `Registry` into function exports or a `/modules` subpath (TS-4, TS-5). About −340 to −500 B for minimal users, and the only cut that makes unused features free.

Reaching 3279 B is feasible: the sum of the cuts is about −540 to −620 B, which gives roughly 3320 to 3390 B from the first three cuts alone. Adding `flatten` and `isAbort` simplification should bring it under 3279 B. This is an estimate from separate ablation runs and may not stack exactly.

## Keep

- `"sideEffects": false` plus a side-effect-free module top level.
- `main` importing `Registry` types only, so `run` costs 1.1 kB and never pulls `container.ts`.
- The separate `ContainerError` chunk, which is 234 B.

I did not run the repo build or measure Node runtime behaviour. The `AsyncDisposableStack` and `SuppressedError` globals need Node 24, which the `engines` field already requires.
