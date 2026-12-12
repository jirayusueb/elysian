// Compiled with strictNullChecks off: errors must match strict mode.
import { Registry } from "../../src/index.ts";

class Db {}

export const ok = new Registry().value("a", 1).class("db", Db);
// @ts-expect-error "a" is already provided
export const duplicate = new Registry().value("a", 1).value("a", 2);
