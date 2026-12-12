import { Registry } from "@elysian/di";
import { Authenticate } from "./application/usecase/authenticate";
import { LoginUser } from "./application/usecase/login-user";
import { LogoutUser } from "./application/usecase/logout-user";
import { RegisterUser } from "./application/usecase/register-user";
import { BunPasswordHasher } from "./infrastructure/adapter/bun-password-hasher";
import { SqliteSessionRepository } from "./infrastructure/repository/sqlite-session-repository";
import { SqliteUserRepository } from "./infrastructure/repository/sqlite-user-repository";

export const authModule = new Registry()
  .class("userRepo", SqliteUserRepository)
  .class("sessionRepo", SqliteSessionRepository)
  .class("passwordHasher", BunPasswordHasher)
  .class("registerUser", RegisterUser)
  .class("loginUser", LoginUser)
  .class("logoutUser", LogoutUser)
  // todos' `currentUser` port is auth's Authenticate, so the features never import each other.
  .class("currentUser", Authenticate);
