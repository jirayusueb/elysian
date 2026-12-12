# @elysian/di round 14 consolidated review (scores v14, before the v15 fixes)

Axis = mean of each persona's metrics on that axis (raw files `review/raw-*14.md`); same mapping as R6-R13.

| Axis           | R6  | R7  | R8  | R9  | R10 | R11 | R12 | R13 | R14 |
| -------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DX             | 7.4 | 7.3 | 7.8 | 7.8 | 7.6 | 7.7 | 7.8 | 8.0 | 7.5 |
| HX             | 7.3 | 7.3 | 7.5 | 7.8 | 7.3 | 7.0 | 7.0 | 7.0 | 7.0 |
| Naming         | 7.0 | 7.3 | 8.0 | 7.0 | 7.9 | 7.5 | 7.8 | 7.0 | 8.0 |
| Readable       | 7.0 | 7.0 | 7.0 | 7.0 | 6.5 | 6.5 | 6.5 | 7.0 | 7.5 |
| White label    | 7.5 | 8.5 | 8.0 | 8.0 | 8.3 | 8.0 | 6.7 | 7.0 | 7.0 |
| Interface      | 5.5 | 6.3 | 5.8 | 6.3 | 7.0 | 6.3 | 6.3 | 6.3 | 6.3 |
| Clarity        | 7.1 | 7.1 | 7.3 | 7.4 | 8.2 | 7.6 | 7.6 | 7.6 | 7.8 |
| Low complexity | 4.8 | 6.2 | 6.2 | 6.0 | 6.2 | 5.8 | 5.4 | 5.2 | 6.0 |
| Tree shaking   | 8.2 | 8.0 | 8.6 | 8.6 | 8.4 | 7.8 | 8.6 | 8.2 | 8.4 |
| Overall        | 6.9 | 7.2 | 7.4 | 7.3 | 7.5 | 7.1 | 7.1 | 7.0 | 7.3 |

DX-errors fell to 4/6 because the plain-`keyof` override (R13) reads as raw tsc to a newcomer; R12 asked for the sentence, R13 removed it. That item oscillates; kept as is.

## Digest

- Blocker: with `strictNullChecks` off every key failed with the generic-registry sentence (WL-1).
- Soundness: exported `Startable` accepted a registry with needs (CX-2, WL-2); `Serve<ContainerOf>` did not compile (NR-1); `run` without a signal hung (CL-3, WL-3).
- README: Terms and two matrices before the first code (CL-1, CX-3, DX-3); End to end contradicted the declared-needs advice (CL-2); order rule never explained (ALT-1).
- Order-free redesign prototyped and refuted by dispose order (ALT-2).

Triage: `../triage.md`. Verification: `../verification_report.md`.

Used: 10 spawns, 1 round, 0 not run. Cap none.
