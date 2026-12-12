// Preload for main.test.ts: migrations that fail after SIGTERM already arrived.
import { once } from "node:events";
import { Database } from "../../src/shared/infrastructure/database";

Database.prototype.migrate = async function () {
  if (process.listenerCount("SIGTERM") === 0)
    throw new Error("SIGTERM handler registered after start()");
  console.log("init started");
  await once(process, "SIGTERM");
  throw new Error("migration failed");
};
