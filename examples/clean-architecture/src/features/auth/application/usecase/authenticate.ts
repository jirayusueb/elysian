import type { Clock } from "../../../../shared/application/ports";
import { appError, type AppError } from "../../../../shared/kernel/errors";
import { err, ok, type Result } from "../../../../shared/kernel/result";
import type { ISessionRepository } from "../port/session-repository";

export class Authenticate {
  constructor(
    private readonly deps: { sessionRepo: ISessionRepository; clock: Clock },
  ) {}

  async execute(
    token: string,
  ): Promise<Result<{ userId: string }, AppError<"UNAUTHORIZED">>> {
    const session = await this.deps.sessionRepo.find(token);
    if (!session)
      return err(appError("UNAUTHORIZED", "invalid or expired session"));
    if (session.isExpiredAt(this.deps.clock.now())) {
      await this.deps.sessionRepo.delete(token);
      return err(appError("UNAUTHORIZED", "invalid or expired session"));
    }
    return ok({ userId: session.userId });
  }
}
