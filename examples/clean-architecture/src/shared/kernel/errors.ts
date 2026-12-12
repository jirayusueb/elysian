export type ErrorCode =
  "VALIDATION" | "UNAUTHORIZED" | "NOT_FOUND" | "CONFLICT";

export interface AppError<C extends ErrorCode = ErrorCode> {
  readonly code: C;
  readonly message: string;
}

export const appError = <C extends ErrorCode>(
  code: C,
  message: string,
): AppError<C> => ({
  code,
  message,
});
