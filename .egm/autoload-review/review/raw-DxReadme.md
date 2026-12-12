# DX review: packages/autoload

## Scorecard

| Axis                                            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | What would make it 10                                                    |
| ----------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| DX: steps from install to the first typed route | 3          | **3 steps** to get a static route with a typed handler: `bun add`, `app.ts`, `routes/index.ts`. **7 steps** to get an Eden-typed client: add `types`, run the app once so it writes the file, install Eden (the README gives the wrong package name), make sure the generated file is in tsconfig `include`, write `treaty<Routes>`. The README's own dynamic route `[id]` fails type-check (DX-2). `treaty<ElysiaApp>` has no autoloaded routes: `TS2339: Property 'ctx' does not exist` (probe `typed/`) | 2 steps, and Eden types work without a codegen run                       |
| DX: error messages that name the fix            | 2          | 0 of 6 messages name the fix. 3 of 6 give a partial hint. 3 of 6 are silent or come from Bun. Another 4 traps are silent too (table below)                                                                                                                                                                                                                                                                                                                                                                 | Every throw names the file, what was found and the fix. Collisions throw |
| README accuracy                                 | 4          | 2 statements are wrong (Eden package name, the `[id]` example). The `ElysiaApp` type does not match runtime. The README says nothing about `bun test`, default `ignore`, tsconfig `include`, stale types, async factories, or using autoload twice                                                                                                                                                                                                                                                         | Every snippet type-checks, and there is a "Testing" section              |
| CA-fit (README)                                 | 0          | There is no section on controllers or DI, and no way to pass deps (`toMount` src/index.ts#L183-192). A CA-style controller exported as the default gives a **silent 404** (mistake 7)                                                                                                                                                                                                                                                                                                                      | A section like the one proposed below, backed by an API that accepts it  |

## Mistake table (probe `/tmp/autoload-review-DX/mistakes/`)

| #   | Mistake                                                                                              | Actual result (verbatim)                                                                | Names the fix?                                                                       |
| --- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | Wrong `dir` (`"./route"`)                                                                            | `error: autoload: /private/tmp/autoload-review-DX/mistakes/m1/route is not a directory` | Partial. It shows the path but does not say it resolves from `Bun.main`              |
| 1b  | `app.ts` in `src/bootstrap/` next to `routes/`, entry is `src/main.ts`                               | `autoload: …/m1b/src/routes is not a directory`                                         | No. The user's `routes/` folder does exist                                           |
| 1c  | README app run under `bun test` from `tests/`                                                        | `autoload: /private/tmp/autoload-review-DX/eden/tests/routes is not a directory`        | No                                                                                   |
| 2   | No default export (`export const users`)                                                             | `autoload: index.ts does not export "default"`                                          | Partial. It does not list the exports the file has, or mention `import:` or `ignore` |
| 3   | `export default { get: … }`                                                                          | `autoload: index.ts export is neither an Elysia instance nor a function`                | Partial. It does not say what it got (`object`)                                      |
| 4   | `users.ts` and `users/index.ts`, both `GET`                                                          | No error. `GET /users 200 file users/index.ts` (last one wins)                          | **Silent**                                                                           |
| 4b  | `users/(a).ts` and `users/(b).ts`, both `GET ""`                                                     | No error. `GET /users 200 B (b).ts`                                                     | **Silent**                                                                           |
| 5   | `routes/types.ts` holds only `export type User`                                                      | `autoload: types.ts does not export "default"`                                          | No. It does not suggest `ignore` or moving the file                                  |
| 5b  | `routes/users.test.ts` next to the route (default `ignore` is none)                                  | `error: Cannot use test outside of the test runner. Run "bun test" to run tests.`       | No. The message comes from Bun and does not mention autoload                         |
| 6   | Route file imports `app` at runtime: `import { app } from "../app"; export default () => app.get(…)` | `ReferenceError: Cannot access 'app' before initialization.`                            | No. It comes from Bun                                                                |
| 7   | CA controller exported as default: `({ greet }) => new Elysia({prefix:"/auth"}).get("/login",…)`     | No error. `GET /auth/login 404`, `GET / 404`                                            | **Silent**                                                                           |
| 8   | `export default async () => new Elysia()…`                                                           | `GET / 404` without `await app.modules`, 200 with it                                    | **Silent**                                                                           |
| 9   | `.use(await autoload()).use(await autoload({ import: "admin" }))` on the same dir                    | `/admin 404`: Elysia drops the second plugin as a duplicate                             | **Silent**                                                                           |

## Findings

### DX-1, Blocker

- Scope: src/index.ts#L99-L105, L168-L170; README.md#L86
- Finding: `dir` and `types.output` resolve from `Bun.main`. So the same `app.ts` finds its routes when started by `main.ts` and fails when a test imports it. Clean-architecture's `tests/e2e/*.test.ts` call `createApp`, so this is the CA case exactly. With an absolute `dir`, `types` still writes into the test folder. That creates a second global `Routes` and breaks type-check: `routes.ts(7,15) / tests/routes.ts(7,15): error TS2300: Duplicate identifier 'Routes'.` `bun -e` gives `Bun.main = …/[eval]`. `bun --watch` is fine.
- Evidence: probe `eden/tests/app.test.ts` (error 1c). The duplicate came from running tsc in `eden/`.
- Fix: resolve relative paths from the file that calls `autoload`, still with zero setup. A stack-frame probe returns the caller file in all three modes: under `bun test` (`…/sub/app2.ts` while `Bun.main` is `…/tests/a.test.ts`), under `bun run`, and under `bun build`, where it returns the bundle, so bundling behaves as it does today. Also accept `URL`. Wording in the error: `routes folder not found: <abs> ("./routes" resolved from <callerFile>). Pass an absolute dir, e.g. \`${import.meta.dir}/routes\``. [BREAKING] in how paths resolve.

```ts
const holder: { stack?: string } = {};
Error.captureStackTrace(holder, autoload); // frame 0 = caller of autoload
const base =
  holder.stack?.split("\n")[1]?.match(/\(?(\/[^()]*?):\d+:\d+\)?$/)?.[1] ??
  Bun.main;
```

### DX-2, Blocker

- Scope: README.md#L24, L34-L37, L54; src/index.ts#L186-L187
- Finding: the README types the group as `ElysiaApp = typeof app`, the root app after `.listen`. At runtime the function receives a new group instance (`group app: Elysia prefix= undefined server= undefined`). That type has no `:id` param, so the README's own rule "`app.get("")` in `routes/posts/[id].ts`" fails to compile: `routes/posts/[id].ts(2,78): error TS2339: Property 'id' does not exist on type '{}'.` Eden then types the data as `{ id: any }`. The type also claims that `app.server` exists and that decorators added later exist; decorators happen to exist at runtime because singletons are merged. The package's own fixtures type the group as `Elysia` (test/routes/index.ts), not `ElysiaApp`. On Elysia 2, the version that compiles puts the hook before the handler: `app.get("", { params: t.Object({ id: t.String() }) }, ({ params }) => …)`. The Elysia 1 order fails with `TS7031`.
- Evidence: probes `eden/` and `eden/params.ts`.
- Fix: in the README, type the group as `Elysia` and add a `[id]` example that declares `params` in Elysia 2 order. Drop `export type ElysiaApp` from "Register the plugin". The circular type import will then not appear in step 1.

### DX-3, Blocker (CA)

- Scope: src/index.ts#L183-L192
- Finding: any one-argument function is treated as `(group) => group`, and its return value is discarded. Clean-architecture controllers are `({ deps }) => new Elysia({ prefix })`. Exported as the default, they are called with the group as their "deps", and all their routes disappear without an error (mistake 7: both 404). `value.length` is also wrong for `(a = x) =>` and `(...a) =>`, which both have length 0. An async zero-argument factory gets dropped the same way (mistake 8).
- Evidence: mistakes 7 and 8.
- Fix: autoload already awaits imports, so also `await` the factory result. Throw if a one-argument function's return value is not the group it received: `autoload: auth.ts default export returned a new Elysia instance; return the group you were given, or export () => new Elysia()`.

### DX-4, Major

- Scope: src/index.ts#L140-L156
- Finding: two files with the same method and URL load without an error; the one that sorts later wins (mistakes 4 and 4b). The README invites `(get).ts` and `(post).ts` splits, so a copy-paste of `(get).ts` that keeps `.get` is an easy mistake.
- Evidence: mistakes 4 and 4b.
- Fix: after each `group.group`, compare `plugin.routes` with a `Map<"METHOD path", file>` and throw `autoload: GET /users is defined by users.ts and users/index.ts`.

### DX-5, Major

- Scope: src/index.ts#L124-L128
- Finding: `seed` covers `dir, prefix, pattern, ignore` but not `import`, `schema`, `skipImportErrors` or `types`. Elysia therefore treats a second `autoload` on the same dir with a different `import` or `schema` as a duplicate and drops it without an error (mistake 9). A real case: mounting the same folder twice, with and without an admin guard. The README never mentions plugin dedupe.
- Evidence: mistake 9 (`/admin 404`).
- Fix: drop `name` and `seed`. Elysia does not need to dedupe a plugin that `autoload()` builds fresh on every call.

### DX-6, Major

- Scope: README.md#L139-L146, L130-L138
- Finding: the client snippet imports `@elysiajs/eden` and fails with `TS2307: Cannot find module '@elysiajs/eden'`. On npm its `latest` is `1.4.9`, which targets Elysia 1. The Elysia 2 client is `@elysia/eden` (`rc: 2.0.0-rc.2`), which clean-architecture uses. The section also leaves out three things. The global `Routes` only exists if tsconfig `include` covers the generated file. Types go stale until the next app start. Every start, including production and `bun test`, rewrites the file. Under `--compile`, `output` resolves into `$bunfs`, the same as `dir` [INFERENCE from src/index.ts#L214].
- Evidence: `curl registry.npmjs.org/@elysiajs/eden` → `latest 1.4.9`. tsc output in `eden/`.
- Fix: change the import to `@elysia/eden` and add `bun add -d @elysia/eden`. Add one line on each of the three gaps above. Also state plainly that without `types`, `typeof app` has no autoloaded routes, so the client has none either.

### DX-7, Major

- Scope: src/index.ts#L97, L111-L114, L145-L148; README.md#L89
- Finding: by default every `.ts` file in `dir` is a route, and the README's own `ignore` example (`**/*.test.ts`) is not the default. A co-located test crashes startup with Bun's error (5b). A types-only file or a helper fails with a message that does not mention `ignore` (5).
- Fix: default `ignore` to `["**/*.{test,spec}.*", "**/_*", "**/*.d.ts"]`, and document the `_` prefix as the place for helpers. Change the missing-export message to: `autoload: posts/[id].ts has no "default" export (found: users). Add \`export default\`, set import: "users", or ignore the file.` [BREAKING] in defaults.

### DX-8, Nit

- Scope: README.md#L96; src/index.ts#L189-L191
- Fix: in the error, say what was exported: `…export is object; expected Elysia, () => Elysia, or (group) => group`. In the README, add a "Do not import `app.ts` at runtime from a route file" note with the error text from mistake 6.

## README paraphrase (5 lines)

1. `await autoload()` imports every file in a folder at startup and mounts each one under a URL built from its path: `[x]` becomes `:x`, `[...]` becomes `*`, and `(x)` is dropped.
2. A file default-exports an Elysia instance, a zero-argument factory, or a one-argument function that gets "the group".
3. Options set the folder (relative to `Bun.main`), prefix, glob, ignore list, export name, error tolerance and a hook for each file.
4. For Eden types, turn on `types`. Each start then writes a `.ts` file that declares a global `Routes`.
5. Bundles and binaries still read routes from disk. The README also gives timings and supported versions.

**Terms the README uses but does not define:**

- "the group": which instance it is, its prefix, whether it sees parent hooks and decorators, and whether its return value is used.
- `Bun.main`, and what it is under `bun test` or `bun -e`.
- "hook", and why the option for it is called `schema`.
- "Eden routes".
- "parameter count": it counts `[` across the whole path, including folder names.
- `failGlob`.
- "virtual file system", `$bunfs`.
- `ElysiaWithBaseUrl`.
- `-0` in the peer range.
- "route group" (in the opening line).

## Does the README serve clean-architecture?

No. The README assumes one routes folder where each file owns its URL, the root app is imported for its type, and Eden types come from codegen. Clean-architecture has the opposite pattern on every point:

- Controllers live in `features/*/presentation/http/`.
- Each controller sets its own prefix (`new Elysia({ prefix: "/todos" })`).
- Controllers are pure factories over deps, mounted with `c.inject(...)` (examples/clean-architecture/src/bootstrap/app.ts#L14-L15).
- Eden types come from `ReturnType<typeof createApp>` (tests/e2e/eden.test.ts#L23-L28).

Today a CA user gets one of two results. Exported as the default, a controller loses its routes silently (DX-3). A wrapper file needs a container at module level, which breaks `createApp(c)` purity and the test overrides. Because `autoload` returns `Promise<Elysia>`, `createApp` becomes async and `type App` loses every route (probe `typed/`: `Property 'ctx' does not exist`).

Proposed section, which needs the API sketch below:

````md
## Controllers with dependency injection

Keep controllers as pure factories `(deps) => new Elysia({ prefix })`. Point autoload at them and let it call each one:

```ts
export const createApp = async (c: AppContainer) =>
  new Elysia().onError(onError(c.get("logger"))).use(
    await autoload({
      dir: "../features", // resolved from this file
      pattern: "*/presentation/http/*-controller.ts",
      url: false, // the controller sets its own prefix
      mount: (controller) => c.inject(controller), // default: current behavior
    }),
  );
```

Trade-off: routes found at runtime are not in `typeof app`. If you need `treaty(app)` types without codegen, keep `.use(c.inject(x))` imports for those controllers.
````

## Proposed API sketch

The sketch adds two options and changes nothing else:

- `url?: false` mounts the export as-is, with no group and no file-based URL.
- `mount?: (exported, file) => AnyElysia | Promise<AnyElysia>` replaces the hard-coded `toMount`.

Together these let CA mount both controllers by changing only `app.ts` (about 8 lines) plus `await createApp(c)` in `main.ts` and the e2e helpers. The Eden typing gap remains (see the trade-off above).

## Probes

All probes are under `/tmp/autoload-review-DX/`. `node_modules` symlinks point to the clean-architecture `elysia` (same realpath as `packages/autoload/node_modules/elysia`: `…/.bun/elysia@2.0.0-rc.7+9fe332b1cc09a7fa`), `@elysia/eden`, `@types/bun`, and `@elysian/autoload` → `packages/autoload` (dist built 2026-12-12 13:22).

- `app/`: README run as written, `bun app.ts` → `/ hello /health ok /version 1.0.0`. `tsc --noEmit` passes.
- `typed/`: `bun run.ts` (context and decorators) and tsc (`treaty<ElysiaApp>` has no routes).
- `eden/`: `bun app.ts` (codegen), tsc (TS2307, TS2339 `id`, TS2300 duplicate `Routes`), `bun test tests/app.test.ts` (1c), `params.ts` (Elysia 2 param order).
- `mistakes/m1…m11`: `bun app.ts` (or `bun src/main.ts` for m1b) in each folder. Output is in the table.
- `caller/`: caller-file detection under `bun main.ts`, the `bun build` output, and `bun test`.
- `npm view` via `curl registry.npmjs.org/@elysiajs/eden` and `/@elysia/eden`.

All of these were `app.handle` probes plus one `.listen(0)` run that stopped itself. The only background process was `bun --watch`, started with `$!` and killed by that PID.

---

I did not check the `[id]-[slug]` and `@[...]` URL mappings, a Windows `toUrl` run, `--compile` with `types` on (DX-6 marks that part [INFERENCE]), or a full rewrite of clean-architecture onto autoload. The stack-frame fix in DX-1 relies on Bun's stack format.
