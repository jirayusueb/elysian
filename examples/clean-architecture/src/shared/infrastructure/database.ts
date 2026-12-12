import { Database as Sqlite } from "bun:sqlite";
import type { AppConfig } from "./config";

export class Database {
  readonly sqlite: Sqlite;
  readonly #schema: readonly string[];

  constructor({
    config,
    schema,
  }: {
    config: AppConfig;
    schema: readonly string[];
  }) {
    this.#schema = schema;
    try {
      this.sqlite = new Sqlite(config.databaseUrl);
    } catch (cause) {
      // SQLITE_CANTOPEN does not name the file.
      throw new Error(`cannot open database "${config.databaseUrl}"`, {
        cause,
      });
    }
  }

  // `signal` aborts when start() is cancelled.
  async migrate(signal?: AbortSignal): Promise<void> {
    for (const table of this.#schema) {
      signal?.throwIfAborted();
      this.sqlite.run(table);
    }
  }

  [Symbol.dispose](): void {
    this.sqlite.close();
  }
}
