import { setTimeout as sleep } from "node:timers/promises";
import { Registry } from "../../src/index.ts";
import { runMain } from "../../src/main.ts";

const say = (line: string) => console.log(line);
const base = () =>
  new Registry().factory("res", () => ({
    [Symbol.asyncDispose]: async () => say("dispose res"),
  }));

const scenarios: Record<string, () => Promise<never>> = {
  clean: () =>
    runMain(base(), () => {
      say("ready");
      return () => say("cleanup");
    }),
  "custom-signal": () =>
    runMain(
      base(),
      () => {
        say("ready");
        return () => say("cleanup");
      },
      { stopSignals: ["SIGUSR2"] },
    ),
  "slow-start": () =>
    runMain(
      base().factory("slow", (_deps, { signal }) => {
        say("ready");
        return sleep(60_000, undefined, { signal });
      }),
      () => say("served"),
    ),
  "start-fails": () =>
    runMain(
      base().factory("bad", (): number => {
        throw new Error("start boom");
      }),
      () => say("served"),
    ),
  "serve-throws": () =>
    runMain(base(), () => {
      say("ready");
      throw new Error("serve boom");
    }),
  stop: () => {
    const controller = new AbortController();
    return runMain(
      base().factory("crasher", () => ({
        crash: () => controller.abort(new Error("provider crashed")),
      })),
      (container) => {
        say("ready");
        container.crasher.crash();
        return () => say("cleanup");
      },
      { signal: controller.signal },
    );
  },
  "late-abort-error": () => {
    const controller = new AbortController();
    return runMain(
      base().factory("drain", (_deps, { defer }) => {
        defer(() => controller.abort(new Error("queue drain failed")));
        return 0;
      }),
      () => say("ready"),
      { signal: controller.signal },
    );
  },
  "signal-clean": () => {
    const controller = new AbortController();
    return runMain(
      base(),
      () => {
        say("ready");
        controller.abort();
        return () => say("cleanup");
      },
      { signal: controller.signal },
    );
  },
  "stop-error-timeout": () => {
    const controller = new AbortController();
    return runMain(
      base().factory("crasher", () => ({
        crash: () => controller.abort(new Error("provider crashed")),
      })),
      (container) => {
        say("ready");
        container.crasher.crash();
        return () => new Promise<void>(() => {});
      },
      { stopTimeout: 50, signal: controller.signal },
    );
  },
  "stop-error-during-start-timeout": () => {
    const controller = new AbortController();
    return runMain(
      base()
        .factory("crasher", () => {
          setTimeout(() => controller.abort(new Error("queue died")), 10);
          return 1;
        })
        // Ignores the signal and holds a handle, like a connect-retry loop.
        .factory("hung", () => {
          setInterval(() => {}, 1_000);
          say("ready");
          return new Promise<never>(() => {});
        }),
      () => {},
      { stopTimeout: 50, signal: controller.signal },
    );
  },
  "hung-stop": () =>
    runMain(base(), () => {
      say("ready");
      return () => {
        say("stopping");
        return new Promise<void>(() => {});
      };
    }),
  "stop-timeout": () =>
    runMain(
      base(),
      () => {
        say("ready");
        return () => new Promise<void>(() => {});
      },
      { stopTimeout: 50 },
    ),
};

await scenarios[process.argv[2] ?? ""]!();
