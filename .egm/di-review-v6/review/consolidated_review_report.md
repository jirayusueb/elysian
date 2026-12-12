# Consolidated review (round 6, v6 code, autopilot)

- **Target:** `packages/di` v6 (after the arena), untracked
- **Profile:** `code`, same 7 personas and metrics as rounds 1-5, preset `fast`
- **State:** triaged by the parent under autopilot. Reversals of earlier decisions are escalated, not applied.

## Digest

- Applied: ALT-1 inferred needs (deletes `Registry.module`), named start error, WL-1 class guard, NR-2 `unknownKey`, NR-3 `ServeCleanup`, NR-4 `Needs`/`Provides`, NR-5/6 internals, WL-8 `ContainerOf` sentence, README CL-1..5, DX-3 end-to-end example.
- Skipped: ALT-2 `start({ needs })` (new option; `start()` without it gives an unnamed "Expected 1 arguments" error).
- Escalated: CX-1 native errors (E5), CX-2 AsyncDisposableStack (E3), CX-3/CX-4 drop Startable/RunSource/stopTimeout, CX-6/WL-2 defer vs own and borrowed factories (E2), WL-3/4/6 generic extensibility and rename on include (E1), TS-1 function pipeline.

## Approximate axis scores for v6 (parent mapping of persona metrics)

| Axis           | Score |
| -------------- | ----- |
| DX             | 7.4   |
| HX             | 7.3   |
| Naming         | 7.0   |
| Readable       | 7.0   |
| White label    | 7.5   |
| Interface      | 5.5   |
| Clarity        | 7.1   |
| Low complexity | 4.8   |
| Tree shaking   | 8.2   |
| Overall        | 6.9   |

Used: 7 spawns, 1 round, 0 not run. Cap none.
