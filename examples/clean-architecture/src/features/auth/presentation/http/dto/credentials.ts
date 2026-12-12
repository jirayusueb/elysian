import { t } from "elysia";

export const Credentials = t.Object({
  email: t.String({ maxLength: 254 }),
  password: t.String({ maxLength: 128 }),
});
