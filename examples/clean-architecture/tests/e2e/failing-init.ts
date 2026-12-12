// Preload for main.test.ts: migrations that fail outright.
import { Database } from "../../src/shared/infrastructure/database";

Database.prototype.migrate = async function () {
  console.log("init started");
  throw new Error("migration failed");
};
