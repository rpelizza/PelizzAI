#!/usr/bin/env pwsh
# PelizzAI - writegate hook (PreToolUse), PowerShell variant. OPT-IN.
# Fail-CLOSED on the invariant, fail-OPEN on error. Requires PowerShell 7+ (pwsh).
#
# Equivalent to pelizzai-writegate.mjs (identical behavior), for fleets without Node.
# Safety net that moves the TWO irreversible autonomies of the redesign from model
# obedience to executable enforcement: writing product without isolation and writing code
# before the gate is ratified. It does NOT decide the route - it hands control back to the
# human gate. Mirrors the spirit and safety envelope of pelizzai-guardrails.ps1.
#
# Fires BEFORE the write, on two sibling matchers that share this same file:
#  - Write | Edit | MultiEdit | NotebookEdit  -> reads tool_input.file_path / .notebook_path;
#  - Bash | PowerShell                        -> detects write redirection in
#    tool_input.command (>, >>, &>, tee, sed -i, Set-Content/Add-Content/Out-File) to
#    paths INSIDE the project root. Same rule on both sides. Null sinks (NUL, $null,
#    /dev/null) and targets that resolve OUTSIDE the root (incl. $env:TEMP, %TEMP%,
#    absolutes) are never product writes and never block.
#
# POWERSHELL MODE (activated ONLY by tool_name "PowerShell"; every other payload keeps the Bash
# analysis bit for bit): tool_input.command is read with PowerShell's own quoting/escape rules and
# the targets of Set-Content/Add-Content/Out-File/Tee-Object/New-Item/mkdir/Copy-Item/Move-Item/
# Rename-Item/Remove-Item/Clear-Content/Set-Item/Export-Csv/Export-Clixml/Compress-Archive (and
# their aliases), Invoke-WebRequest/Invoke-RestMethod -OutFile and the redirections > >> N> *>
# are fed to the same Rules A/B. See "PowerShell mode" below.
# KNOWN GAPS of that mode, accepted by the user: .NET calls ([IO.File]::WriteAllText),
# Invoke-Expression, nested interpreters (pwsh/powershell -Command/-c, cmd /c, bash/sh -c: their
# command line is not analysed), a command held in a variable (& $g), running a script by path, an
# untracked Set-Location, parameter abbreviation, splatting, Expand-Archive and Start-Process.
#
# RULE A (invariant, both modes) - isolation before the first write:
#   writing a PRODUCT path (outside pelizzai/) inside the root while on a protected branch
#   (main/master/develop/dev, plus origin/HEAD's default) or on a detached HEAD -> BLOCKS.
#   CARVE-OUT: metadata writes in pelizzai/** are allowed even here (the system updating itself;
#   it is file writes only - the commit still follows the task-branch flow).
#
# RULE B (consumer only: pelizzai/ exists and this is NOT the source repo) - no code before the gate:
#   writing a PRODUCT path (outside pelizzai/) while pelizzai/data/state.md does NOT
#   contain "kickoff: ratified" -> BLOCKS. Writes in pelizzai/ are always allowed
#   (they are the artifacts that record the gate itself).
#   DELIBERATE SCOPE: the hook locks ONE marker - the kickoff. The greenfield stages
#   (discovery -> spec -> stress -> approval -> plan -> stress -> approval) remain
#   mandatory, but they live in the skills, NOT in runtime enforcement: turning them into
#   a file turnstile locked out legitimate work whenever the state fell one step behind
#   the conversation. Doctrine in the skills; in the hook, only the invariant.
#   In SOURCE MODE (PelizzAI source repo: sentinel pelizzai-source-repo.txt) Rule B is
#   SKIPPED - there the marker lives in the native execution record.
#
# Block: exit 2 + reason and safe path on stderr. Errors in the hook ITSELF and cases it
# cannot decide safely: exit 0 (fail-open - a bug or false positive never locks the user
# out). A missing state.md is NOT such a case when the repo carries the harness (pelizzai/
# or the pelizzai-core skill): there the gate never ran and the write BLOCKS - ratifying
# the gate writes the marker and creates the file. Only a repo with no harness footprint
# at all fails open, warning at most once per window.
#
# Install (opt-in, recommended by pelizzai-onboard at bootstrap, merged without overwriting
# existing hooks/permissions). Claude Code example in .claude/settings.json - BOTH matchers:
# For Codex use scripts/install-hooks.mjs --platform codex (registers .codex/hooks.json).
#   { "hooks": { "PreToolUse": [
#       { "matcher": "Write|Edit|MultiEdit|NotebookEdit", "hooks": [
#           { "type": "command",
#             "command": "pwsh -NoProfile -File \"${CLAUDE_PROJECT_DIR}/.claude/hooks/pelizzai-writegate.ps1\"" } ] },
#       { "matcher": "Bash|PowerShell", "hooks": [
#           { "type": "command",
#             "command": "pwsh -NoProfile -File \"${CLAUDE_PROJECT_DIR}/.claude/hooks/pelizzai-writegate.ps1\"" } ] } ] } }
#
# Manual test (in a PowerShell shell):
#   '{"tool_input":{"file_path":"src/app.ts"},"cwd":"/path/to/repo"}' | pwsh -NoProfile -File pelizzai-writegate.ps1; echo $LASTEXITCODE
#   -> on a protected branch or without "kickoff: ratified": reason on stderr and exit 2;
#      otherwise (task branch with the kickoff ratified, or outside the repo): exit 0.
#
# The user controls the hook in their platform's hook settings; it is never an inescapable block.

$ErrorActionPreference = 'SilentlyContinue'

# Default protected branches (Rule A). origin/HEAD enriches the list at runtime.
$PROTECTED = @('main', 'master', 'develop', 'dev')
# Machine-readable markers for the sequential gates in state.md (kickoff/post-plan ratified
# by the user: content + isolation + mode + commit). Writegate and resumption depend on it.
# Also accepts "ratificado": legacy pt-BR states written before the English harness.
$KICKOFF_RATIFIED = 'kickoff:\s*rati(fied|ficado)'
# DEDICATED sentinel of the PelizzAI source repo (source mode): when present, Rule B is skipped.
# Single unambiguous criterion: the manifest and sync-harness also exist in consumers
# installed via -ExportConsumer and do NOT indicate source mode.
$SOURCE_SENTINELS = @('scripts/pelizzai-source-repo.txt')
# "Could not decide" fail-open: warns at most once per window (per repo) to avoid spam.
$script:WARN_SNOOZE_MS = 86400000L  # 24h
# Windows and macOS compare paths case-insensitively; Linux is case-sensitive.
$script:CI = ($env:OS -eq 'Windows_NT') -or $IsWindows -or $IsMacOS

# git with the stdin cwd; '' on ANY failure (git missing, outside a repo, nonexistent ref).
function Invoke-Git([string]$Cwd, [string[]]$GitArgs) {
  # git prints UTF-8 paths, but PowerShell decodes a native command's output with the console's output
  # code page (an accented repository path would arrive garbled and no longer match the cwd). So the
  # output encoding is UTF-8 for the duration of the call and restored afterwards. If the encoding
  # cannot be changed (no console attached), git still runs, decoded as before.
  $previous = $null
  try {
    try {
      $previous = [Console]::OutputEncoding
      [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    } catch { $previous = $null }
    $out = & git -C $Cwd @GitArgs 2>$null
    if ($LASTEXITCODE -ne 0) { return '' }
    return ($out | Out-String).Trim()
  } catch { return '' } finally {
    if ($null -ne $previous) { try { [Console]::OutputEncoding = $previous } catch {} }
  }
}

# Backslash is a path separator ONLY on Windows. On POSIX it is a legal filename character -
# treating `pelizzai\x` as `pelizzai/x` there collapsed a PRODUCT file into the metadata
# carve-out (the OS writes one root-level file literally named "pelizzai\x").
$script:IsWin = ($env:OS -eq 'Windows_NT' -or $IsWindows)

# PowerShell's Join-Path/Split-Path treat `\` as a separator on EVERY platform, silently
# rewriting a POSIX filename that contains a literal backslash (pelizzai\x -> pelizzai/x) —
# which reopens the exact carve-out bypass the per-OS split closes. Compose and climb paths
# with plain string work on POSIX; the cmdlets stay on Windows, where `\` IS a separator.
function Join-TargetPath([string]$base, [string]$child) {
  if ($script:IsWin) { return (Join-Path $base $child) }
  return (($base -replace '/+$', '') + '/' + $child)
}
function Get-ParentPath([string]$p) {
  if ($script:IsWin) { return (Split-Path -Parent $p) }
  $trimmed = $p.TrimEnd('/')
  $idx = $trimmed.LastIndexOf('/')
  if ($idx -le 0) { return '/' }
  return $trimmed.Substring(0, $idx)
}

# Forward slashes and no trailing slash, for prefix comparison robust to \ and / (Windows only).
function Get-Norm([string]$p) {
  $s = $p
  if ($script:IsWin) { $s = $s -replace '\\', '/' }
  return ($s -replace '/+$', '')
}

# child is the root itself or is INSIDE it (case per the OS).
function Test-Inside([string]$child, [string]$root) {
  $c = Get-Norm $child
  $r = Get-Norm $root
  if ($script:CI) { $c = $c.ToLowerInvariant(); $r = $r.ToLowerInvariant() }
  return ($c -eq $r) -or $c.StartsWith($r + '/')
}

# Closes the current token: redirection target (ignores fd dup >&N) or regular token
# (drops a stray fd prefix, the "2" in "2>"). Mutations via [ref] (by-reference parameter).
function Flush-Token([ref]$Cur, $Tokens, $Redirects, [ref]$Expect) {
  if ($Cur.Value -eq '') { return }
  if ($Expect.Value) {
    if (-not $Cur.Value.StartsWith('&')) { [void]$Redirects.Add($Cur.Value) }
    $Expect.Value = $false
  } elseif (-not [regex]::IsMatch($Cur.Value, '^[0-9]+$|^&$')) {
    [void]$Tokens.Add($Cur.Value)
  }
  $Cur.Value = ''
}

# Parser for ONE shell segment, quote-aware: splits tokens and redirection TARGETS.
# Quote-aware so it does not mistake a '>' inside a string (e.g. git commit -m "a > b")
# for a real redirection.
function Get-ParsedSegment([string]$seg) {
  $tokens = [System.Collections.Generic.List[string]]::new()
  $redirects = [System.Collections.Generic.List[string]]::new()
  $cur = ''
  $quote = $null
  $expectTarget = $false
  for ($i = 0; $i -lt $seg.Length; $i++) {
    $ch = $seg.Substring($i, 1)
    $next = if (($i + 1) -lt $seg.Length) { $seg.Substring($i + 1, 1) } else { '' }
    # Same escape model as Split-ShellSegments; here the escape RESOLVES into the token content
    # (\" is a literal quote in the word, \\ a backslash). Single quotes stay POSIX-literal.
    if ($quote -eq '"' -and $ch -eq '\' -and ($next -eq '"' -or $next -eq '\')) {
      $cur += $next; $i++
      continue
    }
    if ($null -ne $quote) {
      if ($ch -eq $quote) { $quote = $null } else { $cur += $ch }
      continue
    }
    # Outside quotes, backslash also escapes whitespace and the shell operators: `> pelizzai\ x`
    # names the PRODUCT file "pelizzai x" (cutting the token at the space made the target
    # collapse into the pelizzai/ carve-out and slip past Rule A), and `echo \> file` passes
    # a literal ">" - inventing a redirect there blocked commands that write nothing.
    if ($ch -eq '\' -and ($script:WgEscapable -contains $next)) {
      $cur += $next; $i++
      continue
    }
    if ($ch -eq '"' -or $ch -eq "'") { $quote = $ch; continue }
    if ($ch -eq '>') {
      Flush-Token ([ref]$cur) $tokens $redirects ([ref]$expectTarget)
      if (($i + 1) -lt $seg.Length -and $seg.Substring($i + 1, 1) -eq '>') { $i++ } # '>>'
      $expectTarget = $true
      continue
    }
    if ($ch -eq ' ' -or $ch -eq "`t") {
      Flush-Token ([ref]$cur) $tokens $redirects ([ref]$expectTarget)
      continue
    }
    $cur += $ch
  }
  Flush-Token ([ref]$cur) $tokens $redirects ([ref]$expectTarget)
  return @{ Tokens = $tokens; Redirects = $redirects }
}

# Sinks that are NOT repository files: the null devices of Windows (NUL, NUL:), of
# PowerShell ($null) and of POSIX (/dev/null and the rest of /dev/). Redirecting to them
# DISCARDS output, it does not write product - `node x.js > NUL` used to resolve to a
# relative path inside the root and block wrongly.
$NULL_SINKS = @('nul', 'nul:', '$null', 'con', 'con:', '/dev/null')
function Test-NullSink([string]$target) {
  $t = ((([string]$target).Trim()) -replace '\\', '/').ToLowerInvariant()
  return ($NULL_SINKS -contains $t) -or $t.StartsWith('/dev/')
}

# Expands environment variable references in the target: $env:NAME (PowerShell), %NAME% (cmd),
# ${NAME} and $NAME (POSIX). Without this, `> $env:TEMP/build.log` was read as a RELATIVE path
# inside the root and blocked - when the file is not even born in the repository.
# A reference that does not resolve -> undecidable target -> returns $null and the hook does
# not block (fail-open, the same honesty as the rest of the matcher: what cannot be parsed
# safely does not become an invariant). The expanded value is not re-expanded (no infinite loop).
function Expand-ShellVars([string]$target) {
  $patterns = @(
    '\$env:([A-Za-z_][A-Za-z0-9_]*)',
    '%([A-Za-z_][A-Za-z0-9_]*)%',
    '\$\{([A-Za-z_][A-Za-z0-9_]*)\}',
    '\$([A-Za-z_][A-Za-z0-9_]*)'
  )
  $out = $target
  foreach ($pattern in $patterns) {
    $rx = [regex]::new($pattern, [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
    $startAt = 0
    while ($startAt -le $out.Length) {
      $m = $rx.Match($out, $startAt)
      if (-not $m.Success) { break }
      $value = [System.Environment]::GetEnvironmentVariable($m.Groups[1].Value)
      if ([string]::IsNullOrEmpty($value)) { return $null }
      $out = $out.Substring(0, $m.Index) + $value + $out.Substring($m.Index + $m.Length)
      $startAt = $m.Index + $value.Length
    }
  }
  return $out
}

# Characters a backslash escapes OUTSIDE quotes (shared by Split-ShellSegments and
# Get-ParsedSegment): quotes and the backslash itself, whitespace (`\ ` names a file with a
# space), and the shell operators (`\>` is a literal ">", never a redirect; `\|`, `\;`, `\&`
# never separate). A backslash before any OTHER character is an ordinary character - Windows
# paths (C:\temp\x) must survive untouched.
$script:WgEscapable = @('"', "'", '\', ' ', "`t", '>', '|', ';', '&')

# Splits a command into segments at &&, ||, ;, | and newlines - ONLY when the separator
# sits OUTSIDE quotes (same quote model as Get-ParsedSegment: plain '/" toggling). The raw
# regex split was quote-blind: `sed -i 's|a|b|' pelizzai/...` broke mid-expression, the
# wrong "last operand" became the target and the hook blocked the very pelizzai/ carve-out
# its message promises (issue #74) - while `grep 'a|b' x > product` hid a REAL product
# redirect inside the mangled quote and failed open. Quote chars stay in the output;
# Get-ParsedSegment strips them.
function Split-ShellSegments([string]$command) {
  $segments = [System.Collections.Generic.List[string]]::new()
  $cur = ''
  $quote = $null
  for ($i = 0; $i -lt $command.Length; $i++) {
    $ch = $command.Substring($i, 1)
    $next = if (($i + 1) -lt $command.Length) { $command.Substring($i + 1, 1) } else { '' }
    # Escapes (issue #74 follow-up): inside double quotes \" does not close the string; outside
    # quotes \x escapes the WgEscapable set and \<newline> is a line continuation. Single quotes
    # are POSIX-literal (no escapes).
    if ($quote -eq '"' -and $ch -eq '\' -and ($next -eq '"' -or $next -eq '\')) {
      $cur += $ch + $next; $i++
      continue
    }
    if ($null -ne $quote) {
      if ($ch -eq $quote) { $quote = $null }
      $cur += $ch
      continue
    }
    if ($ch -eq '\') {
      if ($next -eq "`r" -and ($i + 2) -lt $command.Length -and $command.Substring($i + 2, 1) -eq "`n") {
        $i += 2 # line continuation: join the physical lines
        continue
      }
      if ($next -eq "`n") { $i++; continue }
      if ($script:WgEscapable -contains $next) { $cur += $ch + $next; $i++; continue } # kept raw: the parser resolves the pair
    }
    if ($ch -eq '"' -or $ch -eq "'") { $quote = $ch; $cur += $ch; continue }
    if ($ch -eq '&' -and ($i + 1) -lt $command.Length -and $command.Substring($i + 1, 1) -eq '&') {
      [void]$segments.Add($cur); $cur = ''; $i++
      continue
    }
    if ($ch -eq '|') {
      if (($i + 1) -lt $command.Length -and $command.Substring($i + 1, 1) -eq '|') { $i++ }
      [void]$segments.Add($cur); $cur = ''
      continue
    }
    if ($ch -eq ';' -or $ch -eq "`n") {
      [void]$segments.Add($cur); $cur = ''
      continue
    }
    if ($ch -eq "`r" -and ($i + 1) -lt $command.Length -and $command.Substring($i + 1, 1) -eq "`n") {
      [void]$segments.Add($cur); $cur = ''; $i++
      continue
    }
    $cur += $ch
  }
  [void]$segments.Add($cur)
  return @($segments)
}

# Command substitutions - $(...) with nesting, and `...` - are REAL executions: bash runs them
# even inside double quotes, so `echo "$(printf x > product)"` writes product. Extracts every
# inner script for a recursive parse and replaces the span with a neutral token in the outer
# text, so the outer parse is not mangled by the substitution's own operators. Single quotes
# keep substitutions literal. Best-effort like the rest of the matcher.
function Get-CommandSubstitutions([string]$command) {
  $inners = [System.Collections.Generic.List[string]]::new()
  $outer = ''
  $quote = $null
  for ($i = 0; $i -lt $command.Length; $i++) {
    $ch = $command.Substring($i, 1)
    $next = if (($i + 1) -lt $command.Length) { $command.Substring($i + 1, 1) } else { '' }
    if ($quote -eq "'") {
      if ($ch -eq "'") { $quote = $null }
      $outer += $ch
      continue
    }
    if ($ch -eq '\') { $outer += $ch + $next; $i++; continue }
    if ($ch -eq "'") { $quote = "'"; $outer += $ch; continue }
    if ($ch -eq '"') { $quote = if ($quote -eq '"') { $null } else { '"' }; $outer += $ch; continue }
    if ($ch -eq '$' -and $next -eq '(') {
      $depth = 1
      $j = $i + 2
      while ($j -lt $command.Length -and $depth -gt 0) {
        $c = $command.Substring($j, 1)
        if ($c -eq '(') { $depth++ } elseif ($c -eq ')') { $depth-- }
        $j++
      }
      [void]$inners.Add($command.Substring($i + 2, [Math]::Max(0, $j - 1 - ($i + 2))))
      $outer += 'SUBST'
      $i = $j - 1
      continue
    }
    if ($ch -eq '`') {
      $j = $i + 1
      while ($j -lt $command.Length -and $command.Substring($j, 1) -ne '`') { $j++ }
      [void]$inners.Add($command.Substring($i + 1, $j - ($i + 1)))
      $outer += 'SUBST'
      $i = $j
      continue
    }
    $outer += $ch
  }
  return @{ Outer = $outer; Inners = $inners }
}

# Write targets of a shell command (Bash sibling matcher). Best-effort and honest:
# covers the common cases; what it cannot parse safely does not block.
function Get-ShellTargets([string]$command, [int]$Depth = 0) {
  $targets = [System.Collections.Generic.List[string]]::new()
  if ($Depth -lt 5) {
    $subst = Get-CommandSubstitutions $command
    foreach ($inner in $subst.Inners) {
      foreach ($t in (Get-ShellTargets $inner ($Depth + 1))) { [void]$targets.Add($t) }
    }
    $command = $subst.Outer
  }
  foreach ($seg in (Split-ShellSegments $command)) {
    $parsed = Get-ParsedSegment $seg
    $tokens = $parsed.Tokens
    foreach ($r in $parsed.Redirects) { [void]$targets.Add($r) }
    for ($i = 0; $i -lt $tokens.Count; $i++) {
      $t = $tokens[$i].ToLowerInvariant()
      # tee [-flags] file...  /  Tee-Object -FilePath file
      if ($t -eq 'tee' -or $t -eq 'tee-object') {
        for ($j = $i + 1; $j -lt $tokens.Count; $j++) {
          $a = $tokens[$j]
          if ([regex]::IsMatch($a, '^-(?:literal)?(?:file)?path$', 'IgnoreCase') -and ($j + 1) -lt $tokens.Count) {
            [void]$targets.Add($tokens[$j + 1]); $j++; continue
          }
          if (-not $a.StartsWith('-')) { [void]$targets.Add($a) }
        }
      }
      # Set-Content / Add-Content / Out-File: -Path/-LiteralPath or first positional.
      if ($t -eq 'set-content' -or $t -eq 'add-content' -or $t -eq 'out-file') {
        $took = $false
        for ($j = $i + 1; ($j -lt $tokens.Count) -and (-not $took); $j++) {
          $a = $tokens[$j]
          if ([regex]::IsMatch($a, '^-(?:literal)?(?:file)?path$', 'IgnoreCase') -and ($j + 1) -lt $tokens.Count) {
            [void]$targets.Add($tokens[$j + 1]); $took = $true
          } elseif (-not $a.StartsWith('-')) {
            [void]$targets.Add($a); $took = $true
          }
        }
      }
      # sed -i / --in-place <file> (last non-flag operand of the segment).
      if ($t -eq 'sed') {
        $inPlace = $false
        for ($k = $i + 1; $k -lt $tokens.Count; $k++) {
          $x = $tokens[$k]
          if ([regex]::IsMatch($x, '^-i(?:\..*)?$') -or ($x -eq '--in-place') -or [regex]::IsMatch($x, '^-[a-z]*i[a-z]*$', 'IgnoreCase')) { $inPlace = $true; break }
        }
        if ($inPlace) {
          for ($j = $tokens.Count - 1; $j -gt $i; $j--) {
            if (-not $tokens[$j].StartsWith('-')) { [void]$targets.Add($tokens[$j]); break }
          }
        }
      }
    }
  }
  # Drops flags, null sinks, and targets with an unresolvable variable; expands the rest so
  # that the comparison against the repo root sees the REAL path, not the shell literal.
  $clean = [System.Collections.Generic.List[string]]::new()
  foreach ($t in $targets) {
    if (-not $t) { continue }
    if ($t.StartsWith('-')) { continue }
    if (Test-NullSink $t) { continue }
    $expanded = Expand-ShellVars $t
    if (-not $expanded) { continue }
    if (Test-NullSink $expanded) { continue }
    [void]$clean.Add($expanded)
  }
  return @($clean)
}

# -- PowerShell mode ------------------------------------------------------------------------
# Active ONLY when the payload carries tool_name "PowerShell" (see the entry below); every other
# payload keeps the POSIX analysis above untouched. PowerShell is read with ITS rules, not bash's:
# backtick is the escape (and, at end of line, the line continuation) - never a substitution;
# single quotes are literal and '' is a quote inside them; double quotes escape with backtick and
# "" is a quote; backslash is an ordinary character ("C:\x\" closes the string); #-comments and
# <# #> blocks are not code; here-strings (@' '@ / @" "@) are opaque data. Smart quotes are
# quote characters and en/em dashes are parameter dashes to PowerShell, so the lexer honours them.
# ONE single-pass lexer produces statements; $( ), ( ) and { } recurse in the SAME pass, so there
# is no second pass that could disagree about where a string ends (a desynchronized parse is a
# bypass). Command position decides what is a command (`git rm x` is not Remove-Item).
# Known gaps, accepted by the user: .NET calls ([IO.File]::WriteAllText), Invoke-Expression,
# nested interpreters (pwsh/powershell -Command/-c, cmd /c, bash/sh -c are not analysed), a
# command held in a variable (& $g), running a script by path, an untracked Set-Location,
# parameter abbreviation, splatting, Expand-Archive and Start-Process.
# Identical to the .mjs leg (psLex / psBind / extractPowerShellTargets): same decision, same text.
function New-PsSet([string[]]$Items) { return , [System.Collections.Generic.HashSet[string]]::new($Items) }
$script:PsSq = New-PsSet @("'", [string][char]0x2018, [string][char]0x2019, [string][char]0x201A, [string][char]0x201B)
$script:PsDq = New-PsSet @('"', [string][char]0x201C, [string][char]0x201D, [string][char]0x201E)
$script:PsDash = New-PsSet @('-', [string][char]0x2013, [string][char]0x2014, [string][char]0x2015)
$script:PsWs = New-PsSet @(' ', "`t", [string][char]0x00A0, [string][char]0x0085)
$script:PsSqChars = [char[]]@([char]0x27, [char]0x2018, [char]0x2019, [char]0x201A, [char]0x201B)
$script:PsDqSpecial = [char[]]@([char]0x60, [char]0x24, [char]0x22, [char]0x201C, [char]0x201D, [char]0x201E)
# A `$` that is NOT a live variable (single-quoted, backtick-escaped, here-string) travels as this
# sentinel so Expand-ShellVars cannot expand it; restored after expansion.
$script:PsLit = [string][char]0xE000
# `%` is a plain character to PowerShell (`%TEMP%` is a literal word, not an expansion): it travels
# as this sentinel through Expand-ShellVars, which would otherwise expand it cmd-style; restored after.
$script:PsPct = [string][char]0xE001
# Line breaks inside a here-string body (LF, and a lone CR: both end a line to PowerShell), plus
# backtick and `$` in an expandable one.
$script:PsLineBreak = [char[]]@([char]10, [char]13)
$script:PsHereDqBreak = [char[]]@([char]10, [char]13, [char]0x60, [char]0x24)
# Stands in for a ( ), $( ) or { } span inside a word: an unresolvable variable, so a target that
# carries it is dropped (fail-open) exactly like an unset $env:NAME.
$script:PsUnresolved = '$__PELIZZAI_UNRESOLVED__'
$script:PsMaxDepth = 32 # deeper nesting is lexed flat (statement breaks), never skipped
# Provider-qualified paths (Env:\X, Variable:x, HKCU:\...) are not files.
$script:PsProvider = '^(?:env|variable|function|alias|hklm|hkcu|hkcr|hku|hkcc|cert|wsman):'

# Parameters that take a value. A value is never a target unless the parameter is a path
# parameter (or -Destination/-NewName/-OutFile/-Name, handled per command). Every other
# parameter is a switch: it consumes no value, so a following word stays a positional.
$script:PsPathParams = @('path', 'literalpath', 'filepath')
$script:PsValueParams = New-PsSet (@(
  'value', 'encoding', 'itemtype', 'name', 'filter', 'include', 'exclude', 'width', 'inputobject',
  'stream', 'newname', 'destination', 'outfile', 'credential', 'variable', 'uri', 'headers', 'body',
  'method', 'contenttype', 'infile', 'useragent', 'erroraction', 'warningaction', 'informationaction',
  'errorvariable', 'warningvariable', 'informationvariable', 'outvariable', 'outbuffer',
  'pipelinevariable', 'progressaction',
  'ea', 'ev', 'wa', 'wv', 'iv', 'infa', 'ov', 'ob', 'pv', # aliases of the common parameters above
  'delimiter', 'depth', 'quotefields', 'usequotes', 'compressionlevel', 'destinationpath') + $script:PsPathParams) # Export-Csv/Export-Clixml/Compress-Archive
$script:PsCommands = @{}
foreach ($c in @('set-content', 'sc', 'add-content', 'ac', 'out-file', 'tee-object', 'tee', 'remove-item', 'rm', 'del', 'erase', 'rd', 'ri', 'rmdir',
    'clear-content', 'clc', 'set-item', 'si', 'export-csv', 'epcsv', 'export-clixml')) { $script:PsCommands[$c] = 'write' }
foreach ($c in @('new-item', 'ni', 'mkdir', 'md')) { $script:PsCommands[$c] = 'new' }
$script:PsCommands['compress-archive'] = 'archive'
foreach ($c in @('copy-item', 'cp', 'copy', 'cpi')) { $script:PsCommands[$c] = 'copy' }
foreach ($c in @('move-item', 'mv', 'move', 'mi')) { $script:PsCommands[$c] = 'move' }
foreach ($c in @('rename-item', 'ren', 'rni')) { $script:PsCommands[$c] = 'rename' }
foreach ($c in @('invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm')) { $script:PsCommands[$c] = 'web' }
$script:PsKeywords = New-PsSet @('return', 'throw', 'exit')

# A token is { Text, Dash, Quoted, Op, Comma, Eqs }: Dash = starts with an unquoted dash, Quoted = any
# part was quoted, Op = a lone &, Comma = an unquoted comma, Eqs = offsets in Text of its UNQUOTED `=`.
# Sb accumulates the text until closed.
function New-PsToken() {
  return @{ Sb = [System.Text.StringBuilder]::new(); Text = ''; Dash = $false; Quoted = $false; Op = $false; Comma = $false; Eqs = [System.Collections.Generic.List[int]]::new() }
}
function New-PsPunct([string]$Text, [bool]$Op, [bool]$Comma) {
  return @{ Sb = $null; Text = $Text; Dash = $false; Quoted = $false; Op = $Op; Comma = $Comma }
}
function Add-PsText($S, [string]$Text, [bool]$Literal) {
  if ($Text.Length -eq 0) { return }
  if ($null -eq $S.Tok) { $S.Tok = New-PsToken }
  $t = $S.Tok
  if ($t.Sb.Length -eq 0 -and -not $t.Quoted) { $t.Dash = $script:PsDash.Contains($Text.Substring(0, 1)) }
  if ($Literal) { $Text = $Text.Replace('$', $script:PsLit) }
  [void]$t.Sb.Append($Text)
}
# A plain, unquoted character. The offsets of the unquoted `=` are kept (Eqs): only those can be an
# assignment operator, while a `=` inside quotes (`$h["a=b"]`) is part of the key.
function Add-PsPlain($S, [string]$Ch) {
  Add-PsText $S $Ch $false
  if ($Ch -ceq '=') { [void]$S.Tok.Eqs.Add($S.Tok.Sb.Length - 1) }
}
function Start-PsQuoted($S) {
  if ($null -eq $S.Tok) { $S.Tok = New-PsToken }
  $S.Tok.Quoted = $true
}
function Close-PsToken($S) {
  $t = $S.Tok
  if ($null -eq $t) { return }
  $t.Text = $t.Sb.ToString()
  if ($S.Expect) { [void]$S.Redirects.Add($t); $S.Expect = $false } else { [void]$S.Tokens.Add($t) }
  $S.Tok = $null
}
function Close-PsStatement($S, $Statements) {
  Close-PsToken $S
  if ($S.Tokens.Count -gt 0 -or $S.Redirects.Count -gt 0) { [void]$Statements.Add(@{ Tokens = $S.Tokens; Redirects = $S.Redirects }) }
  $S.Tokens = [System.Collections.Generic.List[object]]::new()
  $S.Redirects = [System.Collections.Generic.List[object]]::new()
  $S.Expect = $false
}
# A nested script: its statements join the shared list; the word that holds it gets a marker.
# Past the depth limit the opener degrades to a statement break and lexing stays FLAT in the
# calling frame (never skipped: a write after a pile of parentheses must still be seen).
function Enter-PsNested($S, [string]$Cmd, [int]$From, [string]$Close, [int]$Depth, $Statements) {
  if ($Depth -ge $script:PsMaxDepth) {
    Close-PsStatement $S $Statements
    return $From
  }
  $next = Read-PsScript $Cmd $From $Close ($Depth + 1) $Statements
  Add-PsText $S $script:PsUnresolved $false
  return $next
}

# Lexes one script - the top level, or the inside of $( ) / ( ) / { } - from $I; returns the index
# just after its closer. Nested scripts append their statements to the same list.
function Read-PsScript([string]$Cmd, [int]$I, [string]$Closer, [int]$Depth, $Statements) {
  $n = $Cmd.Length
  $S = @{
    Tok = $null; Expect = $false
    Tokens = [System.Collections.Generic.List[object]]::new()
    Redirects = [System.Collections.Generic.List[object]]::new()
  }
  while ($I -lt $n) {
    $ch = $Cmd.Substring($I, 1)
    $nx = if (($I + 1) -lt $n) { $Cmd.Substring($I + 1, 1) } else { '' }
    if ($Closer.Length -gt 0 -and $ch -ceq $Closer) {
      Close-PsStatement $S $Statements
      return ($I + 1)
    }
    if ($ch -ceq ')' -or $ch -ceq '}') { # a stray closer: not ours
      Close-PsToken $S
      $I++
      continue
    }
    if ($script:PsWs.Contains($ch)) { Close-PsToken $S; $I++; continue }
    if ($ch -ceq "`n" -or $ch -ceq "`r") { Close-PsStatement $S $Statements; $I++; continue }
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
        Add-PsText $S '`' $true
        $I++
      } elseif ($nx -ceq "`r" -or $nx -ceq "`n") {
        $len = if ($nx -ceq "`r" -and ($I + 2) -lt $n -and $Cmd.Substring($I + 2, 1) -ceq "`n") { 3 } else { 2 }
        if ($null -ne $S.Tok) { Add-PsText $S "`n" $true } # inside a word the escaped newline is part of it; between words it is a continuation
        $I += $len
      } else {
        Add-PsText $S $nx $true
        $I += 2
      }
      continue
    }
    if ($script:PsSq.Contains($ch)) { # 'literal' - '' is a quote
      Start-PsQuoted $S
      $I++
      while ($I -lt $n) {
        $e = $Cmd.IndexOfAny($script:PsSqChars, $I)
        if ($e -lt 0) { Add-PsText $S $Cmd.Substring($I) $true; $I = $n; break }
        if ($e -gt $I) { Add-PsText $S $Cmd.Substring($I, $e - $I) $true }
        $I = $e
        if (($I + 1) -lt $n -and $script:PsSq.Contains($Cmd.Substring($I + 1, 1))) {
          Add-PsText $S "'" $true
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
        if ($e -lt 0) { Add-PsText $S $Cmd.Substring($I) $false; $I = $n; break }
        if ($e -gt $I) { Add-PsText $S $Cmd.Substring($I, $e - $I) $false }
        $I = $e
        $c = $Cmd.Substring($I, 1)
        $d = if (($I + 1) -lt $n) { $Cmd.Substring($I + 1, 1) } else { '' }
        if ($c -ceq '`') {
          if ($d.Length -eq 0) { $I++; break }
          Add-PsText $S $d $true
          $I += 2
          continue
        }
        if ($script:PsDq.Contains($c)) {
          if ($script:PsDq.Contains($d)) {
            Add-PsText $S '"' $true
            $I += 2
            continue
          }
          $I++
          break
        }
        if ($c -ceq '$' -and $d -ceq '(') {
          if ($Depth -ge $script:PsMaxDepth) { # inside a string the opener stays text; the string must not break
            Add-PsText $S '$(' $false
            $I += 2
          } else {
            $I = Enter-PsNested $S $Cmd ($I + 2) ')' $Depth $Statements
          }
          continue
        }
        if ($c -ceq '$' -and $d -ceq '{') {
          $close = $Cmd.IndexOf('}', $I + 2)
          $stop = if ($close -lt 0) { $n } else { $close + 1 }
          Add-PsText $S $Cmd.Substring($I, $stop - $I) $false
          $I = $stop
          continue
        }
        Add-PsText $S $c $false # a lone $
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
            $j = Read-PsScript $Cmd ($e + 2) ')' ($Depth + 1) $Statements
          } else {
            $j = $e + 1
          }
        }
        Start-PsQuoted $S
        Add-PsText $S $Cmd.Substring($bodyStart, [Math]::Min($closeAt, $n) - $bodyStart) $true
        $I = [Math]::Min($closeAt + 2, $n)
        continue
      }
    }
    if ($ch -ceq '$' -and $nx -ceq '(') { $I = Enter-PsNested $S $Cmd ($I + 2) ')' $Depth $Statements; continue }
    if ($ch -ceq '$' -and $nx -ceq '{') { # ${name} / ${env:NAME}: a variable, not a script block
      $close = $Cmd.IndexOf('}', $I + 2)
      $stop = if ($close -lt 0) { $n } else { $close + 1 }
      Add-PsText $S $Cmd.Substring($I, $stop - $I) $false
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
    if ($ch -ceq ';' -or $ch -ceq '|') { Close-PsStatement $S $Statements; $I++; continue } # ; | || end a statement
    if ($ch -ceq '&') {
      if ($nx -ceq '&') { Close-PsStatement $S $Statements; $I += 2; continue }
      Close-PsToken $S
      # After a word, a lone & runs the pipeline in the background and ends the statement, like ;
      # (otherwise the next statement's write would hide behind this one). First in a statement it is
      # the call operator.
      if ($S.Tokens.Count -gt 0) { Close-PsStatement $S $Statements }
      else { [void]$S.Tokens.Add((New-PsPunct '&' $true $false)) }
      $I++
      continue
    }
    if ($ch -ceq ',') {
      Close-PsToken $S
      [void]$S.Tokens.Add((New-PsPunct ',' $false $true))
      $I++
      continue
    }
    Add-PsPlain $S $ch
    $I++
  }
  Close-PsStatement $S $Statements
  return $n
}

function Test-PsParam($T) { return ($T.Dash -and [regex]::IsMatch($T.Text, '^.[A-Za-z?]')) }

# Splits the arguments after the command into named parameters and positional groups. A group is
# the list of words joined by unquoted commas (`a,b` is ONE array argument).
function Get-PsBinding($Tokens, [int]$From) {
  $groups = [System.Collections.Generic.List[object]]::new()
  $join = $false
  for ($k = $From; $k -lt $Tokens.Count; $k++) {
    $t = $Tokens[$k]
    if ($t.Comma) { $join = ($groups.Count -gt 0); continue }
    if ($t.Op) { continue } # a trailing & (background)
    if ($join) {
      [void]$groups[$groups.Count - 1].Add($t)
    } else {
      $g = [System.Collections.Generic.List[object]]::new()
      [void]$g.Add($t)
      [void]$groups.Add($g)
    }
    $join = $false
  }
  $named = @{}
  $pos = [System.Collections.Generic.List[object]]::new()
  $ended = $false # after a bare `--` every word is positional
  for ($gi = 0; $gi -lt $groups.Count; $gi++) {
    $group = $groups[$gi]
    $head = $group[0]
    if (-not $ended -and -not $head.Quoted -and $group.Count -eq 1 -and $head.Text -ceq '--') {
      $ended = $true
      continue
    }
    if ($ended -or -not (Test-PsParam $head)) { [void]$pos.Add($group); continue }
    $body = $head.Text.Substring(1)
    $colon = $body.IndexOf(':')
    $name = $body
    if ($colon -ge 0) { $name = $body.Substring(0, $colon) }
    $name = $name.ToLowerInvariant()
    $values = [System.Collections.Generic.List[object]]::new()
    $nextGroup = $null
    if (($gi + 1) -lt $groups.Count) { $nextGroup = $groups[$gi + 1] }
    if ($colon -ge 0) { # -Name:value - the value is attached (a comma list may follow it)
      $attached = $body.Substring($colon + 1)
      if ($attached -eq '' -and -not $head.Quoted -and $group.Count -eq 1 -and $null -ne $nextGroup -and -not (Test-PsParam $nextGroup[0])) {
        $gi++ # `-Name: value` binds the NEXT word, as PowerShell does
        foreach ($v in $nextGroup) { [void]$values.Add($v) }
      } else {
        [void]$values.Add(@{ Sb = $null; Text = $attached; Dash = $false; Quoted = $head.Quoted; Op = $false; Comma = $false })
        for ($x = 1; $x -lt $group.Count; $x++) { [void]$values.Add($group[$x]) }
      }
    } elseif ($script:PsValueParams.Contains($name) -and $null -ne $nextGroup -and -not (Test-PsParam $nextGroup[0])) {
      $gi++
      foreach ($v in $nextGroup) { [void]$values.Add($v) }
    }
    if (-not $named.ContainsKey($name)) { $named[$name] = [System.Collections.Generic.List[object]]::new() }
    foreach ($v in $values) { [void]$named[$name].Add($v) }
  }
  return @{ Named = $named; Pos = $pos }
}

# The words of the first free positional argument, when the named form did not supply them.
function Get-PsSlot($Named, $Pos, [string[]]$Names) {
  foreach ($nm in $Names) { if ($Named.ContainsKey($nm)) { return $Named[$nm] } }
  if ($Pos.Count -gt 0) {
    $g = $Pos[0]
    $Pos.RemoveAt(0)
    return $g
  }
  return @()
}
function New-PsPathToken([string]$Text, $Like) {
  return @{ Sb = $null; Text = $Text; Dash = $false; Quoted = $Like.Quoted; Op = $false; Comma = $false }
}
function Join-PsPath([string]$Dir, [string]$Leaf) {
  $sep = if ($script:IsWin) { '[\\/]+$' } else { '/+$' }
  return (([regex]::Replace($Dir, $sep, '')) + '/' + $Leaf)
}
function Get-PsParent([string]$P) {
  $rx = if ($script:IsWin) { '^(.*)[\\/][^\\/]*$' } else { '^(.*)/[^/]*$' }
  $m = [regex]::Match($P, $rx)
  if ($m.Success) { return $m.Groups[1].Value }
  return ''
}

# Write targets of ONE recognized command statement, as tokens.
function Get-PsCommandTargets([string]$Kind, $Named, $Pos) {
  if ($Kind -eq 'write') { return @(Get-PsSlot $Named $Pos $script:PsPathParams) }
  if ($Kind -eq 'web') { if ($Named.ContainsKey('outfile')) { return @($Named['outfile']) } else { return @() } }
  if ($Kind -eq 'new') {
    $base = @(Get-PsSlot $Named $Pos $script:PsPathParams)
    $leaves = if ($Named.ContainsKey('name')) { @($Named['name']) } else { @() }
    if ($leaves.Count -eq 0) { return $base }
    if ($base.Count -eq 0) { return $leaves }
    $joined = [System.Collections.Generic.List[object]]::new()
    foreach ($b in $base) { foreach ($l in $leaves) { [void]$joined.Add((New-PsPathToken (Join-PsPath $b.Text $l.Text) $b)) } }
    return @($joined)
  }
  $source = @(Get-PsSlot $Named $Pos $script:PsPathParams)
  if ($Kind -eq 'archive') { # Compress-Archive: -Path/-LiteralPath (first positional) is the SOURCE; the archive is -DestinationPath or the next positional
    if ($Named.ContainsKey('destinationpath')) { return @($Named['destinationpath']) }
    if ($Pos.Count -gt 0) { $dest = @($Pos[0]); $Pos.RemoveAt(0); return $dest }
    return @()
  }
  if ($Kind -eq 'rename') {
    $leaves = @()
    if ($Named.ContainsKey('newname')) { $leaves = @($Named['newname']) }
    elseif ($Pos.Count -gt 0) { $leaves = @($Pos[0]); $Pos.RemoveAt(0) }
    $out = [System.Collections.Generic.List[object]]::new()
    foreach ($src in $source) { [void]$out.Add($src) }
    foreach ($src in $source) {
      $parent = Get-PsParent $src.Text
      foreach ($l in $leaves) {
        $p = if ($parent) { Join-PsPath $parent $l.Text } else { $l.Text }
        [void]$out.Add((New-PsPathToken $p $src))
      }
    }
    return @($out)
  }
  $destination = @()
  if ($Named.ContainsKey('destination')) { $destination = @($Named['destination']) }
  elseif ($Pos.Count -gt 0) { $destination = @($Pos[0]); $Pos.RemoveAt(0) }
  if ($Kind -eq 'move') { return @($source + $destination) } # a move deletes its source and writes its destination
  return @($destination) # a copy writes only its destination
}

# Where the command of a statement starts. Skips the call operators (`&`, `.`), the keywords
# return/throw/exit, and an assignment: when the statement opens with a variable or a type
# (`$x`, `$a, $b`, `$h['k']`, `[int]$x`), the first UNQUOTED `=` ends the target (the compound
# operators `+= -= *= /= %= ??=` end in it too) and the command starts after it (repeatedly:
# `$a = $b = New-Item x`). Only the unquoted `=` count (Eqs, recorded by the lexer): the `=` of a
# key (`$h["a=b"]`) or of a quoted word is text. The operator is looked for in the tokens of this
# statement only, and only when the statement opens that way, so an `=` in the arguments of a
# command (`Write-Output = x`) and comparisons (`-eq`) never restart it.
# Returns @{ Words; K }: the tokens (a glued `$x=New-Item` is split) and the index of the command.
function Get-PsCommandStart($Tokens) {
  $words = [System.Collections.Generic.List[object]]::new()
  foreach ($t in $Tokens) { [void]$words.Add($t) }
  $k = 0
  while ($true) {
    while ($k -lt $words.Count -and ($words[$k].Op -or (-not $words[$k].Quoted -and ($words[$k].Text -ceq '.' -or $script:PsKeywords.Contains($words[$k].Text.ToLowerInvariant()))))) { $k++ }
    if ($k -ge $words.Count) { return $null }
    if (-not [regex]::IsMatch($words[$k].Text, '^[$\[]')) { return @{ Words = $words; K = $k } }
    $hit = -1
    for ($j = $k; $j -lt $words.Count -and $hit -lt 0; $j++) {
      if (-not $words[$j].Op -and -not $words[$j].Comma -and $words[$j].Eqs.Count -gt 0) { $hit = $j }
    }
    if ($hit -lt 0) { return @{ Words = $words; K = $k } }
    $at = $words[$hit].Eqs[0]
    $rest = $words[$hit].Text.Substring($at + 1)
    if ($rest) {
      $later = [System.Collections.Generic.List[int]]::new()
      for ($x = 1; $x -lt $words[$hit].Eqs.Count; $x++) { [void]$later.Add($words[$hit].Eqs[$x] - $at - 1) }
      $words[$hit] = @{ Sb = $null; Text = $rest; Dash = $false; Quoted = $false; Op = $false; Comma = $false; Eqs = $later } # `$x=New-Item y`
      $k = $hit
    } else {
      $k = $hit + 1
    }
  }
}

# Write targets of a PowerShell command (tool_name "PowerShell"). Best-effort and honest, like
# Get-ShellTargets: what it cannot resolve does not block.
function Get-PsTargets([string]$command) {
  $found = [System.Collections.Generic.List[object]]::new()
  $statements = [System.Collections.Generic.List[object]]::new()
  [void](Read-PsScript $command 0 '' 0 $statements)
  foreach ($st in $statements) {
    foreach ($r in $st.Redirects) { [void]$found.Add($r) }
    $start = Get-PsCommandStart $st.Tokens
    if ($null -eq $start) { continue }
    $tokens = $start.Words
    $k = $start.K
    $name = $tokens[$k].Text.ToLowerInvariant()
    $slash = $name.LastIndexOf('\')
    if ($slash -gt 0 -and [regex]::IsMatch($name.Substring(0, $slash), '^[\w.]+$')) { $name = $name.Substring($slash + 1) } # Module\Cmdlet
    $kind = $script:PsCommands[$name]
    if (-not $kind) { continue }
    $bound = Get-PsBinding $tokens ($k + 1)
    foreach ($t in @(Get-PsCommandTargets $kind $bound.Named $bound.Pos)) { [void]$found.Add($t) }
  }
  # Same tail as the POSIX path, minus the flag filter (a quoted '-x' is a real file name):
  # provider paths and null sinks drop, variables expand (`%` stays literal: PowerShell does not
  # expand it), unresolvable targets drop.
  $clean = [System.Collections.Generic.List[string]]::new()
  foreach ($t in $found) {
    $p = [regex]::Replace($t.Text, '\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}', '$$env:$1', 'IgnoreCase') # ${env:NAME} is $env:NAME
    if (-not $p) { continue }
    if ([regex]::IsMatch($p, $script:PsProvider, 'IgnoreCase')) { continue }
    if (Test-NullSink $p) { continue }
    $expanded = Expand-ShellVars $p.Replace('%', $script:PsPct)
    if (-not $expanded) { continue }
    if (Test-NullSink $expanded) { continue }
    [void]$clean.Add($expanded.Replace($script:PsLit, '$').Replace($script:PsPct, '%'))
  }
  return @($clean)
}

# Blocks: reason + safe path on stderr and exit 2.
function Invoke-Block([string]$reason) {
  [Console]::Error.WriteLine("PelizzAI writegate: write redirected - $reason")
  [Console]::Error.WriteLine('(Opt-in fail-closed isolation/kickoff hook. If the write is legitimate outside the flow, isolate via pelizzai-isolate, ratify the gate, or review this hook in your platform''s hook settings.)')
  exit 2
}

# Best-effort warning, at most once per window and per repo - never affects the exit code.
function Invoke-WarnOnce([string]$gitRoot, [string]$message) {
  try {
    $key = ((Get-Norm $gitRoot).ToLowerInvariant() -replace '[^a-z0-9]', '_')
    if ($key.Length -gt 60) { $key = $key.Substring($key.Length - 60) }
    $statePath = Join-Path ([System.IO.Path]::GetTempPath()) "pelizzai-writegate-$key.json"
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $warnUntil = 0L
    if (Test-Path -LiteralPath $statePath) {
      try { $warnUntil = [long]((Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json).warnUntil) } catch {}
    }
    if ($now -lt $warnUntil) { return }
    [Console]::Error.WriteLine("PelizzAI writegate (warning): $message")
    try { (@{ warnUntil = ($now + $script:WARN_SNOOZE_MS) } | ConvertTo-Json -Compress) | Set-Content -LiteralPath $statePath -Encoding utf8 } catch {}
  } catch {}
}

try {
  # The payload is UTF-8 JSON: decode the raw stdin bytes as UTF-8, whatever the console code page is
  # (this file requires PowerShell 7+; the console's own encoding is left alone). Reading
  # through [Console]::In would decode with the OEM code page and garble every non-ASCII character
  # (a smart quote, an accented path), so this leg would decide differently from the .mjs leg.
  $reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput(), [System.Text.UTF8Encoding]::new($false))
  $raw = $reader.ReadToEnd()
  if (-not $raw) { exit 0 }
  $data = $null
  try { $data = $raw | ConvertFrom-Json } catch { exit 0 } # unreadable payload -> no lock-up

  $cwd = (Get-Location).Path
  if (($data.cwd -is [string]) -and $data.cwd) { $cwd = $data.cwd }
  $ti = $data.tool_input
  if (($ti.workdir -is [string]) -and $ti.workdir) {
    $cwd = if ([IO.Path]::IsPathRooted($ti.workdir)) { $ti.workdir } else { Join-Path $cwd $ti.workdir }
  }

  # Targets: file_path (Write/Edit/MultiEdit), notebook_path (NotebookEdit), shell (Bash).
  $targets = [System.Collections.Generic.List[string]]::new()
  if (($ti.file_path -is [string]) -and $ti.file_path) { [void]$targets.Add($ti.file_path) }
  if (($ti.notebook_path -is [string]) -and $ti.notebook_path) { [void]$targets.Add($ti.notebook_path) }
  $command = if ($ti.command -is [string]) { $ti.command } else { $ti.cmd }
  if ($data.tool_name -eq 'apply_patch') {
    foreach ($line in ($command -split '\r?\n')) {
      if ($line -match '^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$') { [void]$targets.Add($Matches[1]) }
    }
  } elseif (($command -is [string]) -and $command) {
    # The PowerShell tool is read with PowerShell's rules; every other payload keeps the POSIX analysis.
    $shellTargets = if ($data.tool_name -ceq 'PowerShell') { Get-PsTargets $command } else { Get-ShellTargets $command }
    foreach ($x in $shellTargets) { [void]$targets.Add($x) }
  }
  if ($targets.Count -eq 0) { exit 0 } # nothing to guard (e.g. read-only Bash)

  $gitRoot = Invoke-Git $cwd @('rev-parse', '--show-toplevel')
  if (-not $gitRoot) { exit 0 } # outside a git repo (scratchpad/external) or git missing -> allow
  # macOS pitfall the CI caught: the temp tree lives behind a symlink (/var -> /private/var), so
  # git reports the PHYSICAL root while the payload's cwd - and every relative target joined to
  # it - stays LOGICAL. All in-root writes then looked outside the root and the hook failed OPEN.
  # Canonicalize via `pwd -P` on POSIX (Windows has no such split and stays untouched); anything
  # that cannot be resolved keeps its raw spelling (fail-open, as everywhere else in this file).
  # Physical resolution with `..` applied AFTER the link resolution, never before: a lexical
  # normalize collapses `pelizzai/link/../src` to `pelizzai/src` (metadata, allowed) while the OS
  # resolves `link` first and lands the write on real product OUTSIDE pelizzai/ - a clean bypass
  # of Rules A and B through the carve-out. Each component resolves against the PHYSICAL prefix
  # built so far ($IsWindows is absent on Windows PowerShell 5.1 - the env check covers it);
  # anything unresolvable keeps its raw spelling - fail-open, as everywhere else in this file.
  function Get-PhysicalPath([string]$p, [int]$Depth = 0) {
    if (-not $p) { return $p }
    try {
      $isWin = ($env:OS -eq 'Windows_NT' -or $IsWindows)
      $qualifier = [System.IO.Path]::GetPathRoot($p)
      if (-not $qualifier) { return $p } # relative input never reaches here; the caller joins cwd first
      $sepPattern = if ($isWin) { '[\\/]' } else { '/' } # backslash separates only on Windows
      $rest = @($p.Substring($qualifier.Length) -split $sepPattern | Where-Object { $_ -and $_ -ne '.' })
      $cur = $qualifier
      foreach ($seg in $rest) {
        if ($seg -eq '..') {
          $parent = Get-ParentPath $cur
          if ($parent) { $cur = $parent }
          continue
        }
        $next = Join-TargetPath $cur $seg
        if (-not (Test-Path -LiteralPath $next)) {
          # Test-Path FOLLOWS links, so a DANGLING link looks "not on disk" — yet a write through
          # it lands on the target. See the link itself and resolve its target physically.
          $linkTarget = $null
          if ($Depth -lt 8) {
            if ($isWin) {
              $li = Get-Item -LiteralPath $next -Force -ErrorAction SilentlyContinue
              if ($li -and $li.LinkType -and $li.Target) { $linkTarget = [string]($li.Target | Select-Object -First 1) }
            } else {
              & sh -c 'test -L "$0"' $next 2>$null
              if ($LASTEXITCODE -eq 0) {
                $t = & sh -c 'readlink -- "$0"' $next 2>$null
                if ($LASTEXITCODE -eq 0 -and $t) { $linkTarget = ([string]($t | Select-Object -Last 1)).Trim() }
              }
            }
          }
          if ($linkTarget) {
            if (-not [System.IO.Path]::IsPathRooted($linkTarget)) { $linkTarget = Join-TargetPath $cur $linkTarget }
            $cur = Get-PhysicalPath $linkTarget ($Depth + 1)
          } else {
            $cur = $next # genuinely not on disk yet
          }
          continue
        }
        if ($isWin) {
          $item = Get-Item -LiteralPath $next -Force -ErrorAction SilentlyContinue
          if ($item -and $item.LinkType) {
            try { $item = $item.ResolveLinkTarget($true) }
            catch {
              # Some Windows sandboxes deny the .NET resolver but allow reading Target.
              # Keep resolving physically instead of reclassifying a product alias as metadata.
              if ($Depth -ge 8) { throw }
              $linkTarget = [string]($item.Target | Select-Object -First 1)
              if (-not $linkTarget) { throw }
              if (-not [System.IO.Path]::IsPathRooted($linkTarget)) {
                $linkTarget = Join-TargetPath $cur $linkTarget
              }
              $cur = Get-PhysicalPath $linkTarget ($Depth + 1)
              continue
            }
          }
          $cur = if ($item) { $item.FullName } else { $next }
        } elseif (Test-Path -LiteralPath $next -PathType Container) {
          $out = & sh -c 'cd -P -- "$0" && pwd -P' $next 2>$null
          $cur = if ($LASTEXITCODE -eq 0 -and $out) { ([string]($out | Select-Object -Last 1)).Trim() } else { $next }
        } else {
          # POSIX file component: resolve a symlink CHAIN with plain readlink (readlink -f is not
          # portable to older macOS), physicalizing each hop's parent via cd -P. Without this,
          # `pelizzai/alias -> src/app.ts` stayed spelled as metadata while the OS writes product
          # - the file-symlink twin of the ..-after-link bypass. A plain file walks zero hops.
          # ONE line on purpose: this .ps1 checks out with CRLF, and a multi-line sh script would
          # carry a \r into every dash token and silently fall back to the logical path.
          $out = & sh -c 'p="$0"; i=0; while [ -L "$p" ] && [ "$i" -lt 40 ]; do t=$(readlink -- "$p") || break; case "$t" in /*) p="$t";; *) p="$(dirname -- "$p")/$t";; esac; d=$(cd -P -- "$(dirname -- "$p")" 2>/dev/null && pwd -P) || break; p="$d/$(basename -- "$p")"; i=$((i+1)); done; printf "%s\n" "$p"' $next 2>$null
          $cur = if ($LASTEXITCODE -eq 0 -and $out) { ([string]($out | Select-Object -Last 1)).Trim() } else { $next }
        }
      }
      return $cur
    } catch { return $p }
  }
  $gitRoot = Get-PhysicalPath $gitRoot
  $cwd = Get-PhysicalPath $cwd # physical cwd, so relative targets land on the same spelling as gitRoot

  # Only targets INSIDE the root matter; scratchpad/temp outside the root never blocks.
  $inRoot = [System.Collections.Generic.List[string]]::new()
  foreach ($t in $targets) {
    # No GetFullPath here: it would collapse `..` lexically BEFORE the link walk - the exact
    # bypass Get-PhysicalPath exists to close. The walk owns the whole normalization.
    # Join-TargetPath, not Join-Path: the cmdlet rewrites a literal `\` in the target into a
    # separator even on POSIX, where it is a filename character.
    $abs = if ([System.IO.Path]::IsPathRooted($t)) { $t } else { Join-TargetPath $cwd $t }
    $abs = Get-PhysicalPath $abs
    if (Test-Inside $abs $gitRoot) { [void]$inRoot.Add($abs) }
  }
  if ($inRoot.Count -eq 0) { exit 0 }

  # Harness metadata (pelizzai/**) vs. PRODUCT (outside pelizzai/). Both Rule A's carve-out
  # and Rule B rest on this separation.
  $pelizzaiDir = Join-Path $gitRoot 'pelizzai'
  $products = @($inRoot | Where-Object { -not (Test-Inside $_ $pelizzaiDir) })

  # -- Rule A (both modes): protected/detached branch blocks in-root PRODUCT writes.
  # METADATA CARVE-OUT: writing inside pelizzai/** is ALLOWED even on a protected branch or a
  # detached HEAD - it is harness metadata (state/plan/spec/reports), the system updating itself,
  # never product. This unblocks state reconciliation on the very protected branch the dev returns
  # to after the PR merge. SECURITY NOTE: the carve-out is for FILE writes ONLY and opens no
  # product or commit loophole - product (outside pelizzai/) stays blocked by this same Rule A;
  # the metadata is only COMMITTED in the first commit of the new task branch (the flow never
  # requires a commit on a protected branch); and pelizzai-guardrails keeps blocking destructive
  # git. LIMIT (symlink): the classification is by PHYSICAL path - Get-PhysicalPath follows
  # directory links component-by-component and applies `..` on the RESOLVED parent, so both
  # `pelizzai/../src` and `pelizzai/link/../src` (link -> product) correctly count as product.
  # Residual limit: a link created BETWEEN this check and the write (TOCTOU) is not seen; the
  # compensating controls remain - pelizzai-guardrails blocks destructive git and human review
  # sees the real target.
  $branch = Invoke-Git $cwd @('branch', '--show-current') # '' = detached HEAD (or no branch)
  $isProtected = ($branch -eq '') -or ($PROTECTED -contains $branch)
  if (-not $isProtected) {
    # Enrichment via the remote's default; on failure, degrades to the static list
    # (NOT to fail-open - Rule A must stay armed without origin/HEAD).
    $originHead = Invoke-Git $cwd @('symbolic-ref', '--short', 'refs/remotes/origin/HEAD')
    if ($originHead) {
      $tail = ($originHead -split '/')[-1]
      if ($tail -and ($tail -eq $branch)) { $isProtected = $true }
    }
  }
  if ($isProtected -and $products.Count -gt 0) {
    $b = if ($branch) { $branch } else { 'detached HEAD' }
    Invoke-Block "protected/detached branch ($b). Isolate via pelizzai-isolate before writing product - isolation before the first write is an invariant (metadata writes in pelizzai/ are allowed even here)."
  }

  # Source mode (PelizzAI source repo): the marker lives in the execution record -> Rule B skipped.
  $sourceMode = $true
  foreach ($rel in $SOURCE_SENTINELS) {
    if (-not (Test-Path -LiteralPath (Join-Path $gitRoot $rel))) { $sourceMode = $false; break }
  }
  if ($sourceMode) { exit 0 }

  # -- Rule B (consumer only): a PRODUCT write requires a ratified kickoff in state.md.
  if ($products.Count -eq 0) { exit 0 } # only setup artifacts in pelizzai/ -> allowed

  $statePath = Join-Path $gitRoot 'pelizzai/data/state.md'
  if (-not (Test-Path -LiteralPath $statePath)) {
    # HARNESS EVIDENCE (2026-08-26 hardening): a missing state.md used to fail-open for every
    # consumer, making Rule B unenforceable in the exact window it exists for - a consumer that
    # carries the harness but whose kickoff gate never ran. The head skills write the marker
    # BEFORE the first product write and writing pelizzai/data/state.md is always allowed, so
    # blocking here locks out no legitimate flow: ratifying the gate creates the file. The
    # fail-open + warn survives ONLY where it is honest - a repo with no trace of the harness.
    # DIRECTORIES only: a repo carrying a regular FILE named `pelizzai` is not a harness
    # footprint, and reading it as one would hard-block an unrelated project.
    $harnessPresent = (Test-Path -LiteralPath (Join-Path $gitRoot 'pelizzai') -PathType Container) -or
      (Test-Path -LiteralPath (Join-Path $gitRoot '.claude/skills/pelizzai-core') -PathType Container) -or
      (Test-Path -LiteralPath (Join-Path $gitRoot '.agents/skills/pelizzai-core') -PathType Container)
    if ($harnessPresent) {
      Invoke-Block 'this consumer carries the harness but pelizzai/data/state.md does not exist - the kickoff gate never ran. Run the kickoff/post-plan gate WITH the user - isolation, execution mode, and commit strategy -, record "kickoff: ratified" in pelizzai/data/state.md (writes under pelizzai/ are always allowed and create the file), and then write the product.'
    }
    # No trace of the harness in this repo: cannot decide safely -> fail-open + warn once.
    Invoke-WarnOnce $gitRoot 'no pelizzai/data/state.md and no harness footprint to check the kickoff; allowing the write. If this project uses the harness, run the kickoff gate and record "kickoff: ratified" before writing product.'
    exit 0
  }
  $state = ''
  try { $state = Get-Content -LiteralPath $statePath -Raw } catch { exit 0 } # could not read the marker -> fail-open
  if ([regex]::IsMatch($state, $KICKOFF_RATIFIED, 'IgnoreCase')) { exit 0 }

  Invoke-Block 'the kickoff has not been ratified yet ("kickoff: ratified" is missing from pelizzai/data/state.md). Run the kickoff/post-plan gate WITH the user - isolation, execution mode, and commit strategy -, record "kickoff: ratified" in pelizzai/data/state.md, and then write the code.'
} catch {
  # fail-open: an error in the hook itself never locks the user out
}
exit 0
