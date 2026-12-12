import { appError, type AppError } from "../../../../shared/kernel/errors";
import { err, ok, type Result } from "../../../../shared/kernel/result";
import { ValueObject } from "../../../../shared/kernel/value-object";

export class Email extends ValueObject<string> {
  static parse(raw: string): Result<Email, AppError<"VALIDATION">> {
    // NFKC folds width variants; format characters (zero-width joiners, BOM) would split accounts.
    const email = raw.normalize("NFKC").trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !/\p{Cf}/u.test(email)
      ? ok(new Email(email))
      : err(appError("VALIDATION", "invalid email"));
  }

  /** An address that was parsed before, such as one loaded from storage. */
  static restore(value: string): Email {
    return new Email(value);
  }
}
