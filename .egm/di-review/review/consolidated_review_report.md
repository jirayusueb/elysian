# Consolidated review

- **Target:** `packages/di` (whole package, untracked, no diff)
- **Profile:** `code` with a custom 7-persona panel, preset `fast`
- **Rounds:** `1`
- **State:** `halted` (review-only, awaiting human selection)

## Digest

- R-NAME, Major: the builder is `Container` and the started object is `Graph`, reversed from every DI library; `ResolutionError`, `use`, `call`, `locked` also mislead (raised by 4 reviewers).
- R-LIFE, Major: `onInit` is duck-typed on any factory result with no opt-out; a shared object is initialized twice and disposed under a live graph (reproduced by the parent).
- R-DOCS, Major: the README hides the core contract behind a 55-line Elysia + `runMain` quick start; 13 undefined terms; no install, no 5-line hello.
- `0 Blocker, 9 Major themes (31 Major findings), 34 Nit open. 7 reviewers completed, 0 not run.`

## Author map

| Finding     | Severity | Section and line                                                   | Issue in one line                                                                                             | Next action                                                                             |
| ----------- | -------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| R-NAME      | Major    | `container.ts#L64-L72`, `#L330`, `errors.ts`, `main.ts#L35`        | Builder/started names inverted; error and reason names do not match what they report.                         | Decide: naming scheme (N1 or N2 below).                                                 |
| R-LIFE      | Major    | `container.ts#L12-L16`, `#L251-L273`                               | Duck-typed `onInit` on foreign objects; 2 ways to init, 3 to dispose; `seen` dedupe leaks across graphs.      | Decide: L1 opt-out, or L2 acquire/release.                                              |
| R-ORDER-ERR | Major    | `container.ts#L84-L95`                                             | Most common mistake (wrong order) gets a raw TS2345; starting a module gets 6 nested lines.                   | Fix: branded "provide X before Y" on `class`/`factory`.                                 |
| R-DOCS      | Major    | `README.md` whole                                                  | Quick start is not quick; contract under "Without runMain"; Elysia-first in a neutral lib.                    | Fix: restructure (install, hello, how it works, API table, topics).                     |
| R-RUN       | Major    | `main.ts#L10-L63`                                                  | `runMain` hard-codes signals, `console.error`, `process.exit`, no shutdown timeout; only subprocess-testable. | Fix: pure `run()` returning an exit code plus a thin process adapter.                   |
| R-ERR       | Major    | `container.ts#L224-L246`, `#L280-L287`, `#L320-L328`, `#L370-L376` | `start()` rejects in 3 shapes; signal has two meanings; `JSON.stringify` of thrown objects can log secrets.   | Fix: one error type with `aborted` reason, `cause`, `suppressed`; drop `describe` JSON. |
| R-CX        | Major    | `container.ts#L187-L290`, `#L41-L58`                               | `boot()` 104 LOC, nesting 5; 12 type-level constructs, ~5 exist only for modules-as-values.                   | Fix: split `boot` stepdown. Decide: modules as functions (C1/C2).                       |
| R-VERBS     | Major    | `container.ts#L84-L118`                                            | `factory` has options, `class` and `override` do not; fakes cannot have lifecycle.                            | Fix: same trailing options on every verb.                                               |
| R-NS        | Major    | `container.ts#L120-L131`                                           | One global key namespace; vendor modules cannot be combined.                                                  | Decide: key remapping in `use()` or keep prefix convention.                             |
| TS-1        | Major    | `package.json`                                                     | No `"sideEffects": false`.                                                                                    | Fix: add it.                                                                            |
| DX-5        | Major    | `container.ts#L3-L9`, README Tests                                 | Override must fake public data fields too; README implies methods only.                                       | Fix: document, or accept `Partial` with a runtime-free cast.                            |

## Reviewers

| Reviewer              | Persona                     | Status    | Findings |
| --------------------- | --------------------------- | --------- | -------- |
| `DxConsumer`          | Elysia app dev, README only | completed | 10       |
| `NamingReadability`   | names and readable code     | completed | 11       |
| `WhiteLabelInterface` | egm-design, white-label API | completed | 10       |
| `Simplicity`          | egm-zoom-out, YAGNI         | completed | 9        |
| `TreeShaking`         | bundle engineer             | completed | 7        |
| `ZeroContextReader`   | egm-comprehension           | completed | 12       |
| `RadicalAlternatives` | egm-inventive-catalyst      | completed | 11       |

Spot-checked by the parent: `WhiteLabelInterface` WL-2 (rerun: `inits 2 disposed 1`, g2 holds disposed object; `Sdk.onInit got [object AbortSignal]`) and `DxConsumer` DX-1 (rerun tsc: `TS2345 ... Property 'db' is missing in type '{}'`, no order hint). Both confirmed.

## Scorecard (metrics)

Score 0-10 is the mean of the reviewer scores on that axis. Measured values come from the reviewer cited; targets are the proposed acceptance bar for the redesign.

| Axis             | Score   | Metric                                            | Now                   | Target          | Source     |
| ---------------- | ------- | ------------------------------------------------- | --------------------- | --------------- | ---------- |
| Dev experience   | 6.5     | type errors that name the fix (6 common mistakes) | 3 clear, 2 half, 1 no | 6 / 6           | DX         |
| Dev experience   |         | LOC to first started graph                        | 4                     | 4               | DX         |
| Human experience | 6.5     | reader questions answered from docs alone         | 4.5 / 5               | 5 / 5           | CL         |
| Human experience |         | quick-start length before first `start()`         | 55 lines              | 10 or fewer     | CL         |
| Naming           | 6       | public names a newcomer guesses right             | 67% (15.5 / 23)       | 90% or more     | NR         |
| Naming           |         | internal names guessed right                      | 52%                   | 80% or more     | NR         |
| Readable         | 5.5     | longest function / max nesting                    | 104 LOC / 5           | 30 or fewer / 3 | NR         |
| White label      | 6       | framework, runtime or brand couplings             | 6                     | 2 or fewer      | WL         |
| White label      |         | needs a fork to do (list in WL)                   | 6                     | 2 or fewer      | WL         |
| Interface        | 6.5     | `start()` rejection shapes                        | 3                     | 1               | WL         |
| Interface        |         | ways to init / dispose                            | 2 / 3                 | 1 / 2           | ALT        |
| Clarity          | 6       | undefined terms in README                         | 13                    | 3 or fewer      | CL         |
| Low complexity   | 5.5     | non-test source LOC                               | 483 (388 code)        | about 300       | CX         |
| Low complexity   |         | type-level constructs / public concepts           | 12 / 21               | 7 / 16          | CX         |
| Tree shaking     | 7       | `Container` import min / gzip                     | 3279 B / 1523 B       | 2800 B / 1300 B | parent, TS |
| Tree shaking     |         | `sideEffects: false`                              | absent                | present         | TS         |
| **Overall**      | **6.2** |                                                   |                       | **8 or more**   |            |

Reproduce: `bun build e.ts --minify --target=node` with one import per entry (parent); reviewers' probes live under `/tmp/di-review-<Name>/`.

## Themes and merged findings

### R-NAME (NR-1..5, NR-9, CL-3, CL-10, CL-12, ALT-6, WL-4)

Two naming schemes were proposed:

- **N1** (NamingReadability): `Registry` builder, `Container` started, `ContainerOf`, `include` for modules, `inject` for `call`, reasons `not-built` / `disposed` / `build`.
- **N2** (RadicalAlternatives): `graph()` factory returns the builder, `Graph` started, `module<N>()`, `GraphError`, `g.deps` instead of `call`.
  Both rename `ResolutionError` and `locked`. Both drop `use` because of Elysia's `.use`.

### R-LIFE (WL-2, WL-7, ALT-2, ALT-3, CL-4, CL-5, CX-9)

- **L1** keep `onInit`, add `{ init?: fn | false, dispose?: fn | false }` on every verb; ownership explicit.
- **L2** Shape B: an async factory is the init, `defer(release)` or standard `Symbol.asyncDispose` disposes; `.class` only constructs. Removes `Lifecycle`, `seen`, the `init` reason and 3 README rules. Cost: a class needing async init moves to `static connect()` + `.factory`.

### R-ORDER-ERR (DX-1, DX-2, ALT-4)

Branded message pattern already exists for `use()`; extend it to `class` / `factory` deps (`provide db before repo`). Clean `start()`-on-module message.

### R-DOCS (CL-1, CL-2, CL-6, CL-7, CL-8, CL-9, DX-3, DX-4, DX-6, DX-7, DX-9, WL-8)

Order: install, 5-line framework-free hello, how it works (lifecycle contract, one instance per key per `start()`, rules), API table, modules, tests, Elysia recipe, `runMain`, errors, comparison. Add Terms block; link TC39 explicit resource management.

### R-RUN (WL-5, ALT-5, CX-3, DX-4)

`run(builder, serve, { signals?, onError?, shutdownTimeout? }): Promise<number>` with no `process` access; `runMain` = `process.exit(await run(...))`. In-process tests.

### R-ERR (WL-3, WL-4, WL-6, CX-4, CX-8)

One error class, `reason` adds `aborted`, original in `cause`, rollback failures in `suppressed`. Separate start signal from lifetime signal, or document that the start signal is the lifetime signal. Remove `JSON.stringify` from messages (`cause` already carries the object).

### R-CX (NR-6, NR-7, NR-8, NR-11, CX-1, CX-2, CX-5, CX-6, CX-7)

- Split `boot()` into stepdown helpers (all reviewers agree).
- **C1** keep modules as values with compile-time duplicate and branded `use` errors.
- **C2** modules as functions `(c) => c.class(...)`, one type parameter, duplicate check at runtime only; deletes `One`, `Clash`, `Unmet`, `needs`, start guard (Simplicity measured: only `@ts-expect-error` lines change). Cost: missing-need error becomes structural, which conflicts with R-ORDER-ERR.
- Delete the `call` `this` trick (no test pins it, CX-7). Order-tracking getters (CX-2): protect JS and cast users only; escalate.

### R-VERBS, R-NS, TS-1, DX-5

See author map.

## Declined

| Id                     | Reason                                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| TS-2                   | Function-based API to shake methods saves about 420 B min / 126 B gzip; not worth a break on its own.                |
| ALT-1 Shape A, Shape C | Layered parallel start and no-container both rejected by their own author (fragile inference; rebuilds the problem). |
| ALT-7                  | Parallel start adds rollback concurrency; conflicts with the low-complexity goal.                                    |
| ALT-11                 | Agreed: order-as-dependency and string keys are real limits, keep them.                                              |

## Keep (consensus)

- Ordered builder whose type grows with each key; immutable steps.
- `errors.ts` separate (206 B alone) and `./main` type-only import of the container.
- Zero runtime coupling to Elysia, Bun or `process` in the core entry.
- Rollback in reverse order on failed or aborted start; `override` checked against the public shape.

Used: 7 spawns, 1 round, 0 not run. Cap none.
