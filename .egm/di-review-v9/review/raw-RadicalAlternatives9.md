# ALT review, round 9: `@elysian/di` (TRIZ / radical alternatives)

The biggest problem is at runtime: every class gets the live container as its deps object. That one object holds the dispose function, the keys provided after the class, and the class itself. I prototyped a fix that gives each provider a frozen snapshot instead. All 71 tests in the container suite pass on it, and type-check time is unchanged at 60 and 200 steps. The type-level design holds up: splitting a registry into modules already avoids its one false compromise.

## Scorecard

| Metric         | Current | Proposal (guess) | Measured value / evidence                                                                                                                                                                       | What would make it 10                                    |
| -------------- | ------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| DX             | 7       | 8.5              | `JSON.stringify(c.repo)` throws "cyclic structures" on any class that keeps its deps. Three independent 50 ms factories take 156 ms to start.                                                   | Snapshot deps (ALT-1) and a parallel group step (ALT-2). |
| HX             | 7       | 7.5              | The README is 409 lines and uses about 8 terms (needs, host, module, shared module, own, defer, serve, override). One of its limits ("deps fills up") exists only because of the shared object. | Delete that limit and give module-split numbers (ALT-3). |
| Naming         | 8       | 8                | `value` / `class` / `factory` / `include` / `override` / `own` / `defer` are clear. `ServeCleanup` and `RunSource` read fine.                                                                   | —                                                        |
| Readability    | 7       | 7.5              | `container.ts` is 551 lines; about 250 of them are type plumbing (`OrElse` chains, `PassedWhole`, `OptionsBag`).                                                                                | Fewer special-case sentence types.                       |
| White label    | 9       | 9                | No dependencies. `process` appears only in `/main`, and Elysia only in a README recipe.                                                                                                         | A neutral package name.                                  |
| Interface      | 8       | 8.5              | The `(stop) => registry` source pushes `stop` into module construction (ALT-5).                                                                                                                 | Recommend reading `stop` as a need.                      |
| Clarity        | 7       | 7.5              | At runtime the deps object, the container and the dispose function are one object, but the types say otherwise.                                                                                 | ALT-1.                                                   |
| Low complexity | 6       | 6.5              | The prototype removes the defineProperty "lock a key written early" logic and its test.                                                                                                         | —                                                        |
| Tree shaking   | 9       | 9                | Measured with `bun build --minify`: index is 3,079 B (1,380 B gzip), `/main` is 1,978 B. `sideEffects:false`. The proposal adds 2 B gzip.                                                       | —                                                        |

**Need-chain timings.** Measured with tsc 7.0.2, using object-valued factories that each add one need, 3 runs each:

| Chain                     | Current                                | Prototype                               |
| ------------------------- | -------------------------------------- | --------------------------------------- |
| 60 steps                  | check 0.052 s, 140,077 instantiations  | check 0.052 s, 140,139 instantiations   |
| 200 steps                 | check 0.85 s, 1,179,297 instantiations | check 0.845 s, 1,179,359 instantiations |
| 200 keys as 4+4 modules   | 0.199 s, 420k instantiations           | —                                       |
| 200 keys as 10+10 modules | 0.156 s, 300k instantiations           | —                                       |

## Findings

### ALT-1, Major: the deps object is the container

- **Scope:** `buildContainer` / `buildKey` in `container.ts`, the README limit "A deps object a class keeps fills up…", and the test "a class keeps the deps object and sees later keys once started".
- **False compromise:** one shared, growing object costs nothing at start, so the design accepts that providers aren't isolated. But the library itself rejects options-bag classes because they "would receive the whole deps object, secrets included", and at runtime every class already gets that.
- **Evidence:** reproduced against the real `src`.
  - A class's `this.deps === container` → `true`.
  - `deps.apiKey` registered _after_ the class → `"s3cr3t"`.
  - `deps[Symbol.asyncDispose]` is a function. Calling it from inside `Repo` disposed `db` for the whole app.
  - `JSON.stringify(c.repo)` → `TypeError: cannot serialize cyclic structures`, because the class reaches itself through deps → container.
- **Proposed resolution (Cheap dispensables / Segmentation):** give each provider a frozen snapshot of the keys built before it, and make the container a separate copy:
  ```ts
  let deps = Object.freeze({ __proto__: null });
  // per key:
  const { value } = await buildKey(...);   // boxed: an async return would adopt a thenable class instance
  deps = Object.freeze({ __proto__: null, ...deps, [key]: value });
  // at the end:
  const container = { __proto__: null, ...deps };  // then defineProperty asyncDispose, then freeze
  ```
  - This deletes the explicit-attribute `defineProperty` lock and the README "fills up" limit.
  - A write through a cast now fails as `buildFailed` on that key.
  - The runtime now matches the type model ("each provider sees the keys built before it"), with no cycle and no dispose capability inside providers.
- **Prototype result:**
  - Container suite: 71/71 pass. I rewrote 2 tests that asserted the old shared-object behaviour.
  - Copied full suite: 90 pass. The 10 `runMain` failures come from a fixture path that doesn't exist in the scratch copy; those tests spawn the real `src` anyway, so they say nothing about the prototype.
  - tsc: clean.
- **Secondary liabilities:**
  - Start copies O(n²) properties: 0.009 → 0.009 ms at 20 keys, 0.041 → 0.415 ms at 200, 0.25 → 51 ms at 2,000 keys (2,000 is only reachable with casts).
  - Earlier keys (for example `config`) are still visible. Real least privilege would need runtime metadata, which the "no metadata" rule rules out, so that part is a system bound, not a false compromise.
  - Behaviour changes for code that read later keys through a cast. The types never allowed it.
  - Cheaper option: only separate the container from deps. That is O(n) and removes the dispose capability, but the cycle and later-key reads stay.

### ALT-2, Nit: async factories run strictly one after another

- **Scope:** README Limits: "Async factories run one after another. Put independent I/O in one factory with `Promise.all` and `own` each result."
- **False compromise:** a deterministic order and rollback are treated as needing serial I/O. Measured: 3 × 50 ms independent factories → 156 ms. The suggested workaround folds N keys into one key, so each needs an extra alias factory to unpack.
- **Proposed resolution (Segmentation):** a group step such as `.group(g => g.factory("cache", …).factory("queue", …))`.
  - Members read only keys from before the group, and their builds run concurrently.
  - On a failure, the shared start signal aborts the siblings, then the group rolls back.
  - It is one type step per group, so tsc cost should be no higher than today (guess, not measured).
- **Secondary liabilities:**
  - Dispose order inside a group becomes completion order.
  - Several failures need a defined `key` (the first to reject, the rest in `disposeErrors`).
  - It adds a seventh builder method.
  - Real impact is a few tens of ms of cold start for a typical service (guess).

### ALT-3, Nit: type cost grows super-linearly on one chain; modules already fix it

- **Scope:** README Limits ("200 mixed value/factory keys type-check in about 0.6 s").
- **Evidence:** one chain of need-adding factories costs 0.052 s at 60 steps and 0.85 s at 200 (about n^2.3). The same 200 keys split into 10+10 modules check in 0.156 s.
- **Proposed resolution:** documentation only. State the need-chain number and recommend modules of 20–50 keys (5× faster at 200 keys). No type change.
- **Secondary liabilities:** none.

### ALT-4, Nit: a factory has no signal that lasts past start

- **Scope:** `FactoryContext.signal` ("never fires after the container started").
- **False compromise:** cancelling start work and cancelling the app's lifetime share one channel, so background loops started in a factory (pollers, consumers) have to build their own: `const ac = new AbortController(); defer(() => ac.abort())`.
- **Proposed resolution (Beforehand cushioning):** a README recipe with that two-line pattern, rather than a new context field.
- **Secondary liabilities:** none. A new field would add surface and a second abort meaning.

### ALT-5, Nit: `stop` is passed down through module construction

- **Scope:** `RunSource`, and the README `runMain` example that closes over `stop` inline.
- **Finding:** a top-level module (`export const queueModule = new Registry()…`) can only reach `stop` by becoming a function of `stop`.
- **Proposed resolution (Inversion, works today):** the module declares `stop` as a need, `new Registry<{ stop: (e?: unknown) => void }>()`. The host does `(stop) => createRegistry(config).value("stop", stop)`, placing that `.value("stop", stop)` before the include. Show this in the README instead of the inline closure.
- **Secondary liabilities:** `stop` becomes a key, part of the flat namespace.

## Top 3 improvements

1. **ALT-1:** frozen per-provider snapshots plus a separate container object. Prototyped and passing; no type-level cost; removes one README limit and the cycle.
2. **ALT-3:** put the measured module-split numbers in the README, so users split into modules instead of growing one long chain.
3. **ALT-2:** a concurrent group step, only if cold-start latency matters to the owner. This needs its own 60/200-step measurement before adoption.

## Keep

- **Order-dependent registries.** An order-free resolver would need lazy async reads or runtime metadata, and both are excluded. This is a system bound, not a false compromise.
- **Plain intersections and one flatten in `Container`.** Splitting into modules already resolves the scaling contradiction (0.85 s → 0.16 s).
- **Separate entry points:** `run` never touches `process`; `runMain` has `stopTimeout`. A deadline in `run` couldn't cancel a hung disposer, so keeping the deadline next to `process.exit` is right.
- **`include` instead of generic helpers.** It is the right white-label path for vendor modules.

I didn't run the example's e2e tests against the prototype, because swapping the workspace package would have meant changing the repo. That example has no class that reads a later key, but I didn't run it to confirm. ALT-2's type cost is a guess. The scratch directory has been deleted.
