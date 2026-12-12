## Scorecard

| Metric            | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | What would make it 10                                                                                                                                              |
| ----------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| NR-public-names   | 6          | I checked 23 public names, and a newcomer would guess about 15.5 of them right (**~67%**). **Misses:** `Graph` (it has no edges or graph API; it is a started key map), `use` (Elysia's `.use` means something else), `call` (reads as `Function.prototype.call` or "invoke g"), `ResolutionError` (it also covers init, dispose and lifecycle failures, and the API never says "resolve"), the `order` reason, the `locked` reason (it means "disposed"). **Half misses:** `Container` (it is the builder, but DI readers expect the thing you `get` from), `GraphOf` (inherits the `Graph` problem), the `construct` reason (factories hit it too). **Hits:** `value`, `class`, `factory`, `override`, `start`, `get`, `dispose`, `needs`, `runMain`, `onInit`, `missing`, `duplicate`, `init`, `dispose` (the reason). `.class` is a reserved word, but it is legal as a member name and reads clearly, so it counts as a hit. | Builder and started-container names match the DI convention, `include` instead of `use`, `inject` instead of `call`, and error reasons that say what the user did. |
| NR-internal-names | 5          | I checked 20 internal names, and about 10.5 of them guess right (**~52%**). **Misses:** `Shape`, `Dispose` (a disposer _function_ type), `One`, `New`, `run`, `#then` (Promise vocabulary on a builder), `#open`, `describe` (the same word as the `bun:test` `describe` in the sibling test file). **Half misses:** `Step`, `boot`, `seen`. **Hits:** `Lifecycle`, `Provider`, `Link`, `Managed`, `Entry`, `Clash`, `Unmet`, `building`, `#collect`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Each name states its role, for example `PublicShape`, `Disposer`, `SingleLiteral`, `#append` (full list in NR-10).                                                 |
| NR-readability    | 5          | **Longest function:** `boot()` has **104 LOC** (`container.ts#L187-L290`), with an inner closure `run` of **34 LOC** (L216-L249). **Max nesting:** **5** (function → `try` → `for` → `if` → `run(…, () => {…})`, L251-L272). `boot` has 6 ternaries, one of them nested 3 deep (L205-L212), 4 `if`s, 2 loops and 2 try/catch. Two closures (the getter and `run`) share the mutable `let building`. **Comments:** 20 line comments in 388 lines, and 7 of them explain type tricks (L3-L5, L20, L54, L68, L357). **Time to understand `boot()`:** about 10-15 minutes for a senior reader `[INFERENCE: my own read-through]`.                                                                                                                                                                                                                                                                                                     | No function over about 25 LOC, nesting of 3 or less, no nested ternaries, and shared state passed explicitly rather than captured.                                 |
| NR-consistency    | 5          | **One object, two names:** in `main.ts#L35-L37` it is called both `builder` and `container`. **One state, two words:** reason `locked` vs message `"graph disposed"`. **Three words for one failure:** reason `construct`, message `"provider threw"`, README "constructor or factory". **Generic parameters:** `Q` on `Container` and `P` on `Graph` mean the same "provided keys". The README's central concept is the "module", but no public name contains `module`.                                                                                                                                                                                                                                                                                                                                                                                                                                                          | One word per concept across the API, error reasons, messages and README.                                                                                           |

## Findings

### NR-1, Major

- **Scope:** `packages/di/src/container.ts#L64-L72`, `packages/di/src/container.ts#L330-L331`, `packages/di/src/main.ts#L35-L37`
- **Finding:** The names `Container` and `Graph` are swapped relative to the DI convention. In awilix, tsyringe and inversify, a "container" is the thing you resolve from. Here `Container` is an immutable builder, and the resolvable object is `Graph`, which has no graph API. The code itself cannot pick one name for the builder.
- **Evidence:**
  - `const container = typeof builder === "function" ? builder(shutdown) : builder;` (main.ts L35-L37).
  - JSDoc L66: `Immutable builder of a typed graph`.
  - JSDoc L61: `The graph builder.start() resolves to`.
  - README L10: `an immutable Container builder`.
  - README quick start: `function createContainer(...)` returns the builder, and `GraphOf<ReturnType<typeof createContainer>>`.
- **Fix:** [BREAKING] Rename the builder to `Registry` (or `Blueprint`), rename `Graph` to `Container`, and rename `GraphOf` to `ContainerOf`:
  ```ts
  const registry = new Registry().value("config", c).class("db", Database);
  const container = await registry.start({ signal });
  type AppContainer = ContainerOf<typeof registry>;
  const todos = Registry.needs<{ db: Db }>().class("todos", Todos);
  ```

### NR-2, Major

- **Scope:** `packages/di/src/container.ts#L119-L130`
- **Finding:** `use(module)` has the same name as Elysia's `.use(plugin)`. The README puts both in the same expressions, so the reader has to work out which `use` means which.
- **Evidence:**
  - README quick start: `new Elysia().use(g.call(({ createTodo }) => …))` next to the container's `.use(todosModule)`.
  - README NestJS table, `@Module` row: "applied with `.use()`".
  - README NestJS table, `@UseGuards` row: "`.use(guard(dep))` inside a `g.call` controller".
- **Fix:** [BREAKING] Rename it to `include(module)`, which avoids both Elysia and the middleware connotation: `new Registry().class("db", Db).include(todosModule)`.

### NR-3, Major

- **Scope:** `packages/di/src/container.ts#L357-L367`
- **Finding:** `g.call(fn)` reads as "invoke g" or as `Function.prototype.call`. What it does is inject the deps object into `fn`. `inject` is the verb DI readers know.
- **Evidence:**
  - JSDoc: `Calls fn with the deps object; for controllers: app.use(g.call(todosController))`.
  - README: `g.call(({ logger, createTodo }) => new Elysia()…)`.
- **Fix:** [BREAKING] Rename it to `inject(fn)`. The `this: Graph<NoInfer<D>>` trick stays unchanged: `app.use(container.inject(todosController))`.

### NR-4, Major

- **Scope:** `packages/di/src/errors.ts#L10-L30`
- **Finding:** `ResolutionError` is also thrown for failures that are not resolution: `init`, `dispose`, and `locked` after disposal. The API has no "resolve" step anywhere. Its `path` field suggests a dependency chain, but it holds either one key or a `[reader, readKey]` pair.
- **Evidence:**
  - `new ResolutionError("dispose", [key], \`dispose threw: …\`)` (container.ts L307-L313).
  - `new ResolutionError("locked", [], "graph disposed")` (L384-L385).
  - Only `order` produces two keys: `building === undefined ? [key] : [building, key]` (L205).
- **Fix:** [BREAKING] Rename the class to `ContainerError` (after NR-1) and rename `path` to `keys`. `detail` and `cause` stay as they are.

### NR-5, Major

- **Scope:** `packages/di/src/errors.ts#L1-L8`, `packages/di/src/container.ts#L256-L257`, `packages/di/src/container.ts#L384-L385`
- **Finding:** Three reason strings disagree with their own messages and with the README:
  - `locked` means "disposed".
  - `order` names a mechanism, not what the user did.
  - `construct` is the reason a _factory_ gets, while its message says "provider".
- **Evidence:**
  - `"locked"` comes with the message `"graph disposed"`, and the README table row reads "`get()` or `call()` on a disposed graph".
  - `run(key, "construct", "provider", …)` produces `construct: provider threw: …`.
  - README: "a constructor or factory threw".
- **Fix:** [BREAKING] Use `type ContainerErrorReason = "missing" | "duplicate" | "not-built" | "disposed" | "build" | "init" | "dispose"`, with message `build threw: …` derived from the reason (see NR-11).

### NR-6, Major

- **Scope:** `packages/di/src/container.ts#L187-L290`
- **Finding:** `boot()` is a 104-line function that does five jobs: placeholder deps, error wrapping, building, lifecycle adoption, and rollback. It nests 5 levels deep, and two closures mutate one shared `let building`. Its name also differs from the public `start`.
- **Evidence:** L251-L272: `try { for (…) { const [value] = "value" in provider ? [provider.value] : await run(…, () => provider.make(deps, signal)); … if ("make" in provider && value != null && !seen.has(value)) { …; await run(key, "init", "onInit", () => { … }) } … } }`.
- **Fix:** Use a stepdown layout. The top function reads like the README's "Start" paragraph, and each helper stays under 15 LOC:
  ```ts
  async function buildContainer(
    providers: Map<string, Provider>,
    signal: AbortSignal,
  ) {
    const cursor: Cursor = { building: undefined };
    const deps = createUnbuiltDeps(providers.keys(), cursor);
    const managed: Managed[] = [];
    const adopted = new Set<unknown>();
    try {
      for (const [key, provider] of providers) {
        const value = await provide(cursor, key, provider, deps, signal);
        markBuilt(deps, key, value);
        if (takesLifecycle(provider, value, adopted)) {
          managed.push({ key, value, dispose: provider.dispose });
          await attempt(cursor, key, "init", signal, () =>
            initialize(value, signal),
          );
        }
        if (isObjectLike(value)) adopted.add(value);
        signal.throwIfAborted();
      }
    } catch (error) {
      throw await rollback(managed, error);
    }
    return new Container(deps, managed);
  }
  ```

### NR-7, Nit

- **Scope:** `packages/di/src/container.ts#L202-L213`
- **Finding:** The placeholder getter builds its error from a 3-deep nested ternary inside a property descriptor inside a loop. Three distinct situations end up merged into one expression.
- **Evidence:**
  ```
  building === undefined
    ? `"${key}" is read before it is built`
    : key === building
      ? `"${key}" reads itself while it is built`
      : `"${key}" is read while "${building}" is built, but …`
  ```
- **Fix:** Extract the error into a function that keeps the same messages and keys:
  ```ts
  function notBuiltError(
    key: string,
    building: string | undefined,
  ): ResolutionError {
    if (building === undefined)
      return new ResolutionError(
        "order",
        [key],
        `"${key}" is read before it is built`,
      );
    if (building === key)
      return new ResolutionError(
        "order",
        [key, key],
        `"${key}" reads itself while it is built`,
      );
    return new ResolutionError(
      "order",
      [building, key],
      `"${key}" is read while "${building}" is built, but "${key}" is provided after it; provide "${key}" first`,
    );
  }
  ```
  The getter then becomes `get: () => { throw notBuiltError(key, cursor.building); }`.

### NR-8, Nit

- **Scope:** `packages/di/src/container.ts#L173-L182`
- **Finding:** `if (replace !== providers.has(key))` packs two rules into one boolean XOR, then splits them again with two ternaries keyed on `replace`. The reader has to evaluate a truth table.
- **Evidence:** `if (replace !== providers.has(key)) throw new ResolutionError(replace ? "missing" : "duplicate", [key], replace ? … : …)`.
- **Fix:** Write the two rules as two plain conditions:
  ```ts
  const provided = providers.has(key);
  if (replace && !provided)
    throw new ResolutionError(
      "missing",
      [key],
      `cannot override "${key}": it was never provided`,
    );
  if (!replace && provided)
    throw new ResolutionError(
      "duplicate",
      [key],
      `"${key}" is already provided; prefix keys by feature, or use override() in tests`,
    );
  ```

### NR-9, Nit

- **Scope:** `packages/di/src/container.ts#L69-L72`, `packages/di/src/container.ts#L331`, `packages/di/src/main.ts#L10`
- **Finding:** Users read the single-letter type parameters `N`, `Q`, `P` in hovers and in the positional annotations the README asks them to write. `Q` for "provides" cannot be guessed, and `Graph` calls the same thing `P`.
- **Evidence:**
  - `class Container<in out N extends object = {}, in out Q extends object = {}>`.
  - `class Graph<out P extends object>`.
  - README: `Container<{ logger: Logger }, { config: { url: string } }>`.
- **Fix:** Rename them to `Needs` / `Provides` everywhere (`Container<in out Needs, in out Provides>`, `Graph<out Provides>`, `runMain<Provides>`). This does not break runtime or types.

### NR-10, Nit

- **Scope:** `packages/di/src/container.ts#L3-L56`, `packages/di/src/container.ts#L159-L165`, `packages/di/src/container.ts#L195-L198`, `packages/di/src/container.ts#L320`, `packages/di/src/container.ts#L383`
- **Finding:** Several internal names need a comment or a read of the body before they make sense.
- **Evidence:** `type One<K>`, `type New<K, D>`, `type Shape<T>` (needs a 3-line comment), `type Dispose` (a function type with a verb name), `#then(step)` (Promise vocabulary), `#open()` (it throws when disposed), `describe(cause)`, `const run = async (…)`, `const seen = new Set()`.
- **Fix:** Rename as follows:

  | Current    | New                   |
  | ---------- | --------------------- |
  | `One`      | `SingleLiteral`       |
  | `New`      | `UnusedKey`           |
  | `Shape`    | `PublicShape`         |
  | `Dispose`  | `Disposer`            |
  | `#then`    | `#append`             |
  | `#open`    | `#depsUnlessDisposed` |
  | `describe` | `formatCause`         |
  | `run`      | `attempt`             |
  | `seen`     | `adopted`             |
  | `boot`     | `buildContainer`      |
  | `#collect` | `#flattenInto`        |

### NR-11, Nit

- **Scope:** `packages/di/src/container.ts#L216-L221`, `packages/di/src/container.ts#L256`, `packages/di/src/container.ts#L267`
- **Finding:** `run(key, reason, what, fn)` takes 4 positional parameters, and `what` repeats `reason` in a different word. That repetition is the source of the `construct` / "provider" mismatch in NR-5.
- **Evidence:** `run(key, "construct", "provider", …)` and `run(key, "init", "onInit", …)`.
- **Fix:** Drop `what` and derive the label from the reason: `const LABEL = { build: "build", init: "onInit" } as const;`, then `` `${LABEL[reason]} threw: ${formatCause(cause)}` ``.

## Top 3 improvements

1. Rename the builder to `Registry` and the started object to `Container` (with `ContainerOf`). This lifts NR-public-names from 6 to about 8 and NR-consistency from 5 to about 7, and removes the builder/container mix-up in `main.ts`.
2. Rename `use` to `include` and `call` to `inject`, and change the reasons to `not-built` / `disposed` / `build`. This removes the Elysia collision and three error-vocabulary mismatches, taking NR-public-names to about 9.
3. Split `boot()` into a stepdown top function plus helpers like `notBuiltError` and `attempt`. This brings NR-readability from 5 to about 8: longest function about 25 LOC, nesting 3.

## Keep

- The compile-time errors as plain-English literal types (`provide db before this module, with the type it needs`, `x is already provided: use override()`). This is excellent developer experience.
- The `value` / `class` / `factory` / `override` verbs with registration order as dependency order. They are guessable on first read.
- The structured error shape: a typed `reason` union, `cause`, and an `AggregateError` for rollback and dispose failures.

I scored naming and readability by reading the code only; I did not compile or run any of the proposed renames or the `boot` split. The "10-15 minutes to understand `boot()`" figure is my own estimate. Risk: the rename set breaks every README snippet and test, so all of them need to change in the same commit.
