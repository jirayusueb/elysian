import type { Todo } from "../../domain/entity/todo";

export interface ITodoRepository {
  add(todo: Todo): Promise<void>;
  listByUser(userId: string): Promise<Todo[]>;
  find(id: string): Promise<Todo | undefined>;
  save(todo: Todo): Promise<void>;
}
