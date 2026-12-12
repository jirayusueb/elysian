# ZeroContextReader8 (idle)

No final output yet: `agent://ZeroContextReader8` shows progress until the run publishes its output. Concise transcript: `history://ZeroContextReader8`.

## Latest assistant text

## Scorecard

| Metric              | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                       | What would make it 10                                                                            |
| ------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| CL-paraphrase       | 8          | I could paraphrase every section. One part of the mental model never connects: the README says "`start()` reports it" for a missing need, but that check exists only in the type checker. At runtime `start()` succeeds (CL-1).                                                                                                 | Say in one place that needs are checked by the types only.                                       |
| CL-questions        | 9 (4.5/5)  | The docs alone answer sharing a db across routes, swapping db in tests, setup failing halfway, and feature modules. Clean shutdown is half answered: the flagship End-to-end example exits 13 on Node and never disposes (CL-2).                                                                                                | Make the End-to-end example shut down cleanly on all 3 runtimes.                                 |
| CL-undefined-terms  | 7          | 5 terms: `MissingKeys` (an internal type shown in a documented error), `Provides` (type parameter never defined before Limits), "public shape" (used at l.111, defined at l.140), `stop()` (used in `run` step 3 before it is introduced), and the reason "options bag" is rejected. The 12-entry Terms list is otherwise good. | Define these or link them where they first appear.                                               |
| CL-readme-structure | 6          | 350 lines, 16 sections. Rollback and `ContainerError` are described in 3 places (Ownership, When start fails, Errors). The `TypeError` sentence appears twice. "Why not hand-wiring" is hidden inside the Lifetime section. The End-to-end example mixes test code and production code in one file.                             | One failure section, one comparison paragraph near the top, and separate test and main examples. |
| CL-examples         | 8          | All 7 README `ts` blocks type-check under tsc, including the Elysia one against elysia 2.0.0-rc.7. Blocks 1–4 run on Bun. Block 6 exits **13** on Node v26.5.0 and the owned `Db` is never disposed; on Bun and Deno it disposes on SIGTERM.                                                                                    | Fix block 6 (CL-2).                                                                              |

## Paraphrase

### What this proposes

You build an immutable, ordered `Registry` of named providers: ready values, classes built with one deps object, and sync or async factories. `start()` builds them in order into a frozen container that has one read-only property per key. Disposing the container disposes, newest first, only what it built (`class`, `factory`, `own`, `defer`). Values and overrides are borrowed, so it leaves them alone. Registries compose with `include()`. Keys a registry reads but does not provide ("needs") are inferred from constructor or annotated-factory parameter types, or declared with `new Registry<{…}>()`. The type checker refuses to start a registry that still has needs, and its errors are written as sentences. A separate entry, `@elysian/di/main`, adds `run`/`runMain`: start, serve, wait for a stop, run the cleanup, dispose, then resolve an exit code (`runMain` also handles OS signals and calls `process.exit`).

### How the existing system works, per this document

`start()` builds keys in registration order. Every provider gets the same deps object, holding the keys built so far, and there is one instance per key per `start()`. If a provider throws or the signal aborts, start rolls back: it disposes everything built so far, `own`/`defer` included, newest first, then rejects with `ContainerError` (`buildFailed`/`aborted`). Failures during disposal become `disposeFailed`, and further ones go into `disposeErrors`. Misuse the types cannot see (casts, plain JS) throws `TypeError`. `runMain` stops on `stopSignals`, an optional `stopTimeout` forces exit 1, and it exits with the code `run` resolves.

## Findings

### CL-1, Major

- **Scope:** "Lifetime and key visibility", l.~50 ("A key no earlier provider gives becomes a need, and `start()` reports it… it shows up at `start()`"); the Terms entry for Needs; `start()` JSDoc.
- **Finding:** A new reader takes "`start()` reports it" to mean a runtime report. In fact nothing at runtime checks needs: `start()` succeeds and the deps read is `undefined`. Bun runs TS without type-checking, so a Bun user who never runs `tsc` gets no report at all. The JSDoc on `start()` says nothing about this either.
- **Evidence:** `/tmp/di-review8-ZeroContextReader8/typo.ts` has a class reading `dbb`, with only `db` provided. `bun typo.ts` prints `started; repo.run():` and then throws on `undefined.q`. `tsc` gives TS2741 `"dbb is read but never provided…"`.
- **Fix:** Docs only: "The type checker rejects `.start()` on a registry with needs. At runtime every provider gets the deps object with whatever was built before it, so run `tsc` (Bun does not type-check)." Put the same sentence in the `start()` JSDoc.

### CL-2, Major

- **Scope:** "End to end" example; `runMain` contract "It waits for a stop even after `serve` resolves".
- **Finding:** On Node, a `serve` that holds no handle lets the event loop drain. Node then exits **13** ("unsettled top-level await"), without the cleanup or the dispose, so the documented "waits for a stop" holds only on Bun and Deno. The flagship example is that exact case, and it contradicts the README's own advice ("For a script that ends by itself, skip `run`"). It also puts `await using test = …` in the same file as `runMain`, which calls `process.exit`, so the test container is never disposed. A reader copies that shape.
- **Evidence:** Block 6, instrumented with a log in `Db[Symbol.asyncDispose]`. Node v26.5.0: `rc=13`, no "disposed". Bun: on SIGTERM prints `disposed db://app`, rc 0. Deno 2.9.8: prints `disposed db://app` on SIGTERM.
- **Fix:** (a) Docs: split the example into a test block (`await using` + `override`) and a main block whose `serve` holds a real server. (b) Library: `run` keeps a ref'd timer until the run stops, so "waits for a stop" holds on Node too (a few lines; not a breaking change).

### CL-3, Major

- **Scope:** "Lifetime and key visibility" first paragraph; Terms "Needs"; Type errors "read before it is provided".
- **Finding:** "A class sees only keys registered before it; the types enforce this" is followed by "a later read (after start) can also see keys registered after it". A class reading a key that is not yet provided is also not an error; it becomes a need. A reader has to put three separate rules together:
  - key provided earlier → fine;
  - key provided nowhere → it becomes a need;
  - key provided later in the same registry → type error "move it up" (verified in `order.ts`, TS2345).

  The runtime detail that the deps object "fills up" undercuts the rule just stated.

- **Evidence:** The three rules are at README l.~48, l.~39 and l.~104. `order.ts` reproduces the third case.
- **Fix:** One 3-row table in the Lifetime section. Move the "fills up" runtime detail to Limits.

### CL-4, Major (structure)

- **Scope:** Ownership ("Start is all-or-nothing…"), "When start fails", "Errors"; the `TypeError` sentence at l.~113 and in Errors.
- **Finding:** For "setup fails halfway", the reader has to read 3 sections that overlap and phrase things differently. The `disposeErrors` rule ("keeps the first failure's code… with a single failure you get that error unchanged") is stated differently in each. In the rollback case the "first failure" is the build failure, not a dispose failure, and the reader has to infer that.
- **Evidence:** `ContainerError` fields are described in "When start fails" and again in "Errors". `rollBack()` in `container.ts` wraps on ≥1 dispose error, while `disposeOnce` wraps on ≥2. The README describes both as "more than one".
- **Fix:** Merge "When start fails" into "Errors". Give it two explicit cases: start failure plus N dispose errors, and dispose with N failures. Ownership keeps only a link.

### CL-5, Nit

- **Scope:** Type errors l.111 ("public shape"); `run` step 3 ("something calls `stop()`").
- **Finding:** Two forward references with no link. "Public shape" is defined 30 lines later, and who calls `stop` is explained only 3 paragraphs later (the `(stop) => startable` source).
- **Fix:** Link to the `#tests` anchor. In step 3, write "a provider calls `stop()` (see `source` below)".

### CL-6, Nit

- **Scope:** First Type errors bullet; API row `Container<Provides>`.
- **Finding:** The documented error shows `Registry<{ db: Db; }, { readonly repo: Repo; }>` and `MissingKeys<…>`. The README never says the type parameters are `<Needs, Provides>` before Limits, and `MissingKeys` is never explained.
- **Fix:** One line: "`Registry<Needs, Provides>`: the first parameter is what it reads from a host, the second is what it gives. Ignore `MissingKeys`; read the quoted sentence."

### CL-7, Nit

- **Scope:** Type errors: "`repo is optional and not provided…`: a class with an options bag."
- **Finding:** The rule looks arbitrary. Its reason (a class whose argument is an options bag would receive the whole deps object as its options) is only in a `src` comment.
- **Fix:** Add that reason as a clause in the bullet.

### CL-8, Nit

- **Scope:** Tests, l.~118: `new CreateTodo({ todos: fakeTodos })`.
- **Finding:** `CreateTodo` is not defined at that point. Where it is defined (the Elysia recipe), it takes `{ db }`, not `{ todos }`.
- **Fix:** Use the `Todos` class from the block right below it.

### CL-9, Nit

- **Scope:** Running a process: "use it in tests".
- **Finding:** Without `options.signal`, a test that calls `run` hangs once `serve` resolves. The README states the waiting rule but shows no test.
- **Fix:** Add a 4-line test example: `const ac = new AbortController(); const code = run(reg, serve, { signal: ac.signal }); ac.abort(); expect(await code).toBe(0)`.

### CL-10, Nit

- **Scope:** JSDoc in `errors.ts`, `main.ts`, `container.ts`.
- **Finding:** Hover gaps: `ContainerErrorCode` has no meaning per code, `ContainerError.code` and `.key` have no doc, and `RunMainOptions.onError` has no doc (`RunOptions.onError` does). The Registry constructor's "`@internal` Use `new Registry()`" reads as self-contradictory: it means "do not pass the argument".
- **Fix:** One-line docs on each, and "@internal: call with no argument".

### CL-11, Nit

- **Scope:** "Why not plain hand-wiring with `AsyncDisposableStack`?" inside "Lifetime and key visibility".
- **Finding:** The question a reader asks when deciding whether to adopt the library is hidden under a lifetime heading. The scope and lifetime limits that matter for that decision are at the very bottom (Limits).
- **Fix:** Move it to a short "When to use / limits" section after Hello.

## Top 3 improvements

1. Make `runMain`/`run` keep Node alive until a stop, and split the End-to-end example into a test block and a main block (CL-2). Today the README's main example does not shut down cleanly on one of the three runtimes it supports.
2. State that needs are checked by the type checker only, and that Bun does not type-check (CL-1).
3. Put the key-visibility model in one 3-case table, and keep failure handling in one section (CL-3, CL-4).

## Keep

- The Terms glossary: 12 entries that cover nearly every project-specific word.
- The Ownership table organized as "You have / Use / Disposed by".
- The Type errors list showing each real message next to its fix.
- The exit-code table for `run`, and the options table that says which function takes each option.
- All 7 code blocks type-check as written.

I did not compile every listed type-error message or check the "0.6 s / 200 keys" claim. The Deno wrapper returned rc 143 even though disposal printed, so I did not investigate it further. Risk to know: `/` has about 122 MB free (100% full, not caused by me). Tests and builds that write files may fail.
