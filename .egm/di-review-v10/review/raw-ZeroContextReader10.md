## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                       | What would make it 10                                                                                 |
| ------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| CL-paraphrase       | 9          | I could paraphrase every section without guessing. All 12 README `ts` blocks type-check against `src` (block 10 is meant to continue block 9). The examples I ran printed what their comments claim: `hello world`, `1`, `0`, `["fake"]`.                                                                                                                       | Move the rules out of the Terms list (CL-3).                                                          |
| CL-questions        | 9 (5/5)    | All five questions can be answered from the docs. Q5 has a silent trap (CL-2) and Q3 leaves one behaviour undocumented (CL-4).                                                                                                                                                                                                                                  | Spell out the shutdown fate of a borrowed disposable that `serve` returns.                            |
| CL-undefined-terms  | 8 (2)      | 1. union module / `include(a \| b)` / "either branch" (only in Type errors). 2. "need-adding factories" (Limits). Every other project term (Registry, Container, Key, Provider, Deps object, Needs, Module, Feature/Shared module, Host, Override, Own/borrowed, Serve, Startable, RunSource, public shape, exit code, stop, cleanup) is defined in the README. | Define both terms or remove them.                                                                     |
| CL-readme-structure | 7          | 435 lines, 16 sections, no table of contents. `run`, `stop`, `onError` and exit codes are used in "Feature modules" and "Tests" before "Running a process" introduces them. The Errors example cannot fail.                                                                                                                                                     | Add a table of contents, remove the forward references and give the Errors section a failing example. |

## Paraphrase

### What this proposes

`@elysian/di` is a dependency-injection library. You chain `value`, `class` and `factory` calls on an immutable `Registry`; each call adds one string key. `start()` builds the keys in order, once each, and resolves a frozen container that has one read-only property per key. Disposing the container disposes what it built (classes and factories) in reverse order. It never disposes what it was handed (`value`, `override`). A factory gets `{ signal, defer, own }` for async setup and cleanup that is safe if a later step fails. Registries compose: a module is a registry whose missing keys ("needs") a host must provide first, and `tsc` reports unmet or misordered needs as sentence-style type errors. `@elysian/di/main` adds `run` and `runMain`: start, call `serve`, wait for a stop, run serve's cleanup, dispose, and return exit code 0 or 1.

### How the existing system works, per this document

A class or factory reads keys through one deps object, whose property names are the keys. Each provider gets its own copy of the keys built before it, so it cannot see later keys. Any read key that is not provided yet becomes a need. If any step of a start fails, everything built so far is rolled back and the start rejects with a single `ContainerError` (`buildFailed` / `aborted` / `disposeFailed`); failures during rollback go in `disposeErrors`. `run` treats a stop by signal or `stop()` as exit 0. It returns 1 for `stop(error)`, any failure, or when `stopTimeout` runs out. `runMain` connects `run` to OS signals and to `process.exit`.

## Findings

### CL-1, Major

- **Scope**: "Feature modules" (the `queueModule` / `run((stop) => ...)` block), "Tests" ("To test a process"), and "Ownership" (which points to "End to end").
- **Finding**: Read top to bottom, the first `run` a reader meets sits inside "Feature modules". It uses the `(stop) => registry` form, `onError: () => {}` and `console.log(await exit); // 1`. Exit codes, `stop`, `serve` and `onError` are only explained about 130 lines later in "Running a process", so a new reader cannot connect that block to anything. "Tests" has the same problem with `run({ signal })`.
- **Evidence**: README order is Feature modules → Tests → Running a process. The Terms entry for "Serve" mentions `run` but does not explain it.
- **Fix**: Move "A module that must end the run declares `stop`" and "To test a process" into "Running a process", after the exit-code table. Leave a one-line forward link in Feature modules.

### CL-2, Major

- **Scope**: "Running a process", step 4; `ServeCleanup` JSDoc. This is a Q5 (shut down cleanly) trap.
- **Finding**: If `serve` returns a disposable that is a `.value` key, nothing ever closes it. `run` skips it because it is a container key, and the container skips it because it is borrowed. Exit is 0 and nothing is reported. The README covers this in one subordinate clause ("a `.value` key belongs to whoever made it"). It never says the consequence: your server stays open and you must close it yourself.
- **Evidence**: I ran `run(new Registry().value("server", s), ({server}) => server.listen(), {signal})`, then aborted. Result: `exit 0`, `closed: 0`. The code is `main.ts:69-73` (`containerKey` check).
- **Fix**: Add a sentence: "A disposable you passed with `.value` and return from `serve` is not closed by `run` or by the container. Return `() => server.close()` instead, or provide it with `class`/`factory`." Alternatively, [BREAKING] dispose a returned `.value` key, because returning it is an explicit hand-over.

### CL-3, Nit

- **Scope**: "Terms": Needs, Feature module, Shared module, Deps object.
- **Finding**: Several glossary entries contain rules rather than definitions. "Needs" includes the intersection rule ("after a reader of `Pick<Db,"query">`, a reader of `Db` is not an error…"). "Shared module" says "the host includes it once, before the features". "Deps object" describes how the copies are made. A reader meets 13 entries before seeing a single module example, and the needs-intersection rule cannot be understood at that point.
- **Fix**: Keep each entry to one sentence that says what the thing is. Move the rules to "Lifetime and key visibility" and "Feature modules".

### CL-4, Nit

- **Scope**: "Ownership" (`FactoryContext.signal … aborts only while start() runs`), `FactoryContext.signal` JSDoc. This affects Q3 (setup fails halfway).
- **Finding**: The docs only say that a `start({ signal })` abort fires the factory signal. They don't say that a _later_ key's failure also aborts the signals of earlier factories, with the `ContainerError` as `reason`. A reader cannot tell whether an earlier factory's leftover work gets stopped when a later factory throws.
- **Evidence**: Factory `a` stored its signal, then factory `db` threw. Afterwards `a.signal.aborted === true` and `reason instanceof ContainerError`. Code: `rollBack` → `startAbort.abort(failure)`.
- **Fix**: Change the text to: "aborts when start is stopped by its signal or fails at any key (reason: the `ContainerError`); never after start resolves."

### CL-5, Nit

- **Scope**: "Errors" code example.
- **Finding**: The example calls `await new Registry().start()`, which cannot fail, so the `catch` block never runs. The message format described next to it (`buildFailed "db": migrate`) is never shown by running code.
- **Evidence**: I ran the example: `start()` resolved and the catch did not run. With a factory that throws, the message is `buildFailed "db": migrate`, which matches the prose.
- **Fix**: Use `.factory("db", () => { throw new Error("migrate"); })` and show the printed line.

### CL-6, Nit

- **Scope**: "Type errors" bullets ("After `include(a | b)`…", "a key either branch provides").
- **Finding**: Including a _union_ of modules is only mentioned in an error bullet. A reader doesn't know it is allowed, why they would want it (for example `isTest ? memDb : pgDb`), or what its needs are (all members' needs combined). That is a real answer to Q2/Q4 that the docs hide. This is undefined term #1.
- **Fix**: Add two lines and an example to "Feature modules": "`include(cond ? a : b)` works; it needs what both need and provides what either provides."

### CL-7, Nit

- **Scope**: "Tests", end-to-end override.
- **Finding**: The docs say to type deps as `Pick<…>` "so fakes compile", but `override` checks against the _provided_ type. A real `Db` with 20 public members needs a 20-member fake, and the README doesn't say how to avoid that. Q2 is answered, but only by writing the full fake.
- **Fix**: Add one sentence: "To fake less, provide the key as an interface: `.factory("db", (): DbPort => new Db(...))`; `override` then needs only `DbPort`."

### CL-8, Nit

- **Scope**: "Feature modules", the rename recipe ("the object is already owned, so it is not disposed twice").
- **Finding**: The sentence is accurate when `primaryDb` comes from `class`/`factory`, but wrong for a `.value`: that object is borrowed, not owned, and the alias correctly never disposes it.
- **Evidence**: An owned `primaryDb` aliased as `db` was disposed once. A borrowed one was disposed 0 times.
- **Fix**: "The container already tracks that object, so the alias adds no second disposal, and a borrowed value stays borrowed."

### CL-9, Nit

- **Scope**: "Limits" ("200 steps of need-adding factories").
- **Finding**: "need-adding factory" is not defined anywhere (undefined term #2). A reader has to guess that it means an annotated factory whose deps add a new need.
- **Fix**: Write "200 annotated factories that each read a new need".

## Top 3 improvements

1. **CL-2**: one sentence in step 4 of "Running a process" about borrowed disposables returned from `serve`, which closes the silent leak on the shutdown path.
2. **CL-1**: move every `run`/`stop` example after "Running a process" and add a table of contents. The README then reads top to bottom without forward references.
3. **CL-6 and CL-7**: document union `include` and interface-typed keys as the two ways to swap a dependency with less effort. Together they turn Q2 from "write the full fake" into a short answer.

## Keep

- "When to use" names hand-written `AsyncDisposableStack` as the alternative and lists the competing libraries honestly.
- The Ownership table ("You have / Use / Disposed by").
- The exit-code table and the error-code table with "Fix" columns.
- Type error sentences that state the fix. All five I triggered (typo at `.start()`, a module included twice, an unannotated read, override typo, `run(module)`) matched the README text. For `run(module)`, the sentence is at the bottom of a six-line chain.
- Every README example compiles against the real `src`.

Not checked: tsc timing; the `runMain` blocks (they bind a port and exit the process); Deno behaviour. The scratch dir is deleted.
