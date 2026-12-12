// Preload for main.test.ts: migrations that never finish, so stop stays waiting on start()
// and only a second signal can end the process.
import { Database } from "../../src/shared/infrastructure/database";

Database.prototype.migrate = async function () {
  if (process.listenerCount("SIGTERM") === 0)
    throw new Error("SIGTERM handler registered after start()");
  process.once("SIGTERM", () => console.log("got SIGTERM"));
  console.log("init started");
  await Promise.withResolvers<void>().promise;
};
