# Lens — data and migration

Pasted into the reviewer's `{LENSES}` slot **only when the diff carries one of the signals below**
(`SKILL.md` → "Lenses by signal"). It exists because data changes are the one kind of defect that
code review of the new state cannot see: the damage is in the data that already exists, in the
version still running during rollout, and in the change that cannot be undone.

## Signals that trigger it

- A schema change, migration, or backfill; a new, changed, or dropped column, table, or index.
- A change to a stored, serialized, or exchanged format (file, message, cache key, API payload).
- A delete, truncate, overwrite, or bulk update of existing records.
- A change in how existing data is read, interpreted, or defaulted.

## What to look for

- **Reversibility:** is there a rollback path, and does it work after new writes have happened?
  If the change cannot be undone, is that stated and accepted?
- **Existing data:** does it hold for rows created before this change — nulls, legacy values,
  duplicates, orphans? Is a backfill needed, bounded, and re-runnable?
- **Index and lock cost:** can the migration lock a hot table or scan it whole? Is the index
  built without blocking writes where the store supports it?
- **Compatibility, both directions:** can the old code run against the new data (rolling deploy,
  rollback) and the new code against the old data? Is there an order of steps that keeps both safe?
- **Destructive operations:** what exactly is removed or overwritten, is it recoverable, and is
  it gated by an explicit confirmation or a backup?
- **Consumers:** who else reads this data or format (jobs, reports, other services, exports)?

## How to report

Name the concrete dataset or state it breaks on (the legacy row, the in-flight deploy), with
`file:line`. A migration you could not run is UNVERIFIED. Siblings count: check the other
migrations, readers, and writers of the same data for the same gap.
