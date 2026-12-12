## Scorecard

Sizes are minified bytes by `bun build --minify --target=node`, followed by gzip. Rolldown (`--minify --platform node`) ran without the repo config. It differs from bun by at most 3% (B +2–3%, the others −1–2%), and the ranking is identical.

| Variant | (a) error class only | (b) main builder import only | (c) minimal usage (value, start, read) | (d) runMain import only | runMain used with a registry |
| ------- | -------------------- | ---------------------------- | -------------------------------------- | ----------------------- | ---------------------------- |
| A       | 323 / 247            | 3434 / 1476 (`Registry`)     | 3562 / 1530                            | 1719 / 811              | 4765 / 1938                  |
| B       | 195 / 176            | 1208 / 644 (`registry`)      | 1325 / 694                             | 694 / 402               | 1993 / 969                   |
| C       | 312 / 242            | 3409 / 1540 (`start`)        | 3505 / 1580                            | 4331 / 1865             | 4422 / 1906                  |
| D       | 323 / 247            | 3213 / 1415 (`Registry`)     | 3334 / 1468                            | 1732 / 822              | 4550 / 1877                  |

| Metric           | A   | B   | C   | D   | Evidence                                                                                                                                                               |
| ---------------- | --- | --- | --- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TS-min-import    | 5   | 10  | 5   | 5   | B's `registry` alone is 1208 B, about a third of the others (3.2–3.4 kB). Error class only: B 195 B vs 312–323 B for the rest. A, C and D are within 7% of each other. |
| TS-minimal-usage | 5   | 10  | 5   | 5   | Value, start, read: B 1325 B vs A 3562, C 3505, D 3334. Using the library costs about 120 B over the bare import in every variant, so the import dominates.            |
| TS-runner        | 6   | 10  | 2   | 6   | `runMain` alone: B 694 B, A 1719 B, D 1732 B, C 4331 B. Whole run with a registry: B 1993 B, A 4765 B, D 4550 B, C 4422 B.                                             |
| TS-shakeability  | 6   | 8   | 3   | 6   | See notes below.                                                                                                                                                       |

Notes behind the shakeability scores:

- All four set `sideEffects: false` (A `package.json#L4`, B/C/D `package.json`).
- I found no top-level side effects. The grep shows only lazy `Symbol.*` reads inside functions, and `process.on` and `process.exit` only inside `runMain` (A `main.ts#L122-145`, B `main.ts#L45-47`, C `main.ts#L77-83`).
- The runner is a separate `./main` entry in all four, so `process` and signal code never reaches the core bundle.
- **A**: `Registry` is a class (`container.ts`, about 425 lines), so its methods cannot be dropped. `value`, `class`, `factory` and the dispose logic all ship even if unused. `main.ts` imports only the types and `isAbort` from `errors.ts`, so `runMain` stays small.
- **B**: `registry()` is a small function and the whole core is 126 lines. There is little to drop and little shipped. `runMain` takes `{ start(): Promise<S> }` structurally, so it has no runtime dependency on the registry.
- **C**: `main.ts` imports `start` at runtime (`main.ts#L2`). `runMain` therefore always carries the whole engine (4331 B vs 694 B for B). The runner also cannot be paired with a different builder.
- **D**: It exports `dispose` separately (`index.ts`, `start.ts#L61-63`), which tree-shakes. `Registry` is still a class, so its methods stay.

## Blockers per variant

- **A:** none for bundle size. `package.json` points `exports` at `dist/`, which is not built in this tree, so I measured `src` directly (my guess is that the published build behaves the same).
- **B:** none. `package.json` exports `src/*.ts` directly (a prototype shape, not a bundle-size issue). `src/fixture-main.ts` is a test fixture inside `src`. It is not exported, so it cannot reach a bundle.
- **C:** `runMain` cannot be imported without paying for `start`, about 4.3 kB (`main.ts#L2`, probe `C.runonly`). That is a design trap for anyone who only wants the process runner or who builds containers elsewhere. It is not fatal.
- **D:** none.

## Best ideas to graft

- From B: `runMain` takes the structural `{ start(): Promise<S> }`, and its `run` has no runtime import of the container. This keeps the runner at about 700 B and independent of any builder.
- From B: a small function-style `registry()` with no class. It cuts the builder import by about 2 kB.
- From D: a standalone `dispose(started)` export, a tree-shakeable helper beside the method form.

## Pick

**B (lean)**: it is the smallest on every measure (about 1.2 kB builder, 0.7 kB runner, 0.2 kB error). It is also the only variant that is both side-effect free and structurally decoupled from its own runner.

Not checked: the real published `dist` output, and bundle behaviour inside a consumer app's tree-shaker beyond bun and rolldown. Risk: B is smaller partly because it does less (fewer options such as `stopTimeout`), so compare features before treating the size gap as free.
