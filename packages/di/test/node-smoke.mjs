import { Registry } from "../dist/index.js";

class Db {
  closed = false;
  async [Symbol.asyncDispose]() {
    this.closed = true;
  }
}
class Repo {
  #deps;
  constructor(deps) {
    this.#deps = deps;
  }
  db() {
    return this.#deps.db;
  }
}

const authModule = new Registry().class("repo", Repo);
const registry = new Registry()
  .class("db", Db)
  .include(authModule)
  .factory("answer", async () => 42);
const container = await registry.start();
const { db, repo } = container;
if (container.answer !== 42) throw new Error("factory failed");
if (repo.db() !== db) throw new Error("wiring failed");
if (!Object.isFrozen(container)) throw new Error("container not frozen");
await container[Symbol.asyncDispose]();
if (!db.closed) throw new Error("dispose failed");
if (container.db !== db) throw new Error("key unreadable after dispose");
try {
  new Registry().value("then", 1);
  throw new Error("then should be reserved");
} catch (error) {
  if (!(error instanceof TypeError)) throw error;
}

console.log("ok");
