| id                   | brief                                 | status   | verdict                        |
| -------------------- | ------------------------------------- | -------- | ------------------------------ |
| ArenaLean            | lean chain, platform ERM              | returned | 106 LOC, 1229 B, 30 pass       |
| ArenaGraph           | record graph, any order               | returned | 305 LOC, 3409 B, 29 pass       |
| ArenaDeps            | chain, container=deps, inferred needs | returned | 383 LOC, 3213 B, 38 pass       |
| DxConsumer5          | compare A-D                           | returned | pick D                         |
| NamingReadability5   | compare A-D                           | returned | pick B; then-key hang in B C D |
| WhiteLabelInterface5 | compare A-D                           | returned | pick A; then-hijack B C D      |
| Simplicity5          | compare A-D                           | returned | pick B; C blocker              |
| TreeShaking5         | compare A-D                           | returned | pick B                         |
| ZeroContextReader5   | compare A-D                           | returned | pick D; C refused              |
| RadicalAlternatives5 | compare A-D                           | returned | pick D + grafts                |
| DiTests6             | tests to v6                           | returned | 104 pass                       |
| DiReadme6            | README v6                             | returned | 299 lines                      |
| ExampleMigration6    | example to v6                         | returned | 71 pass                        |
| FinalReviewer6       | hard findings on v6                   | spawned  |                                |
