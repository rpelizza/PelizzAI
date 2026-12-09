#!/usr/bin/env pwsh
# PelizzAI - review-package: packages the review material into a file.
#
# Usage: pwsh scripts/review-package.ps1 <BASE> <HEAD>
#        pwsh scripts/review-package.ps1 --working-tree
#
# Writes to the safe handoff dir (gitignored in the consumer; temp in source mode):
#  - range mode: the range's commit list, the `git diff --stat` and the `git diff -U10`;
#  - --working-tree mode: status + staged and unstaged diffs + the CONTENT of untracked files.
# Prints the written path. The reviewer reads the FILE - the diff is never pasted into
# the coordinator's context.
#
# A path whose NAME looks sensitive (.env, keys, credentials...) never has its content in the
# package, whether it is untracked or a modified, added, deleted or renamed path of a diff
# (staged or not, working-tree or range mode): an omission line with path and status replaces it.
#
# Blocks use a 4-backtick fence: diffs of .md files contain ``` and would break
# a 3-backtick fence.
#
# IMPORTANT - range is exclusive to the final review. BASE is the `base-sha` persisted in
# the state when the branch was created. Per-task review uses --working-tree. NEVER use
# HEAD~1: that would silently discard part of the delivery.
#
# Requires PowerShell 7+. POSIX variant: scripts/review-package.sh.

# No param() block: "--working-tree" would be interpreted by the PowerShell binder
# as a parameter name. The arguments arrive raw in $args.
$Base = if ($args.Count -ge 1) { [string]$args[0] } else { '' }
$Head = if ($args.Count -ge 2) { [string]$args[1] } else { '' }

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
# git writes UTF-8; without this the console code page would garble non-ASCII names and diff text.
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Fail([string]$Message) {
  [Console]::Error.WriteLine("review-package: $Message")
  exit 1
}

function Get-HandoffDir {
  if ($env:PELIZZAI_HANDOFF_DIR) { return [IO.Path]::GetFullPath($env:PELIZZAI_HANDOFF_DIR) }
  $projectIgnore = Join-Path (Get-Location).Path 'pelizzai/.gitignore'
  if (Test-Path -LiteralPath $projectIgnore -PathType Leaf) {
    git check-ignore -q -- 'pelizzai/data/handoffs/.pelizzai-probe' 2>$null
    if ($LASTEXITCODE -eq 0) { return (Join-Path (Get-Location).Path 'pelizzai/data/handoffs') }
  }
  $identity = try { (git rev-parse --show-toplevel 2>$null | Select-Object -First 1) } catch { $null }
  if (-not $identity) { $identity = (Get-Location).Path }
  $bytes = [Text.Encoding]::UTF8.GetBytes([string]$identity)
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $digest = $sha.ComputeHash($bytes) } finally { $sha.Dispose() }
  $hash = (-join ($digest | ForEach-Object { $_.ToString('x2') })).Substring(0, 12)
  return (Join-Path ([IO.Path]::GetTempPath()) "pelizzai-continuitys/$hash")
}

git rev-parse --is-inside-work-tree *> $null
if ($LASTEXITCODE -ne 0) { Fail 'not a git repository (run from the project root)' }

$workingTree = ($Base -eq '--working-tree')
if (-not $workingTree) {
  if (-not $Base -or -not $Head) { Fail 'usage: review-package.ps1 <BASE> <HEAD> | review-package.ps1 --working-tree' }
  git rev-parse --verify --quiet "$Base^{commit}" *> $null
  if ($LASTEXITCODE -ne 0) { Fail "invalid BASE: $Base" }
  git rev-parse --verify --quiet "$Head^{commit}" *> $null
  if ($LASTEXITCODE -ne 0) { Fail "invalid HEAD: $Head" }
}

$outDir = Get-HandoffDir
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$stem = Join-Path $outDir "review-$stamp-$PID"
$outPath = "$stem.md"
$collision = 0
while (Test-Path -LiteralPath $outPath) {
  $collision++
  $outPath = "$stem-$collision.md"
}
$now = Get-Date -Format 'yyyy-MM-dd HH:mm'

# $After: lines placed right after the closing fence (the omission lines of a diff block).
function Add-Block([System.Collections.Generic.List[string]]$List, [string]$Title, [string]$Fence, $Body, $After = @()) {
  $List.Add("## $Title")
  $List.Add('')
  $List.Add('````' + $Fence)
  foreach ($l in @($Body)) { if ($null -ne $l) { $List.Add([string]$l) } }
  $List.Add('````')
  foreach ($l in @($After)) { $List.Add([string]$l) }
  $List.Add('')
}

# Sensitive by NAME, for every path the package would show: untracked content and every changed path of a diff.
function Test-SensitivePath([string]$Path) {
  $leaf = [IO.Path]::GetFileName($Path).ToLowerInvariant()
  if ($leaf -in @('.env.example', '.env.sample', '.env.template')) { return $false }
  if ($leaf -eq '.env' -or $leaf.StartsWith('.env.')) { return $true }
  if ($leaf -in @('.npmrc', '.pypirc', '.netrc', 'credentials.json', 'id_rsa', 'id_ed25519')) { return $true }
  if ($leaf -match '^(secret|secrets)\.(json|ya?ml|toml|ini)$') { return $true }
  return ([IO.Path]::GetExtension($leaf) -in @('.pem', '.key', '.p12', '.pfx'))
}

# NUL-separated git output (-z) as an array of fields; names come out raw, never quoted.
function Split-Nul($Output) {
  return @((@($Output) -join "`n") -split "`0" | Where-Object { $_ -ne '' -and $_ -ne "`n" })
}

# Every `git diff` of the package goes through here: raw names (quotepath off), paths relative to the root
# whatever diff.relative says, and pathspec magic honoured whatever GIT_LITERAL_PATHSPECS says (the exclusions
# below are `:(top,exclude,literal)` pathspecs; a literal-pathspecs environment would turn them into file names).
function Invoke-GitDiff([string[]]$GitArgs) {
  git --no-literal-pathspecs -c core.quotepath=off -c diff.relative=false diff @GitArgs
}

# Lists the changed paths of `git diff -M <Selector>` (NUL-separated name-status, rename detection forced on,
# so a rename is ONE change: if either name is sensitive both are excluded, otherwise the plain name would show
# the file as new content) and, for each sensitive change, adds its pathspecs to $Excludes and an omission line
# (path and status, never content) to $Omitted. Changes already excluded by an earlier scan add nothing, and
# a $Quiet scan only adds exclusions: the omission line belongs to the block that shows the change.
# A path holding a line break (or any unexpected field) aborts: the listing could no longer be trusted.
function Add-SensitiveScan([string[]]$Selector, $Excludes, $Omitted, [bool]$Quiet = $false) {
  $raw = @(Invoke-GitDiff (@('-z', '-M', '--name-status') + $Selector))
  if ($raw.Count -gt 1) { Fail 'a changed path contains a line break; the diff cannot be filtered safely' }
  $fields = Split-Nul $raw
  # A name that is not valid UTF-8 decodes with U+FFFD and its pathspec would no longer match the real bytes.
  if (@($fields | Where-Object { $_.Contains([char]0xFFFD) }).Count -gt 0) { Fail 'a changed path is not valid UTF-8; the diff cannot be filtered safely' }
  $i = 0
  while ($i -lt $fields.Count) {
    $st = $fields[$i]
    if ($st -notmatch '^[ACDMRTUX][0-9]*$') { Fail 'unexpected git diff listing; the diff cannot be filtered safely' }
    $count = if ($st -match '^[RC]') { 2 } else { 1 }
    if ($i + $count -ge $fields.Count) { Fail 'unexpected git diff listing; the diff cannot be filtered safely' }
    $paths = @($fields[($i + 1)..($i + $count)])
    $i += $count + 1
    if (@($paths | Where-Object { Test-SensitivePath $_ }).Count -gt 0) {
      $added = $false
      foreach ($p in $paths) {
        $spec = ":(top,exclude,literal)$p"
        if (-not $Excludes.Contains($spec)) { $Excludes.Add($spec); $added = $true }
      }
      if ($added -and -not $Quiet) { $Omitted.Add("_potentially sensitive path — diff omitted ($st): $($paths -join ' -> ')_") }
    }
  }
}

# Runs `git diff -M <Format> <Selector>` WITHOUT the sensitive paths and returns the diff lines plus the
# omission lines. Each selector in $ExtraScans is scanned too, quietly (unstaged block).
function Get-GuardedDiff([string]$Format, [string[]]$Selector = @(), [string[]]$ExtraScans = @()) {
  $excludes = [System.Collections.Generic.List[string]]::new()
  $omitted = [System.Collections.Generic.List[string]]::new()
  Add-SensitiveScan $Selector $excludes $omitted
  foreach ($extra in $ExtraScans) { Add-SensitiveScan @($extra) $excludes $omitted $true }
  $lines = @(Invoke-GitDiff (@('-M', $Format) + $Selector + @('--') + @($excludes)))
  return @{ Lines = $lines; Omitted = @($omitted) }
}

$content = [System.Collections.Generic.List[string]]::new()
if ($workingTree) {
  $content.Add('# Review package - working tree')
  $content.Add('')
  $content.Add("> Generated at $now. Working-tree changes not yet committed.")
  $content.Add('')
  Add-Block $content 'git status --short' 'text' (git -c core.quotepath=off status --short)
  $staged = Get-GuardedDiff '-U10' @('--cached')
  Add-Block $content 'Staged - git diff --cached -U10' 'diff' $staged.Lines $staged.Omitted
  # The unstaged diff only knows the index names: a sensitive file renamed in the index and edited again would
  # show up under its plain new name. The index scan (--cached) pairs that rename however much the worktree
  # rewrote the file afterwards; the scan against HEAD covers a rename the index does not hold.
  git rev-parse --verify --quiet HEAD *> $null
  $unstaged = Get-GuardedDiff '-U10' @() $(if ($LASTEXITCODE -eq 0) { @('--cached', 'HEAD') } else { @('--cached') })
  Add-Block $content 'Unstaged - git diff -U10' 'diff' $unstaged.Lines $unstaged.Omitted
  $content.Add('## New files (untracked) - content')
  $content.Add('')
  # Excludes the handoff directory itself (the package being written does not go into the package).
  # NUL-separated (-z): names with non-ASCII bytes come out raw instead of quoted with octal escapes.
  # A name with a line break aborts (same guard as the diff listing; the .sh would read it in fragments).
  $untrackedRaw = @(git ls-files --others --exclude-standard -z)
  if ($untrackedRaw.Count -gt 1) { Fail 'a changed path contains a line break; the diff cannot be filtered safely' }
  $untracked = @(Split-Nul $untrackedRaw | Where-Object { $_ -notlike 'pelizzai/data/handoffs/*' })
  if ($untracked.Count -gt 0) {
    foreach ($f in $untracked) {
      $content.Add("### $f")
      $content.Add('')
      $item = $null
      try { $item = Get-Item -LiteralPath $f -Force -ErrorAction Stop } catch {}
      if ($item -and $item.LinkType) {
        $content.Add('_symbolic link — content omitted to avoid reading outside the repository._')
        $content.Add('')
        continue
      }
      if (Test-SensitivePath $f) {
        $content.Add('_potentially sensitive file — content omitted; review the path locally._')
        $content.Add('')
        continue
      }
      if ($item -and $item.Length -gt 262144) {
        $content.Add("_file larger than 256 KiB ($($item.Length) bytes) — content omitted._")
        $content.Add('')
        continue
      }
      $text = $null
      try { $text = Get-Content -LiteralPath $f -Raw -ErrorAction Stop } catch {}
      if ($null -ne $text -and $text -notmatch "`0") {
        $content.Add('````text')
        foreach ($l in ($text -split "`r?`n")) { $content.Add($l) }
        $content.Add('````')
      } else {
        $content.Add('_binary or unreadable - content omitted._')
      }
      $content.Add('')
    }
  } else {
    $content.Add('_None._')
  }
} else {
  $content.Add("# Review package - $Base..$Head")
  $content.Add('')
  $content.Add("> Generated at $now. Final range: BASE = base-sha persisted in the state - never HEAD~1.")
  $content.Add('')
  Add-Block $content "Commits ($Base..$Head)" 'text' (git log --oneline "$Base..$Head")
  $stat = Get-GuardedDiff '--stat' @($Base, $Head)
  Add-Block $content 'git diff --stat' 'text' $stat.Lines $stat.Omitted
  $range = Get-GuardedDiff '-U10' @($Base, $Head)
  Add-Block $content 'git diff -U10' 'diff' $range.Lines $range.Omitted
}

Set-Content -LiteralPath $outPath -Value ($content -join "`n") -Encoding utf8
Write-Output $outPath
