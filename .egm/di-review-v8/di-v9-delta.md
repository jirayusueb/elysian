# @elysian/di v9 changes (source final: read packages/di/src/*.ts)

1. Readers are checked against provided keys only. Two readers of the same unprovided key intersect their types: a reader wanting `Db` after a reader wanting `Pick<Db, "q">` is no longer an error; the host must satisfy both. A declared need `new Registry<{ db: number }>()` read as `Db` by a class is no longer an error at the class; the host gets it (it must provide `number & Db`). Type-check is ~9x cheaper on need-adding chains (60 steps: 97k instantiations, 0.04 s).
2. New class sentences:
   - positional class instance: `.class("db", Db).class("p", Positional /* constructor(db: Db) */)` -> `"db would be the whole argument of p: take a deps object ({ db: ... })"` (only when the value is provided; otherwise Db's members still become needs)
   - all-optional deps (options bag), even when the keys are provided: `"a class whose deps are all optional is an options bag: wrap it in factory()"`
   - mixed required + optional key nothing provides: unchanged `"<k> is optional and not provided: wrap the class in factory()"`
3. Changed sentences:
   - missing need: `"<k> is read but never provided: provide it before its reader, or include() this module in a host that provides it"`
   - providing a key already read (or declared): `"<k> is read before it is provided: provide it before its first reader, or leave it to the host"` (was `... move it up`)
   - a declared index-signature need (`new Registry<Record<string, number>>()`) no longer blocks later keys.
4. `ContainerError` `aborted`: `key` is now the key whose build was running when the abort was seen (a factory that ignored the signal), or `undefined` when start was aborted before the first key. Was: the next key not built.
5. `runMain`: keeps the process alive until the run stops (Node exited 13 when `serve` held no handle, skipping cleanup and dispose). A forced exit (`stopTimeout` elapsed, or a second signal) now reports an Error through `onError` (default `console.error`) before exit 1: `stop took longer than stopTimeout (N ms)` / `second SIGTERM while stopping`. `RunMainOptions` extends `Pick<RunOptions, "onError">`.
6. `Container<Provides>` (param renamed). Type-alias comments are JSDoc now, so the published `.d.ts` keeps them.
