# Receiving review feedback (technical rigor, not performance)

Depth behind `pelizzai-review` §Receiving review feedback — how an author acts on feedback received
from a reviewer, a user, or a PR thread.

```text
Response pattern: READ → UNDERSTAND (restate the requirement or ask) → VERIFY against the code →
ASSESS (is it technically correct for THIS project?) → RESPOND (technical acknowledgement or
grounded push back) → IMPLEMENT one item at a time, testing each one.

Skip the performed agreement ("you're absolutely right", "great point", thanking): it stands in for
verifying the feedback, and the fix itself shows you listened.

Do not implement before verifying. Do not implement partially while items remain not understood
(ask for clarification of ALL of them first — items may be related).
WHEN you fix it: "Fixed. [what changed]" — and the code shows you listened.
YAGNI: if the reviewer suggests "implementing it properly", grep the real usage; if it is unused, propose removing it.
Push back when: it breaks something existing, the reviewer lacks full context, it violates YAGNI, it is incorrect for the stack,
       or it conflicts with a user architecture decision.
Cannot verify? Say: "I cannot verify this without [X] — investigate / ask / proceed?"
On a GitHub PR, reply in the inline comment THREAD.
```
