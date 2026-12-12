## Shape

Candidate is in `/tmp/di-arena/graph/`. `bun test` and the tsc check are green; the probe emits 8 errors, one per mistake in `probe-errors.ts`.

```ts
const dbModule = {
  schema: [userTable] as readonly string[],
  db: factory(
    async (
      deps: { config: Config; schema: readonly string[] },
      { own, signal },
    ) => {
      const db = own(new Database(deps));
      await db.migrate(signal);
      return db;
    },
  ),
};
const usersModule = { users: UserRepo, signUp: SignUp }; // needs inferred from constructors
const modules = (config: Config) =>
  [{ config }, dbModule, usersModule] as const; // order is free
type AppContainer = ContainerOf<ReturnType<typeof modules>>;
await using c = await start(modules(config), {
  override: { db: fakeDb },
  signal,
});
c.users;
c.signUp; // the container IS the deps object
await runMain(modules(config), (c, signal) => {
  const s = listen(c);
  return () => s.stop();
});
```

- **Entries:** a bare class is built with `new` and disposed with its own disposer. `factory(fn)` is built at start and disposed. Anything else is a plain value and never disposed; use `value(fn)` for a function.
- **Build order:** keys are lazy getters, so reading a key builds it and listing order doesn't matter. Async factories build first, in listing order. Every other key is then read once, so a bad constructor still rejects `start`.
- **Error codes:** a cycle read in constructors rejects with `cycle`. An async factory read before it is built rejects with `notReady` and names the key.
- **Files:** `src/{errors,provide,types,start,main,index}.ts`, tests `src/{start,main,types}.test.ts`, `README.md` (134 lines), `RATIONALE.md` (11 lines), and `example/` with `stubs.ts`, `container.ts`, `modules/{core,db}.ts`, `features-{auth,todos}-module.ts`, `main.ts`.

## Checks

```
bun test → 29 pass, 0 fail, 51 expect() calls, 3 files [32ms]
tsc --noEmit (strict, src + example, via tsconfig.json) → no output (OK)
```

- **Coverage:** `src/start.test.ts` covers use cases 1 and 4–6, `src/main.test.ts` covers 7, and `src/types.test.ts` covers 2–3 plus the override and `start` type errors through `@ts-expect-error`.
- **`runMain`:** the test spawns a real child process, sends SIGTERM, and checks the output `serving`, `stopped serving`, `disposed` with exit code 0.
- **Example:** `bun example/main.ts` run with SIGTERM sent to the spawned PID printed `listening on :0` and exited 0.
- **tsc flags:** I ran tsc through a `tsconfig.json` with equivalent options, not the literal CLI flags.

**Probe errors** (first line of each; `tsc -p tsconfig.probe.json`):

1. Duplicate key: `Type '[{ url: string; }, { url: string; }]' is not assignable to type '"url is provided by two modules"'.`
2. Missing dependency: `Type '[{ url: string; }, { users: typeof Users; }]' is not assignable to type '"users needs db, which no module provides"'.`
3. Wrong type: `Type '[{ url: number; }, { db: typeof Db; }]' is not assignable to type '"url has the wrong type for db"'.`
4. Module missing a need: `Type '[{ users: typeof Users; }]' is not assignable to type '"users needs db, which no module provides"'.`
5. Override unknown key: `Object literal may only specify known properties, and 'nope' does not exist in type 'Overrides<[...]>'.`
6. Override wrong type: `Type 'Fake' is not assignable to type 'Omit<Db, unique symbol | unique symbol> & object'.`
7. Start a module, not a list: `Object literal may only specify known properties, and 'db' does not exist in type 'readonly object[]'.`
8. Factory with a wrong need: `Type '[{ db: Factory<number, { port: number; }>; }, { url: string; }]' is not assignable to type '"db needs port, which no module provides"'.`

Wrong-order dependencies are not an error here. Mistake 7 is the least helpful message.

## Measurements

| Item                                       | Value                                                            |
| ------------------------------------------ | ---------------------------------------------------------------- |
| Bundle `start` only (min, node)            | 3409 B, 1540 B gz                                                |
| Bundle `start` + `factory` + `value`       | 3449 B, 1557 B gz                                                |
| Bundle runner `runMain` (includes `start`) | 4331 B, 1862 B gz                                                |
| Core lines (no blanks, no comments)        | 305 (errors 46, provide 17, types 66, start 172, index 4)        |
| Core + `main.ts`                           | 367                                                              |
| tsc, 300 keys, 6 modules listed in reverse | check 0.110 s, total 0.135 s, 51,644 instantiations, 9,768 types |
| tsc, 300 keys, one module                  | check 0.017 s, 44,446 instantiations                             |
| tsc, empty file (baseline)                 | total 0.025 s                                                    |
| tsc, same 300 keys with one bad need       | error reported at the `start` call                               |

I deleted the generated scale files after measuring; they were produced by a small Python script.

## Known gaps

- **Async order:** an async factory must be listed after the async factories it reads, directly or through a class. Otherwise `start` rejects with `notReady`, which is a runtime error, not a type error. I rejected retry-on-unbuilt-read because it re-runs factory side effects.
- **Annotation:** a factory must annotate its `deps` parameter for needs to be inferred.
- **Class detection:** it reads `Function.prototype.toString`, so it needs native classes.
- **Overrides:** an overridden key's original needs are still type-checked.
- **Cycles:** they are runtime-only. A cycle read after construction is allowed.
- **Shared-object dedupe:** it relies on object identity, as in the old library.
- **`start` modules param:** it is `readonly [...Ms] & sentence`, so `start` needs a literal or `as const` tuple. An array typed `object[]` loses key typing.
- **Runner:** no provider-initiated `stop(error)`; the old `run` source function is gone.
