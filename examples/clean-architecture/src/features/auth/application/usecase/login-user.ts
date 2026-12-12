import type { Clock, IdGenerator } from "../../../../shared/application/ports";
import { appError, type AppError } from "../../../../shared/kernel/errors";
import { err, ok, type Result } from "../../../../shared/kernel/result";
import { Session } from "../../domain/entity/session";
import { Email } from "../../domain/value/email";
import type { IPasswordHasher } from "../port/password-hasher";
import type { ISessionRepository } from "../port/session-repository";
import type { IUserRepository } from "../port/user-repository";

export class LoginUser {
  #dummyHash: Promise<string> | undefined;

  constructor(
    private readonly deps: {
      userRepo: IUserRepository;
      passwordHasher: IPasswordHasher;
      sessionRepo: ISessionRepository;
      ids: IdGenerator;
      clock: Clock;
    },
  ) {}

  async execute(input: {
    email: string;
    password: string;
  }): Promise<Result<{ token: string }, AppError<"UNAUTHORIZED">>> {
    const invalid = err(appError("UNAUTHORIZED", "invalid credentials"));
    const email = Email.parse(input.email);
    const user = email.ok
      ? await this.deps.userRepo.findByEmail(email.value)
      : undefined;
    // Verify against a throwaway hash for unknown users so timing does not reveal them.
    const hash =
      user?.passwordHash ??
      (await (this.#dummyHash ??= this.deps.passwordHasher.hash("dummy")));
    const valid = await this.deps.passwordHasher.verify(input.password, hash);
    if (!user || !valid) return invalid;
    const session = Session.start({
      id: this.deps.ids.next(),
      userId: user.id,
      now: this.deps.clock.now(),
    });
    await this.deps.sessionRepo.add(session);
    return ok({ token: session.id });
  }
}
