## Scorecard

| Metric         | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | What would make it 10                                                                                                                                    |
| -------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CX-loc         | 4          | `src` has 598 lines: container 409, errors 58, main 124, index 7. Without blanks and comments: 311 + 44 + 98 = 453. Tests: 1,776 lines (container 1045, types 253, main 478). README: 309 lines. My prototype of the same core (`/tmp/di-review4-Simplicity4/di.ts`) is **94 lines**. It typechecks against 14 `@ts-expect-error` cases with `tsc` and passes a runtime check in Bun for dispose order, alias dedupe, override position, rollback and `alreadyDisposed`. Importing only `Registry` gives **1596 B min / 783 B gzip**, against 3370 / 1434 now. | About 95 lines of core and about 35 for `main`, with no defensive code for type-bypass cases.                                                            |
| CX-type-tricks | 4          | 11 named type helpers: `PublicShape`, `FirstError`, `SingleKey`, `NewKey`, `Entry`, `Flat`, `Missing`, `Mismatched`, `NeedsError`, `IncludeError`, `ContainerOf`. About 20 conditional types. Error sentences are encoded as types in 5 parameter positions. Also the `${never}` trick, the `(string & {})` completion trick, a `this` parameter on `start`, and `in out` variance. The prototype needs 5 helpers and about 5 conditionals.                                                                                                                    | Use native assignability errors and keep only `NewKey`, `Entry`, `Flat`, `Fake`, `ContainerOf`.                                                          |
| CX-branches    | 5          | A grep for `if`, `??`, `?.`, `catch` and ternaries counts 32 in container, 9 in errors and 14 in main, so 55. The prototype core has 17.                                                                                                                                                                                                                                                                                                                                                                                                                       | No abort classification, no checks deferred to `start()`, no guards for misuse outside the types.                                                        |
| CX-concepts    | 5          | Users meet about 25 concepts: Registry, Container, key, three provider kinds, module, host, include, override, owned vs borrowed, `defer`, `own`, `signal`, the lifetime of the factory context, 6 error codes, `suppressed`, `cause`, `run`, `runMain`, the `(stop) => registry` form, `serve` and its stop-serving function, 4 options, exit codes, and "`aborted` is a stop, not a failure". There is a four-row disposal table at `README.md#L40-L45`.                                                                                                     | About 15: drop the abort semantics, the `RunSource` union and the `signals` option, and fold re-entrant and repeated dispose handling into the platform. |

## Findings

### CX-1, Major

- Scope: `src/container.ts#L5-L6`, `#L165-L175`, `#L199-L246`, `#L271`; `src/errors.ts#L454-L467`; `src/main.ts#L527-L551`
- Finding: Cancelling `start()` partway through is the biggest source of complexity. It brings `start({signal})`, `FactoryContext.signal`, `forwardAbort`, the abort inside `rollBack`, the `aborted` code, and `isAbort`, which sniffs error names and child `ContainerError`s and wraps the check in a try. All of it serves one case: a signal arrives during a slow start and should exit 0 at once instead of after start finishes. `runMain` already covers that case with a second signal or `stopTimeout`.
- Evidence: `isAbort` has 4 branches, including `return cause.code === "aborted" && !cause.suppressed.length;` and `(cause as Error | undefined)?.name === "AbortError"`. About 11 tests in `container.test.ts` depend on it (L190, L209, L344, L560, L713-L825), plus 7 in `main.test.ts` (L97, L215, L230, L260, L290, L433, L455). The README spends L49, L154 and L289 on it.
- Fix [BREAKING]: Delete all of it. `start()` takes no arguments. Five error codes stay. `run` checks `stopSignal.aborted` after start and skips `serve`. The consumer at `examples/.../db.ts#L15` drops `context.signal`. The strongest case for keeping it: a migration that hangs on an unreachable database blocks SIGTERM until `stopTimeout` fires. That is a documented `stopTimeout` case, not a reason for a cancellation subsystem inside a DI library.

### CX-2, Major

- Scope: `src/container.ts#L23-L33`, `#L139-L196`
- Finding: The `Step` union (`provide`, `override`, `include`), the recursive `#collect`, and runtime `duplicateKey`/`missingKey` checks deferred to `start()` all rebuild what an ordered `Map` already does. `Map.set` on an existing key keeps its position, which is exactly the override rule. Checks can then run when the chain is built, so errors surface earlier.
- Evidence: `else if (step.kind === "override" && !providers.has(step.key)) throw ...missingKey` and `else if (step.kind === "provide" && providers.has(step.key)) throw ...duplicateKey`. The prototype replaces it with:
  ```ts
  #with<R>(key: string, p: Provider, replace: boolean): R {
    if (this.#providers.has(key) !== replace) throw new ContainerError(replace ? "missingKey" : "duplicateKey", key);
    const next = new Registry();
    next.#providers = new Map(this.#providers).set(key, p); // set keeps an overridden key's position
    return next as R;
  }
  ```
  `include` then loops over `module.#providers` and calls `#with`.
- Fix [BREAKING, timing only]: The `duplicateKey` and `missingKey` checks for keys that bypassed the types now throw from `.value()`, `.class()` and `.override()` instead of rejecting from `start()`. Tests at L930 and L939 switch from `rejects` to `toThrow`. Removes about 25 lines and one union type.

### CX-3, Major

- Scope: `src/container.ts#L34-L80`, `#L119-L128`, `#L140-L159`
- Finding: `Missing`, `Mismatched`, `NeedsError`, `FirstError` and `IncludeError` turn errors into sentences that tsc already reports natively. For `override`, the sentence trick is worse than the native error: it hides the list of valid keys, and the code itself admits it pollutes autocomplete.
- Evidence: the comment `// Completions also offer "<typed> was never provided": the price of the sentence error.` Here is what tsc reports with plain `cls: new (deps: Readonly<N & P>) => V` and `override<K extends keyof P & string>`:
  - missing dependency: `Property 'db' is missing in type 'Readonly<{}>' but required in type '{ db: Db; }'`
  - wrong type: `Type 'number' is not assignable to type 'Db'`
  - positional constructor: `Target signature provides too few arguments`
  - override: `Argument of type '"ghost"' is not assignable to parameter of type '"db" | "repo"'`

  All 14 type cases I checked still fail as expected.

- Fix [BREAKING, error text only]: Delete these 5 helpers and the two `C extends new (deps: infer D)` / `M extends Registry<infer…>` indirections. For `include`, keep one conditional for needs and one for clashes. Rewrite the README's examples of sentence errors (L104, L137).

### CX-4, Major

- Scope: `src/container.ts#L306-L351`, `#L386-L399`; `src/errors.ts#L425-L426`
- Finding: `Disposals` (`markSeen`, `adopt`, `defer`, `disposeAll`) and the memoised, re-entrant `dispose()` rebuild `AsyncDisposableStack`. Both target runtimes have it (`typeof AsyncDisposableStack` returns `function` in Bun 1.4.4 and Node 26; it shipped in Node 24). The README itself names the stack as the alternative (L5). Only the identity `Set` is extra value, and it fits in about 6 lines.
- Evidence: the comment `// Settled one tick later, so a disposer that calls dispose() gets this same promise`. Per the spec, `disposeAsync` is idempotent and safe to re-enter.
- Fix [BREAKING]: Wrap each disposer in `stack.defer(async () => { try { await fn() } catch (c) { throw new ContainerError("disposeFailed", key, c) } })` and have `dispose()` call `stack.disposeAsync()`. Counter-argument: several failures arrive as a nested `SuppressedError` instead of the flat, ordered `suppressed` array, and a second `dispose()` resolves instead of repeating the failure (test L505). I judge that the platform-standard shape is worth more than a custom field. Removes about 40 lines and the `suppressed` concept.

### CX-5, Major

- Scope: `src/main.ts#L471-L486`, `#L528-L539`, `#L560-L566`
- Finding: The `RunSource` form `(stop) => registry` is redundant. A provider that fails during start can simply throw. A component that fails at runtime is reachable from `serve`, and the repo's own fixture already calls it from there. The configurable `signals` option is speculative.
- Evidence: in `test/fixtures/main-scenario.ts`, the "stop" scenario calls `container.get("component").crash()` from inside `serve`. The consumer `examples/clean-architecture/src/main.ts` uses neither the function form nor `signals`.
- Fix [BREAKING]: Give `serve` the stop function directly and accept only a registry:
  ```ts
  type Serve<P> = (c: Container<P>, ctl: { signal: AbortSignal; stop: (error?: unknown) => void })
    => void | (() => unknown) | Promise<void | (() => unknown)>;
  run(registry, serve, { signal?, onError? })                 // no process
  runMain(registry, serve, { stopTimeout?, onError? })        // SIGTERM+SIGINT fixed
  ```
  Delete `RunSource`, `startContainer`'s `typeof` branch and the `signals` option. Tests at L378, L397 and L413 and the custom-signal test (L88) change or go away. Estimated `main.ts` size: about 40 lines.

### CX-6, Major

- Scope: `src/container.ts#L248-L269`, `#L278-L304`; `src/errors.ts#L443-L452`
- Finding: Three pieces of code defend against calls outside the typed contract. `defineProperty` locking guards against "a key that a cast or plain JavaScript wrote early". The `openContext` liveness guard makes `defer` and `own` throw after the factory returns. The `messageOf` try/catch guards against a `message` getter that throws. Each adds a concept and a test, but none protects a typed caller.
- Evidence: `// Explicit attributes: they also lock a key that a cast or plain JavaScript wrote early.`; `throw new TypeError(\`defer() and own() of "${key}" work only while its factory runs\`)`; `// A \`message\` getter that throws must not turn a start failure into a raw TypeError.`
- Fix: Use `deps[key] = value` followed by `Object.freeze`, since `Readonly<>` already blocks writes at type level (`Cannot assign to 'db' because it is a read-only property`). Pass a plain `{ defer, own }` context. Inline the message. Drop the tests at L131, L321, L333 and L580. Removes about 35 lines.

### CX-7, Nit

- Scope: `src/container.ts#L40-L50`
- Finding: `SingleKey` spends 8 lines and 3 conditionals to also reject union keys. The real hazard is a widened `string` key.
- Evidence: `{} extends Record<K, 0> ? ... : K extends unknown ? [A] extends [K] ? K : ...`
- Fix: `type NewKey<K extends string, Has> = string extends K ? "a key must be a string literal" : K extends keyof Has ? \`${K} is already provided\` : K;`. Union keys and `` `k${number}` `` keys would then pass silently (a guess that this is rare). Two expectations in `types.test.ts` (around L104-L107) go away.

### CX-8, Nit

- Scope: `src/container.ts#L165-L169`
- Finding: The sentence branch on the `this` parameter of `start()` is unnecessary. `in out` variance already makes `this: Registry<{}, P>` reject a module.
- Evidence: tsc reports `The 'this' context of type 'Registry<{ db: Db; }, …>' is not assignable to method's 'this' of type 'Registry<{}, …>' … Property 'db' is missing`.
- Fix: Drop the conditional. The error gets more verbose but stays correct. Optionally keep the sentence for 3 lines if you prefer the friendlier message.

### CX-9, Nit

- Scope: `src/container.ts#L82-L87`, `#L17-L21`
- Finding: `ContainerOf` also accepts a function, through a recursive conditional. The consumer already writes `ContainerOf<ReturnType<…>>`, see `examples/.../container.ts#L18-L19`. `PublicShape` has a branch for functions that only matters for function-typed keys.
- Evidence: `R extends (...args: never[]) => infer B ? ContainerOf<B>`
- Fix [BREAKING, small]: Accept registries only. Update the README recipe at L244 to `ContainerOf<ReturnType<typeof createRegistry>>`.

### CX-10, Nit

- Scope: `src/container.ts#L7-L13`; `README.md#L40-L49`
- Finding: `defer` and `own` overlap. `own(x)` is `defer(() => x[Symbol.asyncDispose]())` plus dedupe. Together with auto-ownership of factory results, users need a four-row table to pick the right tool.
- Evidence: `README.md#L47`: "Rule: returning a resource from a factory is enough, unless something after its construction can throw. Then wrap it in `own`."
- Fix: Keep both, since each is about one line on a stack. Merge the README table and rule into two sentences. Removing either one costs more at call sites than it saves.

## Top 3 improvements

1. CX-1, delete cancellation during start: about −70 source lines, −18 tests, one fewer error code. CX-loc and CX-concepts each go up about 2.
2. CX-2 plus CX-3, use an ordered `Map` and native type errors: about −80 lines and 6 fewer type helpers. CX-type-tricks goes from 4 to about 8, and the `override` completion bug disappears.
3. CX-4 plus CX-6, use `AsyncDisposableStack` and drop the defensive code: about −75 lines. CX-branches goes from 5 to about 8, and the `Registry`-only bundle drops to about 800 B gzip.

## Keep

- An immutable registry with keys ordered by registration, plus `Registry.module<N>()` and `include` checked at type level. This is the core value, and `in out` variance makes the module check sound.
- Owned vs borrowed: `class` and `factory` results are disposed, `value` and `override` are not, newest first, with rollback on a failed start and identity dedupe.
- `override` typed against the public shape (`#private` and disposers dropped), and `ContainerError` with `code`, `key` and `cause`, where a thrown non-Error stays out of the message.

Not checked: the prototype has no duplicate-key check across `include` (it needs one more conditional) and no `run`/`runMain` rewrite, so the `main` line count of about 35-40 is an estimate. I did not run Node against the prototype source, because strip-types rejects parameter properties. Risk: CX-1 and CX-4 change observable error contracts (`aborted` goes away, and `suppressed` becomes a nested `SuppressedError`).
