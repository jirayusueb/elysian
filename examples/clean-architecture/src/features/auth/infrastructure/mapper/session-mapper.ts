import { Mapper } from "../../../../shared/infrastructure/mapper";
import { Session } from "../../domain/entity/session";

// `token` is the plain token: the repository stores and looks up only its digest.
export interface SessionRow {
  token: string;
  user_id: string;
  expires_at: string;
}

export class SessionMapper extends Mapper<Session, SessionRow> {
  toDomain(row: SessionRow): Session {
    return new Session({
      id: row.token,
      userId: row.user_id,
      expiresAt: new Date(row.expires_at),
    });
  }

  toPersistence(session: Session): SessionRow {
    return {
      token: session.id,
      user_id: session.userId,
      expires_at: session.expiresAt.toISOString(),
    };
  }
}
