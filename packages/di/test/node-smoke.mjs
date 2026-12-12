import { spawn } from "node:child_process";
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

const fixture = new URL("./fixtures/node-main.mjs", import.meta.url);
const child = spawn(process.execPath, [fixture.pathname], {
  stdio: ["ignore", "pipe", "inherit"],
});
let output = "";
const exited = new Promise((resolve) => child.on("exit", resolve));
for await (const chunk of child.stdout) {
  output += chunk;
  if (output.includes("ready")) child.kill("SIGTERM");
}
const code = await exited;
if (code !== 0 || output !== "ready\ncleanup\ndispose res\n") {
  throw new Error(`runMain without a handle: exit ${code}, output ${output}`);
}
console.log("ok");
