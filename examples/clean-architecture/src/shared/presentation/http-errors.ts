import { ElysiaStatus, NotFound, ParseError, t, ValidationError } from "elysia";
import type { Logger } from "../application/ports";
import type { AppError, ErrorCode } from "../kernel/errors";
import type { Result } from "../kernel/result";

const statusOf = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
} as const satisfies Record<ErrorCode, number>;

export const ErrorBody = t.Object({ error: t.String(), message: t.String() });

// `status` is the route's own and accepts only the codes its `response` declares,
// so a use case error the route does not declare fails to compile.
type RouteStatus<C extends ErrorCode, R, OkCode = never, Ok = never> = (
  code: (typeof statusOf)[C] | OkCode,
  body: { [K in C]: { error: K; message: string } }[C] | Ok,
) => R;

// A use case that cannot fail (C = never) has no error replies.
type Failure<C extends ErrorCode, R> = [C] extends [never] ? never : R;

const fail = <C extends ErrorCode, R>(
  status: RouteStatus<C, R>,
  { code, message }: AppError<C>,
) => status(statusOf[code], { error: code, message });

// Result -> 200 body or the error's status.
export const reply = <T, R, C extends ErrorCode = never>(
  status: RouteStatus<C, R>,
  result: Result<T, AppError<C>>,
): T | Failure<C, R> =>
  result.ok ? result.value : (fail(status, result.error) as Failure<C, R>);

// Result -> 201 body or the error's status.
export const created = <T, R, C extends ErrorCode = never>(
  status: RouteStatus<C, R, 201, T>,
  result: Result<T, AppError<C>>,
): R => (result.ok ? status(201, result.value) : fail(status, result.error));
// Elysia's own validation error echoes the input; replace it with the app's error shape.
export const onError =
  (logger: Logger) =>
  ({
    error,
    status,
  }: {
    error: unknown;
    status: (code: 400 | 422 | 500, body: object) => unknown;
  }) => {
    if (error instanceof NotFound || error instanceof ElysiaStatus) return;
    if (error instanceof ParseError)
      return status(400, { error: "VALIDATION", message: "malformed body" });
    if (error instanceof ValidationError)
      return status(422, { error: "VALIDATION", message: "invalid request" });
    logger.error("unhandled error", { error });
    return status(500, { error: "INTERNAL", message: "internal error" });
  };
