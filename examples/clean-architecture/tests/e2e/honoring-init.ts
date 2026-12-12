// Preload for main.test.ts: migrations that honor the start signal and stop with its reason.
import { once } from "node:events";
import { Database } from "../../src/shared/infrastructure/database";

Database.prototype.migrate = async function (signal?: AbortSignal) {
  if (process.listenerCount("SIGTERM") === 0)
    throw new Error("SIGTERM handler registered after start()");
  if (!signal) throw new Error("migrate received no signal");
  console.log("init started");
  await once(signal, "abort");
  throw signal.reason;
};
