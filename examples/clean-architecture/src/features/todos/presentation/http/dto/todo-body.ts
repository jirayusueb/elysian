import { t } from "elysia";
import type { Todo } from "../../../domain/entity/todo";

export const TodoBody = t.Object({
  id: t.String(),
  userId: t.String(),
  title: t.String(),
  done: t.Boolean(),
  createdAt: t.Date(),
});

// `POST /todos` declares `201: TodoBody`, so this shape drifting from the schema fails to compile.
export const toTodoBody = (todo: Todo) => ({
  id: todo.id,
  userId: todo.userId,
  title: todo.title.value,
  done: todo.done,
  createdAt: todo.createdAt,
});
