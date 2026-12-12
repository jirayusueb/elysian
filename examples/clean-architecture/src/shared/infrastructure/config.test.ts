import { describe, expect, test } from "bun:test";
import { loadConfig } from "./config";

describe("loadConfig", () => {
  test("defaults to an in-memory database on port 3000", () => {
    expect(loadConfig({})).toEqual({ databaseUrl: ":memory:", port: 3000 });
  });

  test("reads PORT and DATABASE_URL", () => {
    expect(loadConfig({ PORT: "0", DATABASE_URL: "app.db" })).toEqual({
      databaseUrl: "app.db",
      port: 0,
    });
  });

  test("accepts the highest port", () => {
    expect(loadConfig({ PORT: "65535" }).port).toBe(65535);
  });

  test.each([
    "",
    " ",
    " 80",
    "80 ",
    "\t80\n",
    "abc",
    "1.5",
    "-1",
    "65536",
    "80x",
    "0x10",
    "1e3",
  ])("rejects PORT %j", (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow("PORT");
  });

  test("rejects an empty DATABASE_URL", () => {
    expect(() => loadConfig({ DATABASE_URL: "" })).toThrow("DATABASE_URL");
  });
});
