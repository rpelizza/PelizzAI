# Team composition: role catalog

Choose roles with boundaries that do not overlap. Common roles and the reasoning technique that usually serves them:

**Implementation roles are SPECIALISTS by area.** Name the role by area (e.g.,
`backend-implementer`, `frontend-implementer`, `data-implementer`) and paste into the briefing the
**COMPLETE** package of domain skills for that area from the catalog — not just the ones that seem
to apply to the specific task, but the role's entire area. A specialist who carries their whole area
decides boundaries with the context the history would have given, instead of reacting to a narrow
slice. Fronts remain **disjoint by file** (the anti-conflict invariant): the area defines the skill
package the member receives; it does not widen the files they may write.

| Role                          | Mandate                                                                    | Suggested primary technique |
| ----------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------- |
| Investigator / Researcher     | Gather evidence, map the code, test a specific hypothesis                  | Root Cause Analysis                             |
| Implementer (per front)       | Build a module/layer with its own, well-delimited files                    | Structured Decomposition                        |
| Specialized reviewer          | Audit under **one** lens (security, performance, tests, accessibility)     | Verification (or Critique and Refine)           |
| Devil's advocate / Refuter    | Try to **take down** the others' conclusions and implementations           | Refutation via Verification                     |
| Verifier / QA                 | Reproduce, run tests, check contracts and results                          | Verification (cross-check via independent runs) |
| Documenter                    | Consolidate findings, write the spec or final report                       | Evidence Synthesis                              |

Give each lens/hypothesis its own member — a single agent tends to anchor on one line of reasoning. Role diversity is what a team delivers and a single session does not.
