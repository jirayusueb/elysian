import { appError, type AppError } from "../../../../shared/kernel/errors";
import { err, ok, type Result } from "../../../../shared/kernel/result";
import { ValueObject } from "../../../../shared/kernel/value-object";

export const MIN_PASSWORD_LENGTH = 8;

/** A plaintext password that meets the rules; only its hash is ever stored. */
export class Password extends ValueObject<string> {
  static parse(raw: string): Result<Password, AppError<"VALIDATION">> {
    return raw.length >= MIN_PASSWORD_LENGTH
      ? ok(new Password(raw))
      : err(
          appError(
            "VALIDATION",
            `password needs at least ${MIN_PASSWORD_LENGTH} characters`,
          ),
        );
  }
}
