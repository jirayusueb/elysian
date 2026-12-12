import { expect, test } from "bun:test";
import { Email } from "./email";

test("case, surrounding space and full-width letters fold to one address", () => {
  for (const raw of [" Ann@Example.com ", "ａｎｎ@example.com"])
    expect(Email.parse(raw)).toMatchObject({
      ok: true,
      value: { value: "ann@example.com" },
    });
});

test("invisible format characters are rejected, not kept as a separate account", () => {
  for (const raw of ["ann\u200B@example.com", "ann@exa\u200Dmple.com"])
    expect(Email.parse(raw)).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
});
