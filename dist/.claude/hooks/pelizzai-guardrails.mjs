#!/usr/bin/env node
/**
 * PelizzAI — git guard hook (PreToolUse, tools Bash and PowerShell). OPT-IN.
 *
 * Blocks, BEFORE they run, destructive git commands that the harness gates already
 * forbid in prose — here the prohibition becomes executable enforcement (the only spot
 * in the harness where the model's obedience stops being a single point of failure):
 *  - git push --force / -f          (except --force-with-lease)
 *  - git reset --hard
 *  - git clean -f / -fd / --force
 *  - git branch -D / --delete --force
 *  - git checkout . / checkout -- .
 *  - git checkout -f / --force / -B
 *  - git switch -C / --force-create
 *  - git restore .                  (without --staged — working-tree loss)
 *  - git worktree remove --force
 *
 * THESE RULES ARE DELIBERATELY NARROW. The hook targets the handful of commands that
 * erase work irrecoverably; it does NOT try to cover everything dangerous in git. That
 * is why these pass unblocked, on purpose: git restore <file>, git checkout -- <file>,
 * git branch -M <name> (the canonical git init step), git push --delete/+refspec and
 * any mention of "restore"/"reset" inside a path, a commit message or a filter
 * (git add src/restore.ts, git log --grep=restore). A broad rule is costly here: it
 * blocks legitimate work, the agent learns to route around the hook, and the safety
 * net loses its value. When touching this, prefer a false negative over a false
 * positive — and test both sides.
 *
 * The command name is matched case-insensitively ("Git reset --hard" is also blocked);
 * the FLAGS stay case-sensitive, because -D/-C/-S/-W destroy and -d/-c/-s/-w do not.
 *
 * Git's own global options between `git` and the subcommand (-C <path>, -c <key=value>, --git-dir, --work-tree,
 * --no-pager and the rest of `git help git`) are not the subcommand's flags: `git -C ../x switch -c new` passes,
 * `git -C ../x switch -C new` and `git -C ../x reset --hard` block. They are dropped before the rules run (see
 * normalizeGit); whatever cannot be read for certain leaves the command as it was (fail-closed).
 *
 * Block: exit 2 + reason and safe path on stderr (the agent reads it and corrects
 * course). Any other command: silent exit 0. Errors in the hook ITSELF: exit 0
 * (fail-open — the hook is a safety net, not the primary gate; a bug here never
 * locks the user out).
 *
 * Installation (opt-in, recommended by pelizzai-onboard at bootstrap). For Codex use
 * scripts/install-hooks.mjs --platform codex (registers .codex/hooks.json).
 * Claude Code example in the consumer project's .claude/settings.json:
 *   { "hooks": { "PreToolUse": [ { "matcher": "Bash|PowerShell", "hooks": [
 *       { "type": "command",
 *         "command": "node \"${CLAUDE_PROJECT_DIR}/.claude/hooks/pelizzai-guardrails.mjs\"" } ] } ] } }
 *
 * Manual test:
 *   echo '{"tool_input":{"command":"git reset --hard"}}' | node pelizzai-guardrails.mjs; echo $?
 *   → reason on stderr and exit code 2. Harmless command (e.g. "git status") → exit 0.
 *
 * Known false positive (fail-closed, acceptable for a safety net): QUOTED text that
 * contains a dangerous pattern — e.g. git commit -m "docs: explains git reset --hard" —
 * is blocked. Way out: reword the message or run the commit manually. (Not in PowerShell
 * mode, below: there the quoted value is one argument and is never read as a flag.)
 *
 * POWERSHELL MODE (activated ONLY by tool_name "PowerShell"; every other payload keeps the
 * text split above, bit for bit). A text split cannot read PowerShell: the backtick is the
 * escape AND the line continuation (git push `<newline>--force is ONE command), a quote
 * around a flag hides it ('--hard', "--force", smart quotes), and `--har`d` is `--hard`
 * (a backtick before a plain letter is just the letter; the lexer reads every escape that way,
 * which is fail-closed for the few that PowerShell turns into a control character, like `r).
 * So the command is lexed with PowerShell's rules (psLex, the same single-pass lexer as the
 * writegate: quotes, backtick, here-strings, comments, $( ) ( ) { } nesting) and each
 * statement is rebuilt as plain text before the SAME rules run: a quoted word without
 * whitespace is read without its quotes; a quoted word WITH whitespace is one value, never a
 * flag or subcommand, so it is replaced by a neutral placeholder. The raw "git" pre-check is
 * skipped in this mode (g`it is git). The program word is read with its edge blanks trimmed
 * (Windows runs `& "git " reset --hard`), its directory and .exe dropped, case folded.
 * When the word in command position is a program that runs text as a script, the SAME rules
 * also run over the de-quoted text of that script, using the text split of the POSIX mode:
 * block on doubt. Covered: pwsh/powershell -Command|-c|-CommandWithArgs (and the prefixes pwsh
 * accepts; powershell 5.1 without -File reads its first positional as -Command, pwsh 7 reads it
 * as a file and is not treated as a script), cmd /c|/k|/r, bash/sh/zsh/dash/ksh -c (also
 * bundled, -lc, and after `--`), wsl (the rest of the statement), Invoke-Expression/iex (their
 * arguments, a glued iex("..."), and text piped into them or into any of the programs above, up
 * to 16 pipeline elements back; the { } of a pipeline element, `a | % { iex $_ }`, is fed by
 * what feeds that element), Start-Process/saps/start (read WITHOUT a list of its parameters,
 * because PowerShell takes them in any order and accepts prefixes of aliases; commas as blanks;
 * three texts: the arguments in order of appearance; one grouped text, the words that hold "git",
 * then the -ArgumentList/-Args values (any prefix), then the other words that are no parameter
 * name; and the canonical scripts "git <ArgumentList>" and "<interpreter> <ArgumentList>", with
 * no other word in them, because the value of another parameter can add text a rule reads,
 * `--staged` for restore), and
 * the commands git itself runs: submodule foreach, rebase -x/--exec, bisect run, and an alias
 * defined by -c alias.<x>=<v> or git config alias.<x> <v> (`!v` is a shell command, plain `v`
 * is read as `git v`). One level only: a quote inside the script's own quotes is not removed
 * again, and the canonical "<interpreter> <ArgumentList>" is read as raw text, so a script
 * quoted inside the -ArgumentList string keeps the interpreter's positional words beside it
 * (Start-Process -FilePath bash -ArgumentList "-c 'git restore . ' --staged"). Known gaps, accepted: a command or flag held in a variable or resolved at run time
 * (& $g reset --hard; $f = "--hard"; git reset $f; $c = "git reset --hard"; $c | iex;
 * & (Get-Command git) ...; a script that reaches the interpreter through a variable other than
 * the piped-in element: ("git reset --hard").ForEach({ iex $_ }), foreach ($x in "...") { iex $x },
 * "..." | % { Start-Process pwsh -ArgumentList "-c", $_ }), splatting (git @args), -EncodedCommand, ssh, node -e, python -c,
 * git --config-env=alias.<x>=<ENV> <x> (the alias comes from an environment variable) and the
 * other programs that run text (git filter-branch, difftool -x, core.*Command and the like)
 * are not analysed.
 * Known false positive of the pipe extension (fail-closed by design, not to be narrowed): the
 * text piped into an interpreter is read raw, so a pipeline that only MENTIONS a dangerous
 * command is blocked when it feeds one (git log --grep "reset --hard" | bash -c "wc -l";
 * Write-Output "git reset --hard" | pwsh -File x.ps1). Same for Start-Process: a word that is
 * literally `git` and is the value of another parameter (-WorkingDirectory git) pairs with a
 * destructive -ArgumentList and blocks; so does a value that satisfies a rule's target
 * (Start-Process git -ArgumentList "restore file.txt" -WorkingDirectory . : the `.`).
 *
 * On fleets without Node, use the PowerShell variant pelizzai-guardrails.ps1 (same matcher).
 * Both variants must block and allow exactly the same commands — parity is verified by
 * scripts/test-harness-contracts.ps1.
 */

import { readFileSync } from 'node:fs';

const RULES = [
  {
    name: 'git push --force / -f',
    // --force-with-lease does NOT match "--force(\s|$)" — the exception is automatic.
    // Short flags may come bundled (git push -uf origin main) — match the f inside the bundle.
    test: (s) =>
      /\bgit\b.*\bpush\b/i.test(s) &&
      (/(^|\s)--force(\s|$)/.test(s) || /(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)/.test(s)),
    why: 'a forced push rewrites remote history and can erase other people’s commits.',
    safe: 'use --force-with-lease (it only overwrites if the remote is where you expect) — and only on the user’s explicit request.',
  },
  {
    name: 'git reset --hard',
    test: (s) => /\bgit\b.*\breset\b/i.test(s) && /(^|\s)--hard\b/.test(s),
    why: 'discards commits and working-tree changes with no way back.',
    safe: 'create a return point first (named stash or WIP commit) and follow the pelizzai-resume skill procedure.',
  },
  {
    name: 'git clean -f',
    test: (s) =>
      /\bgit\b.*\bclean\b/i.test(s) &&
      (/(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)/.test(s) || /(^|\s)--force\b/.test(s)),
    why: 'deletes untracked files irreversibly (there is no stash or reflog for them).',
    safe: 'list first with git clean -n and confirm with the user what will be deleted.',
  },
  {
    name: 'git branch -D / --delete --force',
    // -D is case-sensitive (-d is safe); it may come bundled (git branch -qD name).
    // The long form `--delete --force` (in any order) is the SAME operation as -D:
    // without it, the hook would have a trivial bypass via a mere change of spelling.
    // -M is NOT included: renaming a branch is the canonical git init step (git branch -M main).
    test: (s) =>
      /\bgit\b.*\bbranch\b/i.test(s) &&
      (/(^|\s)-[a-zA-Z]*D[a-zA-Z]*(\s|$)/.test(s) ||
        (/(^|\s)--delete(\s|$)/.test(s) &&
          (/(^|\s)--force(\s|$)/.test(s) || /(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)/.test(s)))),
    why: 'forces the removal of a branch that is NOT merged — its commits may be lost.',
    safe: 'use -d (it only deletes an already-merged branch) or confirm the discard with the user (pelizzai-finish requires the literal text "discard").',
  },
  {
    name: 'git checkout . / checkout [<ref>] -- .',
    // Covers "checkout .", "checkout -- .", "checkout <ref> -- ." and the "./" form (all discard the working tree).
    // checkout -- <file> is NOT included: discarding a named file is routine and reversible in practice.
    test: (s) =>
      /\bgit\b.*\bcheckout\b(\s+--)?\s+\.\/?(\s|$)/i.test(s) ||
      /\bgit\b.*\bcheckout\b\s+\S+\s+--\s+\.\/?(\s|$)/i.test(s),
    why: 'overwrites ALL uncommitted changes in the working tree.',
    safe: 'create a return point first (git stash push -u -m "<reason>") or restore only specific files.',
  },
  {
    name: 'git checkout -f / -B',
    // The same two destructions the hook already blocks under another spelling:
    //  -f/--force  == `git checkout .`      (overwrites the whole working tree)
    //  -B          == `git switch -C`       (overwrites an existing branch)
    // Blocking one spelling while allowing the other would leave a hole in the gate as big as the gate itself.
    // Lowercase -b (create a new branch) and `checkout -- <file>` are NOT included: neither destroys.
    test: (s) =>
      /\bgit\b.*\bcheckout\b/i.test(s) &&
      (/(^|\s)--force(\s|$)/.test(s) ||
        /(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)/.test(s) ||
        /(^|\s)-[a-zA-Z]*B[a-zA-Z]*(\s|$)/.test(s)),
    why: '-f discards ALL uncommitted changes; -B overwrites an existing branch and the commits that only existed there.',
    safe: 'create a return point first (git stash push -u -m "<reason>"); to create a branch use -b, which fails if it already exists.',
  },
  {
    name: 'git switch -C / --force-create',
    // -C is case-sensitive (-c/--create is safe: it fails if the branch already exists).
    test: (s) =>
      /\bgit\b.*\bswitch\b/i.test(s) &&
      (/(^|\s)--force-create(\s|$)/.test(s) || /(^|\s)-[a-zA-Z]*C[a-zA-Z]*(\s|$)/.test(s)),
    why: 'overwrites an existing branch with the current starting point — the commits that only existed there are lost.',
    safe: 'use -c/--create (it fails if the branch already exists); overwriting requires an explicit user decision.',
  },
  {
    name: 'git restore . (working tree)',
    // Without --staged/-S (or with explicit --worktree/-W), restore discards the working tree. "./" == ".".
    // The "." target is mandatory: git restore <file> is routine, and requiring the "." keeps the hook
    // blind to "restore" appearing in paths, messages and filters (git add src/restore.ts).
    test: (s) =>
      /\bgit\b.*\brestore\b/i.test(s) &&
      /(^|\s)\.\/?(\s|$)/.test(s) &&
      (!(/--staged\b/.test(s) || /(^|\s)-S(\s|$)/.test(s)) ||
        /--worktree\b/.test(s) ||
        /(^|\s)-W(\s|$)/.test(s)),
    why: 'without --staged, restore discards working-tree changes with no way back.',
    safe: 'git restore --staged . only unstages (safe); to truly discard, create a return point (stash) and confirm with the user.',
  },
  {
    name: 'git worktree remove --force',
    test: (s) =>
      /\bgit\b.*\bworktree\b.*\bremove\b/i.test(s) &&
      (/(^|\s)--force(\s|$)/.test(s) || /(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)/.test(s)),
    why: 'removes a dirty worktree and erases with it the uncommitted changes that lived there.',
    safe: 'inspect the worktree, preserve its contents and use git worktree remove without --force.',
  },
];

// ── Git global options ──────────────────────────────────────────────────────────────────────
// What stands between `git` and the subcommand (`git -C <path> switch ...`) is git's own: global options
// (git help git), never the subcommand's flags. The rules search the whole segment for a flag, so they read
// that -C as `switch -C`. The segment is normalized BEFORE the rules run: the global options and their values
// are dropped; the subcommand and everything after it stay as written, so what each rule blocks is unchanged.
// Fail-closed: when anything is not certain the segment is left as it was (that is today's decision, never
// a bypass): an option git does not list, a value that is not a simple word in the text split (a quote, a
// variable, a brace, a backslash or backtick, an empty word; in PowerShell mode the lexed words of the main
// command are exact, so there only a variable or subexpression, a blank or an empty word counts), a region with no
// subcommand, a `-c alias.*` / `--config-env alias.*` (an alias hides the subcommand; the PowerShell mode reads
// its body), a git word that is not the FIRST word holding "git" (a later one would let a subcommand flag
// pass as a global option), a command prefix with quotes, or a region longer than GIT_MAX_TOKENS.
const GIT_GLOBAL_FLAGS = new Set(['-p', '-P', '--paginate', '--no-pager', '--bare', '--no-replace-objects', '--no-lazy-fetch',
  '--no-optional-locks', '--no-advice', '--literal-pathspecs', '--glob-pathspecs', '--noglob-pathspecs', '--icase-pathspecs', '--exec-path']);
// Options whose value is the NEXT word, whatever it looks like (-C -x switch: the value of -C is -x).
const GIT_GLOBAL_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source']);
const GIT_GLOBAL_EQUALS = ['--git-dir=', '--work-tree=', '--namespace=', '--exec-path=', '--super-prefix=', '--config-env=', '--attr-source='];
const GIT_MAX_TOKENS = 64;
// The program word: git, git.exe, or a path that ends in it. The text before it: plain words only.
const GIT_PROGRAM = /^(?:[A-Za-z0-9_.\/\\:~+=-]*[\/\\])?[Gg][Ii][Tt](?:\.[Ee][Xx][Ee])?(?![\s\S])/;
const GIT_PREFIX = /^[A-Za-z0-9_.\/:=+~ \t-]*(?![\s\S])/;
const GIT_PLAIN_WORD = /^[A-Za-z0-9_.\/:=+~-]+(?![\s\S])/;
const GIT_PS_WORD = /^[A-Za-z0-9_.\/\\:=+~-]+(?![\s\S])/;

// 1 = a global option without a value, 2 = takes the next word as its value, 0 = not one git lists.
function gitGlobalKind(a) {
  if (GIT_GLOBAL_FLAGS.has(a)) return 1;
  if (GIT_GLOBAL_VALUED.has(a)) return 2;
  for (const p of GIT_GLOBAL_EQUALS) {
    if (a.startsWith(p)) return asciiLower(a).startsWith('--config-env=alias.') ? 0 : 1;
  }
  return 0;
}
// How many leading words of `toks` ({ text, ok }) are global options and their values: the subcommand is the
// word at that index. -1 when it cannot be told for certain (see the header above); 0 when there are none.
function gitGlobalsLength(toks) {
  let j = 0;
  while (j < toks.length) {
    if (!toks[j].ok) return -1;
    const a = toks[j].text;
    if (a === '' || a[0] !== '-') return j;
    const kind = gitGlobalKind(a);
    if (kind === 0) return -1;
    if (kind === 2) {
      const v = toks[j + 1];
      if (!v || !v.ok || ((a === '-c' || a === '--config-env') && asciiLower(v.text).startsWith('alias.'))) return -1;
      j++;
    }
    j++;
  }
  return -1;
}
// POSIX mode, and the text of a script (bash -c, cmd /c, Start-Process, an alias): the FIRST word that holds "git" must be
// the program. Words are cut at blanks and each must be SIMPLE (GIT_PLAIN_WORD: no quote, no $, no brace, no backslash): the
// text may be parsed AGAIN by what runs it (eval, watch, ssh, wsl, parallel, cmd), and a quoted value such as ". reset --hard"
// is one word for the first reading and three for the second. A word that is not simple stops the normalization.
function normalizeGit(seg) {
  const m = /\b[Gg][Ii][Tt]\b/.exec(seg);
  if (!m) return seg;
  let a = m.index;
  while (a > 0 && seg[a - 1] !== ' ' && seg[a - 1] !== '\t') a--;
  let b = m.index + 3;
  while (b < seg.length && seg[b] !== ' ' && seg[b] !== '\t') b++;
  if (!GIT_PROGRAM.test(seg.slice(a, b)) || !GIT_PREFIX.test(seg.slice(0, a))) return seg;
  const toks = [];
  let k = b;
  while (toks.length < GIT_MAX_TOKENS) {
    while (k < seg.length && (seg[k] === ' ' || seg[k] === '\t')) k++;
    if (k >= seg.length) break;
    let e = k;
    while (e < seg.length && seg[e] !== ' ' && seg[e] !== '\t') e++;
    const word = seg.slice(k, e);
    const ok = GIT_PLAIN_WORD.test(word);
    toks.push({ text: ok ? word : '', ok, start: k });
    if (!ok) break;
    k = e;
  }
  const drop = gitGlobalsLength(toks);
  return drop > 0 ? seg.slice(0, b) + ' ' + seg.slice(toks[drop].start) : seg;
}
// PowerShell mode: the words of one statement, already lexed (a word holds exactly what git receives). The program
// is the first word that is no `&`; the words are dropped in place.
function psNormalizeGit(st, words) {
  const k0 = st.tokens.findIndex((t) => !t.op);
  if (k0 < 0 || !GIT_PROGRAM.test(words[k0])) return;
  const toks = words.slice(k0 + 1, k0 + 1 + GIT_MAX_TOKENS).map((w) => ({ text: w, ok: GIT_PS_WORD.test(w) }));
  const drop = gitGlobalsLength(toks);
  if (drop > 0) words.splice(k0 + 1, drop);
}

// ── PowerShell mode ─────────────────────────────────────────────────────────────────────────
// The lexer below is the writegate's (pelizzai-writegate.mjs, psLex) with the same text-reading
// rules, minus what only the writegate needs: no redirect-target list (a redirect target is just
// dropped), no dash/comma/`=` bookkeeping (a comma is an ordinary character: PowerShell hands
// `--force,x` to a native command as ONE argument), no `$` sentinel (nothing is expanded here).
// ONE single pass produces the statements; `$( )`, `( )` and `{ }` recurse in the SAME pass, so
// no second pass can disagree about where a string ends (a desynchronized parse is a bypass).
const PS_SQ = new Set(["'", '\u2018', '\u2019', '\u201A', '\u201B']);
const PS_DQ = new Set(['"', '\u201C', '\u201D', '\u201E']);
const PS_WS = new Set([' ', '\t', '\u00A0', '\u0085']);
// A here-string opens only when @' / @" is followed by optional blanks and a newline (sticky, so
// matching at an offset never copies the rest of the command).
const PS_HERE_OPEN = /[ \t]*(?:\r\n?|\n)/y; // a lone CR is a line break to PowerShell too
// Stands in for a ( ), $( ) or { } span inside a word; the nested statements are lexed separately.
const PS_UNRESOLVED = '$__PELIZZAI_UNRESOLVED__';
const PS_MAX_DEPTH = 32; // deeper nesting is lexed flat (statement breaks), never skipped
// What a quoted word with whitespace becomes for the rules: it matches none of them.
const PS_VALUE = '__PELIZZAI_VALUE__';
// Whitespace, spelled out so both legs agree (JS and .NET differ on U+FEFF in a bare \s).
const PS_BLANK = /[\t-\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/;
const PS_BLANKS = new RegExp(PS_BLANK.source, 'g');
// The spellings pwsh accepts for -Command (checked against pwsh 7.7: -c, -co ... -command; -CommandWithArgs
// only as -cwa or in full; also the same with / on Windows) and the ones powershell 5.1 reads as -File.
const PS_PWSH_COMMAND = new Set(['-c', '-co', '-com', '-comm', '-comma', '-comman', '-command', '-cwa', '-commandwithargs',
  '/c', '/co', '/com', '/comm', '/comma', '/comman', '/command', '/cwa', '/commandwithargs']);
const PS_PWSH_FILE = new Set(['-f', '-fi', '-fil', '-file', '/f', '/fi', '/fil', '/file']);
// The programs whose argument text runs as a script (see psScripts), by their lowercase name without
// directory or .exe.
const PS_PROGRAMS = new Map([
  ['invoke-expression', 'iex'], ['iex', 'iex'], ['pwsh', 'pwsh'], ['powershell', 'ps5'], ['cmd', 'cmd'],
  ['bash', 'sh'], ['sh', 'sh'], ['zsh', 'sh'], ['dash', 'sh'], ['ksh', 'sh'], ['wsl', 'wsl'],
  ['start-process', 'start'], ['saps', 'start'], ['start', 'start'], ['git', 'git'],
]);

// Lexes a PowerShell command into statements: { tokens, from }. A token is { text, quoted, op, subs }:
// `quoted` = any part was quoted, `op` = a lone `&`, `subs` = the statements of the ( ) / $( ) / { }
// spans inside the word (direct children only). `from` = the statement piped INTO this one (`a | b`
// gives b.from = a), or null. The statements inside the { } of a pipeline element (`a | % { b }`) are
// fed by what that element is fed by (`$_`): their `from` is the element's, so `a | % { iex $_ }` reads a.
function psLex(command) {
  const statements = [];
  const n = command.length;
  let lastOwn = null; // the statements a nested script produced, set when script() returns
  // Lexes one script — the top level, or the inside of $( ) / ( ) / { } — from `i`; returns the
  // index just after its closer. Nested scripts append their statements to the same list.
  // `inherit` = the statement that feeds the { } this script is inside of (null at the top level).
  function script(i, closer, depth, inherit) {
    let tokens = [];
    let tok = null;
    let expectTarget = false; // the next token is a redirection target (dropped)
    const own = []; // this frame's own statements (nested ones are not in it)
    let pipeFrom = null; // the statement just closed by a `|`: the next statement is fed by it
    const put = (ch) => {
      if (!tok) tok = { text: '', quoted: false, op: false, subs: null };
      tok.text += ch;
    };
    const putText = (text) => {
      for (const ch of text) put(ch);
    };
    const begin = () => {
      if (!tok) tok = { text: '', quoted: false, op: false, subs: null };
      tok.quoted = true;
    };
    const flush = () => {
      if (!tok) return;
      if (expectTarget) expectTarget = false;
      else tokens.push(tok);
      tok = null;
    };
    const end = (pipe) => {
      flush();
      let st = null;
      if (tokens.length) {
        st = { tokens, from: pipeFrom ?? inherit };
        statements.push(st);
        own.push(st);
      }
      pipeFrom = pipe ? st : null;
      tokens = [];
      expectTarget = false;
    };
    // A nested script: its statements join the shared list; the word that holds it gets a marker
    // (and keeps the nested statements in `subs`).
    // Past the depth limit the opener degrades to a statement break and lexing stays FLAT in this
    // frame (never skipped: a command after a pile of parentheses must still be seen).
    const nested = (from, close) => {
      if (depth >= PS_MAX_DEPTH) {
        end(false);
        return from;
      }
      // A { } is the scriptblock of the element being read: it is fed by what feeds that element.
      const next = script(from, close, depth + 1, close === '}' ? pipeFrom ?? inherit : inherit);
      const sub = lastOwn;
      putText(PS_UNRESOLVED);
      tok.subs = (tok.subs ?? []).concat(sub);
      return next;
    };
    while (i < n) {
      const ch = command[i];
      const nx = command[i + 1];
      if (closer && ch === closer) {
        end(false);
        lastOwn = own;
        return i + 1;
      }
      if (ch === ')' || ch === '}') { // a stray closer: not ours
        flush();
        i++;
        continue;
      }
      if (PS_WS.has(ch)) {
        flush();
        i++;
        continue;
      }
      if (ch === '\n' || ch === '\r') {
        // A line break right after a `|` continues the pipeline (nothing is pending, so pipeFrom stays).
        if (tok || tokens.length) end(false);
        else expectTarget = false;
        i++;
        continue;
      }
      if (!tok && ch === '#') { // comment to end of line
        while (i < n && command[i] !== '\n' && command[i] !== '\r') i++;
        continue;
      }
      if (!tok && ch === '<' && nx === '#') { // block comment
        const close = command.indexOf('#>', i + 2);
        i = close < 0 ? n : close + 2;
        continue;
      }
      if (ch === '`') {
        if (nx === undefined) {
          put('`');
          i++;
        } else if (nx === '\r' || nx === '\n') {
          const len = nx === '\r' && command[i + 2] === '\n' ? 3 : 2;
          if (tok) put('\n'); // inside a word the escaped newline is part of it; between words it is a continuation
          i += len;
        } else {
          put(nx);
          i += 2;
        }
        continue;
      }
      if (PS_SQ.has(ch)) { // 'literal' — '' is a quote
        begin();
        i++;
        while (i < n) {
          const c = command[i];
          if (PS_SQ.has(c)) {
            if (PS_SQ.has(command[i + 1])) {
              put("'");
              i += 2;
              continue;
            }
            i++;
            break;
          }
          put(c);
          i++;
        }
        continue;
      }
      if (PS_DQ.has(ch)) { // "expandable" — backtick escapes, "" is a quote, $( ) executes
        begin();
        i++;
        while (i < n) {
          const c = command[i];
          const d = command[i + 1];
          if (c === '`') {
            if (d === undefined) {
              i++;
              break;
            }
            put(d);
            i += 2;
            continue;
          }
          if (PS_DQ.has(c)) {
            if (PS_DQ.has(d)) {
              put('"');
              i += 2;
              continue;
            }
            i++;
            break;
          }
          if (c === '$' && d === '(') {
            if (depth >= PS_MAX_DEPTH) { // inside a string the opener stays text; the string must not break
              putText('$(');
              i += 2;
            } else {
              i = nested(i + 2, ')');
            }
            continue;
          }
          if (c === '$' && d === '{') {
            const close = command.indexOf('}', i + 2);
            const stop = close < 0 ? n : close + 1;
            putText(command.slice(i, stop));
            i = stop;
            continue;
          }
          put(c);
          i++;
        }
        continue;
      }
      if (ch === '@' && (PS_SQ.has(nx) || PS_DQ.has(nx))) { // here-string: @' ... '@  /  @" ... "@
        PS_HERE_OPEN.lastIndex = i + 2; // sticky: no copy of the rest of the command
        const open = PS_HERE_OPEN.exec(command);
        if (open) {
          const expandable = PS_DQ.has(nx);
          const closeSet = expandable ? PS_DQ : PS_SQ;
          const bodyStart = i + 2 + open[0].length;
          // The body is lexed in sequence. The terminator (quote+@) must open a line; an expandable
          // body EXECUTES its $( ) spans, which are lexed (recursively, so a here-string nested in
          // one is consumed whole) BEFORE the terminator is looked for after them; a backtick
          // escapes the next character, newline included, so the line after it does not open a line.
          // LF, CRLF and a lone CR are all line breaks (a lone CR just before the terminator ends it).
          let j = bodyStart;
          let closeAt = n;
          let lineStart = true;
          while (j < n) {
            if (lineStart && closeSet.has(command[j]) && command[j + 1] === '@') {
              closeAt = j;
              break;
            }
            lineStart = false;
            let e = j;
            while (e < n && command[e] !== '\n' && command[e] !== '\r' && !(expandable && (command[e] === '`' || command[e] === '$'))) e++;
            if (e >= n) break;
            if (command[e] === '\n' || command[e] === '\r') {
              j = e + 1;
              lineStart = true;
            } else if (command[e] === '`') {
              j = e + 2;
            } else if (command[e + 1] === '(' && depth < PS_MAX_DEPTH) {
              j = script(e + 2, ')', depth + 1, inherit);
            } else {
              j = e + 1;
            }
          }
          begin();
          putText(command.slice(bodyStart, Math.min(closeAt, n)));
          i = Math.min(closeAt + 2, n);
          continue;
        }
      }
      if (ch === '$' && nx === '(') {
        i = nested(i + 2, ')');
        continue;
      }
      if (ch === '$' && nx === '{') { // ${name} / ${env:NAME}: a variable, not a script block
        const close = command.indexOf('}', i + 2);
        const stop = close < 0 ? n : close + 1;
        putText(command.slice(i, stop));
        i = stop;
        continue;
      }
      if (ch === '(') {
        i = nested(i + 1, ')');
        continue;
      }
      if (ch === '{') {
        i = nested(i + 1, '}');
        continue;
      }
      if (ch === '>') { // > >> N> N>> *> and the stream dup N>&M
        if (tok && !tok.quoted && /^(?:[0-9]|\*)$/.test(tok.text)) tok = null; // the fd prefix
        else flush();
        i++;
        while (command[i] === '>') i++;
        if (command[i] === '&') {
          i++;
          while (i < n && /[0-9-]/.test(command[i])) i++;
        } else {
          expectTarget = true;
        }
        continue;
      }
      if (ch === ';' || ch === '|') { // ; | || end a statement; a lone | feeds the next one (`||` ends the feed)
        end(ch === '|');
        i++;
        continue;
      }
      if (ch === '&') {
        if (nx === '&') {
          end(false);
          i += 2;
          continue;
        }
        flush();
        // After a word, a lone & runs the pipeline in the background and ends the statement, like ;
        // (otherwise the next statement's words would be read as flags of this one). First in a statement
        // it is the call operator.
        if (tokens.length) end(false);
        else tokens.push({ text: '&', quoted: false, op: true, subs: null });
        i++;
        continue;
      }
      put(ch);
      i++;
    }
    end(false);
    lastOwn = own;
    return n;
  }
  script(0, null, 0, null);
  return statements;
}

// One text segment per statement, for the SAME rules the text split feeds. A quoted word without
// whitespace is read without its quotes; a quoted word WITH whitespace is a single value that the
// rules must never read as a flag or a subcommand, so it becomes a neutral placeholder. The word in
// command position (first, or after `&`) is the program: a quoted path with spaces keeps its
// letters (so `& "C:\Program Files\Git\cmd\git.exe" ...` is still git) with the blanks made inert.
function psSegments(command) {
  const segments = [];
  for (const st of psLex(command)) {
    const words = [];
    let head = true;
    for (const [k, t] of st.tokens.entries()) {
      if (t.op) {
        words.push(t.text);
        head = true;
        continue;
      }
      if (head) {
        for (const script of psScripts(st, k)) segments.push(...script.split(/&&|\|\||;|\||\r?\n/).map(normalizeGit)); // the text split, as in POSIX mode
      }
      // The program word: Windows drops the blanks at its edges (`& "git " reset` runs git), so trim them first.
      if (t.quoted && PS_BLANK.test(t.text)) words.push(head ? psTrim(t.text).replace(PS_BLANKS, '_') : PS_VALUE);
      else words.push(t.text);
      head = false;
    }
    psNormalizeGit(st, words);
    segments.push(words.join(' '));
  }
  return segments;
}

// Name comparisons are ordinal and ASCII-only on both legs: a culture-aware compare (-ceq in PowerShell)
// ignores U+FEFF and friends, and ToLower differs between JS and .NET outside ASCII.
const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
function psTrim(s) {
  let a = 0;
  let b = s.length;
  while (a < b && PS_BLANK.test(s[a])) a++;
  while (b > a && PS_BLANK.test(s[b - 1])) b--;
  return s.slice(a, b);
}
// The text of a word: its own text without the nested-span markers, then the text of those spans
// (`iex ("git reset --hard")` holds its string in a nested statement).
function psArgText(t) {
  const base = t.text.split(PS_UNRESOLVED).join('');
  return t.subs ? base + ' ' + t.subs.map(psStmtText).join(' ') : base;
}
function psStmtText(st) {
  return st.tokens.map(psArgText).join(' ');
}
// The program a word names: edge blanks trimmed, directory and .exe dropped, lowercase.
function psCommandName(t) {
  const w = psTrim(t.text.split(PS_UNRESOLVED).join(''));
  const name = asciiLower(w.slice(Math.max(w.lastIndexOf('\\'), w.lastIndexOf('/')) + 1));
  return name.endsWith('.exe') ? name.slice(0, -4) : name;
}

// A program that runs the text of an argument as a script: the guard cannot lex that script (it may be
// PowerShell, cmd, sh or a git alias), so the SAME rules run over its de-quoted text with the text
// split — block on doubt. `st.tokens[k]` is the word in command position; returns the script texts
// (none when it is not such a program). Per program:
//  - Invoke-Expression/iex: every argument; and the text piped INTO any such program (`"…" | iex`);
//  - pwsh/powershell: -Command/-c (and -cwa/-CommandWithArgs, and the prefixes pwsh accepts), and the rest
//    of the statement, because pwsh joins its arguments; powershell 5.1 without -File also reads its first
//    positional as -Command, pwsh 7 reads it as a file, so it is not a script;
//  - cmd: /c, /k or /r (also glued: /c"…"), the rest is the script;
//  - bash/sh/zsh/dash/ksh: the value after -c (also bundled, -lc), skipping options and `--`;
//  - wsl: the rest of the statement (wsl bash -c "…", -e, --exec);
//  - Start-Process/saps/start: every argument, commas read as blanks (-ArgumentList "a","b");
//  - git: the commands git itself runs (see psGitScripts).
// Plain string operations and `(?![\s\S])` instead of `$`: JS and .NET would otherwise differ on a
// trailing newline or on what `.` matches, and the two legs must decide alike.
function psScripts(st, k) {
  const kind = PS_PROGRAMS.get(psCommandName(st.tokens[k]));
  if (!kind) return [];
  const args = st.tokens.slice(k + 1).filter((t) => !t.op);
  const texts = args.map(psArgText);
  const rest = (from) => texts.slice(from).join(' ');
  const out = [];
  // Up to 16 pipeline elements back (a bound: every `iex` in a long chain would otherwise re-read the whole chain).
  if (kind !== 'git' && kind !== 'start') for (let s = st.from, d = 0; s && d < 16; s = s.from, d++) out.push(psStmtText(s));
  if (kind === 'iex' || kind === 'wsl') {
    // `iex("…")` glues the parenthesis to the word: its spans are the first argument.
    if (kind === 'iex' && st.tokens[k].subs) out.push(st.tokens[k].subs.map(psStmtText).join(' '));
    out.push(rest(0));
  } else if (kind === 'start') {
    out.push(rest(0).split(',').join(' '));
    psStartScripts(args, texts, out);
  } else if (kind === 'pwsh' || kind === 'ps5') {
    const i = args.findIndex((t) => PS_PWSH_COMMAND.has(asciiLower(t.text)));
    if (i >= 0) out.push(rest(i + 1));
    else if (kind === 'ps5' && !args.some((t) => PS_PWSH_FILE.has(asciiLower(t.text)))) out.push(rest(0));
  } else if (kind === 'cmd') {
    const i = args.findIndex((t) => t.text.length >= 2 && t.text[0] === '/' && 'ckr'.includes(asciiLower(t.text[1])));
    if (i >= 0) out.push(texts[i].slice(2) + ' ' + rest(i + 1));
  } else if (kind === 'sh') {
    const i = args.findIndex((t) => /^-[a-zA-Z]*c[a-zA-Z]*(?![\s\S])/.test(t.text));
    if (i >= 0) {
      let j = i + 1;
      while (j < args.length && args[j].text[0] === '-') {
        j++;
        if (args[j - 1].text === '--') break;
      }
      if (j < args.length) out.push(texts[j]);
    }
  } else {
    psGitScripts(args, texts, out);
  }
  return out;
}

// Start-Process takes its parameters in any order, but the rules need the program before its arguments. It is
// read WITHOUT a list of its parameters (a hand-made list of the switches failed three times against the real
// binder: it accepts prefixes of aliases, an alias can be a value parameter, and a future PowerShell adds more).
// Besides the text in order of appearance (psScripts), this builds one text: the words that are no parameter name
// and no part of -ArgumentList (any of them may be the program, since any parameter value is one too) that hold
// "git", then the -ArgumentList/-Args values (any prefix, `-ArgumentList:"x"`, an array, a comma list), then the
// other such words (plus the canonical scripts, at the end). One text, not one per word: the cost stays linear. A word that is literally `git` and is the
// value of another parameter (-WorkingDirectory git) therefore pairs with a destructive -ArgumentList: a known
// false positive, fail-closed. Without any word holding "git" no rule can match, so nothing is built.
function psStartScripts(args, texts, out) {
  const named = []; // the values of -ArgumentList
  const gitWords = [];
  const otherWords = [];
  for (let q = 0; q < args.length; q++) {
    const word = args[q].text;
    let candidate = texts[q];
    if (!args[q].quoted && word.length >= 2 && word[0] === '-') {
      const colon = word.indexOf(':');
      const name = asciiLower(colon >= 0 ? word.slice(1, colon) : word.slice(1));
      if (name !== '') {
        if ('argumentlist'.startsWith(name) || 'args'.startsWith(name)) {
          let value = colon >= 0 ? texts[q].slice(colon + 1) : '';
          if (colon < 0 || value === '') {
            if (q + 1 >= args.length) break;
            q++;
            value = texts[q];
          }
          while (q + 1 < args.length && (value.endsWith(',') || texts[q + 1][0] === ',')) { // "a", "b"  /  "a" ,"b"
            q++;
            value += ' ' + texts[q];
          }
          named.push(value);
          continue;
        }
        if (colon < 0 || texts[q].length === colon + 1) continue; // a parameter name (its value is the next word)
        candidate = texts[q].slice(colon + 1); // -FilePath:git
      }
    }
    (asciiLower(candidate).includes('git') ? gitWords : otherWords).push(candidate);
  }
  if (gitWords.length > 0) out.push([...gitWords, ...named, ...otherWords].join(' ').split(',').join(' '));
  // The canonical scripts: "git <ArgumentList>", and "<interpreter> <ArgumentList>" once per interpreter among the words, with no
  // other word in them. The grouped text above can be polluted by the value of another parameter (a rule's exception such as
  // `--staged\b` has no left anchor: -RedirectStandardOutput:--staged would hide a destructive `restore .`).
  if (named.length === 0) return;
  const text = named.join(' ').split(',').join(' ');
  if (gitWords.length > 0) out.push('git ' + text);
  const seen = new Set();
  for (const word of gitWords.concat(otherWords)) {
    const name = psCommandName({ text: word });
    const kind = PS_PROGRAMS.get(name);
    if (kind && kind !== 'git' && kind !== 'start' && kind !== 'iex' && !seen.has(name)) {
      seen.add(name);
      out.push(name + ' ' + text);
    }
  }
}

// The commands git itself runs. An alias value with a leading `!` is a shell command; without it, it is
// a git subcommand line, so it is read as `git <value>`.
function psGitScripts(args, texts, out) {
  const alias = (value) => out.push(value[0] === '!' ? value.slice(1) : 'git ' + value);
  const aliasPair = (kv) => {
    const e = kv.indexOf('=');
    if (e >= 0 && asciiLower(kv).startsWith('alias.')) alias(kv.slice(e + 1));
  };
  let j = 0; // global options: `-c <name>=<value>` can define an alias; the others are skipped
  while (j < args.length) {
    const a = args[j].text;
    if (a === '-c') {
      if (j + 1 < args.length) aliasPair(texts[j + 1]);
      j += 2;
    } else if (a === '-C' || a === '--git-dir' || a === '--work-tree' || a === '--namespace' || a === '--super-prefix' || a === '--config-env' || a === '--attr-source') {
      j += 2;
    } else if (a[0] === '-') {
      j++;
    } else {
      break;
    }
  }
  if (j >= args.length) return;
  const sub = asciiLower(args[j].text);
  for (let q = j + 1; q < args.length; q++) {
    const a = args[q].text;
    if (sub === 'submodule' && asciiLower(a) === 'foreach') {
      out.push(texts.slice(q + 1).join(' '));
      return;
    }
    if (sub === 'bisect' && asciiLower(a) === 'run') {
      out.push(texts.slice(q + 1).join(' '));
      return;
    }
    if (sub === 'rebase') {
      if (a === '--exec') {
        if (q + 1 < args.length) out.push(texts[q + 1]);
      } else if (a.startsWith('--exec=')) {
        out.push(a.slice(7));
      } else if (/^-[a-zA-Z]*x/.test(a)) { // -x <cmd>, -x<cmd>, and bundles such as -ix <cmd>
        const attached = a.slice(a.indexOf('x') + 1);
        if (attached !== '') out.push(attached);
        else if (q + 1 < args.length) out.push(texts[q + 1]);
      }
    }
    if (sub === 'config' && asciiLower(a).startsWith('alias.') && q + 1 < args.length) alias(texts[q + 1]);
  }
}

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main() {
  const input = readStdin();
  if (!input) return 0;
  let data;
  try {
    data = JSON.parse(input);
  } catch {
    return 0;
  }
  if (data?.tool_name === 'apply_patch') return 0;
  const command = data?.tool_input?.command ?? data?.tool_input?.cmd;
  if (typeof command !== 'string') return 0;
  // PowerShell mode (tool_name "PowerShell") reads the command with PowerShell's rules; the raw
  // "git" pre-check is skipped there because the word can be spelled g`it or g'i't.
  const powershell = data?.tool_name === 'PowerShell';
  if (!powershell && !/\bgit\b/i.test(command)) return 0;

  // Parse per shell segment (&&, ||, ;, |, line breaks) so flags from one command
  // (e.g. rm -f) are not attributed to the git of another segment.
  const segments = powershell ? psSegments(command) : command.split(/&&|\|\||;|\||\r?\n/).map(normalizeGit);
  for (const seg of segments) {
    for (const rule of RULES) {
      if (rule.test(seg)) {
        process.stderr.write(
          `PelizzAI guardrails: command redirected - ${rule.name}.\n` +
            `Why: ${rule.why}\n` +
            `Redirected to: ${rule.safe}\n` +
            `(Opt-in git guard hook. If the user EXPLICITLY asked for this operation, ` +
            `ask them to run it manually or to review the hook in their platform's hook settings.)\n`
        );
        return 2;
      }
    }
  }
  return 0;
}

let exitCode = 0;
try {
  exitCode = main();
} catch {
  exitCode = 0; // fail-open: a hook error never locks the user out
}
process.exit(exitCode);
