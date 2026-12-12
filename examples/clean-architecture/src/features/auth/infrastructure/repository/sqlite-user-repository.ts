import type { Database } from "../../../../shared/infrastructure/database";
import { appError, type AppError } from "../../../../shared/kernel/errors";
import { err, ok, type Result } from "../../../../shared/kernel/result";
import type { IUserRepository } from "../../application/port/user-repository";
import type { User } from "../../domain/entity/user";
import type { Email } from "../../domain/value/email";
import { UserMapper, type UserRow } from "../mapper/user-mapper";

const mapper = new UserMapper();

export class SqliteUserRepository implements IUserRepository {
  constructor(private readonly deps: { db: Database }) {}

  async findByEmail(email: Email): Promise<User | undefined> {
    const row = this.deps.db.sqlite
      .query<UserRow, [string]>("SELECT * FROM users WHERE email = ?")
      .get(email.value);
    return row ? mapper.toDomain(row) : undefined;
  }

  async add(user: User): Promise<Result<void, AppError<"CONFLICT">>> {
    const row = mapper.toPersistence(user);
    try {
      this.deps.db.sqlite
        .query(
          "INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
        )
        .run(row.id, row.email, row.password_hash, row.created_at);
      return ok(undefined);
    } catch (error) {
      if ((error as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE")
        return err(appError("CONFLICT", "email already registered"));
      throw error;
    }
  }
}
