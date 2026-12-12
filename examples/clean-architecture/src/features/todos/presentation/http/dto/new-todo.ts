import { t } from "elysia";

export const NewTodo = t.Object({ title: t.String({ maxLength: 200 }) });
