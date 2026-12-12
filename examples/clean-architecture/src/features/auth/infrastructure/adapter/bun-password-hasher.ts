import type { IPasswordHasher } from "../../application/port/password-hasher";

export class BunPasswordHasher implements IPasswordHasher {
  hash(password: string): Promise<string> {
    return Bun.password.hash(password);
  }

  verify(password: string, hash: string): Promise<boolean> {
    return Bun.password.verify(password, hash);
  }
}
