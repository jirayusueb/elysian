# @elysian/di round 12 consolidated review (scores v12, before the v13 fixes)

Axis = mean of each persona's metrics on that axis (raw files `review/raw-*12.md`); same mapping as R6-R11.

| Axis           | R6  | R7  | R8  | R9  | R10 | R11 | R12 |
| -------------- | --- | --- | --- | --- | --- | --- | --- |
| DX             | 7.4 | 7.3 | 7.8 | 7.8 | 7.6 | 7.7 | 7.8 |
| HX             | 7.3 | 7.3 | 7.5 | 7.8 | 7.3 | 7.0 | 7.0 |
| Naming         | 7.0 | 7.3 | 8.0 | 7.0 | 7.9 | 7.5 | 7.8 |
| Readable       | 7.0 | 7.0 | 7.0 | 7.0 | 6.5 | 6.5 | 6.5 |
| White label    | 7.5 | 8.5 | 8.0 | 8.0 | 8.3 | 8.0 | 6.7 |
| Interface      | 5.5 | 6.3 | 5.8 | 6.3 | 7.0 | 6.3 | 6.3 |
| Clarity        | 7.1 | 7.1 | 7.3 | 7.4 | 8.2 | 7.6 | 7.6 |
| Low complexity | 4.8 | 6.2 | 6.2 | 6.0 | 6.2 | 5.8 | 5.4 |
| Tree shaking   | 8.2 | 8.0 | 8.6 | 8.6 | 8.4 | 7.8 | 8.6 |
| Overall        | 6.9 | 7.2 | 7.4 | 7.3 | 7.5 | 7.1 | 7.1 |

Plateau: overall 7.1-7.5 for five rounds. The remaining gains sit in escalated, contract-level choices (run source shape, Startable, stop form), not in local fixes.

## Digest

- DX: override and wrong-type errors lacked a fix clause (DX-1, DX-2).
- Interface: `run` accepts three source shapes (ALT-1, CX-1); serve-must-settle unstated (WL-3).
- White label: vendor need-name clashes need a child container, undocumented (WL-1); diamond include fails (WL-4).
- Readability: redundant `WithoutRepeats`, uncommented idioms, constructor hover (NR-2, NR-4, NR-7).
- Docs: raw-key recipe did not work (CL-1), no TS version (CL-2), long paragraphs (CL-9).

Triage: `../triage.md`. Verification: `../verification_report.md`.

Used: 10 spawns, 1 round, 0 not run. Cap none.
