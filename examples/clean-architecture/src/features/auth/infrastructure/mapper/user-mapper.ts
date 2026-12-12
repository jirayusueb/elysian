import { Mapper } from "../../../../shared/infrastructure/mapper";
import { User } from "../../domain/entity/user";
import { Email } from "../../domain/value/email";

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  created_at: string;
}

export class UserMapper extends Mapper<User, UserRow> {
  toDomain(row: UserRow): User {
    return new User({
      id: row.id,
      email: Email.restore(row.email),
      passwordHash: row.password_hash,
      createdAt: new Date(row.created_at),
    });
  }

  toPersistence(user: User): UserRow {
    return {
      id: user.id,
      email: user.email.value,
      password_hash: user.passwordHash,
      created_at: user.createdAt.toISOString(),
    };
  }
}
