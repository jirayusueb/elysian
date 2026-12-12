## Shape

```ts
// modules infer their needs from what they register
const authModule = Registry.module()
  .class("userRepo", SqliteUserRepository) // reads { db }  -> need of the module
  .class("loginUser", LoginUser);
const dbModule = Registry.module()
  .value("schema", [userTable])
  .factory("db", async (deps: DatabaseDeps, { own, signal }) => {
    // annotated deps = declared needs
    const db = own(new Database(deps));
    await db.migrate(signal);
    return db;
  });
const createRegistry = (config) =>
  new Registry()
    .value("config", config)
    .include(coreModule)
    .include(dbModule)
    .include(authModule);
type App = Started<ReturnType<typeof createRegistry>>;

await using app = await createRegistry(config).override("clock", fake).start();
app.loginUser;
dispose(app); // app IS the frozen deps object
await runMain(createRegistry(config), (app, signal) => {
  /* serve */ return () => server.stop();
});
```

## Checks

`bun test`:

```
 38 pass
 0 fail
 66 expect() calls
Ran 38 tests across 2 files. [40.00ms]
```

`./tsc.sh src/*.ts test/*.ts example/*.ts example/**/*.ts` (your flags plus `--ignoreConfig`, because a tsconfig is present) printed no errors. That is `TSC-OK`.

Probe errors (`probe-errors.ts`, first line of each):

1. Duplicate key: `Argument of type '"db"' is not assignable to parameter of type '"db is already provided: prefix it, or override() it in tests"'`
2. Wrong order or missing dep: `Argument of type 'typeof Repo' is not assignable to parameter of type '"provide db before repo"'`
   - In a factory: `The 'this' context of type 'Registry<{}, {}, "root">' is not assignable to method's 'this' of type 'Registry<{}, {}, "root"> & "provide db before repo"'`
3. Module need missing: `Argument of type 'Registry<Flat<Unmet<{}, { db: Database; }>>, …, "module">' is not assignable to parameter of type '"provide db before this module"'`
   - Wrong type: the same message ends `"db has the wrong type for this module"`.
4. Override unknown key: `Argument of type '"dbb"' is not assignable to parameter of type '"dbb was never provided"'`
5. Override wrong type: `Type 'number' is not assignable to type 'string'`
6. Starting a module: `The 'this' context of type 'Registry<Flat<Unmet<…>>, …>' is not assignable to method's 'this' of type 'Registry<{}, …, any> & "a module cannot start: include() it in a Registry"'`
   - Extra: reading a missing key `app.dbb` gives TS2339 on the started app.
   - Extra: a conflicting dep type gives `"db has the wrong type for other"`.

## Measurements

|                                                                | new (deps)                                                     | old (current)                   |
| -------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------- |
| `Registry` entry, minified                                     | 3213 B / 1410 B gzip                                           | 3434 B / 1471 B gzip            |
| `runMain` entry, minified                                      | 1732 B / 814 B gzip                                            | 1719 B / 803 B gzip             |
| Core code lines (no blanks or comments), main subpath excluded | 383 (registry 172 + start 166 + errors 45)                     | 372 (container 326 + errors 46) |
| `main.ts` lines                                                | 117                                                            | 117                             |
| Public removals                                                | `Container`, `get`, `inject`, `ContainerOf`, `alreadyDisposed` | —                               |
| Public additions                                               | `Started<R>`, `dispose(app)`, `Disposal`, `Mode`               | —                               |
| Tests                                                          | 38                                                             | —                               |
| README                                                         | 154 lines                                                      | —                               |
| RATIONALE                                                      | 15 lines                                                       | —                               |

The bundle entries each print the imported symbol with `console.log`, which adds a few bytes to every number. I did not subtract it.

## Known gaps

- **Core code lines.** The core is 11 lines longer than the old one, because the module-mode types cost about as much as the removed `Container` class.
- **Unmet-need display.** Needs show in errors as `Flat<Unmet<…>>` rather than an expanded object. The fix sentences are unaffected.
- **Factory needs.** Needs come from annotated factories only. An unannotated factory reads just the keys the module already knows. Its `deps` type is the default `Readonly<N & P>`, so using an unknown key is an ordinary TS error. Annotation is the declaration.
- **Factory annotation errors.** An annotated factory is checked through a `this` constraint. Its error says "The 'this' context … is not assignable", which is clumsier than the class errors.
- **Late providers.** A class that reads a key the same module provides later records it as a need, and the host reports it at `include`. That is an order bug, not a clearer message.
- **After dispose.** There is no `alreadyDisposed` guard: the keys stay readable and the resource is responsible for being closed.
- **Spread and prototype.** `{...app}` keeps the keys and drops the disposer. The deps object has a null prototype, so `console.log(app)` prints `[Object: null prototype]`.
- **Formatting.** I had no formatter in scratch, so the formatting is by hand and may differ from `bun fmt`.
- **Not run.** I did not run `node`/`deno` smoke tests.

The files are in `/tmp/di-arena/deps/`: `src/`, `example/`, `README.md`, `RATIONALE.md`, `probe-errors.ts`, `tsc.sh`.
