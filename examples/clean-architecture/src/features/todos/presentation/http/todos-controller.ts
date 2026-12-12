import { Elysia } from "elysia";
import {
  requireUser,
  type ICurrentUser,
} from "../../../../shared/presentation/auth-guard";
import {
  created,
  ErrorBody,
  reply,
} from "../../../../shared/presentation/http-errors";
import { mapOk } from "../../../../shared/kernel/result";
import type { CompleteTodo } from "../../application/usecase/complete-todo";
import type { CreateTodo } from "../../application/usecase/create-todo";
import type { ListTodos } from "../../application/usecase/list-todos";
import { NewTodo } from "./dto/new-todo";
import { TodoBody, toTodoBody } from "./dto/todo-body";
import { TodoParams } from "./dto/todo-params";

export interface TodosDeps {
  currentUser: ICurrentUser;
  createTodo: Pick<CreateTodo, "execute">;
  listTodos: Pick<ListTodos, "execute">;
  completeTodo: Pick<CompleteTodo, "execute">;
}

export const todosController = ({
  currentUser,
  createTodo,
  listTodos,
  completeTodo,
}: TodosDeps) =>
  new Elysia({ prefix: "/todos" })
    .use(requireUser(currentUser))
    .post(
      "/",
      {
        body: NewTodo,
        response: { 201: TodoBody, 400: ErrorBody, 422: ErrorBody },
      },
      async ({ body, userId, status }) =>
        created(
          status,
          mapOk(await createTodo.execute(userId, body.title), toTodoBody),
        ),
    )
    .get("/", async ({ userId }) =>
      (await listTodos.execute(userId)).map(toTodoBody),
    )
    .post(
      "/:id/complete",
      {
        params: TodoParams,
        // No body: skip the parse the guard's onParse hook would otherwise trigger.
        parse: "none",
        response: { 404: ErrorBody, 422: ErrorBody },
      },
      async ({ params, userId, status }) =>
        reply(
          status,
          mapOk(await completeTodo.execute(userId, params.id), toTodoBody),
        ),
    );
