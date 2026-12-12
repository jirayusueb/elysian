import { afterEach, expect, test } from "bun:test";
import { Elysia, t } from "elysia";
import { treaty, type Treaty } from "@elysia/eden";
import { createApp, type App } from "../../src/bootstrap/app";
import { createRegistry } from "../../src/bootstrap/container";
import { appError, type AppError } from "../../src/shared/kernel/errors";
import { err, ok, type Result } from "../../src/shared/kernel/result";
import {
  created,
  ErrorBody,
  reply,
} from "../../src/shared/presentation/http-errors";

const open: AsyncDisposable[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((c) => c[Symbol.asyncDispose]()));
});

// treaty(app) calls app.handle in-process; no server is listening.
async function client(): Promise<Treaty.Instance<App>> {
  const c = await createRegistry({ databaseUrl: ":memory:", port: 0 }).start();
  open.push(c);
  const app = createApp(c);
  return treaty(app);
}

const creds = { email: "eve@example.com", password: "correct horse" };

async function signedIn() {
  const api = await client();
  await api.auth.register.post(creds);
  const login = await api.auth.login.post(creds);
  if (!login.data) throw new Error(`login failed: ${login.status}`);
  return { api, headers: { authorization: `Bearer ${login.data.token}` } };
}

test("register, login, create, complete and list through typed calls", async () => {
  const api = await client();
  const registered = await api.auth.register.post(creds);
  expect(registered.status).toBe(201);
  const email: string | undefined = registered.data?.email;
  expect(email).toBe(creds.email);

  const login = await api.auth.login.post(creds);
  const token: string | undefined = login.data?.token;
  if (!token) throw new Error("no token");
  const headers = { authorization: `Bearer ${token}` };

  const created = await api.todos.post(
    { title: "write the eden test" },
    { headers },
  );
  expect(created.status).toBe(201);
  const id: string | undefined = created.data?.id;
  if (!id) throw new Error("no todo id");

  const done = await api.todos({ id }).complete.post(undefined, { headers });
  const isDone: boolean | undefined = done.data?.done;
  expect(isDone).toBe(true);

  const list = await api.todos.get({ headers });
  expect(list.data?.map((todo) => [todo.title, todo.done])).toEqual([
    ["write the eden test", true],
  ]);
});

test("errors arrive as typed values keyed by status", async () => {
  const api = await client();
  const anonymous = await api.todos.get();
  expect(anonymous.status).toBe(401);
  expect(anonymous.error?.value).toEqual({
    error: "UNAUTHORIZED",
    message: "sign in first",
  });

  await api.auth.register.post(creds);
  const duplicate = await api.auth.register.post(creds);
  expect(duplicate.status).toBe(409);
  expect(duplicate.error?.value).toEqual({
    error: "CONFLICT",
    message: "email already registered",
  });
});

test("logout invalidates the token for later calls", async () => {
  const { api, headers } = await signedIn();
  expect((await api.auth.logout.post(undefined, { headers })).status).toBe(204);
  expect((await api.todos.get({ headers })).status).toBe(401);
});

// Never called: the compile-time contract Eden derives from the route schemas.
export async function edenTypeCases(
  api: Treaty.Instance<App>,
): Promise<number | undefined> {
  // @ts-expect-error email must be a string
  await api.auth.register.post({ email: 1, password: "x" });
  // @ts-expect-error title is required
  await api.todos.post({});
  // @ts-expect-error no such route
  await api.users.get();
  const invalid = await api.auth.login.post(creds);
  // 422 is the app's error body, not Elysia's validation problem
  const code: string | undefined =
    invalid.error?.status === 422 ? invalid.error.value.error : undefined;
  const issues =
    invalid.error?.status === 422
      ? // @ts-expect-error the 422 body has no `issues`
        invalid.error.value.issues
      : undefined;
  // a malformed login body is a declared 400
  const malformed: string | undefined =
    invalid.error?.status === 400 ? invalid.error.value.error : undefined;
  const list = await api.todos.get();
  // the guard's 401 is the app's error body with code UNAUTHORIZED
  const unauthorized: "UNAUTHORIZED" | undefined =
    list.error?.status === 401 ? list.error.value.error : undefined;
  // @ts-expect-error a todo title is a string
  const n: number | undefined = list.data?.[0]?.title;
  return (
    n ?? code?.length ?? malformed?.length ?? issues ?? unauthorized?.length
  );
}

const notFound = err(appError("NOT_FOUND", "x"));
declare const invalidId: Result<{ id: number }, AppError<"VALIDATION">>;
// Never called: a route must declare every error status its use case returns.
export const declaredCases = () => [
  new Elysia().post("/", { response: { 404: ErrorBody } }, ({ status }) =>
    reply(status, notFound),
  ),
  new Elysia().post("/", { response: { 422: ErrorBody } }, ({ status }) =>
    // @ts-expect-error 404 is not declared
    reply(status, notFound),
  ),
  // the error body keeps the literal code, so a schema may pin it
  new Elysia().post(
    "/",
    {
      response: {
        404: t.Object({ error: t.Literal("NOT_FOUND"), message: t.String() }),
      },
    },
    ({ status }) => reply(status, notFound),
  ),
  new Elysia().post("/", { response: { 404: ErrorBody } }, ({ status }) => {
    // @ts-expect-error a failing use case's reply is not just the success value
    const value: number = reply(status, notFound);
    return value;
  }),
  // a use case that cannot fail needs no error codes declared
  new Elysia().post(
    "/",
    { response: { 201: t.Object({ id: t.String() }) } },
    ({ status }) => created(status, ok({ id: "1" })),
  ),
  new Elysia().post(
    "/",
    { response: { 200: t.Object({ id: t.String() }) } },
    ({ status }) => reply(status, ok({ id: "1" })),
  ),
  new Elysia().post(
    "/",
    { response: { 201: t.Object({ id: t.String() }), 400: ErrorBody } },
    ({ status }) =>
      // @ts-expect-error the success body must match the declared 201 schema
      created(status, invalidId),
  ),
];
