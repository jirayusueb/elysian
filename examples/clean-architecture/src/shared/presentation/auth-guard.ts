import { Elysia, status } from "elysia";
import type { AppError } from "../kernel/errors";
import type { Result } from "../kernel/result";
import { bearerToken } from "./bearer";

// Owned by the presentation layer; auth's Authenticate satisfies it structurally.
export interface ICurrentUser {
  execute(
    token: string,
  ): Promise<Result<{ userId: string }, AppError<"UNAUTHORIZED">>>;
}

export const unauthorized = {
  error: "UNAUTHORIZED",
  message: "sign in first",
} as const;

// `.use(requireUser(currentUser))` rejects anonymous requests before the body is parsed or
// validated, and adds a typed `userId` plus a typed 401 to every route after it.
export const requireUser = (currentUser: ICurrentUser) => {
  const lookups = new WeakMap<Request, Promise<string | undefined>>();
  const authenticate = (request: Request) =>
    lookups.getOrInsertComputed(request, () => {
      const token = bearerToken(
        request.headers.get("authorization") ?? undefined,
      );
      return Promise.try(() =>
        token ? currentUser.execute(token) : undefined,
      ).then((user) => (user?.ok ? user.value.userId : undefined));
    });
  return (
    new Elysia()
      // Anonymous: skip parsing (a returned value is the body); onTransform then rejects before validation.
      .onParse("plugin", async ({ request }) =>
        // A failed lookup must not become a ParseError; onTransform and derive rethrow it as a 500.
        (await authenticate(request).catch(() => undefined)) ? undefined : null,
      )
      .onTransform("plugin", async ({ request }) => {
        if (!(await authenticate(request))) throw status(401, unauthorized);
      })
      .derive("plugin", async ({ request, status }) => {
        const userId = await authenticate(request);
        return userId ? { userId } : status(401, unauthorized);
      })
  );
};
