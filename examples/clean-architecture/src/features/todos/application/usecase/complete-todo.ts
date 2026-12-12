import type { EventPublisher } from "../../../../shared/application/ports";
import { appError, type AppError } from "../../../../shared/kernel/errors";
import { err, ok, type Result } from "../../../../shared/kernel/result";
import type { Todo } from "../../domain/entity/todo";
import type { ITodoRepository } from "../port/todo-repository";

export class CompleteTodo {
  constructor(
    private readonly deps: {
      todoRepo: ITodoRepository;
      eventPublisher: EventPublisher;
    },
  ) {}

  async execute(
    userId: string,
    id: string,
  ): Promise<Result<Todo, AppError<"NOT_FOUND">>> {
    const todo = await this.deps.todoRepo.find(id);
    // Another user's todo looks the same as a missing one.
    if (!todo || todo.userId !== userId)
      return err(appError("NOT_FOUND", "todo not found"));
    todo.complete();
    await this.deps.todoRepo.save(todo);
    await this.deps.eventPublisher.publish(todo.pullEvents());
    return ok(todo);
  }
}
