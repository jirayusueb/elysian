import { AggregateRoot } from "../../../../shared/kernel/aggregate-root";

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

/** A login, identified by its bearer token. */
export class Session extends AggregateRoot {
  readonly userId: string;
  readonly expiresAt: Date;

  constructor(props: { id: string; userId: string; expiresAt: Date }) {
    super(props.id);
    this.userId = props.userId;
    this.expiresAt = props.expiresAt;
  }

  static start(props: { id: string; userId: string; now: Date }): Session {
    return new Session({
      id: props.id,
      userId: props.userId,
      expiresAt: new Date(props.now.getTime() + SESSION_TTL_MS),
    });
  }

  isExpiredAt(now: Date): boolean {
    return this.expiresAt <= now;
  }
}
