import { expect, test } from "bun:test";
import { Entity } from "./entity";
import { ValueObject } from "./value-object";

class Order extends Entity {
  constructor(
    id: string,
    readonly note: string,
  ) {
    super(id);
  }
}
class Invoice extends Entity {
  constructor(id: string) {
    super(id);
  }
}
class Code extends ValueObject<string> {
  static of(value: string) {
    return new Code(value);
  }
}
class Tag extends ValueObject<string> {
  static of(value: string) {
    return new Tag(value);
  }
}

test("entities are equal by id and type, whatever their attributes", () => {
  expect(new Order("1", "a").equals(new Order("1", "b"))).toBe(true);
  expect(new Order("1", "a").equals(new Order("2", "a"))).toBe(false);
  expect(new Order("1", "a").equals(new Invoice("1"))).toBe(false);
  expect(new Order("1", "a").equals(undefined)).toBe(false);
});

test("values are equal by content and type", () => {
  expect(Code.of("x").equals(Code.of("x"))).toBe(true);
  expect(Code.of("x").equals(Code.of("y"))).toBe(false);
  expect(Code.of("x").equals(Tag.of("x"))).toBe(false);
});
