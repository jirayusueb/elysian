# Arena synthesis (round 5)

## Panel scores (mean of each persona's metrics, 0-10)

| Persona                              | A current | B lean         | C graph | D deps          |
| ------------------------------------ | --------- | -------------- | ------- | --------------- |
| DX (errors, failure safety, testing) | 8.1       | 7.2            | 7.6     | 8.4             |
| Naming / readability                 | 7.3       | 8.0            | 4.3     | 5.8             |
| White label / interface              | 7.6       | 5.6            | 5.4     | 6.4             |
| Simplicity                           | 5.2       | 8.4            | 4.2     | 4.6             |
| Tree shaking                         | 5.5       | 9.5            | 3.8     | 5.5             |
| Clarity (zero-context reader)        | 9.3       | 7.8            | 7.3     | 8.3             |
| Radical alternatives (9 axes)        | 6.4       | 7.6            | 5.2     | 6.6             |
| **Mean**                             | **7.0**   | **7.7**        | **5.4** | **6.5**         |
| Picks                                | 1 (WL)    | 3 (TS, NR, CX) | 0       | 3 (DX, CL, ALT) |

## Rejections

- C graph: refused by 3 reviewers. Async order is a runtime-only error (`notReady`), dispose order can be wrong (dep disposed before a reader that stored it), classes detected by `Function.prototype.toString`.
- B as-is: no start cancellation (the consumer passes `signal` to `migrate`), dispose errors lose the key, concurrent dispose resolves early, union keys compile, `then` key hijacks `await start()`.
- D as-is: heaviest core (386 lines), exposes `Mode`, same `then` hijack.

## Base and grafts (v6)

Base: B's structure (one `Map` of providers, eager `#set`, a plain started deps object). Reasons: lowest reader load and size, picked by 3 reviewers; container-as-deps also chosen by D's 3 reviewers.

Grafts that keep the owner's earlier decisions:

- From A (E2): `FactoryContext { signal, defer, own }`, valid only while the factory runs; start cancellation.
- From A (E3): an internal dispose list with per-key `disposeFailed` errors and `disposeErrors`, memoized dispose (fixes B's concurrent dispose and lost keys).
- From A (E5): sentence type errors (`provide db before repo`, include checks, `SingleKey`, override sentence, module cannot start).
- From A: `run`/`runMain` with `(stop) => registry`, `stopTimeout`, signals.
- From B: `run` typed structurally against `{ start(options): Promise<S> }`.
- New: reject the key `then` (type and runtime), non-enumerable `[Symbol.asyncDispose]` on the frozen deps object.

Reverses D1 (the `Container` class with `get`/`inject`): the started registry is the frozen deps object (`app.db`, `handler(app)`), as in B and D. Loses the `alreadyDisposed` guard (the WL reviewer valued it; the RA reviewer showed classes bypass it anyway).

Not grafted: D's inferred module needs (adds a third type parameter; Simplicity advised against). Candidate for a later round.

Rollback: `.egm/di-arena/v5-baseline.tar.gz` restores v5 (package + example).
