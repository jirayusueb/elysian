import { AggregateRoot } from "../../../../shared/kernel/aggregate-root";
import type { Title } from "../value/title";

export type TodoEvent =
  | { type: "TodoCreated"; todoId: string; userId: string }
  | { type: "TodoCompleted"; todoId: string; userId: string };

export class Todo extends AggregateRoot<TodoEvent> {
  readonly userId: string;
  readonly title: Title;
  readonly createdAt: Date;
  #done: boolean;

  constructor(props: {
    id: string;
    userId: string;
    title: Title;
    done: boolean;
    createdAt: Date;
  }) {
    super(props.id);
    this.userId = props.userId;
    this.title = props.title;
    this.#done = props.done;
    this.createdAt = props.createdAt;
  }

  static create(props: {
    id: string;
    userId: string;
    title: Title;
    createdAt: Date;
  }): Todo {
    const todo = new Todo({ ...props, done: false });
    todo.raise({ type: "TodoCreated", todoId: todo.id, userId: todo.userId });
    return todo;
  }

  get done(): boolean {
    return this.#done;
  }

  /** Completing a done todo changes nothing and raises no event. */
  complete(): void {
    if (this.#done) return;
    this.#done = true;
    this.raise({ type: "TodoCompleted", todoId: this.id, userId: this.userId });
  }
}
