import type { ISessionRepository } from "../port/session-repository";

export class LogoutUser {
  constructor(private readonly deps: { sessionRepo: ISessionRepository }) {}

  execute(token: string): Promise<void> {
    return this.deps.sessionRepo.delete(token);
  }
}
