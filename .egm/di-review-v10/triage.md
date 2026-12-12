# Round 10 triage (autopilot)

Apply: ALT-1 ReadsAllKnown (CX-1 same goal), ALT-2 dedupe needs, ALT-4 callable Startable, NR-1 include declared-need sentence, NR-2 unbox buildKey, NR-3 kind, NR-4 UnmetNeeds + Disposers, NR-6 fix clauses in TypeErrors, NR-7 markSeen/leftToContainer, WL-1 generic Registry sentence, WL-2 brand check + docs, WL-3/CL-2 JSDoc + README, WL-4 TimeoutError, WL-5/6/7/8 + CL-1/3/4/5/6/7/8/9 + DX-1 + TS-1 limit README.
Declined: CX-2 drop disposable cleanup (added last round; WL-3 argues keep), CX-4 defensive try/catch, CX-5 ContainerOf fn form, NR-5 type-name scheme (churn), ALT-5 checks.ts split, TS-1 lazy deps view (spread of deps would lose keys; documented instead), TS-2/TS-3, DX-2/DX-3 override/run error position (parameter-position cost).
Escalate: ALT-3 factory signal per-key lifetime [BREAKING semantics]; escalations from rounds 8-9 still open (options-bag removal, /main merge, plain keyof override, group step).
