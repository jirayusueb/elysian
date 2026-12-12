import type {
  Clock,
  EventPublisher,
  IdGenerator,
} from "../../../../shared/application/ports";
import type { AppError } from "../../../../shared/kernel/errors";
import { ok, type Result } from "../../../../shared/kernel/result";
import { Todo } from "../../domain/entity/todo";
import { Title } from "../../domain/value/title";
import type { ITodoRepository } from "../port/todo-repository";

export class CreateTodo {
  constructor(
    private readonly deps: {
      todoRepo: ITodoRepository;
      ids: IdGenerator;
      clock: Clock;
      eventPublisher: EventPublisher;
    },
  ) {}

  async execute(
    userId: string,
    title: string,
  ): Promise<Result<Todo, AppError<"VALIDATION">>> {
    const valid = Title.parse(title);
    if (!valid.ok) return valid;
    const todo = Todo.create({
      id: this.deps.ids.next(),
      userId,
      title: valid.value,
      createdAt: this.deps.clock.now(),
    });
    await this.deps.todoRepo.add(todo);
    await this.deps.eventPublisher.publish(todo.pullEvents());
    return ok(todo);
  }
}
