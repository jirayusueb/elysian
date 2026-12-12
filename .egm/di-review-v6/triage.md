# Round 6 triage (autopilot)

Apply: ALT-1 inferred needs (delete Registry.module; read-before-provided order error) -> fixes NR-1, NR-10, CL-3, WL-5 (diamond), DX repeated needs.
Apply: start guard names the unmet keys (ALT-2 start({needs}) skipped: new option, "Expected 1 arguments" errors).
Apply: WL-1 class guard rejects any / iterable deps and optional keys nothing provides.
Apply: NR-2 missingKey->unknownKey; NR-3 StopServing->ServeCleanup + run internals; NR-4 Needs/Provides params; NR-5/6/7/9 internals; WL-8 ContainerOf sentence.
Escalate (reverse user/earlier decisions): CX-1 native errors (E5), CX-2 AsyncDisposableStack (E3), CX-3/CX-4 drop Startable/RunSource/stopTimeout, CX-6/WL-2 defer vs own / borrowed factory (E2), WL-3/4/6 generic extensibility, rename on include (E1), TS-1 function pipeline.
