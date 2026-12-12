# Clean Architecture with `@elysian/di`

Feature-first Clean Architecture on Elysia 2 and Bun, following [this guide](https://gist.github.com/RezaOwliaei/477ed74fc77aa5df2a854789538dd79d). Wiring uses `@elysian/di` instead of `decorate` + `derive`.

Two features: `auth` (register, login, session lookup) and `todos` (create, list, complete for the signed-in user). SQLite via `bun:sqlite`.

## Structure

```
src/
  main.ts                  config, then `start({ signal })` with a `server` factory that listens; `await using` stops the server before the database closes
  bootstrap/
    container.ts           createRegistry(config), types AppRegistry and AppContainer
    modules/               core, db: shared modules
    app.ts                 createApp(c), type App
  shared/
    kernel/                Result, AppError codes, Entity, AggregateRoot and ValueObject base classes
    application/           ports: Clock, IdGenerator, Logger, EventPublisher
    infrastructure/        Database (creates the tables it is given in migrate(), close on dispose), Config, adapters (LoggerEventPublisher logs each domain event), Mapper base class
    presentation/          error code -> HTTP status, reply/created, auth guard (ICurrentUser, requireUser)
  features/
    auth/
      domain/
        entity/            User, Session: aggregate roots (extend AggregateRoot, itself an Entity): equal by id, rules live in methods (Session.isExpiredAt, Todo.complete), other aggregates hold only their id (Session.userId)
        value/             Email, Password, extend ValueObject: immutable, equal by content, `parse` validates
      application/
        usecase/           RegisterUser, LoginUser, LogoutUser, Authenticate (+ unit tests)
        port/              one interface per file: IUserRepository, ISessionRepository, IPasswordHasher
      infrastructure/
        repository/        Sqlite repositories
        mapper/            extend Mapper: toDomain(row) and toPersistence(entity)
        schema/            CREATE TABLE per table
        adapter/           BunPasswordHasher (ports that are not repositories)
      presentation/http/   authController({ ... })
        dto/               TypeBox body/response schemas
      module.ts            authModule: the only place that picks the feature's adapters
    todos/                 same layers
tests/e2e/flow.test.ts     HTTP flow through app.handle, plus container overrides
tests/e2e/eden.test.ts     the same flow through a typed Eden treaty client
```

Dependencies point inward: presentation and infrastructure import application and domain; domain and application import neither `elysia` nor `@elysian/di`. Only `bootstrap/` and each feature's `module.ts` import `@elysian/di`.

## How DI is wired

- Use cases and adapters are plain classes that take one deps object typed by ports: `constructor(private readonly deps: { todoRepo: ITodoRepository; ids: IdGenerator; clock: Clock }) {}`. Each class receives the whole deps object; the type limits what it may use. Destructure in the constructor if you want the runtime to enforce it too. No decorators, tokens or static metadata.
- `bootstrap/container.ts` returns a registry: `new Registry().value("config", config).include(coreModule).include(dbModule).include(authModule).include(todosModule)`. The registry is immutable: tests `override(...)` keys on it, then `await b.start()` builds (the `db` factory runs `migrate(signal)`) and returns the container (`AppContainer`) that `createApp(c)` and `c[Symbol.asyncDispose]()` use. Each module (`bootstrap/modules/` for shared, `features/{name}/module.ts` per feature) is a plain `new Registry().class(...)` value; the compiler infers the keys it needs from what its classes read and checks every dependency when it is included. `coreModule` is clock, ids, logger and eventPublisher (no resources); `dbModule` is `Database`. Keys are prefixed by feature where ambiguous (`todoRepo`, `userRepo`). Auth's `Authenticate` is registered as `currentUser`, so the features never import each other.
- Smaller containers: a CLI or worker composes fewer modules, e.g. `await new Registry().value("config", cfg).include(coreModule).start()` has clock, ids and logger and never constructs a `Database` (`tests/e2e/graphs.test.ts`). Keep resources out of modules that process-agnostic keys depend on. A use case only a CLI needs does not belong in a feature module the HTTP graph uses; when a process needs a subset of a feature, split a small module (e.g. `authSessionsModule`).
- Controllers are `({ createTodo, ... }: TodosDeps) => Elysia`, typed by application types (`Pick<CreateTodo, "execute">`) and free of the container. `bootstrap/app.ts` mounts them with `todosController(c)`, passing the container as the deps object.
- The container holds singletons. Per-request values (user id, request id, child logger) are method arguments derived per request, never container keys; `requireUser` shows the pattern: it derives `userId` and handlers pass it to `execute(userId, ...)`.
- `shared/presentation/auth-guard.ts`: `.use(requireUser(currentUser))` answers anonymous requests with 401 before the body is parsed or validated, and gives handlers a typed `userId`.
- `reply(status, result)` (200) and `created(status, result)` (201) map a use case `Result` to a response. A route declares `response` schemas for the codes it returns (`ErrorBody` for errors), and the compiler rejects a use case error whose status the route does not declare. Eden's types then hold only reachable codes, and 422 is `{ error, message }`.
- `main.ts` registers SIGTERM/SIGINT (the first signal removes both handlers, so a second one of either kind ends the process), then starts the registry (runs the `Database.migrate` migrations) plus a last `server` factory that listens and `defer`s `stop()`. A signal during start rejects with `ContainerError` code `aborted` and rolls back (exit 1); a failed start rolls back and exits 1. After listening, the first signal ends the wait and `await using` disposes newest first: the server stops, then the database closes. A second signal gets the OS default and ends the process at once.
- Tests: unit tests call `new UseCase({ ...fakes })` with no container. The e2e tests override keys with `b.override("passwordHasher", fake)` on the registry before `.start()`, including a plain-object `currentUser` fake. `eden.test.ts` drives the app with `treaty(app)` from `@elysia/eden` (in-process, no server); its never-called `edenTypeCases` pins the client types: a wrong body, a missing field or an unknown route is a compile error, checked by `bun run typecheck`.

## Add a use case

1. Port: add the interface as a file in the feature's `application/port/` (or `shared/application/ports.ts`).
2. Adapter: a repository goes in `infrastructure/repository/` with a `Mapper` subclass in `mapper/`, any other adapter in `adapter/`. Controllers map entities to response DTOs (`toTodoBody`), so value objects never reach the wire. A new table goes in the feature's `infrastructure/schema/` and in the `schema` list of `bootstrap/modules/db.ts`.
3. Test fakes: write an in-memory fake next to the use case's unit test.
4. Use case: a class taking `deps` and returning `Result<T, AppError<"CODE">>` with only the codes it can produce; unit-test it with `new UseCase({ ...fakes })`. When it changes an aggregate that raises events, save it, then `await eventPublisher.publish(aggregate.pullEvents())`.
5. Module line: add `.class("key", UseCase)` (and the adapter) to the feature's `module.ts`.
6. Controller: add the key to its deps interface and the route. Declare `response` for every code the route returns and use `reply`/`created`. For no content, a route that declares `response` must also declare `204: t.Void()` and return `status(204, undefined)`; logout skips this only because it declares no `response`.

Overrides go on the registry: the e2e `start(override)` calls it before `.start()`. Overriding `clock` also moves session expiry, because `LoginUser` reads the same clock.

## Run

```sh
bun install
bun run --cwd examples/clean-architecture start    # PORT=3000, DATABASE_URL=:memory: by default
bun test examples/clean-architecture
```

## Try it

```sh
curl -s localhost:3000/auth/register -H 'content-type: application/json' \
  -d '{"email":"ann@example.com","password":"correct horse"}'
TOKEN=$(curl -s localhost:3000/auth/login -H 'content-type: application/json' \
  -d '{"email":"ann@example.com","password":"correct horse"}' | jq -r .token)
curl -s localhost:3000/todos -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"title":"buy milk"}'
curl -s localhost:3000/todos -H "authorization: Bearer $TOKEN"
curl -s -X POST localhost:3000/todos/<id>/complete -H "authorization: Bearer $TOKEN"
curl -s -X POST localhost:3000/auth/logout -H "authorization: Bearer $TOKEN"   # 204
```

## Errors

Every app error body is `{ "error": CODE, "message": string }`: `VALIDATION` (400 from a use case or unparseable JSON, 422 when the body fails its schema), `UNAUTHORIZED` (401), `NOT_FOUND` (404), `CONFLICT` (409), `INTERNAL` (500). A root `onError` logs unexpected errors through the `Logger` port and returns a generic 500; validation errors never echo the input. Elysia's and Bun's own responses are left alone: an unknown route (404), a wrong content type (415) and a body over 64 KB (413).

## Security notes

- Passwords: `Bun.password` (argon2). Login verifies against a throwaway hash for unknown emails, so login timing does not reveal registered addresses. Register does: it answers 409 for a taken email, and hiding that needs an email-verification flow, which is out of scope.
- Emails are NFKC-normalized and lowercased; invisible format characters (zero-width joiners) are rejected. Look-alike letters from other scripts (Cyrillic `а`) are not detected.
- Request bodies are capped at 64 KB (`maxRequestBodySize` in `main.ts`; Bun's default is 128 MB). Login responses carry `Cache-Control: no-store`; every response carries `X-Content-Type-Options: nosniff`.
- Sessions: the database stores `sha256(token)`, never the token. Expired sessions are deleted when looked up; `POST /auth/logout` deletes one.
- Duplicate registration is decided by the database `UNIQUE` constraint, so concurrent requests cannot create two users.
- Input is bounded (email 254, password 128, todo title 200 characters).
- Not included, on purpose: rate limiting, token rotation, a purge job for expired sessions that are never used again.
