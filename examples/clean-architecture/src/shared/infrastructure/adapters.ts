import type {
  Clock,
  EventPublisher,
  IdGenerator,
  Logger,
} from "../application/ports";
import type { DomainEvent } from "../kernel/aggregate-root";

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export class CryptoIds implements IdGenerator {
  next(): string {
    return crypto.randomUUID();
  }
}

export class ConsoleLogger implements Logger {
  info(message: string, context?: Record<string, unknown>): void {
    console.log(message, context ?? "");
  }

  error(message: string, context?: Record<string, unknown>): void {
    console.error(message, context ?? "");
  }
}

// shortcut: in-process and after the save, so an event is lost if the process dies in between; use an outbox table when a consumer must not miss one.
export class LoggerEventPublisher implements EventPublisher {
  constructor(private readonly deps: { logger: Logger }) {}

  async publish(events: readonly DomainEvent[]): Promise<void> {
    for (const event of events)
      this.deps.logger.info("domain event", { ...event });
  }
}
