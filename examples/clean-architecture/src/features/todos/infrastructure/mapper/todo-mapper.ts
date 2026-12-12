import { Mapper } from "../../../../shared/infrastructure/mapper";
import { Todo } from "../../domain/entity/todo";
import { Title } from "../../domain/value/title";

export interface TodoRow {
  id: string;
  user_id: string;
  title: string;
  done: number;
  created_at: string;
}

export class TodoMapper extends Mapper<Todo, TodoRow> {
  toDomain(row: TodoRow): Todo {
    return new Todo({
      id: row.id,
      userId: row.user_id,
      title: Title.restore(row.title),
      done: row.done === 1,
      createdAt: new Date(row.created_at),
    });
  }

  toPersistence(todo: Todo): TodoRow {
    return {
      id: todo.id,
      user_id: todo.userId,
      title: todo.title.value,
      done: todo.done ? 1 : 0,
      created_at: todo.createdAt.toISOString(),
    };
  }
}
