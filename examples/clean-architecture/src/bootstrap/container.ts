import { Registry, type ContainerOf } from "@elysian/di";
import { authModule } from "../features/auth/module";
import { todosModule } from "../features/todos/module";
import type { AppConfig } from "../shared/infrastructure/config";
import { coreModule } from "./modules/core";
import { dbModule } from "./modules/db";

// The only place that knows which adapter satisfies which port; modules apply in dependency order.
// Returns the registry: override keys, then `await .start()` the container.
export const createRegistry = (config: AppConfig) =>
  new Registry()
    .value("config", config)
    .include(coreModule)
    .include(dbModule)
    .include(authModule)
    .include(todosModule);

export type AppRegistry = ReturnType<typeof createRegistry>;
export type AppContainer = ContainerOf<AppRegistry>;
