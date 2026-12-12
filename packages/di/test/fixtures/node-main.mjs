import { Registry } from "../../dist/index.js";
import { runMain } from "../../dist/main.js";

const registry = new Registry().factory("res", () => ({
  [Symbol.asyncDispose]: async () => console.log("dispose res"),
}));

// No handle of its own: Node would exit 13 before the signal if runMain did not hold one.
await runMain(registry, () => {
  console.log("ready");
  return () => console.log("cleanup");
});
