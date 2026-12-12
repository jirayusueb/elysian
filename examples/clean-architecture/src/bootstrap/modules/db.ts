import { Registry } from "@elysian/di";
import { sessionTable } from "../../features/auth/infrastructure/schema/session-table";
import { userTable } from "../../features/auth/infrastructure/schema/user-table";
import { todoTable } from "../../features/todos/infrastructure/schema/todo-table";
import type { AppConfig } from "../../shared/infrastructure/config";
import { Database } from "../../shared/infrastructure/database";

// Each feature owns its tables; the composition root decides which ones this database creates.
export const dbModule = new Registry<{ readonly config: AppConfig }>()
  .value("schema", [userTable, sessionTable, todoTable])
  .factory("db", async (deps, context) => {
    const db = context.own(new Database(deps));
    await db.migrate(context.signal);
    return db;
  });
