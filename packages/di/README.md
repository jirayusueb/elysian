# elysian-di

Typed dependency injection for TypeScript services on Bun, Node 24+ and Deno.

You list providers in a `Registry` and call `start()` once. You get back a container. A container is a frozen object with one read-only property per key, and it disposes what it built, newest first. TypeScript checks the wiring. A missing key, a wrong type or a duplicate key is a compile error with a sentence that names the fix.

There are no decorators, no `reflect-metadata`, no codegen, no build step and no runtime dependencies. It works with any framework.

```ts
import { Registry } from "elysian-di";

class Greeter {
  constructor(readonly deps: { name: string }) {}
  hello = () => `hello ${this.deps.name}`;
}

await using container = await new Registry()
  .value("name", "world")
  .class("greeter", Greeter)
  .start();

console.log(container.greeter.hello()); // hello world
```

**Contents.** [Install](#install) · [Concepts](#concepts) · [Split an app into modules](#split-an-app-into-modules) · [Clean up resources](#clean-up-resources) · [Test with fakes](#test-with-fakes) · [Run a server](#run-a-server) · [Use with Elysia](#use-with-elysia) · [A complete app](#a-complete-app) · [Publish a module](#publish-a-module) · [API](#api) · [Runtime errors](#runtime-errors) · [Type errors](#type-errors) · [Limits](#limits)

## When to use it

Hand wiring with `AsyncDisposableStack` is enough for a small app. This library adds three things on top of that.

- Test overrides that keep the build order.
- A compile error when a module needs a key that its host does not provide.
- Coded errors (`ContainerError.code`) for start and dispose failures, with a rollback that leaks nothing.

It has one lifetime, a single instance per key per `start()`. If you need lazy providers, transient providers or scopes, use [iti](https://github.com/molszanski/iti), [typed-inject](https://github.com/nicojs/typed-inject) or [awilix](https://github.com/jeffijoe/awilix).

## Install

```sh
bun add elysian-di   # or npm i, pnpm add, deno add
```

Requirements:

- TypeScript 5.5 or later. Versions 5.5 to 7.0 are tested.
- `lib: esnext`, plus `dom` or `@types/node` for `AbortSignal`.
- `strictNullChecks` on or off. The errors read the same.

Only `tsc` checks the wiring. Bun and Deno do not type-check, so run `tsc` in CI.

## Concepts

A **registry** is an immutable list of providers. Each method returns a new registry.

A **key** is a string literal that names one dependency, such as `"db"`.

A **provider** builds the value for one key. There are three kinds.

| Method                       | Builds                                                   | The container disposes it |
| ---------------------------- | -------------------------------------------------------- | ------------------------- |
| `.value(key, value)`         | nothing, it uses `value` as is                           | no                        |
| `.class(key, Cls)`           | `new Cls(deps)`                                          | yes                       |
| `.factory(key, (deps) => v)` | the awaited return value, so the function may be `async` | yes                       |

The **deps object** is the one argument a class or factory receives. Its property names are the keys it reads. `constructor(readonly deps: { db: Db })` reads `"db"`.

A **container** is what `start()` resolves to. It has one read-only property per key and a hidden `[Symbol.asyncDispose]`. The disposer is not enumerable, so a spread or `ContainerOf` does not carry it. Only the code that started a container can dispose it.

**Needs** are the keys a registry reads but does not provide. A registry with needs cannot start. It is a **module**, and a **host** registry provides its needs and adds it with `.include(module)`.

### Build order and lifetime

- Each `start()` builds every key once. Every reader of a key gets the same object. Two `start()` calls build two separate containers.
- Keys build in the order you register them. Dispose runs in reverse, so a reader is disposed while the keys it reads are still open.
- A provider sees only the keys built before it. It gets a shallow copy of them, so it cannot add, replace or delete keys that other providers see. It can still mutate a shared object.

The position of the key a provider reads decides the result:

| The key a provider reads is...      | Result                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------ |
| provided by an earlier provider     | It works.                                                                      |
| provided nowhere in the registry    | It becomes a need. The host must provide it.                                   |
| provided later in the same registry | A type error at the later provider (`k is already a need (read or declared)`). |

At runtime a class receives every earlier key, not only the ones in its type. To give a third-party class only some keys, wrap it in `factory()` and pick them.

Two readers of the same need intersect their types, and the host must provide a value that satisfies both. A typo in a deps property is a type error on the `.start()` line, because the registry now has a need that nothing provides.

## Split an app into modules

A module is a plain `new Registry()`. Use two kinds.

- A **shared module** provides keys that many features read, such as `db` or `logger`. The host includes it once, before the features.
- A **feature module** reads shared keys as needs and provides keys prefixed with the feature name, such as `usersRepo`.

Feature modules do not include shared modules. Modules can include other modules. Include a module after the keys it needs.

A module gets its needs in one of three ways:

```ts
import { Registry } from "elysian-di";

class Database {}
class Repo {
  constructor(readonly deps: { db: Database }) {}
}

const sharedModule = new Registry().class("db", Database);

// 1. Declared. Every provider after it sees `db` typed, so the factory needs no annotation.
const reportsModule = new Registry<{ db: Database }>().factory(
  "reports",
  ({ db }) => new Repo({ db }),
);

// 2. Inferred from a class constructor.
const usersModule = new Registry().class("users", Repo);

// 3. Inferred from an annotated factory.
const ordersModule = new Registry().factory(
  "orders",
  ({ db }: { db: Database }) => new Repo({ db }),
);

const app = new Registry()
  .include(sharedModule) // once, in the host
  .include(reportsModule)
  .include(usersModule)
  .include(ordersModule);
```

An unannotated factory in a module with no declared needs cannot read `db`. TypeScript reports `Property 'db' does not exist on type 'Readonly<{}>'`.

Keys are unique across the whole registry, so prefix them by feature (`usersRepo`, `ordersRepo`). `include` cannot rename a key. If a module needs `db` and the host calls it `primaryDb`, add an alias before `include()`:

```ts
.factory("db", ({ primaryDb }) => primaryDb)
```

The alias does not dispose the object a second time. The container disposes it once, under `primaryDb`.

### Pick a module at runtime

`include(prod ? redis : memory)` needs what both modules need and provides what either one provides. When both provide the same key with the same interface type, the container has that key whichever you pick:

```ts
import { Registry } from "elysian-di";

declare const prod: boolean;
type Cache = { name: string };

const redis = new Registry().factory("cache", (): Cache => ({ name: "redis" }));
const memory = new Registry().factory("cache", (): Cache => ({
  name: "memory",
}));

await using c = await new Registry().include(prod ? redis : memory).start();
c.cache.name;
```

If the two modules provide different keys, the container type is a union. Narrow it with `"k" in c`.

## Clean up resources

The container disposes every `class` and `factory` result that has a `[Symbol.asyncDispose]` or `[Symbol.dispose]` method. It never disposes a `value` or an `override`. Those are borrowed.

| You have                                                | Use                 | What the container does                          |
| ------------------------------------------------------- | ------------------- | ------------------------------------------------ |
| A `class` or `factory` result with its own disposer     | nothing             | Disposes it.                                     |
| A resource without a disposer, or a custom cleanup step | `context.defer(fn)` | Runs `fn` at dispose, and also when start fails. |
| A resource a factory opens before a step that can throw | `context.own(x)`    | Disposes `x`, even if the factory throws later.  |
| An object shared with other containers                  | `.value(key, x)`    | Nothing.                                         |

The second argument of a factory is its context, `{ signal, defer, own }`:

```ts
.factory("db", async ({ dbUrl }, { signal, own }) => {
  const db = own(new Db(dbUrl)); // disposed even if migrate throws
  await db.migrate(signal);
  return db;
})
```

- `signal` aborts when the start is stopped by its own `signal` option, or when any other key fails. Its reason is then the `ContainerError`. Pass it to connect calls so they end early. It never aborts after `start()` resolves.
- `defer` and `own` work only while the factory runs. A later call throws a `TypeError`.
- For a task that needs a signal after start, make your own controller and abort it at dispose: `const ac = new AbortController(); defer(() => ac.abort());`.

An object is disposed at most once per container. A start is all or nothing. If it fails, the container disposes everything it built before it rejects. See [Runtime errors](#runtime-errors).

Dispose with `await using container = await registry.start()`, or call `await container[Symbol.asyncDispose]()` yourself. Keys stay readable after dispose, and nothing guards a disposed resource.

## Test with fakes

### Unit tests

A unit test needs no container. Pass fakes in the deps object:

```ts
new CreateTodo({ todos: { add: (title) => added.push(title) } });
```

Type deps as interfaces or `Pick<Todos, "add">`, so a small fake compiles.

### One module alone

Provide the module's needs with `.value`, then include it:

```ts
import { Registry } from "elysian-di";

class Db {
  query = () => "real";
}
class Todos {
  constructor(readonly deps: { db: Db }) {}
  load = () => this.deps.db.query();
}
const todosModule = new Registry().class("todos", Todos); // needs db

const c = await new Registry()
  .value("db", { query: () => "fake" })
  .include(todosModule)
  .start();
c.todos.load(); // "fake"
```

A `.value` fake must match the full type of the need. A class with `#private` fields fails with `db has the wrong type for this module`. Type the need as an interface or `Pick<Db, "query">`, or use `override`.

### Replace a key with `override`

Call `.override(key, fake)` before `start()`. The fake must have the public shape of the key's type, which means every public member, data fields included. It does not need `#private` members or the disposers. The key keeps its place in the build order, so every later reader gets the fake.

```ts
import { Registry } from "elysian-di";

class Database {
  readonly #url = "db://prod";
  log: string[] = []; // a public field, so the fake needs it too
  query(): string {
    return this.#url;
  }
}

const registry = new Registry().class("db", Database);
const container = await registry
  .override("db", { log: [], query: () => "fake" })
  .start();
container.db.query(); // "fake"

// When the provider returns an interface, the fake needs only that interface.
interface DbPort {
  query(): string;
}
const slim = new Registry().factory("db", (): DbPort => new Database());
slim.override("db", { query: () => "fake" });
```

Tips:

- To test an entry point, start its registry with overrides inside `await using`. See [A complete app](#a-complete-app).
- To start several containers in one test, collect them in an `AsyncDisposable[]` and dispose them newest first in `afterEach`.
- Give config values a type. A `const` with `as const` keeps literal types, and an override must then match those literals. Write `.value("cfg", cfg as Config)` instead.

## Run a server

The package never touches `process`. Your entry point owns the signals, and passes an `AbortSignal` to `start()`.

Make the server the **last key**. Dispose runs newest first, so the server stops before the keys it reads close. A key added after the server would start after the server already listens.

```ts
import { Registry } from "elysian-di";

const registry = new Registry().value("greeting", "hello");

const stop = new AbortController();
const signals = ["SIGTERM", "SIGINT"];
const onSignal = () => {
  // Remove both handlers, so a second signal of either kind ends the process.
  for (const name of signals) process.off(name, onSignal);
  stop.abort();
};
for (const name of signals) process.on(name, onSignal);

await using container = await registry
  .factory("server", ({ greeting }, { defer }) => {
    const server = Bun.serve({
      port: 3000,
      fetch: () => new Response(greeting),
    });
    defer(() => server.stop()); // waits for in-flight requests
    return { port: server.port };
  })
  .start({ signal: stop.signal });

if (!stop.signal.aborted)
  await new Promise((resolve) =>
    stop.signal.addEventListener("abort", resolve, { once: true }),
  );
```

The factory returns `{ port }` and not the Bun server. A Bun server has its own `[Symbol.dispose]`, which is `stop(true)` and drops in-flight requests. The container would call it. `defer(() => server.stop())` lets the requests finish instead. An Elysia app has no disposer, so its factory can return the app.

What happens:

| Event                      | Result                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| A key fails to build       | Start rolls back and rejects with a `ContainerError`. Uncaught, the runtime prints it and exits 1. |
| A signal arrives mid-start | Start rolls back and rejects with code `aborted`. Exit code 1 unless you catch it.                 |
| A signal after start       | The script ends. `await using` disposes the container. The server drains, then its deps close.     |
| A second signal            | The OS default runs and ends the process at once, because the first signal removed both handlers.  |

There is no stop timeout. If a disposer hangs, a second signal or your orchestrator's `SIGKILL` ends the process.

## Use with Elysia

With [Elysia](https://elysiajs.com), build the app inside the last factory and pass the container to each controller. `ContainerOf<typeof registry>` is the container type, keys only and no disposer. It also accepts a function that returns a registry, sync or async.

```ts
import { Registry, type ContainerOf } from "elysian-di";
import { Elysia, t } from "elysia";

class Db {
  rows: string[] = [];
}
class CreateTodo {
  constructor(readonly deps: { db: Db }) {}
  run = (title: string) => this.deps.db.rows.push(title);
}

const registry = new Registry().class("db", Db).class("createTodo", CreateTodo);
type AppContainer = ContainerOf<typeof registry>;

const todosController = ({ createTodo }: Pick<AppContainer, "createTodo">) =>
  new Elysia().post(
    "/todos",
    { body: t.Object({ title: t.String() }) },
    ({ body }) => createTodo.run(body.title),
  );

const createApp = (c: AppContainer) => new Elysia().use(todosController(c));

export const server = registry.factory("server", (c, { defer }) => {
  const app = createApp(c).listen(3000);
  defer(() => app.stop());
  return app; // Elysia has no disposer, so returning the app is safe
});
```

Start `server` with a signal as in [Run a server](#run-a-server). A controller typed `Pick<AppContainer, "createTodo">` also accepts the whole container.

## A complete app

Three files. `app.ts` wires a database with async setup, a logger and a feature module. `app.test.ts` replaces the database. `main.ts` adds a last key and runs until a signal.

```ts
// app.ts
import { Registry } from "elysian-di";

export class Logger {
  info = (message: string) => console.log(message);
}
export class Db {
  constructor(readonly url: string) {}
  migrate = async (_signal: AbortSignal) => {};
  query = (sql: string): string[] => [sql];
  async [Symbol.asyncDispose]() {}
}

const shared = new Registry()
  .value("dbUrl", "db://app")
  .class("logger", Logger)
  .factory("db", async ({ dbUrl }, { signal, own }) => {
    const db = own(new Db(dbUrl)); // disposed even if migrate throws
    await db.migrate(signal);
    return db;
  });

class Users {
  constructor(readonly deps: { db: Db; logger: Logger }) {}
  list = () => this.deps.db.query("select * from users");
}
const users = new Registry<{ db: Db; logger: Logger }>().class("users", Users);

export const app = shared.include(users);
```

```ts
// app.test.ts
import { expect, test } from "bun:test";
import { app } from "./app";

test("lists users from the fake db", async () => {
  const fake = { url: "", migrate: async () => {}, query: () => ["fake"] };
  await using container = await app.override("db", fake).start();
  expect(container.users.list()).toEqual(["fake"]);
});
```

```ts
// main.ts
import { app } from "./app";

const stop = new AbortController();
const signals = ["SIGTERM", "SIGINT"];
const onSignal = () => {
  // Remove both handlers, so a second signal of either kind ends the process.
  for (const name of signals) process.off(name, onSignal);
  stop.abort();
};
for (const name of signals) process.on(name, onSignal);

await using container = await app
  .factory("ticker", ({ users, logger }, { defer }) => {
    const timer = setInterval(
      () => logger.info(`${users.list().length}`),
      1000,
    );
    defer(() => clearInterval(timer)); // the last key, so it stops first
    return timer;
  })
  .start({ signal: stop.signal });

if (!stop.signal.aborted)
  await new Promise((resolve) =>
    stop.signal.addEventListener("abort", resolve, { once: true }),
  );
```

## Publish a module

A module that other apps include is a **vendor module**. Follow these rules.

- Prefix every key the module provides or needs with the vendor name (`stripe`, `stripeLogger`), so it cannot collide with host keys.
- Never provide a shared key such as `logger` or `db`. Need a prefixed key, and let the host alias it in one line.
- Export a function that takes options and returns a module with one facade key.
- Wrap third-party classes in `factory()`. A class receives every earlier host key, not only the ones it declares.
- List `elysian-di` in `peerDependencies`, not `dependencies`. With two copies of the package, `include` is a type error and throws a `TypeError`.

```ts
import { Registry } from "elysian-di";

interface Logger {
  info(message: string): void;
}
class StripeSdk {
  constructor(readonly options: { apiKey: string }) {}
  charge = (cents: number) => cents;
}

export const stripeModule = (options: { apiKey: string }) =>
  new Registry<{ stripeLogger: Logger }>().factory(
    "stripe",
    ({ stripeLogger }) => {
      const sdk = new StripeSdk(options);
      return {
        charge: (cents: number) => {
          stripeLogger.info(`charge ${cents}`);
          return sdk.charge(cents);
        },
      };
    },
  );

const app = new Registry()
  .value("logger", { info: console.log })
  .factory("stripeLogger", ({ logger }) => logger)
  .include(stripeModule({ apiKey: "sk_test" }));
```

To type-test a module, include it in a host that provides its needs. A key clash shows only when a host includes the module. A function that takes any registry types its parameter `Registry<any, any>`. A bare `Registry` accepts only an empty registry. Do not subclass `Registry`, because the chain does not keep the subclass.

### Let the host wrap the client

A host cannot provide a key that a module already provides, so it cannot decorate that key. If the host must wrap the client, ship two modules. One provides `stripeClientRaw`. The other needs `stripeClient`. The host provides the wrapped key between them.

```ts
import { Registry } from "elysian-di";

class StripeSdk {
  charge = (cents: number) => cents;
}

export const stripeClientModule = new Registry().factory(
  "stripeClientRaw",
  () => new StripeSdk(),
);
export const stripeChargeModule = new Registry<{
  stripeClient: StripeSdk;
}>().factory("stripeCharge", ({ stripeClient }) => stripeClient.charge);

const wrap = (sdk: StripeSdk): StripeSdk => ({
  charge: (cents) => sdk.charge(cents) + 1,
});
const host = new Registry()
  .include(stripeClientModule)
  .factory("stripeClient", ({ stripeClientRaw }) => wrap(stripeClientRaw))
  .include(stripeChargeModule);
```

### Isolate an untrusted module

Two vendors may need the same key name with different types, or you may not want a module to see every host key. Start a child container inside a factory, and follow three rules. Pass it through `own`, pass `{ signal }`, and return a facade instead of the child.

The child sees only the keys you give it. `own` makes the host dispose the child at the position of `payments`. The host sees only `charge`, and cannot override the vendor's internal keys.

```ts
import { Registry } from "elysian-di";

const paymentsModule = new Registry<{ apiKey: string }>().factory(
  "charge",
  ({ apiKey }, { defer }) => {
    defer(() => console.log("payments closed"));
    return (cents: number) => `${apiKey} ${cents}`;
  },
);

const host = new Registry()
  .value("stripeKey", "sk_test")
  .factory("payments", async ({ stripeKey }, { signal, own }) => {
    const child = own(
      await new Registry()
        .value("apiKey", stripeKey)
        .include(paymentsModule)
        .start({ signal }),
    );
    return { charge: child.charge };
  });

const c = await host.start();
console.log(c.payments.charge(100)); // sk_test 100
await c[Symbol.asyncDispose](); // payments closed
```

## API

| Symbol                                            | Description                                                                                                            |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `new Registry()`                                  | Creates an empty registry.                                                                                             |
| `new Registry<{ db: Db }>()`                      | Creates an empty module that declares `db` as a need.                                                                  |
| `.value(key, value)`                              | Provides a ready value. The container never disposes it.                                                               |
| `.class(key, Cls)`                                | Provides `new Cls(deps)`. The deps type comes from the constructor. For generic or overloaded classes, use `.factory`. |
| `.factory(key, (deps, context) => value)`         | Provides the awaited result of the function. `context` is a `FactoryContext`.                                          |
| `.include(module)`                                | Adds the keys of a module. It cannot rename keys.                                                                      |
| `.override(key, fake)`                            | Replaces a provided key with a value of its public shape. For tests.                                                   |
| `.start({ signal? })`                             | Builds every key. Resolves to the container, or rejects with a `ContainerError`.                                       |
| `container[Symbol.asyncDispose]()`, `await using` | Disposes owned values newest first. Calling it again returns the same promise.                                         |
| `Container<Provides>`                             | Type. `Readonly<Provides>`.                                                                                            |
| `ContainerOf<R>`                                  | Type. The keys of the container that `R` starts. `R` is a registry, or a function that returns one, sync or async.     |
| `FactoryContext`                                  | Type. `{ signal, defer, own }`, the second argument of a factory.                                                      |
| `ContainerError`, `ContainerErrorCode`            | The error class for start and dispose failures, and its `code` union.                                                  |

## Runtime errors

### `ContainerError`

Every rejection of `start()` and of `[Symbol.asyncDispose]()` is a `ContainerError`. It has these fields.

| Field           | Value                                                                  |
| --------------- | ---------------------------------------------------------------------- |
| `code`          | `buildFailed`, `aborted` or `disposeFailed`.                           |
| `key`           | The key the error is about, or `undefined` when no key applies.        |
| `cause`         | The thrown value.                                                      |
| `disposeErrors` | Further dispose failures, in dispose order. Empty when there are none. |

The message is the code, the key, and the message of `cause` if `cause` is an `Error`, such as `buildFailed "db": migrate`. A thrown value that is not an `Error` stays in `cause` and is not in the message.

```ts
import { ContainerError, Registry } from "elysian-di";

try {
  await new Registry()
    .factory("db", () => {
      throw new Error("migrate");
    })
    .start();
} catch (error) {
  if (!(error instanceof ContainerError)) throw error;
  console.error(error.message); // buildFailed "db": migrate
  console.error(error.code, error.key); // buildFailed db
  for (const failure of error.disposeErrors) console.error(failure.key);
}
```

| `code`          | When                                                                                           | `key`                                                                              | What to do                                               |
| --------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `buildFailed`   | A constructor or factory threw, even after the signal aborted, unless `aborted` applies.       | The key that failed.                                                               | Read `cause`. The bug is in that constructor or factory. |
| `aborted`       | The `signal` aborted, and the factory threw `signal.reason` or an `AbortError`, or ignored it. | The key that was building. `undefined` if the signal aborted before the first key. | Nothing is broken. The start was stopped on purpose.     |
| `disposeFailed` | A disposer threw.                                                                              | The key whose disposer threw.                                                      | Read `cause`. Other failures are in `disposeErrors`.     |

**When start fails** (`buildFailed` or `aborted`), the container first disposes every key it built, newest first, including `defer` callbacks and `own`ed values. `start()` rejects after the rollback finishes. If no disposer throws, you get the start failure itself. If any disposer throws, you get a new `ContainerError` with the code, key and cause of the start failure, and `disposeErrors` holds every dispose failure.

**When dispose fails**, every disposer still runs. With one failure, dispose rejects with that `disposeFailed` error. With more than one, it rejects with a new `ContainerError` that has the code, key and cause of the first failure, and `disposeErrors` holds the others.

### `TypeError`

Misuse that only a cast or plain JavaScript can reach throws a `TypeError`, never a `ContainerError`.

| Message                                                                                          | Cause                                                       |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `"then" is reserved: pick another key`                                                           | A provider for the key `then`.                              |
| `"k" is already provided: prefix it, or override() it in tests`                                  | A second provider for `k`.                                  |
| `"k" was never provided: check the spelling`                                                     | `override("k", ...)` of a key that nothing provides.        |
| `"k" is already provided: include a shared module once, or prefix the key`                       | `include` of a module that provides a key the host has.     |
| `include() takes a Registry, got <type>`                                                         | `include` of something that is not a registry.              |
| `this module comes from another copy of this DI package: list it in peerDependencies and dedupe` | `include` of a module built by another copy of the package. |
| `defer() and own() of "k" work only while its factory runs`                                      | A `defer` or `own` call after the factory returned.         |

## Type errors

`Registry<Needs, Provides>` is the type of a registry. `Needs` are the keys it reads and does not provide. `Provides` are the keys it gives. Most wiring mistakes produce a type error whose message is a sentence that names the fix. Read that sentence and ignore the `UnmetNeeds` wrapper around it.

| Message excerpt                                                                   | Cause                                                                                                                          | Fix                                                                                    |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `db is needed but never provided`                                                 | `start()` or `ContainerOf` on a registry with needs (TS2741, or TS2739 for two to five keys).                                  | Provide `db` before its first reader, or include the module in a host that has it.     |
| `Property 'db' does not exist on type 'Readonly<{}>'` (TS2339)                    | An unannotated factory reads a need.                                                                                           | Annotate `deps`, or declare the need with `new Registry<{ db: Db }>()`.                |
| `db has the wrong type for this module`                                           | The host provides `db` with a different type than the module reads.                                                            | Provide the type the module reads.                                                     |
| `db has the wrong type for r`                                                     | The class or annotated factory `r` reads `db` with a different type than its provider gives.                                   | Annotate `r` with the provided type.                                                   |
| `db is already provided: prefix it, or override() it in tests`                    | A second provider for `db`.                                                                                                    | Prefix the key, or use `override` in tests.                                            |
| `db is already provided: include a shared module once, or prefix the key`         | `include` of a module that provides a key the host has. This includes either branch of `include(a ? b : c)`.                   | Include the shared module once.                                                        |
| `db is already a need (read or declared)`                                         | A provider for `db` after a reader of `db`, or `include` of a module that provides a key the host already reads.               | Move the provider or the `include` before the first reader, or leave `db` to the host. |
| `this module comes from another copy of this DI package`                          | `include` of a module built by another copy of the package.                                                                    | List `elysian-di` in `peerDependencies` and dedupe.                                    |
| `include() takes a Registry`                                                      | `include` of something that is not a registry.                                                                                 | Pass a `Registry`.                                                                     |
| `a generic Registry cannot add keys`                                              | A method call on a `Registry<any, any>` parameter. On `Registry<N, P>` the error prints internals such as `NewKey<"z", N, P>`. | Export a module and include it in the concrete host.                                   |
| `db would be the whole argument of p: take a deps object`                         | A class with a positional parameter, such as `constructor(db: Db)`, while `db` is provided.                                    | Take a deps object.                                                                    |
| `a class takes one deps object: wrap it in factory()`                             | Deps typed `any`, an array or an iterable, such as `.class("m", Map)`.                                                         | Wrap the class in `factory()`.                                                         |
| `a class whose deps are all optional is an options bag`                           | Every deps property is optional, so the class would receive the whole deps object, secrets included.                           | Wrap the class in `factory()` and pick what it needs.                                  |
| `a is optional and not provided: wrap the class in factory()`                     | An optional deps key that nothing provides.                                                                                    | Wrap the class in `factory()`.                                                         |
| `this class cannot be built with new`                                             | An abstract class or a private constructor.                                                                                    | Wrap it in `factory()`.                                                                |
| `mode is read with conflicting types` (at `start()`)                              | Two readers of one need with types that no value satisfies, such as `"fast"` and `"slow"`.                                     | Give every reader the same type.                                                       |
| `Argument of type '"dbb"' is not assignable to parameter of type '"db" \| "url"'` | A typo in the key of `.override("dbb", ...)`.                                                                                  | Use a key from the list in the message.                                                |
| `number is not assignable to () => number`                                        | An `override` fake that does not match the public shape, such as `.override("db", { query: 1 })`.                              | Give the fake the public shape.                                                        |

## Limits

- No scopes, no transient or lazy providers, and no cycles. A cycle is a type error.
- No decoration of a provided key. Providing it again is an error. Split the module instead, as in [Let the host wrap the client](#let-the-host-wrap-the-client).
- `include` cannot rename keys. Alias a key with a one-line factory.
- Registry methods need a concrete registry type. A generic function over `Registry<Needs, Provides>` cannot add or override keys. Make the reusable piece a module and include it.
- Type-check time grows faster than linearly with the number of steps that add needs. With tsc 7, 200 such steps check in about 0.55 s and 400 in about 3.2 s. Split into modules past about 100 keys.
- `start()` copies the earlier keys for each class and factory. That costs about 1 ms at 200 keys and 50 to 130 ms at 2000 keys.
- Async factories run one after another. Put independent I/O in one factory with `Promise.all`, and `own` each result.
- Keys stay readable after dispose. Nothing guards a disposed resource.
- The key `then` is reserved, so a container is never mistaken for a promise.
- A container has a null prototype, so `String(container)` throws. Spread it or pick keys.
- A bundler keeps an unused registry chain, because it cannot prove the method calls are pure. It drops a module file that nothing imports.
- Tested on Bun, Node and Deno.
