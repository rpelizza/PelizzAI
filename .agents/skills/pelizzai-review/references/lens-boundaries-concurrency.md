# Lens — boundaries and concurrency

Pasted into the reviewer's `{LENSES}` slot **only when the diff carries one of the signals below**
(`SKILL.md` → "Lenses by signal"). It exists because these defects pass every happy-path test and
every read-through of the code against itself: they live in the inputs the code never saw, the
order it never assumed, and the failure it never imagined. A general review does not look there
unless told to.

## Signals that trigger it

- A loop, slice, pagination, index arithmetic, a limit, a threshold, or a comparison operator.
- Input that can be null, empty, missing, oversized, or malformed.
- Shared mutable state, a cache, a queue, a lock, a transaction, or an async/parallel path.
- A retry, timeout, webhook, job, event handler, or any call that crosses a process or network.
- A write that is split across steps or systems (a step can succeed while a later one fails).

## What to look for

- **Limits and emptiness:** the first, last, zero, one, and many cases; null versus empty versus
  absent; the largest value the type or payload can hold.
- **Off-by-one:** inclusive versus exclusive bounds, `<` versus `<=`, length versus last index.
- **Ordering:** does the result depend on an order nothing guarantees (map iteration, unordered
  query, event arrival, clock)?
- **Races:** two actors reading then writing the same state; check-then-act without a guard;
  a read that can see a half-written state.
- **Idempotency:** what happens if this runs twice — a retry, a duplicate delivery, a double click?
- **Retries and timeouts:** is every external call bounded? Does a retry amplify load or repeat a
  side effect? Is the backoff finite?
- **Partial failure:** if step 2 of 3 fails, what state is left behind, and who cleans it up? Is
  the error surfaced or swallowed?

## How to report

Name the concrete input or interleaving that breaks it (the value, the order, the second call),
with `file:line`. A boundary you could not exercise is UNVERIFIED, not clean. Siblings count: when
you find one defect, look for the same pattern in the same function family, callers, and parallel
branches.
