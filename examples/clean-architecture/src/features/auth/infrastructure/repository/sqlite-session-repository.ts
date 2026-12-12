import type { Database } from "../../../../shared/infrastructure/database";
import type { ISessionRepository } from "../../application/port/session-repository";
import type { Session } from "../../domain/entity/session";
import { SessionMapper, type SessionRow } from "../mapper/session-mapper";

// Only the hash is stored, so a leaked database cannot be replayed as bearer tokens.
const digest = (token: string): string =>
  new Bun.CryptoHasher("sha256").update(token).digest("hex");

const mapper = new SessionMapper();

export class SqliteSessionRepository implements ISessionRepository {
  constructor(private readonly deps: { db: Database }) {}

  async add(session: Session): Promise<void> {
    const row = mapper.toPersistence(session);
    this.deps.db.sqlite
      .query(
        "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)",
      )
      .run(digest(row.token), row.user_id, row.expires_at);
  }

  async find(token: string): Promise<Session | undefined> {
    const row = this.deps.db.sqlite
      .query<Omit<SessionRow, "token">, [string]>(
        "SELECT user_id, expires_at FROM sessions WHERE token = ?",
      )
      .get(digest(token));
    return row ? mapper.toDomain({ ...row, token }) : undefined;
  }

  async delete(token: string): Promise<void> {
    this.deps.db.sqlite
      .query("DELETE FROM sessions WHERE token = ?")
      .run(digest(token));
  }
}
