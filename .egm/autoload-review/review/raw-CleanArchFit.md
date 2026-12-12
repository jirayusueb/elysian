# CA review: packages/autoload

Short answer: today's API cannot mount the clean-architecture controllers. A `(deps) => Elysia` factory gets the route group instead of its deps, and its routes vanish with no error. The only working setup needs a wrapper file per controller and a global container, and that setup mixes up containers. A small `discover()` export fixes the mounting: 71/71 tests pass and `createApp` stays synchronous. It still takes 15 to 23 changed lines, so it misses the 10-line target, because Eden types have to name each controller.

## Scorecard

| Axis                                     | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                           | What would make it 10                                                                                                                     |
| ---------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| CA-fit: lines changed (today's API)      | 1          | **35 lines**: 12 added and 11 removed in app.ts, main.ts, eden.test.ts and flow.test.ts, plus 3 new files of 12 lines (`bootstrap/current.ts`, `routes/(auth).ts`, `routes/(todos).ts`). Mounting the controllers directly gives 0 routes (CA-1).                                                                   | `discover()`. The prototype needs 23 lines in app.ts only with Eden types kept, or 15 without them.                                       |
| CA-fit: conventions broken (today's API) | 2          | **5 broken:** one wrapper per controller; `createApp` reads a module global; `createApp` becomes async (3 callers change); test overrides leak between containers (race probe got `[1,1]`, expected `[1,0]`); Eden types lost (17 tsc errors). Kept: DI-free controllers, feature folders, controller-owned prefix. | The prototype breaks 0. It still lists each controller's type in one tuple, which can drift.                                              |
| Types: Eden kept with no setup           | 2          | No. `autoload()` returns plain `Elysia` (`src/index.ts#L99,L165`). eden.test.ts gives 17 tsc errors (`Property 'auth' does not exist`).                                                                                                                                                                             | Can't be done without naming controllers somewhere, because TypeScript can't glob files. The typed tuple in the prototype gives 0 errors. |
| DX: errors that name the fix             | 3          | A deps factory is accepted silently: 0 routes, every request 404. Relative `dir` under `bun test` fails with `tests/e2e/bootstrap/routes is not a directory`, with no hint. Default pattern on feature folders fails with `Cannot use test outside of the test runner`.                                             | Fixes for CA-1, CA-4 and CA-7. The CA-1 guard is prototyped.                                                                              |
| Correctness (CA's inputs)                | 3          | 3 bugs reproduced: CA-1, CA-4, CA-7.                                                                                                                                                                                                                                                                                | 0                                                                                                                                         |

## Findings

### CA-1, Blocker: a deps factory is called with the route group and its routes are dropped silently

- **Scope:** `packages/autoload/src/index.ts#L183-L190` (`value.length > 0`), `#L150-L154`
- **Finding:** Any export with 1 or more parameters is called as `(app) => app`. A clean-architecture controller `({ deps }) => new Elysia(...)` receives the Elysia group as its "deps", so every dependency is `undefined`. It returns a new Elysia instance that `group()` throws away. The result is 0 routes, every request 404s, and nothing is reported at startup. `requireUser(undefined)` does not throw at build time either.
- **Evidence:** `/tmp/autoload-review-CA/arity/r/thing-controller.ts` with `probe-arity.ts` printed `factory got: Elysia greet = undefined`, then `routes: []`, `/thing 404`. The real example (`probe-naive.ts`, absolute `dir`) printed `routes: []`, `POST /auth/register -> 404`.
- **Fix:** An `(app) => app` mount must return the same group. Elysia's chain returns `this`: a probe showed `get`, `use` and `group` all return the same instance. If the mount returns anything else, throw. This is prototyped in `/tmp/autoload-review-CA/autoload/src/index.ts`, and the arity probe now throws `autoload: thing-controller.ts export takes a parameter, so it receives the route group and must return it. Call a factory that needs dependencies yourself, with discover().` Autoload's own tests still pass, 11/11.

```ts
? (app) => {
    if ((value as Mount)(app) !== app) throw new Error(`autoload: ${file} export takes a parameter, so it receives the route group and must return it. Call a factory that needs dependencies yourself, with discover().`);
    return app;
  }
```

### CA-2, Blocker: no way to mount per container, so DI needs a global, which mixes up containers

- **Scope:** `packages/autoload/src/index.ts#L99-L166`
- **Finding:** `autoload()` both imports and mounts. A file can't receive the container that `createApp(c)` gets. The only workaround is a wrapper per controller that reads a container stored in a module-level variable: `export default (app) => app.use(current().inject(todosController))`. `createApp` then sets that variable and awaits `autoload`. When two apps are built at the same time, both get the last container. Tests override the registry per container, and those overrides then leak between apps.
- **Evidence:** `/tmp/autoload-review-CA/ca-today` passes 71/71 at runtime. `race.test.ts` builds two apps with `Promise.all` using different `currentUser` overrides. It expected `[1, 0]` and received `[1, 1]`: app 1 was wired to container 2.
- **Fix:** Add an export that separates importing from mounting (see the API sketch). `autoload()` becomes a thin layer over it, with no change for existing callers. The patch is 42 lines added and 18 removed in `/tmp/autoload-review-CA/autoload-discover.patch`, and autoload's own tests pass 11/11. The same race test passes in `ca-proto`: 72 pass, 0 fail.

### CA-3, Major: the file path is put in front of the controller's own prefix, with no way to turn it off

- **Scope:** `packages/autoload/src/index.ts#L149-L154`, `#L172-L181`
- **Finding:** `features/things/presentation/http/thing-controller.ts`, which declares `prefix: "/thing"`, is served at `/things/presentation/http/thing-controller/thing/`. Today the only way around this is to move files into `(name).ts` wrappers, which breaks the feature-folder layout.
- **Evidence:** `probe-url.ts` printed `routes: [ "GET /things/presentation/http/thing-controller/thing/" ]` and `/thing -> 404`.
- **Fix:** `discover()` returns `url` as data and leaves mounting to the host, so the controller keeps its prefix. No new option is needed.

### CA-4, Major: a relative `dir` resolves from `Bun.main`, which is the test file under `bun test`

- **Scope:** `packages/autoload/src/index.ts#L168-L170`; README `#L86`
- **Finding:** `Bun.main` is the running test file and changes from one file to the next. A relative `dir` in `src/bootstrap/app.ts` works under `bun src/main.ts` but breaks for every e2e test, because `tests/e2e/eden.test.ts` is the entry. Bundling breaks it too (README `#L176-L177`). Today's only fix is `` `${import.meta.dir}/…` ``.
- **Evidence:** A probe test printed `Bun.main = …/tests/probe/main-a.test.ts`, then `…/src/main-b.test.ts`. In `ca-today` with `dir: "./bootstrap/routes"`, `bun src/main.ts` printed `listening on :55263`, but `bun test tests/e2e/eden.test.ts` failed with `autoload: …/tests/e2e/bootstrap/routes is not a directory`.
- **Fix:** [BREAKING] Make `dir` required and absolute, or a `URL`. Throw on a relative path with a message that names `import.meta.dir`. Delete `fromEntry` and `Bun.main`; `types.output` gets the same rule.

```ts
dir: string | URL; // absolute: `${import.meta.dir}/routes` or new URL("./routes", import.meta.url)
```

### CA-5, Major: `await autoload()` makes `createApp` async and changes 3 callers

- **Scope:** `packages/autoload/src/index.ts#L99`
- **Finding:** Mounting inside `createApp(c)` forces it to be async. That changes `type App` to `Awaited<…>` and edits `src/main.ts` (2 lines), `eden.test.ts` and `flow.test.ts`. Elysia's own `.use(promise)` does not help: `app.handle` returns 404 until `await app.modules`.
- **Evidence:** The `ca-today` diff touches 4 existing files. `probe-promise.ts` printed `immediate /late: 404` and `after await app.modules /late: 200`.
- **Fix:** With `discover()`, the import runs once as a top-level `await` in `app.ts`, and `createApp(c)` stays synchronous. Callers don't change; the `ca-proto` diff touches only app.ts.

### CA-6, Major: Eden types can't come from runtime discovery

- **Scope:** `packages/autoload/src/index.ts#L99,L165`
- **Finding:** Once controllers are found at runtime, `type App` has no routes. The `types` codegen option writes a generated file, which the owner has ruled out. [INFERENCE] It would also inherit the file-path URLs from CA-3. The smallest typed option is a type-only tuple in the host. That costs 2 lines per controller, and nothing catches a tuple that falls out of sync with the files on disk.
- **Evidence:** In the untyped prototype, `tsc --noEmit` gives 17 errors in eden.test.ts. The typed tuple version gives 0 errors, 71/71 pass. Intersecting `ReturnType`s collapses `Treaty.Instance` to `never` (18 errors).
- **Fix:** Document the typed tuple pattern in the README, and state the trade-off plainly. For an app with few controllers, writing `.use(c.inject(x))` by hand is shorter and fully typed. Autoload removes 2 lines per controller and costs that type safety.

### CA-7, Major: the default pattern imports test files that sit next to the code and crashes

- **Scope:** `packages/autoload/src/index.ts#L97`
- **Finding:** `**/*.{ts,…}` matches `features/**/*.test.ts` (this example has 4 such files). Importing them outside `bun test` throws.
- **Evidence:** `probe-default-pattern.ts` threw `Cannot use test outside of the test runner. Run "bun test" to run tests.`
- **Fix:** Exclude `**/*.{test,spec}.*` by default, and let `ignore` add more globs.

### CA-8, Nit: named exports need a function; there's no simple way to say "the only export"

- **Scope:** `packages/autoload/src/index.ts#L132`
- **Finding:** The example exports named controllers (`todosController`), so it must write `import: (m) => Object.keys(m)[0]!`. That's 1 line and acceptable, but it relies on `Object.keys` order. It only works here because `TodosDeps` is a type and is erased.
- **Fix:** No API change needed. Show this one line in the README for named exports.

## Proposed API sketch

```ts
// index.ts: new export; autoload() becomes discover() + group mounting (existing callers unchanged)
export interface Discovered<T = unknown> {
  file: string;
  name: string;
  url: string;
  value: T;
}
export function discover<T = unknown>(
  options?: Omit<AutoloadOptions, "prefix" | "schema" | "types">,
): Promise<Discovered<T>[]>; // in route order: fewest params first, then by path
```

```ts
// examples/clean-architecture/src/bootstrap/app.ts (prototype, bun fmt clean)
type Deps = Parameters<Parameters<AppContainer["inject"]>[0]>[0];
const controllers = await discover<(deps: Deps) => AnyElysia>({
  dir: `${import.meta.dir}/../features`,
  pattern: "*/presentation/http/*-controller.ts",
  import: (m) => Object.keys(m)[0]!,
});
export const createApp = (c: AppContainer) =>
  new Elysia()
    /* onRequest, onError unchanged */
    .use(
      controllers.map(({ value }) => c.inject(value)) as [
        ReturnType<typeof authController>, // type-only list: Eden needs it
        ReturnType<typeof todosController>,
      ],
    );
```

### Prototype results

| Variant                                 | Lines changed                         | `bun test`                                  | `tsc` errors | Conventions broken      |
| --------------------------------------- | ------------------------------------- | ------------------------------------------- | ------------ | ----------------------- |
| Today: wrapper files + global container | 35 (6 files, 3 new)                   | 71 pass, 0 fail; race test 0 pass, 1 fail   | 17           | 5                       |
| `discover()`, typed tuple               | 23 (18 added, 5 removed, app.ts only) | 71 pass, 0 fail; 72 pass with the race test | 0            | 0 (the tuple can drift) |
| `discover()`, no Eden types             | 15 (10 added, 5 removed)              | 71 pass, 0 fail                             | 17           | 1 (Eden)                |
| Patched autoload's own tests            | n/a                                   | 11 pass, 0 fail                             | n/a          | n/a                     |

Why the 10-line target is missed: the untyped variant still spends 5 lines on the `discover` options and 1 on `Deps`. The typed variant adds 2 lines per controller, the minimum for Eden types without codegen.

## Probes

All under `/tmp/autoload-review-CA/`. Copies made with `rsync -a --exclude node_modules …/examples/clean-architecture/` and a symlinked `node_modules`. The tsconfig uses absolute `extends`/`typeRoots` and points `paths` `@elysian/autoload` at the source being tested. Elysia is the same instance in both packages: `autoload plugin instanceof host Elysia: true`.

- `ca/` and `ca-today/`: wrapper and global-container adoption, `race.test.ts`, relative `dir` test. Commands: `bun test`, `…/node_modules/.bin/tsc --noEmit -p tsconfig.json`.
- `probe-naive.ts`: relative and absolute `dir`, gave 0 routes. `arity/`: deps factory probe. `url/`: URL prefix probe. `probe-promise.ts` (deleted after the run): `.use(Promise)` behaviour. `probe-default-pattern.ts` (deleted after the run).
- `autoload/`: patched `src/index.ts` (`discover` plus the CA-1 guard), `autoload-discover.patch`, `bun test` 11/11.
- `ca-proto/`: the prototype example (typed tuple version), `app.typed.ts` and `app.untyped.ts`, `bun test` and `tsc`.
- The `bun src/main.ts` I started was killed by its own PID. `ps` afterwards showed no leftover server.

I didn't check the white-label strings (`autoload:` error prefix, plugin name), bundle size, or startup time. The `discover` refactor's effect on the 400-route startup benchmark wasn't measured.
