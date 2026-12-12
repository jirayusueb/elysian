## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | What would make it 10                                                  |
| ---------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| WL-coupling      | 7          | (1) A flat string-key namespace that the host and every vendor module share, for both needs and provides. (2) A single package copy: the `#providers` brand fails at runtime and at type level (`Property '#providers' in type 'Registry2' refers to a different member`). (3) Lib `esnext` plus `dom` or `@types/node`. (4) Error sentences in English only, checked by tsc only. (5) `process.on` and `process.exit` are kept in `/main`, which is good. (6) `console.error` is the default `onError`. (7) `engines.node >=24` covers the whole package, but only `main.ts` uses `Promise.try`, `Promise.withResolvers` and `AbortSignal.any` (`guess`: the core would run on older Node). | A documented way out of the shared namespace (WL-1).                   |
| WL-surface       | 9          | 4 runtime exports (`Registry`, `ContainerError`, `run`, `runMain`), 6 registry methods and 10 exported types. The published d.ts hides the constructor (`dist/index.d.ts:112-113`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Drop `ServeCleanup`'s disposable branch (WL-3).                        |
| WL-consistency   | 7          | For a diamond `include`, the type error says "include a shared module once" but the runtime error says "prefix it, or override() it in tests". `include(undefined)` says "another copy of @elysian/di". `run` has its own ownership rule for what `serve` returns, separate from the container's.                                                                                                                                                                                                                                                                                                                                                                                            | WL-3, WL-4, WL-5                                                       |
| WL-contract      | 6          | A vendor class receives every earlier key: `JSON.stringify(deps)` gave `{"dbPassword":"hunter2",...}`. A `.value` disposable returned from `serve` is never disposed. A nested owned disposable is disposed twice. There is no `license`. `ContainerOf<async () => Registry>` is `never`.                                                                                                                                                                                                                                                                                                                                                                                                    | WL-2, WL-3, WL-8, WL-9                                                 |
| WL-extensibility | 4          | These need a fork or a rewrite: two vendor modules reading `logger` with different types, generic `withX(registry)` plugins, decorating a key, per-key start hooks, lazy or scoped providers, and composing two package copies.                                                                                                                                                                                                                                                                                                                                                                                                                                                              | WL-1 and WL-7 (docs), then rename-on-include only if users ask for it. |

## Findings

### WL-1, Major

**Scope:** README "Publishing a module", plus `include` in `container.ts` around lines 345-365.

**Finding:** The README tells vendors to read shared keys like `logger` and `db` as needs. That advice causes clashes: two vendor modules that read `logger` with different types cannot both be included, and there is no rename. The documented alias (`.factory("db", ({ primaryDb }) => primaryDb)`) only helps when the host's name differs from the module's. It does not help when two modules want the same name with different meanings. The only remedy is to re-implement the vendor's factory, which amounts to a fork.

**Evidence:** In the probe, `stripe` reads `{ logger: StripeLogger }` and `sentry` reads `{ logger: PinoLogger }`. The host fails with `TS2345 ... '"logger has the wrong type for this module"'`.

**Fix:** Change the documentation only, with no code: "Prefix the needs too (`stripeLogger`). The host aliases each one in one line: `.factory("stripeLogger", ({ logger }) => logger)`." The alias adds no second disposal (README "Feature modules"). Counter-argument: it adds one host line per need. Add `include(module, { rename })` only if users ask for it, because it costs type-level work.

### WL-2, Major

**Scope:** `buildKey` in `container.ts` (`Object.assign(Object.create(null), built)`); README "Lifetime".

**Finding:** A third-party class typed `{ logger: Console }` receives every key built before it, secrets included. The types accept this. The options-bag check only catches optional deps.

**Evidence:** `.value("dbPassword","hunter2").value("logger",console).class("vendor", VendorClient)` type-checks. `JSON.stringify(deps)` returned `{"dbPassword":"hunter2","logger":{}}`.

**Fix:** Change the documentation first: add the rule "a class you did not write: wrap it in `factory()` and pass only the keys it reads", next to the options-bag rule. Not recommended: `[BREAKING]` pass a deps view that does not enumerate. It breaks classes that spread `deps` (`guess`).

### WL-3, Major [BREAKING]

**Scope:** `main.ts` (`ServeCleanup`, the `leftToContainer` check and `runCleanup`); README "Running a process" step 4.

**Finding:** Whether a returned disposable gets disposed depends on identity: is it one of `Object.values(container)`? That rule is separate from the container's own ownership tracking, and it gets two cases wrong.

**Evidence:**

- `serve` returning a `.value` disposable key: nothing printed `disposed`, exit 0.
- Returning `c.http.s`, which the owned `http` key also disposes: `disposed nested` printed twice.

Node's `http.Server` rejects a second close (`guess`).

**Fix:** Make it `ServeCleanup = () => unknown`, always run it, and delete `leftToContainer`, `runCleanup` and the README paragraph. Callers write `return () => server.close()`.

### WL-4, Nit

**Scope:** `include` in `container.ts`, which calls `#add` for each provider.

**Finding:** A diamond include fails at runtime with the per-provider advice, which is wrong here. The types give the right advice.

**Evidence:** The runtime error is `"db" is already provided: prefix it, or override() it in tests`. The type error is `db is already provided: include a shared module once, or prefix the key`.

**Fix:** Check for clashing keys in `include` before the reduce, and throw the include sentence.

### WL-5, Nit

**Scope:** The `include` guard in `container.ts` (`typeof module !== "object" || ... !(#providers in module)`).

**Finding:** `undefined`, `null` and `{}` are all reported as "another copy". An `undefined` from a circular import in bundled or CommonJS code sends the user to look at dedupe.

**Evidence:** The probe printed `undefined -> this module comes from another copy of @elysian/di ...`, and the same for `null` and `{}`.

**Fix:** Say "another copy" only when `typeof module?.start === "function"`. Otherwise throw `include() takes a Registry, got ${typeof module}`.

### WL-7, Nit

**Scope:** README "Limits" and "Publishing a module"; `NewKey` and `IncludeError` in `container.ts`.

**Finding:** A plugin written as a function over a registry cannot work:

- With generic `N, P`, the error prints internal names: `parameter of type 'NewKey<"logger", N, P>'` and `OrElse<IncludeError<N, P, ...>>`.
- Because of `in out` variance, "a registry that provides at least `logger`" cannot be typed: TS2345, `Property 'x' is missing`.

The shape that does work, a module factory `(opts) => Registry`, compiled in the probe but is not shown in "Publishing a module".

**Fix:** Change the documentation only. Add the `stripeModule({ apiKey })` example to "Publishing a module" and state that it is the plugin shape.

### WL-8, Major

**Scope:** `packages/di/package.json` and the repo root.

**Finding:** There is no `license`, `description` or `repository` field, and no LICENSE file in the package or the repo root. Another team cannot legally redistribute a package with no license.

**Evidence:** `grep '"license"'` matched nothing, and `ls` of the root shows no LICENSE.

**Fix:** Add the `license` field and a LICENSE file.

### WL-9, Nit

**Scope:** `ContainerOf` in `container.ts`.

**Finding:** `ContainerOf<typeof asyncCreate>` resolves to `never`. Using it gives `Property 'a' does not exist on type 'never'`.

**Fix:** Write `infer B ? ContainerOf<Awaited<B>>`, and replace the final `never` with a sentence.

### WL-10, Nit

**Scope:** README "Lifetime": "cannot ... change what others see".

**Finding:** The copy of deps is shallow. `d.cfg.port = 99` in one factory showed up in the container as `cfg.port === 99`.

**Fix:** Reword to "cannot add, replace or delete keys others see".

## Top 3 improvements

1. WL-1: prefix the needs too and alias in the host. It is a documentation change and removes the main reason to fork.
2. WL-3 `[BREAKING]`: `serve` returns only a cleanup function. That removes the identity rule, a leak and a double dispose.
3. WL-2 and WL-8: add the "wrap third-party classes in `factory()`" rule and add a license.

## Keep

- The structural `Startable`. `run` stopped a registry from a second package copy that was aborted during start with exit 0 and no `onError`, because `isAbort` matches by name.
- The sentence-style type errors for nested, declared and union needs, clashing reads, `Map`, `URL`, positional constructors and options bags. All of these fired correctly in the probes.
- Start is all-or-nothing:
  - An abort during start ran `defer` and skipped later keys, with the error `aborted "slow": bye`.
  - When a build failed and its rollback also failed, the error was `buildFailed` with `disposeErrors:["x"]`.
- On dispose failure, every disposer runs, newest first: `disposeFailed "z"` with `["y","x"]`. A thrown non-Error stays in `cause` and not in the message.
- `runMain` on Node 26 behaved correctly in every case:

  | Case                  | Exit code                        |
  | --------------------- | -------------------------------- |
  | Normal stop           | 0                                |
  | Dispose failure       | 1                                |
  | `serve` throws        | 1                                |
  | `stop(error)`         | 1                                |
  | `stopTimeout` reached | 1, with a `TimeoutError` message |
  | Second signal         | 1                                |

- `override` keeps the key's position in the build order and never disposes the fake.
- The container: frozen, null prototype, a non-enumerable dispose that is idempotent and returns the same promise every time, and thenables handled correctly.
- The `/main` split and `sideEffects: false`.

I did not check type cost, Deno, older Node versions (the core engines claim is a `guess`), or bundler tree shaking. Scratch was in `/tmp/di-review11-WL/` and is deleted.
