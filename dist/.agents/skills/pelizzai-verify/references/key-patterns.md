# Verification patterns — worked examples

Read when you need a concrete model of what counts as evidence versus assertion for a common
claim (tests, regression test, build, requirements, subagent delegation). The matrix in
`SKILL.md` §Proof by effect picks the proof; these are the claims where the lying happens most
often.

```text
Tests:
✅ [run the command] [see: 34/34 pass] "All tests pass"
❌ "It should pass now" / "Looks correct"

Regression test (TDD red-green):
✅ RED recorded before the fix with its `kills:` line and the defect's evidence → Run (passes now)
✅ no RED on record: Write → Run (passes) → Revert the fix → Run (MUST FAIL) → Restore → Run (passes)
   record the rejected implementation as `kills:`; the post-revert failure must be the expected
   defect, not an unrelated error (a red for the wrong reason proves nothing)
❌ "I wrote a regression test" (without the red-green cycle)

Build:
✅ [run the build] [see: exit 0] "Build passes"
❌ "The linter passed" (a linter does not verify compilation)

Requirements:
✅ Re-read the plan → build a checklist → verify each item → report gaps or completion
❌ "The tests pass, phase complete"

Subagent delegation:
✅ Subagent reports success → check the git diff → verify the changes → report the REAL state
❌ Trusting the subagent's report
```
