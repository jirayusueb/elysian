# ET review: packages/autoload

## Scorecard

| Axis                                                | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                               | What would make it 10                                                                                                                                                                            |
| --------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Types: Eden client types kept with zero extra setup | 1          | **No.** `autoload()` returns `Promise<Elysia>`, so `~Routes` is `{}`. `treaty<typeof app>` rejects every route (`p1-untyped.ts`: `Property 'hello' does not exist`). When CA's `eden.test.ts` mounts the controllers through autoload, it gets **17 TS errors** (`tests/e2e/eden-autoload.test.ts`).                                                                                    | Not possible for disk discovery without codegen (ET-1). Best zero-codegen path is the opt-in declaration-merging registry. Proven: `eden-aug.test.ts` gets 0 errors on the full `edenTypeCases`. |
| Types: `as unknown as` in src                       | 4          | **2** (L129, L165). Both can go: the `v4.ts` probe has 0 casts, passes tsrs, and `bun test` gives 11 pass / 0 fail / 42 expects. Other escapes: `modules` is `any` (L137, proven), plus L187/L188 narrowing casts from `Function`, plus `AnyElysia` (= `Elysia<any×8>`).                                                                                                                | 0 `as unknown as`. Type `modules` as `Record<string, unknown>[]`. Keep only the 2 narrowing casts at the module boundary.                                                                        |
| Types: codegen correctness (optional path)          | 3          | These work: index, `[id]` call shape, `[...]` → `["*"]`, `(group)`, split `(get)`/`(post)`, prefix `/api/`, named import, global and exported types, `.ts` imports with no `allowImportingTsExtensions`. These are broken: array, tuple, `Date` and class responses (ET-2), any app with 2+ real controllers, which collapses to `never` (ET-3), and the literal `/index` route (ET-2). | The routes-only helper in ET-2/ET-3, already proven by `p5-fixed2.ts`.                                                                                                                           |
| Types: type/runtime agreement                       | 3          | A 1+-arity factory that returns a new instance gives 0 runtime routes, but its codegen type still lists them (ET-4). In-file `params` is `{}` for `[id]` files (ET-5).                                                                                                                                                                                                                  | ET-4 fix, plus the README pattern in ET-5.                                                                                                                                                       |

## Findings

### ET-1, Blocker

- Scope: packages/autoload/src/index.ts#L99, #L165
- Finding: The runtime path has no route types. `autoload()` is declared `Promise<Elysia>`, so `.use(await autoload())` adds `{}` to `~Routes`. The CA example depends on `type App = ReturnType<typeof createApp>` for `treaty<App>`. If autoload mounts the controllers, every Eden call stops compiling, and the `@ts-expect-error` guards in `edenTypeCases` become "unused". The cause is structural: TypeScript cannot list a directory, so disk discovery and full static types cannot coexist without codegen. Only declaration merging brings an un-imported file's types into scope, and it has limits I proved: (a) it only works when the route file is in the program's `include`. A client program that only follows imports loses every route silently (`probe/client-only`: `Property 'auth' does not exist`). (b) The registry is global to the program, so one bad file breaks Eden types for every app in it. (c) It is circular with the README's `(app: ElysiaApp)` route pattern (`TS7022 'app' implicitly has type 'any'`, `TS2456`), and that circularity also broke the unrelated `eden-aug.test.ts`.
- Evidence: `tsrs -p tsconfig.json` in the probe copy gives `tests/e2e/eden-autoload.test.ts`: 17 errors, `Property 'auth' does not exist on type 'Instance<Elysia<"", ... {}, ...>>'`. The registry prototype `probe/aug/lib.ts` with `tests/e2e/eden-aug.test.ts` gives 0 errors, and all `@ts-expect-error` cases still fire.
- Fix: the recommended type story below. For CA, keep the explicit `.use(c.inject(x))` as the typed source of truth.

### ET-2, Blocker (codegen path)

- Scope: packages/autoload/src/index.ts#L44-62
- Finding: `FlattenIndexRoutes` recurses into every object in the route tree, response types included. Its key-remapping `as` clause makes the mapped type non-homomorphic, so arrays, tuples, `Date` and class instances turn into bags of `{}` members. The result: `.data?.map(...)` gives "not callable", `Date` is no longer `Date`, and class methods are gone. CA's own `list.data?.map(todo => ...)` would break. It is also dead logic: Elysia 2 never emits `index` keys. `.get("")` and `.get("/")` both land at the node itself (`p0`: `keyof` = `"get"`; Elysia's `CreateEden`, types.d.ts:1019). Worse, it removes a real `/index` route.
- Evidence: in `p2-flatten.ts`, `api.x.list.get()).data?.map` gives TS2349; the `Date` check gives TS2322; `money.format` gives TS2349; `api.x.index.get()` gives TS2339. `gen/client.ts:18` turns `readonly ["e"]` into `{ toString: {}; ... }`, and `gen/named-client.ts` gives TS2349. The same checks with `fixed.ts` (`PathToObject` only) produce 0 errors.
- Fix: delete `FlattenIndexRoutes`, `RouteEnd`, `RoutesAt` and the `RouteSchema` import, and use `PathToObject` alone (code in ET-3).

### ET-3, Blocker (codegen path)

- Scope: packages/autoload/src/index.ts#L65-88, #L201-207
- Finding: the generated `Routes` intersects whole Elysia class types (`ElysiaWithBaseUrl<..> & ElysiaWithBaseUrl<..>`). With CA's two real controllers this intersection reduces to `never`, so `treaty<Routes>` has no routes. It is not one of the 6 generic slots by itself (`p3c`: none is `never` on its own); the mechanism is [INFERENCE] a conflicting literal-typed member. Each controller alone is fine, and so are toy instances with different `decorate` or `derive`. A host typing `.use(plugin: Routes)` gets no error, because `never` is assignable to anything.
- Evidence: `p3-intersect.ts` and `p3b.ts:8` give `Property 'todos' does not exist on type 'never'`.
- Fix [BREAKING, changes the generated shape]: intersect only `~Routes`, then wrap the result once. Proven by `p5-fixed2.ts` with 0 errors: auth+todos together, body errors still raised, arrays, tuples, `posts({slug})`, and `.use()` of the type.

```ts
type Instance<T> = T extends (...args: never[]) => infer I ? I : T;
export type RoutesAt<Url extends string, T> = PathToObject<
  Url,
  Instance<T> extends { "~Routes": infer R } ? R : never
>;
export type WithRoutes<R extends Record<string, unknown>> = Elysia<
  "",
  "local",
  DefaultSingleton,
  { typebox: {}; error: [] },
  DefaultMetadata,
  R
>;
// generated:
export type Routes = WithRoutes<
  RoutesAt<"/api/stats", typeof Route0> & RoutesAt<"/api", typeof Route1>
>;
```

### ET-4, Blocker (correctness; hits CA directly)

- Scope: packages/autoload/src/index.ts#L183-188
- Finding: a function export with `length > 0` is passed to `group()` as the mount callback, and its return value is ignored. CA controllers look exactly like that: `({ deps }) => new Elysia({ prefix })`. They receive the group instance as "deps" and return a fresh app that is never mounted. Every route is dropped with no error. The codegen still types those routes, so types and runtime disagree.
- Evidence: `probe/routes-list.ts` with CA through autoload prints `[]`, then `404`. `probe/routes-list2.ts` with `export default (deps) => new Elysia().get("/hi")` prints `0 404`.
- Fix: mount whatever the function returns, and add an explicit DI hook so a deps-taking factory is never handed the app:

```ts
if (typeof value === "function")
  return (app) => {
    const out = (value as Mount)(app);
    return out === app ? app : app.use(out);
  };
// plus option: inject?: <R>(fn: (deps: never) => R) => R   // CA: inject: (f) => c.inject(f)
```

### ET-5, Major

- Scope: packages/autoload/README.md "Write a route" / "How files map to URLs"; test/routes/users/[id].ts
- Finding: inside a dynamic-segment file, `params` is typed `{}`, because the file's `app` has `BasePath` `""`. `params.id` therefore fails to compile, and the Eden response type for `users/[id]` is `{}`. Typing the parameter as `Elysia<"/users/:id">` fixes params inside the file. But that puts the full path into `~Routes`, and codegen then prefixes it a second time.
- Evidence: `gen/routes/users/[id].ts(2,68): Property 'id' does not exist on type '{}'`; `gen/client.ts(8,44)` same on the client; `p4-generic.ts` shows `users/:id` already inside `~Routes`.
- Fix: in the README, show dynamic files declaring `{ params: t.Object({ id: t.String() }) }`, and warn against typing `app` with the base path.

### ET-6, Major

- Scope: packages/autoload/src/index.ts#L124-131, #L137, #L165
- Finding: both `as unknown as` casts exist only because the constructor `prefix: string` turns `BasePath` into `string`. Two changes remove them: move the prefix into the group URL, and call `group` through an `AnyElysia`-typed alias created by plain assignment (an upcast, not a cast). Separately, `modules` is `any` because `import()` returns `Promise<any>`, so `importName(module)` and `module[name]` go unchecked.
- Evidence: `probe/src2/nocast.ts` and `v2`/`v3` fail with TS2769/TS2375. `v4.ts` compiles with 0 casts, and `probe/v4pkg` `bun test` gives 11 pass / 0 fail. In `v5.ts`, assigning `modules[0]` to `{definitely:"not"}` gives no error, which shows `modules` is `any`.
- Fix:

```ts
const plugin = new Elysia({
  name,
  seed: { dir, prefix, pattern: options.pattern, ignore: options.ignore },
});
const host: AnyElysia = plugin;
const modules: Record<string, unknown>[] = await Promise.all(
  files.map((f) => import(path.join(dir, f))),
);
// …
host.group(
  prefix + url,
  options.schema?.({ path: file, url }) ?? {},
  toMount(file, value),
);
// …
return plugin;
```

### ET-7, Nit

- Scope: packages/autoload/src/index.ts#L158-164, #L213-234, #L224, #L227
- Finding: the generated file hard-codes the package name. If a host vendors or renames the package, `import type { ElysiaWithBaseUrl } from "@elysian/autoload"` stops resolving. The file is also rewritten on every start, including in production, and `output` resolves from `Bun.main`. Under `bun test`, `Bun.main` is the test file: the same `fromEntry` sent `dir` to `tests/features` in my probe, so `output` would land under `tests/` [INFERENCE: same function].
- Fix: derive the import specifier (or add an `import` option), and write only when the content changed.

## Proposed API sketch

Recommended type story, ranked by cost:

1. **CA (the focus): keep explicit composition.** `createApp` stays `.use(c.inject(authController)).use(c.inject(todosController))`. This costs 0 LOC and keeps full Eden types. It works in client-only programs, has no circularity and no global state. Autoload adds no type value for 2 controllers that own their prefixes.
2. **Zero-codegen opt-in: a declaration-merging registry.** About 10 type lines in src, and 4 lines per route file. Proven in CA: `eden-aug.test.ts` has 0 errors. If the CA example adopted it, `createApp` becomes async, which touches 3 call sites (main, flow, eden). Document the limits from ET-1: same-program clients only, global per program, and incompatible with `(app: typeof app)` route files.

```ts
export interface AutoloadRoutes {} // route files augment this
type Registered = [keyof AutoloadRoutes] extends [never]
  ? {}
  : UnionToIntersection<
      {
        [K in keyof AutoloadRoutes]: RoutesAt<"", AutoloadRoutes[K]>;
      }[keyof AutoloadRoutes]
    >;
export function autoload<const P extends string = "">(
  options?: AutoloadOptions & {
    prefix?: P;
    inject?: <R>(fn: (deps: never) => R) => R;
  },
): Promise<WithRoutes<RoutesAt<P, Registered>>>;
// controller file:
declare module "@elysian/autoload" {
  interface AutoloadRoutes {
    todos: typeof todosController;
  }
}
```

3. **Optional codegen** stays the only option that also serves cross-program clients, once ET-2 and ET-3 are fixed.

## Probes

Root `/tmp/autoload-review-ET/ca`: an rsync copy of the example with `node_modules` symlinked. The elysia realpath is the same for the example and the package (`.bun/elysia@2.0.0-rc.7+9fe332b1cc09a7fa`), and `p instanceof Elysia` → `true`. Own `tsconfig.json` with paths to `packages/{di,autoload}/src` and `@probe/autoload`. Type checker: `/Users/jirayu/Sandbox/elysian/node_modules/.bin/tsrs -p tsconfig.json`, confirmed to report errors with a sanity file (rc=2).

- `probe/p0-shape.ts`: Elysia 2 route-tree shape.
- `probe/p1-untyped.ts`: Eden through the runtime path.
- `probe/gen/{gen,gen2,gen3}.ts` (run with `bun`) → `routes-types.ts`, `routes-global.ts`, `named-types.ts`; checked with `client.ts`, `use-global.ts`, `named-client.ts`; `tsconfig.noext.json` checks the build without `allowImportingTsExtensions` (rc=0).
- `probe/p2-flatten.ts`, `p2-fixed.ts`, `fixed.ts`: ET-2.
- `probe/p3-intersect.ts`, `p3b.ts`, `p3c.ts`, `p5-fixed2.ts`, `fixed2.ts`: ET-3 and its fix.
- `src/bootstrap/app-autoload.ts` + `tests/e2e/eden-autoload.test.ts` (tsrs: 17 errors; `bun test`: 404s); `probe/routes-list.ts`, `routes-list2.ts` (`bun`): ET-4.
- `probe/aug/lib.ts`, `src/bootstrap/app-aug.ts`, `tests/e2e/eden-aug.test.ts`, controllers augmented in the copy: 0 errors. `probe/client-only/` (`tsrs -p probe/client-only/tsconfig.json`) and a removed `probe/cyc/`: the merging caveats.
- `probe/p4-generic.ts`: ET-5.
- `probe/src2/{orig,nocast,v1..v5}.ts` and `probe/v4pkg` (`bun test`: 11 pass): ET-6.

I did not test Eden websocket routes, the `schema` hook's effect on Eden error types, or Windows paths. The main risk: whatever the registry design, a client package that only imports `type App` gets no route types without codegen.
