## Scorecard

| Metric            | Score 0-10                         | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | What would make it 10                                                                                                               |
| ----------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| DX-hello          | 8                                  | 10 lines in the README Hello (about 5 without the class body): import, class, `await using … .value().class().start()`, `get`. I wrote `ok.ts` from the README without any trial and error.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | A one-line `Registry.of({...})` or shorter verbs. Not essential.                                                                    |
| DX-concepts       | 6                                  | 6 before the first start: Registry (immutable builder), the deps-object-with-key-names convention, `.value`, `.class`, `.start()`, `Container.get`. `await using` is a 7th if I don't know it. The order rule appears only in "How it works", after Hello.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Put the order rule (registered earlier means visible) in the Hello section.                                                         |
| DX-errors         | 4 of 6 name the fix in plain words | 1 duplicate: `"a" is not assignable to "a is already provided: prefix it, or override() it in tests"` (fix named). 2 order: `typeof Repo … not assignable to "provide db before repo"` (fix named). 3 missing module dep: `Registry<{db:Db},…> … "provide db before this module"` (fix named). 4 override missing: `"b" … "b was never provided"` (a diagnosis, not a fix). 5 wrong override type: `Type 'string' is not assignable to type 'number'` (the fix is not stated, and the message doesn't say it is about `query`'s return type or which key). 6 start a module: the sentence "a module cannot start: include() it in a Registry" is buried under 4 lines of nested `value(...)` incompatibility. | Get 4 and 5 into plain words. Make 6 a one-line error.                                                                              |
| DX-runtime-errors | 7                                  | `duplicateKey "a"`, `missingKey "b"`, `missingKey "zz"`, `buildFailed "db": boom`, `alreadyDisposed` (no key), `buildFailed "x"` with a thrown string (the cause is dropped from the message). Each says what and which key. None says what to do next, or which keys exist.                                                                                                                                                                                                                                                                                                                                                                                                                                  | `missingKey "zz" (known: a, b)`. `alreadyDisposed` should say "container was disposed". A thrown string should show in the message. |
| DX-testing        | 9                                  | `.override('db', {open:true, log:[], query:()=>'fake'})` before `.start()`. 1 line, typed, and the fake skips `#private` and the disposers. Cost: the fake must carry every public field, so a `log` I don't care about is still required. Overrides on module keys worked.                                                                                                                                                                                                                                                                                                                                                                                                                                   | Allow `Partial` fakes (explicit opt-in), or document the `as unknown as` escape.                                                    |
| HX                | 7                                  | See the friction log below. The whole app type-checked and ran on the first try.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Fix the points below.                                                                                                               |

## Findings

### DX-1, Major

- Scope: `src/container.ts#L55-L65` (`NeedsError`), `src/container.ts#L196-L204` (`start`'s `this` type)
- Finding: error 6 (starting a module) shows the helpful sentence as the last piece of a 4-line nested chain. Developers who read only the first line see `'this' context … not assignable to 'Registry<{}, …> & "a module cannot start…"'`.
- Evidence: `error TS2684: The 'this' context of type 'Registry<{ db: Db; }, Entry<"repo", Repo>>' is not assignable to method's 'this' of type 'Registry<{}, Entry<"repo", Repo>> & "a module cannot start: include() it in a Registry"'.` followed by `The types returned by 'value(...)' are incompatible…`.
- Fix: [BREAKING] split module and host into two types, so `Module` has no `start` and the editor says `Property 'start' does not exist on type 'Module<…>'`. That is a shorter error, and the autocompletion for modules is correct.

```ts
const m = Registry.module<{ db: Db }>(); // returns Module, with no .start
```

### DX-2, Major

- Scope: `src/container.ts#L130-L141` (`override`)
- Finding: a wrongly typed fake produces a generic `Type 'string' is not assignable to type 'number'`, positioned deep inside the object literal. It names neither the key nor the member. A mistyped key shows `"b was never provided"`, a diagnosis with no hint of the valid keys.
- Evidence: `bad.ts(14,56): error TS2322: Type 'string' is not assignable to type 'number'.`; `Argument of type '"b"' is not assignable to parameter of type '"b was never provided"'`
- Fix: the key error cannot list the valid keys without a union that would break completion. Mention `override` in the README errors section, with these two messages and what they mean.

### DX-3, Major

- Scope: `README.md` "Hello" and "How it works"
- Finding: the order rule (a dep must be registered before its consumer) only appears under "How it works", below Hello and Modules, though the first mistake nearly everyone makes is registering `repo` before `db`. The first time I read Hello I did not know whether `.class("greeter", Greeter)` would find `name` registered after it.
- Evidence: the README Hello sentence says "The property names of that object are the registry keys" and does not say "registered earlier". Error text `provide db before repo` rescues you afterwards.
- Fix: add one sentence to Hello: "Register dependencies first; a class sees only earlier keys."

### DX-4, Nit

- Scope: `README.md` "Feature modules"
- Finding: `Registry.needs<{ db: Database }>()` reads as a function that creates a registry; "needs" as a name for "make a module" took me about 2 minutes to understand. The "alias factory" and "child container" in the rename example are advanced, and they sit before "Tests".
- Evidence: `Registry.needs<{ db: Database }>().class("users", UserRepo)`.
- Fix: [BREAKING] rename to `Registry.module<N>()` and move the rename section below Recipes.

### DX-5, Nit

- Scope: `src/errors.ts` (message format), runtime
- Finding: no actionable detail in the message. The README table of fixes exists, but the message itself never links to it.
- Evidence: `alreadyDisposed`, `duplicateKey "a"`, and a thrown string yields `buildFailed "x"` with nothing else.
- Fix: for a non-Error cause, append `String(cause)`. For `alreadyDisposed`, say "container was disposed". For `missingKey`, say "not provided" for `override` and "unknown key" for `get`.

### DX-6, Nit

- Scope: `README.md` "Why this library" paragraph and "Terms"
- Finding: 10 terms are defined after the point where a newcomer needs them (Provider, Verb, Host, Composition root). The "Why this library" paragraph names 3 competitors before any code, which a first-time reader cannot weigh.
- Evidence: "Terms" is the second-to-last section.
- Fix: move "Terms" up, or delete Verb and Provider (they appear only in the README).

### DX-7, Nit

- Scope: `src/container.ts#L20-L24` (`own` / `defer`) and README "Which disposal do I use?"
- Finding: the factory has 3 ways to manage disposal (return value, `own`, `defer`), and the table is the only place that tells them apart. For my Db (async setup, then dispose) I used `own()`, but a plain `return new Db()` would also have worked if there were no init step that can throw. It was not obvious which one to use for an `async` factory that does nothing risky.
- Evidence: README table row "A `class` or `factory` result with its own disposer: nothing".
- Fix: add a one-line rule next to the `factory` signature: "returning it is enough unless something after construction can throw".

## Top 3 improvements

1. Separate `Module` from `Registry`, so `start` is absent on a module (DX-errors for #6, and a simpler `this` type).
2. Move the order rule into Hello and extend the type-error section of the README to `override` (DX-concepts +1, DX-errors, fewer wasted minutes).
3. Improve runtime messages (`missingKey` with known keys, `alreadyDisposed` wording, non-Error cause).

## Keep

- Sentence-as-expected-type errors (`provide db before repo`, `a is already provided: …`): they appear directly in tsc output.
- `override()` before `start()` with a public-shape fake: testing takes one line.
- `ContainerOf<typeof createRegistry>`: gave me the container type without writing it out.

Friction log (guessed minutes): "needs" naming about 2 min; order rule found only after Hello about 1 min; own vs return vs defer about 2 min; the rest was friction-free. Not checked: the Elysia `inject` with a real app (used a plain function), `run`/`runMain`, and Node.
