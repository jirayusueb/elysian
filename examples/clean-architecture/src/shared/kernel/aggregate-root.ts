import { Entity } from "./entity";

export interface DomainEvent {
  readonly type: string;
}

// The consistency boundary: other aggregates hold only its id, and changes go through its methods.
export abstract class AggregateRoot<
  Event extends DomainEvent = DomainEvent,
  Id extends string | number = string,
> extends Entity<Id> {
  #events: Event[] = [];

  protected raise(event: Event): void {
    this.#events.push(event);
  }

  /** Returns the events raised since the last call and forgets them, so each is published once. */
  pullEvents(): readonly Event[] {
    const events = this.#events;
    this.#events = [];
    return events;
  }
}
