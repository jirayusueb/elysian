## Scorecard

| Metric            | Score 0-10          | Measured value / evidence                                                                                                                                                                                                                                                                              | What would make it 10                                                                                                                                                               |
| ----------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DX-hello          | 8                   | The Hello example is 9 lines and one import. Pasted unchanged, it compiled and ran.                                                                                                                                                                                                                    | Hello does not show `Symbol.asyncDispose` or `await using` before the reader needs them. It could use `const c = await ….start()` and a one-line "dispose with `await using`" note. |
| DX-concepts       | 6                   | I count 11 concepts before a real app works: Registry, Container, Key, Provider (value/class/factory), Deps object, Needs, Module, Override, Own/borrowed, Serve, `stop`. Add `defer`, `own`, `signal`, `include`-order, declared needs `Registry<{…}>`, and `ContainerOf`. That is about 17 in total. | Teach three things first (value/class/factory, include, start/runMain). Move ownership, `defer`/`own`, declared needs and Startable to an "Advanced" section.                       |
| DX-errors         | 5 of 6 name the fix | See the list below.                                                                                                                                                                                                                                                                                    | Add the fix sentence to the `run`/`runMain` rejection. Point the error at the `.start()` token.                                                                                     |
| DX-runtime-errors | 8                   | A failed `migrate` printed `buildFailed "db": migrate boom`. `code`, `key` and `cause.message` were `buildFailed`, `db`, `migrate boom`. The `own()`ed Db was disposed on failure (`db closed` was printed once).                                                                                      | Say that `runMain` logs this via `onError` by default. I did not check what it prints.                                                                                              |
| DX-testing        | 8                   | `override("db", {url, opened, migrate, query})` compiled and ran, and `userRepo.list()` returned `["fake"]`. An override does not run migrate or the real factory.                                                                                                                                     | State in the Tests section that the override skips the factory, so `own` and `migrate` are not run. Today it is implied only by "borrowed".                                         |
| HX                | about 25 min, guess | About 10 min on README, 10 min writing the app, 5 min on the mistakes. Breakdown below.                                                                                                                                                                                                                | Same as the DX-concepts and DX-errors fixes.                                                                                                                                        |

DX-errors, first tsc line for each of the six mistakes:

1. Duplicate key: `m.ts(6,50): TS2345: Argument of type '"port"' is not assignable to parameter of type '"port is already provided: prefix it, or override() it in tests"'`. It names the fix. ✔
2. Wrong order: `TS2345 … '"db is already a need (read or declared): provide it before its first reader, or leave it to the host"'`. It names the fix, but "already a need" is jargon for a newcomer who only wrote two lines in the wrong order. ✔
3. Host missing a module's need: `TS2741: Property '"db is read but never provided: provide it before its reader, or include() this module in a host that provides it"' is missing in type 'Registry<{ db: Db; }, …>' but required in type 'UnmetNeeds<{ db: Db; }>'`. It names the fix. ✔ The report is at line 11, col 12, which is the start of the `new Registry()` expression, not the `.start()` token. The error is long and the sentence is buried inside "Property '…' is missing".
4. Override unknown key: `TS2345 … '"dbb was never provided"'`. It says the key was never provided but does not say "check spelling". It is guessable, so I count it as ✔. The README mentions the spelling.
5. Override wrong type: `TS2322: Type 'number' is not assignable to type '() => string'`. This is the standard TS message and is clear, because it points at the `query: 1` property. ✔ It does not name a fix; the fix is obvious.
6. `start`/`run` on a registry that still has needs:
   - `start()` gives the same sentence as mistake 3. ✔
   - `run(mod, …)` and `runMain(mod, …)` give `TS2345: Argument of type 'Registry<…>' is not assignable to parameter of type 'RunSource<Container<…>>'`. The sentence appears only on the 5th line, after "Types of property 'start' are incompatible", and the first line does not name the fix. ✘

The 5/6 count assumes a newcomer reads only the first line.

## Findings

### DX-1, Major

- **Scope:** type error for `run`/`runMain` with an unmet need.
- **Finding:** the first line of the error is `not assignable to parameter of type 'RunSource<Container<…>>'`. A newcomer sees a generic-looking type mismatch and not "db is read but never provided". The README says "give the same sentence" but only at nesting depth 5.
- **Evidence:** `m.ts(19,17)` and `m.ts(20,21)` in my probe. The sentence appears on the 5th line, as a parameter type.
- **Fix:** make `run` and `runMain` take a `this`-less guard like `start()`, so the headline is `UnmetNeeds<…>`. Alternatively give `run` an overload that rejects `Registry<N, P>` with `keyof N` non-empty and returns the message string as the argument type.

### DX-2, Nit

- **Scope:** location of the unmet-needs error.
- **Finding:** the unmet-needs error is reported at the start of the whole chain expression (line 11, col 12), not at `.start()`. In a long chain the squiggle covers the whole registry expression. The README says "on the `.start()` line", which is only true when the chain is one line per method.
- **Evidence:** `m.ts(11,12)` for `const m3 = new Registry()….start()`.
- **Fix:** guess: the `this: UnmetNeeds<N>` parameter reports on the receiver. Put the check on an `options` parameter instead, so the error lands at the `.start(` call, as `run` does. Or say "at the expression" in the README. I did not try this fix.

### DX-3, Major

- **Scope:** concept load in the README (a documentation-structure issue, not an API one).
- **Finding:** Terms lists 10 terms, then "Lifetime and key visibility", "Ownership" and "Feature modules" are all required before the "End to end" example. I got `include` order, the need-adding rules and the annotated-factory rule from the "Feature modules" and "Lifetime" sections and the example. Unannotated factories only see earlier keys, which is subtle, and the annotated `({ db }: { db: Db })` form is what makes a module need `db`. I had to read that paragraph three times. [BREAKING] option: allow `.factory("orders", ["db"], ({db}) => …)` or `Registry<{db: Db}>` as the one documented way to state needs.
- **Evidence:** README Feature modules, "Its needs are inferred from what its classes and annotated factories read: write the factory's `deps` parameter with the keys it reads". My `orders` module used it and worked, but it is the one place where code is silently different with and without an annotation.
- **Fix:** put a short ladder at the top of the README (value, class, factory, include, start, runMain) and mark "declared needs", `defer`/`own`, `Startable`/`stop` as advanced.

### DX-4, Nit

- **Scope:** README, unsure moments I noted.
- **Finding:** (a) "Each provider gets its own copy of the deps keys": a newcomer cannot tell whether mutating `deps` matters. (b) "Keys stay readable after dispose" appears only in Limits. (c) A class must take a deps object, not positional args. "A class that takes one positional class instance after `db` is provided is a type error" reads oddly. (d) `Serve` and `Startable` are named but not shown in the first example. (e) The Elysia recipe passes the container to `todosController(container)` with a narrower parameter type. That works but is not explained until the "Lifetime" sentence "a function typed `(deps: { db: Db })` also accepts the container". (f) A `shared.include(users)` chain also needs `shared` to be defined with `.factory(...)` before. I did that by luck.
- **Evidence:** README text, lines in "Lifetime and key visibility" and "Limits". My app ran first time; none of these blocked me.
- **Fix:** move (b) next to Ownership. Show the container-as-deps use in the Quickstart.

### DX-5, Nit

- **Scope:** `override` with a type-only change.
- **Finding:** the fake for `override("db", …)` had to include `url` and `opened`, which my test did not care about. The README documents the interface-return trick.
- **Evidence:** I passed all public members, `url`, `opened`, `migrate`, `query`, to compile.
- **Fix:** none needed; this is documented. A `Partial` mode would weaken the types.

## Top 3 improvements

1. Make `run`/`runMain` with unmet needs fail with the same headline as `start()` (DX-1).
2. Restructure the README into a 3-step ladder, with ownership, declared needs and `stop` under "Advanced" (DX-3).
3. Make the unmet-needs error land on the `.start()` call (DX-2), or document where it lands.

## Keep

- The English fix sentences inside the type errors, e.g. `provide it before its first reader, or leave it to the host`. 5 of 6 mistakes got a usable one.
- `ContainerError` message shape `buildFailed "db": migrate boom` plus `code` and `key`.
- `own()` in factories and rollback on failed start: `db closed` printed exactly once on failure.
- `override` keeps the build position and skips the real provider.
- `runMain` wrapped by my SIGTERM timer exited with code 0 and disposed the db.

## Not checked

I did not check Windows, Deno, the `runMain` second-signal forced exit, `stopTimeout`, the tsc timing shapes, the `Registry<{…}>` declared-needs path, or what `runMain` prints through the default `onError` on a failed start.
