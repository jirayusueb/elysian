## Scorecard

Scores are for the current design. The "proposal" column is my guess for the design after ALT-1 and ALT-2 land.

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                 | What would make it 10                                                                             | Proposal (guess) |
| -------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------- |
| DX             | 7          | Type errors are written as sentences (`provide db before this module`). But every module must restate its needs by hand and keep them exact, because the parameters are `in out` (`container.ts#L96-99`). `auth/module.ts#L16-21` and `todos/module.ts#L13-18` hold the same 4-key block. | The library works out the needs from what each provider reads, and a module can start on its own. | 8.5              |
| HX             | 7          | 301-line README. A newcomer has to learn module/host, owned/borrowed and 3 kinds of signals.                                                                                                                                                                                              | One kind of registry, with no module/host split.                                                  | 8                |
| Naming         | 7          | `Registry`/`value`/`class`/`factory`/`include` are clear. But `Registry.module()` and `new Registry()` build the same type (`README.md#L66`; `core.ts` uses `new Registry()` as a module). `@elysian/di/main` exports 6 run types.                                                        | One constructor.                                                                                  | 8                |
| Readability    | 7          | `container.ts` is 289 code lines. About 40 of them are type-level error machinery (`#L37-83`), and `start` is guarded twice (`#L172-183`).                                                                                                                                                | Fewer guards.                                                                                     | 7.5              |
| White label    | 8          | No framework coupling, `sideEffects:false`, process code kept on its own subpath. No false compromise detected.                                                                                                                                                                           | Nothing needed.                                                                                   | 8                |
| Interface      | 7          | A module cannot start without a host (`#L177-182`). Factories inside a module read needs without annotations (`#L139`), which is good.                                                                                                                                                    | `start({ needs })` lets a module be tested alone.                                                 | 8.5              |
| Clarity        | 7          | The diamond rule (`README.md#L68`) and the alias rule (`#L87`) are workarounds for hand-declared needs.                                                                                                                                                                                   | Rules that disappear because the design removes the problem.                                      | 8                |
| Low complexity | 6          | Type machinery: `OrElse`/`SingleKey`/`NewKey`/`Missing`/`Mismatched`/`NeedsError`/`IncludeError`, plus the `this` and options start guards. `RunSource` overload.                                                                                                                         | Fewer concepts.                                                                                   | 7                |
| Tree shaking   | 8          | Baseline: `Registry` alone is 1360 B gzip. Builder methods cannot be shaken out, but the cost is bounded. No false compromise detected.                                                                                                                                                   | Nothing worth the DX cost.                                                                        | 8                |

## Findings

### ALT-1, Major

- **Scope:** module boundary, `Registry.module<N>()`, and the consumer's feature modules.
- **Finding (false compromise):** the design assumes the module boundary can only be type-checked if the author writes the needs by hand and keeps them exact. The rule is stated in the code: "`in out`: a module annotated with fewer or looser needs than its providers read is an error" (`packages/di/src/container.ts#L96-99`). This makes authors repeat information the constructors already declare:
  - `auth/module.ts#L16-21` and `todos/module.ts#L13-18` contain the same `{ readonly db: Database; readonly clock: Clock; readonly ids: IdGenerator; readonly eventPublisher: EventPublisher }`.
  - Each file also imports 4 types it uses only for that block.
  - The diamond rule exists because of it: "Two feature modules must not both include one shared module … Declare the shared keys as needs" (`README.md#L68`).
- **Proposed resolution (Inversion):** the library infers the needs instead of asking for them.
  - A key a provider reads that is not provided yet becomes a need: `N & Unmet<P, D>`.
  - `include` adds the module's unmet needs to the host's needs.
  - Providing a key that has already been read earlier becomes an error: `"x is read before it is provided: move it up"`. Order stays checked.
  - `Registry.module` and the "a module cannot start" guard are deleted. There is one `new Registry()`. `[BREAKING]`
- **Prototype:** `/tmp/di-review6-RadicalAlternatives6/registry.ts` (≈80 lines) and `cases.ts`. `tsc` passes, and every `@ts-expect-error` in `cases.ts` fires (missing need, wrong need type, read-before-provide, duplicate, positional class, wrong class dep type). A runtime smoke run with bun works.
- **Real consumer:** I copied the consumer to `/tmp/…/consumer` and changed the three modules to `new Registry()`. It type-checks clean. Two negative checks fail as they should:
  - Removing `.value("config", …)` is rejected at `runMain`.
  - Including `authModule` before `dbModule` gives `"db is read before it is provided: include this module earlier"`.
- **Type-check cost:**
  - 60-key chain with no needs: 28015 instantiations, against 28148 for the current design.
  - 100 needs plus 100 keys: 183617 instantiations, 0.092 s.
  - Trap I hit and fixed: storing needs as nested `Flat<Flat<N & U>>` hits TS2589 (instantiation too deep) at about 50 keys. The needs must build up as a plain intersection (`N & U`) and be flattened only at `start`/`ContainerOf`.
- **Secondary liabilities:**
  1. The contract is no longer written at the top of the module. A reviewer has to hover over it, or the library should export a `NeedsOf<R>` type.
  2. A typo in a deps property name (`dbb`) quietly becomes a need. It shows up only at `include` or `start`, not on the provider's line.
  3. A factory without a parameter annotation sees only keys already provided. `dbModule` needed `(deps: { config: AppConfig; schema: readonly string[] }, context)`.
  4. Error messages show `Flat<Unmet<Entry<…>>>` instead of a plain `{ config: AppConfig }`. This needs a display pass that evaluates the type before it ships.

### ALT-2, Major

- **Scope:** `start` and testing a module in isolation.
- **Finding (false compromise):** a module cannot start (`container.ts#L172-183`, `"a module cannot start: include() it in a Registry"`). To test one feature you must build a host. Inputs that only exist at runtime need a closure, as in `createRegistry = (config) => new Registry().value("config", config)…` in the consumer's `bootstrap/container.ts`.
- **Proposed resolution (Segmentation):** add `start({ needs, signal })`.
  - `needs` is required exactly when `N` is not empty. The values are borrowed, like `.value`.
  - Example: `todosModule.start({ needs: { db, clock, ids, eventPublisher } })`.
  - Both guards on `start` are deleted. `[BREAKING]`
  - The prototype covers this; `cases.ts` lines 20-57 exercise it.
- **A hole the prototype exposed:** `Startable.start` is declared as a method, and method parameters are checked bivariantly. Because of that, a registry that still has unmet needs was accepted by `runMain`, and the run would start with `config` undefined. The fix is to declare `Startable.start` as a function-typed property (`main.ts#L4-6`). I verified it in `/tmp/…/main.ts`: the missing `config` is then rejected.
- **Secondary liabilities:**
  1. Needs are checked only by types. Plain JavaScript callers who leave a need out get `undefined` deps, because at runtime the registry does not know which keys are needs.
  2. The options object now carries two different things: the signal and the needs.

### ALT-3, Nit

- **Scope:** `RunSource` in `@elysian/di/main`.
- **Finding:** for a provider to stop the run, the whole registry has to be wrapped in a closure: `(stop) => startable` (`main.ts#L9-11`). `runMain` then wraps that closure again (`#L135-141`).
- **Option (Inversion):** after ALT-2, `stop` could be an ordinary need that `run` supplies through `needs`.
- **Secondary liabilities:** `run` cannot tell at runtime whether a registry needs `stop`. Passing it every time would add a `stop` key to every container. I recommend keeping the closure form; I did not prototype this.

### ALT-4, Nit

- **Scope:** including the same shared module from two modules (`README.md#L68`).
- **Finding:** ALT-1 removes the reason for this rule. Feature modules simply read `db` and never include the shared module, so the workaround needs no extra code.
- **Rejected option (Self-service):** skip a provider that is already present by identity.
- **Secondary liabilities:** at the type level, two different providers with the same type would pass the check and then fail at runtime with `duplicateKey`. Do not add it.

## Top 3 improvements

1. **ALT-1:** infer the needs and delete `Registry.module`. Prototype is type-checked against the real consumer. About 24 consumer lines go away (my estimate), and the diamond and alias workarounds become mostly unnecessary.
2. **ALT-2:** add `start({ needs })` so a module starts alone with its needs as values. Ship it together with the `Startable` change from a method to a function-typed property, because without that change `runMain` accepts a registry with unmet needs.
3. **Before landing ALT-1:** give needs a plain display type in error messages, so they read `{ config: AppConfig }` instead of `Flat<Unmet<…>>`. Keep the needs as an intersection, not nested `Flat`, to avoid TS2589.

## Keep

- Keys checked in registration order, the immutable builder, and errors written as sentences.
- Owned vs borrowed values with `own`/`defer`, and all-or-nothing rollback on a failed start.
- Copying the provider map at each step (the `shortcut`, `#L101`) is a real cost limit, but not a trade-off worth fixing: the number of keys is already bounded by what tsc can check.
- The process runner on the `/main` subpath, and `sideEffects:false`.

I didn't check the runtime of the copied consumer (only its types), how ALT-2's needs interact with rollback and disposal, or the cost of the display-type pass. The prototype's `start` is a stub with no disposal. The main risk is that unannotated module factories have to gain deps annotations.
