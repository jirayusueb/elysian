import { expect, test } from "bun:test";
import { AggregateRoot } from "./aggregate-root";

class Account extends AggregateRoot<{ type: "Opened" | "Closed" }> {
  constructor(id: string) {
    super(id);
  }
  open() {
    this.raise({ type: "Opened" });
  }
  close() {
    this.raise({ type: "Closed" });
  }
}

test("pullEvents returns raised events in order, then only newer ones", () => {
  const account = new Account("a1");
  account.open();
  account.close();
  expect(account.pullEvents()).toEqual([
    { type: "Opened" },
    { type: "Closed" },
  ]);
  expect(account.pullEvents()).toEqual([]);
  account.close();
  expect(account.pullEvents()).toEqual([{ type: "Closed" }]);
});

test("a root keeps entity equality by id", () => {
  expect(new Account("a1").equals(new Account("a1"))).toBe(true);
});
