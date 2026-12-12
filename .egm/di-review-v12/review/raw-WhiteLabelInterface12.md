## Scorecard

| Metric           | Score 0-10 | Measured value / evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | What would make it 10                                                                                                                         |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| WL-coupling      | 6          | 1) The runtime message names the package: `"this module comes from another copy of @elysian/di"` (container.ts:126). 2) Type-error sentences name `override()`, `include()`, `factory()` and `Registry` (diagnostics.ts), so a re-export under other names gives the wrong advice. 3) `isAbort` detects aborts by the string `name === "ContainerError"` (errors.ts:46). 4) `#with` hard-codes `new Registry(...)` (container.ts:216): probed `sub instanceof AppRegistry` gave `false` after one `.value()`. 5) The default `onError` is `console.error`; `runMain` uses the global `process` and calls `process.exit`. 6) Keys live in one flat string namespace, and prefixing is only a convention. 7) A module must share one package copy: enforced, probed. | State in the README that Registry is final and you extend by modules. Point the copy message at the importing package, not a hard-coded name. |
| WL-surface       | 8          | 4 runtime exports (`Registry`, `ContainerError`, `run`, `runMain`), 6 methods, 3 `FactoryContext` fields, 10 public types. The internal constructor is stripped from `index.d.ts`. No exported type for "any registry", so wrappers write `Registry<any, any>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Export a `Module`/`AnyRegistry` alias (WL-5).                                                                                                 |
| WL-consistency   | 7          | Ownership follows the method (value or override borrowed; class or factory owned). Throw vocabulary is consistent: TypeError for misuse, ContainerError for lifecycle. Breaks: a bare `Registry` annotation rejects every non-empty registry (WL-5). A private constructor is reported as "an abstract class" (WL-7).                                                                                                                                                                                                                                                                                                                                                                                                                                              | Fix WL-5 and WL-7.                                                                                                                            |
| WL-contract      | 7          | Probed and correct: abort mid-start (rollback, `aborted "slow"`), dispose failure ordering, `disposeErrors`, idempotent dispose, override never disposed. `runMain` on Node 26 exits 0 on SIGTERM and SIGINT; with `stopTimeout` it exits 1 at 330 ms; a second signal exits 1. Unstated contract: `run` awaits `serve` before it waits for the stop, so a serve that ignores the signal hangs forever (WL-3).                                                                                                                                                                                                                                                                                                                                                     | Write down the serve-must-settle rule and bound it by default.                                                                                |
| WL-extensibility | 4          | Each of these needs a fork or a workaround: renaming a vendor's need on include, decorating a provided key, a diamond of the same shared module (WL-4), subclass methods, per-key build hooks (timing, tracing), generic helpers that add keys (`NewKey<"logger", N, P>` error, probed). The escape hatch exists, starting a child container inside a factory (probed: `child containers: 4 sent hi`), but the README does not document it.                                                                                                                                                                                                                                                                                                                        | Document the child container as the isolation primitive (WL-1). Dedupe identical providers (WL-4).                                            |
| Tree shaking     | 8          | `bun build --minify`: `ContainerError` alone 323 B. `Registry` 3550 B (1575 gz). `run` alone 1541 B, no Registry code. `runMain` 1948 B. An unused `new Registry().value()` chain is kept (3562 B); the README already says so.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Nothing practical: method chains are not provably pure.                                                                                       |

## Findings

### WL-1, Major

- **Scope:** README "Publishing a module" and "Keys and aliases"; the vendor-composition story.
- **Finding:** Take two vendor modules that need the same key name with incompatible types. A host cannot compose them: there is no rename on include, and the alias recipe only fixes a host-name vs vendor-name mismatch. The only working answer is a child container: a factory that does `new Registry().value("client", x).include(vendorA).start({ signal })`. It works, and `container.test.ts:462` and `:619` test it, but the README never presents it. A white-label host reading the README sees no answer short of forking the vendor.
- **Evidence:** In the probe, `.include(vA).include(vB)` with `timeout: number` and `timeout: string` gave `Registry<{ readonly "timeout is read with conflicting types..." : never }, ...>`. With a host `timeout: 5`, it gave `timeout has the wrong type for this module`. The child-container probe returned `child containers: 4 sent hi` and both children were disposed through the host.
- **Fix:** Add a "Isolating a vendor module" recipe to the README: the child container, with `own` or the automatic ownership of the returned container, and `signal` passed through. Point the `ConflictingRead` sentence and the diamond sentence at it. Docs only; no code.

### WL-2, Major

- **Scope:** `IncludeError` and `AddNeeds` (diagnostics.ts:181, :44).
- **Finding:** A need-type conflict between two included modules is reported only at `.start()` (or in `ContainerOf`). The message does not say which `include` caused it. In a host with 10 or more vendor modules you have to bisect to find the culprit.
- **Evidence:** In the probe, `new Registry().include(vA).include(vB)` gave no error on that line. The error showed up only at `h2.start()`. I prototyped a `Conflicting<Needs, ModuleNeeds>` check inside `IncludeError` in scratch: the error moves to the guilty `include` line. Cost: 30 includes went from 0.021 s to 0.031 s check time (80k to 136k instantiations). 200 includes went from 0.41 s to 3.0 s (0.97M to 14.7M instantiations).
- **Fix:** Add the include-time check. It costs about 10 ms at realistic host sizes; note the 200-include cost in Limits. If the 200-include cost is unacceptable, at least make the start-time sentence say "check the include() of modules that read it".

### WL-3, Major [BREAKING]

- **Scope:** `run` (main.ts:79-87) and the `runMain` default `stopTimeout`.
- **Finding:** `run` awaits `serve`'s promise before it waits for the stop. A worker-style serve that does not watch the signal never lets cleanup or dispose run. Under `runMain`, the process hangs until a second SIGTERM, which exits 1 with no dispose. Or the orchestrator SIGKILLs it, with nothing logged. The README never says `serve` must settle.
- **Evidence:** I probed `run(registry, async () => { while (true) await sleep(10) }, { signal })` and aborted at 20 ms. At 500 ms it was "still running", `disposed: false`. With `stopTimeout: 200` it exited 1 at 223 ms, and dispose was still skipped.
- **Fix:** 1) README, Running a process, step 2: "`run` awaits `serve`; a long-running serve must settle when `signal` aborts." 2) Default `runMain`'s `stopTimeout` to a finite value under the Kubernetes default 30 s grace period (guess: 25_000), so an operator sees `TimeoutError` before SIGKILL. Counter-argument: a timeout skips dispose. But without one, SIGKILL skips it anyway and says nothing.

### WL-4, Major

- **Scope:** `include` (container.ts:132-136) and the `IncludeError` "already provided" branch.
- **Finding:** Two vendor modules that each include the same shared module instance (a diamond) fail both in types and at runtime. The message tells the host "include a shared module once", but the host included it zero times; the vendors did. The README forbids vendors from bundling shared modules, so a vendor that wants a self-contained module has to use a child container (WL-1).
- **Evidence:** In the probe, `new Registry().include(stripe).include(twilio)`, where both include `httpModule`, gave `"http is already provided: include a shared module once, or prefix the key"`.
- **Fix:** At runtime, skip a key whose provider is the identical `Provider` object. Building one provider twice is harmless. In types, allow the duplicate when `ModuleProvides[K]` and `Provides[K]` are mutually assignable. Trade-off: two different providers with the same type become a runtime `TypeError` at include time instead of a type error. If you reject that trade-off, change the sentence so it names the vendor case: "...or two included modules each include it: start one as a child container".

### WL-5, Major

- **Scope:** `Registry<in out Needs = {}, in out Provides = {}>` (container.ts:61) and the index exports.
- **Finding:** Wrapper code naturally writes `function mount(m: Registry)` or `const modules: Registry[]`. With invariant defaults of `{}`, both reject every non-empty registry, and the error is cryptic. The workaround `Registry<any, any>` appears in the README only inside the generic-helper error text.
- **Evidence:** Probe output: `Argument of type 'Registry<{}, { readonly a: number; }>' is not assignable to parameter of type 'Registry<{}, {}>'. Types of property 'value' are incompatible.`. `Registry<any, any>[]` compiles.
- **Fix:** Export `type AnyRegistry = Registry<any, any>` (additive), or document `Registry<any, any>` in Terms or API. Do not change the defaults: `new Registry()` would infer `any`.

### WL-6, Nit

- **Scope:** `class()` deps copy (container.ts:279-282).
- **Finding:** A third-party class whose options match key names compiles silently and receives every earlier key, secrets included. The README warns about this in prose, and the types cannot detect "third-party". I am keeping `class()`: it is the only way to infer needs without writing a type.
- **Evidence:** In the probe, `.value("dbPassword", "hunter2").value("apiKey", "sk").class("sdk", Sdk)` compiled, and the constructor logged `Sdk sees keys: [ "dbPassword", "apiKey" ]`. Isolation itself holds: the class's mutations of its copy were not seen by the next provider (`after sees apiKey: sk false`).
- **Fix:** Move the "wrap third-party classes in factory()" sentence into the Ownership or Lifetime table, where people actually read it.

### WL-7, Nit

- **Scope:** `ClassError` (diagnostics.ts, the abstract branch).
- **Finding:** A class with a `private constructor` is reported as abstract.
- **Evidence:** Probe output: `typeof Sdk7` (with `private constructor()`) is not assignable to `"an abstract class cannot be built: provide a concrete subclass"`.
- **Fix:** Word it as "a class without a public constructor cannot be built: wrap it in factory()". The fix is the same for both cases.

### WL-8, Nit

- **Scope:** `.value()` inference.
- **Finding:** An arrow inside a value keeps its literal return type, so a later `override` with any other string fails.
- **Evidence:** In the probe, `.value("cfg", { mode: "dev", f: () => "" })` gave the type `cfg: { mode: string; f: () => ""; }`.
- **Fix:** Document "annotate config values" in the Tests section, or accept this as TypeScript's behavior.

### WL-9, Nit

- **Scope:** `#with` (container.ts:216) and the white-label story.
- **Finding:** Subclassing cannot work: at runtime every step returns a base `Registry`, and in types there is no higher-kinded `this`. Nobody says so, so a framework author tries it.
- **Evidence:** Probe output: `subclass survives chain: false undefined`.
- **Fix:** Add one line to Limits: "Registry is final: extend with modules, wrap with composition."

## Top 3 improvements

1. Document the child container as the vendor-isolation primitive (WL-1). It is the cheapest change with the biggest extensibility gain, it is already tested, and it costs zero code.
2. Make `serve`'s settle contract explicit and give `runMain` a finite default `stopTimeout` (WL-3, [BREAKING]).
3. Report include-time need conflicts on the `include` line, for +10 ms at 30 includes (WL-2). Also dedupe identical providers so diamonds work (WL-4).

## Keep

- The `#providers` brand. It rejects a second package copy in types (`Property '#providers' ... refers to a different member`) and at runtime with a clear TypeError. Probed.
- Shape-based `isAbort`. A nested child container from a second copy, stopped by the host's signal, still reads as `aborted "child"`. Probed.
- The separate `/main` entry, and `Startable` as a structural contract. `run` bundles without Registry (1541 B), and a registry from another copy runs fine (`run copy2 registry: 0`).
- Sentence-typed errors that name the fix, and the immutable registry.
- Ownership semantics: an override is never disposed even when the fake has `asyncDispose`. The real class is never built under an override.
- A non-Error cause stays out of the message: the probe printed `disposeFailed "y"` for a thrown string. Disposal runs newest first and collects every failure.
- Per-provider deps copies with a null prototype.
- `runMain` exits on Node exactly as documented.

I did not check Deno, the 60- and 200-step factory type-cost shapes (the brief does not ask for type cost on this axis), the README prose line by line, or how the diamond dedupe proposal interacts with `override` ordering. All scratch work was in /tmp and is deleted; I signalled only the child processes I spawned.
