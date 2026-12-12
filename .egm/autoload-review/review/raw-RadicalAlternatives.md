# ALT review: packages/autoload

## Scorecard

| Axis               | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                    | What would make it 10                                                                                                                                   |
| ------------------ | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CA-fit             | 0          | It cannot mount the CA controllers. The DI factory mounts 0 routes and raises no error (p1). The URL comes out as `/todos/presentation/http/todos-controller/todos/` (p5). A relative `dir` follows `Bun.main`, which becomes the test file under `bun test` (bunmain probe).                                                | Keep `app.ts` static and add a 14-line completeness test built on `scan` (ALT-E). That changes 0 lines in src and breaks 0 conventions.                 |
| Types              | 2          | `Promise<Elysia>` drops the routes. CA's `eden.test.ts` shows 17 tsc errors once routes are untyped (p7). The only fix is runtime codegen (L194-236). There are 2 `as unknown as` casts (L129, L165).                                                                                                                        | Keep Eden types through static imports, or through the opt-in `Register` augmentation (ALT-D: tsc 0, negative `@ts-expect-error` checks hold). 0 casts. |
| White label        | 4          | 4 `autoload:` error prefixes (L105, 121, 147, 190), the plugin name (L125), and the generated header plus import specifier (L224, L227). A host cannot do 5 things without forking: change the URL mapping, change how an export becomes a plugin, get the file list without mounting, mount without disk, change the order. | 0 brand strings. The host owns URL, resolve and mount. The package returns data.                                                                        |
| Simplicity         | 3          | 216 non-blank src lines, 9 options plus 4 type options.                                                                                                                                                                                                                                                                      | ALT-B is 49 non-blank lines with 4 options (`dir`, `pattern`, `ignore`, `url`), measured in `alt/b.ts`.                                                 |
| Perf               | 7          | dist is 3578 B min. Startup at 400 routes, cur = current package, measured once per round over 5 rounds: 28.2, 28.3, 28.7, 29.3 and an outlier at 52.3 ms.                                                                                                                                                                   | ALT-B's `scan` plus mount takes 25.2-31.3 ms, median 25.8. Its bundle is 920 B min / 573 B gzip.                                                        |
| Tests (ergonomics) | 3          | Every test needs the disk fixtures under `test/routes`. No API takes entries in memory.                                                                                                                                                                                                                                      | Composition takes `Entry[]`, so a test can pass `[{file,url,module}]` with no disk.                                                                     |

## Findings

### ALT-1, Blocker

- Scope: packages/autoload/src/index.ts#L183-192
- Finding: `toMount` treats any function with `length > 0` as `(app) => app`. CA controllers are `({ deps }) => new Elysia(...)` (length 1). Autoload calls them with the group instance as "deps" and throws away the instance they return. Result: 0 routes, no error, and a 404 at request time.
- Evidence: p1 prints `length of todosController: 1`, `routes: []`, `GET /todos -> 404`. p1b prints `factory as mount: []`.
- Fix: delete `toMount`. Elysia 2's own `.use()` already handles an instance, `(app)=>app`, and a factory that ignores `app` (elysia `base.d.ts:713-800`). Hand the resolve step to the host (see the sketch). [BREAKING]

### ALT-2, Blocker

- Scope: index.ts#L151-155, L172-181
- Finding: the URL always comes from the file path, and no option overrides it. CA controllers own their prefix, and the folder path contains layer names, so the path ends up in the URL.
- Evidence: p5 prints `[ "GET /todos/presentation/http/todos-controller/todos/" ]`.
- Fix: export `toUrl` and add `url?: (file) => string` to `scan`. A host that owns its prefixes passes `url: () => ""`, or never uses the URL. [BREAKING]

### ALT-3, Blocker

- Scope: index.ts#L168-170
- Finding: a relative `dir` resolves against `dirname(Bun.main)`. Under `bun test`, `Bun.main` is the test file. So a `createApp` that calls `autoload({dir:"./features"})` resolves to `src/features` from `main.ts`, but to `tests/e2e/features` from `tests/e2e/*.test.ts`. CA runs `createApp` from three places: main.ts:9, eden.test.ts:26 and flow.test.ts:18.
- Evidence: the bunmain probe prints `Bun.main in bun test = /private/tmp/autoload-review-ALT/ca/probes/bunmain.test.ts`.
- Fix: resolve with `path.resolve(dir)` and document `import.meta.dir` anchoring. Delete `fromEntry`. [BREAKING]

### ALT-4, Major

- Scope: index.ts#L99, L161-165, L194-236
- Finding: the return type `Promise<Elysia>` erases routes, so CA's Eden suite stops type-checking. The opt-in fix, `types`, writes a file into the source tree on every app start. That conflicts with the owner's no-generated-files rule, and the file hard-codes the import specifier `@elysian/autoload`. Being async also makes `createApp` async, which touches 3 call sites plus the `App` type.
- Evidence: p7 shows 17 `error TS` in `tests/e2e/eden.test.ts` with routes untyped. The README's "Generate types for Eden" section describes the write-on-start behaviour.
- Fix: delete codegen. Run `scan` with a top-level `await` at module scope, so `createApp(c)` stays sync. Keep types through static imports (ALT-E), or through the optional `Register` augmentation (ALT-D). [BREAKING]

### ALT-5, Major (premise)

- Scope: whole package vs examples/clean-architecture/src/bootstrap/app.ts#L1-17
- Finding: for CA, file-based routing does not pay for itself. Bootstrap already lists every feature: `container.ts` has `.include(authModule).include(todosModule)`. So a new feature edits `src/bootstrap/` whether or not autoload exists. Runtime mounting saves only 2 import lines and 2 `.use` lines. It costs Eden types (ALT-4), adds async, and opens a type/runtime gap: ALT-D narrowed the glob, tsc still passed, and Eden failed 3 of 3 tests. The one real failure a loader prevents is "controller exists but nobody mounted it". A test covers that.
- Evidence: the drift probe gives `tsc exit 0`, then `0 pass 3 fail`. The ALT-E test fails with `Expected to contain: "POST /todos/"` when todos is unmounted, and passes otherwise.
- Fix: adopt ALT-E for CA, built on the ALT-B package.

### ALT-6, Major

- Scope: index.ts#L117-131, L150-155
- Finding: the plugin re-implements Elysia's plugin dispatch through a cast `group(url, hook, mount)` (L129). It also carries brand state, `name` and `seed`, that only matter for deduplication. `new Elysia({ prefix: url }).use(module.default)` gives the same results on every fixture.
- Evidence: p6 serves the same 8 routes, all 200 with the same bodies (`/`, `/users/7`, `/files/a/b`, `/reindex`, `/factory`, `/instance`, `POST /events`). p3 diffs the route lists of the current package against ALT-B: equal apart from `GET ` vs `GET /`.
- Fix: delete `group`, the cast, `name` and `seed`. [BREAKING]

### ALT-7, Major (white label)

- Scope: index.ts#L105, 121, 125, 147, 190, 224, 227
- Finding: brand text is baked into errors, the plugin name, and the generated source. A republish under another scope generates `import type … from "@elysian/autoload"`, which does not resolve. No API exposes the discovered entries, so a host cannot build its own mount, a completeness test, or an in-memory test.
- Evidence: grep output above.
- Fix: return data from `scan`. Errors name the file only, for example `${file} has no default export`.

### ALT-8, Nit

- Scope: AutoloadOptions#L13-31
- Finding: 6 of the 9 options are one host line once entries are exposed:
  - `schema` becomes `.guard(hook)` on the wrapper (p4 gives 401).
  - `import` and `skipImportErrors` become picking the export from `module`.
  - `failGlob` becomes a `.length` check.
  - `types`: see ALT-4.
- Fix: delete them. [BREAKING]

## Comparison

All pkg LOC are non-blank. Startup is for 400 route files.

| Design                                                                    | pkg LOC                             | CA LOC change                                                                                                                         | Eden types (CA)                    | White-label extension points               | Startup                        | Test without disk                                         | Deletes from current src                                        |
| ------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------ | ------------------------------ | --------------------------------------------------------- | --------------------------------------------------------------- |
| Current                                                                   | 216                                 | Not possible (ALT-1/2/3)                                                                                                              | Lost; codegen only                 | `pattern`, `ignore`, `import`, `schema`    | 28.2-29.3 ms                   | No                                                        | n/a                                                             |
| A `discover({dir,pattern,mount})` plugin                                  | ~35 [INFERENCE: b.ts minus `toUrl`] | ~12 lines: app.ts +6/-4, plus `await` at main.ts:9, eden.test.ts:26, flow.test.ts:18 and `Awaited<>` [INFERENCE from call-site count] | Lost (17 errors, p7)               | `mount`                                    | ≈B [INFERENCE: same code path] | Partial (`mount` can be faked; the scan still needs disk) | codegen, `toMount`, `fromEntry`, `schema`, `import`, `failGlob` |
| B `scan()→Entry[]` + `toUrl` + one-line `autoload` sugar                  | 49 (measured)                       | If used as a loader: same as A, Eden lost                                                                                             | Lost if used as a loader           | `url`, host-owned resolve, mount and order | 25.2-31.3 ms (median 25.8)     | Yes: composition takes `Entry[]`                          | Everything except glob, ignore, sort, import and `toUrl`        |
| C plugin with split `url(file)` + `resolve(entry)`                        | ~45 [INFERENCE]                     | Same as A                                                                                                                             | Lost                               | `url`, `resolve`                           | ≈B                             | Partial                                                   | Same as A                                                       |
| D = B + `Register` augmentation + typed `mount`                           | 66 (measured)                       | +17/-4 (measured), plus 3 lines in every controller file                                                                              | Kept (tsc 0, negative checks hold) | as B, plus `Register`                      | ≈B; CA globs once at import    | Yes                                                       | Same as B                                                       |
| E = B; CA keeps its static `app.ts` plus a `scan`-based completeness test | 49                                  | 0 in src, +14 lines in 1 test file (measured)                                                                                         | Kept, unchanged                    | as B                                       | CA: 0 runtime cost             | Yes                                                       | Same as B                                                       |

Sync `require` would avoid the module-level `await`. It measured 31.4-31.9 ms against 24.3-26.1 for concurrent `import`, so I rejected it.

## Recommendation

Ship **B** as the package and integrate CA through **E**. Eden types with no codegen need static imports, and CA already edits bootstrap for every feature. So the only thing a loader can add to CA is a "forgot to mount" check, and a 49-line `scan` delivers that and still powers classic file routing in one host line. Offer D's `Register` only as an optional, documented add-on if the owner wants runtime mounting in CA, and state the gap shown in ALT-5 next to it.

### Delete from current packages/autoload

- `writeTypes` (L194-236) and `TypesOptions` (L4-11).
- The `types` option and the "types generation" test block (3 tests).
- `ElysiaWithBaseUrl`, `PathToObject`, `RouteEnd`, `FlattenIndexRoutes`, `RoutesAt` (L36-88).
- `RouteHook` (L34) and the `schema` option.
- `toMount` and `Mount` (L183-192, L90).
- The `group` cast (L129-131) and the final cast (L165).
- `fromEntry` / `Bun.main` (L168-170).
- Plugin `name` and `seed` (L124-128) and the `Route` interface (L91-95).
- The options `import`, `skipImportErrors` and `failGlob`.
- README sections: "Types options", "Generate types for Eden", "Guard routes with a schema hook", the `Bun.main` notes under "Bundle and compile", and the `schema`/`types`/`import` rows of the Options table.
- Keep: glob, ignore, static-first sort, concurrent `import`, and `toUrl` (exported).

## Proposed API sketch

```ts
export interface Entry {
  file: string;
  url: string;
  module: Record<string, unknown>;
}
export interface ScanOptions {
  dir: string; // absolute or cwd-relative; anchor with import.meta.dir
  pattern?: string; // default "**/*.{ts,tsx,js,jsx,mjs,cjs}"
  ignore?: string | string[];
  url?: (file: string) => string; // default toUrl
}
export function scan(options: ScanOptions): Promise<Entry[]>; // concurrent import, static-first order
export function toUrl(file: string): string; // posts/[id].ts -> /posts/:id
export function autoload(options: ScanOptions): Promise<AnyElysia>; // sugar:
// new Elysia().use(entries.map(e => new Elysia({ prefix: e.url }).use(e.module.default)))
```

Fix while porting: in `b.ts` my `toUrl` drops every `index` segment, not only a trailing one. Use `.replace(/(^|\/)index$/, "")` as the current code does.

CA (ALT-E), `tests/e2e/mounted.test.ts`. This is the file I ran, quoted unchanged:

```ts
test("every feature controller is mounted in createApp", async () => {
  const c = await createRegistry({ databaseUrl: ":memory:", port: 0 }).start();
  const routes = new Set(
    createApp(c).routes.map((r) => `${r.method} ${r.path}`),
  );
  for (const { module } of await scan({
    dir: `${import.meta.dir}/../../src/features`,
    pattern: "*/presentation/http/*-controller.ts",
  }))
    for (const r of c.inject(
      Object.values(module)[0] as never as () => AnyElysia,
    ).routes)
      expect(routes).toContain(`${r.method} ${r.path}`);
  await c.dispose();
});
```

The test still has an `as never as` cast on the picked export. In the real file, check that the export is a function and throw otherwise, instead of casting.

Optional ALT-D add-on, about 15 lines in the package:

```ts
export interface Register {} // each controller: declare module "@elysian/autoload" { interface Register { todos: ReturnType<typeof todosController> } }
export function mount(
  entries: Entry[],
  toPlugin: (e: Entry) => AnyElysia,
): Registered;
```

## Probes

- Probe root: `/tmp/autoload-review-ALT/`.
  - `ca/` and `ca.orig/` are rsync copies of the example; their `node_modules` symlinks to the example's.
  - Elysia resolves to the same store realpath from both. `instanceof Elysia` printed `true` (p1).
  - tsconfig `paths` map `@elysian/autoload` to the prototype.
  - `alt/index.ts` is D, `alt/b.ts` is B, `ca-e/` is E.
- Baseline: `bun test` in the copy gave 72 pass. The D copy gave 71 pass. The extra baseline test was my temporary `bunmain` probe, removed afterwards.
- `tsc --noEmit -p ca/tsconfig.json` exited 0 at baseline and 0 with D (negative checks in `tests/neg/neg.ts`). It showed 17 errors in `eden.test.ts` without `Register`.
- p1 `bun probes/p1-current.ts` and p1b `p1b-sanity.ts` (ALT-1). bunmain: `bun test probes/bunmain.test.ts` (ALT-3). p5 `p5-url.ts` (ALT-2). p4 `p4-guard.ts` (guard covers a used plugin: 401). p3 `p3-fixtures.ts` and p6 `p6-b.ts` (parity). p2 `p2-async-use.ts`: `.use(promise)` returns 404 until `await app.modules`, so I rejected it as a way to keep `createApp` sync.
- Drift: narrowed the D glob to `auth/...`. tsc exited 0, then `bun test tests/e2e/eden.test.ts` gave 0 pass, 3 fail.
- ALT-E: `bun test tests/e2e/mounted.test.ts` gave 1 pass. With todos removed from `app.ts` it gave 1 fail, naming `POST /todos/`.
- Perf: in `perf/`, 400 generated files, `bun cur.ts`, `alt.ts`, `alt-async.ts` and `alt-sync.ts`, 5 runs each. Size: `bun build alt/b.ts --minify --external elysia`.

Not checked: Windows paths, `bun build --compile` with `scan`, and running the real package's 11 tests against a B port. Risk: E keeps CA's routing hand-written. The owner has to accept that autoload's role in CA is a test-time guard, not the mounting path.
