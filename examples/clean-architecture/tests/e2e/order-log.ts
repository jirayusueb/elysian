// Preload for main.test.ts: logs the dispose order of the server and the database.
import { Elysia } from "elysia";
import { Database } from "../../src/shared/infrastructure/database";

const stopServer = Object.getOwnPropertyDescriptor(Elysia.prototype, "stop")
  ?.value as Elysia["stop"];
Elysia.prototype.stop = function (...args) {
  console.log("server stopped");
  return stopServer.apply(this, args);
};

const closeDb = Database.prototype[Symbol.dispose];
Database.prototype[Symbol.dispose] = function () {
  console.log("db closed");
  closeDb.call(this);
};
