# Final branch review — reuse exception, range documents, standalone reviews

Depth behind `pelizzai-review` §Final branch review. SKILL.md keeps the verdict rules (three
verdicts, what blocks completion, a fix reopens the review); this file holds the rest.

Reuse exception (narrow, and never the default path): a plan of **a single bounded task**,
with `read-only` or `write-local` effect, low risk, with no
findings and no later content mutation may treat the task's review as the final review when
the post-commit tree SHA is exactly the reviewed candidate tree SHA. Keep the checks, checklist, and
Verification. If even **one** of these items is missing — `write-shared`/production effect,
medium/high risk, sensitive surface (security, data, migration, public contract),
multiple tasks, a later overlay/fix, compaction without evidence, or any doubt — the
normal final review becomes mandatory again. The exception exists to avoid duplicating a provably
identical review, not to waive the final validation — and it never waives the security verdict:
the task review did not return one, so it is still produced over the final range: dispatch
`references/code-reviewer.md` to an independent reviewer asking only for the `### Security
verdict` block, with the slots filled. If that verdict finds a sensitive surface, the exception
falls and the normal final review applies.

**The range includes its documents.** The spec, plan, and any domain skill or doc changed in the
range are part of what is reviewed, not background: a document is a set of claims about the code,
and a stale or invented one misleads every later session. The quality reviewer checks that each
pointer a changed document cites (file, symbol, section, link) exists, and flags any contradiction
between a document and the code. The proof bar for a document that asserts code behavior is the
domain-skill/doc row of `pelizzai-verify` → verification table — pointers resolved and the cited
excerpt read against the claim; it is not repeated here.

**Standalone change review** (a bug outside a plan, or a tweak reclassified before the commit): use
`review-package --working-tree` (staged + unstaged + untracked) and apply the
**quality/evidence** rubric with the `Verification` block, **without** the per-task / final-review /
circuit-breaker machinery.

A valid quick-fix does not enter this procedure. If the diff raises the risk, reclassify through the
router and apply the new route's review before the commit.

**Standalone review track:** recommend the scope derived from the request and from Git — working
tree, `<BASE>..<HEAD>` range, and PR are materially different interpretations. An ambiguous scope
is a material gap: close it via `pelizzai-interview`; proceed without
asking only when a single plausible reading exists. Apply the quality lens + Verification. This track is read-only and
creates no state. A Critical finding is not fixed inside the review: it becomes a new bug/tweak
track via the router; the remaining findings are handed to the user for decision.

When the user authorizes **applying** the findings, apply the ones they authorized — **all of them**
(Critical, Important, and Minor: must/should/nice) unless they scoped the authorization — in one
consolidated dispatch, not only the Criticals; a roll-up nobody fixes is a silent discard, and a
finding the user excluded stays excluded. Each finding that becomes a write follows the router's route
(quick-fix/tdd/debugging) and, after the fixes, **reopen the review** over the new content — "I
already reviewed before the fix" does not count.
