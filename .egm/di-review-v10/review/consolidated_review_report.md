# @elysian/di round 10 consolidated review (scores v10, before the v11 fixes)

Axis = mean of each persona's metrics on that axis (raw files `review/raw-*10.md`); same mapping as R6-R9.

| Axis           | R6  | R7  | R8  | R9  | R10 |
| -------------- | --- | --- | --- | --- | --- |
| DX             | 7.4 | 7.3 | 7.8 | 7.8 | 7.6 |
| HX             | 7.3 | 7.3 | 7.5 | 7.8 | 7.3 |
| Naming         | 7.0 | 7.3 | 8.0 | 7.0 | 7.9 |
| Readable       | 7.0 | 7.0 | 7.0 | 7.0 | 6.5 |
| White label    | 7.5 | 8.5 | 8.0 | 8.0 | 8.3 |
| Interface      | 5.5 | 6.3 | 5.8 | 6.3 | 7.0 |
| Clarity        | 7.1 | 7.1 | 7.3 | 7.4 | 8.2 |
| Low complexity | 4.8 | 6.2 | 6.2 | 6.0 | 6.2 |
| Tree shaking   | 8.2 | 8.0 | 8.6 | 8.6 | 8.4 |
| Overall        | 6.9 | 7.2 | 7.4 | 7.3 | 7.5 |

## Digest

- Type cost: unannotated-deps guard ran the expensive test first (ALT-1, CX-1); `Needs` repeated keys (ALT-2).
- Bugs: static-`start` class passed to `run` failed (ALT-4); two package copies crash in `include` (WL-2); generic `Registry<any, any>` got a false "already provided" (WL-1); include sentence wrong for declared needs (NR-1).
- Readability: boxed `buildKey`, two `Provider` booleans, alias names in errors (NR-2/3/4).
- README: no quickstart, Terms carries rules, stale Limits number, `.value` disposable from `serve` closed by nobody.

Triage: `../triage.md`. Verification: `../verification_report.md`.

Used: 10 spawns, 1 round, 0 not run. Cap none.
