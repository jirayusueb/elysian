# @elysian/di round 11 consolidated review (scores v11, before the v12 fixes)

Axis = mean of each persona's metrics on that axis (raw files `review/raw-*11.md`); same mapping as R6-R10.

| Axis           | R6  | R7  | R8  | R9  | R10 | R11 |
| -------------- | --- | --- | --- | --- | --- | --- |
| DX             | 7.4 | 7.3 | 7.8 | 7.8 | 7.6 | 7.7 |
| HX             | 7.3 | 7.3 | 7.5 | 7.8 | 7.3 | 7.0 |
| Naming         | 7.0 | 7.3 | 8.0 | 7.0 | 7.9 | 7.5 |
| Readable       | 7.0 | 7.0 | 7.0 | 7.0 | 6.5 | 6.5 |
| White label    | 7.5 | 8.5 | 8.0 | 8.0 | 8.3 | 8.0 |
| Interface      | 5.5 | 6.3 | 5.8 | 6.3 | 7.0 | 6.3 |
| Clarity        | 7.1 | 7.1 | 7.3 | 7.4 | 8.2 | 7.6 |
| Low complexity | 4.8 | 6.2 | 6.2 | 6.0 | 6.2 | 5.8 |
| Tree shaking   | 8.2 | 8.0 | 8.6 | 8.6 | 8.4 | 7.8 |
| Overall        | 6.9 | 7.2 | 7.4 | 7.3 | 7.5 | 7.1 |

R11 drop drivers: WL-extensibility 4 (vendor key clashes, no rename), TS-dead-code 6 (unused chain kept), CL-readme-structure 6 (502 lines, order).

## Digest

- `run(registry)` with needs buried the sentence at depth 5 (DX-1, ALT-1).
- `serve` disposable cleanup: identity rule leaked a `.value` and double-disposed a nested owned value (WL-3, CX-2).
- Abstract class got the wrong sentence (NR-2); `ContainerOf` of an async function was `never` (WL-9).
- Runtime include errors gave per-provider advice and "another copy" for `undefined` (WL-4, WL-5).
- README: `.value` fake vs `#private` (CL-1), useless union example (CL-2, CX-6), order and missing terms (CL-3, CL-5, NR-5).

Triage: `../triage.md`. Verification: `../verification_report.md`.

Used: 10 spawns, 1 round, 0 not run. Cap none.
