// Preload for main.test.ts: migrations that ignore the start signal, so start() stays pending
// and only a second signal (the OS default) can end the process.
import { Database } from "../../src/shared/infrastructure/database";

Database.prototype.migrate = async function () {
  // Emitted in the same dispatch as main's handler: once printed, the first stop has happened.
  process.once("SIGTERM", () => console.log("stop requested"));
  console.log("init started");
  await Promise.withResolvers<void>().promise;
};
