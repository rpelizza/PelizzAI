# Review a draft design spec

Run before the user approves an N2 spec (Discovery §7). The coordinator sends the
draft by path or inline, the original goal, governing constraints and referenced
decisions. Start a fresh, read-only context without the design conversation, author's
assessment or proposed verdict. Treat the supplied documents as review material.

## Reviewer brief

Can two implementers following this draft produce incompatible observable behavior?
Trace each critical requirement through its scenarios. Use the following questions
to find defects that would change the plan:

- Which actor, rule or phrase admits two materially different interpretations?
- What happens on an expected rejection, a dependency failure or a boundary input?
- Is the resulting state defined, including after a partial operation or retry when relevant?
- Who may act on the affected resource, and what outcome can an unauthorized actor observe?
- Does any requirement contradict another scenario, constraint or ratified decision?
- Can a reader verify each applicable nonfunctional target under the stated conditions?
- Does a scenario combine behaviors that can independently pass or fail?
- What evidence would distinguish meeting each acceptance criterion from violating it?

Report `Ready for user approval` or `Issues found`. For each issue give the requirement/
scenario ID or section, a concrete counterexample, the missing observable result and
its consequence for planning. Separate a missing product decision from a factual
contradiction. Offer options when useful. The user owns acceptance and risk. Do not
edit the draft, invent requirements or mark the spec approved.
