## Scorecard

Each score shows the current design first, then Alternative A (the "Subtract" shape recommended below). The Alternative A numbers are guesses, not measurements.

| Metric         | Score 0-10         | Measured value / evidence                                                                                                                                                                                                                                                                      | What would make it 10                                                                                    |
| -------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| DX             | 8 · A: 8 (guess)   | One line per part (`.class("users", UserRepo)`). Type errors read as sentences. I measured these with `tsc`: `'(new (deps: { db: Db; }) => Repo) & "provide db before repo"'`, `"db is already provided: prefix it, or override() it in tests"`. `override` is typed against the public shape. | Fewer ownership rules to learn (ALT-5).                                                                  |
| HX             | 7 · A: 8 (guess)   | Ownership is explained in a table plus three dense paragraphs (`README.md#L41-L52`). A user must hold `dispose` option + `own` + `defer` + identity dedupe + the cross-container caveat.                                                                                                       | One sentence: "class and factory results close by their own disposer; anything else uses `defer`."       |
| Naming         | 7 · A: 8.5 (guess) | `Registry`, `Container`, `value`, `class`, `factory`, `include`, `override` and `needs` are standard. Problems: `Scope` clashes with "There are no request scopes" (`README.md#L172`), and `Own<V>` names an options bag.                                                                      | Rename `Scope` to `Setup`. Delete `Own`.                                                                 |
| Readability    | 7 · A: 8 (guess)   | `container.ts` has 506 lines. About 45 lines of type-level code. 17 of them (`#L77-L93`: `Target`, `Renamed`, `Collide`, `IncludeError`) exist only for `rename`.                                                                                                                              | Remove the rename types and the runtime Proxy.                                                           |
| White label    | 8 · A: 8 (guess)   | The core has no framework or runtime coupling. Elysia appears only in recipes. `process` is used only in the `/main` subpath. `run` never touches `process`.                                                                                                                                   | Move `run` and `runMain` to their own package (ALT-8). Small gain.                                       |
| Interface      | 7 · A: 8 (guess)   | Removing objects with `.dispose` can go through 5 paths: the default disposer, `{dispose: fn}`, `{dispose:false}`, `own`, `defer`. `include` has a second, rarely used mode (`rename`).                                                                                                        | One closing path per need. `include(module)` takes only a module.                                        |
| Clarity        | 7 · A: 8 (guess)   | `README.md#L52`: "If the factory returns that value, it closes once, by the factory's `dispose` option; otherwise by its own disposer." That is a rule that combines two features.                                                                                                             | Remove the `dispose` option so the combination disappears.                                               |
| Low complexity | 5 · A: 7 (guess)   | `container.ts` source: 506 lines. Inside it: a rename Proxy view with a documented hole (`#L260`), an `Owner.adoptLater` callback that sets cleanup policy after the factory returns (`#L315-L319`, `#L369-L371`), and `in out` variance.                                                      | Alternative A deletes `compose`, `renamed`, the Proxy, `adoptLater`/`policy` and 4 `options` parameters. |
| Tree shaking   | 7 · A: 7.5 (guess) | Importing only `Registry`: **3940 B min / 1725 B gz** (measured). The same file without rename: **3620 / 1594**. Without rename and the `Own` option: **3576 / 1580**. All verbs are methods of one class, so none can be shaken out. That is acceptable at this size.                         | Users who never rename should not pay for the rename code (−131 B gz).                                   |

## Findings

### ALT-1, Major: Alternative A "Subtract" (recommended)

- Scope: `packages/di/src/container.ts#L159-L171`, `#L243-L271`, `#L17-L25`
- Finding: The design trades **module reuse against simplicity** (rename) and **leak safety against predictability** (the `dispose` options). The library already has what it needs to resolve both trade-offs without these features:
  - A started `Container` is itself an `AsyncDisposable` value. A factory can return one, and the host then owns it.
  - `defer` already covers custom cleanup.
- Evidence: I checked this with `bun` and `tsc` in `/tmp`. A child registry returned by a factory gives separate instances and closes in reverse order: output `replica main` / `[ "close replica", "close main" ]`, with 0 type errors. The consumer never uses `rename`, `defer` or `{dispose}` (searched `examples/clean-architecture/src`).
- Fix: `[BREAKING]`

```ts
const usersModule = Registry.needs<{ db: Database }>().class("users", UserRepo);

const registry = new Registry()
  .value("url", "db://prod")
  .factory("db", async (deps, { signal, own }) => {
    const db = own(new Database(deps));
    await db.migrate(signal); // a throw still closes db
    return db;
  })
  .factory("socket", (_d, { defer }) => {
    // was { dispose: (s) => s.end() }
    const s = openSocket();
    defer(() => s.end());
    return s;
  })
  .include(usersModule) // no rename argument
  .factory("replica", (_d, { signal }) =>
    // was include(usersModule, { db: …, users: … })
    new Registry()
      .value("url", "db://replica")
      .class("db", Database)
      .include(usersModule)
      .start({ signal }),
  );

await using c = await registry.override("db", fakeDb).start();
c.get("users");
c.get("replica").get("users");
```

- Gains:
  - Complexity: about 60 source lines and 17 type lines go.
  - Tree shaking: −131 B gz.
  - Clarity: one closing rule.
  - Interface: `include` does one thing.
  - Readability: the Proxy hole and its README caveat (`#L39`) go.
- Losses:
  - A module mounted twice is reached in two steps: `c.get("replica").get("users")`.
  - A factory that returns an external disposable it must not close loses `{dispose:false}`. Workaround: `.value`, or wrap the object.
- Secondary trade-off (Segmentation): child containers are separate graphs, so a child cannot read host keys unless they are passed in explicitly.

### ALT-2, Major: Alternative B "Declared graph" (object literal + interface)

- Scope: `packages/di/src/container.ts#L52-L76` (`SingleKey`, `NewKey`, `Unmet` per step)
- Finding: The chain gets the order and duplicate checks only by growing a type step by step. That cost grows quadratically. A declared interface makes duplicate keys impossible in plain TypeScript and keeps checking linear.
- Evidence: `tsc` check time, measured on generated chains: 50 keys → 0.011 s, 100 → 0.040 s, 200 → 0.170 s (20k / 37k / 69k instantiations).
- Fix: `[BREAKING]`

```ts
interface App {
  url: string;
  db: Database;
  users: UserRepo;
}
const app = graph<App>({
  url: value("db://prod"),
  db: factory(async ({ url }, { signal, own }) => {
    const db = own(new Database({ url }));
    await db.migrate(signal);
    return db;
  }),
  users: UserRepo, // class shorthand
});
await using c = await app.start({ override: { db: fakeDb } });
c.get("users");
```

- Gains: no `SingleKey`/`NewKey`; duplicate keys are impossible; checking stays linear; renaming an interface member may follow some call sites (guess, not verified).
- Losses:
  - Every key is declared twice (interface + object), which costs DX and HX.
  - **"provide db before repo" is no longer a compile-time error**. Out-of-order keys become a runtime error, or need a runtime topological sort.
  - `Registry.needs` turns into `Pick<App, …>` written by hand.
- Secondary trade-off (Inversion): the order logic moves from the compiler to runtime, so traces get harder to read.
- Verdict: loses. The measured type-check cost does not justify losing the compile-time order check.

### ALT-3, Major: Alternative C "Plain assembly" (ideal final result, not recommended now)

- Scope: whole package
- Finding: The platform already has `AsyncDisposableStack`, and TypeScript's own scoping gives duplicate-key errors. A ~600-byte `assemble()` would make most of the type-level code unnecessary.
- Evidence:
  - I built a prototype in `/tmp`: **599 B min / 383 B gz**, against 3940 / 1725.
  - `tsc` flags a direct use before declaration (`TS2448 Block-scoped variable 'db2' used before its declaration`).
  - It does **not** flag the same use inside a `slot(() => …)` closure. There it fails at runtime with a temporal dead zone error (verified).
- Fix: `[BREAKING]`

```ts
const app = assemble(async ({ own, defer, signal, slot }) => {
  const url = "db://prod";
  const db = await slot("db", async () => {
    const db = own(new Database({ url }));
    await db.migrate(signal);
    return db;
  });
  const users = slot("users", () => new UserRepo({ db }));
  return { url, db, users }; // a module = a plain function
});
await using c = await app.start({ override: { users: fakeUsers } });
c.deps.users;
```

- Gains: complexity, tree shaking (−78%), white label, clarity, native refactoring (variables).
- Losses:
  - The `.class("x", X)` shorthand goes. The consumer's 17 one-liners become explicit `new X({ a, b, c })` calls, so DX drops.
  - Each key is named three times (slot key, variable, returned property). Only a runtime check links them.
  - Order is checked only at runtime inside closures.
- Secondary trade-off (Cheap dispensables): no typed module contract, and the wiring gets long as the graph grows.

### ALT-4, Major: `rename` costs every user for a feature the real consumer does not use

- Scope: `packages/di/src/container.ts#L159-L171`, `#L243-L271`, `#L77-L93`; `README.md#L39`
- Finding: The rename feature needs a Proxy deps view with a documented hole, a mapping `compose` function, and 4 conditional types. The child container (ALT-1) or an alias factory `.factory("db", ({ primaryDb }) => primaryDb)` covers the same need with existing features. The identity dedupe already prevents a double close for the alias.
- Evidence: `#L260` "shortcut: reads and `in` only, a spread or Object.keys sees nothing". Bundle measured 1725 → 1594 B gz without it. Test usage only: `container.test.ts#L870` and `#L888`.
- Fix: Delete the `rename` parameter and its types. Add a "mount twice" recipe that uses a child container. `[BREAKING]`

### ALT-5, Major: Five ways to close a value; the rules combine

- Scope: `packages/di/src/container.ts#L17-L25`, `#L315-L319`, `#L369-L371`; `README.md#L41-L52`
- Finding: Safety (never leak, never close twice) is bought with rules users must learn. The `dispose` option on 4 verbs interacts with `own`, with the returned value, and with sharing across containers.
- Evidence: `README.md#L50`: "Sharing an object across two containers needs `{ dispose: false }` on one side, or both close it." `#L52`: "If the factory returns that value, it closes once, by the factory's `dispose` option; otherwise by its own disposer."
- Fix: Remove the `Own` option from `value`, `class`, `factory` and `override`. New rule: "`class` and `factory` results close by their own disposer; `value` and `override` never close; any other cleanup uses `defer`; `own` is for protection during init." `adoptLater` and `policy` disappear. Runtime size drops only by about 44 B. The gain is in the rules. `[BREAKING]`

### ALT-6, Major: `Scope` names something the library says it does not have

- Scope: `packages/di/src/container.ts#L3-L15`; `README.md#L172`
- Finding: In DI vocabulary, "scope" means a lifetime scope (request or transient). Here it is the factory's setup kit, and the README separately says "There are no request scopes."
- Evidence: `export interface Scope { readonly signal; readonly defer; readonly own }`. The second sentence is `README.md#L172`.
- Fix: Rename to `Setup` (`factory(key, (deps, setup) => …)`) and update the README terms. `[BREAKING]`

### ALT-7, Nit: The abort-detection rule is written twice

- Scope: `packages/di/src/main.ts#L614-L617`, `packages/di/src/container.ts#L389-L395`
- Finding: `serveOnce` repeats `isAbort` inline. If the two copies drift, `start` and `serve` will disagree on what counts as a clean stop.
- Evidence: both test `signal.aborted && (error === signal.reason || error?.name === "AbortError")`.
- Fix: Use one internal helper. Each entry point imports it, so tree shaking is unaffected.

### ALT-8, Nit: `run`/`runMain` is a separate concern inside a DI package

- Scope: `packages/di/src/main.ts#L537-L668`
- Finding: The `/main` subpath already keeps it out of the bundle (`Registry` import contains no `run` code). It still ties the package name and docs to process lifecycle. The `(shutdown) => registry` source form is also a second way to build a registry.
- Evidence: `RunSource<P> = Registry<{}, P> | ((shutdown) => Registry<{}, P>)`.
- Fix: Optionally move it to its own package (e.g. `@elysian/run`). Cost: one more package to version. Low priority.

### ALT-9, Nit: The type-check limit in the README has no number

- Scope: `packages/di/README.md#L295`
- Finding: "Very long chains slow type-checking" is true but mild. This is a built-in limit of accumulating generics, not something to redesign around.
- Evidence: 200 keys → 0.170 s check, roughly quadratic (measured above).
- Fix: State the measured number (e.g. "about 0.2 s at 200 keys") so users do not split modules early.

## Top 3 improvements

1. Delete `rename` and document child containers or alias factories (ALT-4). Low complexity 5→6.5, tree shaking −131 B gz, readability +1.
2. Reduce closing to the value's own disposer, plus `defer`, plus `own`; drop the `Own` options (ALT-5). HX 7→8, clarity 7→8, interface 7→8.
3. Rename `Scope` to `Setup` (ALT-6). Naming 7→8.

## Keep

- Type errors that read as sentences ("provide db before repo", "db is already provided: …"). This already resolves the type-safety vs readable-errors trade-off.
- Registration order as dependency order, with start that can be aborted, rolls back, and disposes in reverse through `AsyncDisposableStack`.
- `run` never touches `process`, and `runMain` is kept out of the core bundle in the `/main` subpath.

Not checked: Deno runtime behaviour, how `.d.ts` output changes after the removals, and the `tsrs` checker (I measured with `tsc`). Risk: Alternative A drops `{dispose:false}` from factories. A factory that returns an external disposable would then need `.value` or a wrapper. Confirm nobody needs that before you delete it.
