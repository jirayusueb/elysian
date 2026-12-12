// The sentence-typed checks behind `Registry`'s signatures. Types only: nothing here reaches a bundle.
import type { Registry } from "./container";

/**
 * Members a test fake must have: public ones (`#private` is not in keyof), without the disposers.
 */
// `& object`: an empty class's `Omit<…>` is `{}`, which would accept a primitive.
export type PublicShape<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends object
    ? Omit<T, Disposers> & object
    : T;
// Named so a wrong fake prints `Omit<Db, Disposers>`, not `Omit<Db, unique symbol | unique symbol>`.
type Disposers = typeof Symbol.dispose | typeof Symbol.asyncDispose;

// The error types below become a parameter's type, so tsc prints the fix as the expected type.
// `${never}` inside a template literal is `never`: an empty key set means no error.
// Repeated idioms: `{ [K in …]-?: … }[keyof X]` collects the mapped values (`-?` keeps an optional
// key from adding `undefined`); `& string` drops symbol keys so the result fits a template
// literal; `[A] extends [B]` compares whole types (a bare type parameter would distribute over a
// union); `(x: T) => 0` inferred back turns a union into an intersection (parameters are
// contravariant).

/**
 * `A` unless it is never, then `B`: an error sentence, or else the next check or the accepted type.
 */
export type OrElse<A, B> = [A] extends [never] ? B : A;
/**
 * One literal key: `{} extends Record<K, 0>` rejects `string`, `[A] extends [K]` rejects a union
 * (`A` is `K` before distribution).
 */
type SingleKey<K extends string, A = K> =
  {} extends Record<K, 0>
    ? "a key must be one string literal"
    : K extends unknown
      ? [A] extends [K]
        ? K
        : "a key must be one string literal"
      : never;
// `UnionKeys`, not `keyof`: after `include(a | b)`, `keyof` keeps only the keys both branches provide.
export type NewKey<K extends string, Needs, Provides> =
  IsAny<Provides> extends true
    ? // `Registry<any, any>` in a generic helper: every key would read as already provided.
      GenericRegistryError
    : [K] extends [UnionKeys<Provides>]
      ? `${K} is already provided: prefix it, or override() it in tests`
      : // A provider before this one reads `K`, or `K` is declared: it would have seen nothing.
        [K] extends [NamedKeys<Needs>]
        ? `${K} is already a need (read or declared): provide it before its first reader, or leave it to the host`
        : // A started container with a `then` key would be awaited as a promise by `await start()`.
          [K] extends ["then"]
          ? "then is reserved: pick another key"
          : SingleKey<K>;
/**
 * Distributive: a union of modules stays a union of plain objects.
 */
export type Flat<T> = T extends unknown ? { [K in keyof T]: T[K] } : never;
type UnionKeys<T> = T extends unknown ? keyof T : never;
/**
 * `K` unless it is an index signature, which names no key, so there is nothing to provide or order.
 */
type NamedKey<K> = string extends K ? never : number extends K ? never : K;
type NamedKeys<T> = keyof { [K in keyof T as NamedKey<K>]: 0 };
/**
 * Keys of `Reads` that `Provides` lacks: a provider reads them, so the registry needs them. Optional
 * ones stay optional: a start does without them, but a host must give them the right type.
 * `Omit` unless `Reads` has an index signature: the remapped form is about 1.8x slower on long
 * chains, and `Omit` over `Record<string, X> & { db: Db }` would drop `db`.
 */
export type NewNeeds<Provides, Reads> = string extends keyof Reads
  ? NewNamedNeeds<Provides, Reads>
  : number extends keyof Reads
    ? NewNamedNeeds<Provides, Reads>
    : Flat<Omit<Reads, keyof Provides>>;
type NewNamedNeeds<Provides, Reads> = Flat<{
  [
    K in keyof Reads as K extends keyof Provides ? never : NamedKey<K>
  ]: Reads[K];
}>;
/**
 * `{} extends Pick<T, K>` holds when `K` is optional in `T`. Remapped, not indexed: in
 * `Record<string, X> & { db: Db }`, `keyof` is only `string` and would hide `db`.
 */
export type RequiredKeys<T> = keyof {
  [K in keyof T as {} extends Pick<T, K> ? never : NamedKey<K>]: 0;
};
/**
 * Needs and Provides grow as plain intersections: flattening them at every step overflows tsc
 * (TS2589) near 45 steps. Each provided key is an inline `{ readonly k: V }`; `Container` flattens once.
 * Readers are checked against `Provides` only: two readers of one need intersect their types,
 * so a wider reader after a narrower one is not an error, and the host must satisfy both.
 */
export type AddNeeds<Needs, More> = [keyof More] extends [never]
  ? Needs
  : // Reads nothing satisfies at once (`"fast"` and `"slow"`, `number` and `string`). Checked
    // here, once per step, not in the parameter: that costs ~15x on long chains.
    [ConflictingKeys<Needs, More>] extends [never]
    ? AddUnlessRepeated<Needs, More>
    : {
        readonly [
          K in ConflictingKeys<Needs, More> as ConflictingReadError<K>
        ]: never;
      };
// A step whose every key `Needs` already satisfies adds nothing: `{ db } & { db }` is not printed
// twice. A step with any new key is added whole: an `Omit` per step made checks 2.7x slower.
type RepeatedKeys<Needs, More> = {
  [K in keyof More & keyof Needs]-?: [Needs[K]] extends [More[K]] ? K : never;
}[keyof More & keyof Needs];
type AddUnlessRepeated<Needs, More> = [
  Exclude<keyof More, RepeatedKeys<Needs, More>>,
] extends [never]
  ? Needs
  : Needs & More;
// A factory `D` that adds no key and that `Needs & Provides` satisfies (an unannotated factory):
// it adds no need and has no wrong type. The key test runs first: it is cheap.
type ReadsOnlyKnown<D, Needs, Provides> = [
  Exclude<keyof D, keyof Needs | UnionKeys<Provides>>,
] extends [never]
  ? [Readonly<Needs & Provides>] extends [D]
    ? true
    : false
  : false;
export type FactoryDeps<D, Needs, Provides, K extends string> =
  ReadsOnlyKnown<D, Needs, Provides> extends true
    ? D
    : OrElse<WrongTypeError<Provides, D, K>, D>;
// An unannotated factory reads `Needs & Provides`: re-adding those needs each step grows the
// type exponentially (14 such factories took 3.7 s to check).
export type FactoryNeeds<D, Needs, Provides> =
  ReadsOnlyKnown<D, Needs, Provides> extends true
    ? Needs
    : AddNeeds<Needs, NewNeeds<Provides, D>>;
type ConflictingReadError<K extends string> =
  `${K} is read with conflicting types: give every reader of it one type`;
// Keys `Needs` and `More` both read with types nothing can satisfy at once.
type ConflictingKeys<Needs, More> = {
  [K in keyof More & keyof Needs]-?: [Needs[K] & More[K]] extends [never]
    ? K
    : never;
}[keyof More & keyof Needs] &
  string;
/**
 * A union of modules needs what every member needs: the union becomes an intersection.
 */
export type NeedsOf<M> = (
  M extends Registry<infer Needs, any> ? (needs: Needs) => 0 : never
) extends (needs: infer All) => 0
  ? // Members whose needs clash intersect to `never`, which would read as no needs at all.
    [All] extends [never]
    ? { readonly [_ in ConflictingReadError<"a key of these modules">]: never }
    : All
  : never;
export type ProvidesOf<M> =
  M extends Registry<any, infer Provides> ? Provides : never;
/**
 * Keys `Provides` provides with a type that `Reads` cannot take.
 */
type MismatchedKeys<Provides, Reads> = {
  [K in keyof Reads]-?: K extends keyof Provides
    ? [Provides[K]] extends [Reads[K]]
      ? never
      : K
    : never;
}[keyof Reads] &
  string;
type WrongTypeError<
  Provides,
  Reads,
  Who extends string,
> = `${MismatchedKeys<Provides, Reads>} has the wrong type for ${Who}: provide the type it reads`;
/**
 * Optional keys of `Reads` that `Provides` lacks: an options bag, which would get the whole deps object.
 */
type UnprovidedOptionalKeys<Provides, Reads> = keyof {
  [
    K in keyof Reads as K extends keyof Provides
      ? never
      : {} extends Pick<Reads, K>
        ? NamedKey<K>
        : never
  ]: 0;
} &
  string;
/**
 * `any` only: `[unknown] extends [T]` would also hold for `{}` when `strictNullChecks` is off.
 */
export type IsAny<T> = boolean extends (T extends never ? true : false)
  ? true
  : false;
/**
 * What `include` accepts. The generic host first: on `Registry<any, any>`, `M` would not infer and
 * read as no registry. A registry from another copy fails the `#providers` brand.
 */
export type IncludeArg<M, Needs, Provides> =
  IsAny<Provides> extends true
    ? GenericRegistryError
    : M extends Registry<infer ModuleNeeds, infer ModuleProvides>
      ? OrElse<IncludeError<Needs, Provides, ModuleNeeds, ModuleProvides>, M>
      : M extends { start(...args: never): unknown }
        ? AnotherCopyError
        : "include() takes a Registry";
type IncludeError<Needs, Provides, ModuleNeeds, ModuleProvides> = OrElse<
  WrongTypeError<Provides, ModuleNeeds, "this module">,
  OrElse<
    `${keyof ModuleProvides & keyof Provides & string} is already provided: include a shared module once, or prefix the key`,
    `${keyof ModuleProvides & NamedKeys<Needs> & string} is already a need (read or declared): include this module before its first reader, or leave it to the host`
  >
>;
type ClassTakesDepsError =
  "a class takes one deps object: wrap it in factory()";
type GenericRegistryError =
  "a generic Registry cannot add keys: export a module and include() it in the concrete host";
export type AnotherCopyError =
  "this module comes from another copy of this DI package: list it in peerDependencies and dedupe";
/**
 * `D` is `unknown` for a class without arguments, so `NonNullable<D>` is `{}`: it reads nothing.
 */
export type DepsOf<C> = C extends abstract new (deps: infer D) => unknown
  ? NonNullable<D>
  : never;
/**
 * Why `new cls(deps)` is wrong, or never. `any`, arrays and iterables are not a deps object.
 */
export type ClassError<Provides, C, K extends string> = C extends new (
  ...args: never
) => unknown
  ? ConcreteClassError<Provides, DepsOf<C>, K>
  : "this class cannot be built with new (abstract or private constructor): wrap it in factory()";
// `D` from `DepsOf`: `never` for more than one required argument. `0 extends 1 & D` holds only
// when `D` is `any`.
type ConcreteClassError<Provides, D, K extends string> = 0 extends 1 & D
  ? ClassTakesDepsError
  : [D] extends [Iterable<unknown>]
    ? ClassTakesDepsError
    : [D] extends [object]
      ? OrElse<
          WrongTypeError<Provides, D, K>,
          OrElse<
            OptionsBagError<Provides, D>,
            `${PassedWholeKeys<Provides, D>} would be the whole argument of ${K}: take a deps object ({ ${PassedWholeKeys<Provides, D>}: ... })`
          >
        >
      : ClassTakesDepsError;
/**
 * An options bag reads keys it does not name: all-optional deps, or an optional key nothing
 * provides, which would silently stay `undefined`.
 */
type OptionsBagError<Provides, D> = [keyof D] extends [never]
  ? never
  : [RequiredKeys<D>] extends [never]
    ? "a class whose deps are all optional is an options bag: wrap it in factory()"
    : `${UnprovidedOptionalKeys<Provides, D>} is optional and not provided: wrap the class in factory()`;
/**
 * `constructor(db: Db)`: the class reads keys nobody provides, while a provided value already has
 * its whole argument's type. Named here, or `Db`'s members would show up as needs at start.
 */
type PassedWholeKeys<Provides, D> = [keyof NewNeeds<Provides, D>] extends [
  never,
]
  ? never
  : {
      // The same type both ways, and not `any`: a config object that merely fits is not it.
      [K in keyof Provides]-?: 0 extends 1 & Provides[K]
        ? never
        : [Provides[K]] extends [D]
          ? [D] extends [Provides[K]]
            ? K
            : never
          : never;
    }[keyof Provides] &
      string;
// A conflict is already a sentence: passed through, not wrapped in "is needed but never provided".
type UnmetNeedError<K extends string> =
  K extends ConflictingReadError<string>
    ? K
    : `${K} is needed but never provided: provide it before its first reader, or include() this module in a host that provides it`;
/**
 * One property per missing key, so tsc lists them all ("missing the following properties").
 */
export type UnmetNeeds<Needs> = {
  readonly [K in RequiredKeys<Needs> & string as UnmetNeedError<K>]: Needs[K];
};
export type UnmetNeedsError<Needs> = keyof UnmetNeeds<Needs>;
