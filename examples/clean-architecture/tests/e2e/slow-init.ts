// Preload for main.test.ts: migrations hold until SIGTERM arrives, so the signal always lands
// during start(). Fails outright if main registered its handlers after starting init().
import { once } from "node:events";
import { Database } from "../../src/shared/infrastructure/database";

const migrate = Object.getOwnPropertyDescriptor(Database.prototype, "migrate")!
  .value as (this: Database) => void;
Database.prototype.migrate = async function (this: Database) {
  if (process.listenerCount("SIGTERM") === 0)
    throw new Error("SIGTERM handler registered after start()");
  console.log("init started");
  await once(process, "SIGTERM");
  migrate.call(this);
};
