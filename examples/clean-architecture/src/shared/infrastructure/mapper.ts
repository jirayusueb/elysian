// Translates between a domain object and its stored shape, so neither leaks into the other.
export abstract class Mapper<Domain, Persistence> {
  abstract toDomain(row: Persistence): Domain;
  abstract toPersistence(domain: Domain): Persistence;
}
