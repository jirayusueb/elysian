// Preload for main.test.ts: migrations that honor the start signal and reject with its reason.
import { once } from "node:events";
import { Database } from "../../src/shared/infrastructure/database";

Database.prototype.migrate = async function (signal?: AbortSignal) {
  if (!signal) throw new Error("migrate received no signal");
  console.log("init started");
  await once(signal, "abort");
  signal.throwIfAborted();
};
