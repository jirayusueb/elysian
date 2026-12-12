## Scorecard

| Metric            | Score                   | Measured value / evidence                                                                                                                                                                                                                                                                   | What would make it 10                                                                                                                                |
| ----------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| DX-hello          | 8                       | The Hello snippet runs unchanged. My realistic app (value, async `Db`, repo class, two modules, override, `run`) ran first try (`["fake"]`, `exit 0`). The first-time cost was 9 concepts on 590 lines.                                                                                     | Quickstart and Hello each state in one line that `.class` reads deps by property name. Add a `.start()` and `await using` note to the first snippet. |
| DX-concepts       | 6                       | Concepts before a working app: Registry (immutable), value/class/factory, deps object, key, needs, module/include, host, container, own/defer, override, serve/run/runMain. That is 13, plus `stop`, declare, alias and `ContainerOf` for non-trivial cases. The Terms list has 13 entries. | Move Own, Declare, Serve and Run out of Terms into the sections that use them.                                                                       |
| DX-errors         | 8 (7 of 9 name the fix) | Quoted below.                                                                                                                                                                                                                                                                               | Two errors that name no fix: the `override` wrong-type error, and the "wrong type" error when the host's key is not the module's type.               |
| DX-runtime-errors | 8                       | `buildFailed "db": migrate failed` with `instanceof ContainerError` true. Rollback printed `db closed` before the error reached my catch.                                                                                                                                                   | Print the failing provider's kind. Unrelated, and unverified: whether `onError` default output shows `cause`.                                        |
| DX-testing        | 9                       | `.override("db", fake).start()` worked. The fake needed all 4 public members, and `[Symbol.asyncDispose]` was not required. Unit tests need no container.                                                                                                                                   | A fake-with-missing-member error that names the missing member.                                                                                      |
| HX                | about 20 min (guess)    | About 5 min to Hello, 5 min on the Terms and Lifetime table, 10 min on the 590 lines to find the testing and runMain parts.                                                                                                                                                                 | A short "which section do I need" map near the top.                                                                                                  |

### DX-errors: first line of each mistake

All were produced by `tsc`, and all place the sentence in the argument type, which makes it easy to spot.

| #   | Mistake                                               | First line                                                                                                                                                                                                                         | Names the fix                                                                                                   |
| --- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1   | duplicate key                                         | `Argument of type '"x"' is not assignable to parameter of type '"x is already provided: prefix it, or override() it in tests"'`                                                                                                    | yes                                                                                                             |
| 2   | wrong order (provider after a reader of the same key) | `'"db is already a need (read or declared): provide it before its first reader, or leave it to the host"'`                                                                                                                         | yes                                                                                                             |
| 3   | host missing a need, then `.start()`                  | `Property '"db is read but never provided: provide it before its first reader, or include() this module in a host that provides it"' is missing in type 'Registry<{ db: Db; }, …>' but required in type 'UnmetNeeds<{ db: Db; }>'` | yes (cryptic wrapper, the README warns about it)                                                                |
| 4   | override unknown key                                  | `'"dbb was never provided"'`                                                                                                                                                                                                       | partly: it says "never provided" but not "check the spelling". The README adds the hint, the compiler does not. |
| 5   | override wrong type                                   | `Type 'number' is not assignable to type '() => number'`                                                                                                                                                                           | no: it points at `q` but does not say "override must match the public shape of the key"                         |
| 6   | `run` on a registry with needs                        | `Argument of type 'Registry<{ db: Db; }, …>' is not assignable to parameter of type '"db is read but never provided: provide it before its first reader, or include() this module in a host that provides it"'`                    | yes                                                                                                             |
| 7   | include the same module twice                         | `'"repo is already provided: include a shared module once, or prefix the key"'`                                                                                                                                                    | yes                                                                                                             |
| 8   | host provides a different type than the module needs  | `'"db has the wrong type for this module"'`                                                                                                                                                                                        | no (names the problem only)                                                                                     |
| 9   | typo in a deps property of an unannotated factory     | `Property 'dbb' does not exist on type 'Readonly<{ readonly db: Db; }>'`                                                                                                                                                           | not applicable (normal tsc)                                                                                     |

Of the 6 requested mistakes, 4 name the fix (1, 2, 3, 6). Mistakes 4 and 5 do not name the fix outright. Overall, 7 of 9 name the fix.

## Findings

### DX-1, Major

**Scope:** `override` error text (m4, m5).
**Finding:** The two test-only errors are the weakest. `"dbb was never provided"` is correct but has no "check the spelling" hint. The wrong-type error is plain `'number' is not assignable to '() => number'`, with no key in the message.
**Evidence:** probes m4 and m5. The README documents both hints only in the Type errors section (`"nope" is not assignable to "nope was never provided"`, "check the spelling").
**Fix:** Change the message to `"dbb was never provided: check the spelling"`. Wrong type: [BREAKING, text only] map the override argument to `{ [K in keyof Fake]: ... }` so the failing member is named, or keep it as is and say so in the README.

### DX-2, Major

**Scope:** "wrong type" error (m10).
**Finding:** `"db has the wrong type for this module"` does not say what the module expected or which side to change. A newcomer cannot tell whether to fix the host's value or the module's annotation.
**Evidence:** m10 probe. The README line "the host provides `db` with another type" is the only hint, and it sits in the Type errors section.
**Fix:** Append: `db has the wrong type for this module: give the host's db the type the module reads`.

### DX-3, Nit

**Scope:** README order and size.
**Finding:** I needed `own` and the `Db` fail-after-open pattern in the middle of Ownership, and the `runMain` timeout test pattern (`process.kill(process.pid, "SIGTERM")`) is not shown. The README shows only `run` with an `AbortController`.
**Evidence:** I wrote the `runMain` test myself, and it exited 0 as expected. 590 lines, 9 concepts before a realistic app.
**Fix:** Add a three-line "Where to read for your task" list (app, test, publish a module) under Install.

### DX-4, Nit

**Scope:** default `onError` and rollback output.
**Finding:** On a failed start, the rollback log `db closed` printed before my `catch` saw the error. This is correct, but the ordering is not documented as visible in logs.
**Evidence:** `FAIL=1` run output order.
**Fix:** One sentence in Errors: "rollback finishes before `start()` rejects."

## Top 3 improvements

1. Add the fix hint to the `override` errors (DX-1) and the "wrong type" error (DX-2). These are the only two messages that do not name a fix.
2. Add a "which section do I need" map under Install, and show a `runMain` test with a self-sent SIGTERM (DX-3).
3. Slim Terms to what Hello and Quickstart use. Move Own, Declare, Serve and Run into the sections that introduce them.

## Keep

- Error sentences that name the fix inside the argument type (mistakes 1, 2, 3, 6, 7).
- Hello snippet as is: it ran unchanged.
- `override` limited to the public shape, with `#private` and disposers not required.
- `own()` inside an async factory: it disposed the `Db` after `migrate` failed (`db closed` in the `FAIL=1` run).
- Single `ContainerError` with `code`, `key` and `cause`.
- Rollback before `start()` rejects.

I did not check: editor hover and autocomplete quality, Deno/Node runtime, `stopTimeout` and a second signal, container-wide type cost, and the Elysia recipe against a live server.
