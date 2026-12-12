// Two entities are the same when their identity matches, whatever their attributes.
export abstract class Entity<Id extends string | number = string> {
  protected constructor(readonly id: Id) {}

  equals(other: Entity<Id> | undefined): boolean {
    return other?.constructor === this.constructor && other.id === this.id;
  }
}
