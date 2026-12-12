import type {
  Clock,
  EventPublisher,
  IdGenerator,
} from "../../../../shared/application/ports";
import { appError, type AppError } from "../../../../shared/kernel/errors";
import { err, ok, type Result } from "../../../../shared/kernel/result";
import { User } from "../../domain/entity/user";
import { Email } from "../../domain/value/email";
import { Password } from "../../domain/value/password";
import type { IPasswordHasher } from "../port/password-hasher";
import type { IUserRepository } from "../port/user-repository";

export class RegisterUser {
  constructor(
    private readonly deps: {
      userRepo: IUserRepository;
      passwordHasher: IPasswordHasher;
      ids: IdGenerator;
      clock: Clock;
      eventPublisher: EventPublisher;
    },
  ) {}

  async execute(input: {
    email: string;
    password: string;
  }): Promise<
    Result<{ id: string; email: string }, AppError<"VALIDATION" | "CONFLICT">>
  > {
    const email = Email.parse(input.email);
    if (!email.ok) return email;
    const password = Password.parse(input.password);
    if (!password.ok) return password;
    // Fast path; `add` is the authority when two registrations race.
    if (await this.deps.userRepo.findByEmail(email.value))
      return err(appError("CONFLICT", "email already registered"));
    const user = User.register({
      id: this.deps.ids.next(),
      email: email.value,
      passwordHash: await this.deps.passwordHasher.hash(password.value.value),
      createdAt: this.deps.clock.now(),
    });
    const added = await this.deps.userRepo.add(user);
    if (!added.ok) return added;
    await this.deps.eventPublisher.publish(user.pullEvents());
    return ok({ id: user.id, email: user.email.value });
  }
}
