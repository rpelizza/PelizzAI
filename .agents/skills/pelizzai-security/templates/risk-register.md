# Risk register — PelizzAI

> The security risks the owner knowingly accepted, each with an expiry date. Created on the first
> acceptance; versioned with the project. Every security review and security verdict reads the
> entries that cover the surfaces it touches (`pelizzai-security` → "Risk acceptance").
>
> An entry exists only on the user's explicit answer in chat — never inferred, never written on
> an agent's own judgment. It is written before the seal, so it is reviewed delivery content. An
> entry past its `expires` date no longer holds: the finding blocks again in the next review that
> touches the same surface, and the reviewer checks the date.

## Entries

<!-- One block per accepted risk, newest first. Copy the block below. Renewing an expired entry is
     a new acceptance by the user, with a new date — never an edit of the old date. -->

### <id> — <short title>

- finding: <category + severity + file:line>
- risk: <what is accepted, in one sentence>
- accepted by: <the user's explicit answer in chat — who, when>
- reason: <why it is accepted now>
- mitigation: <what limits the exposure meanwhile>
- expires: <YYYY-MM-DD>
- covers: <surface and paths this acceptance applies to>
