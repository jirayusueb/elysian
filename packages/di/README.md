# @elysian/di

Typed dependency injection for TypeScript services on Bun, Node (>= 24) and Deno. You list your providers in a `Registry`, start it once, and get a container: a frozen object with one read-only property per key, which disposes what it built, newest first. No decorators, no `reflect-metadata`, no codegen, no build step, no dependencies. It works with any framework.

Plain hand-wiring with `AsyncDisposableStack` works for a small app. This library adds test overrides, a type error when a module needs a key its host lacks, and coded errors (`ContainerError.code`) for start and dispose failures. [iti](https://github.com/molszanski/iti), [typed-inject](https://github.com/nicojs/typed-inject) and [awilix](https://github.com/jeffijoe/awilix) offer lazy and transient lifetimes and scopes; this library does not. Disposal uses [explicit resource management](https://github.com/tc39/proposal-explicit-resource-management) (`Symbol.dispose`, `Symbol.asyncDispose`, `await using`).

[Install](#install) · [Hello](#hello) · [Quickstart](#quickstart) · [Terms](#terms) · [Feature modules](#feature-modules) · [Tests](#tests) · [Running a process](#running-a-process) · [End to end](#end-to-end) · [Recipe: Elysia](#recipe-elysia) · [Publishing a module](#publishing-a-module) · [Advanced](#advanced) · [Type errors](#type-errors) · [API](#api) · [Errors](#errors) · [Limits](#limits)

## Install

```sh
bun add @elysian/di   # or npm i / pnpm add / deno add
```

TypeScript 5.5 or later (checked 5.5 to 7.0), `lib: esnext` (and `dom` or `@types/node` for `AbortSignal`). It works with `strictNullChecks` on or off, and the errors read the same. Needs are checked by `tsc` only; Bun and Deno do not type-check, so run `tsc` in CI.

## Hello

```ts
import { Registry } from "@elysian/di";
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

A class takes one deps object, and its property names are the keys it reads (`{ name: string }` reads `"name"`). At runtime it receives every earlier key, not only those it reads: wrap a third-party class in `factory()` and pass it only the keys it reads. `await using` disposes what the container built: see [Ownership](#ownership).

## Quickstart

```ts
import { Registry } from "@elysian/di";
import { runMain } from "@elysian/di/main";

const clockModule = new Registry().value("clock", {
  now: () => new Date().toISOString(),
});

const app = new Registry()
  .value("greeting", "hello") // a ready value
  .include(clockModule) // a module
  .factory(
    "hello",
    ({ greeting, clock }: { greeting: string; clock: { now(): string } }) =>
      () =>
        `${greeting} at ${clock.now()}`,
  );

// starts, serves, and on SIGTERM or SIGINT disposes newest first and exits
await runMain(app, ({ hello }) => console.log(hello())); // Ctrl-C to stop
```

## Terms

- **Registry**: the immutable list of providers to build; each method returns a new registry.
- **Container**: the started, frozen object with one read-only property per key (a string literal naming one dependency). Its `[Symbol.asyncDispose]` is not enumerable: a spread or `ContainerOf` drops the disposer. `serve` gets the container, but `run` disposes for you.
- **Provider**: one `value`, `class` or `factory` entry that produces the value for a key; it takes one **deps object**.
- **Needs**: keys a registry's providers read that no earlier provider gives, plus the keys you declare.
- **Module**: a `new Registry()` meant to be added to a host registry with `include`.
- **Host**: the registry that includes a module and provides its needs; the one you start.
- **Vendor module**: a module you publish for other hosts, with every key prefixed by the vendor name.

## Feature modules

A module is a plain `new Registry()`. A feature module (`usersModule`) reads shared keys as needs and provides keys prefixed by the feature. A shared module (`sharedModule`) provides keys others read (`db`, `logger`). The host includes each shared module once, before the features; feature modules do not include shared modules, and modules can include modules. Include a module after the keys it needs.

Declare the host keys a module reads: `new Registry<{ db: Database }>()`. Every provider after that sees `db` with its type, so a factory needs no annotation. Inference also works: a class, or a factory whose `deps` parameter you annotate, makes the keys it reads into needs; an unannotated factory cannot read an undeclared key (the raw TS2339 `Property 'db' does not exist on type 'Readonly<{}>'`, see [Type errors](#type-errors)).

```ts
import { Registry } from "@elysian/di";

class Database {}
class Repo {
  constructor(readonly deps: { db: Database }) {}
}
const sharedModule = new Registry().class("db", Database);
const reportsModule = new Registry<{ db: Database }>() // declared: needs db
  .factory("reports", ({ db }) => new Repo({ db }));
const usersModule = new Registry().class("users", Repo); // inferred: needs db
const ordersModule = new Registry().factory(
  "orders",
  ({ db }: { db: Database }) => new Repo({ db }), // annotated: needs db
);

const app = new Registry()
  .include(sharedModule) // once, in the host
  .include(reportsModule)
  .include(usersModule)
  .include(ordersModule);
```

Keys are unique across a registry: prefix them by feature (`usersRepo`, `ordersRepo`). There is no rename on `include`: when a module needs `db` and the host calls it `primaryDb`, add `.factory("db", ({ primaryDb }) => primaryDb)` before `include()`. The alias adds no second disposal (the object is disposed once, under `primaryDb`), and a borrowed value stays borrowed.

### Choosing a module at runtime

`include(cond ? a : b)` needs what both modules need and provides what either provides. When both provide the same key typed as an interface (a port), the container has that key whichever you pick:

```ts
import { Registry } from "@elysian/di";

declare const prod: boolean;
type Cache = { name: string };
const redis = new Registry().factory("cache", (): Cache => ({ name: "redis" }));
const memory = new Registry().factory("cache", (): Cache => ({
  name: "memory",
}));

await using c = await new Registry().include(prod ? redis : memory).start();
c.cache.name;
```

If the modules provide different keys, the container type is a union: narrow with `"k" in c`.

## Tests

Unit tests need no container: pass fakes in the deps object, `new CreateTodo({ todos: { add: (title) => added.push(title) } })`. Type deps as interfaces or `Pick<Todos, "add">` so fakes compile.

To test one module alone, provide its needs with `.value` and include it:

```ts
import { Registry } from "@elysian/di";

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

A `.value` fake before `include` must match the need's full type: a class with `#private` fields fails (`db has the wrong type for this module: provide the type it reads`). Type the need as an interface or `Pick<Db, "query">`, or use `override`.

For end-to-end tests, `override()` a key before `start()`. The fake must have the **public shape** of the key's type: every public member, data fields included; `#private` members and the disposers are not required. An override replaces the provider where it stands: the key keeps its position in the build order, so later readers get the fake.

```ts
import { Registry } from "@elysian/di";

class Database {
  readonly #url = "db://prod";
  log: string[] = []; // public field: the fake must have it too
  query(): string {
    return this.#url;
  }
}

const registry = new Registry().class("db", Database);
const container = await registry
  .override("db", { log: [], query: () => "fake" })
  .start();
container.db.query(); // "fake"

// provided as an interface, the override needs only the interface
interface DbPort {
  query(): string;
}
const slim = new Registry().factory("db", (): DbPort => new Database());
slim.override("db", { query: () => "fake" });
```

To start several containers in a test, collect them as `AsyncDisposable[]` (a container is keys plus disposal) and dispose them newest first in an `afterEach` hook.

Annotate config values: a `const` with `as const` keeps its literal types, and an override must then match them. Write `.value("cfg", cfg as Config)` or give the const a type, so a test can override with other values.

## Running a process

`run(startable, serve, { signal })` from `@elysian/di/main` never touches `process`: use it in tests or when you own signal handling. `run` requires a signal (without one, only a failing `serve` could end the run); `runMain` does not. `startable` is a `Startable`: a registry with no needs, or any object with `start({ signal })` (see [Custom startables](#custom-startables)). The run has one stop channel, `options.signal`: `abort()` stops it with exit code 0, `abort(error)` fails it with 1. `run`:

1. starts the startable (a failed start resolves exit code 1);
2. awaits `serve(container, signal)`, so a long-running `serve` must settle when `signal` aborts (otherwise only `stopTimeout` ends the run);
3. waits until `options.signal` aborts or `serve` fails. It waits for a stop even after `serve` resolves;
4. runs the cleanup function `serve` returned, if any (e.g. `() => server.stop()`);
5. disposes the container (a task a factory started stops there: see [Factory context](#factory-context));
6. resolves the **exit code**, `0 | 1`.

`serve` returns a cleanup function, not a disposable, because Bun's `server[Symbol.dispose]` is `stop(true)` and drops open connections, while `() => server.stop()` drains them. To close a server, return `() => server.close()`. Any other return value (a server instead of that function) is reported at once as `TypeError: serve must return a cleanup function or nothing, got object` and stops the run with exit code 1. For a script that ends by itself, skip `run`: use `await using c = await registry.start()`. To type `serve` apart from the call, use `Serve<ContainerOf<typeof app>>`:

```ts
import { Registry, type ContainerOf } from "@elysian/di";
import { run, type Serve } from "@elysian/di/main";

const app = new Registry().value("port", 3000);
const serve: Serve<ContainerOf<typeof app>> = ({ port }) => {
  const server = Bun.serve({ port, fetch: () => new Response("ok") });
  return () => server.stop();
};
await run(app, serve, { signal: AbortSignal.timeout(1000) });
```

| Outcome                                                                       | Exit code |
| ----------------------------------------------------------------------------- | --------- |
| `abort()`, `AbortSignal.timeout()` or a non-`Error` reason, also during start | 0         |
| `abort(error)` with an `Error` that is not an `AbortError` or `TimeoutError`  | 1         |
| Start, `serve`, the cleanup or a disposer failed                              | 1         |
| `serve` returned something other than a function or `undefined`               | 1         |
| `stopTimeout` elapsed before the stop finished                                | 1         |

`abort(error)` reports `error` to `onError` once, when it aborts; cleanup and dispose still run before `run` resolves 1. To end the run from a provider, create the `AbortController`, provide it as a key, and pass its signal. A vendor module prefixes the key (`queueStop`):

```ts
import { Registry } from "@elysian/di";
import { run } from "@elysian/di/main";

const queueModule = new Registry<{ queueStop: AbortController }>().factory(
  "queue",
  ({ queueStop }) => ({
    fail: (error: Error) => queueStop.abort(error), // ends the run with exit code 1
  }),
);

const controller = new AbortController();
const exit = run(
  new Registry().value("queueStop", controller).include(queueModule),
  ({ queue }) => queue.fail(new Error("lost the broker")),
  { signal: controller.signal, onError: () => {} },
);
console.log(await exit); // 1
```

### `runMain` and tests

`runMain` is `run` plus process signals plus exit: it stops on `stopSignals` or `signal` (a second OS signal after any stop exits 1 at once), then calls `process.exit(code)`. It keeps the process alive until the run stops, even when `serve` holds no handle, so cleanup and dispose always run. A forced exit (`stopTimeout` elapsed, or a second signal) first reports an `Error` through `onError`, then exits 1: `stop took longer than stopTimeout (N ms)` (its `name` is `"TimeoutError"`) or `second SIGTERM while stopping`.

| Option        | On        | Meaning                                                                                                          |
| ------------- | --------- | ---------------------------------------------------------------------------------------------------------------- |
| `signal`      | both      | Aborts to stop the run. Required by `run`; optional for `runMain`, which combines it with the OS signals.        |
| `onError`     | both      | Receives every failure, and the error of a forced exit. Default `console.error`.                                 |
| `stopTimeout` | both      | Milliseconds from the first stop (abort, OS signal, or a failing `serve`) until `run` resolves 1. Default: none. |
| `stopSignals` | `runMain` | OS signals that stop the run. Default `SIGTERM`, `SIGINT`. A second one exits 1 at once.                         |

To test `run`, give it an `AbortController` signal and abort it. To test `runMain`, run a script that signals its own process; it exits with the run's code:

```ts
import { Registry } from "@elysian/di";
import { run, runMain } from "@elysian/di/main";

const registry = new Registry().value("port", 3000);
const stop = new AbortController();
const exit = run(registry, () => {}, { signal: stop.signal });
stop.abort();
console.log(await exit); // 0

setTimeout(() => process.kill(process.pid, "SIGTERM"), 50);
await runMain(registry, () => {}); // exits 0
```

## End to end

A `Db` with async setup, a shared logger, and a feature module that declares the keys it reads (`app.ts`). The test (`app.test.ts`) replaces `db`; `main.ts` runs the app.

```ts
// app.ts
import { Registry } from "@elysian/di";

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
import { runMain } from "@elysian/di/main";
import { app } from "./app";

await runMain(app, ({ users, logger }) => {
  const timer = setInterval(() => logger.info(`${users.list().length}`), 1000);
  return () => clearInterval(timer); // runs before the container disposes
});
```

## Recipe: Elysia

With [Elysia](https://elysiajs.com), `runMain` starts the registry and hands `serve` the container; call each controller with it. Here `db` is a shared resource every controller reads. `ContainerOf` types the container from the registry (or from a function that builds one, sync or async). A controller typed `({ createTodo }: { createTodo: CreateTodo })` also accepts the whole container. `ContainerOf` is keys only: only the code that started the container can dispose it.

```ts
import { Registry, type ContainerOf } from "@elysian/di";
import { runMain } from "@elysian/di/main";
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

await runMain(registry, (container) => {
  const app = new Elysia().use(todosController(container)).listen(3000);
  return () => app.stop(); // then the container disposes
});
```

## Publishing a module

A module you share should prefix every key it provides or needs with its vendor (`stripe`, `stripeLogger`), so it cannot collide with the host. The host aliases each need in one line: `.factory("stripeLogger", ({ logger }) => logger)` before `include()`. Never provide a shared key (`logger`, `db`) from the module.

The plugin shape is a **module function** that takes options and returns a module with one facade key per vendor. Wrap a third-party class in `factory()` (see [Hello](#hello)). A module's providers receive every host key built before them, not only the ones it declares: include an untrusted module through the facade in [Isolating a vendor module](#isolating-a-vendor-module).

```ts
import { Registry } from "@elysian/di";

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

A host cannot decorate a key a module provides (providing it again is an error). Only when the host must wrap the client, split the module in two: the vendor ships one module that provides `stripeClientRaw` and one that needs `stripeClient`, and the host provides the wrapped key between them.

```ts
import { Registry } from "@elysian/di";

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

List `@elysian/di` in `peerDependencies`, not `dependencies`, so the module and its host use one copy of `Registry` and `ContainerError`. With two copies, `include` is a type error and throws a `TypeError` ([Errors](#errors)).

Type-test a module with a host that provides its needs: a key clash with the host shows only once a host includes the module. A function that takes any registry as a parameter types it `Registry<any, any>`; a bare `Registry` accepts only an empty one. `Registry` is final: extend it with modules, because a subclass is not kept by the chain.

## Advanced

### Factory context

`factory(key, (deps, { signal, defer, own }) => value)` may be async. `defer` and `own` work only while the factory runs; later calls throw `TypeError`. `FactoryContext.signal` aborts when the start is stopped by its signal, or fails at any key (its reason is then the `ContainerError`); it never aborts after start resolves. Pass it to connect calls so a stop or a failure elsewhere ends them early. An owned value is disposed by `await using` at scope exit; without it, call `await container[Symbol.asyncDispose]()`. For a long-lived task that needs a signal after start, make your own and abort it at dispose: `const ac = new AbortController(); defer(() => ac.abort())`.

### Declared needs

`new Registry<{ db: Database }>()` states a module's host keys once (see `reportsModule` in [Feature modules](#feature-modules)). Every later provider sees them, so an unannotated factory reads `db` with its type, and a class reading `db` does not add it again.

### Isolating a vendor module

When two vendors need one key name with different types (`apiKey` as a string for one, a number for the other), start a child container inside a factory. Three rules: `own` the child, pass `{ signal }`, and return a facade, not the child. The child sees only the keys you give it, and `own` makes the host dispose it, at the position of `payments`, with everything else. The host sees only `charge`, and can no longer override the vendor's internal keys:

```ts
import { Registry } from "@elysian/di";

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

### Custom startables

`Startable` is the narrow shape a custom startable implements: `{ start(options: { signal: AbortSignal }): Promise<AsyncDisposable> }`. `run` and `runMain` take a `Startable`, such as a `Registry` with no needs. `serve`'s `signal` aborts on any stop; pass it to long-running work. A custom startable stops cleanly when `start({ signal })` rejects with `signal.reason`, an `AbortError`, or an `aborted` `ContainerError` with no `disposeErrors`; any other rejection is a failure.

### Lifetime and key visibility

One instance per key per `start()`: every reader of a key gets the same object, and two `start()` calls build two containers. Registration order is build order, and dispose runs in reverse: a reader comes after what it reads, so it is disposed while its dependencies are still open. Each provider gets its own copy of the deps keys built before it, so it cannot see later keys. The copy is shallow: a provider cannot add, replace or delete keys that others see (it can still mutate a shared object). What a provider can read depends on where its key is provided:

| A provider reads key `k`, which is... | Result                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| provided by an earlier provider       | fine                                                                            |
| provided nowhere in the registry      | `k` becomes a need; the host must provide it                                    |
| provided later in the same registry   | type error at the later provider: `k is already a need (read or declared): ...` |

A registry with needs cannot start by itself. Two readers of one need intersect their types: the host must provide a type that satisfies both. A typo in a deps property is a type error on the `.start()` line (the registry then has a need nobody provides) and the property is `undefined` at runtime. A class that takes one positional class instance (`constructor(db: Db)`) is a type error when `db` is provided, and makes every member of `Db` a need when not. Take a deps object instead.

### Ownership

The container disposes what it built (`class`, `factory`) newest first. A **borrowed** object (a `value` or an `override`) is one the container uses and never disposes. Start is all-or-nothing: a failed start disposes what it built; see [Errors](#errors).

| You have                                              | Use                 | Disposed by the container                               |
| ----------------------------------------------------- | ------------------- | ------------------------------------------------------- |
| A `class` or `factory` result with its own disposer   | nothing             | yes, with `[Symbol.asyncDispose]` or `[Symbol.dispose]` |
| A resource without a disposer, or custom cleanup      | `context.defer(fn)` | `fn` runs at dispose, and also when start fails         |
| A resource a factory opens, then something else fails | `context.own(x)`    | yes, even if the factory throws later                   |
| A borrowed object, or one shared across containers    | `.value(key, x)`    | never                                                   |

Returning a resource from a factory is enough, unless something after its construction can throw: then wrap it in `context.own` (see [End to end](#end-to-end)). An object disposes at most once per container.

## Type errors

`Registry<Needs, Provides>` is the type of a registry: `Needs` are the keys its providers read that nothing provided, `Provides` the keys it gives. Most mistakes the types catch name their fix in the message. In a quoted error, read the quoted sentence and ignore `UnmetNeeds`.

| Message excerpt                                                                                                                                                                                                                                                                                       | Cause                                                                                                                                                                                                                                        | Fix                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `db is needed but never provided: provide it before its first reader, or include() this module in a host that provides it`                                                                                                                                                                            | `start()`, `run(registry)` or `ContainerOf<registry>` on a registry with needs (TS2741; two to five keys give TS2739)                                                                                                                        | Provide `db` before its first reader, or `include` the module in a host that provides it |
| `Property 'db' does not exist on type 'Readonly<{}>'` (TS2339)                                                                                                                                                                                                                                        | An unannotated factory read a need                                                                                                                                                                                                           | Annotate `deps`, or declare the need on `new Registry<{ db: Db }>()`                     |
| `db has the wrong type for this module: provide the type it reads` / `db has the wrong type for r: provide the type it reads`                                                                                                                                                                         | The host provides `db` with another type / an annotated factory or class `r` reads a provided key with a different type                                                                                                                      | Provide the type the module reads / annotate `r` with the provided type                  |
| `db is already provided: prefix it, or override() it in tests` / `db is already provided: include a shared module once, or prefix the key`                                                                                                                                                            | A second provider for `db` / `include` of a module that provides a key the host has, including a key of either branch after `include(a ? b : c)`                                                                                             | Prefix the key, or `override` it in tests / include the shared module once               |
| `db is already a need (read or declared): provide it before its first reader, or leave it to the host`                                                                                                                                                                                                | A provider for `db` after a reader of it (for an `include` of such a module: `include this module before its first reader`)                                                                                                                  | Move the provider before its reader, or leave `db` to the host                           |
| `this module comes from another copy of this DI package: list it in peerDependencies and dedupe` / `include() takes a Registry`                                                                                                                                                                       | `include()` of a module built by another copy of the package / `include()` of something that is not a registry                                                                                                                               | List `@elysian/di` in `peerDependencies` and dedupe / pass a `Registry`                  |
| `a generic Registry cannot add keys: export a module and include() it in the concrete host`                                                                                                                                                                                                           | A method call on a `Registry<any, any>` parameter (on `Registry<N, P>` the error prints internals such as `NewKey<"z", N, P>`)                                                                                                               | Export a module and `include` it in the concrete host; see [Limits](#limits)             |
| `db would be the whole argument of p: take a deps object ({ db: ... })`                                                                                                                                                                                                                               | A class with a positional parameter (`constructor(db: Db)`) while `db` is provided                                                                                                                                                           | Take a deps object                                                                       |
| `a class takes one deps object: wrap it in factory()` / `a class whose deps are all optional is an options bag: wrap it in factory()` / `a is optional and not provided: wrap the class in factory()` / `this class cannot be built with new (abstract or private constructor): wrap it in factory()` | `any`, array or iterable deps (`.class("m", Map)`) / a class whose deps are all optional, which would receive the whole deps object, secrets included / one optional key nothing provides / `.class("k", Abstract)` or a private constructor | Wrap it in `factory()`, picking what it wants                                            |
| `mode is read with conflicting types: give every reader of it one type` (at `start()`)                                                                                                                                                                                                                | Two readers of one need with types nothing satisfies at once (`"fast"` and `"slow"`)                                                                                                                                                         | Give every reader one type                                                               |
| `Argument of type '"dbb"' is not assignable to parameter of type '"db" \| "url"'` / `number is not assignable to () => number`                                                                                                                                                                        | A typo in the key of `.override("dbb", ...)` / `.override("db", { query: 1 })`: the fake does not match the public shape                                                                                                                     | Use a key from the list in the message / Give the fake the public shape                  |

## API

| Symbol                                                               | What it does                                                                                                                                              |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `new Registry()`                                                     | An empty registry.                                                                                                                                        |
| `.value(key, value)`                                                 | Provides a ready value.                                                                                                                                   |
| `.class(key, Cls)`                                                   | Provides `new Cls(deps)`; deps types come from the constructor. Generic or overloaded classes: use `.factory`.                                            |
| `.factory(key, (deps, context) => value)`                            | Provides the (awaited) result of a function: async work, `context.signal`, `context.defer`, `context.own`.                                                |
| `.include(module)`                                                   | Adds a module's keys. Keys cannot be renamed; see [Feature modules](#feature-modules).                                                                    |
| `.override(key, fake)`                                               | Replaces a provided key with a value of its public shape, for tests.                                                                                      |
| `.start({ signal? })`                                                | Builds every key; resolves the container (`Container` keys plus `[Symbol.asyncDispose]`), rejects a `ContainerError`.                                     |
| `container[Symbol.asyncDispose]()` / `await using`                   | Disposes owned values newest first. Idempotent; see [Errors](#errors). Keys stay readable afterwards.                                                     |
| `ContainerOf<R>`                                                     | Keys of the container a registry, or a (sync or async) function returning one, starts; no disposal.                                                       |
| `Container<Provides>`, `FactoryContext`                              | Types only: `Container<Provides>` is `Readonly<Provides>`. The factory's second argument is `{ signal, defer, own }`.                                     |
| `ContainerError`, `ContainerErrorCode`                               | The one error class and its `code` union; see [Errors](#errors).                                                                                          |
| `run`, `runMain` from `@elysian/di/main`                             | Run a process until it is told to stop; `run` requires `{ signal }`. See [Running a process](#running-a-process).                                         |
| `Startable`, `Serve`, `ServeCleanup`, `RunOptions`, `RunMainOptions` | Types of `@elysian/di/main`: `{ start({ signal }) }` resolving a disposable; `serve(container, signal)`; the cleanup function it may return; the options. |

## Errors

Every rejection of `start()` and of `[Symbol.asyncDispose]()` is a `ContainerError` with `code`, `key`, `disposeErrors` (further disposal failures, in dispose order) and `cause` (the thrown value). The message is the code, then the key, then the cause's message when it is an `Error`: `buildFailed "db": migrate`. A thrown non-Error value stays in `cause`, never in the message. `key` is the key the error is about, or `undefined` when none applies. Registry misuse that only a cast or plain JavaScript can reach throws a `TypeError` instead; see the table below.

```ts
import { ContainerError, Registry } from "@elysian/di";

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

| `code`          | When                                                                               | `key`                                                                                                            | Fix                                                          |
| --------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `buildFailed`   | A constructor or factory threw anything else, even after the signal aborted.       | the key                                                                                                          | Read `cause`: the failure is in that constructor or factory. |
| `aborted`       | The `signal` aborted: a factory threw `signal.reason`/`AbortError`, or ignored it. | the key whose build was running when the abort was seen; `undefined` when start was aborted before the first key | Not a bug: the start was stopped. Retry with a live signal.  |
| `disposeFailed` | A disposer threw.                                                                  | the key                                                                                                          | Read `cause`; other failures are in `disposeErrors`.         |

Two cases:

- **Start fails** (`buildFailed` or `aborted`). Start first rolls back, and the rollback finishes before `start()` rejects: every provider already built is disposed, newest first, including `defer` callbacks and `own`ed values, so no connection leaks. If no disposer throws, you get the start failure itself. If one or more throw, you get a new `ContainerError` with the start failure's `code`, `key` and `cause`, and `disposeErrors` holds every dispose failure. `aborted` is a stop, not a bug; `buildFailed` means read `cause`.
- **Dispose fails** (`[Symbol.asyncDispose]()` or `await using`). Every disposer still runs. With one failure, it rejects with that `disposeFailed` error. With N > 1, it rejects with a new `ContainerError` that keeps the first failure's `code`, `key` and `cause`, and `disposeErrors` lists the other N - 1.

A `TypeError` (never a `ContainerError`) reports misuse:

| Message                                                                                          | Cause                                                                                            |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `"then" is reserved: pick another key`                                                           | a provider for the key `then`                                                                    |
| `"k" is already provided: prefix it, or override() it in tests`                                  | a second provider for `k`                                                                        |
| `"k" was never provided: check the spelling`                                                     | `override("k", ...)` of an unknown key                                                           |
| `"k" is already provided: include a shared module once, or prefix the key`                       | `include` of a module that provides a key the host has                                           |
| `include() takes a Registry, got <type>`                                                         | `include` of something else (`null` is shown as `null`)                                          |
| `this module comes from another copy of this DI package: list it in peerDependencies and dedupe` | `include` of a module built by another copy of the package                                       |
| `defer() and own() of "k" work only while its factory runs`                                      | a `defer` or `own` call after the factory returned                                               |
| `serve must return a cleanup function or nothing, got <type>`                                    | `serve` returned something other than a function or `undefined` (reported to `onError` by `run`) |

## Limits

- No scopes, no transient or lazy providers, no cycles (a type error), no way to swap the class behind a key except `override`.
- Type-checking grows faster than linearly in the number of need-adding steps (providers that add needs: a class or an annotated factory reading a key nothing provided yet): 200 check in about 0.55 s and 400 in about 3.2 s with tsc 7. Split into modules past about 100 keys.
- `start()` copies the earlier keys for each class and factory: about 1 ms at 200 keys, 50-130 ms at 2000.
- No decoration of a provided key: providing it again is an error. Split the module; see [Publishing a module](#publishing-a-module).
- An unused registry chain stays in the bundle (method calls are not provably pure); an unimported module file is dropped.
- Registry methods need a concrete registry type: a generic function over `Registry<Needs, Provides>` cannot add or override keys, and its errors print internal types such as `NewKey<"z", N, P>`. Make the reusable piece a module and `include` it.
- Keys stay readable after dispose: nothing guards a disposed resource. The key `then` is reserved. The container has a null prototype: `String(container)` throws; spread it or pick keys.
- Async factories run one after another. Put independent I/O in one factory with `Promise.all` and `own` each result.
- Tested on Bun, Node and Deno.
