## Scorecard

Test setup: dist built 15:46, `bun build --minify --target=node`, plus rolldown 1.5 (`rolldown --minify -f esm`). Both ran standalone, and their sizes agree within 3%. Sizes are bytes of minified output; "gz" is gzip -9.

| Metric          | Score | Measured value / evidence                                                                                                                                                                                                                                                                                                             | What would make it 10                                                         |
| --------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| TS-min-import   | 8     | (a) `ContainerError` only: 333 B (gz 252). (b) `Registry` only: 3,062 B (gz 1,386). (c) value+start+read: 3,101 B (gz 1,406). (d) `runMain` + Registry: 4,321 B (gz 1,807). (e) `run` + Registry: 3,839 B (gz 1,629). `run` alone: 1,323 B. All of one `Registry` chain (class+factory+defer+include+override+start): 3,183 B.        | Make `run` independent of `ContainerError`. See TS-3.                         |
| TS-dead-code    | 9     | `ContainerError` alone drops `Registry` and `run` (333 B). `run` alone drops `Registry`. `Registry` alone drops `run`/`runMain`. Unused methods stay: `new Registry()` with no calls is 3,062 B and the full chain is 3,183 B, so `include`+`override` cost about 120 B.                                                              | Nothing worth doing. Class methods cannot be shaken, and the total is 3.1 KB. |
| TS-flags        | 9     | `"sideEffects": false` is correct: no top-level effects, and the default-param `new Map()` carries `/* @__PURE__ */`. `"type": "module"` and `engines` are present. The exports map has `.`, `./main` and `./package.json`, with `types` before `default`. Missing: top-level `main`/`module`/`types` for `moduleResolution: node10`. | See TS-4.                                                                     |
| TS-dist         | 9     | `dist/index.js` 6,500 B, `main.js` 2,918 B, `errors.js` 1,170 B, plus `.d.ts` files (7.8 KB and 2.3 KB). It ships unminified, readable ESM with 2 chunks and no sourcemaps. `main.d.ts` has no imports, so `./main` does not drag `index` types. `isAbort` is `@internal` and stays out of the public `.d.ts`.                        | Nothing needed.                                                               |
| Type-check cost | 7     | See the table below. No TS2589 at any size tried. The needs chain grows faster than linear.                                                                                                                                                                                                                                           | Cheaper `AddNeeds`/`Unmet`. See TS-1.                                         |

### Ablation: bytes each mechanism costs

Each mechanism was cut from a copy of `dist/index.js` and re-bundled. The base case is `value+class+factory+start`, 3,142 B (gz 1,415). Numbers are bytes saved, minified, then gz.

| Mechanism                                      | Bytes (gz) |
| ---------------------------------------------- | ---------- |
| `Object.freeze` + `Symbol.asyncDispose` define | 230 (86)   |
| `openContext` (`defer`/`own`/running guard)    | 229 (104)  |
| `forwardAbort`                                 | 152 (58)   |
| duplicate/unknown-key check in `#with`         | 98 (43)    |
| seen-set dedupe in `Disposals`                 | 88 (29)    |
| `"then"` guard                                 | 70 (39)    |
| `override`                                     | 68 (13)    |
| `include`                                      | 61 (36)    |
| rollback `disposeErrors` aggregation           | 39 (12)    |
| `Symbol.dispose` fallback                      | 23 (11)    |
| `disposeOnce` memo                             | 4 (3)      |

`runMain` over `run` costs 482 B min (d vs e).

Fixed core cost is about 3.0 KB min / 1.4 KB gz. No mechanism is over 230 B, so no single cut changes the picture.

### Type-check cost (tsc 7.0.2, wall time)

| Case                                                                                                | Time                                                 | Errors / TS2589 |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | --------------- |
| import only                                                                                         | 0.08 s                                               | 0 / no          |
| 200-key mixed chain (100 object values, 100 factories reading earlier keys, typed reads at the end) | 1.01 s, check 0.93 s, 51k types, 777k instantiations | 0 / no          |
| 60-step needs chain (object-valued factories, each adds a need)                                     | 0.53 s, 851k instantiations                          | 0 / no          |
| 100-step needs chain                                                                                | 2.95 s, 3.54M instantiations                         | 0 / no          |
| 150-step needs chain                                                                                | 13.3 s                                               | 0 / no          |
| Host including 50 modules (db/config provided, each module two factories)                           | 0.11 s                                               | 0 / no          |
| Host including 50 modules, each module adding a distinct need                                       | 0.32 s                                               | 0 / no          |

The host case does type: a wrong-typed read at the end errors with TS2322.

## Findings

### TS-1, Nit

- **Scope**: needs inference cost in `AddNeeds`/`Unmet`, `container.ts`.
- **Finding**: cost per added need is not flat. Steps 60 → 100 → 150 take 0.53 s → 2.95 s → 13.3 s. That is roughly 5.6x for 1.67x the steps, and 4.5x more for the next 1.5x.
- **Evidence**: the numbers above. No TS2589 up to 150. Real modules carry far fewer than 60 needs (the host with 50 modules and 50 needs is 0.32 s).
- **Fix**: a cheaper accumulation in `AddNeeds`, for example avoiding a re-intersection of an ever-growing `Needs`. It must be checked against the 60-step test. I did not try this.

### TS-2, Nit

- **Scope**: `run` dragging `ContainerError`.
- **Finding**: `isAbort` does `instanceof ContainerError`, so `import { run }` alone pulls the 333 B error class. `run` alone is 1,323 B (gz 662).
- **Evidence**: bundle f vs a. `run` is normally paired with a `Registry`, which has the error class anyway, so a real saving is about 0 B.
- **Fix**: none needed. If `run` should stay standalone for non-Registry sources, check `cause.code === "aborted"` by duck type. About 300 B, a guess.

### TS-3, Nit

- **Scope**: `package.json` resolution fallbacks.
- **Finding**: there is no top-level `main`/`types` and no `typesVersions` for `./main`. Old `moduleResolution: node10` consumers and Jest-style resolvers cannot find `@elysian/di/main`.
- **Evidence**: package.json read. I did not run a node10 check.
- **Fix**: owner can accept this, since the target is Elysia >=2, Bun, Node >=24 and Deno, all of which read `exports`.

### TS-4, Nit

- **Scope**: unused methods are not shaken.
- **Finding**: a `Registry` class keeps every method, so a project that only calls `value`+`start` pays for `include`, `override`, `defer` and `own` (about 360 B min in total).
- **Evidence**: bundles b, c and g are 3,062 / 3,101 / 3,183 B. The spread is small.
- **Fix**: none. Method-level shaking would need free functions, a [BREAKING] change, for a gain under 4% of 3 KB. `[REVERSES DECISION]` risk if it worsened the chain API, so do not do it.

## Top 3 improvements

1. TS-1: flatten the needs cost curve if a project ever approaches 100 needs in one chain. This is the only measured super-linear item.
2. TS-2: duck-type `isAbort` only if standalone `run` matters. About 300 B.
3. TS-3: add `typesVersions` only if node10 consumers matter.

## Keep

- A separate `./main` entry: `runMain` and `process` never reach a `Registry`-only bundle.
- `"sideEffects": false` with `/* @__PURE__ */` defaults.
- A shared `errors.js` chunk, with `isAbort` hidden from the public types.
- Unminified readable dist; the consumer's bundler minifies.
- `Registry` alone 3.1 KB min / 1.4 KB gz, with no mechanism over 230 B.
- Type checks hold at 200 mixed keys (1.0 s), 60 needs (0.5 s) and 50 included modules (0.1–0.3 s), with no TS2589.

Not checked: the 150-step needs case beyond 13 s, a mixed chain that also adds needs, and the Deno/Node runtime bundle. The disk was at 100% (about 130 MB free) during the run, and my first file write failed with ENOSPC. A retry worked.
