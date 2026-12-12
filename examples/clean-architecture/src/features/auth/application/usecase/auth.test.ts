import { describe, expect, test } from "bun:test";
import { appError } from "../../../../shared/kernel/errors";
import { err, ok } from "../../../../shared/kernel/result";
import { Session } from "../../domain/entity/session";
import type { User } from "../../domain/entity/user";
import type { Email } from "../../domain/value/email";
import type { IPasswordHasher } from "../port/password-hasher";
import type { ISessionRepository } from "../port/session-repository";
import type { IUserRepository } from "../port/user-repository";
import { Authenticate } from "./authenticate";
import { LoginUser } from "./login-user";
import { LogoutUser } from "./logout-user";
import { RegisterUser } from "./register-user";

class FakeUsers implements IUserRepository {
  rows: User[] = [];
  async findByEmail(email: Email) {
    return this.rows.find((u) => u.email.equals(email));
  }
  // Simulates a registration that won the race between findByEmail and add.
  conflictOnAdd = false;
  async add(user: User) {
    if (this.conflictOnAdd)
      return err(appError("CONFLICT", "email already registered"));
    this.rows.push(user);
    return ok(undefined);
  }
}
class FakeSessions implements ISessionRepository {
  rows: Session[] = [];
  async add(session: Session) {
    this.rows.push(session);
  }
  async find(token: string) {
    return this.rows.find((s) => s.id === token);
  }
  async delete(token: string) {
    this.rows = this.rows.filter((s) => s.id !== token);
  }
}
const verified: string[] = [];
const hasher: IPasswordHasher = {
  hash: async (p) => `hashed:${p}`,
  verify: async (p, h) => (verified.push(h), h === `hashed:${p}`),
};

const now = new Date("2030-01-01T00:00:00Z");
const clock = { now: () => now };
let n = 0;
const ids = { next: () => `id-${++n}` };

const setup = () => {
  const users = new FakeUsers();
  const sessions = new FakeSessions();
  const published: object[] = [];
  return {
    users,
    sessions,
    published,
    register: new RegisterUser({
      userRepo: users,
      passwordHasher: hasher,
      ids,
      clock,
      eventPublisher: {
        publish: async (events) => void published.push(...events),
      },
    }),
    login: new LoginUser({
      userRepo: users,
      passwordHasher: hasher,
      sessionRepo: sessions,
      ids,
      clock,
    }),
    authenticate: new Authenticate({ sessionRepo: sessions, clock }),
    logout: new LogoutUser({ sessionRepo: sessions }),
  };
};
const creds = { email: "Ann@Example.com", password: "correct horse" };

describe("RegisterUser", () => {
  test("stores a normalized email and a hashed password", async () => {
    const { register, users } = setup();
    const result = await register.execute(creds);
    expect(result).toMatchObject({
      ok: true,
      value: { email: "ann@example.com" },
    });
    expect(users.rows[0]?.passwordHash).toBe("hashed:correct horse");
  });

  test("rejects a duplicate email with CONFLICT", async () => {
    const { register } = setup();
    await register.execute(creds);
    const again = await register.execute({
      ...creds,
      email: "ann@example.com",
    });
    expect(again).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
  });

  test("returns CONFLICT when add loses a race the fast path missed, and publishes nothing", async () => {
    const { register, users, published } = setup();
    users.conflictOnAdd = true;
    expect(await register.execute(creds)).toMatchObject({
      ok: false,
      error: { code: "CONFLICT" },
    });
    expect(published).toEqual([]);
  });

  test("publishes UserRegistered once the user is stored", async () => {
    const { register, published } = setup();
    const result = await register.execute(creds);
    if (!result.ok) throw new Error("setup failed");
    expect(published).toEqual([
      { type: "UserRegistered", userId: result.value.id },
    ]);
  });

  test("rejects a short password and a bad email with VALIDATION", async () => {
    const { register } = setup();
    expect(
      await register.execute({ ...creds, password: "short" }),
    ).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(await register.execute({ ...creds, email: "nope" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
  });
});

describe("LoginUser and Authenticate", () => {
  test("a login token authenticates the user", async () => {
    const { register, login, authenticate } = setup();
    const user = await register.execute(creds);
    const session = await login.execute(creds);
    if (!user.ok || !session.ok) throw new Error("setup failed");
    expect(await authenticate.execute(session.value.token)).toEqual({
      ok: true,
      value: { userId: user.value.id },
    });
  });

  test("a wrong password and an unknown email give the same answer, and both run a hash verification", async () => {
    const { register, login } = setup();
    verified.length = 0;
    await register.execute(creds);
    const wrong = await login.execute({ ...creds, password: "wrong wrong" });
    const unknown = await login.execute({ ...creds, email: "x@example.com" });
    expect(wrong).toEqual(unknown);
    expect(wrong).toMatchObject({ ok: false, error: { code: "UNAUTHORIZED" } });
    expect(verified).toHaveLength(2);
    expect(verified[1]).not.toBe(verified[0]);
  });

  test("an expired session is rejected", async () => {
    const { sessions, authenticate } = setup();
    sessions.rows.push(new Session({ id: "t", userId: "u", expiresAt: now }));
    expect(await authenticate.execute("t")).toMatchObject({ ok: false });
  });

  test("an expired session is deleted on lookup", async () => {
    const { sessions, authenticate } = setup();
    sessions.rows.push(new Session({ id: "t", userId: "u", expiresAt: now }));
    await authenticate.execute("t");
    expect(sessions.rows).toEqual([]);
  });

  test("logout invalidates the token", async () => {
    const { register, login, authenticate, logout } = setup();
    await register.execute(creds);
    const session = await login.execute(creds);
    if (!session.ok) throw new Error("setup failed");
    await logout.execute(session.value.token);
    expect(await authenticate.execute(session.value.token)).toMatchObject({
      ok: false,
    });
  });
});
