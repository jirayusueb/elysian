import type { AppError } from "../../../../shared/kernel/errors";
import type { Result } from "../../../../shared/kernel/result";
import type { User } from "../../domain/entity/user";
import type { Email } from "../../domain/value/email";

export interface IUserRepository {
  findByEmail(email: Email): Promise<User | undefined>;
  /** CONFLICT when the email is already taken, even if findByEmail missed it. */
  add(user: User): Promise<Result<void, AppError<"CONFLICT">>>;
}
