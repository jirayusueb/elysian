import type { DomainEvent } from "../kernel/aggregate-root";

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export interface Logger {
  info(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

/** Use cases publish an aggregate's `pullEvents()` after saving it. */
export interface EventPublisher {
  publish(events: readonly DomainEvent[]): Promise<void>;
}
