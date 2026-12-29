# Desktop result records

Optional `vX.Y.Z.json` records supplement the candidate's attached
`desktop-validation.json`. See [the desktop checklist](../linux-desktop-checklist.md).

Keep the exact candidate tag, source commit, checksum and CI run ID. Never invent
passes or reuse evidence for different bytes. Without a committed report, regular
publication uses the attached record. Untested cases are disclosed; known failed
cases block publication and require a documented passing retest to clear. Invalid
committed reports block publication instead of being ignored. Full physical
desktop qualification is tracked separately from regular release eligibility.
