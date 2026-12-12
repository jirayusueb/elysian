import { AggregateRoot } from "../../../../shared/kernel/aggregate-root";
import type { Email } from "../value/email";

export type UserEvent = { type: "UserRegistered"; userId: string };

export class User extends AggregateRoot<UserEvent> {
  readonly email: Email;
  readonly passwordHash: string;
  readonly createdAt: Date;

  constructor(props: {
    id: string;
    email: Email;
    passwordHash: string;
    createdAt: Date;
  }) {
    super(props.id);
    this.email = props.email;
    this.passwordHash = props.passwordHash;
    this.createdAt = props.createdAt;
  }

  static register(props: {
    id: string;
    email: Email;
    passwordHash: string;
    createdAt: Date;
  }): User {
    const user = new User(props);
    user.raise({ type: "UserRegistered", userId: user.id });
    return user;
  }
}
