import { afterEach, describe, expect, test } from "bun:test";
import { createApp } from "../../src/bootstrap/app";
import {
  createRegistry,
  type AppRegistry,
} from "../../src/bootstrap/container";

const open: AsyncDisposable[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((c) => c[Symbol.asyncDispose]()));
});

async function start(override?: (b: AppRegistry) => AppRegistry) {
  const b = createRegistry({ databaseUrl: ":memory:", port: 0 });
  const c = await (override?.(b) ?? b).start();
  open.push(c);
  const app = createApp(c);
  const call = (
    path: string,
    init: {
      method?: string;
      body?: unknown;
      raw?: string;
      type?: string;
      token?: string;
      auth?: string;
    } = {},
  ) =>
    app.handle(
      new Request(`http://localhost${path}`, {
        method: init.method ?? (init.body || init.raw ? "POST" : "GET"),
        headers: {
          "content-type": init.type ?? "application/json",
          ...((init.auth ?? (init.token && `Bearer ${init.token}`)) && {
            authorization: init.auth ?? `Bearer ${init.token}`,
          }),
        },
        body: init.raw ?? (init.body ? JSON.stringify(init.body) : null),
      }),
    );
  return call;
}

const creds = { email: "ann@example.com", password: "correct horse" };

async function signIn(call: Awaited<ReturnType<typeof start>>) {
  await call("/auth/register", { body: creds });
  const login = await call("/auth/login", { body: creds });
  return ((await login.json()) as { token: string }).token;
}

describe("register -> login -> todos", () => {
  test("the full flow", async () => {
    const call = await start();
    const registered = await call("/auth/register", { body: creds });
    expect(registered.status).toBe(201);

    const login = await call("/auth/login", { body: creds });
    expect(login.status).toBe(200);
    const { token } = (await login.json()) as { token: string };

    const created = await call("/todos", {
      body: { title: "buy milk" },
      token,
    });
    expect(created.status).toBe(201);
    const todo = (await created.json()) as { id: string };

    const done = await call(`/todos/${todo.id}/complete`, {
      method: "POST",
      token,
    });
    expect(done.status).toBe(200);

    const list = await call("/todos", { token });
    expect(await list.json()).toMatchObject([
      { id: todo.id, title: "buy milk", done: true },
    ]);
  });

  test("todos without a token or with a bad token are 401", async () => {
    const call = await start();
    expect((await call("/todos")).status).toBe(401);
    expect((await call("/todos", { token: "nope" })).status).toBe(401);
  });

  test("anonymous requests are 401 before the body is parsed or validated", async () => {
    const call = await start();
    expect((await call("/todos", { body: {} })).status).toBe(401);
    expect((await call("/todos", { raw: "{not json" })).status).toBe(401);
    expect((await call("/todos/x/complete", { method: "POST" })).status).toBe(
      401,
    );
    const token = await signIn(call);
    expect((await call("/todos", { body: {}, token })).status).toBe(422);
    expect((await call("/todos", { raw: "{not json", token })).status).toBe(
      400,
    );
  });

  test("registering the same email twice is 409", async () => {
    const call = await start();
    await call("/auth/register", { body: creds });
    expect((await call("/auth/register", { body: creds })).status).toBe(409);
  });

  test("a wrong password is 401 and a weak password is 400", async () => {
    const call = await start();
    await call("/auth/register", { body: creds });
    expect(
      (
        await call("/auth/login", {
          body: { ...creds, password: "wrong wrong" },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await call("/auth/register", {
          body: { email: "b@example.com", password: "x" },
        })
      ).status,
    ).toBe(400);
  });

  test("complete ignores a stray malformed body", async () => {
    const call = await start();
    const token = await signIn(call);
    const created = await call("/todos", { body: { title: "x" }, token });
    const { id } = (await created.json()) as { id: string };
    const done = await call(`/todos/${id}/complete`, { raw: "{", token });
    expect(done.status).toBe(200);
  });

  test("another user cannot complete my todo", async () => {
    const call = await start();
    const token = await signIn(call);
    const created = await call("/todos", { body: { title: "mine" }, token });
    const { id } = (await created.json()) as { id: string };
    await call("/auth/register", {
      body: { email: "bob@example.com", password: "correct horse" },
    });
    const bob = await call("/auth/login", {
      body: { email: "bob@example.com", password: "correct horse" },
    });
    const { token: bobToken } = (await bob.json()) as { token: string };
    expect(
      (await call(`/todos/${id}/complete`, { method: "POST", token: bobToken }))
        .status,
    ).toBe(404);
  });
});

describe("container overrides", () => {
  test("override replaces the hasher port", async () => {
    const seen: string[] = [];
    const call = await start((c) =>
      c.override("passwordHasher", {
        hash: async (p) => (seen.push(p), `fake:${p}`),
        verify: async (p, h) => h === `fake:${p}`,
      }),
    );
    expect((await call("/auth/register", { body: creds })).status).toBe(201);
    expect(seen).toEqual(["correct horse"]);
    expect((await call("/auth/login", { body: creds })).status).toBe(200);
  });
});

describe("hardening", () => {
  test("login responses are not cached and every response forbids sniffing", async () => {
    const call = await start();
    await call("/auth/register", { body: creds });
    const login = await call("/auth/login", { body: creds });
    expect(login.headers.get("cache-control")).toBe("no-store");
    expect(login.headers.get("x-content-type-options")).toBe("nosniff");
    const missing = await call("/nope");
    expect(missing.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("an unknown route is a 404 and is not logged", async () => {
    const logged: string[] = [];
    const call = await start((c) =>
      c.override("logger", { info() {}, error: (m) => void logged.push(m) }),
    );
    expect((await call("/nope")).status).toBe(404);
    expect(logged).toEqual([]);
  });

  test("an unopenable database names its path", async () => {
    const error = await createRegistry({
      databaseUrl: "/nonexistent/dir/app.db",
      port: 0,
    })
      .start()
      .catch((e: unknown) => e as Error);
    expect(error).toMatchObject({
      name: "ContainerError",
      code: "buildFailed",
      key: "db",
    });
    const opening = (error as Error).cause as Error;
    expect(opening.message).toContain('"/nonexistent/dir/app.db"');
    expect(opening.cause).toBeInstanceOf(Error); // the driver's own error is kept
  });

  test("dispose closes the database", async () => {
    const c = await createRegistry({
      databaseUrl: ":memory:",
      port: 0,
    }).start();
    const db = c.db;
    await c[Symbol.asyncDispose]();
    expect(() => db.sqlite.run("select 1")).toThrow();
  });

  test("parallel registrations of one email: one 201, the rest 409", async () => {
    const call = await start();
    const responses = await Promise.all(
      Array.from({ length: 4 }, () => call("/auth/register", { body: creds })),
    );
    expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409, 409, 409,
    ]);
  });

  test("an unexpected throw is a generic 500 and is logged", async () => {
    const logged: string[] = [];
    const call = await start((c) =>
      c
        .override("logger", {
          info() {},
          error: (m, ctx) => void logged.push(m + String(ctx?.["error"])),
        })
        .override("userRepo", {
          findByEmail: async () => {
            throw new Error("db password=hunter2 exploded");
          },
          add: async () => {
            throw new Error("unreachable");
          },
        }),
    );
    const res = await call("/auth/register", { body: creds });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: "INTERNAL",
      message: "internal error",
    });
    expect(logged.join()).toContain("exploded");
  });

  test.each([
    ["rejects", async () => Promise.reject(new Error("db down"))],
    [
      "throws synchronously",
      () => {
        throw new Error("db down");
      },
    ],
  ])(
    "a failing token lookup that %s is a logged 500 on GET and POST",
    async (_, execute) => {
      const logged: string[] = [];
      let calls = 0;
      const call = await start((c) =>
        c
          .override("logger", {
            info() {},
            error: (m, ctx) => void logged.push(m + String(ctx?.["error"])),
          })
          .override("currentUser", {
            execute: () => (calls++, execute()) as never,
          }),
      );
      for (const init of [
        { token: "t" },
        { body: { title: "x" }, token: "t" },
      ]) {
        const res = await call("/todos", init);
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({
          error: "INTERNAL",
          message: "internal error",
        });
      }
      expect(calls).toBe(2);
      expect(logged).toHaveLength(2);
      expect(logged.join()).toContain("db down");
    },
  );

  test("a failing token lookup beats a malformed body: 500, not 400", async () => {
    const call = await start((c) =>
      c.override("logger", { info() {}, error() {} }).override("currentUser", {
        execute: () => Promise.reject(new Error("db down")),
      }),
    );
    const res = await call("/todos", { raw: "{not json", token: "t" });
    expect(res.status).toBe(500);
  });

  test("malformed JSON is 400 and a wrong content type stays 415; neither is logged", async () => {
    const logged: string[] = [];
    const call = await start((c) =>
      c.override("logger", { info() {}, error: (m) => void logged.push(m) }),
    );
    const malformed = await call("/auth/login", { raw: "{not json" });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      error: "VALIDATION",
      message: "malformed body",
    });
    const text = await call("/auth/login", { raw: "hi", type: "text/plain" });
    expect(text.status).toBe(415);
    expect(logged).toEqual([]);
  });

  test("bearer parsing: bare token is 401, lowercase scheme is accepted", async () => {
    const call = await start();
    const token = await signIn(call);
    expect((await call("/todos", { auth: token })).status).toBe(401);
    expect((await call("/todos", { auth: `bearer   ${token}` })).status).toBe(
      200,
    );
  });

  test("logout deletes the session; without a token it is 401", async () => {
    const call = await start();
    const token = await signIn(call);
    expect((await call("/auth/logout", { method: "POST" })).status).toBe(401);
    expect((await call("/auth/logout", { method: "POST", token })).status).toBe(
      204,
    );
    expect((await call("/todos", { token })).status).toBe(401);
  });

  test("a bad body is 422 in the app's error shape without echoing input", async () => {
    const call = await start();
    const res = await call("/auth/register", {
      body: { email: "a@example.com", password: "p".repeat(129) },
    });
    expect(res.status).toBe(422);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      error: "VALIDATION",
      message: "invalid request",
    });
    expect(text).not.toContain("ppp");
    expect(text).not.toContain("found");
  });
});

describe("plain-object fakes through c.override()", () => {
  test("the fake itself serves the protected route and keeps its state", async () => {
    // `this` is the object the handler holds, so state on the fake proves identity
    const fake = {
      seen: [] as string[],
      async execute(this: { seen: string[] }, token: string) {
        this.seen.push(token);
        return { ok: true as const, value: { userId: "u1" } };
      },
    };
    const call = await start((c) => c.override("currentUser", fake));
    const first = await call("/todos", { token: "t1" });
    const second = await call("/todos", { token: "t2" });
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(fake.seen).toEqual(["t1", "t2"]);
  });
});
