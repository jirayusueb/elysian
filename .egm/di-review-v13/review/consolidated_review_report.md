# @elysian/di round 13 consolidated review (scores v13, before the v14 fixes)

Axis = mean of each persona's metrics on that axis (raw files `review/raw-*13.md`); same mapping as R6-R12.

| Axis           | R6  | R7  | R8  | R9  | R10 | R11 | R12 | R13 |
| -------------- | --- | --- | --- | --- | --- | --- | --- | --- |
| DX             | 7.4 | 7.3 | 7.8 | 7.8 | 7.6 | 7.7 | 7.8 | 8.0 |
| HX             | 7.3 | 7.3 | 7.5 | 7.8 | 7.3 | 7.0 | 7.0 | 7.0 |
| Naming         | 7.0 | 7.3 | 8.0 | 7.0 | 7.9 | 7.5 | 7.8 | 7.0 |
| Readable       | 7.0 | 7.0 | 7.0 | 7.0 | 6.5 | 6.5 | 6.5 | 7.0 |
| White label    | 7.5 | 8.5 | 8.0 | 8.0 | 8.3 | 8.0 | 6.7 | 7.0 |
| Interface      | 5.5 | 6.3 | 5.8 | 6.3 | 7.0 | 6.3 | 6.3 | 6.3 |
| Clarity        | 7.1 | 7.1 | 7.3 | 7.4 | 8.2 | 7.6 | 7.6 | 7.6 |
| Low complexity | 4.8 | 6.2 | 6.2 | 6.0 | 6.2 | 5.8 | 5.4 | 5.2 |
| Tree shaking   | 8.2 | 8.0 | 8.6 | 8.6 | 8.4 | 7.8 | 8.6 | 8.2 |
| Overall        | 6.9 | 7.2 | 7.4 | 7.3 | 7.5 | 7.1 | 7.1 | 7.0 |

DX-errors reached 6/6 naming the fix for the first time. Naming fell on internal diagnostics names (raised R10, R12, R13; applied in v14).

## Digest

- Interface: two stop channels that disagree (`stop(error)` vs `signal.abort(error)` silently 0); `Startable` exported but unused (WL-2, NR-2, CL-6, DX-2).
- Container type carries the dispose right, so deps objects do not fit app code typed `ContainerOf` (ALT-2).
- Declared needs told "is read" (NR-1); override typo sentence vs listed keys (CX-5).
- README: Terms after Quickstart, Advanced blocks inside the path, "factory" overloaded, child recipe leaked internals (CL-1..3, WL-1).

Triage: `../triage.md`. Verification: `../verification_report.md`.

Used: 11 spawns, 1 round, 0 not run. Cap none.
