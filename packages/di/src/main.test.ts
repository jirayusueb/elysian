import { describe, expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import { ContainerError, Registry } from "./index";
import { type Startable, run } from "./main";

const fixture = new URL("../test/fixtures/main-scenario.ts", import.meta.url)
  .pathname;

function watch(stream: ReadableStream<Uint8Array>) {
  let text = "";
  let finished = false;
  const waiters = new Set<() => void>();
  const wake = () => {
    for (const resolve of waiters) resolve();
    waiters.clear();
  };
  const done = (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      text += decoder.decode(chunk, { stream: true });
      wake();
    }
    finished = true;
    wake();
  })();
  return {
    done,
    get text() {
      return text;
    },
    async until(marker: string) {
      while (!text.includes(marker)) {
        if (finished) throw new Error(`stream ended before "${marker}"`);
        const { promise, resolve } = Promise.withResolvers<void>();
        waiters.add(resolve);
        await promise;
      }
    },
  };
}

type Child = {
  signal(name: "SIGTERM" | "SIGUSR2"): void;
  until(marker: string): Promise<void>;
};

async function spawn(scenario: string, act?: (child: Child) => Promise<void>) {
  const proc = Bun.spawn(["bun", fixture, scenario], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = watch(proc.stdout);
  const err = watch(proc.stderr);
  try {
    await act?.({
      signal: (name) => proc.kill(name),
      until: (marker) => out.until(marker),
    });
    const code = await proc.exited;
    await Promise.all([out.done, err.done]);
    return {
      code,
      lines: out.text.split("\n").filter(Boolean),
      stderr: err.text,
    };
  } finally {
    proc.kill("SIGKILL");
  }
}

const afterReady = async (child: Child) => {
  await child.until("ready");
  child.signal("SIGTERM");
};

describe("runMain", () => {
  test("a signal runs the cleanup function, then disposes, and exits 0", async () => {
    const result = await spawn("clean", afterReady);
    expect(result.lines).toEqual(["ready", "cleanup", "dispose res"]);
    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
  });

  test("stopSignals are strings: a custom signal stops the run like SIGTERM", async () => {
    const result = await spawn("custom-signal", async (child) => {
      await child.until("ready");
      child.signal("SIGUSR2");
    });
    expect(result.lines).toEqual(["ready", "cleanup", "dispose res"]);
    expect(result.code).toBe(0);
  });

  test("a signal during a slow start exits 0 without serving or logging", async () => {
    const result = await spawn("slow-start", afterReady);
    expect(result.lines).toEqual(["ready", "dispose res"]);
    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
  });

  test("a failed start is logged and exits 1 without serving", async () => {
    const result = await spawn("start-fails");
    expect(result.lines).toEqual(["dispose res"]);
    expect(result.stderr).toContain("start boom");
    expect(result.code).toBe(1);
  });

  test("serve throwing disposes the container and exits 1", async () => {
    const result = await spawn("serve-throws");
    expect(result.lines).toEqual(["ready", "dispose res"]);
    expect(result.stderr).toContain("serve boom");
    expect(result.code).toBe(1);
  });

  test("abort(error) from a provider logs it, stops serving, disposes and exits 1", async () => {
    const result = await spawn("stop");
    expect(result.lines).toEqual(["ready", "cleanup", "dispose res"]);
    expect(result.stderr).toContain("provider crashed");
    expect(result.code).toBe(1);
  });

  test("abort(error) from a disposer after an OS signal stop is reported and exits 1", async () => {
    const result = await spawn("late-abort-error", afterReady);
    expect(result.stderr).toContain("queue drain failed");
    expect(result.code).toBe(1);
  });

  test("a signal option aborted without a reason stops serving, disposes and exits 0", async () => {
    const result = await spawn("signal-clean");
    expect(result.lines).toEqual(["ready", "cleanup", "dispose res"]);
    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
  });

  test("stopTimeout forces exit 1 when the cleanup function hangs", async () => {
    const result = await spawn("stop-timeout", afterReady);
    expect(result.stderr).toContain("stop took longer than stopTimeout");
    expect(result.code).toBe(1);
  });

  test("stopTimeout forces exit 1 when abort(error) stopped the run and the cleanup function hangs", async () => {
    const result = await spawn("stop-error-timeout");
    expect(result.lines).toEqual(["ready"]);
    expect(result.stderr).toContain("stop took longer than stopTimeout");
    expect(result.code).toBe(1);
  });

  test("stopTimeout forces exit 1 when abort(error) arrives during a start that hangs", async () => {
    const result = await spawn("stop-error-during-start-timeout");
    expect(result.lines).toEqual(["ready"]);
    expect(result.stderr).toContain("stop took longer than stopTimeout");
    expect(result.code).toBe(1);
  });

  test("a second signal while the cleanup function hangs exits 1", async () => {
    const result = await spawn("hung-stop", async (child) => {
      await afterReady(child);
      await child.until("stopping");
      child.signal("SIGTERM");
    });
    expect(result.lines).toEqual(["ready", "stopping"]);
    expect(result.stderr).toContain("second SIGTERM while stopping");
    expect(result.code).toBe(1);
  });
});

const throws = (message: string) => () => {
  throw new Error(message);
};

function resource(log: string[], name: string, dispose?: () => unknown) {
  return {
    async [Symbol.asyncDispose]() {
      log.push(`dispose ${name}`);
      await dispose?.();
    },
  };
}

// Runs `run()` and returns once serve was called, so a test can stop it.
function startRun<S extends Startable>(
  source: Parameters<typeof run<S>>[0],
  serve: Parameters<typeof run<S>>[1],
  controller = new AbortController(),
) {
  const errors: unknown[] = [];
  const served = Promise.withResolvers<void>();
  const code = run(
    source,
    async (container, signal) => {
      try {
        return await serve(container, signal);
      } finally {
        served.resolve();
      }
    },
    { signal: controller.signal, onError: (e) => errors.push(e) },
  );
  return { code, errors, served: served.promise, controller };
}

describe("run", () => {
  test("plain JavaScript without a signal rejects with a TypeError instead of hanging", async () => {
    const call = run as (...args: unknown[]) => Promise<0 | 1>;
    for (const options of [undefined, {}])
      expect(
        call(new Registry().value("n", 1), () => {}, options),
      ).rejects.toEqual(
        new TypeError("run() needs { signal }: the AbortSignal that stops it"),
      );
  });

  test.each([
    ["object", { [Symbol.asyncDispose]: async () => {} }],
    ["null", null],
  ])(
    "serve returning %s (plain JavaScript) is reported while serving and resolves 1",
    async (type, value) => {
      const r = startRun(new Registry().value("n", 1), () => value as never);
      await r.served;
      await Promise.resolve();
      expect(r.errors).toEqual([
        new TypeError(
          `serve must return a cleanup function or nothing, got ${type}`,
        ),
      ]);
      // no external abort: the run stops by itself
      expect(await r.code).toBe(1);
      expect(r.errors).toHaveLength(1);
    },
  );

  test("a stop runs the cleanup function, then disposes, and resolves 0; process listeners are untouched", async () => {
    const before = ["SIGTERM", "SIGINT"].map((s) => process.listenerCount(s));
    const log: string[] = [];
    const r = startRun(
      new Registry().factory("res", () => resource(log, "res")),
      () => {
        log.push("serve");
        return () => void log.push("cleanup");
      },
    );
    await r.served;
    expect(log).toEqual(["serve"]);
    r.controller.abort();
    expect(await r.code).toBe(0);
    expect(log).toEqual(["serve", "cleanup", "dispose res"]);
    expect(r.errors).toEqual([]);
    expect(["SIGTERM", "SIGINT"].map((s) => process.listenerCount(s))).toEqual(
      before,
    );
  });

  test("serve failing after a stop is still reported and resolves 1", async () => {
    const controller = new AbortController();
    const r = startRun(
      new Registry().value("n", 1),
      async () => {
        controller.abort();
        await Promise.resolve();
        throw new Error("listen failed");
      },
      controller,
    );
    expect(await r.code).toBe(1);
    expect(r.errors.map((e) => (e as Error).message)).toEqual([
      "listen failed",
    ]);
  });

  test("serve rejecting with an AbortError after a stop is a clean stop", async () => {
    const controller = new AbortController();
    const r = startRun(
      new Registry().value("n", 1),
      async () => {
        controller.abort("SIGTERM");
        await Promise.resolve();
        throw new DOMException("stopped", "AbortError");
      },
      controller,
    );
    expect(await r.code).toBe(0);
    expect(r.errors).toEqual([]);
  });

  test("a stop while a child container starts resolves 0", async () => {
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
    const code = run(
      new Registry().factory("replica", (_deps, { signal }) =>
        child.start({ signal }),
      ),
      () => {},
      { signal: controller.signal, onError: () => {} },
    );
    controller.abort();
    expect(await code).toBe(0);
  });

  test("serve rejecting with undefined resolves 1 and reports undefined", async () => {
    const r = startRun(new Registry().value("n", 1), () =>
      Promise.reject(undefined),
    );
    expect(await r.code).toBe(1);
    expect(r.errors).toEqual([undefined]);
  });

  test("serve rejecting with the stop signal's reason is a clean stop", async () => {
    const r = startRun(
      new Registry().value("n", 1),
      async (_container, signal) => {
        const { promise, reject } = Promise.withResolvers<never>();
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
        // Not an Error, so the abort is a stop; only `cause === signal.reason` classifies the rejection.
        queueMicrotask(() => r.controller.abort("stop"));
        return promise;
      },
    );
    expect(await r.code).toBe(0);
    expect(r.errors).toEqual([]);
  });

  test("any object with start(options) resolving a disposable is a source", async () => {
    const log: string[] = [];
    const handWritten = {
      async start(_options: { signal?: AbortSignal | undefined }) {
        return {
          port: 80,
          [Symbol.asyncDispose]: async () => void log.push("dispose"),
        };
      },
    };
    const r = startRun(handWritten, (container) => {
      log.push(`serve ${container.port}`);
    });
    await r.served;
    r.controller.abort();
    expect(await r.code).toBe(0);
    expect(log).toEqual(["serve 80", "dispose"]);
  });

  test("serve gets the container and a signal that aborts on stop", async () => {
    let received: AbortSignal | undefined;
    const r = startRun(new Registry().value("n", 7), (container, signal) => {
      received = signal;
      expect(container.n).toBe(7);
    });
    await r.served;
    expect(received?.aborted).toBe(false);
    r.controller.abort();
    await r.code;
    expect(received?.aborted).toBe(true);
  });

  test("an already aborted signal resolves 0 without serving", async () => {
    const controller = new AbortController();
    controller.abort();
    let served = false;
    const code = await run(
      new Registry().value("n", 1),
      () => void (served = true),
      controller,
    );
    expect(code).toBe(0);
    expect(served).toBe(false);
  });

  test("a failed start resolves 1, reports a ContainerError and serves nothing", async () => {
    const log: string[] = [];
    const errors: unknown[] = [];
    const code = await run(
      new Registry()
        .factory("res", () => resource(log, "res"))
        .factory("bad", throws("start boom")),
      () => void log.push("serve"),
      { signal: new AbortController().signal, onError: (e) => errors.push(e) },
    );
    expect(code).toBe(1);
    expect(log).toEqual(["dispose res"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(ContainerError);
    expect((errors[0] as ContainerError).code).toBe("buildFailed");
  });

  test("serve throwing disposes the container and resolves 1", async () => {
    const log: string[] = [];
    const errors: unknown[] = [];
    const failure = new Error("serve boom");
    const code = await run(
      new Registry().factory("res", () => resource(log, "res")),
      () => {
        throw failure;
      },
      { signal: new AbortController().signal, onError: (e) => errors.push(e) },
    );
    expect(code).toBe(1);
    expect(log).toEqual(["dispose res"]);
    expect(errors).toEqual([failure]);
  });

  test("an async serve rejection resolves 1", async () => {
    const errors: unknown[] = [];
    const code = await run(
      new Registry().value("n", 1),
      async () => {
        throw new Error("late");
      },
      { signal: new AbortController().signal, onError: (e) => errors.push(e) },
    );
    expect(code).toBe(1);
    expect(errors).toHaveLength(1);
  });

  test("a cleanup function that throws still disposes and resolves 1", async () => {
    const log: string[] = [];
    const r = startRun(
      new Registry().factory("res", () => resource(log, "res")),
      () => throws("stop boom"),
    );
    await r.served;
    r.controller.abort();
    expect(await r.code).toBe(1);
    expect(log).toEqual(["dispose res"]);
    expect((r.errors[0] as Error).message).toBe("stop boom");
  });

  test("a disposer that throws resolves 1 and reports a dispose ContainerError", async () => {
    const r = startRun(
      new Registry().factory("res", () =>
        resource([], "res", throws("dispose boom")),
      ),
      () => {},
    );
    await r.served;
    r.controller.abort();
    expect(await r.code).toBe(1);
    expect(r.errors).toHaveLength(1);
    const e = r.errors[0] as ContainerError;
    expect(e).toBeInstanceOf(ContainerError);
    expect([e.code, e.key]).toEqual(["disposeFailed", "res"]);
  });

  test("abort(error) from a provider reports it once, stops serving, disposes and resolves 1", async () => {
    const log: string[] = [];
    const failure = new Error("x");
    const controller = new AbortController();
    const code = await run(
      new Registry()
        .factory("res", () => resource(log, "res"))
        .factory("crasher", () => ({ crash: () => controller.abort(failure) })),
      (container) => {
        log.push("serve");
        container.crasher.crash();
        return () => void log.push("cleanup");
      },
      {
        signal: controller.signal,
        onError: (e) => log.push(`error ${(e as Error).message}`),
      },
    );
    expect(code).toBe(1);
    expect(log).toEqual(["serve", "error x", "cleanup", "dispose res"]);
  });

  test("abort() without a reason stops with 0 and reports nothing", async () => {
    const log: string[] = [];
    const controller = new AbortController();
    const code = await run(
      new Registry()
        .factory("res", () => resource(log, "res"))
        .factory("crasher", () => ({ stop: () => controller.abort() })),
      (container) => {
        container.crasher.stop();
        return () => void log.push("cleanup");
      },
      {
        signal: controller.signal,
        onError: (e) => log.push(`error ${String(e)}`),
      },
    );
    expect(code).toBe(0);
    expect(log).toEqual(["cleanup", "dispose res"]);
  });

  test("AbortSignal.timeout stops with 0 and reports nothing", async () => {
    const errors: unknown[] = [];
    const code = await run(new Registry().value("n", 1), () => {}, {
      signal: AbortSignal.timeout(20),
      onError: (e) => errors.push(e),
    });
    expect(code).toBe(0);
    expect(errors).toEqual([]);
  });

  test("abort(error) while serving calls onError once with it and resolves 1", async () => {
    const failure = new Error("serving");
    const r = startRun(new Registry().value("n", 1), () => {});
    await r.served;
    r.controller.abort(failure);
    expect(await r.code).toBe(1);
    expect(r.errors).toEqual([failure]);
  });

  test("abort(error) before run reports it once, resolves 1 and serves nothing", async () => {
    const failure = new Error("early");
    const controller = new AbortController();
    controller.abort(failure);
    let served = false;
    const r = startRun(
      new Registry().value("n", 1),
      () => void (served = true),
      controller,
    );
    expect(await r.code).toBe(1);
    expect(r.errors).toEqual([failure]);
    expect(served).toBe(false);
  });

  test("abort(error) during start resolves 1, rolls back and reports it once", async () => {
    const log: string[] = [];
    const errors: unknown[] = [];
    const failure = new Error("early");
    const controller = new AbortController();
    const code = await run(
      new Registry()
        .factory("res", () => resource(log, "res"))
        .factory("crasher", async (_deps, { signal }) => {
          controller.abort(failure);
          await sleep(60_000, undefined, { signal });
        }),
      () => void log.push("serve"),
      { signal: controller.signal, onError: (e) => errors.push(e) },
    );
    expect(code).toBe(1);
    expect(log).toEqual(["dispose res"]);
    expect(errors).toEqual([failure]);
  });

  test("a stop during a slow start rolls back, resolves 0 and reports nothing", async () => {
    const log: string[] = [];
    const controller = new AbortController();
    const entered = Promise.withResolvers<void>();
    const errors: unknown[] = [];
    const code = run(
      new Registry()
        .factory("res", () => resource(log, "res"))
        .factory("slow", async (_deps, { signal }) => {
          entered.resolve();
          await sleep(60_000, undefined, { signal });
        }),
      () => void log.push("serve"),
      { signal: controller.signal, onError: (e) => errors.push(e) },
    );
    await entered.promise;
    controller.abort();
    expect(await code).toBe(0);
    expect(log).toEqual(["dispose res"]);
    expect(errors).toEqual([]);
  });

  test("a stop during start whose rollback fails resolves 1 and reports the error", async () => {
    const controller = new AbortController();
    const entered = Promise.withResolvers<void>();
    const errors: unknown[] = [];
    const code = run(
      new Registry()
        .factory("res", () => resource([], "res", throws("dispose boom")))
        .factory("slow", async (_deps, { signal }) => {
          entered.resolve();
          await sleep(60_000, undefined, { signal });
        }),
      () => {},
      { signal: controller.signal, onError: (e) => errors.push(e) },
    );
    await entered.promise;
    controller.abort();
    expect(await code).toBe(1);
    expect(errors).toHaveLength(1);
    const e = errors[0] as ContainerError;
    expect(e.code).toBe("aborted");
    expect(e.disposeErrors).toHaveLength(1);
    expect(e.disposeErrors[0]!.code).toBe("disposeFailed");
  });

  test("a rejection shaped like an aborted ContainerError from another copy is a clean stop", async () => {
    const foreign = Object.assign(new Error("aborted"), {
      name: "ContainerError",
      code: "aborted",
      disposeErrors: [],
    });
    const errors: unknown[] = [];
    const controller = new AbortController();
    const code = run(
      {
        async start() {
          controller.abort();
          throw foreign;
        },
      },
      () => {},
      { signal: controller.signal, onError: (e) => errors.push(e) },
    );
    expect(await code).toBe(0);
    expect(errors).toEqual([]);
  });

  test("stopTimeout resolves 1 and reports when the cleanup hangs", async () => {
    const errors: unknown[] = [];
    const controller = new AbortController();
    const served = Promise.withResolvers<void>();
    const code = run(
      new Registry().value("n", 1),
      () => {
        served.resolve();
        return () => new Promise(() => {});
      },
      {
        signal: controller.signal,
        stopTimeout: 30,
        onError: (e) => errors.push(e),
      },
    );
    await served.promise;
    controller.abort();
    expect(await code).toBe(1);
    expect(errors.map((e) => (e as Error).message)).toEqual([
      "stop took longer than stopTimeout (30 ms)",
    ]);
  });

  test("stopTimeout reports a TimeoutError", async () => {
    const errors: unknown[] = [];
    const controller = new AbortController();
    const served = Promise.withResolvers<void>();
    const code = run(
      new Registry().value("n", 1),
      () => {
        served.resolve();
        return () => new Promise(() => {});
      },
      {
        signal: controller.signal,
        stopTimeout: 30,
        onError: (e) => errors.push(e),
      },
    );
    await served.promise;
    controller.abort();
    expect(await code).toBe(1);
    expect((errors[0] as Error).name).toBe("TimeoutError");
  });

  test("a class with a static start() is a startable, started and stopped with code 0", async () => {
    const log: string[] = [];
    class App {
      static async start(): Promise<AsyncDisposable> {
        log.push("start");
        return { [Symbol.asyncDispose]: async () => void log.push("dispose") };
      }
    }
    const controller = new AbortController();
    const served = Promise.withResolvers<void>();
    const code = run(
      App,
      () => {
        served.resolve();
      },
      { signal: controller.signal },
    );
    await served.promise;
    controller.abort();
    expect(await code).toBe(0);
    expect(log).toEqual(["start", "dispose"]);
  });

  test("a cleanup function provided as a key still runs", async () => {
    const log: string[] = [];
    const r = startRun(
      new Registry().value("shutdown", () => log.push("shutdown")),
      (container) => container.shutdown,
    );
    await r.served;
    r.controller.abort();
    expect(await r.code).toBe(0);
    expect(log).toEqual(["shutdown"]);
  });
});
