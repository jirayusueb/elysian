## Scorecard

| Metric            | Score 0-10                       | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | What would make it 10                                                                                          |
| ----------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| DX-hello          | 8                                | The Hello snippet is 8 lines. The Elysia app I wrote from the README type-checked on the first try, and it ran: override test, `run`, `runMain`, fatal abort. The README has about 580 lines before I reach `run`. Quickstart already needs `include`, a factory deps annotation and `runMain`.                                                                                                                                                                                                                                         | Quickstart shows only value, class, start.                                                                     |
| DX-concepts       | 6                                | I count 15 concepts to hold before the first real app. They are in the list below.                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Cut the vocabulary: drop "borrowed" and one of `defer`/`own`, and make "deps object" a plain "object of keys". |
| DX-errors         | 4/6 name the fix (details below) | The messages are good where they were written for the user. Two are bare tsc text.                                                                                                                                                                                                                                                                                                                                                                                                                                                      | A fix named in all 6.                                                                                          |
| DX-runtime-errors | 8                                | `buildFailed "db": migrate` with `code`, `key` and `disposeErrors.length` 1. The rollback failure (`close`) is kept in `disposeErrors`. A fatal abort made `run` resolve 1 and print `error: lost`. A `serve` that returns an object printed `TypeError: serve must return a cleanup function or nothing, got object` and gave exit 1. `override("zz")` threw `"zz" was never provided: check the spelling`. `include(1)` threw `include() takes a Registry, got number`. `runMain` with a failing start called `onError` and exited 1. | See DX-runtime-1 and DX-runtime-2 below.                                                                       |
| DX-testing        | 8                                | `app.override("db", fake).start()` worked with `await using`. The fake needs every public member (`open`, `migrate`, `query`, `url`), and the README says so. A fake with a missing member gives a long but readable tsc error.                                                                                                                                                                                                                                                                                                         | A shorter error for the missing member, plus one helper that disposes test containers.                         |
| HX                | about 25 min (guess)             | About 10 min for the README and the first compile. About 10 min wondering which of `own`, `defer` and `.value` applies to my Db. About 5 min on `run` versus `runMain` versus "fatal stops the run".                                                                                                                                                                                                                                                                                                                                    | Shorter path to a first working app.                                                                           |

**Concepts I had to learn:**

1. Registry
2. Container
3. Provider (value / class / factory)
4. Deps object
5. Needs (inferred, declared, annotated)
6. Module
7. Host
8. `include` order rule
9. Key prefixing and no rename
10. `own`
11. `defer`
12. Borrowed vs owned
13. `signal`
14. `run` / `runMain` / `Startable`
15. `override` public-shape rule

**DX-errors, first line of each tsc error:**

1. Duplicate key: `Argument of type '"db"' is not assignable to parameter of type '"db is already provided: prefix it, or override() it in tests"'`. Names the fix. ✔
2. Wrong order: `... parameter of type '"db is already a need (read or declared): provide it before its first reader, or leave it to the host"'`. Names the fix. ✔
3. Host missing a module's need: `Property '"db is needed but never provided: provide it before its first reader, or include() this module in a host that provides it"' is missing in type 'Registry<{ db: Db; }, ...>' but required in type 'UnmetNeeds<{ db: Db; }>'`. Names the fix. ✔ The sentence is buried in the middle of the line and the `UnmetNeeds` noise comes after it.
4. Override of an unknown key: `Argument of type '"dbb"' is not assignable to parameter of type '"db"'`. This is the plain tsc text. It does not say "override" or "typo", but the valid key is the expected type. Partial. ✘
5. Override with the wrong type: `Type 'number' is not assignable to type '() => string'`. It does not say which key or that it is an override. With `{}` the line is `Argument of type '{}' is not assignable to parameter of type 'Omit<Db, Disposers> & object'`. This leaks `Omit` and `Disposers`. ✘
6. Start or run a registry that still has needs: `start()` gives the `UnmetNeeds` sentence above ✔. `run(mod, ...)` gives `Argument of type 'Registry<{ db: Db; }, ...>' is not assignable to parameter of type '"db is needed but never provided: ..."'`, which names the fix too ✔.

## Findings

### DX-1, Major

Scope: `override` type errors.
Finding: the two mistakes a test writer makes most, a typo in the key and a wrong-shaped fake, get raw tsc text. The README claims "most mistakes name their fix", and these two do not.
Evidence: m4 gave `parameter of type '"dbb"' is not assignable to '"db"'`. m5 gave `Type 'number' is not assignable to type '() => string'`. m5b gave `Omit<Db, Disposers> & object`.
Fix: give the key parameter a sentence-typed fallback, such as `"dbb is not a provided key: check the spelling"`. For the fake, use a named alias instead of `Omit<Db, Disposers> & object`, for example `PublicShape<Db>`.

### DX-2, Nit

Scope: first line of the `UnmetNeeds` error.
Finding: the useful sentence sits inside a long quoted `Property '...' is missing in type ... but required in type 'UnmetNeeds<...>'` line. `run(mod)` puts the sentence at the front of the line.
Evidence: m3 and m6 against m6b.
Fix: [BREAKING] make `start()` fail on a `this` parameter typed as the sentence, the way `run` does. Migration: none for correct code.

### DX-3, Nit

Scope: README length.
Finding: Hello, Quickstart and Feature modules each add concepts before the first real app. Ownership (`own` / `defer` / `.value`) is explained before Hello.
Evidence: the Ownership table comes before the Hello section in the README. I spent my longest "unsure" stretch there.
Fix: move Terms detail and Ownership after Quickstart. Link to them from Hello.

### DX-4, Nit

Scope: runtime typo.
Finding: reading an undeclared dep from an `any` deps object returns `undefined` with no error. This is a documented limit, but it is the one silent failure.
Evidence: `.factory("b", (d: any) => d.typo)` gave `typo undefined`.
Fix: guess: a debug-only Proxy on deps. Probably not worth the cost.

### DX-runtime-1, Nit

Scope: `run` and a fatal `abort(error)`.
Finding: `run` prints a bare `error: lost` with no stack context from the library. That is the default `onError` going to `console.error`, and it is fine.
Evidence: the probe output above.
Fix: none needed.

### DX-runtime-2, Nit

Scope: `ContainerError` message.
Finding: the message for a rollback failure shows only the start failure. The `close` failure is only in `disposeErrors`.
Evidence: `disposeErrors.length` was 1 for the `bad` registry.
Fix: none. The README says so.

## Top 3 improvements

1. Sentence-typed errors for `override`: unknown key and wrong shape (DX-1).
2. Reorder the README so a working app comes before Terms and Ownership (DX-3).
3. Put the `UnmetNeeds` sentence first on the `start()` error (DX-2).

## Keep

- Sentence-typed errors for duplicate key, wrong order, unmet needs and key clash.
- `run` returning an exit code, and `serve` rejecting a non-function return at once.
- `ContainerError` with `code`, `key` and `disposeErrors`.
- `own` rolling back when a later step fails.
- Overrides that keep the key's position in the build order.

I did not check type cost, Deno or Node, the Elysia typing (the `elysia` import did not resolve from `/tmp`, so the only tsc error was `TS2307`, and the Bun run did load it), or a real SIGINT in a terminal. I deleted nothing yet: `/tmp/di-review14-DxConsumer14` still exists and needs `rm -rf`.
