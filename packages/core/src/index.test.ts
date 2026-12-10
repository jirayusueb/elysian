import { expect, test } from "bun:test";
import { greet } from "./index";

test("greet", () => {
  expect(greet("Elysian")).toBe("Hello, Elysian!");
});
