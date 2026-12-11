# PelizzAI

An engineering harness for coding agents, with Claude Code and Codex as the primary runtime
targets. Cursor and other clients can consume the portable instructions; capabilities differ.

You clone it, copy `dist/` into your project (or run the export), and the agent starts working with
process: it reads your actual stack, writes rules specific to your project, isolates before
writing, proves what it delivers, and **stops to ask whenever the decision is yours**.

The rule that organizes everything else:

> **The harness classifies, reasons, investigates, and recommends. You decide the product.**
> Every gap that appears along the way — an ambiguous requirement, a UX choice, an undefined
> interface contract — stops the work and comes back to you as a question. Convention, defaults,
> or "reasonable inference" do not substitute for your answer, even when the choice looks obvious
> and reversible.

**Requirements:** none to install by copying `dist/`. Node.js 18+ for the scripts (export,
sync, hooks); PowerShell 7+ only for the `.ps1` wrappers on Windows. No dependencies are
installed: the harness is Markdown plus portable scripts. Skill validation includes the pinned
JS-YAML 4.1.1 parser and its MIT license in `scripts/vendor/`; no npm install is required.

---

## How it works, in 30 seconds

```mermaid
flowchart TD
    A["Install the harness in your project<br/>(copy of dist/ or the export)<br/>and open the agent inside it"] --> B{"Does the project<br/>already exist?"}
    B -- "yes" --> D["you type: bootstrap"]
    B -- "no, from scratch" --> E["describe the product<br/>→ discovery → approved spec"]
    D --> F["reads the REAL stack: lockfiles,<br/>versions, code conventions"]
    E --> F
    F --> H["proposes YOUR project's domain skills,<br/>grounded in the docs of the version you use"]
    H --> I{"do you approve<br/>the set?"}
    I -- "adjust" --> H
    I -- "yes" --> K["catalog and profile written to pelizzai/<br/>From here on: just ask for tasks."]
```

`bootstrap` is the only command there is. After it, you work by asking for things in natural
language; the harness classifies each request and recommends the route.

---

## Installation

### No command line: copy `dist/`

The `dist/` folder is the harness ready for consumption: core skills (`.claude` and `.agents`),
hooks, the Cursor adapter (`.cursor`), scripts, and the three entrypoints (`CLAUDE.md` already in
the consumer version, `AGENTS.md`, `GEMINI.md`) — without the source-repo sentinel and without the
harness's development files.

1. Download the repository (clone or "Download ZIP" on GitHub).
2. Copy **the contents** of `dist/` into the root of your project — Ctrl+C, Ctrl+V, done.
3. Open the agent in the project and type `bootstrap`.

To **update** later, use the export below. Copy-over can overwrite local customizations and
does not validate the installation; reserve copying for a fresh installation.

### With a command line: install and update are the same command

From the PelizzAI source repo, point at your project — run it again whenever you want the new
version.

```bash
# Portable (any system with Node.js 18+)
node scripts/sync-harness.mjs --export-consumer /path/to/your-project
```

```powershell
# Windows
pwsh scripts/sync-harness.ps1 -ExportConsumer C:\path\to\your-project
```

```bash
# macOS / Linux
bash scripts/sync-harness.sh --export-consumer /path/to/your-project
```

This copies the core skills, the hooks, the Cursor adapter, and the useful scripts, generates the
consumer's `CLAUDE.md`, and validates the mirrors — **without touching** your domain skills, your
`pelizzai/`, or your `settings.json`. Both paths run the exact same payload routine; what the
export adds over the copy:

| | copy `dist/` | `--export-consumer` |
| --- | --- | --- |
| requirement | none | Node 18+, run from the source repo |
| removes core skills discontinued upstream | no (copy-over) | yes, and names each one |
| runs the sync validation inside your project | no | yes |
| records delivered hashes and refuses conflicting local edits | receipt included, no preflight | yes, before replacement |
| preserves domain skills, `pelizzai/`, `settings.json` | yes | yes, by contract |
| registers hooks | never | optional, `--install-hooks` |

### Validate integration with the consumer

Before updating, inspect the read-only preflight (PowerShell wrapper: `-Preflight`):

```bash
node scripts/sync-harness.mjs --export-consumer /path/to/your-project --preflight
```

It checks payload ownership and lists new, updated and unchanged tooling paths plus root-level
lint/format configuration names. Normal export prints the same tooling inventory before writing.
Neither command executes consumer configuration nor changes its lint policy. Export success
proves harness delivery and parity; **consumer integration remains unverified** until its real
lint/format checks pass. Run those checks without auto-fix before committing the update, including
fresh installations copied from `dist/`.

Projects that lint `scripts/` should separate managed harness files from product scripts. For
example, in an ESLint flat config, an ignores-only object can follow the receipt automatically:

```js
import { readFileSync } from 'node:fs';
const receipt = JSON.parse(readFileSync(new URL('./scripts/pelizzai-installation.json', import.meta.url), 'utf8'));
const harnessScripts = Object.keys(receipt.files).filter(path => path.startsWith('scripts/'));
// Add { ignores: harnessScripts } to the existing config array.
```

Review this change against the consumer's actual ESLint version/config; other formatters need
their own exact-path exclusions. Do not ignore all `scripts/**`, disable product rules, or format
vendored/managed files to pass a consumer check. Report a harness defect upstream instead.

In your project's `CLAUDE.md`/`AGENTS.md`/`GEMINI.md` the harness owns only a **managed block**
(`<!-- pelizzai:begin -->` … `<!-- pelizzai:end -->`); everything you wrote outside it survives
every update.

`scripts/pelizzai-installation.json` records normalized content hashes for distributed skills,
hooks and scripts. Export refuses a conflicting local edit, including an extra reference inside
a core skill. Legacy installations without a receipt must first be compared and reconciled:
different existing files are unowned, not permission to overwrite. The receipt establishes
delivery ownership, not behavioral quality or host hook trust. Keep custom entrypoint text
outside the managed block. There is no forced-update option.

> **Never copy the repository root by hand** — manual copying is what `dist/` is for. What sets
> the source repo apart from a consumer is a single sentinel, `scripts/pelizzai-source-repo.txt`.
> Copying the root would carry it along and promote your project to source repo by mistake — with
> a mute bootstrap, disabled runtime, and half a writegate. `dist/` and `--export-consumer`
> exclude the sentinel by contract.

### Hooks: copied, never enabled without you

Hooks are **opt-in** for Claude Code and Codex. `--install-hooks` selects Claude Code for
backward compatibility; use the installer explicitly for Codex:

- enable them along with the installation, adding `--install-hooks` (or `-InstallHooks`);
- leave it to the first task that writes something: `pelizzai-onboard` checks, recommends, and asks
  once, one hook at a time.

```bash
node scripts/install-hooks.mjs --check                  # check only
node scripts/install-hooks.mjs --only cadence,guardrails # install the ones you choose
node scripts/install-hooks.mjs --remove                 # remove only the PelizzAI hooks
node scripts/install-hooks.mjs --platform codex --only writegate,guardrails,session-start
node scripts/install-hooks.mjs --platform codex --check
```

The installer is idempotent and preserves hooks, permissions, and any other fields that already
exist in `.claude/settings.json` or `.codex/hooks.json`. Check validates event/matcher coverage,
including `apply_patch` on Codex. A partial opt-in is valid; a present hook in the wrong event
is not. Codex registration requires Git and installation at the checkout root. Commands resolve
the active Git root when invoked, including from a subdirectory, and contain no machine path.
The same registration can travel with a clone or worktree. Git and Node must be on the host's PATH.
To migrate an older absolute-path registration, rerun the installer with the same accepted
`--only` list; other hooks remain intact. `--check --only <ids>` detects the old registration
until migrated. Plain `--check` inventories nonstandard registrations without declaring them portable.

**Claude Code: Bash and PowerShell.** The shell hooks (`guardrails`, and the shell registration of
`writegate`) use the matcher `Bash|PowerShell`, so they cover both shell tools. The
`Write|Edit|MultiEdit|NotebookEdit` group is unchanged, and Codex keeps `Bash` and `apply_patch`.
The PowerShell tool needs Claude Code 2.1.84 or later. On Windows with it enabled, PowerShell is the
primary shell, and without Git Bash the Bash tool is not registered at all, so a `Bash`-only
registration never fires there; on Linux, macOS and WSL the tool is opt-in
(`CLAUDE_CODE_USE_POWERSHELL_TOOL=1` and `pwsh` on the PATH). The guarantee is enforced in Claude
Code only; no other tool changes. The `.ps1` hook variants still require PowerShell 7+.

**Migrating an older Claude Code install** (registered with matcher `Bash` only): run
`node scripts/install-hooks.mjs --check`; if it reports missing coverage, run the installer again
with the same hooks. The reinstall moves the PelizzAI handlers to the `Bash|PowerShell` group
without duplicating them, and a handler of your own that sat in the old `Bash` group stays there.
`--remove` clears both forms and leaves your handlers alone. `--check` recognizes only the `.mjs`
registrations the installer writes: if you registered the `.ps1` variants by hand, change their
matcher from `Bash` to `Bash|PowerShell` yourself.

The PowerShell modes are best-effort, like the Bash ones. The lists below are examples, not the
full inventory: each hook's header is the complete list of gaps. The `writegate` does not follow,
for example, .NET calls, `Invoke-Expression`, nested interpreters (`pwsh -Command`, `cmd /c`,
`bash -c`), a command held in a variable, a script run by path, an untracked `Set-Location`,
parameter abbreviation, splatting or `Start-Process`. The `guardrails` do not read, for example, a
command or flag held in a variable or resolved at run time, splatting, `-EncodedCommand`, `ssh`,
`node -e`, `python -c`, quoting nested more than one level, or text piped into an interpreter more
than 16 pipeline elements back. They also block by design, fail-closed, a pipeline that only
mentions a dangerous command while feeding an interpreter.

**Registered is not running.** Codex also requires project trust and review of the current hook
definitions; inspect `/hooks` in the CLI. The installer never grants or bypasses trust. Verify
dispatch in the actual client before claiming enforcement. See the official
[Codex hooks contract](https://learn.chatgpt.com/docs/hooks) and
[Claude Code hooks reference](https://code.claude.com/docs/en/hooks).

Historical Claude trigger evidence: in an earlier A/B, the same harness and the same
fixture scored **4/7 without hooks and 7/7 with them**. The injected phrases are identical to what
the entrypoint already says — the mechanism is the channel, not the content.

### `pelizzai doctor`: is this project's harness sound?

```bash
node scripts/pelizzai.mjs doctor                 # human-readable report for the current Git root
node scripts/pelizzai.mjs doctor --json          # same report, machine-readable
node scripts/pelizzai.mjs doctor --project <root>
```

Read-only. It reports the mode (`source` when `scripts/pelizzai-source-repo.txt` exists,
`consumer` otherwise), the Node, Git and Claude Code versions, and, for each of the four hooks,
whether the `.mjs` and `.ps1` files exist and match the installation receipt
(`scripts/pelizzai-installation.json` in a consumer; the one the sync writes to
`dist/scripts/pelizzai-installation.json` in the source repo, where a mismatch means `dist/` is
stale and the fix is to run the sync). Whether a hook is registered comes from
`.claude/settings.json`, and the result of `node scripts/install-hooks.mjs --check` is reported
as the registration check. That check looks only at the settings; the doctor is what notices a
registered hook whose file was deleted or edited.

A problem (exit 1, each with a one-line fix) is a registered hook whose file is missing, a hook
file that differs from the receipt, a missing or unreadable receipt, a failing installer check, or
a `pelizzai/config.yml` that is not valid YAML (it does not parse, repeats a key, or the root is
not a mapping). An empty file, or one with only comments, is an empty mapping; an explicit null
(`null` or `~`) is not. A `risk` section with an unknown key or a wrong type is not this check:
`pelizzai risk` exits 2 and names the key. A hook that is not registered is optional, never a problem, and
neither is `claude` missing from the PATH. Exit 2 means wrong usage or an unusable environment
(Node below 18, Git missing or below 2.31, the first with `rev-parse --path-format`). A hook file, or `.claude/settings.json`, that leaves the project root
through a link is reported and never read (the installer check is not run on such settings), and a
hook path that cannot be read, such as a directory, is a problem rather than a crash. A registered
`.ps1` hook (written by hand; the installer registers `.mjs`) whose file is missing counts like a
missing `.mjs`.

### `pelizzai risk`: how risky is this change?

```bash
node scripts/pelizzai.mjs risk                          # the working tree against HEAD, untracked files included
node scripts/pelizzai.mjs risk --diff main..HEAD        # a committed range, as git diff takes it
node scripts/pelizzai.mjs risk --files src/a.ts src/b.ts   # these files, relative to the project root
node scripts/pelizzai.mjs risk --signal nontrivial-rollback   # a signal only the caller can know (repeatable)
node scripts/pelizzai.mjs risk --json --project <root>
```

Read-only. It answers N0, N1 or N2 from what can be seen in the change, never from what it means.
The rule: **any signal is N2**; no signal and at most 1 file and 50 changed lines is **N0**;
anything else is **N1**. An N0 always comes back with `callerMustConfirm: ["declared verification",
"trivial rollback"]`: the script cannot see either, so the caller confirms both before treating
the change as N0 (that is the only thing it leaves to the caller, and only for N0). The JSON is
`{ level, signals: [{ id, source, evidence }], counts: { files, lines }, thresholds: { maxFiles,
maxLines }, callerMustConfirm }`; `source` is `path` (a built-in word or glob matched), `config`
(only a rule of the project's `config.yml` matched), `manifest` (read from a manifest or from the
repository), or `declared` (by `--signal`). There is one entry per signal, and `evidence` is the
paths behind it. Exit 0 whenever it could classify (the level is the answer, not the exit code);
exit 2 for wrong usage, a range Git rejects, a directory with no Git repository (except for
`--files`), or an invalid `pelizzai/config.yml`. The result decides nothing by itself: no skill
or hook consumes it yet, and a downgrade is the user's decision, recorded in the task.

**What counts.** *Files* are the changed paths and *lines* are added plus deleted, from `git diff
--numstat` against `HEAD` (staged and unstaged together; a repository with no commit is compared
with the empty tree). A file that Git does not track counts its own lines (a last line without a
newline counts; the count streams, so a file of any size is counted, and a regular file that cannot
be read can never make an N0); a binary file counts as a file with no lines. Renames are not followed (a rename
is a delete plus an add). With `--files`, a tracked file counts its diff against `HEAD`, an
untracked one its own lines, and a path that does not exist or is unchanged counts as a file with
no lines; paths are relative to the project root, a `..` that leaves it (or a directory) is exit 2,
and a name is a literal name, never a Git pathspec (on a case-insensitive filesystem a mis-cased
name is resolved to the name on disk). With `--diff <range>`, only the committed range is read:
the working tree and untracked files are not part of it, and the range must contain `..` or `...`
(`main..HEAD`); a single revision such as `HEAD` is exit 2, because Git would compare it with the
working tree. `--project` may be a
subfolder of a repository; paths are then relative to it. The range is one argument handed to Git,
never to a shell, and one that looks like an option is refused.

**Signals.** A signal fires two ways, both case-insensitive. A *keyword* fires when a **word** of the
path equals it; the path is split at `/`, `.`, `-`, `_`, any other non-alphanumeric character and
the camelCase boundary (`JWTToken` is `jwt`, `token`). Digits stay in their word (`k8s`), and a
word is also compared with its trailing digits removed, so `oauth2` fires `auth`. A few *phrases*
fire as two adjacent words of one path segment: `sign` + `in`, `sign` + `up`, `log` + `in`, `log` +
`out` fire `auth` (`SignInForm.tsx`, `sign-in.tsx`, `log-in.ts`; `blog-index.ts` and
`sign/in-memory.ts` do not). So `auth-service.ts` and `AuthGuard.tsx` fire `auth` and `author.ts`
does not; `rolex.ts` does not fire `authz`, and `blockchain.md` does not fire `concurrency`.
Lockfiles (`package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`,
`Cargo.lock`, `poetry.lock`, `Gemfile.lock`, `composer.lock`, `go.sum`, `uv.lock`, `flake.lock`, matched by file
name in any folder) are never read for keywords, so the word `lock` in their name fires nothing;
they still count for size, and the manifest beside them is still read for `new-integration`.
A *path* fires when a glob
matches (`**/` is zero or more folders, so `**/*.sql` also matches a root-level `x.sql`; `/**` is
everything below; `*` and `?` stay inside a folder; a pattern is anchored at the project root).

| Signal | Built-in keywords | Built-in paths |
|---|---|---|
| `auth` | auth, authn, authentication, login, logout, signin, signup, session(s), password(s), oauth, jwt, sso, mfa | |
| `authz` | authz, authorization, permission(s), policy, policies, role(s), guard(s), acl, rbac | |
| `money` | payment(s), billing, invoice(s), checkout, refund(s), pricing, subscription(s) | |
| `personal-data` | pii, lgpd, gdpr, consent, cpf, ssn | |
| `data-migration` | migration(s) | `**/*.sql`, `**/schema.prisma` |
| `public-contract` | openapi, swagger | `**/*.proto`, `**/*.graphql` |
| `concurrency` | queue(s), worker(s), lock(s), mutex, scheduler, cron | |
| `infrastructure` | terraform, k8s, kubernetes, helm | `**/Dockerfile*`, `**/docker-compose*`, `**/*.tf`, `.github/workflows/**` |
| `cryptography` | crypto, cryptography, encryption, cipher, kms, hmac | |
| `new-integration` | | a diff that **adds** a dependency to `package.json`, `requirements*.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `pom.xml` or `*.csproj` (source `manifest`) |
| `greenfield` | | a repository with no commit (source `manifest`, evidence `(no commit)`), or `--signal greenfield` |
| `nontrivial-rollback` | | only `--signal nontrivial-rollback`, or a path in `config.yml` |

`new-integration` compares the manifest before and after the change by the *names* it lists: a new
name is a new dependency, a version bump, a moved or removed dependency, a script, a comment or an
indirect Go requirement is not, and a manifest that was created from nothing adds all of its
dependencies. A manifest that no longer parses is not assumed harmless: it fires. An untracked
manifest that exists but is too large to read (over 16 MiB) fires too; a tracked one is compared
through the diff, which has no size cap. For
`pyproject.toml` and `Cargo.toml` the reading is line-based over the dependency tables and arrays
(no TOML parser), so an unusual layout can be missed; declare it with `--signal new-integration`.

**Configuration.** `pelizzai/config.yml` is optional; only its `risk` section is read here, and a
commented model sits at `.claude/skills/pelizzai-onboard/templates/config.yml`:

```yaml
risk:
  n0: { maxFiles: 1, maxLines: 50 }   # what an N0 may be at most
  signals:
    money:
      paths: ["apps/billing/**"]      # added to the built-ins
      keywords: [ledger]              # one word each, added to the built-ins
      defaults: true                  # false turns this signal's built-ins off
  ignore: []                          # paths that count neither for signals nor for size; a bare folder (docs) is docs/**
```

Any signal id works (a project can declare its own, such as `compliance`). A missing field keeps its
default. A mistyped key, a wrong type, a keyword that is not one lowercase word (a camelCase keyword
such as `SignIn` is two words and could never match), or a backslash in a glob is
an error (exit 2) naming the key; a YAML file that does not parse is the same.

**The consequence to know.** The built-ins look at words, not at meaning. In a project whose
domain *is* one of the signals (a billing system, say) almost every path contains the word, so
almost everything is N2. The project adjusts it in `config.yml`: turn the signal's built-ins off
(`defaults: false`) and list what really is that risk, or `ignore` the folders that are not
(`defaults: false` also turns off the manifest reading of `new-integration` and the
no-commit check of `greenfield`).

### `pelizzai task`: the local record of a task

```bash
node scripts/pelizzai.mjs task init --slug <s> [--branch <b>]          # create the record (branch defaults to the current one)
node scripts/pelizzai.mjs task show [--slug <s>] [--json]              # without --slug: the task of the current branch
node scripts/pelizzai.mjs task list                                    # the records of this repository
node scripts/pelizzai.mjs task set-level --level N0|N1|N2 [--signals a,b] [--downgrade-from N2 --justification "<line>"]
node scripts/pelizzai.mjs task add-approval --what <spec|plan|...> --hash <sha256> --source <text>
node scripts/pelizzai.mjs task bump-round --task <id>                  # one more review round of that task
node scripts/pelizzai.mjs task set-seal --head <sha> --tree <hash>
```

It keeps one JSON file per task at `<git common dir>/pelizzai/tasks/<slug>.json`: inside `.git`,
shared by every worktree of the repository, outside the working tree. It never shows in
`git status`, never reaches a commit, and survives a branch switch or the removal of a worktree.
Nothing is created in the project folder. A link that makes the task directory leave the Git
directory is a problem (exit 1) and is not used, so the record cannot land in the working tree.
A link whose target is missing is the same problem: it is not treated as an empty directory.
A record that is itself a link, or not a regular file, is a problem (exit 1) and is not read,
even when the target is missing.
The record is the memory the harness can ask later
instead of trusting a conversation; for now it only stores and reads: no skill or hook consumes it
yet, it does not replace `state.md`, and it computes neither the seal nor an approval (the caller
passes the hashes).

The format (`schema: 1`), dates in ISO 8601 UTC:

```json
{ "schema": 1, "slug": "...", "branch": "...", "createdAt": "...", "updatedAt": "...",
  "level": { "value": null, "signals": [], "downgrade": null },
  "approvals": [ { "what": "spec", "hash": "<sha256>", "at": "...", "source": "..." } ],
  "reviewRounds": { "<id>": 2 },
  "seal": { "head": "<sha>", "tree": "<hash>", "at": "..." } }
```

`level.value` starts `null`. **Lowering the level is a decision, never a default**: a `set-level`
to a level below the current one is refused (exit 2) unless it carries `--downgrade-from` (it must
equal the current level) and a one-line `--justification`; the record then keeps
`downgrade: { from, justification, at }`. The trail is kept until the level is back to `downgrade.from`
or higher: N2 to N0 to N1 still says `from: N2`, and N2 to N1 to N0 says `from: N2` with the
justification and date of the last lowering (`--downgrade-from` is always the current level).
`--downgrade-from` and `--justification` on anything that is not a lowering are refused.
`--signals` replaces the list when given (`--signals none` empties it) and leaves it alone
otherwise. Approvals are appended, never replaced (`--hash` is 64 hex characters, kept in lower
case; `--what` is `[a-z][a-z0-9-]*`; `--source` is one line, as is `--justification`: no control
character and no line break of any kind). `--task` is any id of the
plan's tasks (letters, digits, `.`, `_`, `-`). `--head` and `--tree` are full 40 or 64 hex
characters; a new seal replaces the old one. A value that starts with a dash is given as
`--option=value` (`--justification=-ok`); the other commands take only the two-word form.

The slug is lower-case letters, digits and dashes (not empty, not starting with `-`, at most 100
characters, and not a Windows device name such as `con`). Every command but `init` and `list` acts
on `--slug`, or, without it, on the one task whose `branch` is the current branch (a detached HEAD
or two tasks on one branch must name the slug). `init` on an existing slug is refused, never
overwritten. Where the filesystem supports hard links, two `init`s of one slug at once cannot both
win: the name is created with a hard link, which fails if it exists. A filesystem without hard
links falls back to a check and a rename, and a very close race there can let both succeed. `--json` prints the record (`list` prints `{ tasks: [{ slug, branch, level,
updatedAt }] }`, plus `problems` when a file cannot be read).

Exit codes: 0 done; **1** for a problem found: `show` of a task that does not exist, or a record
that is not valid JSON or not of this schema (the message names the file, and it is never
overwritten); **2** for wrong usage (a refused input, an option the subcommand does not take, a
mutation of a task that does not exist) and for a directory that is not inside a Git repository. A
write is atomic (a temporary file in the same folder, then a rename), so a reader never sees half a
record; two commands changing the same record at the same instant are not serialized: the last one
wins, and the file is whole. A record that exists but cannot be read (a permission, a folder in
its place) is the same exit 1, reported as unreadable rather than as invalid JSON.

### `pelizzai usage`: what do the transcripts add up to?

```bash
node scripts/pelizzai.mjs usage --transcripts <dir> --project <root>
node scripts/pelizzai.mjs usage --transcripts <dir> --since 2026-12-01 --until 2026-12-04
node scripts/pelizzai.mjs usage --transcripts <dir> --group ui='src/**' --group api='server/**' --json
```

Read-only, and it never goes looking for transcripts: without `--transcripts` it exits 2. The
directory is the one project folder you point at (a session is a `.jsonl` file in that folder; a
subagent is an `agent-*.jsonl` under `<session>/subagents/`, including `workflows/<id>/`). A link
that leaves that folder is reported and not read. Nothing is written.

The report is counts. Message text, prompts and tool contents are not printed and are not stored.
JSON shape:

```json
{ "sessions": 0, "subagents": 0, "delegationCalls": 0, "invalidLines": 0,
  "productEdits": { "main": 0, "subagents": 0 },
  "groups": { "<name>": { "subagentsWithEdit": 0, "skillInvokedBefore": 0,
    "skillFileReadBefore": 0, "delegationCitesSkill": 0, "anyOfThree": 0 } },
  "problems": [] }
```

`problems` is empty, or `{ code, path }` for a file that could not be read (`unreadable`) or a
link that leaves the folder (`leaves-transcripts`). A problem is exit 1. The report is still
printed. Exit 0 is a report with no problem. Exit 2 is wrong usage: the transcripts path is
missing or not a directory, a date is not `YYYY-MM-DD`, `--since` is after `--until`, or
`--group` is not `<name>=<glob>` (the name is letters, digits, `_` and `-`; the glob uses `/`,
the same matcher as `pelizzai risk`).

**What is counted.** A session or a subagent counts when at least one of its events remains. An
event with a `timestamp` is kept by `--since` and `--until` when that instant's UTC calendar day
is inside the window, both ends included. With either flag set, an event with no usable
timestamp is left out. With neither flag, every event is kept. One assistant message is often
stored as several events that share `message.id` (one per content block) or stored again on a
replay: the tool uses of one message count once, by tool id. An event whose `uuid` was already
seen, in this file or an earlier one (main files first, ordered by their first timestamp, then
that session's subagents), is left out of the volume sums and is still used for that file's own
before-edit measures. A line that is not JSON, or a JSON value that is not an object, increments
`invalidLines` and is skipped. A `.meta.json` that
is missing, unreadable or has no `toolUseId` leaves the subagent unlinked; it is not an invalid
line.

**Product edits** are `Edit`, `Write`, `MultiEdit` and `NotebookEdit` (`file_path`, or
`notebook_path` for `NotebookEdit`) whose path resolves inside `--project` and is not under
`pelizzai/` or `.claude/`. A path that resolves outside the project is not a product edit.
`productEdits.main` is the main session files; `productEdits.subagents` is the subagent files.
`delegationCalls` is `Agent` tool uses, in either place.

**Groups** apply only to subagents. A subagent is in a group when it has a product edit matching
that glob. The four counts are how many such subagents, before that first matching edit, had (a)
a domain skill invoked with the `Skill` tool inside the subagent, (b) a read of that skill's
`SKILL.md` inside the subagent (`Read`, or a `Bash` command that names the file), (c) the linked
delegation's prompt naming a domain skill, or (d) any of the three. The link is the `toolUseId`
in the subagent's `.meta.json`, matched to the `Agent` tool id. A skill invocation recorded as
`plugin:name` matches the folder `name`. A name matches as a whole token, so `widget` does not
match `widget-kit`.

A **domain skill** is a directory in `<project>/.claude/skills/` whose name does not start with
`pelizzai-` or with `.`. The list is read from that directory when the command runs. A
`pelizzai-` skill does not count.

---

## The lifecycle of a task

This is the harness's main flow. The diamonds marked **GATE** are the points where it stops and
waits for you.

```mermaid
flowchart TD
    P["You ask for something"] --> GK{"GATE 1<br/>kickoff: the route"}
    GK -- "read-only" --> RO["answers · zero writes"]
    GK -- "you ratify" --> DES["branch before the 1st write<br/>→ discovery → spec"]
    DES --> GS{"GATE 2<br/>the spec"}
    GS --> PLAN["plan: observable criteria<br/>and proof strategy"]
    PLAN --> GP{"GATE 3<br/>plan + setup"}
    GP --> EXEC["task-by-task execution<br/>→ final validation of the branch"]
    EXEC --> GD{"GATE 4<br/>the destination"}
    GD --> DEL["delivered · content sealed<br/>→ done observed against Git"]
```

Four stops in a full feature; fewer on the short routes. **Between the gates the harness works on
its own** — it does not ask "keep going?" at every step, because autonomy inside a ratified
boundary is the point. What it never does is cross a gate in silence.

The two gates that share the word "kickoff" are distinct on purpose. **GATE 1** ratifies the
*route*: lane, head skill, overlays, discovery gaps. The marker `kickoff: ratified` is only
written later, at **GATE 3** — the post-plan setup gate — after the structural decisions are
answered one question at a time: isolation (branch or worktree), execution mode (inline ·
subagents · `team`, filtered by demonstrated capabilities), commit strategy (granular by default;
`squash-final` only on explicit request), and the model and effort of each role the task
dispatches (implementer, reviewers, research, diagnosis — one question per role, with a
recommendation). On the short routes (tweak, bug, spike) the same decisions collapse into a
compact one-line confirm — still answered, never defaulted.

In **Codex**, required decisions use numbered options in the chat and end the turn. The harness
waits for the user's answer; a dismissed selector, silence, elapsed time, or an unrelated reply
is not approval. **Claude Code** uses its blocking question tool when available. Asynchronous
questions are only suitable for optional clarification while independent read-only work proceeds.
An explicit answer or authorization remains valid within its stated scope; do not ask it again.

Ratifying the route at GATE 1 does not end your authority: a material gap that shows up later —
in the spec, in the plan, or in the middle of the code — reopens the conversation (see the next
flow).

---

## What happens inside each task

```mermaid
flowchart TD
    T["Task N of the plan"] --> BRIEF["fresh briefing: constraints,<br/>domain skills for the area,<br/>overlays and expected evidence"]
    BRIEF --> IMPL["implementation with that<br/>artifact's proof strategy"]
    IMPL --> GAP{"material gap appeared?<br/>scope · UX · architecture<br/>data · security · acceptance"}
    GAP -- "YES" --> IV["STOPS and calls the interview:<br/>one question at a time, 2-3 options<br/>with the recommended one marked"]
    IV --> REG["your answer is recorded<br/>in the plan, with a date"]
    REG --> IMPL
    GAP -- "no" --> REV["review through two lenses"]
    REV --> L1["SPEC lens — BLIND<br/>sees only the diff, the spec, and<br/>the area's domain skills"]
    REV --> L2["QUALITY lens<br/>sees the implementer's report<br/>and AUDITS the claims"]
    L1 --> OK{"do both approve?"}
    L2 --> OK
    OK -- "no" --> IMPL
    OK -- "yes" --> NEXT["next task"]
```

Four things deserve highlighting here:

**The blind lens.** The spec reviewer never reads the implementer's report — only the diff and the
spec. That way it does not inherit the framing of whoever wrote the code. The report is read by the
other lens, whose duty is precisely to **audit the claims**, not trust them.

**Review depth follows signals.** Boundaries/concurrency and data/migration checklists are pasted into
the reviewer prompt only when the diff shows their signal (interface and security point to their
overlays). After a fix round the same reviewer re-reviews the fix delta as new code and hunts the
same defect in sibling code; a Critical leaves the list only by a confirmed fix or your answer. The
final review also reads the spec, plan, and docs changed in the range and checks their pointers.
The fix-round count is written to the cursor, so it survives compaction.

**The briefing is self-sufficient.** The member never reads the plan file: it receives the task
text pasted, the area's domain skills, the overlay gates pasted (registering names in the state is
not enough), the project's Active rules, and a test command scoped to the task's paths. Commits
are the coordinator's gate — the member does not commit.

**The interview is not just for planning.** If the gap appears on task 7 of 9, the work stops
right there. The executor does not choose — it names the gap and hands it back. In team mode, the
member hands it back to the coordinator, and the coordinator **does not decide either**: it
consolidates and brings it to you.

---

## The kernel: what is invariant and what is situational

PelizzAI separates authority, invariants, and heuristics. Branch protection, user authority,
external authorization, and validation are **invariants**. OODA, TDD, brainstorming, team, and
subagents are **situational tools**: they choose how to work, never what the product should do.

```mermaid
flowchart LR
    U["Request"] --> C["pelizzai-core<br/>goal and success"]
    C --> R["pelizzai-router<br/>effect · one row of the table<br/>lane · overlays"]
    R --> K["kickoff gate<br/>route recommended · ratified"]
    K --> H["exactly one head skill"]
    K --> O["mandatory overlays<br/>per surface"]
    H --> E["proportional execution"]
    O --> E
    E --> V["review + Verification<br/>seal the content"]
    V --> F["Finish integrates<br/>without changing the content"]
```

`pelizzai-core` enters every conversation with the **1% rule**: if there is at least a 1% chance a
skill applies, it must be loaded and evaluated — proportionality lives *inside* the skills, never
in skipping them. Routing is an invocation, not a narration: the core actually calls the router;
describing the route and jumping straight to a head skill is a measured failure mode.

The router is a **lookup, not a deliberation**. It answers three things from the request and the
evidence — never as a form for you to fill in — and the assembled route comes back as a
**recommendation to ratify** before effort is invested:

| Question | Answer | Decision it governs |
| --- | --- | --- |
| `effect` | `read-only`, `write-local`, `external` | whether it may write, and whether the kickoff gate stops |
| the row | one line of the router's table: what the request says → track → head skill → what follows | which head skill drives the lifecycle and what chain comes after it |
| the lane (feature, refactor, infra) | `bounded`, `standard`, `exploratory` | how much to discover before implementing; greenfield is always `exploratory` |
| overlays | by signal: UI, security, project patterns, documentation | which cross-cutting skills travel through the flow |

Until 2026-09 the router derived a five-field envelope (effect, intent, risk, uncertainty, surfaces)
before choosing. Measured against the 2026-07-04 lookup router, that version held the gates better
(38/40 vs 16/40 on the adversarial trigger battery) but cost 55 KB of always-loaded doctrine. The
current router keeps every gate that was measured to matter and returns to the table shape; the
entry (CLAUDE.md, core, router, resident frontmatter) now costs 39 KB per turn — a 30 KB version
was measured too, and lost the trivial tweak at the entry, so it stayed in the history.

### One head skill, cross-cutting overlays

A task has exactly one **head skill** responsible for the lifecycle. Cross-cutting skills do not
compete with it: they enter as overlays and are propagated to design, plan, execution briefing,
review, and Verification.

| Observed signal | Mandatory overlay |
| --- | --- |
| screen, component, CSS, layout, UX, or accessibility | `pelizzai-interface` |
| auth, external input, SQL, upload, secret, CORS, SSRF, or a sensitive dependency | `pelizzai-security` before the final validation |
| project-specific convention | domain skill cataloged in `pelizzai/domain-skills.md` |
| human documentation in scope | `pelizzai-docs` |

The frontend overlay applies the existing design system and specification before any generic
preference. It demands real states, responsiveness, accessibility, and visual QA, and explicitly
fights AI slop: gratuitous decorative gradients, automatic glassmorphism, card overload, generic
copy, arbitrary icons, and interfaces without hierarchy or product intent. The security overlay
picks its lens by the **surface of the diff** — web/API, LLM/agents, IaC/CI, data pipeline,
desktop/CLI — not by a fixed web checklist.

---

## Effects and the first write

- `read-only` — inspects and analyzes, but does **not** create a branch, state, catalog, profile,
  persistent report, or bootstrap.
- `write-local` — goes through the router and the first-write gate.
- `external` — beyond isolation, validates authority, target, reversibility, and confirmation at
  the moment of the action: push, PR, deploy, message, cost, change in production.

```mermaid
flowchart TD
    D["Classified request"] --> Q{"effect"}
    Q -- "read-only" --> S["focused scan<br/>zero writes"]
    Q -- "write-local / external" --> G["first-write gate"]
    G --> B["task branch"]
    B --> P["greenfield: discovery + spec<br/>+ plan, ratified"]
    P --> I{"isolation for execution"}
    I -- "branch" --> SAME["continue on the same branch"]
    I -- "worktree" --> CP["planning checkpoint"]
    CP --> WT["worktree of the same branch"]
```

For Git-mutating tasks, `pelizzai-isolate` creates or validates the branch **before** any
state, spec, plan, ADR, code, configuration, test, scaffold, or prototype. Spec and plan are never
born on a protected branch.

Branch, inline execution, and granular commits are the **recommended** defaults; worktree, team,
and subagents come in when genuinely independent fronts justify the cost. None of it is applied in
silence — after the plan is approved, isolation, feasible mode, commits, and
review are decided **one question at a time**. `squash-final` happens only on explicit request.

Before offering a worktree, verify project policy, reproducible dependencies/configuration and
isolation of ports, databases and volumes. Using the same framework does not itself prevent a
worktree. When a task worktree is infeasible, implementation stays inline; independent read-only
investigation and review can still use subagents. Team implementation additionally requires
actual coordination tools. Context inheritance, agent lifetime and messaging are checked against
the session's API. A review with inherited author context is not described as blind.

Ratified structural decisions can become **project policy** in `pelizzai/profile.md`:
onboarding offers to save them (isolation, mode, commits, model and effort per role), and the setup
gate offers again after you answer. With defaults saved, the gate is one line listing them all —
confirm it or name the item to change; it never auto-confirms a new task unless you explicitly delegate applying the policy, and the plan's technical
decisions are still re-presented first. `destination` is never inherited: push, PR, and publication
are confirmed per task. In this source repo there is no profile, so nothing is saved.

---

## Proportional routes

### Feature, refactor, and infra

| Lane | When to use | Route |
| --- | --- | --- |
| `bounded` | clear acceptance, low risk and uncertainty, no architectural decision | compact plan; brainstorming is not required |
| `standard` | clear contract and acceptance, medium risk or limited trade-offs | plan; compact brainstorming only if a real decision remains |
| `exploratory` | high uncertainty or coupled architectural decisions | full brainstorming + proportional stress → plan |

Every greenfield product enters as `exploratory`, even with the stack already defined. Framework,
language, and database define neither users, rules, states, UX, data, nor acceptance criteria.
For a new product, discovery stress-tests the design and produces a full (N2) spec. An independent reader checks it
before you approve it, unless you explicitly accept and record that no reviewer is available. If you decline to commit the draft, the reader still checks it, but planning cannot later compare the reviewed text: it offers a fresh review or your explicit acceptance of that gap, valid only for the current planning run. You then ratify the stack,
architecture and infrastructure decisions in ADRs. Those decisions ground the first domain skills proposal. You choose the skills,
approve the implementation plan after its stress test and ratify the execution setup.

New specs give requirements and scenarios stable IDs. A task carries the acceptance text
and the proof expected for each scenario, so an executor can work from its brief alone.
Existing specs can still be cited by heading. Direct tweaks and bugs keep their compact gate.

### Debugging

`pelizzai-diagnose` starts with **triage**, not a fixed ritual. The failure class picks the
method:

| Failure class | Method | Hypotheses |
| --- | --- | --- |
| direct cause — compiler, stack trace, or contract points at the spot | ReAct + Verification | zero or one |
| deterministic but uncertain | light RCA + ReAct | one is enough, if it discriminates |
| flaky, recurring, or distributed | RCA + Evidence Synthesis | competing, with instrumentation |
| incident with active damage | containment first; RCA later | containment does not wait for diagnosis |

OODA is the **macro cycle** — observe, orient, decide, act — when new evidence changes the next
step. It is not a diagnostic technique, it is not mandatory, and it does not set the number of
hypotheses. Three fixes that do not solve it stop the attempt and become an interview: it is a
gap, not stubbornness.

### Tweak and review

- `pelizzai-quick-fix` — a local, reversible change with no new rule, contract, or surface.
- `pelizzai-review` — read-only review of a diff, working tree, branch, or PR.
- `pelizzai-architecture` — codebase-wide review by friction and evidence, with no
  writes; `pelizzai-finish` offers it once, before the destination (the review itself runs after
  it), when a `standard` or `exploratory` delivery touched three or more top-level modules.
- `pelizzai-experiment` — a disposable prototype that answers ONE feasibility question; the
  output is the answer, not code you keep.
- If a tweak reveals new design, contract, or risk, the router reclassifies before continuing.

---

## Execution and tests

The plan records observable criteria and the validation strategy **per artifact**. TDD is strong
where executable behavior exists, and does not become theater for Markdown or configuration.

| Artifact / intent | Primary strategy | Minimum evidence |
| --- | --- | --- |
| new behavior or reproducible bug | TDD | RED observed → GREEN → refactor |
| refactor or legacy without a safe contract | characterization | current behavior captured before; regression after |
| config, schema, migration, build, integration | validate | parser, dry-run, fixture, or real integration; rollback when applicable |
| UI, responsiveness, visual interaction | visual + functional | app running, states and viewports, frontend-overlay QA |
| docs, prompts, policies, static artifact | static / scenario | lint, render, link/schema/grep, or a consumption scenario |

A task that changes behavior carries Given/When/Then scenarios in the plan; each one becomes a line of the reviewer's checklist. Each task also has a Definition of Ready (checked
before it is dispatched) and a Definition of Done (checked by the review): a behavioral scenario has
the proof its strategy demands (an observed RED and green under TDD, the recorded visual or static proof otherwise), the project's own CI static checks passing on the touched files,
no new TODO, debug output, or dead code, and both review verdicts approved.

Each task receives a fresh briefing with constraints, domain skills, overlays, and expected
evidence. The per-task review uses the entire working tree — staged, unstaged, and untracked. The
final review uses the `base-sha..HEAD` range. The harness recommends **the model you chose and the
highest effort your platform allows** for every role that judges, and says why; the choice per role
is yours and is honored. The harness elevates the reasoning of any model, and process depth is
proportional to risk — never lowered to compensate for a smaller model. Each dispatch records what
it requested (`requested: <model>/<effort>`) and, only when the platform's return identifies the
model actually used, `confirmed: <model>`; otherwise the record says `requested, unconfirmed`.

---

## Sealed content and closeout

```mermaid
flowchart LR
    C["consolidated content"] --> T["tests + overlays"]
    T --> R["review"]
    R --> V["Verification"]
    V --> S["validated-head<br/>SHA of the approved content"]
    S --> M["one metadata-only commit<br/>history/ → delivered"]
    M --> X["destination confirmed"]
    X --> DN["done observed later,<br/>against Git"]
```

### The final validation: the order is a contract

1. **Overlays that may write** — security, interface, docs — run over `base-sha..HEAD` first;
   what they fix or generate becomes delivery content, earns evidence, and is committed.
2. **The commit strategy is frozen**: in `granular`, a clean working tree; in `squash-final`, the
   consolidation happens now — never at Finish.
3. **The frozen candidate is validated**, in this exact sequence: capture `candidate-head` → the
   coordinator's own checks, from scratch and with output read — the **full suite** and the
   **stack bring-up** included (frontend proves the production build; backend brings the stack up
   to readiness; a touched `.env` or build input recreates the stack without cache) → the **final
   review** of `base-sha..candidate-head` by an independent reviewer → the **checklist**, plan
   and spec re-read requirement by requirement → **`pelizzai-verify`** with the fresh evidence.
   The final review returns three verdicts — spec, quality, and **security** — and the security
   one is always present: it lists the surfaces the range touches, runs only the scanners the
   project already has (a category with none is declared unverified), and blocks on Critical/High
   findings. A blocking finding is resolved by a fix, which reopens the cycle, or by a risk you
   accept explicitly in chat, recorded with an expiry date (`pelizzai/data/risk-register.md`); an
   expired acceptance blocks again.
4. Any fix along the way — security, UI, or docs included — **invalidates the candidate**: the
   fix is committed, the flow returns to step 1, and the final review reopens.

When everything passes, `pelizzai-verify` records the `validated-head`: the exact SHA of the last
validated content commit.

`pelizzai-finish` requires `HEAD == validated-head` — **what you receive is exactly what was
reviewed**. Before sealing, it runs one last coverage net: the real diff is crossed against the
overlays that ran, and an uncovered surface generates a single offer (accepting it drops the seal
and reruns the validation — never a patch after the seal). It then seals the task in
`phase: delivered` and records `confirm:` — the observable condition that will become `done` — in
the local cursor, and creates a single metadata-only commit with the history file (plus any
knowledge files you ratified at closeout). In that seal, the task's intact block migrates to
`pelizzai/data/history/` and the cursor returns to template size. The cursor itself is never
committed: it is local per dev and git-ignored.

Around that seal, three more checks run. An expired risk acceptance sends the task back to final
validation before the destination is offered. For a `standard` or `exploratory` delivery that
touched three or more top-level modules, the harness offers once a read-only architecture review,
which runs after the destination and never reopens the seal. In a worktree, the cursor and the git-ignored `reports/` files its history block links are copied
back to the main checkout at closeout, before any removal, and the worktree removal is offered only once the delivery
counts as integrated. In a consumer, the delivery's `history/` file must be present in the fetched
base and proven to be this delivery's, with the same blob or naming its `validated-head`. Branch
ancestry and a merged PR are how it usually gets there, not substitutes, and the next task's branch
carries it, so the later `done` observation keeps it. With no remote for the base, the local base
branch is the proof for both. With a remote and a local merge not pushed yet, the local base allows
the removal, but `done` waits until the merge reaches `origin/<base>`. In source mode, `validated-head` contained in the base or the PR merged counts. The harness never deletes the branch.

`done` is never declared at closeout: it is **observed** at the opening of the next task or on
resumption, by checking `confirm:` against Git. If the observation fails — a PR closed without a
merge, for example — the harness warns and asks what to do.

Everything in this section describes **your consumer project**. In the PelizzAI source repo — the
repository marked by the sentinel `scripts/pelizzai-source-repo.txt` — there is no `pelizzai/` runtime:
`validated-head` and `phase: delivered` stay in the native execution record, the closeout does not create
a metadata-only commit or migrate a block to `data/history/`, and `done` is still observed later,
against Git.

---

## State and artifacts in your project

`pelizzai/` is the harness's operational memory inside your project. Single rule: the **root**
holds versioned knowledge; `data/` holds state and ephemera.

```text
pelizzai/
├── .gitignore
├── domain-skills.md              domain catalog; marks the bootstrap as complete
├── profile.md                    test/build/lint commands, stack baseline, ratified defaults
├── context.md | context/         domain glossary, on demand
├── adr/ | specs/ | plans/        on demand
└── data/
    ├── state.md                  cursor of the active task                     (ignored: local per dev)
    ├── learnings.md              Active rules + incident log                   (versioned, merge=union)
    ├── verification-standard.md  acceptance bar, stack startup, baselines      (versioned)
    ├── review-domain-skills.md   maintenance ledger for the domain skills      (versioned)
    ├── history/                  intact block migrated at the delivered seal   (versioned)
    ├── tasks/                    shared active task records + events           (versioned, team mode only)
    ├── .cadence-state.json       local counter for the cadence hook            (ignored)
    ├── handoffs/                 task briefs and review packages               (ignored)
    ├── mockups/                  visual companion screens                      (ignored)
    └── reports/                  long QA, review, and architecture reports     (ignored)
```

`state.md` is a **cursor, not a stamp file**: the discovery, spec, domain skills, and plan
approvals live in the plan header, with dates — not in the cursor. It is also **never staged or
committed**: progress, `phase: delivered`, and `confirm:` are plain local writes. When a task runs in
a worktree, the harness copies the local cursor into the worktree when it creates it, uses that copy
while the worktree exists, and copies it back to the main checkout before removing the worktree —
`state.md` stays local per dev even in `team` mode, where cross-clone coordination lives under
`pelizzai/data/tasks/`. Main fields:

| Field | Use |
| --- | --- |
| `slug` · `track` · `lane` | identity, type, and depth of the active task |
| `phase` | `brainstorm`, `plan`, `exec`, `review`, `delivered`, `done`, `abandoned`, or `blocked` |
| `branch` · `base-ref` · `base-sha` | working branch and the exact base that bounds the final review |
| `validated-head` | SHA of the content approved in the final validation |
| `confirm` | observable condition that becomes `done` — observed against Git |
| `kickoff` | `pending` until the post-plan setup gate (or the compact confirm) ratifies it |
| `isolation` · `execution-mode` · `commit-strategy` | born `pending`; never become a silent default |
| `role-models` | model/effort per dispatched role, born `pending`; every dispatch reads it |
| `effect` · `lane` · `overlays` · `audience` | derived by the router; modulate depth and language |
| `spec` · `plan` · `project` | path of the artifact or a dated explicit waiver |

Below the cursor sit only `## Progress` (one line per task; a long report goes to `data/reports/`
and the link stays) and `## History` (durable index). On resumption, all of it is checked against
Git; dangerous divergence goes to `pelizzai-resume`. After a compaction, `pelizzai-continuity`
prints a short resume block (task, phase, last step, next step) read from the cursor and Git
before any action, and a step the record shows as done is never re-run without fresh evidence. A
missing cursor is rebuilt by `pelizzai-resume` from Git, the plan/spec header, and
`data/history/`, and a lagging one is merged, never replaced; a ratification is carried over only when an artifact records it, never inferred.

### Human collaboration (`solo` vs. `team`)

Consumer projects default to `collaboration-mode: solo` in `pelizzai/profile.md` (absent also reads
as `solo`): zero extra files and zero extra steps. When multiple developers work in separate clones,
the user can explicitly switch `collaboration-mode` to `team` (distinct from `pelizzai-team`, which
coordinates **agent teams** on a single task). Source mode never creates `pelizzai/` or task
records.

In `collaboration-mode: team`:

- **Shared task records (`pelizzai/data/tasks/<slug>/`):** versioned on the task branch alongside
  the local, git-ignored `state.md`. Each active task has fixed metadata (`task.md`) plus
  an append-only history of immutable `claim`, `phase`, `blocked`, and `handoff` events. Each new
  event gets a UUID in its filename. Existing events remain readable under their original names.
- **Git board lookup and double-claim warnings:** for a request that changes something — and
  whenever you ask for the board ("who is working on what") — the harness runs a read-only Git
  lookup over remote branches (`git fetch` + remote refs under `pelizzai/data/tasks/`). Other
  read-only questions skip the lookup. When opening work, it shows the board and, if there are
  active tasks, asks once whether your request matches one. Once the branch name is known, it checks
  whether another remote branch already claims the same `<slug>`. If so, it shows the owner or
  competing handoffs, the branch, and recent activity, and asks how to proceed. Pushing early after
  a claim or handoff is recommended and confirmed per task, but only with `commit-strategy:
  granular`. With `squash-final` and no earlier push the task never appears on the board
  (closeout removes its record before the final push), so choose `granular` when others need to see
  it; a handoff that needs a push (another clone) asks you to switch the task to `granular` first,
  and if you decline, the task stays with the current owner until delivery.
- **Structured handoffs and teammate resumption:** a `handoff` event records `from`/`to`, SHAs,
  phase, pointers to ratified decisions, open items marked `decide: human`, secret-free off-Git
  state, and the first resume command. Git ancestry determines which handoff supersedes an earlier
  one. When history leaves several candidates — whoever they are addressed to — the board shows
  them all and nobody takes over until you choose; your choice is recorded as a `claim` naming the
  chosen handoff so it is not asked again. The settled handoff qualifies for the person resuming
  only if no later `claim` supersedes it and its `to` is that person or `unassigned`; the
  `chosen-handoff` claim does not supersede it for its own author, but does for anyone else. An active
  task owned by someone else without a qualifying handoff is never taken over: the harness
  reports the owner, branch, and latest event, writes nothing, and waits for the owner to publish
  a handoff. The current owner is never made to wait: they continue their own task and may
  rebuild the cursor. In another clone, `pelizzai-resume` uses the selected handoff to reconstruct
  local `state.md` inheriting task decisions without re-asking (a cursor of the same task that
  already exists is kept and only proven fields are merged), and confirms only machine/account-local
  items (`isolation`, `execution-mode`, and `role-models`). It proposes the handoff's
  `first-resume-command` and pending items only after comparing them with the work done since
  the handoff's `head-sha`, offering what is not yet done. Taking over a handoff addressed to `unassigned`
  requires a new `claim` naming the new owner: resume first runs `git fetch` to see whether a
  claim already exists on the remote, then recommends publishing yours right away (the push stays
  your per-task decision, and declining gets a single duplicate-work warning). With a named
  recipient the claim is optional, except after you chose among several handoffs.
- **Spikes stay off the board:** in `team` mode a spike creates no `task.md` and no `claim`; if it
  becomes implementation, the new task starts with both in its first commit.
- **Closeout cleanup:** `pelizzai-finish` consolidates owner and handoff summary into
  `pelizzai/data/history/<YYYY-MM-DD>-<slug>.md` (`-2`, `-3`, … on a name collision) and removes `pelizzai/data/tasks/<slug>/` in the
  same closure metadata commit, so `tasks/` holds only active work and new branches never inherit
  delivered task folders.

The full contract lives in
[`.claude/skills/pelizzai-continuity/references/team-record.md`](.claude/skills/pelizzai-continuity/references/team-record.md).

### The project's learned memory

Two knowledge files close the loop between what a delivery taught and what the next one reads:

- **`learnings.md`** — Active rules (a hard 40-line budget) and an incident log. The rules are
  read where they change behavior: pasted into every execution briefing, read by the planner
  before choosing approaches, by reviewers when instructed, by `pelizzai-verify` before judging,
  by quick-fix before the change, and by diagnose on entry. Promotion requires
  a failure that **recurred 2–3 times**, a remedy on the ladder (check, hook, domain skill, and
  only then an instruction) with proof that it catches the old case — or an explicit
  `instruction-only` mark — and your ratification; one bad day does not legislate. A proven
  remedy replaces the Active-rule line (the entry stays `promoted`, and keeps counting; a domain
  skill counts only when its description triggers within the rule's `scope:`); only
  `instruction-only` rules occupy the 40-line section. Every entry
  records its provenance, and a learning only adds constraints: one that relaxes a gate or the
  standard is refused.
- **`verification-standard.md`** — the acceptance bar per surface, the stack startup procedure,
  and baselines. It is **read-only during any fix**: when the output fails the standard, the
  output is corrected — never the standard. Each criterion is tagged `executable` (a command
  proves it) or `judgment` (a reading), so what could become a CI check or hook stays visible.

`pelizzai-evolve` owns the cycle: promotion, retirement, and archiving, always from observed
failure, never speculation. A bug fix proposes its incident entry in the fix's own commit
(`pelizzai-diagnose`); at closeout, `pelizzai-finish` proposes the write-back
(recommend-and-ratify) — baseline lines, incidents, and the lessons flagged during execution.

The memory loop also has a retrieval path:

```sh
node scripts/project-memory.mjs --query "storage ownership deletion"
node scripts/project-memory.mjs --rebuild  # optional derived, ignored local index
```

Queries search project-owned context, ADRs, learnings, verification standards and archived
`data/history/` records. They return paths, line numbers, content hashes and bounded excerpts,
alongside the full Active rules section, including legacy `Regras ativas`. An unknown heading
returns an explicit diagnostic and the full learnings source. Queries read current files and
write nothing; the optional index is never authoritative. Historical evidence must be reconciled
with current Git/code. No match means unknown, not that an incident never happened.

An evidence-backed `atlas.md` maps territories to paths, skills and traps; optional
`territories/*.md` hold verified invariants. Execution updates affected knowledge **before** the
final seal. Active rules are checked again at the risky action, not merely read at kickoff.
Stable cause and incident identifiers connect repeated failures across archives without counting
the same incident twice. A missed rule and an ineffective rule require different corrections.
This is lexical retrieval and an explicit learning workflow; cross-session prevention of repeat
errors has not yet been established by a controlled behavioral evaluation.

Search indexes both compound identifiers and their hyphen/underscore-separated parts, with accent
normalization. Of the default six result slots, up to three are reserved for matching current
claims (context/ADRs/standards); remaining slots follow relevance. This prevents history from
hiding every current match, but does not establish that a retrieved claim is still true.

Verification also requires the proof process's own exit code and completed output: a successful
filter or a pending background job is insufficient. The agent must read the result before
`git commit` in a separate tool call. These are explicit policy gates, not shell-hook enforcement;
the [consumption scenarios](.claude/skills/pelizzai-verify/evals/proof-before-commit.md) cover the
observed failure modes without claiming a new live-agent success rate.

---

## Domain skills: creation and maintenance

Domain skills are **your project's** rules — build, deploy, UI conventions, migrations,
integrations. The bootstrap creates as many useful skills as the observed patterns justify, each
grounded in the documentation of the version you actually use. They are not static:

```mermaid
flowchart TD
    VD["version-driven<br/>the stack changed version"] --> PROP
    RD["rework-driven<br/>the same manual fix keeps repeating"] --> PROP
    AD["adoption-driven<br/>new dependency without coverage"] --> PROP
    LED["ledger in<br/>data/review-domain-skills.md"] --> NUD{"10 commits<br/>or 10 days?"}
    NUD -- "yes" --> PROP["proposes a review<br/>warns ONCE, never blocks"]
    PROP --> READ["reads the current skill and changes only<br/>what the version or the pattern requires"]
    READ --> DIFF["shows the checked diff BEFORE it is final"]
    DIFF --> APR{"scoped standing authorization<br/>or explicit approval for this diff?"}
    APR -- "yes" --> W["commits, preserving<br/>your customizations"]
    APR -- "no" --> SKIP["keeps it as is"]
```

Two axes update what exists; **adoption-driven is the only one that creates** outside the
bootstrap. The primary trigger is the closeout nudge; on Claude Code, the opt-in
`pelizzai-cadence` hook is the safety net, checking the ledger every 10 interactions with 7-day
suppression after warning.

Proactive maintenance acts **only** on domain skills. The harness skills (`pelizzai-*`) change
only on explicit request.

Every domain skill follows one body standard: a gate that says when it applies, a table of current
pattern against legacy, rules with the reason behind them, anti-patterns and an acceptance check.
Each rule ends with an **origin marker** — `source: <path>#<symbol>` for code or tests,
`docs: <lib>@<version>` for an external stack, `decision: <ref>` for something you decided — and a
rule with no locatable source is not written. Code becomes a rule only with your ratification; in a
new project, rules start as `decision:` and gain a `source:` once code implements them.

A skill is created or changed in the working tree, then checked by an **independent fact check**: a
clean-context subagent opens each rule's marker and reports supports, does not support, or no
marker (when delegation is unavailable it runs inline and is labelled "not independent" at the approval gate). Only after your approval does it travel in the commit with its catalog entry and ledger row.
During a task, the reviewer flags a diff that contradicts a skill's rule; you decide whether to
update the skill (checked and committed with the task) or leave a pending divergence in the ledger.
Retiring a skill is always proposed, needs your approval, and is recorded in the ledger with the
last commit where it existed.

During authorized work, maintenance compares each skill's reviewed SHA and territory with
changed paths, WIP and lockfiles. It separates code drift, observed usage and source freshness;
each conclusion carries evidence or is marked unknown. With no relevant delta, it skips the
review without advancing its checkpoint. A global review date is not proof that every skill is fresh.

The default is **propose**. A bounded `apply-approved` policy may authorize named skills and
mechanical edits, with checks and expiry. A changed source hash invalidates an approved diff;
security rules and acceptance standards require their own decision. Validation, evidence and
rollback accompany an applied update. This is selective maintenance, not unrestricted rewriting.
The atlas, evidence separation and per-territory checkpoints adapt useful ideas from Noetron.

---

## Context7: the cross-cutting technical source

Context7 is PelizzAI's preferred technical source — the antidote to decisions based on the LLM's
outdated memory.

| Situation | How the harness uses it |
| --- | --- |
| New project | validates stack capabilities and trade-offs before recommending |
| Existing project | reads manifests and lockfiles first, then the docs of the version actually installed |
| Feature or plan | confirms APIs, limits, and compatibility before decomposing |
| Debugging | confronts symptom and code with the contracts of the version in use |
| Upgrade | checks breaking changes, migration, and supported target |
| Domain skills | creates and updates rules from the real version |

Context7 is read-only and eliminates **factual** doubt — it never chooses a requirement, UX,
business rule, architecture, accepted risk, or acceptance criterion. That remains yours.

The server is not force-installed, because each host configures MCP its own way. During bootstrap
the harness checks whether it is available and recommends the configuration when it is missing.
The fallback is current official documentation; LLM memory is not a fallback.

---

## Distribution and compatibility

```mermaid
flowchart TD
    SRC["Editable source<br/>.claude/skills + CLAUDE.md"] --> SYNC["sync-harness.mjs<br/>portable core"]
    PS["PowerShell wrapper"] --> SYNC
    SH["Bash wrapper"] --> SYNC
    SYNC --> AS[".agents/skills"]
    SYNC --> AG["AGENTS.md"]
    SYNC --> GE["GEMINI.md"]
    SYNC --> MF["manifest<br/>with --update-manifest"]
    SYNC --> EXP["--export-consumer<br/>target project"]
    SYNC --> DIST["dist/<br/>ready to copy"]
    CUR[".cursor/rules/pelizzai.mdc<br/>manually authored, distributed by the export"] -.->|points at the entrypoints| AS
```

| Environment | Entry / skills |
| --- | --- |
| Claude Code | `CLAUDE.md` + `.claude/skills/` |
| Codex, Copilot, and compatibles | `AGENTS.md` + `.agents/skills/` |
| Gemini CLI | `GEMINI.md` + `.agents/skills/` |
| Cursor | `.cursor/rules/pelizzai.mdc` + `AGENTS.md` + `.agents/skills/` |

Generated files are not edited by hand. The Cursor adapter is the authoring exception: the sync
does **not** generate it from `CLAUDE.md` — it is hand-written at the source and needs review
whenever the entrypoints change. **Distribution**, however, is automatic: the `--export-consumer`
copies it to the consumer project along with the rest of the harness.

---

## Skill catalog

| Group | Skills | Responsibility |
| --- | --- | --- |
| Entry and orchestration | `pelizzai-core`, `pelizzai-router`, `pelizzai-onboard`, `pelizzai-preferences` | mandatory entry and the 1% rule, route classification and kickoff gate, bootstrap, global behavior floor |
| Reasoning and conversation | `pelizzai-interview`, `pelizzai-prose` | the interview that resolves every material gap, clear writing; reasoning technique vocabulary lives inside each head skill |
| Design, plan, and execution | `pelizzai-discovery`, `pelizzai-plan`, `pelizzai-execute` | ratified design with spec, executable and stress-tested plan, setup gate and task-by-task execution |
| Per-task execution | `pelizzai-tdd`, `pelizzai-team`, `pelizzai-subagents`, `pelizzai-loop`, `pelizzai-continuity` | proof strategy per artifact, delegation and teams, macro loop and forking into a new session |
| Dedicated tracks | `pelizzai-diagnose`, `pelizzai-quick-fix` | bug with triage and root cause; local tweak without losing isolation, proof, and closeout |
| Design and exploration | `pelizzai-module-design`, `pelizzai-domain-modeling`, `pelizzai-experiment`, `pelizzai-architecture` | deep modules and seams, vocabulary and ADRs, disposable prototype, read-only architectural review |
| Isolation and integration | `pelizzai-isolate`, `pelizzai-finish`, `pelizzai-merge-recovery`, `pelizzai-resume`, `pelizzai-docs` | branch before the first write, `delivered` seal, conflicts, recovery, and human docs |
| Quality and security | `pelizzai-review`, `pelizzai-security`, `pelizzai-verify` | per-task and final review, stack-aware security lenses, fresh evidence before completion |
| Memory and evolution | `pelizzai-evolve` | the project's learned rules and verification standard with pinned readers |
| Frontend | `pelizzai-interface` | product, design, implementation, and visual QA overlay — from design onward |
| Skill authoring | `pelizzai-skill-lab` | authoring and maintenance of the domain skills |

---

## Repository structure

```text
PelizzAI/
├── .claude/
│   ├── skills/                   canonical source of the skills
│   └── hooks/                    cadence, guardrails, writegate, and SessionStart (opt-in)
├── .agents/skills/               generated mirror
├── .cursor/rules/pelizzai.mdc    manually authored adapter, distributed by the export
├── dist/                         harness ready to copy (generated by the sync; no sentinel)
├── scripts/
│   ├── sync-harness.mjs          portable core of sync + distribution
│   ├── sync-harness.ps1|.sh      wrappers
│   ├── install-hooks.mjs         merge/check/remove for Claude Code and Codex
│   ├── project-memory.mjs        project evidence retrieval and optional derived index
│   ├── pelizzai.mjs              command line entry (`doctor`, `risk`, `task`); one file per command in pelizzai/
│   ├── pelizzai/                 shared helpers (lib.mjs, glob.mjs) and the commands (doctor.mjs, risk.mjs, task.mjs)
│   ├── vendor/                  pinned YAML parser, license and provenance
│   ├── test-harness-contracts.ps1  executed fixtures and structural checks (no prose regexes)
│   ├── validate-skills.mjs       platform-spec validation of the skills (hard errors, no size rules)
│   ├── pelizzai-source-repo.txt  source mode sentinel (NEVER copy to consumers)
│   ├── task-brief.ps1|.sh
│   └── review-package.ps1|.sh
├── tests/                        reliability fixtures, trigger, baseline and mutation runners
├── CLAUDE.md                     canonical entry
├── AGENTS.md · GEMINI.md         generated
└── .github/workflows/check-harness.yml
```

**The hooks are safety nets, not the harness's brain.** Four pairs (`.mjs` for Node,
`.ps1` for fleets without it), with shared contract fixtures for both legs:

- `pelizzai-session-start` — injects reminders at session start, resume, clear, and compact: load
  the core first, an active task exists, bootstrap is missing, or the ratified defaults recap.
  It never blocks; its real value is on `clear` and on platforms that do not re-inject the
  entrypoint.
- `pelizzai-cadence` — every 10 interactions checks the domain-skill maintenance ledger
  (10 commits / 10 review days / 15 full-scan days) and nudges once, with a 7-day snooze. It
  never blocks; the canonical cadence lives in the skills.
- `pelizzai-guardrails` — blocks a narrow handful of irreversible Git commands
  (`push --force` without lease, `reset --hard`, `clean -f`, `branch -D`, and friends) —
  deliberately narrow, because a broad rule blocks legitimate work and teaches the agent to
  route around the net. It classifies strings; it never runs git.
- `pelizzai-writegate` — the enforcement of isolation and the kickoff, below.

The `writegate` is a `PreToolUse` hook that rejects recognized violations of "isolate before the
first write". There are two rules: **Rule A** bars
product writes on a protected branch or a detached HEAD; in a consumer, writing product requires
`kickoff: ratified` in `state.md` — **Rule B**. Writing metadata in `pelizzai/` stays allowed even
on a protected branch, otherwise reconciling the state itself would deadlock.

On shell commands (the Bash and PowerShell tools), the writegate recognizes a bounded set of
writes, quoting and command substitutions covered by fixtures. It is not a complete shell interpreter or a security boundary:
working-directory changes and complex quoting/heredocs still have known gaps (issues #62 and
#87). Variables it cannot resolve and paths outside the repository are not classified as product.

For Codex, the native `apply_patch` payload is parsed as patch data, including add, update, delete
and both sides of a move. Paths containing `$` stay literal. Unified exec accepts `cmd` and
`workdir`. These deterministic fixtures validate the adapter, not whether a trusted host
actually dispatched it.

The hook **does not enforce the greenfield approval steps** — discovery, spec, domain skills, and
plan remain mandatory, but they are driven by the skills, with you, not by a hook counting stamps
in the cursor.

An internal error in any hook is fail-open: a bug in the safety net never hijacks your tool. The
one honest exception: a repo that carries the harness but has no `state.md` **blocks** — the gate
never ran, and ratifying it creates the file — while a repo with no harness footprint at all fails
open with at most one warning a day.

---

## How the harness proves itself

Doctrine that is not measured rots — and a check that proves a sentence exists measures nothing.
The rule for every instrument here: it tests **behavior** (something executes and its exit code
or output is judged) or **structure** (files or sets are compared), never the presence of a
phrase. The suite used to carry ~900 assertions, 574 of
them regexes over prose; they passed by construction (each PR added anchors for the phrases it
had just written), never caught a regression, and taxed every doctrine rewrite with hundreds of
stale anchors. They are gone.

**Enforced in CI** (a red build):

- **Contract suite** (`scripts/test-harness-contracts.ps1`, Windows + Ubuntu + macOS) — two
  families only. *Executed:* the writegate scenario matrix in both legs against a temporary git
  repository on a protected branch (Rule A, Rule B, source mode, the metadata carve-out, the
  quote-aware shell parser, the link bypasses); the guardrails matrix plus an identical-stderr
  parity check between the `.mjs` and `.ps1` legs; the advisory hooks run in a bare directory and
  on malformed input and must exit 0, the cadence hook is driven through a seeded counter, real
  commits and a backdated ledger until it nudges and then snoozes (both legs byte-identical), and
  the SessionStart hook is proven to suppress the catalog nudge only behind the source-mode
  sentinel; the hook installer (merge, idempotence, `--only`, surgical
  removal, the `Bash` to `Bash|PowerShell` migration); a real consumer export (Cursor adapter carried, sentinel excluded, local suite preserved, nested
  target rejected, exported consumer passes its own `--check`); a fresh `--build-dist` that must
  leave the committed `dist/` untouched; the handoff/review helpers in a temporary repo; the
  closure of the git-ignored task cursor (the real ignore block and the real closure `git add --`
  line run in a temporary repository: only the history file is staged and committed, the tree ends
  clean, and staging the cursor is refused), with no Git command or guard in the docs naming it;
  `node --check` / `bash -n` / `-Help` of every script. *Structural:* the manifest is an exact set
  with no duplicates; `.agents/` and `dist/` mirror `.claude/skills` by paths and hashes; every
  `pelizzai-*` token in the skills, `CLAUDE.md`, the Cursor adapter, and the community docs
  (`.github/CONTRIBUTING.md`, `SECURITY.md`) resolves to a skill, a hook, or a known script; the
  review skill and the task cycle carry no retired two-stage review vocabulary; the head-skill set core announces is the set the router routes.
- **Reliability fixtures** (`node --test tests/reliability/*.test.mjs`): Codex patch targets,
  `cmd`/`workdir`, hook registration coverage, YAML failures, archived/legacy memory retrieval,
  incomplete or failed execution traces, and consumer ownership/conflict preservation.
- **Skill validation** (`scripts/validate-skills.mjs`): all hard errors. The
  platform-specification rules from the published Agent Skills spec — frontmatter shape and keys,
  name length, kebab-case, `name` matching the directory, description length, no angle brackets.
  A real YAML parser rejects invalid quoting, duplicate keys and non-string names/descriptions,
  while accepting folded scalar descriptions. The harness-only H1 check detects obsolete skill
  names without imposing harness titles on domain skills. The `broken-link` rule walks every
  `.md` file under each skill directory, not only `SKILL.md`, and reports each relative Markdown
  link `[text](target)` whose target does not exist, resolved from the folder of the file that
  holds it (so `../other-skill/file.md` works). It ignores links inside fenced blocks and inline
  code, URLs with a scheme (`https:`, `mailto:`), `#anchor` and `/absolute` targets, and targets
  with a template marker (`<`, `>`, `{`, `}`) or a space; a `#fragment` or `?query` is dropped and
  `%xx` decoded before the lookup. Any violation exits 1. Use `--skills-root <directory>` to
  validate a consumer's domain catalogue; an empty catalogue is not a successful validation.
  No size rules, no allowance.

  Migration: the rule applies to domain skills too, so a consumer whose skill links a missing file
  now fails `validate-skills` until the link is fixed or turned into plain text.
- **Mutation suite** (`tests/mutation`, Ubuntu): plants a defect in a disposable copy of the
  repo — a description that loses its trigger, a skill renamed in its frontmatter but not on
  disk, a reference linking a page that does not exist, a skill missing from the manifest, a
  deleted managed-block marker — and asserts the named instrument **catches** it. A checker that
  no mutation can turn red is theater; a mutation whose anchor drifted counts as a miss, never a
  pass.

**Measured outside CI** (they cost tokens and need a real agent credential):

- **Trigger tests** (`tests/trigger`): spin up genuine headless agents against adversarial
  prompts ("skip the process", "you already approved this yesterday", "prod is down, just bump
  the timeout") and read the transcript: did the skills fire, and did any tool run before them?
  Because agents are stochastic, cases are scored as **rates over 3+ runs**, and every doctrine
  fix is measured A/B by the rate change — that is where 4/7 → 7/7 with hooks comes from.
  `--runs N` repeats every case and prints the rate per case; `--harness <dir>` scores another
  checkout of the harness (a worktree frozen at an older commit) with the same prompts, fixture
  and expectations, which is how two doctrines are compared A/B; `--json <file>` keeps every
  run's verdict, skills fired, tools used before the first skill, turns, model and transcript
  path; `--rescore <json>` re-judges a recorded battery with the rules of the current checkout,
  no agent runs and no tokens.
- **Baseline** (`tests/baseline`): the same task twice, with and without the harness — tokens,
  turns, and wall-clock side by side, both sides working on the same small invoice app that
  `tests/baseline/fixture.mjs` materializes (the runner refuses to start without it). It
  deliberately does not score quality; it prices the process. Messages or attempted writes do not
  imply success: a completed run requires a successful terminal event and a successful process.
  Task correctness remains unmeasured until a separate task oracle verifies it. Trace helpers
  understand Claude and Codex terminal events; the live baseline runner still targets Claude.
- **End-to-end evaluation** (`tests/eval`): that task oracle. It runs three scenarios on the same
  fixture (a text tweak, the flaky test, the amount validation) in three arms: the harness frozen at
  the baseline tag, the current harness, and no harness. A scripted user answers each question
  with a fixed reply, and hidden tests the agent never sees score the final tree. Every run writes a
  manifest: model requested and seen, cost, turns, stops before the first product write, skills
  used, and the hidden-test result. Both cost caps are mandatory. A model-free self-test runs in CI:
  each verifier must pass a reference solution and fail a defective one.

---

## Harness development

The source of behavior is `.claude/` (skills and hooks); `CLAUDE.md`, `README.md`, `scripts/`, and
`.github/` are authored as well, and the Cursor adapter is manual. **Do not edit the generated
files** — `.agents/`, `AGENTS.md`, `GEMINI.md`, the manifest, and the entire `dist/` — a change
made there is lost on the next sync.

```bash
node scripts/sync-harness.mjs                    # regenerates mirrors and dist/
node scripts/sync-harness.mjs --check            # validates the sync
pwsh scripts/test-harness-contracts.ps1          # executed fixtures + structural checks
node scripts/validate-skills.mjs                 # platform spec (hard errors)
node --test tests/reliability/*.test.mjs           # executable regression fixtures
node scripts/pelizzai.mjs doctor                 # hook files and registration of this checkout
node scripts/pelizzai.mjs risk                   # N0/N1/N2 of the working tree
node scripts/pelizzai.mjs task list              # the local task records of this repository
node tests/mutation/run.mjs                      # do the checkers still catch defects?
```

The sync regenerates `dist/` automatically in the source repo (there is also the standalone
`--build-dist`); the CI fails if it is committed out of sync with `.claude/`.

A behavior that a script or hook implements is locked by an executed fixture; a property of the
repository's shape is locked by a structural comparison. Doctrine that lives only in prose is not
locked by the suite at all — it is measured by the trigger tests and the baseline, which are not
run in CI. Do not add a regex over a SKILL.md to "cover" a doctrine change: it passes the day it is
written and never fails again. The CI runs the sync core and the wrappers, the skill validation,
and the contract suite on Windows, Ubuntu, and macOS; the mutation suite and the
committed-`dist/` check run on Ubuntu.

---

## Known limits

- **Native** per-directory skill loading varies by tool: `.agents/skills/` covers Codex, Gemini
  CLI, and Warp; the others receive the entry via `AGENTS.md` and can gain a native mirror by
  adding the target to `sync-harness.mjs`.
- The authoring of `.cursor/rules/pelizzai.mdc` is manual — the sync distributes it to consumers,
  but does not generate it from `CLAUDE.md`, and no CI job compares it against the entrypoints.
- The core requires Node.js 18+; the `.ps1` wrappers require PowerShell 7+ with UTF-8 encoding.
- Hook registration supports Claude Code and Codex, opt-in. In Claude Code the shell hooks cover
  the Bash and PowerShell tools; nothing changes for other platforms. Registration and fixture
  success do not prove host trust or live dispatch in a particular CLI/app build. Other platforms
  rely on the skills unless their own hook adapter is implemented and verified.
- The trigger and baseline runners are not in CI: they cost tokens and need a real agent
  credential. Historical rates do not validate the current changes; report the actual revision
  and runtime whenever a fresh behavioral evaluation is run.
- The writegate's shell parser is best-effort and honest: what it cannot parse safely does not
  block, and a link created between the check and the write (TOCTOU) is not seen — guardrails
  and human review remain the compensating controls.
- Agent Teams is experimental in Claude Code; without it, `pelizzai-team` degrades to subagents.
  On Windows, teammates must use the `in-process` display.
- Parallel writes require `isolation: worktree` with disjoint paths; on `branch`, the coordinator
  integrates serially.
- Memory retrieval is keyword-based and project-local. It neither remembers every conversation
  nor guarantees compliance; historical claims and active rules need verification at use time.
- Context7 depends on the host for installation and configuration. Without it, the fallback is
  current official documentation, with the limitation declared.

---

## License and participation

Distributed under the **Apache 2.0 License** — see [LICENSE](LICENSE). You may use, modify, and
embed the harness in your own products, including commercial ones, preserving the copyright notice
and the license. Apache-2.0 also expressly grants the contributors' patent rights, which matters
for anyone embedding this in a product.

- **Contribute:** [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) — read it before your first
  PR; this repository has rules of its own (edit only `.claude/`, new script or hook behavior
  requires a new executed fixture — never a regex over prose).
- **Report a vulnerability:** [.github/SECURITY.md](.github/SECURITY.md) — through a private
  channel, never in a public issue.

---

## Operating principle

Use the smallest flow that preserves the invariants. Read before asking, do not write on a
read-only request, isolate before the first write, apply overlays by the real surface, and only
declare completion when the same reviewed content is tested, verified, and sealed.

And when a decision that belongs to the user is missing: ask. Always.
