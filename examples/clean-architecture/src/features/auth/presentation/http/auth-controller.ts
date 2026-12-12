import { Elysia } from "elysia";
import { bearerToken } from "../../../../shared/presentation/bearer";
import { unauthorized } from "../../../../shared/presentation/auth-guard";
import {
  created,
  ErrorBody,
  reply,
} from "../../../../shared/presentation/http-errors";
import type { LoginUser } from "../../application/usecase/login-user";
import type { LogoutUser } from "../../application/usecase/logout-user";
import type { RegisterUser } from "../../application/usecase/register-user";
import { Credentials } from "./dto/credentials";
import { PublicUser } from "./dto/public-user";

export interface AuthDeps {
  registerUser: Pick<RegisterUser, "execute">;
  loginUser: Pick<LoginUser, "execute">;
  logoutUser: Pick<LogoutUser, "execute">;
}

export const authController = ({
  registerUser,
  loginUser,
  logoutUser,
}: AuthDeps) =>
  new Elysia({ prefix: "/auth" })
    .post(
      "/register",
      {
        body: Credentials,
        response: {
          201: PublicUser,
          400: ErrorBody,
          409: ErrorBody,
          422: ErrorBody,
        },
      },
      async ({ body, status }) =>
        created(status, await registerUser.execute(body)),
    )
    .post(
      "/login",
      {
        body: Credentials,
        response: { 400: ErrorBody, 401: ErrorBody, 422: ErrorBody },
      },
      async ({ body, set, status }) => {
        set.headers["cache-control"] = "no-store"; // the body holds a bearer token
        return reply(status, await loginUser.execute(body));
      },
    )
    .post("/logout", async ({ headers, status }) => {
      const token = bearerToken(headers["authorization"]);
      if (!token) return status(401, unauthorized);
      await logoutUser.execute(token);
      return status(204);
    });
