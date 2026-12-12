import type { Session } from "../../domain/entity/session";

export interface ISessionRepository {
  add(session: Session): Promise<void>;
  find(token: string): Promise<Session | undefined>;
  delete(token: string): Promise<void>;
}
