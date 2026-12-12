import { expect, test } from "bun:test";
import { Registry } from "@elysian/di";
import { coreModule } from "../../src/bootstrap/modules/core";

// A CLI or worker composes fewer modules: no dbModule, so no Database is ever constructed.
test("a graph of core only holds config and the core ports", async () => {
  const g = await new Registry()
    .value("config", { databaseUrl: ":memory:", port: 0 })
    .include(coreModule)
    .start();
  expect(Object.keys(g)).toEqual([
    "config",
    "clock",
    "ids",
    "logger",
    "eventPublisher",
  ]);
  expect(g.clock.now()).toBeInstanceOf(Date);
  await g[Symbol.asyncDispose]();
});
