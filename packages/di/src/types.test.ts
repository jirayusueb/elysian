import * as api from "./index";
import { type Container, type ContainerOf, Registry } from "./index";
import { run, type Serve, type ServeCleanup, type Startable } from "./main";

class Db {
  #state = 1;
  query(): string {
    return String(this.#state);
  }
}
class Repo {
  readonly db: Db;
  constructor({ db }: { db: Db }) {
    this.db = db;
  }
}
class Positional {
  constructor(
    readonly a: Db,
    readonly b: Db,
  ) {}
}
class PositionalDb {
  constructor(readonly db: Db) {}
}
class Box<T = unknown> {
  readonly value?: T;
  constructor(readonly deps: { db: Db }) {}
}
class NoDeps {}
class IndexedDeps {
  constructor(readonly deps: Record<string, unknown> & { db: Db }) {}
}
abstract class Abstract {
  constructor(readonly deps: { db: Db }) {}
}
class Other {
  constructor(readonly deps: { other: number }) {}
}
class OptionalDeps {
  constructor(readonly deps: { db?: Db; name?: string }) {}
}
class OptionalDb {
  constructor(readonly deps: { db?: Db }) {}
}
class ArrayDeps {
  constructor(readonly a: string[]) {}
}
class FakeDb {
  query(): string {
    return "fake";
  }
}
class Logger {
  constructor(readonly name: string) {}
}
class Managed {
  query(): string {
    return "managed";
  }
  async [Symbol.asyncDispose]() {}
}

const use = <_T>(_value: _T): void => {};

const repoModule = new Registry().class("repo", Repo);
const loggerModule = new Registry().factory(
  "logger",
  ({ db }: { db: Db }) => new Logger(db.query()),
);

// Never called: `tsrs --noEmit` checks it.
export async function typeCases(): Promise<void> {
  const base = new Registry().class("db", Db);
  const ok = base.class("repo", Repo);
  const container = await ok.start();

  new Registry().class("none", NoDeps);
  // Verbs need a concrete registry type: the README Limits names the module workaround.
  const addClock = <P extends object>(r: Registry<{}, P>) =>
    // @ts-expect-error a generic `P` defers the key check
    r.value("clock", 1);
  use(addClock);
  // ContainerOf awaits an async function returning a registry
  const fromAsync = async (): Promise<Registry<{}, { n: number }>> =>
    new Registry() as never;
  use<Container<{ n: number }>>({} as ContainerOf<typeof fromAsync>);
  // ContainerOf of a function returning a registry is the started container
  const fromFactory = (): Registry<{}, { n: number }> =>
    new Registry() as never;
  use<Container<{ n: number }>>({} as ContainerOf<typeof fromFactory>);
  // @ts-expect-error a union key is not one string literal, even when a class dep is typed
  new Registry().class("a" as "a" | "b", NoDeps);
  // @ts-expect-error overriding a key that was never provided
  new Registry().value("x", 1).override("y", 2);
  // @ts-expect-error a class dep is the wrong type: db must be a Db
  new Registry().value("db", "no").class("repo", Repo);
  // @ts-expect-error all-optional deps are an options bag, even when the key is provided
  new Registry().class("db", Db).class("optional", OptionalDb);
  // @ts-expect-error optional keys nothing provides: wrap the class in factory()
  new Registry().class("optional", OptionalDeps);
  // @ts-expect-error "name" is optional and not provided, even when "db" is
  new Registry().class("db", Db).class("optional", OptionalDeps);
  class RequiredAndOptional {
    constructor(readonly deps: { db: Db; name?: string }) {}
  }
  // @ts-expect-error a required key plus an optional key nothing provides is still an options bag
  new Registry().class("db", Db).class("mixed", RequiredAndOptional);
  // @ts-expect-error any deps are not a deps object
  new Registry().class("m", Map);
  // @ts-expect-error array deps are not a deps object
  new Registry().class("a", ArrayDeps);
  // a class with no arguments reads nothing and has no needs
  use<Container<{ none: NoDeps }>>(
    await new Registry().class("none", NoDeps).start(),
  );

  // an unmet dep is a need, not an error
  const needsDb = new Registry().class("repo", Repo);
  // @ts-expect-error a registry with needs cannot start
  void needsDb.start();
  // @ts-expect-error ContainerOf of a registry with needs is not a container
  use<Container<{ repo: Repo }>>({} as ContainerOf<typeof needsDb>);
  const sentence: ContainerOf<typeof needsDb> =
    "db is needed but never provided: provide it before its first reader, or include() this module in a host that provides it";
  use(sentence);
  // @ts-expect-error wrong dep type
  new Registry().value("db", 1).class("repo", Repo);
  // @ts-expect-error db is read by repo before it is provided: provide it first
  new Registry().class("repo", Repo).class("db", Db);
  // @ts-expect-error same for a value after an annotated factory
  new Registry().factory("f", (d: { n: number }) => d.n).value("n", 1);
  new Registry().class("db", Db).class("repo", Repo);
  // @ts-expect-error abstract classes cannot be built
  base.class("abs", Abstract);
  class Concrete extends Abstract {}
  base.class("concrete", Concrete);
  const abstractSentence: Parameters<
    typeof base.class<"abs", typeof Abstract>
  >[1] =
    "this class cannot be built with new (abstract or private constructor): wrap it in factory()";
  use(abstractSentence);
  class PrivateCtor {
    private constructor() {}
  }
  // @ts-expect-error a private constructor cannot be built either
  base.class("priv", PrivateCtor);
  // the sentence is the expected type of the class argument itself
  base.class(
    "priv",
    "this class cannot be built with new (abstract or private constructor): wrap it in factory()",
  );
  const wrongClassType = new Registry().value("db", "no");
  const wrongClassSentence: Parameters<
    typeof wrongClassType.class<"repo", typeof Repo>
  >[1] = "db has the wrong type for repo: provide the type it reads";
  use(wrongClassSentence);
  const wrongModule = new Registry().value("db", 1);
  const wrongModuleSentence: Parameters<
    typeof wrongModule.include<typeof repoModule>
  >[0] = "db has the wrong type for this module: provide the type it reads";
  use(wrongModuleSentence);
  const overrideBase = new Registry().value("x", 1).value("z", 2);
  // a typo is plain `keyof`: the error lists the valid keys
  const overrideKey: Parameters<typeof overrideBase.override>[0] = "x";
  use(overrideKey);
  // @ts-expect-error "y" is not one of "x" | "z"
  const overrideTypo: Parameters<typeof overrideBase.override>[0] = "y";
  use(overrideTypo);
  // an empty class's public shape is `{}`: a primitive still does not fit
  // @ts-expect-error 5 is not an object
  new Registry().class("none", NoDeps).override("none", 5);
  new Registry().class("none", NoDeps).override("none", new NoDeps());
  // another copy's module, and a non-registry, get a sentence as the parameter type
  const lookalike = { start: async () => ({}) };
  const copySentence: Parameters<
    typeof overrideBase.include<typeof lookalike>
  >[0] =
    "this module comes from another copy of this DI package: list it in peerDependencies and dedupe";
  use(copySentence);
  // @ts-expect-error a lookalike is not a Registry
  overrideBase.include(lookalike);
  const notRegistrySentence: Parameters<
    typeof overrideBase.include<object>
  >[0] = "include() takes a Registry";
  use(notRegistrySentence);
  // @ts-expect-error a number is not a Registry
  overrideBase.include(42 as object);
  // Registry has no constructor parameter
  // @ts-expect-error nothing to pass to new Registry()
  new Registry(new Map());
  // @ts-expect-error positional constructor
  base.class("p", Positional);
  // @ts-expect-error a primitive constructor parameter is not a deps object
  base.class("l", Logger);
  // a generic class still takes one deps object
  base.class("box", Box);
  // a class needing another key makes it a need
  const needsOther = base.class("other", Other);
  // @ts-expect-error "other" is unmet
  void needsOther.start();

  // @ts-expect-error "db" is already provided: use override()
  base.value("db", new Db());
  // @ts-expect-error duplicate inside a chain
  new Registry().value("x", 1).value("y", 2).value("x", 3);
  // @ts-expect-error duplicate across include(): the module provides "repo" again
  ok.include(repoModule);
  // a module's needs pass through include: the host needs "db" too
  const passed = new Registry().include(repoModule);
  // @ts-expect-error the host still needs db
  void passed.start();
  await new Registry().class("db", Db).include(passed).start();
  // a host that provides part of the needs keeps the rest
  const twoNeeds = new Registry().class("repo", Repo).class("o", Other);
  const partial = new Registry().value("other", 1).include(twoNeeds);
  // @ts-expect-error db is still unmet
  void partial.start();
  await new Registry()
    .class("db", Db)
    .value("other", 1)
    .include(twoNeeds)
    .start();
  // @ts-expect-error db is read by an earlier provider: include the module that provides it earlier
  new Registry().class("repo", Repo).include(new Registry().class("db", Db));
  new Registry().include(new Registry().class("db", Db)).include(repoModule);
  // @ts-expect-error providing "db" after an include that reads it: provide it first
  new Registry().include(repoModule).class("db", Db);

  // @ts-expect-error a key must be one string literal
  new Registry().value("a" as string, 1);
  // @ts-expect-error a union key is not one string literal
  new Registry().value("a" as "a" | "b", 1);
  // @ts-expect-error a template key is not one string literal
  new Registry().value(`k${1}` as `k${number}`, 1);

  // @ts-expect-error a registry with needs cannot start
  void repoModule.start();

  // @ts-expect-error unknown key
  use(container.nope);
  use<Repo>(container.repo);
  // @ts-expect-error keys are typed, not any
  const s: string = container.repo;
  use<string>(s);
  // @ts-expect-error keys are readonly
  container.db = new Db();
  use<AsyncDisposable>(container);

  // a handler typed with the keys it reads takes the container directly
  const handler = ({ repo }: { repo: Repo }) => repo;
  use<Repo>(handler(container));
  // @ts-expect-error a handler that reads a key the container lacks
  void base.start().then((c) => handler(c));

  // @ts-expect-error then is reserved: pick another key
  new Registry().value("then", 1);
  // @ts-expect-error then is reserved for class and factory too
  new Registry().factory("then", () => 1);

  // factory results are inferred; async factories resolve to the awaited value
  const made = await new Registry()
    .value("cfg", { port: 80 })
    .factory("logger", () => new Logger("app"))
    .factory("port", ({ cfg }) => cfg.port)
    .factory("late", async ({ cfg }) => cfg.port.toString())
    .factory("lazy", () => Promise.resolve(new Logger("lazy")))
    .start();
  use<Logger>(made.logger);
  use<number>(made.port);
  use<string>(made.late);
  use<Logger>(made.lazy);
  // @ts-expect-error an async factory is not a Promise in the container
  use<Promise<string>>(made.late);
  // @ts-expect-error a factory's deps are typed, not any
  base.factory("x", (deps) => deps.nope);

  // override takes the public shape: no #private members, no disposer members
  ok.override("db", { query: () => "fake" });
  ok.override("db", new FakeDb());
  new Registry()
    .value("maybe", undefined as Db | undefined)
    .override("maybe", { query: () => "fake" });
  new Registry()
    .class("managed", Managed)
    .override("managed", { query: () => "fake" });
  // @ts-expect-error override with the wrong shape
  ok.override("db", 1);
  // @ts-expect-error override with a missing public member
  ok.override("db", {});
  // @ts-expect-error override of a key that is not provided
  ok.override("ghost", 1);
  // @ts-expect-error override takes no options: the container never disposes it
  ok.override("db", new FakeDb(), {});
  // @ts-expect-error value takes no options either
  new Registry().value("n", 1, {});
  // @ts-expect-error nor does class
  new Registry().class("none", NoDeps, {});
  // @ts-expect-error nor does factory
  new Registry().factory("n", () => 1, {});

  // modules keep the keys of the chain
  const chained = await base.include(repoModule).class("extra", NoDeps).start();
  use<Repo>(chained.repo);
  use<Db>(chained.db);
  use<NoDeps>(chained.extra);
  // @ts-expect-error include() keeps exact keys, it does not return any
  use(chained.nope);
  use<Logger>((await base.include(loggerModule).start()).logger);

  // include checks the needs and the clashes
  // @ts-expect-error "db" is provided with the wrong type: it needs a Db
  new Registry().value("db", 1).include(repoModule);
  // @ts-expect-error include() takes no rename argument
  base.include(repoModule, { db: "db" });
  // @ts-expect-error the module provides "db" again
  base.include(new Registry().class("db", Db));
  // an annotated factory need of the wrong type
  // @ts-expect-error url is a number, the factory reads a string
  new Registry().value("url", 1).factory("x", (d: { url: string }) => d.url);
  // an annotated factory need becomes a need; an unannotated factory reads what is provided
  const needsUrl = new Registry().factory("x", (d: { url: string }) => d.url);
  // @ts-expect-error url is unmet
  void needsUrl.start();
  use<string>(
    (await new Registry().value("url", "u").include(needsUrl).start()).x,
  );
  const alias = await new Registry()
    .value("a", 1)
    .factory("b", (d) => d.a)
    .start();
  use<number>(alias.b);

  // a union of modules needs what every member needs
  const either =
    Math.random() > 0.5 ? repoModule : new Registry().value("x", 1);
  // @ts-expect-error the repoModule branch needs db
  void new Registry().include(either).start();
  // an optional read is an optional need: it starts without it, but is still type- and order-checked
  const optionalUrl = new Registry().factory(
    "x",
    (d: { url?: string }) => d.url,
  );
  void optionalUrl.start();
  // @ts-expect-error url is optional, but a number is still the wrong type
  new Registry().value("url", 1).include(optionalUrl);
  // @ts-expect-error url is read before it is provided
  optionalUrl.value("url", "u");
  // two readers of one need with disjoint types: never zero needs, start names the key
  const fastSlow = new Registry()
    .class("repo", Repo)
    .factory("a", (d: { mode: "fast" }) => d.mode)
    .factory("b", (d: { mode: "slow" }) => d.mode);
  use<ContainerOf<typeof fastSlow>>(
    "mode is read with conflicting types: give every reader of it one type",
  );
  // @ts-expect-error mode is read with conflicting types
  void fastSlow.start();
  const modeA = new Registry().factory("a", (d: { mode: "a" }) => d.mode);
  const modeB = new Registry().factory("b", (d: { mode: "b" }) => d.mode);
  // @ts-expect-error the union's needs clash, so the host cannot start
  void new Registry()
    .class("db", Db)
    .include(Math.random() > 0.5 ? modeA : modeB)
    .start();
  // a provided value that only fits the deps type is not a positional argument
  class Named {
    constructor(readonly deps: { name: string }) {}
  }
  void new Registry()
    .value("user", { name: "a", id: 1 })
    .class("greeter", Named);
  void new Registry().value("raw", JSON.parse("{}")).class("repo", Repo);
  // an index signature reads no named key: later keys are not "read before provided"
  void new Registry()
    .factory("env", (d: Record<string, unknown>) => Object.keys(d))
    .value("port", 1)
    .start();
  // an optional read then a required read of the same key: a required need, not a type clash
  const optionalThenRequired = new Registry()
    .factory("a", (d: { db?: Db }) => d.db)
    .class("repo", Repo);
  // @ts-expect-error db is now a required need
  void optionalThenRequired.start();
  void new Registry().class("db", Db).include(optionalThenRequired).start();
  // a start() without its registry (unbound, or called on undefined) is an error
  // @ts-expect-error undefined is not an object
  void new Registry().value("port", 1).start.call(undefined);
  // a module with needs and many unannotated factories: each reads Needs & Provides without
  // re-adding the needs, which made checking exponential (14 such steps took seconds)
  const unannotated = new Registry()
    .factory("a", (d: { ext1: string }) => d.ext1)
    .factory("b", (d: { ext2: string }) => d.ext2)
    .factory("k1", (d) => d.a)
    .factory("k2", (d) => d.k1)
    .factory("k3", (d) => d.k2)
    .factory("k4", (d) => d.k3)
    .factory("k5", (d) => d.k4)
    .factory("k6", (d) => d.k5)
    .factory("k7", (d) => d.k6)
    .factory("k8", (d) => d.k7)
    .factory("k9", (d) => d.k8)
    .factory("k10", (d) => d.k9)
    .factory("k11", (d) => d.k10)
    .factory("k12", (d) => d.k11)
    .factory("k13", (d) => d.k12)
    .factory("k14", (d) => d.k13)
    .factory("k15", (d) => d.k14)
    .factory("k16", (d) => d.k15)
    .factory("k17", (d) => d.k16)
    .factory("k18", (d) => d.k17)
    .factory("k19", (d) => d.k18)
    .factory("k20", (d) => d.k19);
  // @ts-expect-error ext1 and ext2 are needs
  void unannotated.start();
  void new Registry()
    .value("ext1", "a")
    .value("ext2", "b")
    .include(unannotated)
    .start();
  // 60 steps that each add a need and an object-valued key: no TS2589, which would turn the
  // last keys into false "already provided" or "read before it is provided" errors
  const longChain = new Registry()
    .factory("k1", (d: { n1: { a: number } }) => ({ a: d.n1.a }))
    .factory("k2", (d: { n2: { a: number } }) => ({ a: d.n2.a }))
    .factory("k3", (d: { n3: { a: number } }) => ({ a: d.n3.a }))
    .factory("k4", (d: { n4: { a: number } }) => ({ a: d.n4.a }))
    .factory("k5", (d: { n5: { a: number } }) => ({ a: d.n5.a }))
    .factory("k6", (d: { n6: { a: number } }) => ({ a: d.n6.a }))
    .factory("k7", (d: { n7: { a: number } }) => ({ a: d.n7.a }))
    .factory("k8", (d: { n8: { a: number } }) => ({ a: d.n8.a }))
    .factory("k9", (d: { n9: { a: number } }) => ({ a: d.n9.a }))
    .factory("k10", (d: { n10: { a: number } }) => ({ a: d.n10.a }))
    .factory("k11", (d: { n11: { a: number } }) => ({ a: d.n11.a }))
    .factory("k12", (d: { n12: { a: number } }) => ({ a: d.n12.a }))
    .factory("k13", (d: { n13: { a: number } }) => ({ a: d.n13.a }))
    .factory("k14", (d: { n14: { a: number } }) => ({ a: d.n14.a }))
    .factory("k15", (d: { n15: { a: number } }) => ({ a: d.n15.a }))
    .factory("k16", (d: { n16: { a: number } }) => ({ a: d.n16.a }))
    .factory("k17", (d: { n17: { a: number } }) => ({ a: d.n17.a }))
    .factory("k18", (d: { n18: { a: number } }) => ({ a: d.n18.a }))
    .factory("k19", (d: { n19: { a: number } }) => ({ a: d.n19.a }))
    .factory("k20", (d: { n20: { a: number } }) => ({ a: d.n20.a }))
    .factory("k21", (d: { n21: { a: number } }) => ({ a: d.n21.a }))
    .factory("k22", (d: { n22: { a: number } }) => ({ a: d.n22.a }))
    .factory("k23", (d: { n23: { a: number } }) => ({ a: d.n23.a }))
    .factory("k24", (d: { n24: { a: number } }) => ({ a: d.n24.a }))
    .factory("k25", (d: { n25: { a: number } }) => ({ a: d.n25.a }))
    .factory("k26", (d: { n26: { a: number } }) => ({ a: d.n26.a }))
    .factory("k27", (d: { n27: { a: number } }) => ({ a: d.n27.a }))
    .factory("k28", (d: { n28: { a: number } }) => ({ a: d.n28.a }))
    .factory("k29", (d: { n29: { a: number } }) => ({ a: d.n29.a }))
    .factory("k30", (d: { n30: { a: number } }) => ({ a: d.n30.a }))
    .factory("k31", (d: { n31: { a: number } }) => ({ a: d.n31.a }))
    .factory("k32", (d: { n32: { a: number } }) => ({ a: d.n32.a }))
    .factory("k33", (d: { n33: { a: number } }) => ({ a: d.n33.a }))
    .factory("k34", (d: { n34: { a: number } }) => ({ a: d.n34.a }))
    .factory("k35", (d: { n35: { a: number } }) => ({ a: d.n35.a }))
    .factory("k36", (d: { n36: { a: number } }) => ({ a: d.n36.a }))
    .factory("k37", (d: { n37: { a: number } }) => ({ a: d.n37.a }))
    .factory("k38", (d: { n38: { a: number } }) => ({ a: d.n38.a }))
    .factory("k39", (d: { n39: { a: number } }) => ({ a: d.n39.a }))
    .factory("k40", (d: { n40: { a: number } }) => ({ a: d.n40.a }))
    .factory("k41", (d: { n41: { a: number } }) => ({ a: d.n41.a }))
    .factory("k42", (d: { n42: { a: number } }) => ({ a: d.n42.a }))
    .factory("k43", (d: { n43: { a: number } }) => ({ a: d.n43.a }))
    .factory("k44", (d: { n44: { a: number } }) => ({ a: d.n44.a }))
    .factory("k45", (d: { n45: { a: number } }) => ({ a: d.n45.a }))
    .factory("k46", (d: { n46: { a: number } }) => ({ a: d.n46.a }))
    .factory("k47", (d: { n47: { a: number } }) => ({ a: d.n47.a }))
    .factory("k48", (d: { n48: { a: number } }) => ({ a: d.n48.a }))
    .factory("k49", (d: { n49: { a: number } }) => ({ a: d.n49.a }))
    .factory("k50", (d: { n50: { a: number } }) => ({ a: d.n50.a }))
    .factory("k51", (d: { n51: { a: number } }) => ({ a: d.n51.a }))
    .factory("k52", (d: { n52: { a: number } }) => ({ a: d.n52.a }))
    .factory("k53", (d: { n53: { a: number } }) => ({ a: d.n53.a }))
    .factory("k54", (d: { n54: { a: number } }) => ({ a: d.n54.a }))
    .factory("k55", (d: { n55: { a: number } }) => ({ a: d.n55.a }))
    .factory("k56", (d: { n56: { a: number } }) => ({ a: d.n56.a }))
    .factory("k57", (d: { n57: { a: number } }) => ({ a: d.n57.a }))
    .factory("k58", (d: { n58: { a: number } }) => ({ a: d.n58.a }))
    .factory("k59", (d: { n59: { a: number } }) => ({ a: d.n59.a }))
    .factory("k60", (d: { n60: { a: number } }) => ({ a: d.n60.a }));
  // @ts-expect-error n1 to n60 are needs
  void longChain.start();
  // 40 readers that share two needs and add one each: still no TS2589
  const sharedChain = new Registry()
    .factory("s1", (d: { db: Db; log: string; m1: number }) => d.m1)
    .factory("s2", (d: { db: Db; log: string; m2: number }) => d.m2)
    .factory("s3", (d: { db: Db; log: string; m3: number }) => d.m3)
    .factory("s4", (d: { db: Db; log: string; m4: number }) => d.m4)
    .factory("s5", (d: { db: Db; log: string; m5: number }) => d.m5)
    .factory("s6", (d: { db: Db; log: string; m6: number }) => d.m6)
    .factory("s7", (d: { db: Db; log: string; m7: number }) => d.m7)
    .factory("s8", (d: { db: Db; log: string; m8: number }) => d.m8)
    .factory("s9", (d: { db: Db; log: string; m9: number }) => d.m9)
    .factory("s10", (d: { db: Db; log: string; m10: number }) => d.m10)
    .factory("s11", (d: { db: Db; log: string; m11: number }) => d.m11)
    .factory("s12", (d: { db: Db; log: string; m12: number }) => d.m12)
    .factory("s13", (d: { db: Db; log: string; m13: number }) => d.m13)
    .factory("s14", (d: { db: Db; log: string; m14: number }) => d.m14)
    .factory("s15", (d: { db: Db; log: string; m15: number }) => d.m15)
    .factory("s16", (d: { db: Db; log: string; m16: number }) => d.m16)
    .factory("s17", (d: { db: Db; log: string; m17: number }) => d.m17)
    .factory("s18", (d: { db: Db; log: string; m18: number }) => d.m18)
    .factory("s19", (d: { db: Db; log: string; m19: number }) => d.m19)
    .factory("s20", (d: { db: Db; log: string; m20: number }) => d.m20)
    .factory("s21", (d: { db: Db; log: string; m21: number }) => d.m21)
    .factory("s22", (d: { db: Db; log: string; m22: number }) => d.m22)
    .factory("s23", (d: { db: Db; log: string; m23: number }) => d.m23)
    .factory("s24", (d: { db: Db; log: string; m24: number }) => d.m24)
    .factory("s25", (d: { db: Db; log: string; m25: number }) => d.m25)
    .factory("s26", (d: { db: Db; log: string; m26: number }) => d.m26)
    .factory("s27", (d: { db: Db; log: string; m27: number }) => d.m27)
    .factory("s28", (d: { db: Db; log: string; m28: number }) => d.m28)
    .factory("s29", (d: { db: Db; log: string; m29: number }) => d.m29)
    .factory("s30", (d: { db: Db; log: string; m30: number }) => d.m30)
    .factory("s31", (d: { db: Db; log: string; m31: number }) => d.m31)
    .factory("s32", (d: { db: Db; log: string; m32: number }) => d.m32)
    .factory("s33", (d: { db: Db; log: string; m33: number }) => d.m33)
    .factory("s34", (d: { db: Db; log: string; m34: number }) => d.m34)
    .factory("s35", (d: { db: Db; log: string; m35: number }) => d.m35)
    .factory("s36", (d: { db: Db; log: string; m36: number }) => d.m36)
    .factory("s37", (d: { db: Db; log: string; m37: number }) => d.m37)
    .factory("s38", (d: { db: Db; log: string; m38: number }) => d.m38)
    .factory("s39", (d: { db: Db; log: string; m39: number }) => d.m39)
    .factory("s40", (d: { db: Db; log: string; m40: number }) => d.m40);
  // @ts-expect-error db, log and m1 to m40 are needs
  void sharedChain.start();

  // variance: a module annotated with fewer or looser needs than its providers read is an error
  // @ts-expect-error fewer needs than the module reads
  const fewerNeeds: Registry<{}, { repo: Repo }> = repoModule;
  use<unknown>(fewerNeeds);
  // @ts-expect-error looser needs than the module reads
  const looserNeeds: Registry<{ db: unknown }, { repo: Repo }> = repoModule;
  use<unknown>(looserNeeds);
  // @ts-expect-error a registry with more keys is not one with fewer
  const fewerKeys: Registry<{}, { db: Db }> = ok;
  use<unknown>(fewerKeys);

  // modules of modules, a typed factory context
  const nested = new Registry().include(repoModule).include(loggerModule);
  use<Logger>((await base.include(nested).start()).logger);
  new Registry().factory("s", (_deps, { signal, defer, own }) => {
    use<AbortSignal>(signal);
    defer(() => {});
    use<Logger>(own(new Logger("x")));
    return 1;
  });
  // @ts-expect-error the context is an object with a signal, not a bare AbortSignal
  new Registry().factory("s", (_deps, signal: AbortSignal) => signal);

  // the container only reads and the registry only provides
  // @ts-expect-error containers have no value()
  container.value("x", 1);
  // @ts-expect-error registries have no dispose()
  void ok.dispose();

  // ContainerOf: from a registry, or from a function returning one
  type AppContainer = ContainerOf<typeof ok>;
  const createRegistry = () => ok;
  type FromFunction = ContainerOf<typeof createRegistry>;
  const fromOf: AppContainer = container;
  const fromFunction: FromFunction = fromOf;
  const typed: Container<{ db: Db; repo: Repo }> = fromFunction;
  use<AppContainer>(typed);
  const fromStart: Awaited<ReturnType<typeof ok.start>> = container;
  use<FromFunction>(fromStart);
  // ContainerOf is keys only: no disposer, so app code cannot dispose what it was handed
  // @ts-expect-error ContainerOf has no Symbol.asyncDispose
  use(fromOf[Symbol.asyncDispose]);
  // a factory's deps object is assignable to a function typed by ContainerOf
  const readsApp = (c: AppContainer) => c.repo.db;
  const app = ok.factory("db2", (deps) => readsApp(deps));
  use(app);
  // @ts-expect-error ContainerOf of a non-registry is never
  use<ContainerOf<string>>(container);

  // a container with more keys is assignable to one with fewer
  const wide = {} as Container<{ a: number; b: string }>;
  const narrow: Container<{ a: number }> = wide;
  use<Container<{ a: number }>>(narrow);
  // @ts-expect-error but not the other way round
  const wider: Container<{ a: number; b: string }> = {} as Container<{
    a: number;
  }>;
  use<unknown>(wider);

  const { signal } = new AbortController();
  // run needs a signal: without one only a failing serve could end the run
  // @ts-expect-error options are required
  await run(ok, () => {});
  // @ts-expect-error options.signal is required
  await run(ok, () => {}, {});
  const code: 0 | 1 = await run(ok, () => {}, { signal });
  // @ts-expect-error run resolves 0 or 1, not any number
  const anyCode: 2 = await run(ok, () => {}, { signal });
  use<unknown>([code, anyCode]);
  // @ts-expect-error a registry with needs cannot be run
  await run(repoModule, () => {}, { signal });
  // @ts-expect-error nor as one branch of a union
  await run(Math.random() > 0.5 ? ok : repoModule, () => {}, { signal });
  // the needs sentence is the expected type of the source argument itself
  const needsSentence: Parameters<typeof run<typeof repoModule>>[0] =
    "db is needed but never provided: provide it before its first reader, or include() this module in a host that provides it";
  use(needsSentence);
  // serve cannot return a disposable: return a cleanup function
  await run(
    new Registry().value("n", 1),
    // @ts-expect-error a disposable is not a ServeCleanup
    () => ({
      async [Symbol.asyncDispose]() {},
    }),
    { signal },
  );
  // a registry without needs can run
  await run(new Registry().value("n", 1), () => {}, { signal });
  // Serve<ContainerOf<...>> compiles and run accepts it
  const serveApp: Serve<ContainerOf<typeof ok>> = (c) => use(c);
  await run(ok, serveApp, { signal });
  // Startable is narrow: a registry with needs, or a start that needs more than a signal, does not fit
  // @ts-expect-error a registry with needs is not Startable
  const needy: Startable = repoModule;
  use(needy);
  const readyStartable: Startable = ok;
  const handWritten: Startable = {
    async start({ signal: s }) {
      use(s);
      return { async [Symbol.asyncDispose]() {} };
    },
  };
  use([readyStartable, handWritten]);
  const widerStart: Startable = {
    // @ts-expect-error a start that needs more than a signal is not Startable
    async start(o: { signal: AbortSignal; port: number }) {
      use(o);
      return { async [Symbol.asyncDispose]() {} };
    },
  };
  use(widerStart);
  await run(
    {
      // @ts-expect-error run checks Startable too: a start that takes a port would crash
      start: async (port: number) => ({
        p: port,
        async [Symbol.asyncDispose]() {},
      }),
    },
    () => {},
    { signal },
  );
  // @ts-expect-error Container is a type only: there is no runtime export
  use(api.Container);
  use<api.FactoryContext>(undefined as never);
  const cleanup: ServeCleanup = () => {};
  use(cleanup);
  use(new api.ContainerError("buildFailed", "a").disposeErrors);

  // a start error lists every missing key, one sentence per key
  const twoMissing = new Registry().class("repo", Repo).class("o", Other);
  // @ts-expect-error db and other are both missing
  void twoMissing.start();
  const missingDb: ContainerOf<typeof twoMissing> =
    "db is needed but never provided: provide it before its first reader, or include() this module in a host that provides it";
  const missingOther: ContainerOf<typeof twoMissing> =
    "other is needed but never provided: provide it before its first reader, or include() this module in a host that provides it";
  use([missingDb, missingOther]);
  // @ts-expect-error one sentence names one key, not both
  const both: ContainerOf<typeof twoMissing> =
    "db, other is needed but never provided";
  use(both);

  // declared needs: every later provider sees them, and a host must give them the right type
  type Cfg = { port: number };
  const declared = new Registry<{ config: Cfg }>().factory(
    "server",
    ({ config }) => config.port,
  );
  // @ts-expect-error config is still needed
  void declared.start();
  const served = await new Registry()
    .value("config", { port: 80 })
    .include(declared)
    .start();
  use<number>(served.server);
  // @ts-expect-error the host gives config the wrong type
  new Registry().value("config", "80").include(declared);
  // a class reading a declared need adds no second need
  const declaredDb = new Registry<{ db: Db }>().class("repo", Repo);
  use<Registry<{ db: Db }, { repo: Repo }>>(declaredDb);
  await new Registry().class("db", Db).include(declaredDb).start();
  // the class reads Db of a declared number: the host must provide number & Db, which Db is not
  const numberDb = new Registry<{ db: number }>().class("repo", Repo);
  // @ts-expect-error the host's Db is not a number
  new Registry().class("db", Db).include(numberDb);
  // @ts-expect-error db is still needed
  void numberDb.start();

  // readers of one unprovided key intersect: either order compiles, the host satisfies both
  const narrowReader = new Registry().factory(
    "n",
    (d: { db: Pick<Db, "query"> }) => d.db.query(),
  );
  const wideReader = new Registry().factory("w", (d: { db: Db }) => d.db);
  const wideAfterNarrow = narrowReader.include(wideReader);
  const narrowAfterWide = wideReader.include(narrowReader);
  await new Registry().class("db", Db).include(wideAfterNarrow).start();
  await new Registry().class("db", Db).include(narrowAfterWide).start();
  // @ts-expect-error the host provides only the narrow type
  new Registry().class("db", FakeDb).include(wideAfterNarrow);
  // @ts-expect-error in the other order too
  new Registry().class("db", FakeDb).include(narrowAfterWide);

  // a positional class whose whole argument is a provided value
  // @ts-expect-error db would be the whole argument of p: take a deps object ({ db: ... })
  base.class("p", PositionalDb);
  // all-optional deps are an options bag even when provided
  // @ts-expect-error a class whose deps are all optional is an options bag: wrap it in factory()
  base.class("bag", OptionalDb);
  // a declared index-signature need names no key, so it does not block a later one
  void new Registry<Record<string, number>>().value("port", 1);
  // nor does it hide a named need: a registry that reads db still cannot start
  // @ts-expect-error db is needed but never provided
  void new Registry<Record<string, string>>().class("repo", Repo).start();

  // a union of modules whose needs the host provides starts
  const eitherModule = Math.random() > 0.5 ? repoModule : loggerModule;
  const unionHost = await new Registry()
    .class("db", Db)
    .include(eitherModule)
    .start();
  use<Db>(unionHost.db);

  // after include(a | b), a key either branch provides is already provided
  const xOnly = new Registry().value("x", 1);
  const xAndY = new Registry().value("x", 1).value("y", 2);
  const eitherBranch = Math.random() > 0.5 ? xOnly : xAndY;
  // @ts-expect-error y is provided by one branch
  new Registry().include(eitherBranch).value("y", 3);

  // readers of one key with types that clash fail at start, even for non-literal types
  const clash = new Registry()
    .factory("a", (d: { port: number }) => d.port)
    .factory("b", (d: { port: string }) => d.port);
  // @ts-expect-error port is read with conflicting types
  void clash.start();
  use<"port is read with conflicting types: give every reader of it one type">(
    {} as ContainerOf<typeof clash>,
  );

  // an index signature beside a named key: the class is accepted, db is a need
  const indexed = new Registry().class("i", IndexedDeps);
  // @ts-expect-error db is needed but never provided
  void indexed.start();
  use<"db is needed but never provided: provide it before its first reader, or include() this module in a host that provides it">(
    {} as ContainerOf<typeof indexed>,
  );
  await new Registry().class("db", Db).include(indexed).start();

  // three readers of one need list it once
  const threeReaders = new Registry()
    .factory("a", (d: { db: Db }) => d.db)
    .factory("b", (d: { db: Db }) => d.db)
    .factory("c", (d: { db: Db }) => d.db);
  type NeedsOfRegistry<R> = R extends Registry<infer N, any> ? N : never;
  type Same<A, B> =
    (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
      ? true
      : false;
  use<Same<NeedsOfRegistry<typeof threeReaders>, { db: Db }>>(true);
  const dedupedSentence: ContainerOf<typeof threeReaders> =
    "db is needed but never provided: provide it before its first reader, or include() this module in a host that provides it";
  use(dedupedSentence);
  await new Registry().class("db", Db).include(threeReaders).start();
  // a wider reader after a narrower one still needs the wider type at the host
  const narrowThenWide = new Registry()
    .factory("n", (d: { db: Pick<Db, "query"> }) => d.db.query())
    .factory("w", (d: { db: Db }) => d.db);
  // @ts-expect-error the host provides only the narrow type
  new Registry().class("db", FakeDb).include(narrowThenWide);
  await new Registry().class("db", Db).include(narrowThenWide).start();

  // a generic helper cannot add keys
  const addHealth = <R extends Registry<any, any>>(r: R) =>
    // @ts-expect-error a generic Registry cannot add keys: export a module and include() it in the concrete host
    r.value("health", 1);
  use(addHealth);
  const addModule = (r: Registry<any, any>) =>
    // @ts-expect-error a generic Registry cannot add keys, through include() either
    r.include(new Registry().value("z", 1));
  use(addModule);
  const anyHost = new Registry<any, any>();
  const genericIncludeSentence: Parameters<
    typeof anyHost.include<Registry<{}, { readonly z: number }>>
  >[0] =
    "a generic Registry cannot add keys: export a module and include() it in the concrete host";
  use(genericIncludeSentence);

  // including a module that provides a declared need
  // @ts-expect-error db is already a need (read or declared): include this module before its first reader, or leave it to the host
  new Registry<{ db: Db }>().include(new Registry().class("db", Db));

  // providing a declared need: the sentence tells to provide it first or leave it to the host
  // @ts-expect-error db is already a need (read or declared): provide it before its first reader, or leave it to the host
  new Registry<{ db: Db }>().value("db", new Db());
}
