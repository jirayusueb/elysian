import type { Todo } from "../../domain/entity/todo";
import type { ITodoRepository } from "../port/todo-repository";

export class ListTodos {
  constructor(private readonly deps: { todoRepo: ITodoRepository }) {}

  execute(userId: string): Promise<Todo[]> {
    return this.deps.todoRepo.listByUser(userId);
  }
}
