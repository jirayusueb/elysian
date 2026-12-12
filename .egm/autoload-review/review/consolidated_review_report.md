# Consolidated review: packages/autoload

- **Target:** `packages/autoload` (whole package, untracked, no diff). Baseline copy: `../baseline/`.
- **Focus:** support `examples/clean-architecture` (CA). Major changes allowed. White label.
- **Profile:** code, custom persona panel. **Preset:** fast, 1 round.
- **Reviewers:** CleanArchFit (CA) completed, EdenTypes (ET) completed, WhiteLabel (WL) completed, DxReadme (DX) completed, Correctness (CO) completed, RadicalAlternatives (ALT) completed. Raw reports: `raw-<Name>.md`.
- **Metrics rubric:** `../metrics.md`.

## Digest

Verdict: **not fit for CA, redesign required.** Today a CA controller mounts zero routes with no error, and the same `createApp` that works from `main.ts` throws under `bun test`. All six reviewers reproduced both independently.

Fix first:

1. **R-MOUNT** (6/6 reviewers): delete the `value.length` heuristic; let the host own mounting (`c.inject`).
2. **R-DIR** (6/6): delete the `Bun.main` anchor.
3. **R-URL** (3/6): the file-path URL must be overridable; CA controllers own their prefix.

Counts: 5 Blocker themes, 11 Major themes, 6 Nit. 4 decisions escalated (D-A to D-D).

## Author map (unsettled, Blocker first)

| Id                                | Sev                   | Scope                      | Issue                                                                                                                                             | Next                               |
| --------------------------------- | --------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| R-MOUNT                           | Blocker               | `index.ts#L183-192`        | Arity>0 function gets the group as deps; returned instance discarded; 0 routes, no error. Async and default/rest-param factories also break.      | Fix (shape in D-A)                 |
| R-DIR                             | Blocker               | `index.ts#L168-170`        | `dir`/`types.output` resolve from `Bun.main`, the test file under `bun test`.                                                                     | Decide D-C                         |
| R-URL                             | Blocker               | `index.ts#L172-181`        | `/todos/presentation/http/todos-controller/todos/`; no override.                                                                                  | Fix (shape in D-A)                 |
| R-DEDUPE                          | Blocker               | `index.ts#L124-128`        | `name: "@elysian/autoload"` + partial `seed`: a 2nd `autoload()` with other `import`/`schema` is silently dropped.                                | Fix: delete `name`, `seed`         |
| R-TYPES                           | Blocker               | `index.ts#L99,L165`        | `Promise<Elysia>` erases routes; CA `eden.test.ts` gets 17 TS errors. Disk discovery + static types is impossible without codegen (ET-1, proven). | Decide D-B                         |
| R-CODEGEN                         | Blocker (opt-in path) | `index.ts#L44-88,L194-236` | `FlattenIndexRoutes` mangles arrays/`Date`/classes; CA's two controllers intersect to `never`; import specifier hard-codes the brand.             | Decide D-B                         |
| R-DUP                             | Major                 | `index.ts#L140-156`        | Two files on same METHOD+URL: last wins silently.                                                                                                 | Fix: throw naming both files       |
| R-DEFAULTS                        | Major                 | `index.ts#L97`             | Default glob imports `*.test.ts` (crash) and `.d.ts`. CA has 7 colocated tests.                                                                   | Fix: default ignore                |
| R-ASYNC                           | Major                 | `index.ts#L99`             | `await autoload()` makes `createApp` async: 3 callers + `type App` change.                                                                        | Decide D-D                         |
| R-ERR                             | Major                 | 4 throw sites              | Plain `Error`, `autoload:` prefix, no code, 0/6 messages name the fix; import errors lose the file (CO-7).                                        | Fix                                |
| R-README                          | Major                 | README                     | Wrong Eden package (`@elysiajs/eden` is Elysia 1), `ElysiaApp` type wrong and circular, `[id]` example fails tsc, no DI/controller section.       | Fix                                |
| R-CASTS                           | Major                 | `index.ts#L129,L137,L165`  | 2 `as unknown as`, `modules` is `any`. Removable (ET v4 probe, 11/11).                                                                            | Fix                                |
| R-MIDSTAR                         | Major                 | `index.ts#L176`            | `a/[...]/b.ts` gives a literal `*` route that never matches.                                                                                      | Fix: throw                         |
| R-TYPES-OUT                       | Major                 | `index.ts#L200,L213`       | Two instances with `types: true` overwrite one file.                                                                                              | Falls with D-B                     |
| R-SCHEMA-NAME                     | Nit                   | `index.ts#L19`             | `schema` returns a hook, not a schema.                                                                                                            | Falls with D-A                     |
| R-SORT                            | Nit                   | `index.ts#L115-118`        | Elysia 2 router precedence ignores registration order; sort only buys determinism and counts `[` in group names.                                  | Fix: plain sort, drop README claim |
| R-DOT, R-NAMED-STAR, R-IGNORE-DOT | Nit                   | `index.ts#L112,L176,L108`  | `.well-known` skipped; `[...slug]` gives `params["*"]`; `ignore: "./x/**"` matches nothing.                                                       | Fix or document                    |

## Scorecard (metrics)

Score is the mean of reviewer scores on that axis. Values are measured by the cited reviewer unless marked parent.

| Axis        | Score   | Metric                                      | Now                                           | Target                                  | Source      |
| ----------- | ------- | ------------------------------------------- | --------------------------------------------- | --------------------------------------- | ----------- |
| CA-fit      | 1       | LOC to mount CA controllers, DI + Eden kept | 35 LOC, 3 wrapper files, cross-container leak | 10 or fewer, 0 wrappers                 | CA          |
| CA-fit      |         | CA conventions broken                       | 5                                             | 0                                       | CA          |
| Types       | 2.5     | Eden types with zero setup                  | no (17 TS errors)                             | yes, or a documented explicit trade-off | ET, CA      |
| Types       |         | `as unknown as` / `any` in src              | 2 / 1                                         | 0 / 0                                   | ET          |
| Types       |         | codegen type bugs                           | 3 (arrays, intersection `never`, `/index`)    | 0 or codegen deleted                    | ET          |
| DX          | 3       | steps to first typed Eden route             | 7                                             | 2                                       | DX          |
| DX          |         | error messages that name the fix            | 0 / 6                                         | 6 / 6                                   | DX          |
| DX          |         | silent failure modes                        | 5                                             | 0                                       | DX, CO      |
| White label | 2.75    | brand strings in runtime output             | 3 + 4 prefixed messages                       | 0                                       | WL          |
| White label |         | host needs that require a fork              | 7                                             | 2 or fewer                              | WL          |
| White label |         | error contract                              | plain `Error`, no code                        | one error class with `code`             | WL          |
| Correctness | 3       | bugs reproduced on edge input               | 11                                            | 0                                       | CO          |
| Tests       | 3.5     | public behaviors with no test               | 22                                            | 0 for the public contract               | CO          |
| Simplicity  | 3       | non-test src LOC / options                  | 216 / 9 + 4                                   | ALT-B prototype: 49 / 4                 | ALT, parent |
| Perf        | 7       | 400-route startup                           | 28.2 to 29.3 ms                               | no regression (ALT-B: median 25.8)      | ALT         |
| Perf        |         | dist min / gzip                             | 3578 B / 1533 B                               | no regression (ALT-B: 920 B / 573 B)    | parent, ALT |
| **Overall** | **3.1** |                                             |                                               | **8 or more**                           |             |

## Themes and merged findings

### R-MOUNT (CO-1, CA-1, WL-2, DX-3, ALT-1, ET-4)

`toMount` dispatches on `value.length`. CA's `({ deps }) => new Elysia({ prefix })` has length 1, receives the group as deps, and its instance is discarded. Reproduced against the real CA controllers by 4 reviewers (`routes: []`, `POST /auth/register 404`). Elysia 2 chains return `this` (WL `chain.ts`), so a returned value `!== group` reliably means "discarded". ALT-6 showed Elysia's own `.use()` already handles instance, factory and `(app) => app`; `new Elysia({ prefix: url }).use(exported)` serves the same 8 fixture routes as today.

### R-DIR (CO-2, CA-4, DX-1, ALT-3, WL-7, ET-7)

Three fixes proposed:

- **C1** require an absolute `dir` (or `URL`); a relative string throws and names `import.meta.dir` (CO, CA).
- **C2** `path.resolve(dir)` from cwd, document `import.meta.dir` (ALT).
- **C3** resolve from the caller file via a stack frame; zero setup, but relies on Bun's stack format (DX-1, probed in 3 modes).

### R-URL (CA-3, WL-3, ALT-2)

CA needs the controller's own prefix. Proposals: `url?: (file) => string` with `toUrl` exported (WL, ALT); or `discover()` returning `url` as data (CA).

### R-TYPES and R-CODEGEN (ET-1..6, CA-6, ALT-4, ALT-5, WL-4, DX-6)

ET proved TypeScript cannot list a directory, so runtime discovery cannot carry static route types. Options:

- **T1** CA keeps explicit `.use(c.inject(x))` (0 LOC, full types); autoload serves classic file-routing apps and a CA completeness test (ALT-E: 14 test lines, fails naming `POST /todos/` when a controller is unmounted).
- **T2** CA mounts via discovery and lists controller types in a type-only tuple (CA proto: 23 LOC in `app.ts`, 71/71 pass, 0 tsc errors; the tuple can drift from disk).
- **T3** opt-in declaration-merging `Register` (ET, ALT-D: 0 tsc errors; 3-4 lines per controller; same-program clients only; ALT drift probe: glob narrowed, tsc 0, Eden 0/3 pass).
- Codegen: delete it (ALT, owner's no-generated-files rule), or keep it optional and fix ET-2/ET-3/WL-4 (only path for cross-program clients).

### R-ASYNC (CA-5, WL-7, ALT-4)

`.use(promise)` serves 404 until `await app.modules` (3 reviewers). Options: **S1** top-level `await` of a data-returning scan in `app.ts`, `createApp(c)` stays sync (CA, ALT proto); **S2** `autoloadSync` via `require` (WL; ALT measured 31.4 to 31.9 ms vs 24.3 to 26.1 ms concurrent import).

### Shape proposals (D-A)

- **A1 plugin with hooks** (WL, DX): keep `autoload()` plugin; add `url`, `mount(route)`, rename `schema` to `hook`, remove `import`/`skipImportErrors`, add `AutoloadError`, `fileUrl`, `autoloadSync`. Option count stays 9, exports +4.
- **A2 data first** (ALT-B, CA): `scan({ dir, pattern?, ignore?, url? }): Promise<Entry[]>` + `toUrl` + one-line `autoload` sugar. Delete codegen, `schema`, `import`, `skipImportErrors`, `failGlob`, `name`/`seed`, `toMount`, `fromEntry`, casts. 49 LOC measured, tests without disk (`Entry[]` in memory).

## Declined

- WL-6 duplicate-output guard: falls away if codegen is deleted; else a doc line.
- CA-8 `import: (m) => Object.keys(m)[0]!`: subsumed by host-owned mount.
- Sync `require` as default loader (ALT measured slower).

Used: 6 spawns, 1 round, 0 not run. Cap none.
