import { describe, expect, test } from "bun:test";
import type { DomainEvent } from "../../../../shared/kernel/aggregate-root";
import type { Todo } from "../../domain/entity/todo";
import type { ITodoRepository } from "../port/todo-repository";
import { CompleteTodo } from "./complete-todo";
import { CreateTodo } from "./create-todo";
import { ListTodos } from "./list-todos";

class FakeTodos implements ITodoRepository {
  rows: Todo[] = [];
  async add(todo: Todo) {
    this.rows.push(todo);
  }
  async listByUser(userId: string) {
    return this.rows.filter((t) => t.userId === userId);
  }
  async find(id: string) {
    return this.rows.find((t) => t.id === id);
  }
  async save(todo: Todo) {
    this.rows = this.rows.map((t) => (t.id === todo.id ? todo : t));
  }
}

let n = 0;
const setup = () => {
  const todos = new FakeTodos();
  const published: DomainEvent[] = [];
  const eventPublisher = {
    publish: async (events: readonly DomainEvent[]) =>
      void published.push(...events),
  };
  return {
    published,
    create: new CreateTodo({
      todoRepo: todos,
      ids: { next: () => `t${++n}` },
      clock: { now: () => new Date(0) },
      eventPublisher,
    }),
    list: new ListTodos({ todoRepo: todos }),
    complete: new CompleteTodo({ todoRepo: todos, eventPublisher }),
  };
};

describe("todos", () => {
  test("create trims the title and list returns only the owner's todos", async () => {
    const { create, list } = setup();
    await create.execute("ann", "  buy milk ");
    await create.execute("bob", "other");
    expect((await list.execute("ann")).map((t) => t.title.value)).toEqual([
      "buy milk",
    ]);
  });

  test("create rejects an empty title", async () => {
    const { create } = setup();
    expect(await create.execute("ann", "   ")).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
  });

  test("complete marks the owner's todo done", async () => {
    const { create, complete, list } = setup();
    const todo = await create.execute("ann", "x");
    if (!todo.ok) throw new Error("setup failed");
    await complete.execute("ann", todo.value.id);
    expect((await list.execute("ann"))[0]?.done).toBe(true);
  });

  test("complete on someone else's todo is NOT_FOUND and changes nothing", async () => {
    const { create, complete, list, published } = setup();
    const todo = await create.execute("ann", "x");
    if (!todo.ok) throw new Error("setup failed");
    published.length = 0;
    expect(await complete.execute("bob", todo.value.id)).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    expect((await list.execute("ann"))[0]?.done).toBe(false);
    expect(published).toEqual([]);
  });

  test("create publishes TodoCreated; completing twice publishes TodoCompleted once", async () => {
    const { create, complete, published } = setup();
    const todo = await create.execute("ann", "x");
    if (!todo.ok) throw new Error("setup failed");
    const ids = { todoId: todo.value.id, userId: "ann" };
    await complete.execute("ann", todo.value.id);
    await complete.execute("ann", todo.value.id);
    expect(published).toEqual([
      { type: "TodoCreated", ...ids },
      { type: "TodoCompleted", ...ids },
    ]);
  });
});
