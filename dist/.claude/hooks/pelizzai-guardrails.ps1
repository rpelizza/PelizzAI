#!/usr/bin/env pwsh
# PelizzAI - git guard hook (PreToolUse, tools Bash and PowerShell), PowerShell variant. OPT-IN.
#
# Equivalent to pelizzai-guardrails.mjs, for fleets without Node. Requires PowerShell 7+ (pwsh).
#
# Blocks, BEFORE they run, destructive git commands that the harness gates already
# forbid in prose - here the prohibition becomes executable enforcement:
#  - git push --force / -f          (except --force-with-lease)
#  - git reset --hard
#  - git clean -f / -fd / --force
#  - git branch -D
#  - git checkout . / checkout -- .
#  - git checkout -f / --force / -B
#  - git switch -C / --force-create
#  - git restore .                  (without --staged - working-tree loss)
#  - git worktree remove --force
#
# THESE RULES ARE DELIBERATELY NARROW. The hook targets the handful of commands that
# erase work irrecoverably; it does NOT try to cover everything dangerous in git. That
# is why these pass unblocked, on purpose: git restore <file>, git checkout -- <file>,
# git branch -M <name> (the canonical git init step), git push --delete/+refspec and
# any mention of "restore"/"reset" inside a path, a commit message or a filter
# (git add src/restore.ts, git log --grep=restore). A broad rule is costly here: it
# blocks legitimate work, the agent learns to route around the hook, and the safety
# net loses its value. When touching this, prefer a false negative over a false
# positive - and test both sides.
#
# Git's own global options between git and the subcommand (-C <path>, -c <key=value>, --git-dir, --work-tree,
# --no-pager and the rest of git help git) are not the subcommand's flags: git -C ../x switch -c new passes,
# git -C ../x switch -C new and git -C ../x reset --hard block. They are dropped before the rules run (see
# Get-GitNormalized); whatever cannot be read for certain leaves the command as it was (fail-closed).
#
# Block: exit 2 + reason and safe path on stderr. Any other command: silent exit 0.
# Errors in the hook ITSELF: exit 0 (fail-open - the hook is a safety net, not the
# primary gate; a bug here never locks the user out).
#
# Installation (opt-in, recommended by pelizzai-onboard). Claude Code example in .claude/settings.json:
# For Codex use scripts/install-hooks.mjs --platform codex (registers .codex/hooks.json).
#   { "hooks": { "PreToolUse": [ { "matcher": "Bash|PowerShell", "hooks": [
#       { "type": "command",
#         "command": "pwsh -NoProfile -File \"${CLAUDE_PROJECT_DIR}/.claude/hooks/pelizzai-guardrails.ps1\"" } ] } ] } }
#
# Manual test (in a PowerShell shell):
#   '{"tool_input":{"command":"git reset --hard"}}' | pwsh -NoProfile -File pelizzai-guardrails.ps1; echo $LASTEXITCODE
#   -> reason on stderr and exit code 2. Harmless command (e.g. "git status") -> 0.
#
# Known false positive (fail-closed, acceptable for a safety net): QUOTED text that
# contains a dangerous pattern - e.g. git commit -m "docs: explains git reset --hard" -
# is blocked. Way out: reword the message or run the commit manually. (Not in PowerShell
# mode, below: there the quoted value is one argument and is never read as a flag.)
#
# POWERSHELL MODE (activated ONLY by tool_name "PowerShell"; every other payload keeps the
# text split above, bit for bit). A text split cannot read PowerShell: the backtick is the
# escape AND the line continuation (git push `<newline>--force is ONE command), a quote
# around a flag hides it ('--hard', "--force", smart quotes), and --har`d is --hard
# (a backtick before a plain letter is just the letter; the lexer reads every escape that way,
# which is fail-closed for the few that PowerShell turns into a control character, like `r).
# So the command is lexed with PowerShell's rules (Read-PsScript, the same single-pass lexer
# as the writegate: quotes, backtick, here-strings, comments, $( ) ( ) { } nesting) and each
# statement is rebuilt as plain text before the SAME rules run: a quoted word without
# whitespace is read without its quotes; a quoted word WITH whitespace is one value, never a
# flag or subcommand, so it is replaced by a neutral placeholder. The raw "git" pre-check is
# skipped in this mode (g`it is git). The program word is read with its edge blanks trimmed
# (Windows runs & "git " reset --hard), its directory and .exe dropped, case folded.
# When the word in command position is a program that runs text as a script, the SAME rules
# also run over the de-quoted text of that script, using the text split of the POSIX mode:
# block on doubt. Covered: pwsh/powershell -Command|-c|-CommandWithArgs (and the prefixes pwsh
# accepts; powershell 5.1 without -File reads its first positional as -Command, pwsh 7 reads it
# as a file and is not treated as a script), cmd /c|/k|/r, bash/sh/zsh/dash/ksh -c (also
# bundled, -lc, and after --), wsl (the rest of the statement), Invoke-Expression/iex (their
# arguments, a glued iex("..."), and text piped into them or into any of the programs above, up
# to 16 pipeline elements back; the { } of a pipeline element, a | % { iex $_ }, is fed by
# what feeds that element), Start-Process/saps/start (read WITHOUT a list of its parameters,
# because PowerShell takes them in any order and accepts prefixes of aliases; commas as blanks;
# three texts: the arguments in order of appearance; one grouped text, the words that hold "git",
# then the -ArgumentList/-Args values (any prefix), then the other words that are no parameter
# name; and the canonical scripts "git <ArgumentList>" and "<interpreter> <ArgumentList>", with
# no other word in them, because the value of another parameter can add text a rule reads,
# --staged for restore), and
# the commands git itself runs: submodule foreach, rebase -x/--exec, bisect run, and an alias
# defined by -c alias.<x>=<v> or git config alias.<x> <v> (!v is a shell command, plain v
# is read as "git v"). One level only: a quote inside the script's own quotes is not removed
# again, and the canonical "<interpreter> <ArgumentList>" is read as raw text, so a script
# quoted inside the -ArgumentList string keeps the interpreter's positional words beside it
# (Start-Process -FilePath bash -ArgumentList "-c 'git restore . ' --staged"). Known gaps, accepted: a command or flag held in a variable or resolved at run time
# (& $g reset --hard; $f = "--hard"; git reset $f; $c = "git reset --hard"; $c | iex;
# & (Get-Command git) ...; a script that reaches the interpreter through a variable other than
# the piped-in element: ("git reset --hard").ForEach({ iex $_ }), foreach ($x in "...") { iex $x },
# "..." | % { Start-Process pwsh -ArgumentList "-c", $_ }), splatting (git @args), -EncodedCommand, ssh, node -e, python -c,
# git --config-env=alias.<x>=<ENV> <x> (the alias comes from an environment variable) and the
# other programs that run text (git filter-branch, difftool -x, core.*Command and the like)
# are not analysed.
# Known false positive of the pipe extension (fail-closed by design, not to be narrowed): the
# text piped into an interpreter is read raw, so a pipeline that only MENTIONS a dangerous
# command is blocked when it feeds one (git log --grep "reset --hard" | bash -c "wc -l";
# Write-Output "git reset --hard" | pwsh -File x.ps1). Same for Start-Process: a word that is
# literally git and is the value of another parameter (-WorkingDirectory git) pairs with a
# destructive -ArgumentList and blocks; so does a value that satisfies a rule's target
# (Start-Process git -ArgumentList "restore file.txt" -WorkingDirectory . : the dot).
#
# Parity with the .mjs and contract: both variants must block and allow exactly the
# same commands - verified by scripts/test-harness-contracts.ps1.

$ErrorActionPreference = 'SilentlyContinue'

# -- PowerShell mode --------------------------------------------------------------------------
# Active ONLY when the payload carries tool_name "PowerShell" (see the entry below); every other
# payload keeps the text split, bit for bit. The lexer below is the writegate's (Read-PsScript in
# pelizzai-writegate.ps1; identical to psLex in the .mjs leg) with the same text-reading rules, minus
# what only the writegate needs: no redirect-target list (a redirect target is just dropped), no
# dash/comma/`=` bookkeeping (a comma is an ordinary character: PowerShell hands `--force,x` to a
# native command as ONE argument), no `$` sentinel (nothing is expanded here).
# ONE single pass produces the statements; $( ), ( ) and { } recurse in the SAME pass, so no second
# pass can disagree about where a string ends (a desynchronized parse is a bypass).
function New-PsSet([string[]]$Items) { return , [System.Collections.Generic.HashSet[string]]::new($Items) }
$script:PsSq = New-PsSet @("'", [string][char]0x2018, [string][char]0x2019, [string][char]0x201A, [string][char]0x201B)
$script:PsDq = New-PsSet @('"', [string][char]0x201C, [string][char]0x201D, [string][char]0x201E)
$script:PsWs = New-PsSet @(' ', "`t", [string][char]0x00A0, [string][char]0x0085)
$script:PsSqChars = [char[]]@([char]0x27, [char]0x2018, [char]0x2019, [char]0x201A, [char]0x201B)
$script:PsDqSpecial = [char[]]@([char]0x60, [char]0x24, [char]0x22, [char]0x201C, [char]0x201D, [char]0x201E)
# Line breaks inside a here-string body (LF, and a lone CR: both end a line to PowerShell), plus
# backtick and `$` in an expandable one.
$script:PsLineBreak = [char[]]@([char]10, [char]13)
$script:PsHereDqBreak = [char[]]@([char]10, [char]13, [char]0x60, [char]0x24)
# Stands in for a ( ), $( ) or { } span inside a word; the nested statements are lexed separately.
$script:PsUnresolved = '$__PELIZZAI_UNRESOLVED__'
$script:PsMaxDepth = 32 # deeper nesting is lexed flat (statement breaks), never skipped
# What a quoted word with whitespace becomes for the rules: it matches none of them.
$script:PsValue = '__PELIZZAI_VALUE__'
# Whitespace, spelled out so both legs agree (JS and .NET differ on U+FEFF in a bare \s).
$script:PsBlank = '[\t-\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]'
# The spellings pwsh accepts for -Command (checked against pwsh 7.7: -c, -co ... -command; -CommandWithArgs
# only as -cwa or in full; also the same with / on Windows) and the ones powershell 5.1 reads as -File.
$script:PsPwshCommand = New-PsSet @('-c', '-co', '-com', '-comm', '-comma', '-comman', '-command', '-cwa', '-commandwithargs',
  '/c', '/co', '/com', '/comm', '/comma', '/comman', '/command', '/cwa', '/commandwithargs')
$script:PsPwshFile = New-PsSet @('-f', '-fi', '-fil', '-file', '/f', '/fi', '/fil', '/file')
# The programs whose argument text runs as a script (see Get-PsScripts), by their lowercase name without
# directory or .exe. An ordinal dictionary: a PowerShell hashtable compares names culture-aware.
$script:PsPrograms = [System.Collections.Generic.Dictionary[string, string]]::new([System.StringComparer]::Ordinal)
foreach ($pair in @(@('invoke-expression', 'iex'), @('iex', 'iex'), @('pwsh', 'pwsh'), @('powershell', 'ps5'), @('cmd', 'cmd'),
    @('bash', 'sh'), @('sh', 'sh'), @('zsh', 'sh'), @('dash', 'sh'), @('ksh', 'sh'), @('wsl', 'wsl'),
    @('start-process', 'start'), @('saps', 'start'), @('start', 'start'), @('git', 'git'))) { $script:PsPrograms[$pair[0]] = $pair[1] }

# A token is { Text, Quoted, Op, Subs }: Quoted = any part was quoted, Op = a lone &, Subs = the statements
# of the ( ) / $( ) / { } spans inside the word (direct children only). Sb accumulates the text until closed.
# A statement is { Tokens, From }: From = the statement piped INTO this one (a | b gives b.From = a), or $null.
# The statements inside the { } of a pipeline element (a | % { b }) are fed by what that element is fed by ($_):
# their From is the element's, so a | % { iex $_ } reads a.
function New-PsToken() {
  return @{ Sb = [System.Text.StringBuilder]::new(); Text = ''; Quoted = $false; Op = $false; Subs = $null }
}
function Add-PsText($S, [string]$Text) {
  if ($Text.Length -eq 0) { return }
  if ($null -eq $S.Tok) { $S.Tok = New-PsToken }
  [void]$S.Tok.Sb.Append($Text)
}
function Start-PsQuoted($S) {
  if ($null -eq $S.Tok) { $S.Tok = New-PsToken }
  $S.Tok.Quoted = $true
}
function Close-PsToken($S) {
  $t = $S.Tok
  if ($null -eq $t) { return }
  $t.Text = $t.Sb.ToString()
  if ($S.Expect) { $S.Expect = $false } else { [void]$S.Tokens.Add($t) } # a redirect target is dropped
  $S.Tok = $null
}
function Close-PsStatement($S, $Statements, [bool]$Pipe = $false) {
  Close-PsToken $S
  $st = $null
  if ($S.Tokens.Count -gt 0) {
    $from = if ($null -ne $S.PipeFrom) { $S.PipeFrom } else { $S.Inherit }
    $st = @{ Tokens = $S.Tokens; From = $from }
    [void]$Statements.Add($st)
    [void]$S.Own.Add($st)
  }
  $S.PipeFrom = if ($Pipe) { $st } else { $null }
  $S.Tokens = [System.Collections.Generic.List[object]]::new()
  $S.Expect = $false
}
# A nested script: its statements join the shared list; the word that holds it gets a marker (and keeps
# the nested statements in Subs).
# Past the depth limit the opener degrades to a statement break and lexing stays FLAT in the
# calling frame (never skipped: a command after a pile of parentheses must still be seen).
function Enter-PsNested($S, [string]$Cmd, [int]$From, [string]$Close, [int]$Depth, $Statements) {
  if ($Depth -ge $script:PsMaxDepth) {
    Close-PsStatement $S $Statements
    return $From
  }
  # A { } is the scriptblock of the element being read: it is fed by what feeds that element.
  $inherit = $S.Inherit
  if ($Close -ceq '}' -and $null -ne $S.PipeFrom) { $inherit = $S.PipeFrom }
  $next = Read-PsScript $Cmd $From $Close ($Depth + 1) $Statements $inherit
  $sub = $script:PsLastOwn
  Add-PsText $S $script:PsUnresolved
  if ($null -eq $S.Tok.Subs) { $S.Tok.Subs = [System.Collections.Generic.List[object]]::new() }
  $S.Tok.Subs.AddRange($sub)
  return $next
}

# Lexes one script - the top level, or the inside of $( ) / ( ) / { } - from $I; returns the index
# just after its closer. Nested scripts append their statements to the same list.
# $Inherit = the statement that feeds the { } this script is inside of ($null at the top level).
function Read-PsScript([string]$Cmd, [int]$I, [string]$Closer, [int]$Depth, $Statements, $Inherit = $null) {
  $n = $Cmd.Length
  $S = @{
    Tok = $null; Expect = $false; Inherit = $Inherit
    Tokens = [System.Collections.Generic.List[object]]::new()
    Own = [System.Collections.Generic.List[object]]::new() # this frame's own statements (nested ones are not in it)
    PipeFrom = $null # the statement just closed by a `|`: the next statement is fed by it
  }
  while ($I -lt $n) {
    $ch = $Cmd.Substring($I, 1)
    $nx = if (($I + 1) -lt $n) { $Cmd.Substring($I + 1, 1) } else { '' }
    if ($Closer.Length -gt 0 -and $ch -ceq $Closer) {
      Close-PsStatement $S $Statements
      $script:PsLastOwn = $S.Own
      return ($I + 1)
    }
    if ($ch -ceq ')' -or $ch -ceq '}') { # a stray closer: not ours
      Close-PsToken $S
      $I++
      continue
    }
    if ($script:PsWs.Contains($ch)) { Close-PsToken $S; $I++; continue }
    if ($ch -ceq "`n" -or $ch -ceq "`r") {
      # A line break right after a `|` continues the pipeline (nothing is pending, so PipeFrom stays).
      if ($null -ne $S.Tok -or $S.Tokens.Count -gt 0) { Close-PsStatement $S $Statements } else { $S.Expect = $false }
      $I++
      continue
    }
    if ($null -eq $S.Tok -and $ch -ceq '#') { # comment to end of line
      $e = $Cmd.IndexOfAny([char[]]@([char]10, [char]13), $I)
      $I = if ($e -lt 0) { $n } else { $e }
      continue
    }
    if ($null -eq $S.Tok -and $ch -ceq '<' -and $nx -ceq '#') { # block comment
      $e = $Cmd.IndexOf('#>', $I + 2, [StringComparison]::Ordinal)
      $I = if ($e -lt 0) { $n } else { $e + 2 }
      continue
    }
    if ($ch -ceq '`') {
      if ($nx.Length -eq 0) {
        Add-PsText $S '`'
        $I++
      } elseif ($nx -ceq "`r" -or $nx -ceq "`n") {
        $len = if ($nx -ceq "`r" -and ($I + 2) -lt $n -and $Cmd.Substring($I + 2, 1) -ceq "`n") { 3 } else { 2 }
        if ($null -ne $S.Tok) { Add-PsText $S "`n" } # inside a word the escaped newline is part of it; between words it is a continuation
        $I += $len
      } else {
        Add-PsText $S $nx
        $I += 2
      }
      continue
    }
    if ($script:PsSq.Contains($ch)) { # 'literal' - '' is a quote
      Start-PsQuoted $S
      $I++
      while ($I -lt $n) {
        $e = $Cmd.IndexOfAny($script:PsSqChars, $I)
        if ($e -lt 0) { Add-PsText $S $Cmd.Substring($I); $I = $n; break }
        if ($e -gt $I) { Add-PsText $S $Cmd.Substring($I, $e - $I) }
        $I = $e
        if (($I + 1) -lt $n -and $script:PsSq.Contains($Cmd.Substring($I + 1, 1))) {
          Add-PsText $S "'"
          $I += 2
          continue
        }
        $I++
        break
      }
      continue
    }
    if ($script:PsDq.Contains($ch)) { # "expandable" - backtick escapes, "" is a quote, $( ) executes
      Start-PsQuoted $S
      $I++
      while ($I -lt $n) {
        $e = $Cmd.IndexOfAny($script:PsDqSpecial, $I)
        if ($e -lt 0) { Add-PsText $S $Cmd.Substring($I); $I = $n; break }
        if ($e -gt $I) { Add-PsText $S $Cmd.Substring($I, $e - $I) }
        $I = $e
        $c = $Cmd.Substring($I, 1)
        $d = if (($I + 1) -lt $n) { $Cmd.Substring($I + 1, 1) } else { '' }
        if ($c -ceq '`') {
          if ($d.Length -eq 0) { $I++; break }
          Add-PsText $S $d
          $I += 2
          continue
        }
        if ($script:PsDq.Contains($c)) {
          if ($script:PsDq.Contains($d)) {
            Add-PsText $S '"'
            $I += 2
            continue
          }
          $I++
          break
        }
        if ($c -ceq '$' -and $d -ceq '(') {
          if ($Depth -ge $script:PsMaxDepth) { # inside a string the opener stays text; the string must not break
            Add-PsText $S '$('
            $I += 2
          } else {
            $I = Enter-PsNested $S $Cmd ($I + 2) ')' $Depth $Statements
          }
          continue
        }
        if ($c -ceq '$' -and $d -ceq '{') {
          $close = $Cmd.IndexOf('}', $I + 2)
          $stop = if ($close -lt 0) { $n } else { $close + 1 }
          Add-PsText $S $Cmd.Substring($I, $stop - $I)
          $I = $stop
          continue
        }
        Add-PsText $S $c # a lone $
        $I++
      }
      continue
    }
    if ($ch -ceq '@' -and ($script:PsSq.Contains($nx) -or $script:PsDq.Contains($nx))) { # here-string: @' ... '@  /  @" ... "@
      # Opens only when followed by blanks and a line break ([ \t]*(\r\n?|\n)), checked by hand
      # (Regex.Match with a start offset costs O(length of the command) per call, which made this
      # branch quadratic).
      $o = $I + 2
      while ($o -lt $n -and ($Cmd[$o] -ceq ' ' -or $Cmd[$o] -ceq "`t")) { $o++ }
      $opens = $false
      if ($o -lt $n -and $Cmd[$o] -ceq "`r") {
        $o++
        if ($o -lt $n -and $Cmd[$o] -ceq "`n") { $o++ }
        $opens = $true
      } elseif ($o -lt $n -and $Cmd[$o] -ceq "`n") {
        $o++
        $opens = $true
      }
      if ($opens) {
        $expandable = $script:PsDq.Contains($nx)
        $closeSet = if ($expandable) { $script:PsDq } else { $script:PsSq }
        $breaks = if ($expandable) { $script:PsHereDqBreak } else { $script:PsLineBreak }
        $bodyStart = $o
        # The body is lexed in sequence. The terminator (quote+@) must open a line; an expandable
        # body EXECUTES its $( ) spans, which are lexed (recursively, so a here-string nested in
        # one is consumed whole) BEFORE the terminator is looked for after them; a backtick
        # escapes the next character, newline included, so the line after it does not open a line.
        # LF, CRLF and a lone CR are all line breaks (a lone CR just before the terminator ends it).
        $j = $bodyStart
        $closeAt = $n
        $lineStart = $true
        while ($j -lt $n) {
          if ($lineStart -and $closeSet.Contains($Cmd.Substring($j, 1)) -and ($j + 1) -lt $n -and $Cmd.Substring($j + 1, 1) -ceq '@') {
            $closeAt = $j
            break
          }
          $lineStart = $false
          $e = $Cmd.IndexOfAny($breaks, $j)
          if ($e -lt 0) { break }
          $bc = $Cmd.Substring($e, 1)
          if ($bc -ceq "`n" -or $bc -ceq "`r") {
            $j = $e + 1
            $lineStart = $true
          } elseif ($bc -ceq '`') {
            $j = $e + 2
          } elseif (($e + 1) -lt $n -and $Cmd.Substring($e + 1, 1) -ceq '(' -and $Depth -lt $script:PsMaxDepth) {
            $j = Read-PsScript $Cmd ($e + 2) ')' ($Depth + 1) $Statements $S.Inherit
          } else {
            $j = $e + 1
          }
        }
        Start-PsQuoted $S
        Add-PsText $S $Cmd.Substring($bodyStart, [Math]::Min($closeAt, $n) - $bodyStart)
        $I = [Math]::Min($closeAt + 2, $n)
        continue
      }
    }
    if ($ch -ceq '$' -and $nx -ceq '(') { $I = Enter-PsNested $S $Cmd ($I + 2) ')' $Depth $Statements; continue }
    if ($ch -ceq '$' -and $nx -ceq '{') { # ${name} / ${env:NAME}: a variable, not a script block
      $close = $Cmd.IndexOf('}', $I + 2)
      $stop = if ($close -lt 0) { $n } else { $close + 1 }
      Add-PsText $S $Cmd.Substring($I, $stop - $I)
      $I = $stop
      continue
    }
    if ($ch -ceq '(') { $I = Enter-PsNested $S $Cmd ($I + 1) ')' $Depth $Statements; continue }
    if ($ch -ceq '{') { $I = Enter-PsNested $S $Cmd ($I + 1) '}' $Depth $Statements; continue }
    if ($ch -ceq '>') { # > >> N> N>> *> and the stream dup N>&M
      if ($null -ne $S.Tok -and -not $S.Tok.Quoted -and [regex]::IsMatch($S.Tok.Sb.ToString(), '^(?:[0-9]|\*)$')) { $S.Tok = $null } # the fd prefix
      else { Close-PsToken $S }
      $I++
      while ($I -lt $n -and $Cmd.Substring($I, 1) -ceq '>') { $I++ }
      if ($I -lt $n -and $Cmd.Substring($I, 1) -ceq '&') {
        $I++
        while ($I -lt $n -and [regex]::IsMatch($Cmd.Substring($I, 1), '[0-9-]')) { $I++ }
      } else {
        $S.Expect = $true
      }
      continue
    }
    if ($ch -ceq ';' -or $ch -ceq '|') { Close-PsStatement $S $Statements ($ch -ceq '|'); $I++; continue } # ; | || end a statement; a lone | feeds the next one (|| ends the feed)
    if ($ch -ceq '&') {
      if ($nx -ceq '&') { Close-PsStatement $S $Statements; $I += 2; continue }
      Close-PsToken $S
      # After a word, a lone & runs the pipeline in the background and ends the statement, like ;
      # (otherwise the next statement's words would be read as flags of this one). First in a statement
      # it is the call operator.
      if ($S.Tokens.Count -gt 0) { Close-PsStatement $S $Statements }
      else { [void]$S.Tokens.Add(@{ Sb = $null; Text = '&'; Quoted = $false; Op = $true; Subs = $null }) }
      $I++
      continue
    }
    Add-PsText $S $ch
    $I++
  }
  Close-PsStatement $S $Statements
  $script:PsLastOwn = $S.Own
  return $n
}

# Name comparisons are ordinal and ASCII-only on both legs: -ceq/-eq are culture-aware here (they ignore
# U+FEFF and friends), and ToLower differs between JS and .NET outside ASCII. So: [string]::Equals with
# Ordinal, HashSet/Dictionary with an ordinal comparer, and Get-PsLower for the case fold.
function Test-PsEq([string]$A, [string]$B) { return [string]::Equals($A, $B, [StringComparison]::Ordinal) }
function Get-PsLower([string]$S) {
  $sb = [System.Text.StringBuilder]::new($S.Length)
  foreach ($c in $S.ToCharArray()) {
    if ($c -ge [char]65 -and $c -le [char]90) { [void]$sb.Append([char]([int]$c + 32)) } else { [void]$sb.Append($c) }
  }
  return $sb.ToString()
}
function Get-PsTrim([string]$S) {
  $a = 0
  $b = $S.Length
  while ($a -lt $b -and [regex]::IsMatch($S.Substring($a, 1), $script:PsBlank)) { $a++ }
  while ($b -gt $a -and [regex]::IsMatch($S.Substring($b - 1, 1), $script:PsBlank)) { $b-- }
  return $S.Substring($a, $b - $a)
}
# The text of a word: its own text without the nested-span markers, then the text of those spans
# (iex ("git reset --hard") holds its string in a nested statement).
function Get-PsArgText($T) {
  $base = ([string]$T.Text).Replace($script:PsUnresolved, '')
  if ($null -eq $T.Subs) { return $base }
  $parts = [System.Collections.Generic.List[string]]::new()
  foreach ($sub in $T.Subs) { $parts.Add((Get-PsStmtText $sub)) }
  return ($base + ' ' + ($parts -join ' '))
}
function Get-PsStmtText($St) {
  $parts = [System.Collections.Generic.List[string]]::new()
  foreach ($t in $St.Tokens) { $parts.Add((Get-PsArgText $t)) }
  return ($parts -join ' ')
}
# The program a word names: edge blanks trimmed, directory and .exe dropped, lowercase.
function Get-PsCommandName($T) {
  $w = Get-PsTrim (([string]$T.Text).Replace($script:PsUnresolved, ''))
  $name = Get-PsLower $w.Substring($w.LastIndexOfAny([char[]]@([char]0x5C, [char]0x2F)) + 1)
  if ($name.EndsWith('.exe', [StringComparison]::Ordinal)) { return $name.Substring(0, $name.Length - 4) }
  return $name
}
# Text beginning with a prefix, ordinally.
function Test-PsStarts([string]$S, [string]$Prefix) { return $S.StartsWith($Prefix, [StringComparison]::Ordinal) }

# A program that runs the text of an argument as a script: the guard cannot lex that script (it may be
# PowerShell, cmd, sh or a git alias), so the SAME rules run over its de-quoted text with the text
# split - block on doubt. $St.Tokens[$K] is the word in command position; returns the script texts
# (none when it is not such a program). Per program:
#  - Invoke-Expression/iex: every argument; and the text piped INTO any such program ("..." | iex);
#  - pwsh/powershell: -Command/-c (and -cwa/-CommandWithArgs, and the prefixes pwsh accepts), and the rest
#    of the statement, because pwsh joins its arguments; powershell 5.1 without -File also reads its first
#    positional as -Command, pwsh 7 reads it as a file, so it is not a script;
#  - cmd: /c, /k or /r (also glued: /c"..."), the rest is the script;
#  - bash/sh/zsh/dash/ksh: the value after -c (also bundled, -lc), skipping options and --;
#  - wsl: the rest of the statement (wsl bash -c "...", -e, --exec);
#  - Start-Process/saps/start: every argument, commas read as blanks (-ArgumentList "a","b");
#  - git: the commands git itself runs (see Get-PsGitScripts).
# Plain string operations and (?![\s\S]) instead of $: JS and .NET would otherwise differ on a trailing
# newline or on what . matches, and the two legs must decide alike.
function Get-PsScripts($St, [int]$K) {
  $kind = $null
  if (-not $script:PsPrograms.TryGetValue((Get-PsCommandName $St.Tokens[$K]), [ref]$kind)) { return @() }
  $args2 = [System.Collections.Generic.List[object]]::new()
  for ($x = $K + 1; $x -lt $St.Tokens.Count; $x++) { if (-not $St.Tokens[$x].Op) { $args2.Add($St.Tokens[$x]) } }
  $texts = [System.Collections.Generic.List[string]]::new()
  foreach ($a in $args2) { $texts.Add((Get-PsArgText $a)) }
  $out = [System.Collections.Generic.List[string]]::new()
  if ($kind -cne 'git' -and $kind -cne 'start') {
    # Up to 16 pipeline elements back (a bound: every iex in a long chain would otherwise re-read the whole chain).
    $d = 0
    for ($s = $St.From; $null -ne $s -and $d -lt 16; $s = $s.From) { $out.Add((Get-PsStmtText $s)); $d++ }
  }
  if ($kind -ceq 'iex' -or $kind -ceq 'wsl') {
    # iex("...") glues the parenthesis to the word: its spans are the first argument.
    if ($kind -ceq 'iex' -and $null -ne $St.Tokens[$K].Subs) {
      $glued = [System.Collections.Generic.List[string]]::new()
      foreach ($sub in $St.Tokens[$K].Subs) { $glued.Add((Get-PsStmtText $sub)) }
      $out.Add(($glued -join ' '))
    }
    $out.Add(($texts -join ' '))
  } elseif ($kind -ceq 'start') {
    $out.Add(($texts -join ' ').Replace(',', ' '))
    Get-PsStartScripts $args2 $texts $out
  } elseif ($kind -ceq 'pwsh' -or $kind -ceq 'ps5') {
    $found = -1
    for ($i = 0; $i -lt $args2.Count; $i++) { if ($script:PsPwshCommand.Contains((Get-PsLower ([string]$args2[$i].Text)))) { $found = $i; break } }
    if ($found -ge 0) {
      $out.Add(($texts.GetRange($found + 1, $texts.Count - $found - 1) -join ' '))
    } elseif ($kind -ceq 'ps5') {
      $file = $false
      foreach ($a in $args2) { if ($script:PsPwshFile.Contains((Get-PsLower ([string]$a.Text)))) { $file = $true; break } }
      if (-not $file) { $out.Add(($texts -join ' ')) }
    }
  } elseif ($kind -ceq 'cmd') {
    for ($i = 0; $i -lt $args2.Count; $i++) {
      $a = [string]$args2[$i].Text
      if ($a.Length -ge 2 -and (Test-PsEq $a.Substring(0, 1) '/') -and 'ckr'.Contains((Get-PsLower $a.Substring(1, 1)))) {
        $glued = $texts[$i]
        if ($glued.Length -ge 2) { $glued = $glued.Substring(2) } else { $glued = '' }
        $out.Add($glued + ' ' + ($texts.GetRange($i + 1, $texts.Count - $i - 1) -join ' '))
        break
      }
    }
  } elseif ($kind -ceq 'sh') {
    for ($i = 0; $i -lt $args2.Count; $i++) {
      if ([regex]::IsMatch([string]$args2[$i].Text, '^-[a-zA-Z]*c[a-zA-Z]*(?![\s\S])', 'None')) {
        $j = $i + 1
        while ($j -lt $args2.Count -and (Test-PsStarts ([string]$args2[$j].Text) '-')) {
          $j++
          if (Test-PsEq ([string]$args2[$j - 1].Text) '--') { break }
        }
        if ($j -lt $args2.Count) { $out.Add($texts[$j]) }
        break
      }
    }
  } else {
    Get-PsGitScripts $args2 $texts $out
  }
  return $out.ToArray()
}

# Start-Process takes its parameters in any order, but the rules need the program before its arguments. It is
# read WITHOUT a list of its parameters (a hand-made list of the switches failed three times against the real
# binder: it accepts prefixes of aliases, an alias can be a value parameter, and a future PowerShell adds more).
# Besides the text in order of appearance (Get-PsScripts), this builds one text: the words that are no parameter name
# and no part of -ArgumentList (any of them may be the program, since any parameter value is one too) that hold
# "git", then the -ArgumentList/-Args values (any prefix, -ArgumentList:"x", an array, a comma list), then the
# other such words (plus the canonical scripts, at the end). One text, not one per word: the cost stays linear. A word that is literally git and is the
# value of another parameter (-WorkingDirectory git) therefore pairs with a destructive -ArgumentList: a known
# false positive, fail-closed. Without any word holding "git" no rule can match, so nothing is built.
function Get-PsStartScripts($Args2, $Texts, $Out) {
  $named = [System.Collections.Generic.List[string]]::new() # the values of -ArgumentList
  $gitWords = [System.Collections.Generic.List[string]]::new()
  $otherWords = [System.Collections.Generic.List[string]]::new()
  for ($q = 0; $q -lt $Args2.Count; $q++) {
    $word = [string]$Args2[$q].Text
    $candidate = [string]$Texts[$q]
    if (-not $Args2[$q].Quoted -and $word.Length -ge 2 -and (Test-PsStarts $word '-')) {
      $colon = $word.IndexOf([char]':')
      $name = if ($colon -ge 0) { Get-PsLower $word.Substring(1, $colon - 1) } else { Get-PsLower $word.Substring(1) }
      if ($name.Length -gt 0) {
        if ((Test-PsStarts 'argumentlist' $name) -or (Test-PsStarts 'args' $name)) {
          $value = if ($colon -ge 0) { $candidate.Substring($colon + 1) } else { '' }
          if ($colon -lt 0 -or $value.Length -eq 0) {
            if (($q + 1) -ge $Args2.Count) { break }
            $q++
            $value = [string]$Texts[$q]
          }
          while (($q + 1) -lt $Args2.Count -and ($value.EndsWith(',', [StringComparison]::Ordinal) -or (Test-PsStarts ([string]$Texts[$q + 1]) ','))) { # "a", "b"  /  "a" ,"b"
            $q++
            $value = $value + ' ' + [string]$Texts[$q]
          }
          $named.Add($value)
          continue
        }
        if ($colon -lt 0 -or $candidate.Length -eq ($colon + 1)) { continue } # a parameter name (its value is the next word)
        $candidate = $candidate.Substring($colon + 1) # -FilePath:git
      }
    }
    if ((Get-PsLower $candidate).Contains('git')) { $gitWords.Add($candidate) } else { $otherWords.Add($candidate) }
  }
  if ($gitWords.Count -gt 0) {
    $parts = [System.Collections.Generic.List[string]]::new()
    $parts.AddRange($gitWords)
    $parts.AddRange($named)
    $parts.AddRange($otherWords)
    $Out.Add(($parts -join ' ').Replace(',', ' '))
  }
  # The canonical scripts: "git <ArgumentList>", and "<interpreter> <ArgumentList>" once per interpreter among the words, with no
  # other word in them. The grouped text above can be polluted by the value of another parameter (a rule's exception such as
  # --staged\b has no left anchor: -RedirectStandardOutput:--staged would hide a destructive restore .).
  if ($named.Count -eq 0) { return }
  $text = ($named -join ' ').Replace(',', ' ')
  if ($gitWords.Count -gt 0) { $Out.Add('git ' + $text) }
  $seen = New-PsSet @()
  foreach ($word in @($gitWords) + @($otherWords)) {
    $name = Get-PsCommandName @{ Text = $word }
    $kind = $null
    if ($script:PsPrograms.TryGetValue($name, [ref]$kind) -and $kind -cne 'git' -and $kind -cne 'start' -and $kind -cne 'iex' -and $seen.Add($name)) {
      $Out.Add($name + ' ' + $text)
    }
  }
}

# The commands git itself runs. An alias value with a leading ! is a shell command; without it, it is
# a git subcommand line, so it is read as "git <value>".
function Add-PsAlias([string]$Value, $Out) {
  if (Test-PsStarts $Value '!') { $Out.Add($Value.Substring(1)) } else { $Out.Add('git ' + $Value) }
}
function Get-PsGitScripts($Args2, $Texts, $Out) {
  $j = 0 # global options: -c <name>=<value> can define an alias; the others are skipped
  while ($j -lt $Args2.Count) {
    $a = [string]$Args2[$j].Text
    if (Test-PsEq $a '-c') {
      if (($j + 1) -lt $Args2.Count) {
        $kv = [string]$Texts[$j + 1]
        $e = $kv.IndexOf([char]'=') # the char overload is ordinal (the string one is culture-aware)
        if ($e -ge 0 -and (Test-PsStarts (Get-PsLower $kv) 'alias.')) { Add-PsAlias $kv.Substring($e + 1) $Out }
      }
      $j += 2
    } elseif ((Test-PsEq $a '-C') -or (Test-PsEq $a '--git-dir') -or (Test-PsEq $a '--work-tree') -or (Test-PsEq $a '--namespace') -or (Test-PsEq $a '--super-prefix') -or (Test-PsEq $a '--config-env') -or (Test-PsEq $a '--attr-source')) {
      $j += 2
    } elseif (Test-PsStarts $a '-') {
      $j++
    } else {
      break
    }
  }
  if ($j -ge $Args2.Count) { return }
  $sub = Get-PsLower ([string]$Args2[$j].Text)
  for ($q = $j + 1; $q -lt $Args2.Count; $q++) {
    $a = [string]$Args2[$q].Text
    if ((Test-PsEq $sub 'submodule') -and (Test-PsEq (Get-PsLower $a) 'foreach')) {
      $Out.Add(($Texts.GetRange($q + 1, $Texts.Count - $q - 1) -join ' '))
      return
    }
    if ((Test-PsEq $sub 'bisect') -and (Test-PsEq (Get-PsLower $a) 'run')) {
      $Out.Add(($Texts.GetRange($q + 1, $Texts.Count - $q - 1) -join ' '))
      return
    }
    if (Test-PsEq $sub 'rebase') {
      if (Test-PsEq $a '--exec') {
        if (($q + 1) -lt $Args2.Count) { $Out.Add([string]$Texts[$q + 1]) }
      } elseif (Test-PsStarts $a '--exec=') {
        $Out.Add($a.Substring(7))
      } elseif ([regex]::IsMatch($a, '^-[a-zA-Z]*x', 'None')) { # -x <cmd>, -x<cmd>, and bundles such as -ix <cmd>
        $attached = $a.Substring($a.IndexOf([char]'x') + 1)
        if ($attached.Length -ne 0) { $Out.Add($attached) } elseif (($q + 1) -lt $Args2.Count) { $Out.Add([string]$Texts[$q + 1]) }
      }
    }
    if ((Test-PsEq $sub 'config') -and (Test-PsStarts (Get-PsLower $a) 'alias.') -and ($q + 1) -lt $Args2.Count) { Add-PsAlias ([string]$Texts[$q + 1]) $Out }
  }
}

# One text segment per statement, for the SAME rules the text split feeds. A quoted word without
# whitespace is read without its quotes; a quoted word WITH whitespace is a single value that the
# rules must never read as a flag or a subcommand, so it becomes a neutral placeholder. The word in
# command position (first, or after `&`) is the program: a quoted path with spaces keeps its
# letters (so & "C:\Program Files\Git\cmd\git.exe" ... is still git) with the blanks made inert.
function Get-PsSegments([string]$Command) {
  $statements = [System.Collections.Generic.List[object]]::new()
  [void](Read-PsScript $Command 0 '' 0 $statements)
  $segments = [System.Collections.Generic.List[string]]::new()
  foreach ($st in $statements) {
    $words = [System.Collections.Generic.List[string]]::new()
    $head = $true
    for ($k = 0; $k -lt $st.Tokens.Count; $k++) {
      $t = $st.Tokens[$k]
      if ($t.Op) {
        $words.Add($t.Text)
        $head = $true
        continue
      }
      if ($head) {
        foreach ($scriptText in (Get-PsScripts $st $k)) {
          foreach ($part in ($scriptText -split '&&|\|\||;|\||\r?\n')) { $segments.Add((Get-GitNormalized ([string]$part))) } # the text split, as in POSIX mode
        }
      }
      # The program word: Windows drops the blanks at its edges (& "git " reset runs git), so trim them first.
      if ($t.Quoted -and [regex]::IsMatch($t.Text, $script:PsBlank)) {
        if ($head) { $words.Add([regex]::Replace((Get-PsTrim $t.Text), $script:PsBlank, '_')) } else { $words.Add($script:PsValue) }
      } else {
        $words.Add($t.Text)
      }
      $head = $false
    }
    Remove-PsGitGlobals $st $words
    $segments.Add($words -join ' ')
  }
  return $segments.ToArray()
}

# -- Git global options ------------------------------------------------------------------------
# What stands between git and the subcommand (git -C <path> switch ...) is git's own: global options
# (git help git), never the subcommand's flags. The rules search the whole segment for a flag, so they read
# that -C as "switch -C". The segment is normalized BEFORE the rules run: the global options and their values
# are dropped; the subcommand and everything after it stay as written, so what each rule blocks is unchanged.
# Fail-closed: when anything is not certain the segment is left as it was (that is the decision before this
# existed, never a bypass): an option git does not list, a value that is not a simple word in the text split (a
# quote, a variable, a brace, a backslash or backtick, an empty word; in PowerShell mode the lexed words of the main
# command are exact, so there only a variable or subexpression, a blank or an empty word counts), a region
# with no subcommand, a -c alias.* / --config-env alias.* (an alias hides the subcommand; the PowerShell mode reads
# its body), a git word that is not the FIRST word holding "git" (a later one would let a subcommand flag pass as a
# global option), a command prefix with quotes, or a region longer than 64 words. Same code as the .mjs leg.
$script:GitGlobalFlags = New-PsSet @('-p', '-P', '--paginate', '--no-pager', '--bare', '--no-replace-objects', '--no-lazy-fetch',
  '--no-optional-locks', '--no-advice', '--literal-pathspecs', '--glob-pathspecs', '--noglob-pathspecs', '--icase-pathspecs', '--exec-path')
# Options whose value is the NEXT word, whatever it looks like (-C -x switch: the value of -C is -x).
$script:GitGlobalValued = New-PsSet @('-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source')
$script:GitGlobalEquals = @('--git-dir=', '--work-tree=', '--namespace=', '--exec-path=', '--super-prefix=', '--config-env=', '--attr-source=')
$script:GitMaxTokens = 64
# The program word: git, git.exe, or a path that ends in it. The text before it: plain words only.
$script:GitProgram = '^(?:[A-Za-z0-9_.\/\\:~+=-]*[\/\\])?[Gg][Ii][Tt](?:\.[Ee][Xx][Ee])?(?![\s\S])'
$script:GitPrefix = '^[A-Za-z0-9_.\/:=+~ \t-]*(?![\s\S])'
$script:GitPlainWord = '^[A-Za-z0-9_.\/:=+~-]+(?![\s\S])'
$script:GitPsWord = '^[A-Za-z0-9_.\/\\:=+~-]+(?![\s\S])'

# 1 = a global option without a value, 2 = takes the next word as its value, 0 = not one git lists.
function Get-GitGlobalKind([string]$A) {
  if ($script:GitGlobalFlags.Contains($A)) { return 1 }
  if ($script:GitGlobalValued.Contains($A)) { return 2 }
  foreach ($p in $script:GitGlobalEquals) {
    if (Test-PsStarts $A $p) {
      if (Test-PsStarts (Get-PsLower $A) '--config-env=alias.') { return 0 }
      return 1
    }
  }
  return 0
}
# How many leading words of $Toks (@{ Text; Ok; Start }) are global options and their values: the subcommand is the
# word at that index. -1 when it cannot be told for certain (see the header above); 0 when there are none.
function Get-GitGlobalsLength($Toks) {
  $j = 0
  while ($j -lt $Toks.Count) {
    if (-not $Toks[$j].Ok) { return -1 }
    $a = [string]$Toks[$j].Text
    if ($a.Length -eq 0 -or -not (Test-PsStarts $a '-')) { return $j }
    $kind = Get-GitGlobalKind $a
    if ($kind -eq 0) { return -1 }
    if ($kind -eq 2) {
      if (($j + 1) -ge $Toks.Count -or -not $Toks[$j + 1].Ok) { return -1 }
      if (((Test-PsEq $a '-c') -or (Test-PsEq $a '--config-env')) -and (Test-PsStarts (Get-PsLower ([string]$Toks[$j + 1].Text)) 'alias.')) { return -1 }
      $j++
    }
    $j++
  }
  return -1
}
# POSIX mode, and the text of a script (bash -c, cmd /c, Start-Process, an alias): the FIRST word that holds "git" must be
# the program. Words are cut at blanks and each must be SIMPLE (GitPlainWord: no quote, no $, no brace, no backslash): the
# text may be parsed AGAIN by what runs it (eval, watch, ssh, wsl, parallel, cmd), and a quoted value such as ". reset --hard"
# is one word for the first reading and three for the second. A word that is not simple stops the normalization.
function Get-GitNormalized([string]$Seg) {
  $m = [regex]::Match($Seg, '\b[Gg][Ii][Tt]\b')
  if (-not $m.Success) { return $Seg }
  $a = $m.Index
  while ($a -gt 0 -and [int]$Seg[$a - 1] -ne 32 -and [int]$Seg[$a - 1] -ne 9) { $a-- }
  $b = $m.Index + 3
  while ($b -lt $Seg.Length -and [int]$Seg[$b] -ne 32 -and [int]$Seg[$b] -ne 9) { $b++ }
  if (-not [regex]::IsMatch($Seg.Substring($a, $b - $a), $script:GitProgram)) { return $Seg }
  if (-not [regex]::IsMatch($Seg.Substring(0, $a), $script:GitPrefix)) { return $Seg }
  $toks = [System.Collections.Generic.List[object]]::new()
  $k = $b
  while ($toks.Count -lt $script:GitMaxTokens) {
    while ($k -lt $Seg.Length -and ([int]$Seg[$k] -eq 32 -or [int]$Seg[$k] -eq 9)) { $k++ }
    if ($k -ge $Seg.Length) { break }
    $e = $k
    while ($e -lt $Seg.Length -and [int]$Seg[$e] -ne 32 -and [int]$Seg[$e] -ne 9) { $e++ }
    $word = $Seg.Substring($k, $e - $k)
    $ok = [regex]::IsMatch($word, $script:GitPlainWord)
    $toks.Add(@{ Text = $(if ($ok) { $word } else { '' }); Ok = $ok; Start = $k })
    if (-not $ok) { break }
    $k = $e
  }
  $drop = Get-GitGlobalsLength $toks
  if ($drop -gt 0) { return $Seg.Substring(0, $b) + ' ' + $Seg.Substring([int]$toks[$drop].Start) }
  return $Seg
}
# PowerShell mode: the words of one statement, already lexed (a word holds exactly what git receives). The program
# is the first word that is no &; the words are dropped in place.
function Remove-PsGitGlobals($St, $Words) {
  $k0 = -1
  for ($x = 0; $x -lt $St.Tokens.Count; $x++) { if (-not $St.Tokens[$x].Op) { $k0 = $x; break } }
  if ($k0 -lt 0 -or -not [regex]::IsMatch([string]$Words[$k0], $script:GitProgram)) { return }
  $toks = [System.Collections.Generic.List[object]]::new()
  for ($x = $k0 + 1; $x -lt $Words.Count -and $toks.Count -lt $script:GitMaxTokens; $x++) {
    $toks.Add(@{ Text = [string]$Words[$x]; Ok = [regex]::IsMatch([string]$Words[$x], $script:GitPsWord) })
  }
  $drop = Get-GitGlobalsLength $toks
  if ($drop -gt 0) { $Words.RemoveRange($k0 + 1, $drop) }
}

try {
  # The payload is UTF-8 JSON: decode the raw stdin bytes as UTF-8, whatever the console code page is
  # (this file requires PowerShell 7+; the console's own encoding is left alone). Reading through
  # [Console]::In would decode with the OEM code page and garble every non-ASCII character (a smart
  # quote), so this leg would decide differently from the .mjs leg. Same as the writegate .ps1, except
  # that the BOM is NOT detected: the .mjs leg keeps it (JSON.parse then fails and the payload is
  # allowed), while a detecting StreamReader would strip it and the legs would disagree.
  $reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput(), [System.Text.UTF8Encoding]::new($false), $false)
  $raw = $reader.ReadToEnd()
  if (-not $raw) { exit 0 }
  $data = $null
  try { $data = $raw | ConvertFrom-Json } catch { exit 0 }
  if ($data.tool_name -eq 'apply_patch') { exit 0 }
  $command = $data.tool_input.command
  if ($null -eq $command) { $command = $data.tool_input.cmd }
  if (-not ($command -is [string])) { exit 0 }
  # PowerShell mode (tool_name "PowerShell") reads the command with PowerShell's rules; the raw
  # "git" pre-check is skipped there because the word can be spelled g`it or g'i't.
  $powershell = (($data.tool_name -is [string]) -and (Test-PsEq $data.tool_name 'PowerShell'))
  if (-not $powershell -and $command -notmatch '\bgit\b') { exit 0 }

  # -match (case-insensitive) recognizes the command: "Git reset --hard" is also blocked.
  # -cmatch (case-sensitive) is mandatory on the FLAGS: -D/-C/-S/-W destroy, -d/-c/-s/-w do not.
  $rules = @(
    @{ Name = 'git push --force / -f'
       # --force-with-lease does NOT match "--force(\s|$)" - the exception is automatic.
       # Short flags may come bundled (git push -uf origin main) - match the f inside the bundle.
       Test = { param($s) ($s -match '\bgit\b.*\bpush\b') -and (($s -cmatch '(^|\s)--force(\s|$)') -or ($s -cmatch '(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)')) }
       Why  = 'a forced push rewrites remote history and can erase other people''s commits.'
       Safe = 'use --force-with-lease (it only overwrites if the remote is where you expect) - and only on the user''s explicit request.' },
    @{ Name = 'git reset --hard'
       Test = { param($s) ($s -match '\bgit\b.*\breset\b') -and ($s -cmatch '(^|\s)--hard\b') }
       Why  = 'discards commits and working-tree changes with no way back.'
       Safe = 'create a return point first (named stash or WIP commit) and follow the pelizzai-resume skill procedure.' },
    @{ Name = 'git clean -f'
       Test = { param($s) ($s -match '\bgit\b.*\bclean\b') -and (($s -cmatch '(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)') -or ($s -cmatch '(^|\s)--force\b')) }
       Why  = 'deletes untracked files irreversibly (there is no stash or reflog for them).'
       Safe = 'list first with git clean -n and confirm with the user what will be deleted.' },
    @{ Name = 'git branch -D / --delete --force'
       # -D is case-sensitive (-d is safe); it may come bundled (git branch -qD name).
       # The long form `--delete --force` (in any order) is the SAME operation as -D:
       # without it, the hook would have a trivial bypass via a mere change of spelling.
       # -M is NOT included: renaming a branch is the canonical git init step (git branch -M main).
       Test = { param($s) ($s -match '\bgit\b.*\bbranch\b') -and (($s -cmatch '(^|\s)-[a-zA-Z]*D[a-zA-Z]*(\s|$)') -or (($s -cmatch '(^|\s)--delete(\s|$)') -and (($s -cmatch '(^|\s)--force(\s|$)') -or ($s -cmatch '(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)')))) }
       Why  = 'forces the removal of a branch that is NOT merged - its commits may be lost.'
       Safe = 'use -d (it only deletes an already-merged branch) or confirm the discard with the user (pelizzai-finish requires the literal text "discard").' },
    @{ Name = 'git checkout . / checkout [<ref>] -- .'
       # Covers "checkout .", "checkout -- .", "checkout <ref> -- ." and the "./" form (all discard the working tree).
       # checkout -- <file> is NOT included: discarding a named file is a routine operation.
       Test = { param($s) ($s -match '\bgit\b.*\bcheckout\b(\s+--)?\s+\.\/?(\s|$)') -or ($s -match '\bgit\b.*\bcheckout\b\s+\S+\s+--\s+\.\/?(\s|$)') }
       Why  = 'overwrites ALL uncommitted changes in the working tree.'
       Safe = 'create a return point first (git stash push -u -m "<reason>") or restore only specific files.' },
    @{ Name = 'git checkout -f / -B'
       # The same two destructions the hook already blocks under another spelling:
       #  -f/--force == `git checkout .`  (overwrites the whole working tree)
       #  -B         == `git switch -C`   (overwrites an existing branch)
       # Blocking one spelling while allowing the other would leave a hole in the gate as big as the gate itself.
       # Lowercase -b and `checkout -- <file>` are NOT included: neither destroys.
       Test = { param($s) ($s -match '\bgit\b.*\bcheckout\b') -and (($s -cmatch '(^|\s)--force(\s|$)') -or ($s -cmatch '(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)') -or ($s -cmatch '(^|\s)-[a-zA-Z]*B[a-zA-Z]*(\s|$)')) }
       Why  = '-f discards ALL uncommitted changes; -B overwrites an existing branch and the commits that only existed there.'
       Safe = 'create a return point first (git stash push -u -m "<reason>"); to create a branch use -b, which fails if it already exists.' },
    @{ Name = 'git switch -C / --force-create'
       # -C is case-sensitive (-c/--create is safe: it fails if the branch already exists).
       Test = { param($s) ($s -match '\bgit\b.*\bswitch\b') -and (($s -cmatch '(^|\s)--force-create(\s|$)') -or ($s -cmatch '(^|\s)-[a-zA-Z]*C[a-zA-Z]*(\s|$)')) }
       Why  = 'overwrites an existing branch with the current starting point - the commits that only existed there are lost.'
       Safe = 'use -c/--create (it fails if the branch already exists); overwriting requires an explicit user decision.' },
    @{ Name = 'git restore . (working tree)'
       # Without --staged/-S (or with explicit --worktree/-W), restore discards the working tree. "./" == ".".
       # The "." target is mandatory: git restore <file> is routine, and requiring the "." keeps the hook
       # blind to "restore" appearing in paths, messages and filters (git add src/restore.ts).
       Test = { param($s) ($s -match '\bgit\b.*\brestore\b') -and ($s -cmatch '(^|\s)\.\/?(\s|$)') -and ((-not (($s -cmatch '--staged\b') -or ($s -cmatch '(^|\s)-S(\s|$)'))) -or ($s -cmatch '--worktree\b') -or ($s -cmatch '(^|\s)-W(\s|$)')) }
       Why  = 'without --staged, restore discards working-tree changes with no way back.'
       Safe = 'git restore --staged . only unstages (safe); to truly discard, create a return point (stash) and confirm with the user.' },
    @{ Name = 'git worktree remove --force'
       Test = { param($s) ($s -match '\bgit\b.*\bworktree\b.*\bremove\b') -and (($s -cmatch '(^|\s)--force(\s|$)') -or ($s -cmatch '(^|\s)-[a-zA-Z]*f[a-zA-Z]*(\s|$)')) }
       Why  = 'removes a dirty worktree and erases with it the uncommitted changes that lived there.'
       Safe = 'inspect the worktree, preserve its contents and use git worktree remove without --force.' }
  )

  # Parse per shell segment (&&, ||, ;, |, line breaks) so flags from one command
  # (e.g. rm -f) are not attributed to the git of another segment.
  $segments = if ($powershell) { Get-PsSegments $command } else { @($command -split '&&|\|\||;|\||\r?\n' | ForEach-Object { Get-GitNormalized ([string]$_) }) }
  foreach ($seg in $segments) {
    foreach ($rule in $rules) {
      if (& $rule.Test $seg) {
        [Console]::Error.WriteLine("PelizzAI guardrails: command redirected - $($rule.Name).")
        [Console]::Error.WriteLine("Why: $($rule.Why)")
        [Console]::Error.WriteLine("Redirected to: $($rule.Safe)")
        [Console]::Error.WriteLine('(Opt-in git guard hook. If the user EXPLICITLY asked for this operation, ask them to run it manually or to review the hook in their platform''s hook settings.)')
        exit 2
      }
    }
  }
} catch {
  # fail-open: a hook error never locks the user out
}
exit 0
