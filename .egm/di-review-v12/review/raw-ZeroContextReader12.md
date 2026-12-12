## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                               | What would make it 10                                                                                                                                           |
| ------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CL-paraphrase       | 8          | Every section except one can be paraphrased from the README alone. The "raw key" decoration sentence in Publishing a module (README:186, repeated at :581) does not connect to the rest. See CL-1.                                                                                                                                                                                                                                                      | Replace the sentence with a snippet that runs (the split-module shape in CL-1, which I checked).                                                                |
| CL-questions        | 9 (5/5)    | I answered all 5 from the docs, then wrote each answer as code. tsc gave 0 errors and bun printed: Q1 `same db: true`, Q2 `["fake"]`, Q3 `ContainerError buildFailed "cache": redis down` with the owned db disposed, Q4 shared module plus 2 feature modules compiles, Q5 `0 ["serve","cleanup","db disposed"]`. The cost: Q3 needs 3 sections (Ownership, factory context, Errors) and Q5 needs 3 more (Running a process, `runMain`, options table). | Add a 5-line "Common tasks" index that links each of these questions to its section.                                                                            |
| CL-undefined-terms  | 8          | 1 strict: **raw key** (the concept is never explained). 1 borderline: **port** ("typed as a port" at README:126, `DbPort` at :300). 1 missing prerequisite: the **minimum TypeScript version** is never stated, yet Limits cites "tsc 7" (README:579). All 13 terms in the Terms list are defined, and `Startable`, "public shape", "options bag" and "forced exit" are defined inline.                                                                 | Define the raw-key pattern with code, add one clause for "port", and state the minimum TS version in Install.                                                   |
| CL-readme-structure | 6          | 590 lines, 4868 words, 15 `ts` blocks, 24 headings. 10 lines are longer than 400 chars; line 546 alone is 1251 chars and lists 6 TypeError messages in one paragraph. 3 "Advanced" subsections sit between beginner sections. End to end puts test code and `runMain` in one block. `stop()` is used (step 3, :319) before it is defined (:328). A Contents bar exists, and Hello, Quickstart, Terms is a good opening.                                 | Turn the long paragraphs into tables or lists, gather the Advanced parts at the end of each section or in one Advanced chapter, and split the End to end block. |

## Paraphrase

### What this proposes

`@elysian/di` is a type-checked DI container with no decorators and no codegen. You build an immutable `Registry` one step at a time. `value` adds a borrowed value, `class` adds `new Cls(deps)`, `factory` adds an awaited function result, and `include` merges another registry (a module). Keys that providers read but nobody provided become type-level "needs". A registry with needs cannot `start()`, and the type error names each missing key. `start()` builds keys in order into a frozen object with a null prototype. If a build fails, everything built so far is disposed, newest first, and the promise rejects with a coded `ContainerError`. Tests swap keys with `override`. `@elysian/di/main` adds `run`/`runMain`, which handle start, serve, waiting for a stop, cleanup, dispose and exit code.

### How the existing system works, per this document

Plain hand-wiring with `AsyncDisposableStack` is presented as the baseline. Alternatives such as iti, typed-inject and awilix offer lazy, transient and scoped lifetimes, which this library leaves out. Disposal uses TC39 explicit resource management (`Symbol.asyncDispose`, `await using`). Each provider gets a shallow copy of the keys built before it, so it cannot see later keys. The container disposes only what it built (`class`, `factory`, `own`, `defer`), never `value` or `override`.

## Findings

### CL-1, Major

- **Scope**: Publishing a module, README:186. Limits, README:581.
- **Finding**: The README says "a module that wants to be wrapped also provides the raw key (`stripeClientRaw`), and the host reads that instead". A reader cannot build this. If the module's own consumers read `stripeClientRaw`, a host wrapper changes nothing inside the module. If they read `stripeClient` as a need, the host cannot provide it before `include()`, because the raw key only exists inside the module.
- **Evidence**: Probe `raw.ts`. Shape A (module reads raw, host wraps after include) compiles, but the wrapper never reaches `stripeCharge`. Shape B (module needs `stripeClient`) fails with `TS2345 "stripeClient is already a need ... provide it before its first reader"` and `TS2741 "stripeClient is read but never provided"`. Probe `split.ts` compiles with 0 errors and prints `10` (the wrapped charge). Its shape is `include(stripeClientModule).factory("stripeClient", ({ stripeClientRaw }) => wrap(stripeClientRaw)).include(stripeChargeModule)`.
- **Fix**: Replace the sentence with that split-module snippet: "A module that wants to be wrapped ships two modules. The first provides `stripeClientRaw`. The second needs `stripeClient`. The host wraps between the two includes."

### CL-2, Major

- **Scope**: Install, README:17. Limits, README:579.
- **Finding**: There is no minimum TypeScript version. The library depends on type-level checks (`in out` variance at container.ts:61, `await using`, error sentences shown in the type), and Limits cites "tsc 7". A reader on TS 5.x cannot tell whether needs checking works for them.
- **Evidence**: A grep for `typescript|version` in README.md finds no version line. The local tsc is `Version 7.0.2`. That TS 5.x fails is a `guess`; I did not test it.
- **Fix**: Add to Install: "Needs TypeScript >= X with `lib: esnext`". Move the `lib` sentence from README:5 next to it.

### CL-3, Nit

- **Scope**: Publishing a module, last line before Tests (around README:226).
- **Finding**: "a key clash with the host shows only at the host's `start()`" is wrong for a duplicate key. The error appears on the `include()` line.
- **Evidence**: Probe `clash.ts`. `new Registry().value("logger", 2).include(mod)` gives `clash.ts(4,56): TS2345 ... "logger is already provided: include a shared module once, or prefix the key"`, on the include line, not at start.
- **Fix**: "A key clash with the host shows only once a host includes the module."

### CL-4, Nit

- **Scope**: End to end, README:411-463.
- **Finding**: One block holds the test (`await using test = ...`) and then `runMain`. `runMain` calls `process.exit`, so the top-level `await using test` never reaches scope exit and the test container is never disposed. A reader who copies the block gets a leak and an unclear message about where tests belong.
- **Evidence**: main.ts:224 `return process.exit(await run(source, serve, options));`
- **Fix**: Split into `app.ts` (exports `app`), `app.test.ts` (override and start) and `main.ts` (`runMain`).

### CL-5, Nit

- **Scope**: Running a process, README:313-330.
- **Finding**: Step 3 uses `stop()` before line 328 says where `stop` comes from. The sentence "Its name is ordinary: provide it under any key you like" is hard to parse. The `source` in step 1 is likewise defined only in the Advanced subsection.
- **Evidence**: README:319 is the first use. README:328 is the definition. README:341 defines `source`.
- **Fix**: Open the section with one sentence: "`source` is a registry, or `(stop) => registry` when a provider must end the run. To let providers call `stop`, provide it as a key: `.value("stop", stop)`."

### CL-6, Nit

- **Scope**: Recipe: Elysia, README:494-503. JSDoc of `ContainerOf`, container.ts:38.
- **Finding**: The recipe passes `createRegistry` (a function) to `runMain`, while Quickstart passes a registry. Nothing says why. It works only because a zero-arg function matches the `(stop) => startable` form. The `ContainerOf` JSDoc names `createRegistry`, but that name only exists in the README.
- **Evidence**: README:500 is `await runMain(createRegistry, ...)`. RunSource is defined at main.ts:11-12.
- **Fix**: Add one clause: "a function that builds the registry works too: `runMain` calls it with `stop`". In the JSDoc, write "or `typeof` a function returning a registry".

### CL-7, Nit

- **Scope**: Intro, README:3.
- **Finding**: "a frozen object ... which disposes the values newest first" clashes with Ownership, which says the container never disposes a `value`. "values" here reads as `.value` entries.
- **Evidence**: README:3 vs README:97 ("never a `value` or an `override`").
- **Fix**: "...which disposes what it built, newest first".

### CL-8, Nit

- **Scope**: Ownership table, README:99-104.
- **Finding**: The table tells the reader to use `defer(fn)` and `own(x)` before the next subsection says they are the factory's second argument.
- **Evidence**: README:102-103, then README:110.
- **Fix**: In the table, write `context.defer(fn)` and `context.own(x)`, or add "(the factory's second argument)".

### CL-9, Nit

- **Scope**: Errors, README:546. Type errors, README:510.
- **Finding**: A 1251-char paragraph lists 6 TypeError messages inline, and a 765-char bullet holds 2 quoted compiler errors. A reader looking for one message cannot scan either.
- **Evidence**: `awk 'length>400'` finds 10 lines; the longest are 546:1251 and 510:765.
- **Fix**: Put the TypeErrors in a table (message | cause), matching the `code` table just below them.

### CL-10, Nit

- **Scope**: Choosing a module at runtime, README:126. Tests, README:296-300.
- **Finding**: "typed as a port" and `DbPort` rely on ports-and-adapters vocabulary.
- **Evidence**: The word is not in the Terms list.
- **Fix**: Write "typed as an interface (a port)" at its first use.

### CL-11, Nit

- **Scope**: Structure.
- **Finding**: The 3 "Advanced" subsections (factory context, declared needs, custom sources) sit between beginner sections. Factory context comes before Feature modules and Tests, which a newcomer needs sooner.
- **Evidence**: The headings are at README:108, :174 and :339.
- **Fix**: Move each Advanced block to the end of its parent section, or into one "Advanced" chapter before Type errors.

No `[BREAKING]` change is proposed. The comprehension gaps are all fixable in the docs. The API names (`value`, `class`, `factory`, `include`, `override`, `start`, `run`, `runMain`) were understood correctly at first read.

## Top 3 improvements

1. Replace the raw-key decoration sentence with the split-module snippet, which I verified (CL-1).
2. State the minimum TypeScript version in Install (CL-2).
3. Split End to end into app, test and main blocks, and define `source` and `stop` at the top of Running a process (CL-4, CL-5).

## Keep

- The Hello, Quickstart, Terms opening, and the Terms list itself. All 13 terms are defined before the sections that use them.
- Type errors that say how to fix themselves ("provide it before its first reader, or include() this module..."), and the README section that quotes them.
- The Ownership table (you have, use, disposed by) and the Errors `code` table (when, key, fix).
- The `run` outcome to exit code table.
- The "When to use" section, which names the plain-JS alternative and competitors honestly.
- The public JSDoc on `FactoryContext`, `Registry.factory` and `start`, which matches runtime behavior (checked by Q3/Q5 probes).

I did not check the Elysia recipe against a real `elysia` install (it is not at the repo root), the Deno and Node smoke runs, TS 5.x compatibility, the `diagnostics.ts` internals, or the `dist` d.ts output. The scratch dir `/tmp/di-review12-ZeroContextReader12` is deleted.
