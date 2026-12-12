import { appError, type AppError } from "../../../../shared/kernel/errors";
import { err, ok, type Result } from "../../../../shared/kernel/result";
import { ValueObject } from "../../../../shared/kernel/value-object";

export class Title extends ValueObject<string> {
  static parse(raw: string): Result<Title, AppError<"VALIDATION">> {
    const title = raw.trim();
    return title.length > 0 && title.length <= 200
      ? ok(new Title(title))
      : err(appError("VALIDATION", "title must be 1-200 characters"));
  }

  /** A title that was parsed before, such as one loaded from storage. */
  static restore(value: string): Title {
    return new Title(value);
  }
}
