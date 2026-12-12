import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import {
  ContainerError,
  type ContainerErrorCode,
  type ContainerOf,
  type FactoryContext,
  Registry,
} from "./index";

async function caught(promise: PromiseLike<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("did not reject");
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("did not throw");
}

function expectFailure(
  error: unknown,
  code: ContainerErrorCode,
  key: string | undefined,
): ContainerError {
  expect(error).toBeInstanceOf(ContainerError);
  const e = error as ContainerError;
  expect(e.code).toBe(code);
  expect(e.key).toBe(key);
  return e;
}

const boom = (): never => {
  throw new Error("boom");
};

// A resource that logs its disposal; `dispose` adds behaviour (e.g. throw).
function resource(log: string[], name: string, dispose?: () => unknown) {
  return {
    name,
    async [Symbol.asyncDispose]() {
      log.push(`dispose ${name}`);
      await dispose?.();
    },
  };
}

class Db {
  static built = 0;
  constructor() {
    Db.built++;
  }
}
class Repo {
  constructor(readonly deps: { db: Db }) {}
}

describe("start", () => {
  test("builds in registration order and awaits each factory before the next key", async () => {
    const log: string[] = [];
    await new Registry()
      .factory("a", async () => {
        log.push("start a");
        await Promise.resolve();
        await Promise.resolve();
        log.push("end a");
        return 1;
      })
      .factory("b", () => {
        log.push("build b");
        return 2;
      })
      .start();
    expect(log).toEqual(["start a", "end a", "build b"]);
  });

  test("class gets the deps; the class instance is not awaited even with a then method", async () => {
    class Thenable {
      constructor(readonly deps: { n: number }) {}
      // oxlint-disable-next-line unicorn/no-thenable
      then(): never {
        throw new Error("awaited");
      }
    }
    const container = await new Registry()
      .value("n", 1)
      .class("t", Thenable)
      .start();
    expect(container.t).toBeInstanceOf(Thenable);
    expect(container.t.deps.n).toBe(1);
  });

  test("a class keeps its own deps object: it never sees later keys and is not the container", async () => {
    class Keeper {
      constructor(readonly deps: Record<string, unknown>) {}
    }
    const container = await new Registry()
      .value("early", 0)
      .class("keeper", Keeper as new (deps: object) => Keeper)
      .value("late", 1)
      .start();
    const { deps } = container.keeper as Keeper;
    expect(deps).not.toBe(container as unknown);
    expect(Object.keys(deps)).toEqual(["early"]);
    expect(deps.late).toBeUndefined();
    expect(Symbol.asyncDispose in deps).toBe(false);
  });

  test("a class that writes to its deps changes neither the container nor what a later provider reads", async () => {
    class Writer {
      constructor(cfg: { n: number }) {
        (cfg as { timeout?: number }).timeout ??= 1;
      }
    }
    let later: unknown = "unset";
    const container = await new Registry()
      .value("n", 1)
      .class("w", Writer)
      .factory("reader", (deps) => {
        later = (deps as Record<string, unknown>).timeout;
        return 1;
      })
      .start();
    expect(later).toBeUndefined();
    expect(Object.keys(container)).toEqual(["n", "w", "reader"]);
    expect(
      (container as unknown as Record<string, unknown>).timeout,
    ).toBeUndefined();
  });

  test("JSON.stringify of a class that keeps its deps does not throw", async () => {
    class Keeper {
      constructor(readonly deps: { n: number }) {}
    }
    const container = await new Registry()
      .value("n", 1)
      .class("keeper", Keeper)
      .start();
    expect(JSON.parse(JSON.stringify(container.keeper))).toEqual({
      deps: { n: 1 },
    });
  });

  test("factory resolves to its awaited value", async () => {
    const container = await new Registry()
      .factory("answer", async () => 42)
      .start();
    expect(container.answer).toBe(42);
  });

  test("spread of deps sees only the keys built so far", async () => {
    let seen: string[] = [];
    await new Registry()
      .value("a", 1)
      .factory("b", (deps) => {
        seen = Object.keys({ ...deps });
        return 2;
      })
      .value("c", 3)
      .start();
    expect(seen).toEqual(["a"]);
  });

  test("a key written through a cast stays local to that provider's deps", async () => {
    let seen: unknown;
    const container = await new Registry()
      .factory("a", (deps) => {
        (deps as Record<string, unknown>).b = "early";
        return 1;
      })
      .value("b", "real")
      .factory("c", (deps) => {
        (deps as Record<string, unknown>).b = "swapped";
        seen = (deps as Record<string, unknown>).b;
        return 3;
      })
      .start();
    expect(seen).toBe("swapped");
    expect(container.b).toBe("real");
  });

  // Well past the hundreds of keys tsc can check; the registry copies its steps per call.
  test("a chain of 2k keys starts in order", async () => {
    let chain = new Registry();
    for (let i = 0; i < 2_000; i++)
      chain = chain.value(`k${i}` as never, i) as unknown as Registry;
    const container = await chain.start();
    expect(Object.keys(container)).toHaveLength(2_000);
    expect((container as unknown as Record<string, unknown>).k1999).toBe(1_999);
  });

  test("an unknown key reads as undefined and the container has only its own keys", async () => {
    const container = await new Registry().value("a", 1).start();
    expect(
      (container as unknown as Record<string, unknown>).nope,
    ).toBeUndefined();
    expect(Object.keys(container)).toEqual(["a"]);
  });

  test("null and undefined results need no disposer", async () => {
    const container = await new Registry()
      .factory("none", () => null)
      .factory("nothing", async () => undefined)
      .start();
    expect(container.none).toBeNull();
    expect(container.nothing).toBeUndefined();
    await container[Symbol.asyncDispose]();
  });

  test("a handler typed with a subset of the keys takes the container directly", async () => {
    const container = await new Registry()
      .class("db", Db)
      .value("n", 1)
      .start();
    const handler = (deps: { db: Db }) => deps.db;
    expect(handler(container)).toBe(container.db);
  });
});

describe("entry point pattern", () => {
  test("the server key is last, so dispose stops it before what it reads", async () => {
    const log: string[] = [];
    const stop = new AbortController();
    const app = await new Registry()
      .factory("db", (_deps, { defer }) => {
        defer(() => void log.push("db"));
        return { query: () => 1 };
      })
      .factory("server", ({ db }, { defer }) => {
        defer(() => void log.push("server"));
        return { port: db.query() };
      })
      .start({ signal: stop.signal });
    expect(app.server.port).toBe(1);
    stop.abort();
    expect(log).toEqual([]);
    await app[Symbol.asyncDispose]();
    expect(log).toEqual(["server", "db"]);
  });
});

describe("factory context", () => {
  test("signal is live during start and aborts with the outer signal", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const seen: boolean[] = [];
    const started = new Registry()
      .factory("a", (_deps, { signal }) => {
        seen.push(signal.aborted);
        return 1;
      })
      .factory("b", async (_deps, { signal }) => {
        controller.abort(reason);
        seen.push(signal.aborted, signal.reason === reason);
        return 2;
      })
      .start({ signal: controller.signal });
    await caught(started);
    expect(seen).toEqual([false, true, true]);
  });

  test("signal never fires after start, even if the outer signal aborts later", async () => {
    const controller = new AbortController();
    let received: AbortSignal | undefined;
    await new Registry()
      .factory("a", (_deps, { signal }) => {
        received = signal;
        return 1;
      })
      .start({ signal: controller.signal });
    controller.abort(new Error("late"));
    expect(received?.aborted).toBe(false);
  });

  test("defer disposes in reverse order, after the value the factory returned", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("x", (_deps, { defer }) => {
        defer(() => void log.push("deferred 1"));
        defer(() => void log.push("deferred 2"));
        return resource(log, "x");
      })
      .factory("y", (_deps, { defer }) => {
        defer(() => void log.push("deferred y"));
        return 1;
      })
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual([
      "deferred y",
      "dispose x",
      "deferred 2",
      "deferred 1",
    ]);
  });

  test("defer lets a factory dispose something it opened before it threw", async () => {
    const log: string[] = [];
    const error = await caught(
      new Registry()
        .factory("a", (_deps, { defer }) => {
          defer(() => void log.push("deferred a"));
          return boom();
        })
        .start(),
    );
    expectFailure(error, "buildFailed", "a");
    expect(log).toEqual(["deferred a"]);
  });

  test("own disposes a resource the factory opened even when it throws later, exactly once", async () => {
    const log: string[] = [];
    const error = await caught(
      new Registry()
        .factory("db", (_deps, { own }) => {
          own(resource(log, "db"));
          return boom();
        })
        .start(),
    );
    expectFailure(error, "buildFailed", "db");
    expect(log).toEqual(["dispose db"]);
  });

  test("an owned helper the factory does not return is disposed by its own disposer", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("client", (_deps, { own }) => {
        own(resource(log, "socket"));
        return resource(log, "client");
      })
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["dispose client", "dispose socket"]);
  });

  test("defer is the custom disposal of a value that has no disposer", async () => {
    const log: string[] = [];
    const pool = { end: () => void log.push("end pool") };
    const container = await new Registry()
      .factory("pool", (_deps, { defer }) => {
        defer(() => pool.end());
        return pool;
      })
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["end pool"]);
  });

  test("own returns its value; returning it from the factory does not dispose it twice", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("db", (_deps, { own }) => own(resource(log, "db")))
      .start();
    expect(container.db.name).toBe("db");
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["dispose db"]);
  });

  test("own disposes at dispose, in order with other owned values", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("a", (_deps, { own }) => {
        own(resource(log, "a1"));
        own(resource(log, "a2"));
        return 1;
      })
      .factory("b", () => resource(log, "b"))
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["dispose b", "dispose a2", "dispose a1"]);
  });

  test("defer and own throw TypeError once the factory settled", async () => {
    let late: FactoryContext | undefined;
    await new Registry()
      .factory("a", (_deps, context) => {
        late = context;
        return 1;
      })
      .start();
    expect(thrown(() => late!.defer(() => {}))).toBeInstanceOf(TypeError);
    expect(thrown(() => late!.own({}))).toBeInstanceOf(TypeError);
  });

  test("a FactoryContext kept by an async factory fails once that factory returned", async () => {
    let late: FactoryContext | undefined;
    await new Registry()
      .factory("a", async (_deps, context) => {
        await Promise.resolve();
        late = context;
      })
      .start();
    expect(thrown(() => late!.defer(() => {}))).toBeInstanceOf(TypeError);
  });

  test("signal also aborts when a later key fails, so leftover work stops before rollback", async () => {
    let received: AbortSignal | undefined;
    const aborts: boolean[] = [];
    await caught(
      new Registry()
        .factory("a", (_deps, { signal }) => {
          received = signal;
          return resource([], "a", () => void aborts.push(received!.aborted));
        })
        .factory("bad", boom)
        .start(),
    );
    expect(aborts).toEqual([true]);
  });

  test("a failing deferred dispose is a dispose failure of its key", async () => {
    const container = await new Registry()
      .factory("a", (_deps, { defer }) => {
        defer(boom);
        return 1;
      })
      .start();
    expectFailure(
      await caught(container[Symbol.asyncDispose]()),
      "disposeFailed",
      "a",
    );
  });
});

describe("dispose", () => {
  test("disposes in reverse build order", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("a", () => resource(log, "a"))
      .factory("b", () => resource(log, "b"))
      .factory("c", () => resource(log, "c"))
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["dispose c", "dispose b", "dispose a"]);
  });

  test("asyncDispose is preferred over dispose, and dispose is used alone", async () => {
    const log: string[] = [];
    const both = {
      [Symbol.asyncDispose]: async () => void log.push("async"),
      [Symbol.dispose]: () => void log.push("sync"),
    };
    const syncOnly = { [Symbol.dispose]: () => void log.push("sync only") };
    const container = await new Registry()
      .factory("both", () => both)
      .factory("syncOnly", () => syncOnly)
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["sync only", "async"]);
  });

  test("a class instance is disposed by its own disposer", async () => {
    const log: string[] = [];
    class Conn {
      [Symbol.dispose]() {
        log.push("conn");
      }
    }
    await (
      await new Registry().class("conn", Conn).start()
    )[Symbol.asyncDispose]();
    expect(log).toEqual(["conn"]);
  });

  test("an alias factory returning a given object does not dispose it twice", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("primaryDb", () => resource(log, "db"))
      .factory("db", ({ primaryDb }) => primaryDb)
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["dispose db"]);
  });

  test("a child container returned by a factory is disposed by the host", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("replica", (_deps, { signal }) =>
        new Registry()
          .factory("conn", () => resource(log, "conn"))
          .start({ signal }),
      )
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["dispose conn"]);
  });

  test("an object shared across two containers with value is left undisposed", async () => {
    const log: string[] = [];
    const shared = resource(log, "shared");
    const one = await new Registry().value("shared", shared).start();
    const two = await new Registry().value("shared", shared).start();
    await one[Symbol.asyncDispose]();
    await two[Symbol.asyncDispose]();
    expect(log).toEqual([]);
  });

  test("value and override results are never disposed", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .value("v", resource(log, "v"))
      .factory("real", () => resource(log, "real"))
      .override("real", resource(log, "fake"))
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual([]);
  });

  test("two keys holding one object dispose it once", async () => {
    const log: string[] = [];
    const shared = resource(log, "shared");
    const container = await new Registry()
      .factory("a", () => shared)
      .factory("b", () => shared)
      .factory("c", ({ a }) => a)
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["dispose shared"]);
  });

  test("a factory returning an object it was given does not dispose it", async () => {
    const log: string[] = [];
    const given = resource(log, "given");
    const container = await new Registry()
      .value("given", given)
      .factory("same", ({ given: g }) => g)
      .start();
    await container[Symbol.asyncDispose]();
    expect(log).toEqual([]);
  });

  test("two failures: rejects with the first in disposal order, the other in disposeErrors, and every disposer ran", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("a", () => resource(log, "a", boom))
      .factory("b", () => resource(log, "b"))
      .factory("c", () => resource(log, "c", boom))
      .start();
    const e = expectFailure(
      await caught(container[Symbol.asyncDispose]()),
      "disposeFailed",
      "c",
    );
    expect(log).toEqual(["dispose c", "dispose b", "dispose a"]);
    expect(e.disposeErrors).toHaveLength(1);
    expectFailure(e.disposeErrors[0], "disposeFailed", "a");
    expect((e.cause as Error).message).toBe("boom");
  });

  test("one failure has no disposeErrors", async () => {
    const container = await new Registry()
      .factory("only", () => resource([], "only", boom))
      .start();
    const e = expectFailure(
      await caught(container[Symbol.asyncDispose]()),
      "disposeFailed",
      "only",
    );
    expect(e.disposeErrors).toEqual([]);
  });

  test("is idempotent, including through asyncDispose, and repeats a failure", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("a", () => resource(log, "a"))
      .start();
    await Promise.all([
      container[Symbol.asyncDispose](),
      container[Symbol.asyncDispose](),
    ]);
    await container[Symbol.asyncDispose]();
    expect(log).toEqual(["dispose a"]);

    const failing = await new Registry()
      .factory("f", () => resource([], "f", boom))
      .start();
    const first = await caught(failing[Symbol.asyncDispose]());
    expect(await caught(failing[Symbol.asyncDispose]())).toBe(first);
  });

  test("keys stay readable after dispose", async () => {
    const container = await new Registry().value("a", 1).start();
    await container[Symbol.asyncDispose]();
    expect(container.a).toBe(1);
  });

  test("the container is frozen and a spread copies the keys, not the disposer", async () => {
    const container = await new Registry().value("a", 1).start();
    expect(Object.isFrozen(container)).toBe(true);
    expect(Object.keys(container)).toEqual(["a"]);
    const copy = { ...container };
    expect(Object.entries(copy)).toEqual([["a", 1]]);
    expect(Symbol.asyncDispose in copy).toBe(false);
  });

  test("two concurrent disposes share one promise and run each disposer once", async () => {
    const log: string[] = [];
    const container = await new Registry()
      .factory("a", () => resource(log, "a"))
      .start();
    const first = container[Symbol.asyncDispose]();
    const second = container[Symbol.asyncDispose]();
    expect(second).toBe(first);
    await first;
    expect(log).toEqual(["dispose a"]);
  });

  test("dispose called from a disposer returns the same promise and disposes nothing twice", async () => {
    const log: string[] = [];
    const inner: PromiseLike<void>[] = [];
    const seen: unknown[] = [];
    const reentrant = (name: string) => () => {
      log.push(name);
      inner.push(container[Symbol.asyncDispose]());
      seen.push(container.a);
    };
    const container = await new Registry()
      .value("a", 1)
      .factory("a2", () => ({ [Symbol.dispose]: reentrant("a") }))
      .factory("b", () => ({ [Symbol.dispose]: reentrant("b") }))
      .start();
    const outer = container[Symbol.asyncDispose]();
    await outer;
    expect(log).toEqual(["b", "a"]);
    expect(inner[0]).toBe(outer);
    expect(inner[1]).toBe(outer);
    expect(seen).toEqual([1, 1]);
  });
});

describe("start failure", () => {
  test("a child container stopped by the same signal makes the host start aborted", async () => {
    const controller = new AbortController();
    const child = new Registry().factory(
      "slow",
      (_deps, { signal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          }),
        ),
    );
    const pending = caught(
      new Registry()
        .factory("replica", (_deps, { signal }) => child.start({ signal }))
        .start({ signal: controller.signal }),
    );
    controller.abort();
    expectFailure(await pending, "aborted", "replica");
  });

  test("an error whose message getter throws still rolls back as buildFailed", async () => {
    const log: string[] = [];
    const odd = new Error("odd");
    Object.defineProperty(odd, "message", {
      get: () => {
        throw new Error("getter");
      },
    });
    const error = await caught(
      new Registry()
        .factory("a", () => resource(log, "a"))
        .factory("b", () => {
          throw odd;
        })
        .start(),
    );
    expect(expectFailure(error, "buildFailed", "b").message).toBe(
      'buildFailed "b"',
    );
    expect(log).toEqual(["dispose a"]);
  });

  test("a disposer getter that throws during start is a buildFailed for that key, and earlier keys are disposed", async () => {
    const log: string[] = [];
    class Bad {
      get [Symbol.asyncDispose](): () => Promise<void> {
        throw new Error("getter");
      }
    }
    const e = expectFailure(
      await caught(
        new Registry()
          .factory("first", () => resource(log, "first"))
          .class("bad", Bad)
          .start(),
      ),
      "buildFailed",
      "bad",
    );
    expect((e.cause as Error).message).toBe("getter");
    expect(log).toEqual(["dispose first"]);
  });

  test("a constructor throw rolls back what was built, in reverse, and rejects buildFailed", async () => {
    const log: string[] = [];
    const error = await caught(
      new Registry()
        .factory("a", () => resource(log, "a"))
        .factory("b", () => resource(log, "b"))
        .factory("bad", boom)
        .factory("never", () => resource(log, "never"))
        .start(),
    );
    const e = expectFailure(error, "buildFailed", "bad");
    expect((e.cause as Error).message).toBe("boom");
    expect(e.message).toContain("boom");
    expect(e.disposeErrors).toEqual([]);
    expect(log).toEqual(["dispose b", "dispose a"]);
  });

  test("a class constructor throw is buildFailed", async () => {
    class Bad {
      constructor() {
        throw new Error("ctor");
      }
    }
    expectFailure(
      await caught(new Registry().class("bad", Bad).start()),
      "buildFailed",
      "bad",
    );
  });

  test("an async factory rejection is buildFailed", async () => {
    const error = await caught(
      new Registry()
        .factory("a", async () => {
          throw new Error("late");
        })
        .start(),
    );
    expectFailure(error, "buildFailed", "a");
  });

  test("a thrown object stays in cause and out of the message", async () => {
    const secret = { token: "s3cret" };
    const e = expectFailure(
      await caught(
        new Registry()
          .factory("a", () => {
            throw secret;
          })
          .start(),
      ),
      "buildFailed",
      "a",
    );
    expect(e.cause).toBe(secret);
    expect(e.message).not.toContain("s3cret");
    expect(e.message).not.toContain("[object");
  });

  test("a ContainerError thrown inside a factory is wrapped, not passed through", async () => {
    const child = new Registry().factory("x", boom);
    const e = expectFailure(
      await caught(new Registry().factory("a", () => child.start()).start()),
      "buildFailed",
      "a",
    );
    expectFailure(e.cause, "buildFailed", "x");
  });

  test("a failed rollback is in disposeErrors, after the buildFailed error", async () => {
    const e = expectFailure(
      await caught(
        new Registry()
          .factory("a", () => resource([], "a", boom))
          .factory("b", () => resource([], "b", boom))
          .factory("bad", () => {
            throw new Error("first");
          })
          .start(),
      ),
      "buildFailed",
      "bad",
    );
    expect((e.cause as Error).message).toBe("first");
    expect(e.disposeErrors).toHaveLength(2);
    expectFailure(e.disposeErrors[0], "disposeFailed", "b");
    expectFailure(e.disposeErrors[1], "disposeFailed", "a");
  });

  test("an already aborted signal rejects aborted without a key, before building anything", async () => {
    const built = Db.built;
    const controller = new AbortController();
    const reason = new Error("already");
    controller.abort(reason);
    const e = expectFailure(
      await caught(
        new Registry().class("db", Db).start({ signal: controller.signal }),
      ),
      "aborted",
      undefined,
    );
    expect(e.cause).toBe(reason);
    expect(Db.built).toBe(built);
  });

  test("an abort while a factory runs rejects aborted at that key and rolls back", async () => {
    const log: string[] = [];
    const controller = new AbortController();
    const reason = new Error("stop");
    const gate = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const started = new Registry()
      .factory("a", () => resource(log, "a"))
      .factory("slow", async (_deps, { signal }) => {
        entered.resolve();
        await gate.promise;
        signal.throwIfAborted();
        return 1;
      })
      .factory("never", () => resource(log, "never"))
      .start({ signal: controller.signal });
    await entered.promise;
    controller.abort(reason);
    gate.resolve();
    const e = expectFailure(await caught(started), "aborted", "slow");
    expect(e.cause).toBe(reason);
    expect(log).toEqual(["dispose a"]);
  });

  test("a factory that ignores the abort is the aborted key, still has its result disposed, and the next key is skipped", async () => {
    const log: string[] = [];
    const controller = new AbortController();
    const e = expectFailure(
      await caught(
        new Registry()
          .factory("a", () => resource(log, "a"))
          .factory("b", async () => {
            controller.abort(new Error("stop"));
            return resource(log, "b");
          })
          .factory("never", () => resource(log, "never"))
          .start({ signal: controller.signal }),
      ),
      "aborted",
      "b",
    );
    expect(e.disposeErrors).toEqual([]);
    expect(log).toEqual(["dispose b", "dispose a"]);
  });

  test("a factory throwing a plain error after the abort is a build failure", async () => {
    const controller = new AbortController();
    const e = expectFailure(
      await caught(
        new Registry()
          .factory("db", () => {
            controller.abort(new Error("stop"));
            throw new Error("migration failed");
          })
          .start({ signal: controller.signal }),
      ),
      "buildFailed",
      "db",
    );
    expect(e.message).toContain("migration failed");
  });

  test("a factory throwing an AbortError after the abort is aborted", async () => {
    const controller = new AbortController();
    expectFailure(
      await caught(
        new Registry()
          .factory("slow", () => {
            controller.abort("stop");
            throw new DOMException("cancelled", "AbortError");
          })
          .start({ signal: controller.signal }),
      ),
      "aborted",
      "slow",
    );
  });

  test("an abort during the last key is still an abort at that key", async () => {
    const log: string[] = [];
    const controller = new AbortController();
    expectFailure(
      await caught(
        new Registry()
          .factory("only", () => {
            controller.abort(new Error("stop"));
            return resource(log, "only");
          })
          .start({ signal: controller.signal }),
      ),
      "aborted",
      "only",
    );
    expect(log).toEqual(["dispose only"]);
  });

  test("a failed rollback after an abort is in disposeErrors", async () => {
    const controller = new AbortController();
    const e = expectFailure(
      await caught(
        new Registry()
          .factory("a", () => resource([], "a", boom))
          .factory("b", () => controller.abort(new Error("stop")))
          .start({ signal: controller.signal }),
      ),
      "aborted",
      "b",
    );
    expect(e.disposeErrors).toHaveLength(1);
    expectFailure(e.disposeErrors[0], "disposeFailed", "a");
  });
});

describe("registry", () => {
  test("is immutable: branches from one base are independent containers", async () => {
    const base = new Registry().value("a", 1);
    const left = base.value("l", "left");
    const right = base.value("r", "right");
    const lc = await left.start();
    const rc = await right.start();
    expect(Object.keys(lc)).toEqual(["a", "l"]);
    expect(Object.keys(rc)).toEqual(["a", "r"]);
    expect(Object.keys(await base.start())).toEqual(["a"]);
  });

  test("start can run twice and builds fresh instances each time", async () => {
    const registry = new Registry().class("db", Db);
    const [one, two] = [await registry.start(), await registry.start()];
    expect(one.db).not.toBe(two.db);
  });

  test("include adds a module's keys after the host's, and each start builds separate instances", async () => {
    const repoModule = new Registry().class("repo", Repo);
    const host = new Registry()
      .value("a", "x")
      .class("db", Db)
      .include(repoModule);
    const [one, two] = [await host.start(), await host.start()];
    expect(Object.keys(one)).toEqual(["a", "db", "repo"]);
    expect(one.repo.deps.db).toBe(one.db);
    expect(one.repo).not.toBe(two.repo);
  });

  test("a class that assigns to an existing dep changes only its own copy", async () => {
    class Writer {
      constructor(deps: { n: number }) {
        deps.n = 2;
      }
    }
    const container = await new Registry()
      .value("n", 1)
      .class("w", Writer)
      .start();
    expect(container.n).toBe(1);
  });

  test("assigning to a key of the container throws and keeps the value", async () => {
    const container = await new Registry().value("n", 1).start();
    const error = thrown(() => {
      // @ts-expect-error the type is read-only too; the runtime must throw as well
      container.n = 2;
    });
    expect(error).toBeInstanceOf(TypeError);
    expect(container.n).toBe(1);
  });

  test("override replaces in place with the fake and skips the real provider", async () => {
    const built = Db.built;
    const fake = { fake: true };
    const container = await new Registry()
      .class("db", Db)
      .factory("mid", () => 1)
      .factory("repo", ({ db }) => db)
      .override("db", fake)
      .start();
    expect(container.db).toBe(fake as never);
    expect(container.repo).toBe(fake as never);
    expect(Db.built).toBe(built);
    expect(Object.keys(container)).toEqual(["db", "mid", "repo"]);
  });

  test("override of an unknown key throws a TypeError at once (types bypassed)", () => {
    const registry = new Registry() as unknown as Registry<{}, { x: number }>;
    expect(thrown(() => registry.override("x", 1))).toEqual(
      new TypeError('"x" was never provided: check the spelling'),
    );
  });

  test("a duplicate key throws a TypeError at once (types bypassed)", () => {
    const registry = new Registry().value("a", 1) as unknown as Registry;
    expect(thrown(() => registry.value("a" as never, 2))).toEqual(
      new TypeError(
        '"a" is already provided: prefix it, or override() it in tests',
      ),
    );
  });

  test("the key then throws a TypeError from every method that adds a key (types bypassed)", () => {
    const registry = new Registry() as unknown as Registry;
    const then = "then" as never;
    for (const add of [
      () => registry.value(then, 1),
      () => registry.class(then, Db as never),
      () => registry.factory(then, () => 1),
    ])
      expect(thrown(add)).toEqual(
        new TypeError('"then" is reserved: pick another key'),
      );
  });

  test("override of then, never provided, throws the unknown-key TypeError (types bypassed)", () => {
    const registry = new Registry() as unknown as Registry;
    expect(
      thrown(() => registry.override("then" as never, 1 as never)),
    ).toEqual(new TypeError('"then" was never provided: check the spelling'));
  });

  test("include of two modules that provide one key throws a TypeError (types bypassed)", () => {
    const one = new Registry().value("shared", 1);
    const two = new Registry().value("shared", 2) as never;
    expect(thrown(() => new Registry().include(one).include(two))).toEqual(
      new TypeError(
        '"shared" is already provided: include a shared module once, or prefix the key',
      ),
    );
  });

  test("include of a module whose key the host provides throws before adding any key", () => {
    const host = new Registry().value("shared", 1);
    const module = new Registry().value("fresh", 2).value("shared", 3) as never;
    expect(thrown(() => host.include(module))).toEqual(
      new TypeError(
        '"shared" is already provided: include a shared module once, or prefix the key',
      ),
    );
  });

  test("include of a non-registry throws a TypeError naming it", () => {
    for (const [value, shown] of [
      [null, "null"],
      [{}, "object"],
      [Object.create(null), "object"],
      [1, "number"],
    ] as const)
      expect(thrown(() => new Registry().include(value as never))).toEqual(
        new TypeError(`include() takes a Registry, got ${shown}`),
      );
  });

  test("include of an object with a start method names another copy of the package", () => {
    const lookalike = { start: async () => ({}) } as never;
    expect(thrown(() => new Registry().include(lookalike))).toEqual(
      new TypeError(
        "this module comes from another copy of this DI package: list it in peerDependencies and dedupe",
      ),
    );
  });

  test("include of a module from another copy of the package throws a TypeError", () => {
    const foreign = Object.create(Registry.prototype) as never;
    expect(thrown(() => new Registry().include(foreign))).toEqual(
      new TypeError(
        "this module comes from another copy of this DI package: list it in peerDependencies and dedupe",
      ),
    );
  });

  test("ContainerOf names the started container, from a registry or a function", async () => {
    const createRegistry = () => new Registry().class("db", Db);
    const registry = createRegistry();
    const fromRegistry: ContainerOf<typeof registry> = await registry.start();
    const fromFunction: ContainerOf<typeof createRegistry> =
      await createRegistry().start();
    expect(fromRegistry.db).toBeInstanceOf(Db);
    expect(fromFunction.db).toBeInstanceOf(Db);
  });
});

describe("messages", () => {
  const cases: [string, () => unknown, string][] = [
    [
      "buildFailed",
      () => new Registry().factory("a", boom).start(),
      'buildFailed "a": boom',
    ],
    [
      "buildFailed with a thrown object",
      () =>
        new Registry()
          .factory("a", () => {
            throw { code: 1 };
          })
          .start(),
      'buildFailed "a"',
    ],
    [
      "aborted before start",
      () => {
        const controller = new AbortController();
        controller.abort(new Error("stop"));
        return new Registry()
          .value("a", 1)
          .start({ signal: controller.signal });
      },
      "aborted: stop",
    ],
    [
      "aborted at a key",
      () => {
        const controller = new AbortController();
        return new Registry()
          .factory("a", () => controller.abort(new Error("stop")))
          .factory("next", () => 1)
          .start({ signal: controller.signal });
      },
      'aborted "a": stop',
    ],
    [
      "disposeFailed",
      async () => {
        const container = await new Registry()
          .factory("a", () => ({ [Symbol.dispose]: boom }))
          .start();
        await container[Symbol.asyncDispose]();
      },
      'disposeFailed "a": boom',
    ],
  ];

  test.each(cases)("%s", async (_name, run, message) => {
    const error = await caught(Promise.resolve().then(run));
    expect(error).toBeInstanceOf(ContainerError);
    expect((error as ContainerError).message).toBe(message);
  });
});

describe("type checking without strictNullChecks", () => {
  test("a fresh registry takes keys and a duplicate still fails with its sentence", () => {
    const root = fileURLToPath(new URL("../../../", import.meta.url));
    const fixture = fileURLToPath(
      new URL("../test/fixtures/non-strict.ts", import.meta.url),
    );
    const result = Bun.spawnSync(
      [
        `${root}node_modules/.bin/tsc`,
        "--noEmit",
        "--strict",
        "--strictNullChecks",
        "false",
        "--target",
        "esnext",
        "--module",
        "esnext",
        "--moduleResolution",
        "bundler",
        "--skipLibCheck",
        "--lib",
        "esnext,dom",
        "--allowImportingTsExtensions",
        "--ignoreConfig",
        fixture,
      ],
      { cwd: root },
    );
    expect(result.stdout.toString()).toBe("");
    expect(result.exitCode).toBe(0);
  });
});
