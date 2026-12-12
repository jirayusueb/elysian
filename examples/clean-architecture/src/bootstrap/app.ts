import { Elysia } from "elysia";
import { authController } from "../features/auth/presentation/http/auth-controller";
import { todosController } from "../features/todos/presentation/http/todos-controller";
import { onError } from "../shared/presentation/http-errors";
import type { AppContainer } from "./container";

// onError comes first so it also covers the controllers mounted after it.
export const createApp = (c: AppContainer) =>
  new Elysia()
    .onRequest(({ set }) => {
      set.headers["x-content-type-options"] = "nosniff";
    })
    .onError(onError(c.logger))
    .use(authController(c))
    .use(todosController(c));

export type App = ReturnType<typeof createApp>;
