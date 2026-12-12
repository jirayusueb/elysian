import { describe, expect, test } from "bun:test";
import { ok } from "../../../../shared/kernel/result";
import { Todo } from "../../domain/entity/todo";
import { Title } from "../../domain/value/title";
import { todosController } from "./todos-controller";

const todo = new Todo({
  id: "t1",
  userId: "u1",
  title: Title.restore("milk"),
  done: false,
  createdAt: new Date(0),
});
const controller = () =>
  todosController({
    currentUser: {
      execute: async (token) =>
        token === "good"
          ? ok({ userId: "u1" })
          : { ok: false, error: { code: "UNAUTHORIZED", message: "no" } },
    },
    createTodo: { execute: async () => ok(todo) },
    listTodos: { execute: async () => [todo] },
    completeTodo: { execute: async () => ok(todo) },
  });

const post = (authorization?: string) =>
  controller().handle(
    new Request("http://localhost/todos", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(authorization && { authorization }),
      },
      body: JSON.stringify({ title: "milk" }),
    }),
  );

describe("todosController without a container", () => {
  test("no token is 401", async () => {
    expect((await post()).status).toBe(401);
  });

  test("a known user creates a todo: 201", async () => {
    const res = await post("Bearer good");
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: "t1", title: "milk" });
  });
});
