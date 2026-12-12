import { t } from "elysia";

export const TodoParams = t.Object({ id: t.String({ maxLength: 200 }) });
