assistant: ## Scorecard

| Metric            | Score 0-10                                                   | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                   | What would make it 10                                                                                                                                          |
| ----------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DX-hello          | 8                                                            | The Hello example is 9 lines. It needed no extra reading, because "a class takes one deps object" is stated right after it.                                                                                                                                                                                                                                                 | State once, right after Hello, that this is typed with no decorators. Add an Elysia hello.                                                                     |
| DX-concepts       | 6                                                            | The README defines 13 Terms. Learning curve: Registry, Container, Key, Provider, Deps object, Needs, Module, Shared module, Host, Override, Own, Serve, plus `defer`/`own`/`ContainerOf`/`Startable`.                                                                                                                                                                       | Cut the Terms list to about 8 for a first read. Move Host, Shared module, Serve and `RunSource` into their own sections.                                       |
| DX-errors         | 6/6 name a fix (5 of 6 quoted from tsc, #6 is the long form) | See the list below.                                                                                                                                                                                                                                                                                                                                                         | Make #6 shorter and give it the same sentence as #3.                                                                                                           |
| DX-runtime-errors | 7                                                            | Cast misuse throws `TypeError: "a" is already provided`, `"b" was never provided`, or `"then" is reserved: pick another key`. A throwing factory gives `ContainerError buildFailed "a": boom`. A registry with needs started through a cast does NOT fail at runtime: `start()` resolved and `deps.db` was `undefined`. A typo'd deps key through a cast also started fine. | A cheap runtime need check at `start()` for plain-JS users and `any` casts. This is only a finding if the README's "cannot start" is meant to hold at runtime. |
| DX-testing        | 8                                                            | `override("db", { url:"", closed:false, migrate: async()=>{}, query:()=>["fake"] })` type-checked and returned `[ "fake" ]`. The `.value` + `include` module test and the override test are both in the README.                                                                                                                                                             | See DX-3 below.                                                                                                                                                |
| HX                | ~12 min of friction (guess)                                  | The first-compile errors cost most of it; see DX-1 and DX-2.                                                                                                                                                                                                                                                                                                                | Fix DX-1 to DX-4.                                                                                                                                              |

DX-errors list, with the first tsc line of each mistake:

1. **Duplicate key:** `Argument of type '"a"' is not assignable to parameter of type '"a is already provided: prefix it, or override() it in tests"'`. It names the fix.
2. **Wrong order:** `'"db is read before it is provided: move it up"'`. It names the fix. The README says `include this module earlier` for modules, and my case used `class`.
3. **Host missing a need, then `start`:** `TS2741: Property '"db is read but never provided: provide it before its reader, or include() this registry in one that does"' is missing in type 'Registry<{ db: Db; }, …>' but required in type 'MissingKeys<{ db: Db; }>'`. It names the fix, but the sentence sits inside a "Property … is missing" wrapper that reads oddly at first.
4. **Override unknown key:** `'"dbb"' is not assignable to parameter of type '"dbb was never provided"'`. The fix ("check the spelling") is only in the README, not in the message.
5. **Override wrong type:** `Type 'number' is not assignable to type '() => string'`. This is a plain tsc error. The fix is obvious, but the message does not say which key.
6. **`run(mod)` with needs:** `Argument of type 'Registry<{ db: Db; }, …>' is not assignable to parameter of type 'RunSource<…>'`, followed by 4 nested lines. The missing-key sentence appears only at the bottom, as `Type '{ signal?… }' is not assignable to type '"db is read but never provided: …"'`. The first line gives no fix, so it is the worst of the six.

## Findings

### DX-1, Major

- **Scope:** `run`/`runMain` with a registry that still has needs.
- **Finding:** The first tsc line (`Registry<…> is not assignable to RunSource<…>`) hides the fix. The sentence is on line 5, and it is buried in a `this`/`options` mismatch.
- **Evidence:** Mistake #6 above.
- **Fix:** Make the `source` parameter conditional on `CannotStart`, like `start()`. That puts the sentence in the first line. No API change.

### DX-2, Major

- **Scope:** Override fake typing from a stub.
- **Finding:** My `Db.migrate = async () => { throw … }` is inferred as `Promise<never>`. A fake `async () => {}` then failed with `Type '() => Promise<void>' is not assignable to type '(_s: AbortSignal) => Promise<never>'`. The error points at a method I wrote myself, not at the library.
- **Evidence:** First tsc run of `app.ts`, line 31. It cleared once I added `: Promise<void>`.
- **Fix:** Document in Tests: "annotate return types on throwing stubs". Also consider a README line that Db-like classes should be typed through interfaces.

### DX-3, Major

- **Scope:** Override must supply every public member, including data fields.
- **Finding:** I had to remember `closed: false`. Missing public data fields are an easy slip, and the same rule applies to the `log: []` example.
- **Evidence:** My `closed` field was required in the fake. README says so only in prose.
- **Fix:** Offer `override(key, fake)` with a `Partial`-style option. This is a [BREAKING] design choice, and needs a decision. Otherwise show a `Pick<Db, "query">` consumer-interface example in the testing section, as the README suggests for unit tests.

### DX-4, Major

- **Scope:** "A registry with needs cannot start" is type-only.
- **Finding:** Through an `any` cast or plain JS, `start()` resolves. `deps.db` is `undefined`. A typo'd deps key also starts. `run(mod as any, …)` started `serve` and then waited for a stop that never came, so my script hung. The README's "cannot start" and "`start()` reports it" read as runtime guarantees.
- **Evidence:** `rt.ts` output: `start-needs OK`, `needs-start deps.db = undefined`, `typo-key OK`. The `run` call hung until killed.
- **Fix:** Say "type error only" in the README, or add a runtime needs check. The check could cost a registry-time list of read keys, which needs a proxy or a declared list, so I did not measure it.

### DX-5, Nit

- **Scope:** README Terms.
- **Finding:** "Serve", "Host", "Shared module" and "Own" are the vocabulary a newcomer must absorb before reading the first code example past Hello.
- **Evidence:** 13 Terms before the first non-trivial example.
- **Fix:** Reorder: Hello, Elysia recipe, then the glossary.

### DX-6, Nit

- **Scope:** `elysia` not resolvable from outside the repo.
- **Finding:** This is a limit of my scratch dir, not the library. Elysia wiring was tested with a stub controller, so the `ContainerOf<typeof app>` + `({ userRepo }: C) => …` pattern is checked, but not against a real `Elysia`.
- **Evidence:** `TS2307: Cannot find module 'elysia'` on the first run.
- **Fix:** None. The `ContainerOf` handler pattern type-checked.

## Top 3 improvements

1. DX-1: make `run`/`runMain` errors for a registry with needs lead with the sentence, like `start()`.
2. DX-4: state in the README that needs are enforced by types only, or add a runtime check so casts and plain JS fail fast.
3. DX-2/DX-3: add a short note on stubs and overrides: annotate return types on throwing stubs, and say which fake fields are required.

## Keep

- The sentence-style type errors, 5 of 6 clear on the first line.
- `own(x)` in a factory with `await db.migrate(signal)`. It is exactly my "fails after opening" case, and I saw no confusion.
- The `override` position and public-shape rule. It worked first time for `query`/`migrate`.
- Cast misuse as `TypeError` and build failures as `ContainerError buildFailed "key": message`.
- The inferred-needs model. `include` after a shared module, with a host-less module, just worked.

Skipped or not checked: real Elysia (not resolvable from `/tmp`); the Deno and Node runtimes; real `runMain` signal handling (my `app.ts` was killed by `timeout`). The HX minutes are a guess. The disk was full mid-task, and I retried the failed writes.
[async-result] cd /tmp/di-review8-DxConsumer sed -i 's/^import { Elysia._$//; s/^const ctrl._$/const ctrl = ({ userRepo }: C) => ({ ...
assistant: That background job was the first, failed attempt. The `app.ts` run hung because `runMain` waits for a stop signal, and the disk-full `sed` errors came from the same attempt. The retry above went through and produced the results in my report, so nothing in the report changes.

The first three items below are the ones to act on. I made no repo changes.

1. DX-1: `run`/`runMain` with a registry that still has needs puts the fix sentence on the 5th line of the tsc error. It should lead the message, as it does for `start()`.
2. DX-4: "a registry with needs cannot start" holds only in the types. Through an `any` cast, `start()` resolves with `deps.db` undefined, and `run` then hangs waiting for a stop that never comes.
3. DX-2/DX-3: tell users to annotate return types on throwing stubs, and say which fields a fake must supply.

I have not checked real Elysia, Deno, Node, or real signal handling in `runMain`. The friction-minutes figure is a guess.
