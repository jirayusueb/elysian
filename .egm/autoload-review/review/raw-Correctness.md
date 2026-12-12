# CO review: packages/autoload

Ran `bun test packages/autoload` as a baseline: 11 pass, 0 fail, 42 expect calls. I ran every probe below against `src/index.ts` through `app.handle`, with no server. In the probe workspace, the `elysia` that route files import and the one `autoload` imports both resolve to `node_modules/.bun/elysia@2.0.0-rc.7+9fe332b1cc09a7fa/.../dist/index.mjs`, and the instance export worked (`GET /a → 200 inst`).

## Scorecard

| Axis        | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                    | What would make it 10                                                                                                 |
| ----------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Correctness | 3          | 11 bugs reproduced on edge input. Two block clean-architecture: a CA-shaped controller registers **0 routes and raises no error** (CO-1), and the default `dir` points at the test file under `bun test` (CO-2). Two files on the same URL fail silently, and so does a second plugin that Elysia dedupes (CO-3, CO-4). Startup crashes on a colocated `*.test.ts` or a `.d.ts` file (CO-5). | 0 silent drops. Every collision, unusable export or bad file name throws an error that names the file and the fix.    |
| Tests       | 4          | 11 tests. 22 public behaviors have no test (list below), including the default `dir` resolution, `pattern`, `import` as a function, groups `(x)/`, `output[]`, and any type-level test of `ElysiaWithBaseUrl`.                                                                                                                                                                               | One test per README table row and per option. Regression tests for CO-1 to CO-9. A `tsc` check on the generated file. |

## Findings

### CO-1, Blocker: a function export that returns a new Elysia is silently dropped (this is the CA controller shape)

- Scope: packages/autoload/src/index.ts#L183-192, L150-154
- Finding: `toMount` picks its branch from `value.length`. A function with one or more parameters is treated as `(group) => group`, and its return value is thrown away. Every clean-architecture controller has the shape `({ deps }) => new Elysia({ prefix })`. Autoload calls it with the group app in place of `deps`, discards the new instance, and registers nothing. There is no error. Async factories (`async () => new Elysia()`) are dropped the same way, because `app.use(promise)` inside a group registers nothing. Functions with a default parameter or a rest parameter have `length === 0`. They are called as factories with no arguments, and crash with errors that do not name the file.
- Evidence: `probe/shapes.ts`
  ```
  ctrl     routes=[]  /todos 404     # export default ({name}) => new Elysia({prefix:"/todos"}).get("/",…)
  asyncf   routes=[]  /asyncf 404    # export default async () => new Elysia()…
  defparam THROW null is not an object (evaluating 'app.get')
  rest     THROW undefined is not an object (evaluating 'a[0].get')
  ```
  Also `probe/misc.ts`, where an unawaited promise plugin returned `404`.
- Fix: drop the `length` dispatch. Await the result. Use any instance that differs from the group. Let the host decide how an export becomes a plugin, so DI can stay outside the controller. [BREAKING]
  ```ts
  autoload({
    dir,
    // default: (exported) => exported   (an instance, or a function of the group)
    mount?: (exported: unknown, route: { file: string; url: string }) => AnyElysia | Promise<AnyElysia>,
  })
  // CA: autoload({ dir, import: (m) => Object.keys(m).find(k => k.endsWith("Controller"))!, mount: (fn) => c.inject(fn) })
  ```
  In `toMount`: `const out = await fn(app); if (out instanceof Elysia && out !== app) app.use(out); else if (out !== app) throw new Error(`${file}: export returned ${typeof out}, expected an Elysia instance`)`.

### CO-2, Blocker: the default `dir` resolves from `Bun.main`, which is the test file under `bun test`

- Scope: packages/autoload/src/index.ts#L100, L168-170, L213-214
- Finding: `fromEntry` resolves `dir` and `types.output` against `path.dirname(Bun.main)`. Under `bun test tests/e2e/eden.test.ts`, `Bun.main` is that test file. A `createApp()` that runs fine from `bun src/main.ts` therefore throws in every e2e test. With `types` on, it would also write `routes-types.ts` into the tests folder. The error does not name the fix. `bun build --compile` fails the same way, which the README documents.
- Evidence: `probe/bm`
  ```
  $ bun src/main.ts                → Bun.main=/private/tmp/.../bm/src/main.ts → "root"
  $ bun test tests/e2e/app.test.ts → error: autoload: /private/tmp/.../bm/tests/e2e/routes is not a directory  (0 pass 1 fail)
  compiled, relative dir           → fails at autoload (/$bunfs/root/bin-rel) ; absolute dir → "root"
  ```
- Fix: remove the implicit `Bun.main` anchor. Require an absolute path or a URL from the caller's module, so the result does not depend on the entry point. [BREAKING]
  ```ts
  autoload({ dir: new URL("./routes", import.meta.url) }); // or `${import.meta.dir}/routes`
  // relative string → throw: `dir must be absolute; pass new URL("./routes", import.meta.url)`
  ```

### CO-3, Major: two files that map to the same method and URL override each other silently, last one wins

- Scope: packages/autoload/src/index.ts#L140-156
- Finding: `users.ts` and `users/index.ts` both become `GET /users`. So do `(a)/(b).ts` and `(admin)/index.ts` (both `GET ""`), and `[...].ts` and `[...slug].ts` (both `/*`). All of them register. Elysia 2 serves the last registration, and the earlier file is dead code with no warning. Which file wins depends on the order of the sort.
- Evidence: `probe/prefix.ts` gave `routes=["GET ","GET /users","GET /users","GET /users/:id"]` and `/users=200 users-index`. `probe/url.ts` gave `/ => (admin)/index.ts` and `/foo/bar => [...slug].ts`. `probe/order.ts` gave `dup 200 second`.
- Fix: after each `group(...)`, diff `plugin.routes`. Keep a `Map<"METHOD path", file>` and throw `autoload: GET /users is defined by users.ts and users/index.ts`.

### CO-4, Major: the plugin `seed` leaves out options that change the output, so Elysia drops a second `autoload()`

- Scope: packages/autoload/src/index.ts#L124-128
- Finding: the seed is `{dir, prefix, pattern, ignore}`. A second `autoload` call with the same dir and prefix but a different `schema`, `import` or `skipImportErrors` gets deduplicated. Elysia keeps whichever one was used first.
- Evidence: `probe/dedupe.ts` and `probe/misc.ts`
  ```
  same dir+prefix, second has schema: 200 one      ← guard silently not applied
  reverse:                            200 guarded
  same dir, same prefix, diff import: /r/alt → 404 ← second plugin dropped
  ```
- Fix: delete `name` and `seed`. Each call already builds a fresh instance, and a caller who wants deduplication can reuse the returned plugin. This also removes one of the brand strings counted under White label. [BREAKING, behavior only]

### CO-5, Major: the default pattern imports colocated tests and `.d.ts` files at startup

- Scope: packages/autoload/src/index.ts#L97, L111-114
- Finding: `**/*.{ts,…}` matches `x.test.ts`, `x.spec.ts` and `x.d.ts`. A test file that imports `bun:test` crashes the app at boot. The error does not name the file. A test file without that import is executed and served as `/a.test`. A `.d.ts` file aborts startup with a "does not export default" error. The clean-architecture example colocates 7 `*.test.ts` files under `src/` (for example `src/features/todos/presentation/http/todos-controller.test.ts`), so a `dir` that covers a feature would pick them up.
- Evidence: `probe/glob.ts` and `probe/glob2.ts`
  ```
  {}                    THROW autoload: types.d.ts does not export "default"
  {ignore:"*.d.ts"}     seen includes "a.test.ts -> /a.test", "sub/b.spec.ts -> /sub/b.spec"; stdout "!!! a.test.ts top-level ran at startup"
  {skipImportErrors}    THROW Cannot use test outside of the test runner. Run "bun test" to run tests.
  ```
- Fix: set the default ignore to `["**/*.d.ts", "**/*.{test,spec}.*"]`. Any user `ignore` adds to these defaults instead of replacing them.

### CO-6, Major: a catch-all that is not the last segment produces a route that never matches

- Scope: packages/autoload/src/index.ts#L176
- Finding: `z/[...rest]/edit.ts` becomes `/z/*/edit`. In Elysia 2 the `*` in that position is a literal character, so the only URL that matches is `/z/*/edit`. No error is raised.
- Evidence: `probe/order.ts` returned `/z/x/edit 404`, `/z/*/edit 200 mid`, `/z/a/b/edit 404`.
- Fix: in `toUrl`, throw when a `*` comes from a segment that is not the last one: `if (/\*.*\//.test(url)) throw new Error(`${file}: [...] must be the last segment`)`.

### CO-7, Major: a top-level error in a route file has no autoload context

- Scope: packages/autoload/src/index.ts#L137-139
- Finding: `Promise.all(files.map(f => import(...)))` rethrows the raw error. A syntax error comes back as `BuildMessage: Unexpected ;`, and the file is only available in `e.position.file`, so a logger that prints `message` loses it. A thrown `Error("db not configured")` says nothing about which route file failed. Because the imports run concurrently, the first rejection wins and any other failures are hidden.
- Evidence: `probe/syn.ts` printed `message: Unexpected ; | file: …/broken/route.ts | cause: undefined`. `probe/misc.ts` printed `throw THROW Error "db not configured"`.
- Fix: `import(p).catch((e) => { throw new Error(`autoload: cannot import ${file}: ${e.message}`, { cause: e }); })`.

### CO-8, Nit: dot directories are skipped silently (`.well-known`)

- Scope: packages/autoload/src/index.ts#L112
- Finding: `scanSync(dir)` leaves out dot paths by default, so `.well-known/x.ts` is never loaded. A catch-all then answers for it. An explicit pattern such as `.well-known/*.ts` does load it.
- Evidence: `probe/misc.ts` printed `dot default []` and `dot pattern [".well-known/x.ts -> /.well-known/x"]`. `probe/url.ts` printed `/.well-known/x => [...slug].ts`.
- Fix: `scanSync({ cwd: dir, dot: true })`, or document the behavior.

### CO-9, Nit: the name in `[...slug]` is discarded, and a dot after a param joins the param name

- Scope: packages/autoload/src/index.ts#L176-177
- Finding: `[...slug].ts` maps to `/*`, so the handler gets `params["*"]` and not `params.slug`. The README does not mention this. `feed/[id].json.ts` maps to `/feed/:id.json`, and Elysia returns `{"id.json":"7.json"}`.
- Evidence: `probe/url.ts` and `probe/dotparam.ts`.
- Fix: throw on a named catch-all, or document that the param is `*`. Document that a param cannot be followed by `.ext`.

### CO-10, Nit: the parameter-count sort does nothing for routing in Elysia 2

- Scope: packages/autoload/src/index.ts#L115-118 and the README line "Static routes therefore register before dynamic ones"
- Finding: the Elysia 2 router gives static, param and wildcard routes the same precedence in any registration order, groups included. The sort only makes the generated file deterministic. Its count of `[` also includes group names: `(g[x])/y.ts` counts as one param while its URL `/y` has none. `localeCompare` turned out stable here, because Bun ignores `LC_ALL`.
- Evidence: `probe/order.ts` registered param first and wildcard first, and got `/me 200 static`, `/x 200 param`, `/a/b 200 wild`, `/users/me 200 ustatic`.
- Fix: replace it with `files.sort()` and drop the README claim.

### CO-11, Nit: `ignore` silently misses common glob shapes

- Scope: packages/autoload/src/index.ts#L108-114
- Finding: `ignore` patterns are matched against paths like `sub/b.ts`. A leading `./` (`"./sub/**"`) or a bare folder name (`"sub"`) excludes nothing.
- Evidence: `probe/glob2.ts`: `["**/*.test.ts","./sub/**"]` still loads `sub/b.ts`, and `"sub"` still loads it too.
- Fix: strip a leading `./` and document that patterns are relative to `dir`.

## Untested public behavior (in src/index.test.ts)

1. The default `dir` resolving from `Bun.main` (every test passes an absolute dir).
2. Group folders `(admin)/x.ts`, and only-group paths such as `(a)/(b).ts`.
3. `posts/index.ts` → `/posts`, and nested `docs/index/index.ts` → `/docs/index`.
4. Multiple params in one segment, `[id]-[slug].ts`.
5. A mid-segment catch-all, `@[...]` (in the README table).
6. Named catch-all `[...slug].ts`.
7. Nested params `[a]/[b].ts`.
8. The `pattern` option.
9. `import` passed as a function.
10. The error for an export that is neither a function nor an instance (documented).
11. `.tsx`, `.js`, `.mjs` and `.cjs` extensions.
12. Registration order and determinism (claimed in the README).
13. Duplicate method and URL across files (CO-3).
14. Several `autoload()` calls in one app, and dedupe (CO-4).
15. A prefix with no leading slash (`"api"`), and `prefix: "/"`.
16. An error from a route import (top-level throw or syntax error).
17. `skipImportErrors` interacting with `failGlob` when every file is skipped.
18. Dot paths, `.d.ts`, and colocated test files (CO-5, CO-8).
19. `types: true` with the default output path.
20. `output` given as an array.
21. A named export in generated imports (`{ name as RouteN }`). Only the `default` binding is checked.
22. No type-level test that `ElysiaWithBaseUrl`, `PathToObject` and `FlattenIndexRoutes` produce working Eden paths, and no `tsc` run on the generated file.

## Probes

Workspace: `/tmp/autoload-review-CO/ca`, an rsync of `examples/clean-architecture` with `node_modules` symlinked back. Fixtures are under `probe/fx/*`, built by `probe/h.ts`.

- `bun probe/check2.ts` checks Elysia identity: both imports resolve to the same store `dist/index.mjs`, and the instance export serves `200 inst`.
- `bun probe/url.ts` (toUrl matrix), `bun probe/order.ts` (router precedence, duplicate routes, mid wildcard), `bun probe/prefix.ts`.
- `bun probe/glob.ts` and `bun probe/glob2.ts` (ignore, `.d.ts`, tests), `bun probe/misc.ts` (dot paths, import errors, the `import` function, `failGlob`, `schema`, dedupe).
- `bun probe/dedupe.ts`, `bun probe/shapes.ts`, `bun probe/schema2.ts`, `bun probe/dotparam.ts`, `bun probe/syn.ts`.
- `probe/bm`: `bun src/main.ts`, then `bun test tests/e2e/app.test.ts`, then `bun build --compile` with a relative `dir` and with an absolute `dir`. Binaries are at `/tmp/autoload-review-CO/bin-{rel,abs}`.
- `LC_ALL=<sv_SE|da_DK|C> bun -e …localeCompare…`: the locale stayed `en-US` every time, so the sort order is stable.

Not checked:

- **Eden types:** I did not test whether `FlattenIndexRoutes` gives correct client paths, and did not run `tsc` on the generated file.
- **Windows paths:** I did not test `ignore` matching or backslash handling there. Windows was not available.
- **Compiled binary:** I did not test the case where a route file imports `elysia` from disk inside one. A second Elysia copy there would break the `instanceof` check behind CO-1 [INFERENCE].
