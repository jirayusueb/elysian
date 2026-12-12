## Scorecard

| Metric            | Score 0-10       | Measured value / evidence                                                                                                                                                                                         | What would make it 10                                                 |
| ----------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| DX-hello          | 9                | The Hello snippet is 8 lines and needs no concept beyond `Registry`, `value`, `class` and `start`.                                                                                                                | Say in one line that `await using` disposes the container.            |
| DX-concepts       | 6                | 13 concepts before the app below ran: Registry, key, deps object, Container, Provider, Needs, Module/Host, `include`, `own`/`defer`, `override`, `run`/`runMain`, the `(stop) => registry` source, `ContainerOf`. | Cut the number of names a first app needs (see DX-1, DX-2).           |
| DX-errors         | 6/6 name the fix | Quoted below.                                                                                                                                                                                                     | Fix the unclear wording of two of them (see DX-4).                    |
| DX-runtime-errors | 8                | See below.                                                                                                                                                                                                        | A `ContainerError` that prints without a raw stack dump.              |
| DX-testing        | 8                | `override("db", fake)` and `await using` worked first try.                                                                                                                                                        | Make the fake shape rule visible before the first failure (see DX-3). |
| HX (guess)        | about 25 min     | See the breakdown below.                                                                                                                                                                                          |                                                                       |

**DX-concepts: where I was unsure**

- Why `include(shared)` must come before `include(users)`. It is stated, but only in the middle of "Feature modules".
- Whether the `logger` key in `orders` is a need. Only the annotated factory declares it.
- Which "stop" form to use. The `(stop) => registry` source and `.value("stop", stop)` are in "Running a process", but a first reader sees a function passed where a registry went in the Hello and Quickstart snippets.
- The `ContainerOf<typeof fn>` form in the Elysia recipe.
- `own` versus `defer` versus returning a disposable. The table helps, but the factory context is labelled "Advanced" while the End to end example needs it.

**DX-errors: all 6 type errors compiled with `tsc`; the first line of each**

1. Duplicate key: `Argument of type '"db"' is not assignable to parameter of type '"db is already provided: prefix it, or override() it in tests"'` (m.ts 8:32). It names the fix.
2. Wrong order: `... parameter of type '"db is already a need (read or declared): provide it before its first reader, or leave it to the host"'` (10:60). It names the fix.
3. Host missing a module's need: `Property '"db is read but never provided: provide it before its first reader, or include() this module in a host that provides it"' is missing in type 'Registry<{ db: Db; }, { readonly repo: Repo; }>' but required in type 'UnmetNeeds<{ db: Db; }>'` (12:19). It names the fix. The `UnmetNeeds` noise is documented.
4. Override unknown key: `... parameter of type '"dbb was never provided: check the spelling"'` (16:35). It names the fix.
5. Override wrong type: `Type 'number' is not assignable to type '() => string'` (18:43). It does not say which key or member. The squiggle sits on the property, so it is tolerable.
6. Start a registry that still has needs: `Property '"db is read but never provided: ..."' is missing ... 'UnmetNeeds<{ db: Db; }>'` (20:19). `run(repoMod, ...)` gives `Argument of type 'Registry<...>' is not assignable to parameter of type '"db is read but never provided: ..."'` (21:24). Both name the fix.

I also hit a seventh error by accident. A plain `.value("db", { query })` before `include`, where `Db` has a `#private` field, gives `Argument of type 'Registry<...>' is not assignable to parameter of type '"db has the wrong type for this module: provide the type it reads"'` (14:77).

**DX-runtime-errors**

- A migrate failure after the db opened gives `ContainerError: buildFailed "db": migrate failed` with `key`, `code` and `disposeErrors`. `db closed` printed before the throw, so `own` rolled back correctly. This is good.
- With `runMain`, a failed start exited 1. But `onError` defaults to `console.error`, so Bun printed the error body and the cause's stack twice (first the `ContainerError`, then the raw `error: migrate failed` with its stack). That is noisy for a new user.
- A provider that ends the run on a fatal error worked: `onError: Error: broker lost`, resolved `1`.
- With `runMain` and a self-sent SIGTERM at 300 ms: output was `serve`, the handler output, `server stop`, `db closed`, exit 0. The order was correct.

**DX-testing**

- Quick and clean. `app.override("db", fake).start()` plus `await using` passed in 14 ms.
- My fake had `migrate: async () => {}`. The first draft failed with `Promise<never>`, because my real `Db.migrate` was a throw-only arrow and inferred `never`. That is my probe's artifact, not the library's.
- The `#private` caveat is documented, but I hit it before the README taught the workaround.
- The test file name must match `*.test.ts`; that is a `bun` rule, not the library's.

**HX (guess)**

- About 8 min for the README and the concept list.
- About 10 min to wire the `(stop) => registry` form and `ContainerOf`.
- About 4 min decoding the `UnmetNeeds` sentence.
- About 3 min on `own` versus `defer`.

## Findings

### DX-1, Major

Scope: README structure.
Finding: The first realistic app needs `own`, `include`, the `(stop)` source and `ContainerOf`. These are documented under "Advanced" and in the middle of the page, but the "End to end" example uses all of them.
Evidence: my app used `own`, `include`, `(stop) => registry`, `ContainerOf` and `override` in 35 lines.
Fix: Reorder the README so "End to end" comes right after Quickstart, and move "Terms" below it.

### DX-2, Major

Scope: `runMain` source parameter.
Finding: The source is a union (registry, `Startable`, or `(stop) => startable`). A first-time reader cannot tell from the editor which form to pick, and the README says a function source works "because `runMain` calls it with `stop`". It also means passing a zero-argument function is accepted silently.
Evidence: README "Recipe: Elysia" passes `createRegistry`, and "Running a process" passes `(stop) => ...`.
Fix: `[BREAKING]` Give `stop` a different home, for example `serve(container, { signal, stop })`, and make the source a plain registry. A provider that must end the run would then call a `stop` it gets from the container. Migration: replace `(stop) => reg.value("stop", stop)` with a `stop` argument in `serve`.

### DX-3, Nit

Scope: README, "Tests".
Finding: The rule that a `.value` fake with a `#private` class fails (the "wrong type for this module" error) comes after the first example that would trigger it.
Evidence: I hit it in m3b before reading the caveat.
Fix: Put the caveat first, or make the example use an interface.

### DX-4, Nit

Scope: error messages.
Finding: Two messages leave the fix unclear. `db has the wrong type for this module: provide the type it reads` does not say which type is expected. `Type 'number' is not assignable to type '() => string'` does not say which key or member.
Evidence: m.ts lines 14 and 18 above.
Fix: Name the expected type in the first, for example `db has the wrong type for this module: expected { query(): string }`. Leave the second to the editor.

### DX-5, Nit

Scope: `runMain` default `onError`.
Finding: A failed start prints the `ContainerError` and then the cause's stack, so an operator sees the same failure twice.
Evidence: the FAIL run above.
Fix: Print `error.message` and `error.cause` once in the default `onError`, or document that `console.error` of a `ContainerError` shows the cause too.

## Top 3 improvements

1. Reorder the README so Quickstart is followed by one realistic example, and move Terms after it (DX-1).
2. `[BREAKING]` Take `stop` out of the source union and into `serve`'s arguments (DX-2).
3. Name the expected type in the wrong-type message (DX-4).

## Keep

- Error text that names the fix in plain words, in the first line (5 of 6 are clear on their own).
- `own` rolling back a failed start, with `db closed` printed before the throw.
- `override(key, fake)` plus `await using` as the whole testing story.
- `run` resolving `0 | 1` and never touching `process`; `runMain` as the thin process wrapper.
- The type-check was clean for the whole app, so editor types worked as the README promised.

Not checked: real Elysia `listen` and `stop` (the package does not resolve from `/tmp`, so I used a plain handler), Node and Deno behaviour, the 6 type-cost shapes (not part of this persona's work), and a second signal during stop.
