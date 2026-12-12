## Scorecard

| Metric        | Score | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                               | What would make it 10                                                                                                                                                                        |
| ------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TS-min-import | 8     | `bun build --minify --target=node` (min B / gzip B): (a) `ContainerError` 323 / 247. (b) `Registry` 3026 / 1364. (c) `new Registry().value().start()` then read: 3069 / 1387. (d) `runMain` 1749 / 819. (e) `run` 1271 / 643. Registry+runMain together: 4290 / 1781. rolldown `--minify` gives the same shape: 319, 3006, 3051, 1683, 1240, 4200. Importing the dist output gives 328, 3035, 1754, 4299, close to src. | `Registry` is one class, so `value()` alone still pays for every method. (b) and (c) differ by only 43 B, which shows the cost is class-wide. 10 needs a smaller or split core (TS-1, TS-2). |
| TS-dead-code  | 8     | `Registry` import does not drag in `main.ts`; dist has a shared `errors.js` chunk (518 B minified). `new Registry()` is the only module-level construction and it sits inside the class. Methods, including the rarely used `override`, `include` and `class`, cannot be pruned by any bundler. Ablation table below.                                                                                                   | Make rarely used features not load by default (TS-2).                                                                                                                                        |
| TS-flags      | 9     | `package.json:4` has `"sideEffects": false`. Verified true: dist top levels contain only declarations, and `/* @__PURE__ */ new Map()` / `new Set()` are annotated. No `process`/`Deno`/`Bun` access at module scope; `process` is touched only inside `runMain`.                                                                                                                                                       | Add a `"module"`/`"main"` fallback (optional, see TS-4).                                                                                                                                     |
| TS-dist       | 8     | Exports `.` and `./main`, both with `types`, plus `./package.json`. ESM only, `files: ["dist"]`. A rolldown `chunkFileNames: "[name].js"` chunk shares `errors.js` between the entries. The `.d.ts` files carry `#private` and have no `@internal` leaks. Dist JS is 10369 B raw because JSDoc is retained (not a runtime cost). `dist/main.js` imports only `./errors.js`, so it does not pull in `container`.         | See TS-3 and TS-4.                                                                                                                                                                           |

### Ablation (`Registry` only, base 3026 B min; bytes saved when each mechanism is removed)

| Mechanism removed                              | Min bytes | Saved |
| ---------------------------------------------- | --------- | ----- |
| `openContext` (`defer`/`own`, `assertRunning`) | 2795      | 231   |
| `forwardAbort` (outer signal)                  | 2874      | 152   |
| `disposeOnce` (idempotent dispose)             | 2883      | 143   |
| `rollBack`                                     | 2903      | 123   |
| `#set` guards (then / duplicate / missing key) | 2916      | 110   |
| `messageOf` in the error message               | 2928      | 98    |
| `#seen` dedupe                                 | 2938      | 88    |
| `class()`                                      | 2948      | 78    |
| `override()`                                   | 2950      | 76    |
| `isAbort` `ContainerError` branch              | 2957      | 69    |
| `include()`                                    | 2965      | 61    |
| rollback disposeErrors aggregation             | 2987      | 39    |

Each ablation is the base file with that one piece edited out (a stub where deletion was not possible); sizes are the bundle after the edit.

- **Unavoidable core:** `Registry` with `value` and `start` is roughly 1.5–2 KB. This is a guess: it is 3026 minus the sum of the ablations, about 1210 B, and the overlaps between features are not removed.
- **`runMain` over `run`:** `runMain` costs 478 B more than `run` (1749 − 1271).
- **`run` over the error class:** `run` pulls in `isAbort`, and so `ContainerError`, via the shared chunk. Its 1271 B includes that chunk.

## Findings

### TS-1, Major

- **Scope:** `Registry` granularity.
- **Finding:** Tree-shaking cannot remove any `Registry` method. A user of `value()` + `start()` still ships `class`, `factory`, `include`, `override`, `module` and the whole dispose machinery. Measured: `Registry` only 3026 B, value+start 3069 B (+43). No bundler can prune class methods (`container.ts` `class Registry`).
- **Evidence:** In `container.ts`, `class Registry { value() … class() … factory() … include() … override() … start() }`. The ablation table shows `class()`, `override()` and `include()` cost 78, 76 and 61 B.
- **Fix:** [BREAKING, optional] Do not do this for bytes alone. At ~3 KB the class is already small. If bytes matter, the only meaningful shape is a function pipeline (`registry(value("a",1), klass("b", B))`) where each provider kind is a separate export. I measured nothing for this; the saving would be about 150–250 B per unused kind (guess). The extra API cost is not worth it at this size.

### TS-2, Nit

- **Scope:** `openContext` / `defer` / `own` (231 B, the largest single feature).
- **Finding:** `FactoryContext.defer` and `own` cost 231 B for every consumer, even those using only `value()`. Same for `forwardAbort` (152 B) and `disposeOnce` (143 B).
- **Evidence:** Ablation table above.
- **Fix:** Nothing to change. These are core semantics (abort and dispose), and 231 B is not worth an API split.

### TS-3, Nit

- **Scope:** `package.json` exports.
- **Finding:** `ContainerError` is exported only from `.` (`index.ts`). Consumers who want only the error class (catch sites, shared libs) get 323 B, which tree-shakes fine, but there is no `./errors` subpath. A consumer on a non-tree-shaking tool (Node without bundling) loads the whole `index.js`, 6261 B raw, to read one class.
- **Evidence:** `dist/errors.js` exists as a shared chunk (1200 B) but is not exposed in `exports`. `package.json:7-17`.
- **Fix:** Optional: expose `./errors` → `./dist/errors.js`, and have `index.ts` re-export it. No cost for bundlers. Skip it unless a real consumer needs it.

### TS-4, Nit

- **Scope:** dist resolution.
- **Finding:** There is no `main`/`module`, and the exports use only `default` (no `import` condition). This is fine for Bun, Node ≥24 and Deno, since it matches the stated targets. It breaks TypeScript `moduleResolution: node10` and old bundlers.
- **Evidence:** `package.json:7-17`.
- **Fix:** None needed given Node ≥24 and Elysia ≥2. Leave it.

### TS-5, Nit

- **Scope:** `main.ts` default `onError = console.error`.
- **Finding:** `run` (1271 B) references `console.error` as a default. It is a property read, not a side effect, and bundlers keep it correctly. No issue.
- **Evidence:** `main.ts` `{ signal, onError = console.error }: RunOptions = {}`.
- **Fix:** None.

### TS-6, Nit

- **Scope:** `runMain` cost.
- **Finding:** `runMain` is a single exported function in `main.ts`, so using it pulls `run` and the abort helpers. The 478 B over `run` comes from the signal wiring, `armDeadline` and `watchedSource`/`watched` wrappers. This is small and justified.
- **Evidence:** Measured 1749 B (`runMain`) vs 1271 B (`run`).
- **Fix:** None.

## Top 3 improvements

1. Keep the build as is. It is already near the floor for this feature set (3 KB gzip 1.4 KB for the full `Registry`).
2. Only if a consumer needs it: expose `./errors` (TS-3). Zero bundle cost.
3. Do not split `Registry` into functions for bytes (TS-1). The saving is about 150–250 B per unused kind (guess), and the API gets worse.

## Keep

- `"sideEffects": false` is correct and verified: there is no top-level work in `container.ts`, `errors.ts` or `main.ts`.
- The separate `./main` subpath. Importing `Registry` never loads `runMain`, and `run`/`runMain` never load `container`.
- The shared `errors.js` chunk. `isAbort` and `ContainerError` are not duplicated across entries.
- `/* @__PURE__ */` annotations on `new Map()` and `new Set()`.
- `#private` fields and a small `ContainerError`.

I did not run the repo build. I measured only src and dist as they exist, with `bun build` and `rolldown`. I did not check non-Bun bundlers (webpack, esbuild) or run Deno.
