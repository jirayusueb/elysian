## Scorecard

| Metric        | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                        | What would make it 10                                                                                                                                                                                                                                        |
| ------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TS-min-import | 6          | Smallest useful import (`Container` + `.value().start().get()`) is 3340 B min / 1562 gz (rolldown, dist). The same import is 3279 B (bun, src) and 3278 B (esbuild). `ResolutionError` alone is 202 to 211 B (bun, rolldown, esbuild). `runMain` alone is 674 to 696 B (rolldown, bun, esbuild). | A minimal path of about 1 KB. This is not reachable with a class API: 2.9 KB is `boot`, `disposeAll`, `describe` and the error strings. It needs an opt-in split, for example `ResolutionError` messages or dispose handling that are not on the start path. |
| TS-dead-code  | 7          | In case (c), unused `class`, `factory`, `use`, `override`, `needs` and `Graph.call` cost about 420 B min (3340 → 2922) and about 126 B gzip (1562 → 1436). That is about 13% of the bundle.                                                                                                      | Under 5%. Only a function-based API drops these methods, and the gain is small, so a rewrite is not worth it for this alone.                                                                                                                                 |
| TS-flags      | 6          | `package.json` has no `sideEffects`. The `exports` map is correct and has types-first conditions. `dist/index.js` has no top-level side effects: only `var X = class` declarations. There are no `/*#__PURE__*/` annotations.                                                                    | Add `"sideEffects": false`. Add `module` and `types` top-level fallbacks only if old resolvers matter (a guess: Node >=22 and modern bundlers don't need them).                                                                                              |
| TS-dist       | 8          | `dist/` is 14.2 KB with 5 files. `index.js` is 7127 B unminified with comments. `main.js` is 1585 B with no imports. The one hashed chunk is `container-CaAjIbEU.d.ts`, and it is types only.                                                                                                    | Same layout, but without the hashed d.ts name.                                                                                                                                                                                                               |

## Findings

### TS-1, Major

- Scope: `package.json#L1-L24`
- Finding: There is no `sideEffects` field. The code is side-effect-free, but bundlers cannot know that without the flag, and the repo's siblings omit it too. Consumers who import the package and drop every binding, or who use a barrel re-export, can keep the module alive.
- Evidence: `"files": ["dist"], "exports": {…}` with no `sideEffects`. The top level of `dist/index.js` is only `var ResolutionError = class extends Error`, `var Container = class Container`, `async function boot`, `function disposeAll`, `function describe` and `var Graph = class`. Check: bundling a file that imports `ResolutionError` from dist and uses nothing gives 24 B with esbuild, so it is dropped today. That result holds because esbuild can prove the classes are pure, not because of the flag.
- Fix: Add `"sideEffects": false`. The `main` subpath's `process.on` calls run only inside `runMain`, so the flag is safe for it too.

### TS-2, Major

- Scope: `src/container.ts#L96-L105`, `src/container.ts#L385-L388`, `src/container.ts#L258-L262`
- Finding: The class API cannot drop methods you don't call. The unused-method cost is about 420 B min and about 126 B gzip in case (c), and about 13% of the bundle. The real cost is a fixed core of about 2.9 KB: `boot`, `disposeAll`, `describe`, `Graph.dispose` and the long error strings.
- Evidence: I stripped `needs`, `class`, `factory`, `use`, `override` and `Graph.call` from a copy and rebuilt with `bun build --minify`. The bundle went from 3342 B to 2922 B min, and from 1563 B to 1436 B gzip. esbuild and rolldown give the same sizes as bun, within 15 B.
- Fix: Not worth breaking the API for. The saving is a guess at best: about 15% if the API were function-based (`value(c, k, v)`, `start(c)`). If a split is wanted, put `class`, `factory`, `use`, `override` and `call` in a separate module or subpath, for example `@elysian/di/modules`. `[BREAKING]` The gain is under 0.5 KB, so I would only do it for API reasons.

### TS-3, Major

- Scope: `src/container.ts#L134-L161`, `src/container.ts#L235-L260`
- Finding: Long inlined error-message templates are most of the fixed core. They also sit on the hot import path for anyone who only wants `Container`.
- Evidence: the 'order' message in the `get` getter (`"${key}" is read while "${building}" is built, but …`), the 'duplicate' message in `#collect`, and `"start failed, then a disposer threw"`. I did not measure the exact bytes (a guess: about 600 to 800 B of the 2.9 KB core).
- Fix: Use short codes in the message, with the long advice in the README. Another option is to build the text lazily from `ResolutionError.reason`.

### TS-4, Nit

- Scope: `src/errors.ts#L1-L28`, `src/container.ts#L1`
- Finding: `ResolutionError` does not pull container code. It costs 202 to 211 B alone, in src and in dist alike. This is clean, so do not merge `errors.ts` back into `container.ts`.
- Evidence: bun 206 B (src) and 211 B (dist), rolldown 202 B, esbuild 211 B.
- Fix: None.

### TS-5, Nit

- Scope: `src/main.ts#L1`, `dist/main.js#L1-L50`
- Finding: `main` does not duplicate container code. `import type { Container, Graph }` is erased, and `dist/main.js` has no imports at all. `runMain` costs 674 to 696 B min and 380 to 397 B gzip regardless of bundler.
- Evidence: `grep "^import|^export" dist/*.js` returns only `export { Container, ResolutionError }` and `export { runMain }`.
- Fix: None. The hashed d.ts chunk is needed because both `index.d.ts` and `main.d.ts` import `Container`/`Graph` types from it.

### TS-6, Nit

- Scope: `dist/container-CaAjIbEU.d.ts`
- Finding: The hashed d.ts chunk name changes on every build. It adds noise to diffs and makes the dist layout harder to read.
- Evidence: `import { n as Graph, r as GraphOf, t as Container } from "./container-CaAjIbEU.js"` in `index.d.ts`. The JS has no such chunk, only the d.ts does, and the import points at a `.js` that doesn't exist. TypeScript resolves it to the `.d.ts`.
- Fix: Add a `chunkFileNames: "[name].js"` output option to the repo rolldown config. This is an unmeasured guess about the option name. If `dts` output can't be renamed, ignore it: it is cosmetic.

### TS-7, Nit

- Scope: `dist/index.js#L2-L224`, repo `rolldown.config.ts`
- Finding: The dist is not minified and has no pure annotations. Neither matters for the library, since consumers minify. There is also no `.map` file.
- Evidence: `var Container = class Container {` with no `/*#__PURE__*/`. Class declarations with no static initializers are already treated as pure by esbuild, rolldown and bun.
- Fix: None. Check one thing only if you target ES2020 or older: `#last` and `#disposed` lower to WeakMaps, and the tree-shaken result changes. With `--target=es2020`, esbuild gives 405 B for `ResolutionError` alone and 4202 B for `Container`. Consumers on old targets pay about 900 B more, and that is not fixable in the library.

## Top 3 improvements

1. Add `"sideEffects": false` to `package.json`. It costs one line and makes tree shaking independent of each bundler's analysis (TS-flags 6 → 9).
2. Shorten the inline error messages in `boot` and `#collect`. This should save a few hundred bytes from the 3.3 KB fixed core (TS-min-import 6 → 7, a guess).
3. Move `class`, `factory`, `use`, `override` and `call` to a subpath only if you want the API split for its own sake. It saves about 420 B min (TS-dead-code 7 → 8, low priority).

## Keep

- `errors.ts` stays a separate module with no value import from the container, so `ResolutionError` is 206 B on its own.
- `main.ts` uses a type-only import of `Container` and `Graph`, so the `./main` subpath adds no duplicated runtime code.
- The `exports` map is types-first with two separate subpath entries, so Node-only code (`process.on`) stays out of the main entry.

I didn't measure the exact byte size of the error strings, and the function-based saving is a prototype estimate (strip methods from a copy), not a real redesign. I measured with bun, rolldown 1.5.0 and esbuild 0.28.2, and gzip with `-9`.
