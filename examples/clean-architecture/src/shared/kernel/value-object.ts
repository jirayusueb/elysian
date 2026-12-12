type Primitive = string | number | boolean | bigint;

// Two values are the same when their contents match; a value never changes after creation.
// shortcut: wraps one primitive; move to a frozen props record when a value needs several fields.
export abstract class ValueObject<T extends Primitive> {
  protected constructor(readonly value: T) {}

  equals(other: ValueObject<T> | undefined): boolean {
    return (
      other?.constructor === this.constructor && other.value === this.value
    );
  }
}
