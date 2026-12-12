import { Registry } from "@elysian/di";
import { CompleteTodo } from "./application/usecase/complete-todo";
import { CreateTodo } from "./application/usecase/create-todo";
import { ListTodos } from "./application/usecase/list-todos";
import { SqliteTodoRepository } from "./infrastructure/repository/sqlite-todo-repository";

export const todosModule = new Registry()
  .class("todoRepo", SqliteTodoRepository)
  .class("createTodo", CreateTodo)
  .class("listTodos", ListTodos)
  .class("completeTodo", CompleteTodo);
