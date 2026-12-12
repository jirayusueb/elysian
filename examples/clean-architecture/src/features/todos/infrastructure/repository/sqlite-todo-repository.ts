import type { Database } from "../../../../shared/infrastructure/database";
import type { ITodoRepository } from "../../application/port/todo-repository";
import type { Todo } from "../../domain/entity/todo";
import { TodoMapper, type TodoRow } from "../mapper/todo-mapper";

const mapper = new TodoMapper();

export class SqliteTodoRepository implements ITodoRepository {
  constructor(private readonly deps: { db: Database }) {}

  async add(todo: Todo): Promise<void> {
    const row = mapper.toPersistence(todo);
    this.deps.db.sqlite
      .query(
        "INSERT INTO todos (id, user_id, title, done, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(row.id, row.user_id, row.title, row.done, row.created_at);
  }

  async listByUser(userId: string): Promise<Todo[]> {
    return this.deps.db.sqlite
      .query<TodoRow, [string]>(
        "SELECT * FROM todos WHERE user_id = ? ORDER BY created_at, rowid",
      )
      .all(userId)
      .map((row) => mapper.toDomain(row));
  }

  async find(id: string): Promise<Todo | undefined> {
    const row = this.deps.db.sqlite
      .query<TodoRow, [string]>("SELECT * FROM todos WHERE id = ?")
      .get(id);
    return row ? mapper.toDomain(row) : undefined;
  }

  async save(todo: Todo): Promise<void> {
    const row = mapper.toPersistence(todo);
    this.deps.db.sqlite
      .query("UPDATE todos SET title = ?, done = ? WHERE id = ?")
      .run(row.title, row.done, row.id);
  }
}
