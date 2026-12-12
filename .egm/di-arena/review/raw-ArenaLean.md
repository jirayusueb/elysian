## Shape

Everything is in `/tmp/di-arena/lean/`. I checked the example's wiring at runtime: `createRegistry(...).start()` builds all 18 keys and disposes cleanly.

```ts
import { registry } from "@elysian/di";
import { runMain } from "@elysian/di/main";

const dbModule = registry<{ config: Config }>() // a module: a registry with needs
  .factory("db", async (deps) => {
    await using setup = new AsyncDisposableStack(); // survives a later throw
    const db = setup.use(new Database(deps));
    await db.migrate();
    setup.move(); // success: hand it to the registry
    return db;
  });
const reg = registry()
  .value("config", cfg)
  .class("clock", SystemClock)
  .include(dbModule);
await using app = await reg.override("clock", fakeClock).start(); // app.db, app.clock, ...
await runMain(reg, (app, signal) => {
  const s = listen(app);
  return () => s.stop();
});
```

## Checks

`bun test`:

```
 30 pass
 0 fail
 57 expect() calls
Ran 30 tests across 2 files. [108.00ms]
```

`tsc -p .` (same flags, in `tsconfig.json`) over `src/*.ts` and `example/**/*.ts`: exit 0, no output.

`probe-errors.ts`, first line of each tsc error:

1. Duplicate key: `Argument of type '"a"' is not assignable to parameter of type '"\"a\" is already provided"'.`
2. Wrong order or missing dep: `Argument of type 'typeof Repo' is not assignable to parameter of type 'new (deps: Flat<{}>) => Repo'.` The next line is `Property 'db' is missing in type 'Flat<{}>' but required in type '{ db: Db; }'.`
3. Module missing a need: `Argument of type 'Registry<{ db: Db; }, Entry<"repo", Repo>>' is not assignable to parameter of type 'Registry<...> & "module needs db (missing, or of another type)"'.`
4. Override of an unknown key: `Argument of type '"b"' is not assignable to parameter of type '"a"'.`
5. Override with the wrong type: `Type 'string' is not assignable to type 'number'.`
6. Starting a module: `The 'this' context of type 'Registry<{ db: Db; }, ...>' is not assignable to method's 'this' of type 'Registry<...> & "a module cannot start: include() it in a registry"'.`

I also probed a module included after a wrong-typed `db`. It gives the same "module needs db" sentence as case 3.

## Measurements

| Measure                                                                          | Value                                           |
| -------------------------------------------------------------------------------- | ----------------------------------------------- |
| Core code lines (`registry.ts` + `error.ts` + `index.ts`, no blanks or comments) | 106                                             |
| `main.ts` code lines                                                             | 38                                              |
| Builder entry (`registry` + `DiError`), minified, `--target=node`                | 1210 B, 641 B gzip                              |
| Builder entry (`registry` only)                                                  | 1229 B, 651 B gzip                              |
| Runner entry (`runMain`), minified                                               | 694 B, 395 B gzip                               |
| README                                                                           | 159 lines                                       |
| RATIONALE                                                                        | 10 lines                                        |
| `package.json`                                                                   | `sideEffects: false`, no top-level side effects |

The builder entry that imports only `registry` is 19 B larger than the one that also imports `DiError`, because the registry already pulls `DiError` in.

## Known gaps

- **Cancellation:** there is no start cancellation and no `stop(error)` from inside a provider. A hung factory hangs `start()`.
- **Factory cleanup:** a factory's own early resources need the `AsyncDisposableStack` + `move()` pattern, which is documented. Without it they leak when a later step throws.
- **Errors:**
  - Only start failures are a `DiError` (`buildFailed`, `duplicateKey`, `unknownKey`). Dispose failures are native `SuppressedError`.
  - A rollback disposer failure sits in `error.disposeError`.
  - Duplicate-key and unknown-override throws only fire for untyped callers.
- **Types:**
  - Optional (`?`) module needs are not supported. They count as unmet.
  - The class-deps error is native tsc text, a few lines long but names the missing property.
  - Keys that are unions of literals are not rejected.
- **Perf:** the builder copies its `Map` on every step, so building is quadratic. That is fine for hundreds of keys and is marked as a shortcut in the code.
- **Style:** I did not run the repo formatter, so a few lines are long.
