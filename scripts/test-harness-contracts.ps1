#!/usr/bin/env pwsh
#Requires -Version 7.0
# PelizzAI - harness contract suite.
#
# Two families of check, and only two: checks that EXECUTE a script, hook, or fixture and judge
# its exit code and output, and checks of STRUCTURAL integrity that compare files or sets (the
# manifest, the mirrors, the references). A regex that proves a sentence exists in prose is not a
# contract and does not belong here.
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$root = Split-Path -Parent $PSScriptRoot
$failures = [System.Collections.Generic.List[string]]::new()
$passes = 0

function Check([bool]$Condition, [string]$Name, [string]$Detail = '') {
    if ($Condition) {
        $script:passes++
        Write-Host "PASS: $Name"
    } else {
        $suffix = if ($Detail) { " - $Detail" } else { '' }
        $script:failures.Add("$Name$suffix")
        Write-Host "FAIL: $Name$suffix"
    }
}

function Text([string]$RelativePath) {
    return Get-Content -LiteralPath (Join-Path $root $RelativePath) -Raw -Encoding utf8
}

function Get-RelativeFiles([string]$Base) {
    $prefixLength = $Base.TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar).Length + 1
    return @(Get-ChildItem -LiteralPath $Base -Recurse -File | ForEach-Object {
        $_.FullName.Substring($prefixLength).Replace('\', '/')
    } | Sort-Object)
}

# Same paths and same hashes between two trees; returns "paths=N hashes=M" for the detail.
function Compare-Trees([string]$Source, [string]$Mirror) {
    $srcFiles = Get-RelativeFiles $Source
    $dstFiles = if (Test-Path -LiteralPath $Mirror) { Get-RelativeFiles $Mirror } else { @() }
    $treeDiff = @(Compare-Object $srcFiles $dstFiles)
    $hashDiff = 0
    if ($treeDiff.Count -eq 0) {
        foreach ($rel in $srcFiles) {
            $a = Join-Path $Source $rel
            $b = Join-Path $Mirror $rel
            if ((Get-FileHash $a).Hash -ne (Get-FileHash $b).Hash) { $hashDiff++ }
        }
    }
    return @{ Ok = ($treeDiff.Count -eq 0 -and $hashDiff -eq 0); Detail = "paths=$($treeDiff.Count) hashes=$hashDiff" }
}

# Runs a hook the way the platform does: JSON on stdin, verdict in the exit code.
function Invoke-Hook([string]$Hook, [string]$Payload) {
    if ($Hook.EndsWith('.mjs')) {
        $null = $Payload | & node $Hook 2>$null
    } else {
        $null = $Payload | & pwsh -NoProfile -File $Hook 2>$null
    }
    return $LASTEXITCODE
}

# Same as Invoke-Hook, but keeps stdout: advisory hooks speak through `additionalContext`.
function Invoke-HookOutput([string]$Hook, [string]$Payload) {
    if ($Hook.EndsWith('.mjs')) {
        $out = @($Payload | & node $Hook 2>$null)
    } else {
        $out = @($Payload | & pwsh -NoProfile -File $Hook 2>$null)
    }
    return @{ Exit = $LASTEXITCODE; Out = (($out | ForEach-Object { [string]$_ }) -join "`n") }
}

# The `additionalContext` a hook emitted, or '' when it stayed silent or spoke no JSON.
function Get-AdditionalContext([string]$Stdout) {
    if (-not $Stdout.Trim()) { return '' }
    try { return [string](($Stdout | ConvertFrom-Json).hookSpecificOutput.additionalContext) } catch { return '' }
}

function Invoke-Guardrail([string]$Hook, [string]$Command, [string]$ToolName = '') {
    $body = @{ tool_input = @{ command = $Command } }
    if ($ToolName) { $body['tool_name'] = $ToolName }
    return Invoke-Hook $Hook ($body | ConvertTo-Json -Compress)
}

function Invoke-Writegate([string]$Hook, [hashtable]$ToolInput, [string]$Cwd, [string]$ToolName = '') {
    $body = @{ tool_input = $ToolInput; cwd = $Cwd }
    if ($ToolName) { $body['tool_name'] = $ToolName }
    return Invoke-Hook $Hook ($body | ConvertTo-Json -Compress)
}

# Median of three wall-clock runs of the writegate on one PowerShell command, in seconds (the median
# sheds scheduling noise in both directions, which the best of two did not: the linear ratio spread
# over 1.8 to 4.8, against 3.1 to 3.6 with the median); -1 when the hook did not exit 0.
function Measure-WgSeconds([string]$Hook, [string]$Command) {
    $runs = [System.Collections.Generic.List[double]]::new()
    foreach ($try in 1..3) {
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $code = Invoke-Writegate $Hook @{ command = $Command } $wgTemp 'PowerShell'
        $sw.Stop()
        if ($code -ne 0) { return -1.0 }
        $runs.Add($sw.Elapsed.TotalSeconds)
    }
    $runs.Sort()
    return $runs[1]
}

function Run-Native([scriptblock]$Command, [string]$Name) {
    try {
        & $Command
        Check ($LASTEXITCODE -eq 0) $Name "exit $LASTEXITCODE"
    } catch {
        Check $false $Name $_.Exception.Message
    }
}

$previous = Get-Location
$temp = $null
$handoffCleanup = $null
try {
    Set-Location $root

    # =====================================================================
    # Structure: sets and mirrors, compared, never grepped.
    # =====================================================================

    $skillRoot = Join-Path $root '.claude/skills'
    $skillDirs = @(Get-ChildItem -LiteralPath $skillRoot -Directory | Sort-Object Name)
    $dirNames = @($skillDirs.Name)

    # The manifest is an exact set of the skill directories, with no duplicates.
    $manifest = @(Get-Content scripts/pelizzai-core-skills.txt | ForEach-Object { $_.Trim() } |
        Where-Object { $_ -and $_ -notmatch '^#' })
    $missing = @($dirNames | Where-Object { $manifest -notcontains $_ })
    $dangling = @($manifest | Where-Object { $dirNames -notcontains $_ })
    $duplicates = @($manifest | Group-Object | Where-Object Count -gt 1)
    Check ($missing.Count -eq 0 -and $dangling.Count -eq 0 -and $duplicates.Count -eq 0) `
        'source repo manifest is exact' "missing=$($missing -join ',') dangling=$($dangling -join ',') duplicates=$($duplicates.Count)"

    # Interoperable mirror: same paths and same hashes.
    $agentsMirror = Compare-Trees $skillRoot (Join-Path $root '.agents/skills')
    Check $agentsMirror.Ok '.agents mirrors .claude' $agentsMirror.Detail

    # The sync's own structural check (mirrors, managed blocks, refs, manifest), and both wrappers.
    Run-Native { node scripts/sync-harness.mjs --check --source-mode } 'sync --check --source-mode passes'
    Run-Native { pwsh -NoProfile -File scripts/sync-harness.ps1 -Check -SourceMode } 'PowerShell wrapper delegates --check --source-mode'

    # Source mode hinges on one file: every tool reads it, no consumer may carry it.
    Check (Test-Path (Join-Path $root 'scripts/pelizzai-source-repo.txt')) 'source repo sentinel exists in the source'

    # Dangling references: every pelizzai-* token cited by the skills and the entry files resolves
    # to a skill, a hook, or a known script.
    $hookNames = @(Get-ChildItem -LiteralPath (Join-Path $root '.claude/hooks') -File |
        ForEach-Object { [IO.Path]::GetFileNameWithoutExtension($_.Name) } | Sort-Object -Unique)
    $knownTokens = @($dirNames) + $hookNames + @('pelizzai-core-skills', 'pelizzai-source-repo')
    $referenceDocs = @(Get-ChildItem -LiteralPath $skillRoot -Recurse -File -Filter '*.md') +
        @(Get-Item -LiteralPath (Join-Path $root 'CLAUDE.md')) +
        @(Get-Item -LiteralPath (Join-Path $root '.cursor/rules/pelizzai.mdc')) +
        @(Get-Item -LiteralPath (Join-Path $root '.github/CONTRIBUTING.md')) +
        @(Get-Item -LiteralPath (Join-Path $root '.github/SECURITY.md'))
    $danglingRefs = [System.Collections.Generic.List[string]]::new()
    foreach ($doc in $referenceDocs) {
        $content = Get-Content -LiteralPath $doc.FullName -Raw -Encoding utf8
        foreach ($m in [regex]::Matches($content, 'pelizzai-[a-z][a-z0-9-]*')) {
            if ($knownTokens -notcontains $m.Value) { $danglingRefs.Add("$($doc.Name): $($m.Value)") }
        }
    }
    $danglingRefs = @($danglingRefs | Sort-Object -Unique)
    Check ($danglingRefs.Count -eq 0) 'skills, entry files and the community docs cite no nonexistent pelizzai-*' ($danglingRefs -join '; ')

    # Review shape: per task there is ONE dispatch with both verdicts; the blind spec lens runs on
    # the final range. The retired two-stage vocabulary (Stage 1/2, the split/combined profiles)
    # must not come back, and the router eval must keep the one-stop setup of a tweak.
    $reviewShapeFiles = @(Get-ChildItem -LiteralPath (Join-Path $skillRoot 'pelizzai-review') -Recurse -File -Filter '*.md') +
        @(Get-Item -LiteralPath (Join-Path $skillRoot 'pelizzai-execute/references/task-cycle.md'))
    $retiredReviewVocab = @($reviewShapeFiles | Where-Object {
        (Get-Content -LiteralPath $_.FullName -Raw -Encoding utf8) -cmatch 'Stage [12]|`split`|`combined`|combined/split|split/combined'
    } | ForEach-Object { $_.Name })
    Check ($retiredReviewVocab.Count -eq 0) 'review skill and task-cycle carry no Stage 1/2 or split/combined profile vocabulary' ($retiredReviewVocab -join '; ')
    Check ((Text '.claude/skills/pelizzai-router/evals/adaptive-user-control.md') -notmatch '(?i)two\s+stops') 'router eval states one stop before the first write for a tweak, not two'

    # The router's table is the single home of the head-skills catalog: every head it routes must
    # exist as a skill, and every skill that declares itself routed by the router must have a row.
    # The floor on the count guards the extraction itself - an empty set would pass vacuously.
    $routerText = Text '.claude/skills/pelizzai-router/SKILL.md'
    $routerTable = [regex]::Match($routerText, '(?s)## 2\. Head skill.*?### Lanes').Value
    $routerHeads = @([regex]::Matches($routerTable, '(?m)^\|[^|]*\|[^|]*\|\s*`(pelizzai-[a-z][a-z0-9-]*)`') |
        ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
    $headsWithoutSkill = @($routerHeads | Where-Object { $dirNames -notcontains $_ })
    $selfDeclaredHeads = @(Get-ChildItem -LiteralPath $skillRoot -Directory | Where-Object {
        (Get-Content -LiteralPath (Join-Path $_.FullName 'SKILL.md') -Raw -Encoding utf8) -match '\*\*Routed by:\*\*\s*`pelizzai-router`'
    } | ForEach-Object { $_.Name })
    $declaredButUnrouted = @($selfDeclaredHeads | Where-Object { $routerHeads -notcontains $_ })
    Check ($routerHeads.Count -ge 8 -and $headsWithoutSkill.Count -eq 0 -and $declaredButUnrouted.Count -eq 0) `
        'the router table routes only existing skills and every self-declared head' "heads=$($routerHeads.Count) missing-skill=$($headsWithoutSkill -join ',') unrouted=$($declaredButUnrouted -join ',')"

    # The CI workflow still runs every instrument: the set of `run:` commands (inline and block
    # scalars) must contain the five, each in the form the workflow invokes it.
    $wfLines = (Text '.github/workflows/check-harness.yml') -split "`r?`n"
    $wfRuns = [System.Collections.Generic.List[string]]::new()
    for ($i = 0; $i -lt $wfLines.Count; $i++) {
        if ($wfLines[$i] -match '^(\s*)run:\s*[|>][-+]?\s*$') {
            $runIndent = $Matches[1].Length
            for ($j = $i + 1; $j -lt $wfLines.Count; $j++) {
                if ($wfLines[$j].Trim() -eq '') { continue }
                if (($wfLines[$j] -replace '^(\s*).*$', '$1').Length -le $runIndent) { break }
                $wfRuns.Add($wfLines[$j].Trim())
            }
        } elseif ($wfLines[$i] -match '^\s*run:\s*(\S.*?)\s*$') {
            $wfRuns.Add($Matches[1])
        }
    }
    $wfRequired = @(
        'pwsh scripts/test-harness-contracts.ps1',
        'node scripts/sync-harness.mjs --check --source-mode',
        'pwsh scripts/sync-harness.ps1 -Check -SourceMode',
        'bash scripts/sync-harness.sh --check --source-mode',
        'node scripts/sync-harness.mjs --build-dist',
        'git diff --cached --exit-code -- dist',
        'node scripts/validate-skills.mjs',
        'node tests/mutation/run.mjs'
    )
    $wfMissing = @($wfRequired | Where-Object { $wfRuns -notcontains $_ })
    Check ($wfRuns.Count -ge $wfRequired.Count -and $wfMissing.Count -eq 0) 'CI workflow runs every instrument' "parsed=$($wfRuns.Count) missing=$($wfMissing -join ' | ')"

    # =====================================================================
    # Executed: scripts parse, hooks decide, fixtures run.
    # =====================================================================

    Run-Native { node --check scripts/sync-harness.mjs } 'node parse portable sync'
    Run-Native { node --check scripts/install-hooks.mjs } 'node parse hook installer'
    Run-Native { node --check scripts/pelizzai.mjs } 'node parse pelizzai entry'
    Run-Native { node --check scripts/pelizzai/lib.mjs } 'node parse pelizzai lib'
    Run-Native { node --check scripts/pelizzai/doctor.mjs } 'node parse pelizzai doctor'
    Run-Native { node --check scripts/pelizzai/glob.mjs } 'node parse pelizzai glob'
    Run-Native { node --check scripts/pelizzai/risk.mjs } 'node parse pelizzai risk'
    Run-Native { node --check scripts/pelizzai/task.mjs } 'node parse pelizzai task'
    Run-Native { node --check scripts/pelizzai/usage.mjs } 'node parse pelizzai usage'
    Run-Native { node --check .claude/hooks/pelizzai-guardrails.mjs } 'node parse guardrails'
    Run-Native { node --check .claude/hooks/pelizzai-writegate.mjs } 'node parse writegate'
    Run-Native { node --check .claude/hooks/pelizzai-cadence.mjs } 'node parse cadence'
    Run-Native { node --check .claude/hooks/pelizzai-session-start.mjs } 'node parse session-start'
    Run-Native { node --check .claude/skills/pelizzai-discovery/scripts/server.cjs } 'node parse visual server'
    $bash = Get-Command bash -ErrorAction SilentlyContinue
    $bashUsable = $false
    if ($bash -and $bash.Source -notmatch '(?i)[\\/]Windows[\\/]System32[\\/]bash\.exe$') {
        $null = & bash --version 2>$null
        $bashUsable = ($LASTEXITCODE -eq 0)
    }
    if ($bashUsable) {
        Run-Native { bash -n .claude/skills/pelizzai-discovery/scripts/start-server.sh } 'bash parse visual launcher'
        Run-Native { bash -n scripts/review-package.sh } 'bash parse review package'
        Run-Native { bash scripts/sync-harness.sh --check --source-mode } 'Unix wrapper delegates --check --source-mode'
    }
    $help = & pwsh -NoProfile -File .claude/skills/pelizzai-discovery/scripts/start-server.ps1 -Help 2>&1
    Check ($LASTEXITCODE -eq 0 -and ($help -join "`n") -match 'IdleTimeoutMinutes') 'PowerShell visual launcher exposes help'

    # -- Advisory hooks fail open: run them where no harness exists and on garbage input. --
    # Cadence and SessionStart may only ever inform; a non-zero exit here would block the
    # user's prompt or session in a project that never opted in.
    $bareTemp = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-bare-{0}" -f [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $bareTemp | Out-Null
    try {
        $barePayload = @{ cwd = $bareTemp } | ConvertTo-Json -Compress
        foreach ($advisory in @('pelizzai-cadence.mjs', 'pelizzai-cadence.ps1', 'pelizzai-session-start.mjs', 'pelizzai-session-start.ps1')) {
            $hookPath = Join-Path $root ".claude/hooks/$advisory"
            Check ((Invoke-Hook $hookPath $barePayload) -eq 0) "advisory hook exits 0 with no harness footprint ($advisory)"
            Check ((Invoke-Hook $hookPath 'not json at all') -eq 0) "advisory hook exits 0 on malformed input ($advisory)"
        }
        # Without the ledger the cadence is a no-op: it must not even create its counter file.
        Check (-not (Test-Path (Join-Path $bareTemp 'pelizzai'))) 'cadence writes nothing where the ledger is absent'
    } finally {
        if (Test-Path -LiteralPath $bareTemp) { Remove-Item -LiteralPath $bareTemp -Recurse -Force }
    }

    # -- SessionStart: the catalog nudge fires in a consumer without a catalog, never in the source repo. --
    # Source mode is the dedicated sentinel; a manifest plus a sync script is a consumer, not the source.
    $ssSource = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-ss-source-{0}" -f [guid]::NewGuid().ToString('N'))
    $ssConsumer = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-ss-consumer-{0}" -f [guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory -Path (Join-Path $ssSource 'scripts') -Force | Out-Null
        Set-Content -LiteralPath (Join-Path $ssSource 'scripts/pelizzai-source-repo.txt') -Value 'x' -Encoding utf8
        New-Item -ItemType Directory -Path (Join-Path $ssConsumer 'scripts') -Force | Out-Null
        Set-Content -LiteralPath (Join-Path $ssConsumer 'scripts/pelizzai-core-skills.txt') -Value 'pelizzai-core' -Encoding utf8
        Set-Content -LiteralPath (Join-Path $ssConsumer 'scripts/sync-harness.mjs') -Value '// stub' -Encoding utf8
        $nudge = 'no domain-skill catalog'
        foreach ($ss in @('pelizzai-session-start.mjs', 'pelizzai-session-start.ps1')) {
            $ssHook = Join-Path $root ".claude/hooks/$ss"
            $inSource = Invoke-HookOutput $ssHook (@{ cwd = $ssSource } | ConvertTo-Json -Compress)
            $inConsumer = Invoke-HookOutput $ssHook (@{ cwd = $ssConsumer } | ConvertTo-Json -Compress)
            $sourceCtx = Get-AdditionalContext $inSource.Out
            $consumerCtx = Get-AdditionalContext $inConsumer.Out
            Check ($inSource.Exit -eq 0 -and $sourceCtx -match 'pelizzai-core' -and $sourceCtx -notmatch $nudge) "session-start: source repo (sentinel) gets the reminder without the catalog nudge ($ss)" "exit=$($inSource.Exit)"
            Check ($inConsumer.Exit -eq 0 -and $consumerCtx -match $nudge) "session-start: consumer (manifest+sync, no sentinel, no catalog) gets the catalog nudge ($ss)" "exit=$($inConsumer.Exit)"
        }
    } finally {
        foreach ($d in @($ssSource, $ssConsumer)) { if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Recurse -Force } }
    }

    # -- Cadence: the nudge fires at the Nth interaction once a threshold is crossed, and only then. --
    # State shape read from the hooks: pelizzai/data/.cadence-state.json = { count, snoozeUntil };
    # the ledger pelizzai/data/review-domain-skills.md carries `last-review:` / `last-full-scan:`.
    # Fixture 1 crosses the COMMIT axis for real (10 commits since a review dated today);
    # fixture 2 crosses the DAY axes by backdating the ledger 30 days in a one-commit repo.
    function New-CadenceRepo([int]$Commits, [string]$LastReview, [string]$LastScan) {
        $dir = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-cadence-{0}" -f [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path (Join-Path $dir 'pelizzai/data') -Force | Out-Null
        git -C $dir init -q
        git -C $dir config user.email 'contract@pelizzai.local'
        git -C $dir config user.name 'PelizzAI Contract'
        for ($c = 1; $c -le $Commits; $c++) {
            Set-Content -LiteralPath (Join-Path $dir 'work.txt') -Value "commit $c" -Encoding utf8
            git -C $dir add work.txt
            git -C $dir commit -q -m "feat: change $c"
        }
        Set-Content -LiteralPath (Join-Path $dir 'pelizzai/data/review-domain-skills.md') -Value "# Ledger`n- last-review: $LastReview`n- last-full-scan: $LastScan`n" -Encoding utf8
        return $dir
    }
    function Set-CadenceState([string]$Dir, [int]$Count, [long]$SnoozeUntil) {
        Set-Content -LiteralPath (Join-Path $Dir 'pelizzai/data/.cadence-state.json') -Value ("{""count"":$Count,""snoozeUntil"":$SnoozeUntil}") -Encoding utf8 -NoNewline
    }
    function Get-CadenceState([string]$Dir) {
        return Get-Content -LiteralPath (Join-Path $Dir 'pelizzai/data/.cadence-state.json') -Raw | ConvertFrom-Json
    }
    $today = (Get-Date).ToString('yyyy-MM-dd')
    $thirtyDaysAgo = (Get-Date).AddDays(-30).ToString('yyyy-MM-dd')
    $cadCommits = New-CadenceRepo 10 $today $today
    $cadDays = New-CadenceRepo 1 $thirtyDaysAgo $thirtyDaysAgo
    try {
        $cadNudges = @{}
        foreach ($cad in @('pelizzai-cadence.mjs', 'pelizzai-cadence.ps1')) {
            $cadHook = Join-Path $root ".claude/hooks/$cad"
            $payload = @{ cwd = $cadCommits } | ConvertTo-Json -Compress

            # (b) N-1: the counter advances, nothing is said.
            Set-CadenceState $cadCommits 8 0
            $r = Invoke-HookOutput $cadHook $payload
            Check ($r.Exit -eq 0 -and (Get-AdditionalContext $r.Out) -eq '' -and (Get-CadenceState $cadCommits).count -eq 9) "cadence: interaction N-1 counts and stays silent ($cad)" "exit=$($r.Exit) out=$($r.Out)"

            # (a) N: 10 commits since a review dated today crosses COMMIT_THRESHOLD -> nudge.
            $r = Invoke-HookOutput $cadHook $payload
            $ctx = Get-AdditionalContext $r.Out
            $cadNudges[$cad] = $ctx
            Check ($r.Exit -eq 0 -and $ctx -match 'PelizzAI \(cadence\)' -and $ctx -match '10 commit\(s\)' -and $ctx -match 'pelizzai-skill-lab') "cadence: interaction N with the commit threshold crossed emits the nudge ($cad)" "out=$($r.Out)"

            # (d) The nudge arms the snooze; the next window stays silent while it lasts.
            $after = Get-CadenceState $cadCommits
            $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            Check ($after.count -eq 10 -and [long]$after.snoozeUntil -gt $nowMs) "cadence: the nudge persists a future snoozeUntil ($cad)" "state=$($after | ConvertTo-Json -Compress)"
            Set-CadenceState $cadCommits 19 ([long]$after.snoozeUntil)
            $r = Invoke-HookOutput $cadHook $payload
            Check ($r.Exit -eq 0 -and (Get-AdditionalContext $r.Out) -eq '' -and (Get-CadenceState $cadCommits).count -eq 20) "cadence: the next window is suppressed by the snooze ($cad)" "out=$($r.Out)"
            # An expired snooze no longer suppresses: same window, snoozeUntil in the past -> nudge again.
            Set-CadenceState $cadCommits 29 ($nowMs - 1000)
            $r = Invoke-HookOutput $cadHook $payload
            Check ($r.Exit -eq 0 -and (Get-AdditionalContext $r.Out) -match '10 commit\(s\)') "cadence: an expired snooze lets the nudge fire again ($cad)" "out=$($r.Out)"

            # Day axes: one commit, ledger backdated 30 days -> review due by days AND full scan due.
            Set-CadenceState $cadDays 9 0
            $r = Invoke-HookOutput $cadHook (@{ cwd = $cadDays } | ConvertTo-Json -Compress)
            $ctx = Get-AdditionalContext $r.Out
            Check ($r.Exit -eq 0 -and $ctx -match '1 commit\(s\) and (29|30|31) day\(s\) since the last domain-skill review' -and $ctx -match '(29|30|31) day\(s\) since the last full repo-scan') "cadence: backdated ledger crosses the review-day and full-scan-day thresholds ($cad)" "out=$($r.Out)"
        }
        # (c) Both legs say the same thing for the same state.
        Check ($cadNudges['pelizzai-cadence.mjs'] -ne '' -and $cadNudges['pelizzai-cadence.mjs'] -eq $cadNudges['pelizzai-cadence.ps1']) 'cadence: both legs emit an identical nudge' "mjs=$($cadNudges['pelizzai-cadence.mjs'])"
    } finally {
        foreach ($d in @($cadCommits, $cadDays)) { if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Recurse -Force } }
    }

    # -- Writegate: scenario matrix across BOTH legs in a temporary git repository --
    # (Rule A: protected branch + product write; Rule B: ratified kickoff; source mode: Rule B skipped).
    $wgMjs = Join-Path $root '.claude/hooks/pelizzai-writegate.mjs'
    $wgPs1 = Join-Path $root '.claude/hooks/pelizzai-writegate.ps1'
    $wgTemp = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-writegate-{0}-{1}" -f $PID, [guid]::NewGuid().ToString('N'))
    $wgOutside = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-wg-out-{0}.txt" -f [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $wgTemp | Out-Null
    try {
        git -C $wgTemp init -q
        git -C $wgTemp symbolic-ref HEAD refs/heads/main  # deterministic protected branch
        git -C $wgTemp config user.email 'contract@pelizzai.local'
        git -C $wgTemp config user.name 'PelizzAI Contract'
        Set-Content -LiteralPath (Join-Path $wgTemp 'seed.txt') -Value 'base' -Encoding utf8
        git -C $wgTemp add seed.txt
        git -C $wgTemp commit -q -m 'base'

        # -- PowerShell mode matrix (payload tool_name = "PowerShell"). Every row runs on BOTH legs
        # on the protected branch: 2 = the target elected is product (blocks), 0 = it is not (a
        # pelizzai/ carve-out target, a null sink, an unresolvable target, or no write at all).
        # Pairs prove the TARGET, not just "something blocked": the same decoy value sits in a
        # parameter that must be skipped and in the real target slot.
        # Each group below says which WRONG implementation it rejects (`kills:`). The wrong readings
        # this matrix exists against: (a) the POSIX analysis applied to PowerShell (aliases and
        # cmdlets ignored, `git rm` read as Remove-Item, `\` and `"` handled the bash way);
        # (b) a parameter value taken as the target; (c) backtick read as command substitution;
        # (d) a cmdlet name accepted in ANY token position instead of command position; (e) `%VAR%`
        # expanded although PowerShell keeps it literal; (f) a here-string terminator located before
        # the `$( )` spans inside its body are lexed.
        $wgCases = [System.Collections.Generic.List[object]]::new()
        function Add-WgCase([int]$E, [string]$C, [string]$N) { $wgCases.Add(@{ E = $E; C = $C; N = $N }) }
        $nl = "`n"
        # Recognized commands and aliases. kills: (a) the POSIX reading, which ignored all of them.
        Add-WgCase 2 'Set-Content src/a.txt -Value x' 'Set-Content blocks product'
        Add-WgCase 2 'sc src/a.txt x' 'sc alias blocks product'
        Add-WgCase 2 'Add-Content -Path src/a.txt -Value x' 'Add-Content -Path blocks product'
        Add-WgCase 2 'ac src/a.txt x' 'ac alias blocks product'
        Add-WgCase 2 'New-Item -ItemType File -Path src/a.txt' 'New-Item blocks product'
        Add-WgCase 2 'ni src/a.txt' 'ni alias blocks product'
        Add-WgCase 2 'New-Item -Path src -Name a.txt -ItemType File' 'New-Item -Path dir -Name file joins to dir/file (product)'
        Add-WgCase 0 'New-Item -Path pelizzai/data -Name x.md -ItemType File' 'New-Item -Path dir -Name file joins to dir/file (carve-out)'
        Add-WgCase 2 'New-Item -Name a.txt -ItemType File' 'New-Item -Name alone is a cwd-relative product file'
        Add-WgCase 2 'Copy-Item pelizzai/data/x src/a.txt' 'Copy-Item elects the destination (product)'
        Add-WgCase 0 'Copy-Item src/a.txt pelizzai/data/x' 'Copy-Item does not elect its product source'
        Add-WgCase 2 'cp -Path pelizzai/data/x -Destination src/a.txt' 'cp alias with named -Destination blocks'
        Add-WgCase 0 'Copy-Item -Path src/a.txt -Destination pelizzai/data/x' 'Copy-Item named -Destination in the carve-out'
        Add-WgCase 2 'Move-Item src/a.txt src/b.txt' 'Move-Item blocks product to product'
        Add-WgCase 2 'Move-Item pelizzai/data/x src/b.txt' 'Move-Item elects its destination'
        Add-WgCase 2 'Move-Item src/a.txt pelizzai/data/x' 'Move-Item elects its source (deleted)'
        Add-WgCase 0 'mv pelizzai/data/x pelizzai/data/y' 'mv between carve-out paths'
        Add-WgCase 2 'Rename-Item src/a.txt b.txt' 'Rename-Item blocks a product source'
        Add-WgCase 0 'Rename-Item -Path pelizzai/data/x.md -NewName y.md' 'Rename-Item inside the carve-out'
        Add-WgCase 2 'ren pelizzai/data/x.md ../../src/y.md' 'Rename-Item elects the sibling path built from -NewName'
        Add-WgCase 2 'Remove-Item src/a.txt' 'Remove-Item blocks product'
        Add-WgCase 2 'rm -Recurse -Force src' 'rm alias with switches blocks product'
        Add-WgCase 0 'rm pelizzai/data/x' 'rm in the carve-out'
        foreach ($wgAlias in @('del', 'erase', 'rd', 'ri', 'rmdir')) { Add-WgCase 2 "$wgAlias src/a.txt" "$wgAlias alias blocks product" }
        Add-WgCase 2 'Invoke-WebRequest -Uri https://example.invalid/f -OutFile src/f.bin' 'Invoke-WebRequest -OutFile blocks product'
        Add-WgCase 2 'irm -Uri https://example.invalid/f -OutFile:src/f.json' 'irm -OutFile:value blocks product'
        Add-WgCase 0 'iwr https://example.invalid/f -OutFile pelizzai/data/f' 'iwr -OutFile in the carve-out'
        Add-WgCase 0 'Invoke-RestMethod https://example.invalid/src/a.txt' 'Invoke-RestMethod without -OutFile writes nothing'
        # Redirections. kills: (a) a reading that drops N>/*> prefixes or mistakes 2>&1 for a file.
        Add-WgCase 2 'Get-Date > src/a.txt' '> redirect blocks product'
        Add-WgCase 2 'Get-Date >> src/a.txt' '>> redirect blocks product'
        Add-WgCase 2 'Get-Date *> src/a.log' '*> redirect blocks product'
        Add-WgCase 2 'Get-Date 2> src/err.log' '2> redirect blocks product'
        Add-WgCase 2 'Get-Date 3>> src/w.log' '3>> redirect blocks product'
        Add-WgCase 0 'Get-Date > pelizzai/data/x' '> redirect into the carve-out'
        Add-WgCase 0 'Get-Date 2>&1' '2>&1 is a stream dup, not a file'
        Add-WgCase 0 'Get-Date > $null' '> $null is a null sink'
        # The target is elected, not guessed: value parameters never yield their value.
        # kills: (b) a parameter value (-Encoding/-Value/-InputObject/-ErrorAction...) taken as the target.
        Add-WgCase 2 'Out-File -Encoding utf8 src/a.txt' 'Out-File skips -Encoding and elects the positional'
        Add-WgCase 2 'Out-File -Encoding pelizzai/x src/a.txt' 'a pelizzai-looking -Encoding value does not mask the product target'
        Add-WgCase 0 'Out-File -Encoding src/a.txt pelizzai/data/x' 'a product-looking -Encoding value is not the target'
        Add-WgCase 0 'Out-File -FilePath pelizzai/data/x -InputObject src/a.txt' 'a product-looking -InputObject value is not the target'
        Add-WgCase 2 'Set-Content -Value "a" src/a.txt' 'Set-Content skips -Value and elects the positional'
        Add-WgCase 0 'Set-Content -Value "src/a.txt" pelizzai/data/x' 'a product-looking -Value is not the target'
        Add-WgCase 0 'Set-Content -Value src/a.txt -Path pelizzai/data/x' 'named -Path wins over a product-looking -Value'
        Add-WgCase 2 'Set-Content -Path:src/a.txt -Value x' '-Path:value form elects the product target'
        Add-WgCase 0 'Set-Content -LiteralPath:pelizzai/data/x -Value src/a.txt' '-LiteralPath:value form in the carve-out'
        Add-WgCase 2 'Set-Content -Force -NoNewline -Value x src/a.txt' 'switches consume no value'
        Add-WgCase 2 'Set-Content -Confirm:$false src/a.txt x' 'a switch with an attached value consumes nothing else'
        Add-WgCase 2 'Set-Content -ErrorAction pelizzai/q src/a.txt x' 'a common-parameter value is skipped'
        Add-WgCase 0 'Add-Content -Encoding utf8 -Value x -Path pelizzai/data/x' 'Add-Content with the path last, in the carve-out'
        Add-WgCase 2 'Set-Content pelizzai/data/x,src/a.txt v' 'a comma list elects every target'
        Add-WgCase 2 'Set-Content -Path pelizzai/data/x,src/a.txt -Value v' 'a comma list after -Path elects every target'
        Add-WgCase 0 'Remove-Item pelizzai/data/x, pelizzai/data/y' 'a comma list wholly in the carve-out'
        Add-WgCase 2 'Tee-Object -FilePath src/a.txt' 'Tee-Object -FilePath blocks product'
        Add-WgCase 2 'Get-Date | tee src/a.txt' 'tee alias behind a pipe blocks product'
        Add-WgCase 0 'Get-Date | tee pelizzai/data/x' 'tee alias in the carve-out'
        Add-WgCase 0 'Get-Date | Tee-Object -Variable v' 'Tee-Object -Variable writes no file'
        # NOT writes: read-only commands, and text that merely mentions a cmdlet.
        # kills: (a) the POSIX reading (a cmdlet word anywhere is a command; `git rm` is Remove-Item).
        Add-WgCase 0 'Get-Content src/a.txt' 'Get-Content is a read'
        Add-WgCase 0 'Get-ChildItem -Recurse src | Select-Object -First 3' 'a read-only pipeline'
        Add-WgCase 0 'Write-Output "Set-Content x.txt"' 'a quoted cmdlet name is an argument'
        Add-WgCase 0 'Write-Output Remove-Item src/a.txt' 'a cmdlet name in argument position is not a command'
        Add-WgCase 0 'git rm src/a.txt' 'git rm is not Remove-Item'
        Add-WgCase 0 'git mv src/a.txt src/b.txt' 'git mv is not Move-Item'
        Add-WgCase 0 'Write-Output "a > src/b"' '> inside double quotes is text'
        Add-WgCase 0 "Write-Output 'a > src/b'" '> inside single quotes is text'
        Add-WgCase 0 'Write-Output "x `> src/a.txt"' 'an escaped > inside double quotes is text'
        Add-WgCase 0 'Write-Output "run `"Set-Content src/a.txt`" now"' 'a backtick-escaped quote does not close the string'
        Add-WgCase 0 'Write-Output a`;Set-Content src/a.txt' 'a backtick-escaped ; does not separate statements'
        Add-WgCase 0 'Write-Output x # Set-Content src/a.txt' 'a comment is not code'
        Add-WgCase 0 "Write-Output '`$(Set-Content src/a.txt x)'" 'single quotes keep $() literal'
        # Text reading: backtick is an escape (never a substitution), backslash is ordinary,
        # '' and "" are literal quotes, here-strings are opaque, comments do not desynchronize.
        # kills: (a) POSIX quoting (backslash escapes, no '' / "" doubling, no comments, no here-strings)
        # and (c) backtick read as command substitution (`a`;b` / a backtick in a command name).
        Add-WgCase 2 'Set-Con`tent src/a.txt x' 'a backtick inside a command name is an escape'
        Add-WgCase 2 (@('Set-Content `', ' src/a.txt -Value x') -join $nl) 'backtick-newline is a line continuation (product)'
        Add-WgCase 0 (@('Set-Content `', ' pelizzai/data/x -Value x') -join $nl) 'backtick-newline is a line continuation (carve-out)'
        Add-WgCase 2 'Write-Output "C:\x\"; Set-Content src/a.txt -Value x' 'a string ending in backslash does not desynchronize (product)'
        Add-WgCase 0 'Write-Output "C:\x\"; Set-Content pelizzai/data/x -Value x' 'a string ending in backslash does not desynchronize (carve-out)'
        Add-WgCase 2 "Write-Output 'C:\x\'; Set-Content src/a.txt -Value x" 'a single-quoted string ending in backslash does not desynchronize'
        Add-WgCase 2 'Write-Output "C:\x\" > src/a.txt' 'a redirect after a backslash-terminated string is seen (product)'
        Add-WgCase 0 'Write-Output "C:\x\" > pelizzai/data/x' 'a redirect after a backslash-terminated string is seen (carve-out)'
        Add-WgCase 0 'Write-Output "C:\x\"' 'a backslash-terminated string alone writes nothing'
        Add-WgCase 2 "Write-Output 'it''s'; Set-Content src/a.txt x" "'' inside single quotes is a literal quote (product)"
        Add-WgCase 0 "Write-Output 'it''s'; Set-Content pelizzai/data/x x" "'' inside single quotes is a literal quote (carve-out)"
        Add-WgCase 2 'Write-Output "say ""hi"""; Set-Content src/a.txt v' '"" inside double quotes is a literal quote (product)'
        Add-WgCase 0 'Write-Output "say ""hi"""; Set-Content pelizzai/data/x v' '"" inside double quotes is a literal quote (carve-out)'
        Add-WgCase 2 (@('# it''s a note', 'Set-Content src/a.txt x') -join $nl) 'a comment with an apostrophe does not desynchronize'
        Add-WgCase 2 "<# it's #> Set-Content src/a.txt x" 'a block comment with an apostrophe does not desynchronize'
        Add-WgCase 0 (@('$t = @''', 'it''s Set-Content src/a.txt and Remove-Item src/b.txt', '''@', 'Write-Output $t') -join $nl) 'a here-string with an apostrophe and cmdlet names is data'
        Add-WgCase 0 (@('$t = @''', 'it''s Set-Content src/a.txt', '''@', 'Write-Output $t') -join "`r`n") 'a CRLF here-string is data'
        Add-WgCase 0 (@('Write-Output @"', 'Set-Content src/a.txt "x"', '"@') -join $nl) 'an expandable here-string with a cmdlet name is data'
        Add-WgCase 2 (@('$t = @''', 'it''s text', '''@', 'Set-Content src/z.txt $t') -join $nl) 'a write after a here-string is seen (product)'
        Add-WgCase 0 (@('$t = @''', 'it''s text', '''@', 'Set-Content pelizzai/data/x $t') -join $nl) 'a write after a here-string is seen (carve-out)'
        Add-WgCase 2 (@('Write-Output @"', 'now: $(Set-Content src/a.txt x)', '"@') -join $nl) 'a $() inside an expandable here-string still executes'
        # Command position: aliases, call operator, module qualification, assignment, nesting.
        # kills: (d) a command recognized only at token 0, or in any token position.
        Add-WgCase 2 '& Set-Content src/a.txt x' 'the call operator reaches the command'
        Add-WgCase 2 "& 'Set-Content' src/a.txt x" 'the call operator with a quoted name reaches the command'
        Add-WgCase 2 'Microsoft.PowerShell.Management\Set-Content src/a.txt x' 'a module-qualified name reaches the command'
        Add-WgCase 2 '$null = New-Item -ItemType Directory src/d' 'an assignment prefix does not hide the command'
        Add-WgCase 2 '$r=New-Item src/a.txt' 'a glued assignment prefix does not hide the command'
        Add-WgCase 2 'Get-Content src/a.txt | Set-Content src/b.txt' 'the command after a pipe is read'
        Add-WgCase 0 'Get-Content src/a.txt | Set-Content pelizzai/data/x' 'the command after a pipe, in the carve-out'
        Add-WgCase 2 'Write-Output x && Set-Content src/a.txt x' 'the command after && is read'
        Add-WgCase 2 '1..2 | ForEach-Object { Set-Content src/a.txt $_ }' 'a script block body is analysed (product)'
        Add-WgCase 0 'if ($true) { Set-Content pelizzai/data/x v }' 'a script block body is analysed (carve-out)'
        Add-WgCase 2 'Write-Output $(Set-Content src/a.txt x)' 'a $() subexpression is analysed'
        Add-WgCase 2 'Write-Output "$(Set-Content src/a.txt x)"' 'a $() inside double quotes is analysed'
        # Targets that cannot be resolved fail open, like the POSIX reading.
        # kills: a reading that fails closed on a variable/subexpression, or expands a single-quoted `$`.
        Add-WgCase 2 'Set-Content src/a.txt -Value (Get-Date)' 'a subexpression in a value slot does not hide the target'
        Add-WgCase 2 'Set-Content -Value (Get-Date) src/a.txt' 'a subexpression before the target does not hide it'
        Add-WgCase 0 'Set-Content (Join-Path src a.txt) x' 'an unresolvable subexpression target fails open'
        Add-WgCase 0 'Set-Content $env:PELIZZAI_NAO_EXISTE_XYZ/f.log x' 'an unresolvable variable target fails open'
        Add-WgCase 0 'Set-Content $env:TEMP/x.txt v' '$env:TEMP resolves outside the root'
        Add-WgCase 0 'Set-Content ${env:TEMP}/x.txt v' '${env:TEMP} resolves outside the root'
        Add-WgCase 0 'Set-Content ${env:PELIZZAI_NAO_EXISTE_XYZ}/f.log x' 'an unresolvable ${env:NAME} target fails open'
        Add-WgCase 2 'echo x>src/a.txt' 'a redirect glued to its word and target is seen'
        Add-WgCase 2 'try { Set-Content src/a.txt x } catch { }' 'a try block body is analysed'
        Add-WgCase 2 ('Write-Output ' + ('(' * 40) + 'x' + (')' * 40) + '; Set-Content src/a.txt x') 'nesting past the depth limit does not hide a later write'
        Add-WgCase 2 ('Write-Output ' + ('(' * 40) + 'Set-Content src/a.txt x' + (')' * 40)) 'a write buried past the depth limit is still seen'
        Add-WgCase 0 ('Write-Output ' + ('(' * 40) + 'x' + (')' * 40) + '; Set-Content pelizzai/data/x v') 'nesting past the depth limit does not corrupt a carve-out target'
        Add-WgCase 2 (@('Write-Output @''', '''@; Set-Content src/a.txt x') -join $nl) 'a statement right after a here-string closer is seen'
        Add-WgCase 2 "Set-Content '`$env:TEMP/x' v" 'a single-quoted target is a literal path, never expanded'
        Add-WgCase 0 'Remove-Item Env:\PELIZZAI_X' 'an Env: provider path is not a file'
        Add-WgCase 0 'Set-Content -Path variable:x -Value 1' 'a Variable: provider path is not a file'
        # Review round 1. `-Name:` followed by a space binds the NEXT word as its value in PowerShell.
        # kills: (b) a binder that reads `-Path:` as an empty value and so elects no target at all.
        Add-WgCase 2 'Set-Content -Path: src/a.txt -Value y' '-Path: with a detached value elects it (product)'
        Add-WgCase 2 'Remove-Item -LiteralPath: src' '-LiteralPath: with a detached value elects it (product)'
        Add-WgCase 0 'Set-Content -Path: pelizzai/data/x -Value src/a.txt' '-Path: with a detached value elects it (carve-out)'
        # Command position after return/throw/exit and after any assignment form.
        # kills: (d) a command recognized only at token 0 / only after `$name =`.
        Add-WgCase 2 '& { return Set-Content src/a.txt y }' 'return does not hide the command that follows it'
        Add-WgCase 2 'throw Remove-Item src/a.txt' 'throw does not hide the command that follows it'
        Add-WgCase 0 'return Get-Content src/a.txt' 'return before a read writes nothing'
        Add-WgCase 0 'throw "Remove-Item src/a.txt"' 'throw with a quoted string writes nothing'
        Add-WgCase 2 '$a, $b = Set-Content src/a.txt y' 'a multi-target assignment does not hide the command'
        Add-WgCase 2 '$h[''k''] = New-Item src/x5.txt' 'an indexed assignment (single-quoted key) does not hide the command'
        Add-WgCase 2 '$h["k"] = New-Item src/x5.txt' 'an indexed assignment (double-quoted key) does not hide the command'
        Add-WgCase 2 '$a = $b = Set-Content src/a.txt y' 'a chained assignment does not hide the command'
        Add-WgCase 2 '$x += New-Item src/a.txt' 'a compound assignment does not hide the command'
        Add-WgCase 2 '[string]$r = New-Item src/a.txt' 'a typed assignment does not hide the command'
        Add-WgCase 0 '$a, $b = Get-Content src/a.txt' 'a multi-target assignment of a read writes nothing'
        Add-WgCase 0 'Write-Output = Set-Content src/a.txt y' 'an = in argument position is not an assignment'
        Add-WgCase 0 '$x -eq 3' 'a comparison is not an assignment'
        # %VAR% is a literal word in PowerShell. kills: (e) %VAR% expanded to a path outside the root.
        Add-WgCase 2 'Set-Content %TEMP%.txt y' '%TEMP% stays literal (a file in the repo)'
        Add-WgCase 2 'New-Item -Force %TEMP%/x.txt' '%TEMP%/x stays literal (a directory in the repo)'
        Add-WgCase 2 'Get-Date > %TEMP%\build.log' 'a redirect to %TEMP%\x stays literal'
        # A here-string nested in the $( ) of an expandable here-string.
        # kills: (f) the outer terminator searched line by line before the inner spans are lexed.
        Add-WgCase 2 (@('Write-Output @"', '$(@"', 'x', '"@)', '"@', 'Set-Content src/a.txt x') -join $nl) 'a nested here-string does not end the outer one early (product)'
        Add-WgCase 0 (@('Write-Output @"', '$(@"', 'x', '"@)', '"@', 'Set-Content pelizzai/data/x v') -join $nl) 'a nested here-string does not end the outer one early (carve-out)'
        Add-WgCase 2 (@('Write-Output @"', '$(@"', 'x', '"@; Set-Content src/b.txt y)', '"@') -join $nl) 'a write after a nested here-string inside the same $( ) is seen'
        # `--` ends the parameters; the common parameters (and their aliases) take a value.
        # kills: (b) `--` read as a path, or a common-parameter alias read as a switch.
        Add-WgCase 0 'Remove-Item -- pelizzai/data/x' '-- is not a target (carve-out)'
        Add-WgCase 2 'Remove-Item -- src/a.txt' 'a word after -- is still the target (product)'
        foreach ($wgCommon in @('ea', 'ev', 'wa', 'wv', 'iv', 'ov', 'ob', 'pv', 'infa', 'ErrorAction', 'ErrorVariable', 'WarningAction', 'WarningVariable', 'InformationAction', 'InformationVariable', 'OutVariable', 'OutBuffer', 'PipelineVariable')) {
            Add-WgCase 0 "Set-Content -$wgCommon v pelizzai/data/x src/a.txt" "-$wgCommon consumes its value, the positional is the target"
        }
        # Review round 2. An `=` inside a quoted key is not the assignment operator: only the first
        # UNQUOTED `=` of the target is. (A key with a space in it is the same defect: the target is
        # one word with a space inside.)
        # kills: (i) an assignment rule that looks for `=` in the text of the word, quoted or not, so
        #        a quoted `=` (or a space) in the key either hides the command or ends the target early.
        Add-WgCase 2 '$h = @{}; $h["a=b"] = Set-Content src/a.txt x' 'a quoted = in a double-quoted key does not hide the command (product)'
        Add-WgCase 0 '$h = @{}; $h["a=b"] = Set-Content pelizzai/data/x v' 'a quoted = in a double-quoted key does not hide the command (carve-out)'
        Add-WgCase 2 '$h = @{}; $h[''=x''] = Remove-Item src/a.txt' 'a quoted = in a single-quoted key does not hide the command (product)'
        Add-WgCase 0 '$h = @{}; $h[''=x''] = Remove-Item pelizzai/data/x' 'a quoted = in a single-quoted key does not hide the command (carve-out)'
        Add-WgCase 2 '$o = @{}; $o."a=b" = New-Item src/q.txt' 'a quoted = in a property name does not hide the command (product)'
        Add-WgCase 0 '$o = @{}; $o."a=b" = New-Item pelizzai/data/q.txt' 'a quoted = in a property name does not hide the command (carve-out)'
        Add-WgCase 2 '$h = @{}; $h["a b"] = Set-Content src/a.txt x' 'a space in a quoted key does not hide the command'
        Add-WgCase 2 'Set-Content src/a.txt -Value a=b' '-Value a=b leaves the target alone (product)'
        Add-WgCase 0 'Set-Content -Value a=b pelizzai/data/x' '-Value a=b is a value, not a target (carve-out)'
        Add-WgCase 0 'Write-Output = ;' 'a lone = in argument position writes nothing'
        Add-WgCase 2 'Write-Output = ; Set-Content src/a.txt x' 'a lone = in argument position does not hide the next statement'
        Add-WgCase 0 '$x -eq "a=b"' 'a quoted = in a comparison is not an assignment'
        # A lone CR is a line break to PowerShell: it opens a line (so a terminator may follow it) and it ends one.
        # kills: (j) a here-string scan that knows only LF as a line break (the terminator after a lone CR is missed).
        $cr = "`r"
        Add-WgCase 2 (@('Write-Output @"', 'x', '"@', 'Set-Content src/a.txt x') -join $cr) 'a lone CR before the here-string terminator ends it (product)'
        Add-WgCase 0 (@('Write-Output @"', 'x', '"@', 'Set-Content pelizzai/data/x v') -join $cr) 'a lone CR before the here-string terminator ends it (carve-out)'
        Add-WgCase 2 (@('Write-Output @''', 'x', '''@', 'Set-Content src/a.txt x') -join $cr) 'a lone CR before a single-quoted here-string terminator ends it'
        Add-WgCase 2 ('Write-Output @"' + $cr + 'x' + "`n" + '"@' + "`n" + 'Set-Content src/a.txt x') 'a lone CR after the here-string opener opens it'
        Add-WgCase 2 ('Write-Output @"' + "`n" + 'x' + $cr + '"@' + "`n" + 'Set-Content src/a.txt x') 'a lone CR inside the body opens the line of the terminator'
        Add-WgCase 0 ('Write-Output @"' + $cr + 'Set-Content src/a.txt x' + $cr + '"@') 'a cmdlet name inside a lone-CR here-string stays data'
        # PowerShell reads smart quotes as quotes and en/em dashes as parameter dashes. Both legs: the
        # .ps1 leg decodes stdin as UTF-8, so a non-ASCII character reaches it intact.
        # kills: (g) a leg that decodes stdin with the console code page (the character arrives garbled
        #        and is no longer a quote or a dash).
        Add-WgCase 2 "Set-Content `u{2018}src/a.txt`u{2019} x" 'smart single quotes delimit a string'
        Add-WgCase 2 "Set-Content `u{2013}Path src/a.txt `u{2014}Value x" 'en and em dashes introduce parameters'
        Add-WgCase 0 "Set-Content `u{2013}Value src/a.txt pelizzai/data/x" 'an en-dash -Value skips its product-looking value'
        Add-WgCase 2 "Set-Content `u{201C}src/a.txt`u{201D} x" 'smart double quotes delimit a string'
        Add-WgCase 2 "Set-Content src/a`u{00E7}`u{00E3}o.txt x" 'an accented target is a product write'
        Add-WgCase 0 "Set-Content pelizzai/data/a`u{00E7}`u{00E3}o.txt x" 'an accented target in the carve-out'
        # Commands added in the second round of the writegate extension. Pairs prove the TARGET:
        # the product-looking word sits in a slot that must be skipped, and in the target slot.
        # kills: (h) a command missing from the list, or one whose value parameter is read as a target.
        Add-WgCase 2 'mkdir src/newdir' 'mkdir blocks product'
        Add-WgCase 0 'mkdir pelizzai/data/d' 'mkdir in the carve-out'
        Add-WgCase 2 'md src/newdir' 'md alias blocks product'
        Add-WgCase 2 'mkdir -Path src -Name d' 'mkdir -Path dir -Name leaf joins to dir/leaf (product)'
        Add-WgCase 0 'mkdir -Path pelizzai/data -Name src' 'mkdir -Path dir -Name leaf joins to dir/leaf (carve-out; the leaf alone would be product)'
        Add-WgCase 2 'Clear-Content src/a.txt' 'Clear-Content blocks product'
        Add-WgCase 0 'clc pelizzai/data/x' 'clc alias in the carve-out'
        Add-WgCase 2 'Clear-Content -LiteralPath src/a.txt' 'Clear-Content -LiteralPath blocks product'
        Add-WgCase 0 'Clear-Content -Stream src/a.txt pelizzai/data/x' 'Clear-Content -Stream consumes its value (the target is in the carve-out)'
        Add-WgCase 2 'Clear-Content -Stream pelizzai/data/x src/a.txt' 'Clear-Content -Stream consumes its value (the target is product)'
        Add-WgCase 2 'Set-Item src/a.txt x' 'Set-Item blocks product'
        Add-WgCase 0 'si pelizzai/data/x src/a.txt' 'si alias: the second positional is the value, not a target'
        Add-WgCase 2 'Set-Item -Path src/a.txt -Value x' 'Set-Item -Path blocks product'
        Add-WgCase 0 'Set-Item -Value src/a.txt pelizzai/data/x' 'Set-Item -Value consumes its value'
        Add-WgCase 0 'Set-Item Env:PELIZZAI_X value' 'Set-Item on an Env: provider path is not a file'
        Add-WgCase 0 'Set-Item Variable:x 1' 'Set-Item on a Variable: provider path is not a file'
        Add-WgCase 2 'Get-Process | Export-Csv src/a.csv' 'Export-Csv blocks product'
        Add-WgCase 0 'Get-Process | Export-Csv pelizzai/data/a.csv' 'Export-Csv in the carve-out'
        Add-WgCase 2 'Get-Process | epcsv -Path src/a.csv' 'epcsv alias -Path blocks product'
        Add-WgCase 0 'Export-Csv -Delimiter src/a pelizzai/data/x.csv' 'Export-Csv -Delimiter consumes its value'
        Add-WgCase 2 'Export-Csv -Delimiter pelizzai/data/x src/a.csv' 'Export-Csv -Delimiter consumes its value (the target is product)'
        Add-WgCase 2 'Export-Csv -UseCulture src/a.csv' 'Export-Csv -UseCulture is a switch, the next word is the target'
        Add-WgCase 0 'Export-Csv -InputObject src/a -Path pelizzai/data/a.csv' 'Export-Csv -InputObject consumes its value'
        Add-WgCase 2 'Export-Clixml src/a.xml' 'Export-Clixml blocks product'
        Add-WgCase 0 'Export-Clixml pelizzai/data/a.xml' 'Export-Clixml in the carve-out'
        Add-WgCase 2 'Export-Clixml -LiteralPath src/a.xml' 'Export-Clixml -LiteralPath blocks product'
        Add-WgCase 0 'Export-Clixml -Depth 3 pelizzai/data/a.xml' 'Export-Clixml -Depth 3 then a carve-out target'
        Add-WgCase 2 'Export-Clixml -Depth pelizzai/data/x src/a.xml' 'Export-Clixml -Depth consumes its value (the target is product)'
        Add-WgCase 0 'Compress-Archive src/a pelizzai/data/o.zip' 'Compress-Archive: the first positional is the source, never a target'
        Add-WgCase 2 'Compress-Archive pelizzai/data/a src/o.zip' 'Compress-Archive: the second positional is the destination (product)'
        Add-WgCase 0 'Compress-Archive -Path src/a -DestinationPath pelizzai/data/o.zip' 'Compress-Archive -Path is the source, -DestinationPath the target'
        Add-WgCase 2 'Compress-Archive -Path pelizzai/data/a -DestinationPath src/o.zip' 'Compress-Archive -DestinationPath is the target (product)'
        Add-WgCase 0 'Compress-Archive -LiteralPath src/a pelizzai/data/o.zip' 'Compress-Archive -LiteralPath is the source; the next positional is the destination'
        Add-WgCase 2 'Compress-Archive -DestinationPath src/o.zip pelizzai/data/a' 'Compress-Archive -DestinationPath first, then the source'
        Add-WgCase 0 'Compress-Archive -CompressionLevel Optimal pelizzai/data/a pelizzai/data/o.zip' 'Compress-Archive -CompressionLevel then source and destination'
        Add-WgCase 2 'Compress-Archive -CompressionLevel pelizzai/data/x pelizzai/data/a src/o.zip' 'Compress-Archive -CompressionLevel consumes its value'
        $wgPsLegacy = @('Remove-Item src/a.txt', 'Set-Content src/a.txt x', 'Get-Date > src/a.txt')

        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            # PowerShell mode is gated by tool_name: the same text without it keeps the POSIX
            # reading bit for bit (cmdlets other than Set-Content/Add-Content/Out-File/tee are not
            # recognized there), and an explicit Bash payload does too.
            Check ((Invoke-Writegate $wg @{ command = $wgPsLegacy[0] } $wgTemp) -eq 0) "writegate: without tool_name PowerShell, Remove-Item keeps the POSIX reading ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = $wgPsLegacy[0] } $wgTemp 'Bash') -eq 0) "writegate: a Bash payload keeps the POSIX reading ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = $wgPsLegacy[1] } $wgTemp) -eq 2) "writegate: Set-Content without tool_name still blocks as before ($leaf)"
            foreach ($wgCase in $wgCases) {
                $wgExit = Invoke-Writegate $wg @{ command = $wgCase.C } $wgTemp 'PowerShell'
                Check ($wgExit -eq $wgCase.E) "writegate PowerShell: $($wgCase.N) ($leaf)" "expected $($wgCase.E), got $wgExit for: $($wgCase.C -replace "`r?`n", ' <nl> ')"
            }
            # Linear time, as a RATIO so it does not depend on the speed of the machine: the same leg is
            # timed on N and on 4N here-string openers, each time minus the cost of a trivial command
            # (process start-up). Linear work gives 3.1 to 3.6 on the .ps1 leg (median of three runs per
            # size, 5 measurements); the mutant below gives 10.1 to 10.3. The limit is 5.5, and an
            # absolute ceiling of 60 s only guards against a hang.
            # kills: the exact original bug, one `$Cmd.Substring($I + 2)` copy of the rest of the command per
            #        opener on the .ps1 leg (rebuilt in the scratchpad: ratio 7.8 to 12 at N = 10k / 40k).
            # On the .mjs leg the 0.5 s floor of the denominator makes the ratio only a guard against a hang
            # (its time is dominated by start-up); the .ps1 leg is where the check discriminates.
            $wgBase = Measure-WgSeconds $wg 'x'
            $wgSmall = Measure-WgSeconds $wg ('"@''x'' ' * 10000)
            $wgLarge = Measure-WgSeconds $wg ('"@''x'' ' * 40000)
            $wgRatio = ($wgLarge - $wgBase) / [Math]::Max($wgSmall - $wgBase, 0.5)
            Check ($wgBase -ge 0 -and $wgSmall -ge 0 -and $wgLarge -ge 0 -and $wgRatio -lt 5.5 -and $wgLarge -lt 60) "writegate PowerShell: a large input full of here-string openers scales linearly ($leaf)" ("exit 0 expected; t0={0:n2}s t(N)={1:n2}s t(4N)={2:n2}s ratio={3:n2}" -f $wgBase, $wgSmall, $wgLarge, $wgRatio)
        }

        # The .ps1 hook carries no non-ASCII character in its CODE: it has no BOM, so a PowerShell host that
        # reads it with a legacy code page would decode such a character differently. Full-line comments may
        # carry any text.
        # kills: a literal U+2028 / U+2029 (or any other non-ASCII character) written into a regex or a string.
        $wgPs1Code = @(Get-Content -LiteralPath $wgPs1 -Encoding utf8 | Where-Object { $_ -notmatch '^\s*#' -and $_ -match '[^\x00-\x7F]' })
        Check ($wgPs1Code.Count -eq 0) 'writegate .ps1: the code outside full-line comments is ASCII-only' "non-ASCII in: $($wgPs1Code -join ' | ')"

        # A repository whose own path has accents. The cwd travels in the JSON payload, so a leg that
        # decodes stdin with the console code page cannot find the repository: git fails and the hook
        # fails open (0) where it must block (2). Same decision on both legs, for PowerShell and for Bash.
        # kills: (g) a stdin read that is not UTF-8.
        $wgAccent = "$([char]0x00E7)$([char]0x00E3)o"
        $wgAccentRepo = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-wg-$wgAccent-{0}" -f [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $wgAccentRepo | Out-Null
        try {
            git -C $wgAccentRepo init -q
            git -C $wgAccentRepo symbolic-ref HEAD refs/heads/main
            git -C $wgAccentRepo config user.email 'contract@pelizzai.local'
            git -C $wgAccentRepo config user.name 'PelizzAI Contract'
            Set-Content -LiteralPath (Join-Path $wgAccentRepo 'seed.txt') -Value 'base' -Encoding utf8
            git -C $wgAccentRepo add seed.txt
            git -C $wgAccentRepo commit -q -m 'base'
            foreach ($wg in @($wgMjs, $wgPs1)) {
                $leaf = Split-Path -Leaf $wg
                Check ((Invoke-Writegate $wg @{ command = "Set-Content src/a$wgAccent.txt x" } $wgAccentRepo 'PowerShell') -eq 2) "writegate PowerShell: a product write blocks in a repository with an accented path ($leaf)"
                Check ((Invoke-Writegate $wg @{ command = "Set-Content pelizzai/data/a$wgAccent.txt x" } $wgAccentRepo 'PowerShell') -eq 0) "writegate PowerShell: a carve-out write passes in a repository with an accented path ($leaf)"
                Check ((Invoke-Writegate $wg @{ command = "echo x > src/a$wgAccent.txt" } $wgAccentRepo 'Bash') -eq 2) "writegate Bash: a product redirect blocks in a repository with an accented path ($leaf)"
                Check ((Invoke-Writegate $wg @{ command = "echo x > pelizzai/data/a$wgAccent.txt" } $wgAccentRepo 'Bash') -eq 0) "writegate Bash: a carve-out redirect passes in a repository with an accented path ($leaf)"
                Check ((Invoke-Writegate $wg @{ command = "echo x > src/a$wgAccent.txt" } $wgTemp 'Bash') -eq 2) "writegate Bash: an accented product target blocks ($leaf)"
            }
        } finally {
            if (Test-Path -LiteralPath $wgAccentRepo) { Remove-Item -LiteralPath $wgAccentRepo -Recurse -Force }
        }

        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            # Rule A: protected branch (main) + an in-root PRODUCT write blocks (exit 2).
            Check ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 2) "writegate blocks product on a protected branch ($leaf)"
            # Metadata carve-out: harness metadata under pelizzai/** is ALLOWED even on a protected
            # branch (exit 0) - the system updating itself; the commit still requires a task branch.
            Check ((Invoke-Writegate $wg @{ file_path = 'pelizzai/data/state.md' } $wgTemp) -eq 0) "writegate: carve-out allows pelizzai/ metadata on a protected branch ($leaf)"
            # Outside the repo root it allows (exit 0), even on a protected branch.
            Check ((Invoke-Writegate $wg @{ file_path = $wgOutside } $wgTemp) -eq 0) "writegate allows a write outside the root ($leaf)"

            # -- Bash matcher: false positives fixed (2026-07-21 restoration) --
            # Positive control first: a REAL redirect into the root still blocks. Without it,
            # the checks below would pass with a matcher that had turned into a no-op.
            Check ((Invoke-Writegate $wg @{ command = 'npm test > build.log' } $wgTemp) -eq 2) "writegate blocks a real redirect into the root ($leaf)"
            # Null sinks DISCARD output - they are not product writes. `> NUL` used to resolve as
            # a relative path inside the root and blocked a legitimate command.
            Check ((Invoke-Writegate $wg @{ command = 'node x.js > NUL' } $wgTemp) -eq 0) "writegate: the NUL null sink is not a product write ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'node x.js 2> $null' } $wgTemp) -eq 0) "writegate: the `$null null sink is not a product write ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'node x.js > /dev/null' } $wgTemp) -eq 0) "writegate: the /dev/null null sink is not a product write ($leaf)"
            # A target carrying an environment variable is EXPANDED before comparing against the
            # root: the file is born outside the repository, so it is not product.
            Check ((Invoke-Writegate $wg @{ command = 'npm test > $env:TEMP/build.log' } $wgTemp) -eq 0) "writegate expands `$env:VAR before deciding ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'npm test > %TEMP%\build.log' } $wgTemp) -eq 0) "writegate expands %VAR% before deciding ($leaf)"
            # Unresolvable variable -> undecidable target -> fail open (the same honesty as the matcher).
            Check ((Invoke-Writegate $wg @{ command = 'npm test > $env:PELIZZAI_NAO_EXISTE_XYZ/f.log' } $wgTemp) -eq 0) "writegate does not block a target with an unresolvable variable ($leaf)"
            # Non-regression: `>` inside quotes is text, not a redirect.
            Check ((Invoke-Writegate $wg @{ command = 'git commit -m "a > b"' } $wgTemp) -eq 0) "writegate does not mistake quoted text for a redirect ($leaf)"

            # -- Quote-aware SEGMENTATION (issue #74): a `|` inside quotes is text, not a pipe. --
            # The raw split broke `sed -i 's|a|b|' pelizzai/...` mid-expression, elected a wrong
            # target, and blocked the very carve-out the hook's message promises. Matrix from the
            # issue: A must pass, B stays passing, C/D stay blocking, E (real pipe) stays passing.
            Check ((Invoke-Writegate $wg @{ command = "sed -i -e 's|^- phase: exec|- phase: done|' pelizzai/data/state.md" } $wgTemp) -eq 0) "writegate: sed with pipe delimiter targeting pelizzai/ is allowed on a protected branch ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = "sed -i -e 's#^- phase: exec#- phase: done#' pelizzai/data/state.md" } $wgTemp) -eq 0) "writegate: sed with hash delimiter targeting pelizzai/ is allowed on a protected branch ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = "sed -i -e 's|seed|x|' seed.txt" } $wgTemp) -eq 2) "writegate: sed with pipe delimiter targeting product still blocks ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = "sed -i -e 's#seed#x#' seed.txt" } $wgTemp) -eq 2) "writegate: sed with hash delimiter targeting product still blocks ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'grep x seed.txt | tee pelizzai/data/state.md' } $wgTemp) -eq 0) "writegate: a real pipe into tee targeting pelizzai/ stays allowed ($leaf)"
            # Same hole beyond sed: any literal `|` in quotes (grep alternation, awk -F'|').
            Check ((Invoke-Writegate $wg @{ command = "grep 'a|b' seed.txt > pelizzai/data/x" } $wgTemp) -eq 0) "writegate: quoted pipe in grep does not corrupt a pelizzai/ redirect target ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = "grep 'a|b' seed.txt > produto.txt" } $wgTemp) -eq 2) "writegate: quoted pipe in grep does not hide a product redirect ($leaf)"
            # FULL separator x quote matrix (CodeRabbit PR #82 r1+r2): every separator the
            # splitter recognizes (&&, ||, ;, |, LF, CRLF), quoted with BOTH quote forms,
            # must neither corrupt a pelizzai/ target (false positive) nor hide a product
            # redirect (false negative).
            foreach ($wgQuote in @("'", '"')) {
                $wgQuoteName = if ($wgQuote -eq "'") { 'single-quoted' } else { 'double-quoted' }
                foreach ($wgSep in @('&&', '||', ';', '|', "`n", "`r`n")) {
                    $wgSepName = switch ($wgSep) { "`n" { 'newline' } "`r`n" { 'crlf' } default { $wgSep } }
                    Check ((Invoke-Writegate $wg @{ command = "echo ${wgQuote}a${wgSep}b${wgQuote} > pelizzai/data/x" } $wgTemp) -eq 0) "writegate: $wgQuoteName '$wgSepName' does not corrupt a pelizzai/ redirect target ($leaf)"
                    Check ((Invoke-Writegate $wg @{ command = "echo ${wgQuote}a${wgSep}b${wgQuote} > produto.txt" } $wgTemp) -eq 2) "writegate: $wgQuoteName '$wgSepName' does not hide a product redirect ($leaf)"
                }
            }
            # Escapes (CodeRabbit PR #82 r3): \" must not close a double-quoted string, so the
            # quoted ; stays text and the REAL redirect after the closing quote is still seen.
            Check ((Invoke-Writegate $wg @{ command = 'printf "a\";b" > produto.txt' } $wgTemp) -eq 2) "writegate: escaped double quote does not hide a product redirect ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'printf "a\";b" > pelizzai/data/x' } $wgTemp) -eq 0) "writegate: escaped double quote does not corrupt a pelizzai/ redirect target ($leaf)"
            # Single quotes are POSIX-literal: backslash does not escape and the quote closes.
            Check ((Invoke-Writegate $wg @{ command = "grep 'a\' seed.txt > produto.txt" } $wgTemp) -eq 2) "writegate: backslash inside single quotes stays literal, product redirect still seen ($leaf)"
            # Line continuation: backslash-newline joins the physical lines into one segment.
            Check ((Invoke-Writegate $wg @{ command = "npm test \`n > produto.txt" } $wgTemp) -eq 2) "writegate: a line continuation does not hide a product redirect ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = "npm test \`n > pelizzai/data/x" } $wgTemp) -eq 0) "writegate: a line continuation keeps a pelizzai/ target allowed ($leaf)"
            # Windows-path guard: a backslash before an ordinary character is a path separator,
            # never an escape - the quoted-and-redirected path must still resolve as spelled.
            Check ((Invoke-Writegate $wg @{ command = 'echo x > "sub\produto.txt"' } $wgTemp) -eq 2) "writegate: backslash path separators survive escape handling ($leaf)"
            # Escaped space (CodeRabbit PR #82 r4): `> pelizzai\ x` writes the PRODUCT file
            # "pelizzai x" at the root - the target must not be cut at the space and then
            # collapse into the pelizzai/ carve-out.
            Check ((Invoke-Writegate $wg @{ command = 'printf x > pelizzai\ x' } $wgTemp) -eq 2) "writegate: escaped space cannot smuggle product into the pelizzai/ carve-out ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'printf x > pelizzai/data/my\ notes.md' } $wgTemp) -eq 0) "writegate: escaped space inside a real pelizzai/ path stays allowed ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = "printf x > pelizzai\`tx" } $wgTemp) -eq 2) "writegate: escaped tab cannot smuggle product into the pelizzai/ carve-out ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = "printf x > pelizzai/data/my\`tnotes.md" } $wgTemp) -eq 0) "writegate: escaped tab inside a real pelizzai/ path stays allowed ($leaf)"
            # Escaped operators (CodeRabbit PR #82 r5): \> is a literal argument, never a
            # redirect; \; and \| stay literal too - and the tee behind a literal pipe still
            # elects its own target, so the conservative block on product is preserved.
            Check ((Invoke-Writegate $wg @{ command = 'echo \> produto.txt' } $wgTemp) -eq 0) "writegate: escaped > is text, not a redirect ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'printf x \| tee produto.txt' } $wgTemp) -eq 2) "writegate: tee behind a literal pipe still blocks the product target ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'echo a\;b > pelizzai/data/x' } $wgTemp) -eq 0) "writegate: escaped semicolon does not corrupt a pelizzai/ redirect target ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'echo a\;b > produto.txt' } $wgTemp) -eq 2) "writegate: escaped semicolon does not hide a product redirect ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'echo a\&\&b > pelizzai/data/x' } $wgTemp) -eq 0) "writegate: escaped ampersands do not corrupt a pelizzai/ redirect target ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'echo a\&\&b > produto.txt' } $wgTemp) -eq 2) "writegate: escaped ampersands do not hide a product redirect ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'echo \" > pelizzai/data/x' } $wgTemp) -eq 0) "writegate: escaped double quote outside quotes keeps a pelizzai/ redirect allowed ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'echo \" > produto.txt' } $wgTemp) -eq 2) "writegate: escaped double quote outside quotes does not hide a product redirect ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = "echo \' > pelizzai/data/x" } $wgTemp) -eq 0) "writegate: escaped single quote outside quotes keeps a pelizzai/ redirect allowed ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = "echo \' > produto.txt" } $wgTemp) -eq 2) "writegate: escaped single quote outside quotes does not hide a product redirect ($leaf)"
            # Command substitution (CodeRabbit PR #82 r6): bash RUNS $() and backticks even
            # inside double quotes - a redirect hidden there is a real write.
            Check ((Invoke-Writegate $wg @{ command = 'echo "$(printf x > produto.txt)"' } $wgTemp) -eq 2) "writegate: a redirect inside a quoted \$() cannot hide a product write ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'echo "$(printf x > pelizzai/data/x)"' } $wgTemp) -eq 0) "writegate: a redirect inside a quoted \$() targeting pelizzai/ stays allowed ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'echo `printf x > produto.txt`' } $wgTemp) -eq 2) "writegate: a redirect inside backticks still blocks the product target ($leaf)"
            Check ((Invoke-Writegate $wg @{ command = 'echo ''$(printf x > produto.txt)''' } $wgTemp) -eq 0) "writegate: single quotes keep a \$() literal - no substitution, no write ($leaf)"
            # Backslash semantics are per-OS (r6): a path separator on Windows, a literal
            # filename character on POSIX - `pelizzai\x` is metadata there vs. product here.
            if ($env:OS -eq 'Windows_NT' -or $IsWindows) {
                Check ((Invoke-Writegate $wg @{ command = 'printf x > pelizzai\x' } $wgTemp) -eq 0) "writegate: backslash is a path separator on Windows, pelizzai\x is metadata ($leaf)"
            } else {
                Check ((Invoke-Writegate $wg @{ command = 'printf x > pelizzai\x' } $wgTemp) -eq 2) "writegate: backslash is literal on POSIX, pelizzai\x is a product filename ($leaf)"
            }
        }

        # -- Carve-out bypass regression (2026-08-26): `..` AFTER a directory link. --
        # `pelizzai/link/../srcreal/app.ts` collapses LEXICALLY to pelizzai/srcreal/app.ts
        # (metadata, allowed) while the OS resolves `link` first and lands the write on real
        # product at the repo root. The physical walk must classify it as product and block.
        New-Item -ItemType Directory -Path (Join-Path $wgTemp 'srcreal') -Force | Out-Null
        New-Item -ItemType Directory -Path (Join-Path $wgTemp 'pelizzai') -Force | Out-Null
        $wgLink = Join-Path $wgTemp 'pelizzai/link'
        if ($env:OS -eq 'Windows_NT' -or $IsWindows) {
            try { $null = New-Item -ItemType Junction -Path $wgLink -Target (Join-Path $wgTemp 'srcreal') -ErrorAction Stop } catch {
                try { $null = New-Item -ItemType SymbolicLink -Path $wgLink -Target (Join-Path $wgTemp 'srcreal') -ErrorAction Stop } catch {}
            }
        } else {
            # ln -s directly: on one CI platform New-Item reported success without a link on
            # disk, which turned this regression into a false FAIL and aborted the suite.
            & sh -c 'ln -s "$0" "$1"' (Join-Path $wgTemp 'srcreal') $wgLink 2>$null
        }
        # File-symlink twin of the same bypass: pelizzai/alias -> srcreal/app2.ts spells as
        # metadata while the OS writes product. Both legs must resolve it and block.
        Set-Content -LiteralPath (Join-Path $wgTemp 'srcreal/app2.ts') -Value 'x' -Encoding utf8
        $wgAlias = Join-Path $wgTemp 'pelizzai/alias'
        if ($env:OS -eq 'Windows_NT' -or $IsWindows) {
            try { $null = New-Item -ItemType SymbolicLink -Path $wgAlias -Target (Join-Path $wgTemp 'srcreal/app2.ts') -ErrorAction Stop } catch {}
        } else {
            & sh -c 'ln -s "$0" "$1"' (Join-Path $wgTemp 'srcreal/app2.ts') $wgAlias 2>$null
        }

        # VERIFIED existence, never inferred from an exception path. A silent SKIP on CI would
        # let the suite go green without ever proving the bypass is closed - on CI a missing
        # link capability is a FAILURE; the SKIP is for local machines without the privilege.
        $onCI = [bool]$env:CI
        if (Test-Path -LiteralPath $wgLink) {
            foreach ($wg in @($wgMjs, $wgPs1)) {
                $leaf = Split-Path -Leaf $wg
                Check -Condition ((Invoke-Writegate $wg @{ file_path = 'pelizzai/link/../srcreal/app.ts' } $wgTemp) -eq 2) -Name "writegate: '..' after a directory link cannot smuggle product into the metadata carve-out ($leaf)"
            }
        } elseif ($onCI) {
            Check -Condition $false -Name 'writegate: CI must be able to create the directory link for the ..-after-link regression'
        } else {
            Write-Host 'SKIP: this environment cannot create links; the ..-after-link regression runs where it can.'
        }
        if (Test-Path -LiteralPath $wgAlias) {
            foreach ($wg in @($wgMjs, $wgPs1)) {
                $leaf = Split-Path -Leaf $wg
                Check -Condition ((Invoke-Writegate $wg @{ file_path = 'pelizzai/alias' } $wgTemp) -eq 2) -Name "writegate: a file symlink under pelizzai/ pointing at product is classified as product ($leaf)"
            }
        } elseif ($onCI -and -not ($env:OS -eq 'Windows_NT' -or $IsWindows)) {
            # Windows CI may legitimately lack the file-symlink privilege; POSIX never does.
            Check -Condition $false -Name 'writegate: POSIX CI must be able to create the file symlink for the alias regression'
        } else {
            Write-Host 'SKIP: this environment cannot create file symlinks; the alias regression runs where it can.'
        }
        # DANGLING link: Test-Path follows links, so pelizzai/dangling -> ghost.ts (target not
        # on disk) used to look "nonexistent", classify as metadata, and let the write CREATE
        # product through it. The walk must resolve the link itself.
        $wgDangling = Join-Path $wgTemp 'pelizzai/dangling'
        if ($env:OS -eq 'Windows_NT' -or $IsWindows) {
            try { $null = New-Item -ItemType SymbolicLink -Path $wgDangling -Target (Join-Path $wgTemp 'ghost.ts') -ErrorAction Stop } catch {}
        } else {
            & sh -c 'ln -s "$0" "$1"' (Join-Path $wgTemp 'ghost.ts') $wgDangling 2>$null
        }
        $wgDanglingOk = if ($env:OS -eq 'Windows_NT' -or $IsWindows) { [bool](Get-Item -LiteralPath $wgDangling -Force -ErrorAction SilentlyContinue) } else { (& sh -c 'test -L "$0"' $wgDangling 2>$null); $LASTEXITCODE -eq 0 }
        if ($wgDanglingOk) {
            foreach ($wg in @($wgMjs, $wgPs1)) {
                $leaf = Split-Path -Leaf $wg
                Check -Condition ((Invoke-Writegate $wg @{ file_path = 'pelizzai/dangling' } $wgTemp) -eq 2) -Name "writegate: a dangling link under pelizzai/ aiming at product still classifies as product ($leaf)"
            }
        } elseif ($onCI -and -not ($env:OS -eq 'Windows_NT' -or $IsWindows)) {
            Check -Condition $false -Name 'writegate: POSIX CI must be able to create the dangling symlink for the regression'
        } else {
            Write-Host 'SKIP: this environment cannot create dangling links; the regression runs where it can.'
        }

        # Remove the reparse points/links ONLY - a recursive delete through a link follows it.
        foreach ($lnk in @($wgLink, $wgAlias, $wgDangling)) {
            if (Test-Path -LiteralPath $lnk) {
                if ($env:OS -eq 'Windows_NT' -or $IsWindows) { Remove-Item -LiteralPath $lnk -Force -ErrorAction SilentlyContinue }
                else { & sh -c 'rm -- "$0"' $lnk 2>$null }
            }
        }
        Remove-Item -LiteralPath (Join-Path $wgTemp 'pelizzai') -Recurse -Force -ErrorAction SilentlyContinue

        git -C $wgTemp checkout -q -b feat/x  # task branch (not protected)

        # -- Rule B, missing-state.md matrix (2026-08-26 hardening) --
        # No harness footprint at all: still fail-open (an off-label install - e.g. the hook
        # registered in global settings - must never lock an unrelated repo out).
        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            Check ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 0) "writegate: no state.md and no harness footprint fails open ($leaf)"
        }
        # A regular FILE named `pelizzai` is NOT a footprint - an unrelated repo carrying one
        # must keep the fail-open, or Rule B would hard-block a project that never opted in.
        Set-Content -LiteralPath (Join-Path $wgTemp 'pelizzai') -Value 'not a harness' -Encoding utf8
        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            Check -Condition ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 0) -Name "writegate: a regular file named pelizzai is not a harness footprint ($leaf)"
        }
        Remove-Item -LiteralPath (Join-Path $wgTemp 'pelizzai') -Force

        # A harness footprint (here: the pelizzai/ dir) with NO state.md means the kickoff gate
        # never ran - the product write BLOCKS instead of warning. This is the gap the trigger
        # tests exposed: an agent skipped the compact confirm and edited product right through
        # the old fail-open, because the fixture consumer had the harness but no state.md yet.
        New-Item -ItemType Directory -Path (Join-Path $wgTemp 'pelizzai') -Force | Out-Null
        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            Check ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 2) "writegate blocks product when the harness is present and state.md is missing ($leaf)"
            # Ratifying the gate is the way out: writing state.md itself stays allowed.
            Check ((Invoke-Writegate $wg @{ file_path = 'pelizzai/data/state.md' } $wgTemp) -eq 0) "writegate: recording the kickoff stays allowed with state.md missing ($leaf)"
        }

        New-Item -ItemType Directory -Path (Join-Path $wgTemp 'pelizzai/data') -Force | Out-Null
        Set-Content -LiteralPath (Join-Path $wgTemp 'pelizzai/data/state.md') -Value "- kickoff: <pending>`n" -Encoding utf8
        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            # Rule B (consumer): product without a ratified kickoff blocks (exit 2).
            Check ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 2) "writegate blocks product without a ratified kickoff ($leaf)"
            # A setup artifact under pelizzai/ is always allowed (exit 0).
            Check ((Invoke-Writegate $wg @{ file_path = 'pelizzai/data/state.md' } $wgTemp) -eq 0) "writegate allows a setup artifact under pelizzai/ ($leaf)"
        }

        Set-Content -LiteralPath (Join-Path $wgTemp 'pelizzai/data/state.md') -Value "- kickoff: ratified 2026-07-12`n" -Encoding utf8
        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            # With a ratified kickoff, product is allowed (exit 0).
            Check ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 0) "writegate allows product after a ratified kickoff ($leaf)"
        }

        # Legacy pt-BR marker: consumer states written before the English translation still say
        # `kickoff: ratificado`. The hook keys on `rati(?:fied|ficado)` so an installed consumer
        # is not blocked by a state it wrote under the old canon. This fails the day the
        # compatibility alternation is dropped from either leg of the hook.
        Set-Content -LiteralPath (Join-Path $wgTemp 'pelizzai/data/state.md') -Value "- kickoff: ratificado 2026-07-12`n" -Encoding utf8
        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            Check ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 0) "writegate accepts the legacy pt-BR marker kickoff: ratificado ($leaf)"
        }

        # INVERTED fixture (2026-07-21 restoration): a legacy state that still carries the four
        # approval fields at `pending` no longer blocks - the kickoff alone is what allows it.
        # It fails if per-field enforcement returns to the hook.
        Set-Content -LiteralPath (Join-Path $wgTemp 'pelizzai/data/state.md') -Value @"
- kickoff: ratified 2026-07-12
- discovery: pending
- spec-approval: pending
- domain-skills-decision: pending
- plan-approval: pending
"@ -Encoding utf8
        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            Check ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 0) "writegate ignores greenfield approval fields in the state ($leaf)"
        }

        # A consumer installed via -ExportConsumer has manifest+sync+core skills: that is NOT
        # source mode (regression of manual-copy distribution) - Rule B still holds.
        New-Item -ItemType Directory -Path (Join-Path $wgTemp '.claude/skills/pelizzai-core') -Force | Out-Null
        New-Item -ItemType Directory -Path (Join-Path $wgTemp 'scripts') -Force | Out-Null
        Set-Content -LiteralPath (Join-Path $wgTemp '.claude/skills/pelizzai-core/SKILL.md') -Value 'x' -Encoding utf8
        Set-Content -LiteralPath (Join-Path $wgTemp 'scripts/pelizzai-core-skills.txt') -Value 'x' -Encoding utf8
        Set-Content -LiteralPath (Join-Path $wgTemp 'scripts/sync-harness.ps1') -Value 'x' -Encoding utf8
        Set-Content -LiteralPath (Join-Path $wgTemp 'pelizzai/data/state.md') -Value "- kickoff: <pending>`n" -Encoding utf8
        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            Check ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 2) "writegate: manifest+sync in a consumer do NOT make it source mode ($leaf)"
        }

        # Source mode (dedicated sentinel scripts/pelizzai-source-repo.txt): Rule B is skipped.
        Set-Content -LiteralPath (Join-Path $wgTemp 'scripts/pelizzai-source-repo.txt') -Value 'x' -Encoding utf8
        foreach ($wg in @($wgMjs, $wgPs1)) {
            $leaf = Split-Path -Leaf $wg
            Check ((Invoke-Writegate $wg @{ file_path = 'src/app.ts' } $wgTemp) -eq 0) "writegate in source mode (sentinel) skips Rule B ($leaf)"
        }
    } finally {
        if (Test-Path -LiteralPath $wgTemp) { Remove-Item -LiteralPath $wgTemp -Recurse -Force }
        if (Test-Path -LiteralPath $wgOutside) { Remove-Item -LiteralPath $wgOutside -Force }
    }

    # -- Guardrails: they only classify strings; no Git command is executed. --
    $hooks = @(
        (Join-Path $root '.claude/hooks/pelizzai-guardrails.mjs'),
        (Join-Path $root '.claude/hooks/pelizzai-guardrails.ps1')
    )
    $safe = @('git status', 'Git push --force-with-lease origin topic', 'git restore --staged .', 'git restore -S file.txt', 'git branch -d merged', 'git branch -m old new')
    # Outside the hook's NARROW scope - these pass ON PURPOSE. The hook targets the handful of
    # commands that erase work irrecoverably; a broad rule blocks legitimate work and teaches the
    # agent to route around the safety net. These fixtures exist so the narrowing stays deliberate
    # and visible: if anyone widens the matcher again, they break and the decision goes back to the user.
    $safeByDesign = @(
        'git push origin +HEAD:main', 'git push origin +main', 'git push origin --delete topic',
        'git push origin :topic', 'git checkout -- file.txt', 'git branch -M main',
        'git restore file.txt', 'git restore -SW file.txt',
        'git commit -m "fix: restore layout"', 'git add src/restore.ts', 'git log --grep=restore'
    )
    # Guards against false positives in the checkout/branch rules: creating is not destroying.
    $safeByDesign += @(
        'git checkout -b feature/new', 'git checkout feature/foo', 'git checkout main',
        'git branch --delete merged', 'git branch --list'
    )
    $blocked = @(
        'git push -f origin topic', 'Git reset --hard', 'git switch -C topic',
        'git clean -fd', 'git restore .', 'git checkout .', 'git checkout -- .',
        'git branch -D topic', 'git worktree remove --force ../topic'
    )
    # Ratified by the user on 2026-07-21: these three spellings are NOT "narrow scope", they are the
    # SAME destruction already blocked, written another way - allowing them would leave a trivial
    # bypass in the hook. `checkout -f` == `checkout .`; `checkout -B` == `switch -C`; `branch --delete --force`
    # == `branch -D`. The other commands above stay allowed, as in the pre-2026-07-11 state.
    $blocked += @(
        'git checkout -f topic', 'git checkout --force', 'git checkout -B topic main',
        'git branch --delete --force topic', 'git branch --force --delete topic',
        'git branch --delete -f topic'
    )
    # Git global options (-C <path>, -c <key=value>, --git-dir ..., --no-pager) are git's own, never the subcommand's flags: the
    # flags a rule reads are the ones AFTER the subcommand. kills: a flag search over the whole segment, which read the -C of
    # `git -C ../other switch -c new` as `switch -C`. A destructive subcommand behind any of them still blocks, and whatever
    # cannot be read for certain (an unknown option, a variable, an alias defined by -c) is left as it was.
    $globalsAllowed = @('git -C ../other switch -c new', 'git -C ../other status', 'git -c core.quotepath=off switch -c new',
        'git --no-pager -C ../other switch -c new', 'git --git-dir=.git --work-tree=. switch -c new', 'git -C reset status')
    $globalsBlocked = @('git -C ../other switch -C existing', 'git -C ../other reset --hard', 'git -C ../other push --force origin main',
        'git -c x=y clean -fd', 'git -C status reset --hard', 'git --git-dir=.git --work-tree=. reset --hard',
        'git -C "dir with space" push --force origin main', 'git -c core.x=1 -C .. push -f', 'git --no-pager branch -D topic',
        'git -C ../x --some-future-option switch -C x', 'git -C $d switch -C x', 'git -c alias.nuke=reset nuke --hard', 'git switch git -C x HEAD')
    # Decision 20: in POSIX mode and in script text a global option's value is dropped only when it is a simple word (no quote at all),
    # because the text can be parsed AGAIN (eval, watch, ssh, wsl, parallel, cmd). kills: a quoted value read with quote semantics by such
    # a prefix: ". reset --hard" is the path of -C for the first reading and the real subcommand for the second. A quoted value stays
    # a documented fail-closed false positive there; in PowerShell mode the main command is lexed, so it is one argument and stays allowed.
    $globalsPosixBlocked = @('git -C "dir with space" switch -c new', 'eval git -C ". reset --hard" HEAD', 'eval git --namespace "x clean -fd -e" .',
        'watch git -C ". reset --hard" HEAD', 'ssh host git -C ". reset --hard" HEAD', "wsl git -C '. reset --hard' HEAD")
    $globalsPsAllowed = @('git -C "dir with space" switch -c new')
    $globalsPsBlocked = @('cmd /c "git --namespace ''x clean -fd -e'' ."', 'bash -c "eval git -C ''. reset --hard'' HEAD"',
        'Start-Process cmd -ArgumentList "/c git --namespace ''x clean -fd -e'' ."')
    foreach ($hook in $hooks) {
        $label = Split-Path -Leaf $hook
        foreach ($command in ($safe + $safeByDesign)) {
            $exit = Invoke-Guardrail $hook $command
            Check ($exit -eq 0) "$label allows: $command" "exit $exit"
        }
        foreach ($command in $blocked) {
            $exit = Invoke-Guardrail $hook $command
            Check ($exit -eq 2) "$label blocks: $command" "exit $exit"
        }
        # The same lists with tool_name "PowerShell": the lexer reads quotes, backticks and here-strings
        # and the SAME rules then decide - every one of these decides as in POSIX mode (none of the
        # lists above relies on quoted text that PowerShell reads differently).
        foreach ($command in ($safe + $safeByDesign)) {
            $exit = Invoke-Guardrail $hook $command 'PowerShell'
            Check ($exit -eq 0) "$label (PowerShell mode) allows: $command" "exit $exit"
        }
        foreach ($command in $blocked) {
            $exit = Invoke-Guardrail $hook $command 'PowerShell'
            Check ($exit -eq 2) "$label (PowerShell mode) blocks: $command" "exit $exit"
        }
        # The same two lists in both modes: the global options are dropped from the text split and from the lexed statement alike.
        foreach ($mode in @('', 'PowerShell')) {
            $modeLabel = if ($mode) { "$label (PowerShell mode)" } else { $label }
            foreach ($command in $globalsAllowed) {
                $exit = Invoke-Guardrail $hook $command $mode
                Check ($exit -eq 0) "$modeLabel allows (git global options): $command" "exit $exit"
            }
            foreach ($command in $globalsBlocked) {
                $exit = Invoke-Guardrail $hook $command $mode
                Check ($exit -eq 2) "$modeLabel blocks (git global options): $command" "exit $exit"
            }
        }
        foreach ($command in $globalsPosixBlocked) {
            $exit = Invoke-Guardrail $hook $command
            Check ($exit -eq 2) "$label blocks (git global options, decision 20): $command" "exit $exit"
        }
        foreach ($command in $globalsPsAllowed) {
            $exit = Invoke-Guardrail $hook $command 'PowerShell'
            Check ($exit -eq 0) "$label (PowerShell mode) allows (git global options, lexed value): $command" "exit $exit"
        }
        foreach ($command in $globalsPsBlocked) {
            $exit = Invoke-Guardrail $hook $command 'PowerShell'
            Check ($exit -eq 2) "$label (PowerShell mode) blocks (git global options, script text, decision 20): $command" "exit $exit"
        }
    }

    # PowerShell mode proper. Backtick continuation, quoted flags and smart quotes defeat a text split;
    # a quoted argument WITH whitespace is one value (never a flag or a subcommand).
    $lq = [string][char]0x2018; $rq = [string][char]0x2019; $ldq = [string][char]0x201C; $rdq = [string][char]0x201D
    $nl = [string][char]10; $bt = [string][char]0x60
    $psBlocked = @(
        # kills: the naive text split - the newline after a backtick is a continuation, not a statement break
        "git push $bt${nl}--force origin main", "git push $bt$([char]13)${nl}--force origin main",
        # kills: the naive text read - a quoted flag keeps its quote and escapes (^|\s)--hard
        "git reset '--hard'", 'git push "--force" origin main', "git clean '-fd'", 'git checkout "."', "git branch '-D' topic",
        # kills: reading smart quotes as plain text (and the OEM-decoded stdin of the .ps1 leg)
        "git reset ${lq}--hard${rq}", "git push ${ldq}--force${rdq} origin main",
        "git reset --ha${bt}rd", "git reset --har${bt}d", "git reset --ha'rd'", 'git reset --ha""rd',
        "& 'git' reset --hard", "g${bt}it reset --hard", 'git status; git reset "--hard"', 'if ($true) { git reset ''--hard'' }',
        # Interpreters that run an argument as a script: the SAME rules run over its de-quoted text, with the
        # text split (block on doubt). kills: reading the quoted script as one inert value.
        'pwsh -Command "git reset --hard"', "powershell -c 'git push --force origin main'", 'cmd /c "git clean -fd"', "bash -c 'git reset --hard'",
        'Invoke-Expression "git reset --hard"', "iex 'git checkout .'", 'pwsh -NoProfile -com "git reset --hard"', 'cmd /k "git clean -fd"', "bash -lc 'git reset --hard'",
        # kills: a command word whose blanks were made inert before the edge blanks were trimmed (Windows drops them and runs it)
        '& "git " reset --hard', '& " git" reset --hard', '& "pwsh " -c "git reset --hard"', '& "cmd " /c "git reset --hard"',
        # kills: an iex that reads only its own arguments (a pipe feeds it, a parenthesis holds the string), and a pwsh/powershell
        # script switch outside the -Command list (pwsh -cwa/-CommandWithArgs; the first positional of powershell 5.1 is -Command)
        '"git reset --hard" | iex', '"git reset --hard" | Invoke-Expression', 'iex("git reset --hard")', 'iex ("git reset --hard")', 'echo "git reset --hard" | bash',
        'pwsh -cwa "git reset --hard"', 'pwsh -CommandWithArgs "git reset --hard"', 'powershell "git reset --hard"', 'powershell -NoProfile "git reset --hard"',
        # Decision 16: the git executors, Start-Process, the sibling shells, wsl, cmd /r and `-c --` (the same rules over the text)
        'git submodule foreach "git reset --hard"', 'git rebase -x "git reset --hard" main', 'git rebase --exec "git push --force" main', 'git rebase --exec="git reset --hard" main',
        'git bisect run git clean -fd', 'git -c alias.x="!git reset --hard" x', 'git -c alias.nuke="reset --hard" nuke', 'git config alias.nuke "!git clean -fd"',
        'git config --global alias.nuke "reset --hard"', 'Start-Process git -ArgumentList "reset --hard"', 'saps git -ArgumentList "reset","--hard"', 'Start-Process git "reset --hard"',
        'zsh -c "git reset --hard"', "dash -c 'git clean -fd'", "ksh -c 'git reset --hard'", 'wsl bash -c "git reset --hard"', 'wsl --exec git reset --hard',
        'cmd /r "git clean -fd"', 'bash -c -- "git reset --hard"', "sh -c -- 'git push -f origin main'",
        # Round 2. kills: Start-Process arguments read in order of appearance (named parameters take any order: the program is
        # -FilePath, or the first positional that is no parameter value) ...
        'Start-Process -ArgumentList "reset --hard" -FilePath git', 'Start-Process -ArgumentList "reset --hard" git', 'Start-Process -Args "reset --hard" -FilePath git',
        'Start-Process -ArgumentList "push --force origin main" -FilePath "C:\Program Files\Git\cmd\git.exe"', 'Start-Process -ArgumentList "reset", "--hard" -FilePath git',
        # ... and an interpreter inside the { } of a pipeline element that reads only its own statement (the scriptblock inherits what is piped in)
        '"git reset --hard" | ForEach-Object { iex $_ }', '"git reset --hard" | % { Invoke-Expression $_ }', '"git reset --hard" | ForEach-Object -Process { iex $_ }',
        '"git reset --hard" | ForEach-Object { bash -c $_ }', '"git reset --hard" | % { if ($true) { iex $_ } }',
        # Round 3. kills: a Start-Process switch missing from the list (it swallows the next word and the program is lost): Verbose
        # (prefix verbo..), Debug (any prefix), and the exact aliases vb, db, nnw, lup, cf, wi
        'Start-Process -Debug -ArgumentList "reset --hard" git', 'Start-Process -d -ArgumentList "reset --hard" git', 'Start-Process -Verbo -ArgumentList "reset --hard" git',
        'Start-Process -vb -ArgumentList "reset --hard" git', 'Start-Process -db -ArgumentList "reset --hard" git', 'Start-Process -nnw -ArgumentList "reset --hard" git',
        'Start-Process -Lup -ArgumentList "reset --hard" git', 'Start-Process -cf -ArgumentList "reset --hard" git', 'Start-Process -wi -ArgumentList "reset --hard" git',
        # Round 4 (decision 18). kills: a list of the known Start-Process switches (prefixes of ALIASES are switches too: -nn, -lu; -wa is
        # the exact alias of the value parameter WarningAction; a future switch fails the same way). Start-Process is read WITHOUT a list:
        # every word that is no parameter name and no part of -ArgumentList is a candidate program.
        'Start-Process -nn -ArgumentList "reset --hard" git', 'Start-Process -lu -ArgumentList "reset --hard" git', 'Start-Process -wa SilentlyContinue -ArgumentList "reset --hard" git',
        'Start-Process -FutureSwitch -ArgumentList "reset --hard" git', 'Start-Process -FutureSwitch -ArgumentList "clean -fd" -AnotherOne -FilePath git', 'Start-Process "reset --hard" -FilePath git',
        # Round 5. kills: ONE grouped text polluted by the value of another parameter: the restore rule's exception (--staged, -S) has no left
        # anchor, so --staged, x--staged.txt or git--staged as a value turned a destructive restore . into a non-match. The canonical script
        # "git <ArgumentList>" (and "<interpreter> <ArgumentList>") has no other word in it.
        'Start-Process git -ArgumentList "restore ." -RedirectStandardOutput:--staged -NoNewWindow -Wait', 'Start-Process git -ArgumentList "restore ." -RedirectStandardOutput x--staged.txt -NoNewWindow -Wait',
        'Start-Process git -ArgumentList "restore ." -RedirectStandardOutput:git--staged', 'Start-Process bash -ArgumentList "-c","git restore ." -RedirectStandardOutput:--staged',
        'Start-Process cmd -ArgumentList "/c git restore ." -RedirectStandardOutput:--staged'
    )
    $psSafe = @('git commit -m "docs: git reset --hard"', 'git log --grep "reset --hard"', 'git reset "--hard x"', 'Write-Output "git reset --hard"', 'git status # git reset --hard',
        'pwsh -Command "git status"', "bash -c 'echo hi'", 'cmd /c echo hi', 'pwsh -NoProfile -File build.ps1',
        # pwsh 7 reads its first positional as a script FILE, and -File on powershell 5.1 does the same
        'pwsh -NoProfile "git reset --hard"', 'powershell -NoProfile -File build.ps1 "git reset --hard"',
        # controls for the git executors, Start-Process and the shells (a message that only mentions them stays allowed)
        'git submodule foreach "git status"', 'git config alias.st status', 'git -c alias.st="status -sb" st', 'git rebase -i main', 'git commit -m "rebase -x ''git reset --hard''"',
        'Start-Process notepad -ArgumentList "a.txt"', 'zsh -c "echo hi"', 'wsl ls -la', 'bash -c -- "echo hi"',
        'Start-Process -FilePath code -ArgumentList "--wait","README.md"', 'Start-Process git -ArgumentList "status" -NoNewWindow -Wait', 'Start-Process -ArgumentList "status" -Wait git',
        'Get-ChildItem | ForEach-Object { $_.Name }', '"a","b" | % { Write-Output $_ }', 'Get-Content a.txt | % { iex $_ }',
        'Start-Process -Verbose notepad a.txt', 'Start-Process -Verb RunAs pwsh', 'Start-Process -Wait -FilePath msiexec -ArgumentList "/i","x.msi"',
        'start https://example.com', 'Start-Process -FutureSwitch notepad -ArgumentList "reset --hard"',
        'Start-Process git -ArgumentList "restore --staged ." -NoNewWindow', 'Start-Process git -ArgumentList "restore --staged ." -RedirectStandardOutput x.txt')
    # Known gaps, accepted - this list is the $safeByDesign of PowerShell mode (same idea as above: the fixtures keep
    # the narrowing deliberate and visible). Each row names why the guard cannot see it:
    #   command or flag held in a variable, and splatting: resolved at run time;
    #   one-level quoting: a quote nested inside the interpreter's own quotes is not removed again, so it stays next to the flag;
    #   ssh, node -e, python -c: programs that run text the guard has no reading for;
    #   a text held in a variable piped into iex, and git --config-env=alias.<x>=<ENV>: the value is in a variable or an
    #   environment variable, not in the command (the same family as the variable gap);
    #   a method-form ForEach, a foreach statement and a Start-Process argument list built from $_: the script arrives through a variable;
    #   one-level quoting inside a Start-Process -ArgumentList string: the canonical interpreter text is raw, so the
    #   interpreter's positional word ($0) stays beside the script (decision of 2026-12-04, fix-round limit).
    # Flip a row to blocked only if a rule for it is ratified.
    $psGaps = @('$g="git"; & $g reset --hard', '$f = "--hard"; git reset $f', '$a = @("reset", "--hard"); git @a',
        'pwsh -c "git reset ''--hard''"', 'iex "git reset `"--hard`""', 'bash -c "git reset \"--hard\""',
        'ssh host "git reset --hard"', 'node -e "require(''child_process'').execSync(''git reset --hard'')"', 'python -c "import os; os.system(''git reset --hard'')"',
        '$c = "git reset --hard"; $c | iex', 'git --config-env=alias.nuke=NUKE_CMD nuke',
        '("git reset --hard").ForEach({ iex $_ })', 'foreach ($x in "git reset --hard") { iex $x }', '"git reset --hard" | % { Start-Process pwsh -ArgumentList "-c", $_ }',
        'Start-Process -FilePath bash -ArgumentList "-c ''git restore . '' --staged" -NoNewWindow -Wait')
    # A DOCUMENTED FALSE POSITIVE of the pipe extension (fail-closed by design; do NOT narrow it): the text piped into an
    # interpreter is read raw, so a pipeline that only MENTIONS a dangerous command is blocked when it feeds one.
    # Decision 18 adds one: Start-Process is read without a switch list, so a word that is literally git and is not the program
    # (the value of another parameter) still pairs with a destructive -ArgumentList.
    $psFalsePositives = @('git log --grep "reset --hard" | bash -c "wc -l"', 'Write-Output "git reset --hard" | pwsh -File x.ps1',
        'Start-Process notepad -WorkingDirectory git -ArgumentList "reset --hard"',
        # the value of another parameter can satisfy a rule's target (. for restore): the text in order of appearance reads it
        'Start-Process git -ArgumentList "restore file.txt" -WorkingDirectory .')
    foreach ($hook in $hooks) {
        $label = Split-Path -Leaf $hook
        foreach ($command in $psBlocked) {
            $exit = Invoke-Guardrail $hook $command 'PowerShell'
            Check ($exit -eq 2) "$label (PowerShell mode) blocks: $command" "exit $exit"
        }
        foreach ($command in $psFalsePositives) {
            $exit = Invoke-Guardrail $hook $command 'PowerShell'
            Check ($exit -eq 2) "$label (PowerShell mode) blocks (documented false positive of the pipe extension): $command" "exit $exit"
        }
        foreach ($command in ($psSafe + $psGaps)) {
            $exit = Invoke-Guardrail $hook $command 'PowerShell'
            Check ($exit -eq 0) "$label (PowerShell mode) allows: $command" "exit $exit"
        }
        # The same payloads WITHOUT tool_name keep the text split: a quoted flag and a backtick continuation pass.
        foreach ($command in @("git reset '--hard'", "git push $bt${nl}--force origin main")) {
            $exit = Invoke-Guardrail $hook $command
            Check ($exit -eq 0) "$label (POSIX mode) keeps the text split: $command" "exit $exit"
        }
        # A payload that starts with a BOM is not JSON to the .mjs leg (JSON.parse fails, fail-open); the .ps1 leg
        # must not strip the BOM and decide differently.
        $bomPayload = ([string][char]0xFEFF) + (@{ tool_name = 'PowerShell'; tool_input = @{ command = 'git reset --hard' } } | ConvertTo-Json -Compress)
        $exit = Invoke-Hook $hook $bomPayload
        Check ($exit -eq 0) "$label (BOM-prefixed payload) decides as the .mjs leg: fail-open" "exit $exit"
    }

    # Parity is more than exit codes: the agent READS the denial, so the two legs must say the
    # same thing. Compare the full stderr of one blocked command, normalized only for EOL.
    function Get-GuardrailStderr([string]$Hook, [string]$Command, [string]$ToolName = '') {
        $body = @{ tool_input = @{ command = $Command } }
        if ($ToolName) { $body['tool_name'] = $ToolName }
        $payload = $body | ConvertTo-Json -Compress
        $errFile = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-stderr-{0}.txt" -f [guid]::NewGuid().ToString('N'))
        try {
            if ($Hook.EndsWith('.mjs')) { $null = $payload | & node $Hook 2>$errFile }
            else { $null = $payload | & pwsh -NoProfile -File $Hook 2>$errFile }
            return ((Get-Content -LiteralPath $errFile -Raw -ErrorAction SilentlyContinue) ?? '') -replace "`r`n", "`n"
        } finally {
            Remove-Item -LiteralPath $errFile -Force -ErrorAction SilentlyContinue
        }
    }
    $mjsDenial = Get-GuardrailStderr $hooks[0] 'git reset --hard'
    $ps1Denial = Get-GuardrailStderr $hooks[1] 'git reset --hard'
    Check -Condition ($mjsDenial -ne '' -and $mjsDenial -eq $ps1Denial) -Name 'guardrails: both legs emit an identical denial message' -Detail "mjs=$(($mjsDenial -split "`n")[0])"
    # The same in PowerShell mode: full stderr of one block, compared between the legs.
    $mjsPsDenial = Get-GuardrailStderr $hooks[0] "git reset '--hard'" 'PowerShell'
    $ps1PsDenial = Get-GuardrailStderr $hooks[1] "git reset '--hard'" 'PowerShell'
    Check -Condition ($mjsPsDenial -ne '' -and $mjsPsDenial -eq $ps1PsDenial) -Name 'guardrails: both legs emit an identical denial message in PowerShell mode' -Detail "mjs=$(($mjsPsDenial -split "`n")[0]) ps1=$(($ps1PsDenial -split "`n")[0])"

    # -- The task cursor (pelizzai/data/state.md) is local per dev: no closure step may stage or commit it. --
    # (a) static: no Git command line in the skills or the README names the cursor path.
    $cursorGitLines = [System.Collections.Generic.List[string]]::new()
    $cursorDocs = @(Get-ChildItem -LiteralPath (Join-Path $root '.claude/skills') -Recurse -File -Filter '*.md') +
        @(Get-Item -LiteralPath (Join-Path $root 'README.md'))
    foreach ($cursorDoc in $cursorDocs) {
        $cursorLineNo = 0
        foreach ($cursorLine in (Get-Content -LiteralPath $cursorDoc.FullName -Encoding utf8)) {
            $cursorLineNo++
            if ($cursorLine -cmatch 'git\s.*pelizzai/data/state\.md') {
                $cursorGitLines.Add("$($cursorDoc.Name):$cursorLineNo")
            }
        }
    }
    Check ($cursorGitLines.Count -eq 0) 'no skill or README Git command line names the local cursor state.md' ($cursorGitLines -join ', ')

    # (a2) static: the closure and destination guards of pelizzai-finish (section 2b in
    # references/consumer-closure.md, from "## §2b" to "## §5"; section 3 in SKILL.md, from
    # "## 3. Execute the destination" to "## 4."), fenced blocks only, may not name the cursor in a
    # `#` comment either - a guard written in prose counts as a guard. Fences are tracked line by line.
    function Get-CursorGuardComments([string]$FinishText, [string]$SectionPattern) {
        $section = [regex]::Match(($FinishText -replace "`r`n", "`n"), $SectionPattern)
        if (-not $section.Success) { return $null }
        $hits = [System.Collections.Generic.List[string]]::new()
        $inFence = $false
        foreach ($sectionLine in ($section.Value -split "`n")) {
            if ($sectionLine -match '^\s*```') { $inFence = -not $inFence; continue }
            if ($inFence -and $sectionLine -match '^\s*#' -and $sectionLine -cmatch 'state\.md') { $hits.Add($sectionLine.Trim()) }
        }
        return , $hits
    }
    $guardComments2b = Get-CursorGuardComments (Text '.claude/skills/pelizzai-finish/references/consumer-closure.md') '(?s)## §2b .*?(?=\n## §5 )'
    $guardComments3 = Get-CursorGuardComments (Text '.claude/skills/pelizzai-finish/SKILL.md') '(?s)## 3\. Execute the destination.*?(?=\n## 4\.)'
    $guardMissing = @(if ($null -eq $guardComments2b) { 'section 2b not found' }; if ($null -eq $guardComments3) { 'section 3 not found' })
    $guardHits = @($guardComments2b) + @($guardComments3) | Where-Object { $_ }
    Check ($guardMissing.Count -eq 0 -and $guardHits.Count -eq 0) 'finish closure guards (2b-3) do not name the cursor in a comment' (@($guardMissing) + @($guardHits) -join ' | ')

    # (b) executed: the real ignore block (pelizzai-onboard) plus the real `git add --` line of the
    # closure (pelizzai-finish references/consumer-closure.md 2b), run in a temporary repository
    # holding a cursor and a history file.
    $curTemp = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-cursor-{0}-{1}" -f $PID, [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $curTemp | Out-Null
    try {
        $onboardText = (Text '.claude/skills/pelizzai-onboard/SKILL.md') -replace "`r`n", "`n"
        $ignoreMatch = [regex]::Match($onboardText, '(?s)Mandatory content of `pelizzai/\.gitignore`:\s*```gitignore\n(.*?)```')
        $finishText = (Text '.claude/skills/pelizzai-finish/references/consumer-closure.md') -replace "`r`n", "`n"
        $sealMatch = [regex]::Match($finishText, '(?s)## §2b .*?(?=\n## §5 )')
        $addLine = $null
        if ($sealMatch.Success) {
            $addLine = @($sealMatch.Value -split "`n" | Where-Object { $_ -match '^git add -- ' }) | Select-Object -First 1
        }
        Check ($ignoreMatch.Success -and [bool]$addLine) 'cursor closure: the ignore block and the closure git add line are both extractable from the skills'
        if ($ignoreMatch.Success -and $addLine) {
            git -C $curTemp init -q
            git -C $curTemp config user.email 'contract@pelizzai.local'
            git -C $curTemp config user.name 'PelizzAI Contract'
            New-Item -ItemType Directory -Path (Join-Path $curTemp 'pelizzai/data/history') -Force | Out-Null
            Set-Content -LiteralPath (Join-Path $curTemp 'pelizzai/.gitignore') -Value $ignoreMatch.Groups[1].Value -Encoding utf8
            Set-Content -LiteralPath (Join-Path $curTemp 'seed.txt') -Value 'base' -Encoding utf8
            git -C $curTemp add seed.txt pelizzai/.gitignore
            git -C $curTemp commit -q -m 'test: base'
            Set-Content -LiteralPath (Join-Path $curTemp 'pelizzai/data/state.md') -Value '- phase: delivered' -Encoding utf8
            $historyRel = 'pelizzai/data/history/2026-12-04-cursor-fixture.md'
            Set-Content -LiteralPath (Join-Path $curTemp $historyRel) -Value 'migrated block' -Encoding utf8

            $addArgs = @((($addLine -replace '<file>', '2026-12-04-cursor-fixture.md').Trim()) -split '\s+' | Select-Object -Skip 1)
            $null = git -C $curTemp @addArgs 2>&1
            $addExit = $LASTEXITCODE
            $stagedNames = @(git -C $curTemp diff --cached --name-only)
            Check ($addExit -eq 0 -and $stagedNames.Count -eq 1 -and $stagedNames[0] -eq $historyRel) `
                'cursor closure: the 2b git add exits 0 and stages only the history file' "exit=$addExit staged=$($stagedNames -join ',')"
            $null = git -C $curTemp commit -q -m 'chore: seal task as delivered' 2>&1
            $commitExit = $LASTEXITCODE
            $closureDirt = @(git -C $curTemp status --porcelain --untracked-files=all)
            Check ($commitExit -eq 0 -and $closureDirt.Count -eq 0) `
                'cursor closure: the commit lands and leaves the working tree clean' "commit=$commitExit dirt=$($closureDirt -join ',')"

            # (c) negative control: the ignore really blocks the cursor, so (b) proves something.
            $null = git -C $curTemp add -- pelizzai/data/state.md 2>&1
            Check ($LASTEXITCODE -ne 0) 'cursor closure: staging the ignored cursor explicitly is refused (negative control)'
        }
    } finally {
        if ((Test-Path -LiteralPath $curTemp) -and (Split-Path -Leaf $curTemp) -like 'pelizzai-cursor-*') {
            Remove-Item -LiteralPath $curTemp -Recurse -Force
        }
    }

    # -- Real consumer export: Cursor adapter included; sentinel and contract suite excluded. --
    $exportTemp = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-export-test-" + [guid]::NewGuid().ToString('N'))
    try {
        # Pre-populated target: a sentinel and a suite left behind by an old manual copy
        # must be REMOVED by the export, not merely left uncopied.
        New-Item -ItemType Directory -Path (Join-Path $exportTemp 'scripts') -Force | Out-Null
        'stale' | Set-Content -LiteralPath (Join-Path $exportTemp 'scripts/pelizzai-source-repo.txt') -Encoding utf8
        'stale' | Set-Content -LiteralPath (Join-Path $exportTemp 'scripts/test-harness-contracts.ps1') -Encoding utf8
        Run-Native { node scripts/sync-harness.mjs --export-consumer $exportTemp } 'real consumer export completes without error'
        Check (Test-Path (Join-Path $exportTemp '.cursor/rules/pelizzai.mdc')) 'export carries the Cursor adapter to the consumer'
        Check (-not (Test-Path (Join-Path $exportTemp 'scripts/pelizzai-source-repo.txt'))) 'export removes a pre-existing source-mode sentinel from the target'
        Check ((Get-Content -LiteralPath (Join-Path $exportTemp 'scripts/test-harness-contracts.ps1') -Raw).Trim() -eq 'stale') 'export preserves an unowned local contract suite'
        $exportSkills = Compare-Trees $skillRoot (Join-Path $exportTemp '.claude/skills')
        Check $exportSkills.Ok 'export carries the core skills byte-for-byte' $exportSkills.Detail
        Check (Test-Path (Join-Path $exportTemp '.claude/hooks/pelizzai-writegate.mjs')) 'export carries the hooks (without registering them)'
        Check (Test-Path (Join-Path $exportTemp 'AGENTS.md')) 'export generates AGENTS.md in the consumer'
        Check (Test-Path (Join-Path $exportTemp 'GEMINI.md')) 'export generates GEMINI.md in the consumer'
        $exportClaude = Get-Content -LiteralPath (Join-Path $exportTemp 'CLAUDE.md') -Raw -Encoding utf8
        Check ($exportClaude -match 'This repository consumes PelizzAI') 'consumer CLAUDE.md is the bridge, not the source repo version'
        # The exported consumer passes its own sync check: the export is a valid installation.
        Push-Location $exportTemp
        try { Run-Native { node scripts/sync-harness.mjs --check } 'exported consumer passes sync --check' } finally { Pop-Location }
    } finally {
        if (Test-Path -LiteralPath $exportTemp) { Remove-Item -LiteralPath $exportTemp -Recurse -Force }
    }

    # A target nested in the source repo is rejected before any write (only dist/ is a legitimate internal one).
    $nestedTarget = Join-Path $root '.tmp-export-nested'
    try {
        New-Item -ItemType Directory -Path $nestedTarget -Force | Out-Null
        node scripts/sync-harness.mjs --export-consumer $nestedTarget 2>$null | Out-Null
        Check ($LASTEXITCODE -ne 0) 'export rejects a target nested in the source repo'
        Check (-not (Test-Path (Join-Path $nestedTarget 'CLAUDE.md'))) 'the nested target received no payload'
    } finally {
        if (Test-Path -LiteralPath $nestedTarget) { Remove-Item -LiteralPath $nestedTarget -Recurse -Force }
    }

    # -- dist/: install by copy - committed in the source repo, no sentinel, skills in sync. --
    # The real build runs first: the checks below validate the FRESH result of the regeneration
    # (idempotent over the committed dist), not just the content that was already in the repo.
    Run-Native { node scripts/sync-harness.mjs --build-dist } 'real build-dist completes without error'
    Check (Test-Path (Join-Path $root 'dist/.cursor/rules/pelizzai.mdc')) 'dist contains the Cursor adapter'
    Check (Test-Path (Join-Path $root 'dist/AGENTS.md')) 'dist contains the generated AGENTS.md'
    Check (-not (Test-Path (Join-Path $root 'dist/scripts/pelizzai-source-repo.txt'))) 'dist does not contain the source-mode sentinel'
    Check (-not (Test-Path (Join-Path $root 'dist/scripts/test-harness-contracts.ps1'))) 'dist does not contain the contract suite'
    $distClaudePath = Join-Path $root 'dist/CLAUDE.md'
    Check (Test-Path $distClaudePath) 'dist contains CLAUDE.md'
    if (Test-Path $distClaudePath) {
        $distClaude = Get-Content -LiteralPath $distClaudePath -Raw -Encoding utf8
        Check ($distClaude -match 'This repository consumes PelizzAI') 'dist CLAUDE.md is the consumer bridge'
    }
    $distSkills = Compare-Trees $skillRoot (Join-Path $root 'dist/.claude/skills')
    Check $distSkills.Ok 'dist/.claude/skills mirrors the source (same paths and hashes)' $distSkills.Detail
    # A committed dist that the regeneration just rewrote differently is a dist out of sync.
    $distDrift = @(git -C $root status --porcelain -- dist)
    Check ($distDrift.Count -eq 0) 'committed dist/ is byte-identical to a fresh build' ($distDrift -join '; ')

    # -- Hook installer: idempotent merge and surgical removal. --
    $hooksTemp = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-hooks-test-" + [guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory -Path (Join-Path $hooksTemp '.claude/hooks') -Force | Out-Null
        Copy-Item -Path (Join-Path $root '.claude/hooks/*') -Destination (Join-Path $hooksTemp '.claude/hooks') -Force
        $settingsPath = Join-Path $hooksTemp '.claude/settings.json'
        @'
{
  "permissions": { "deny": ["Bash(rm -rf:*)"] },
  "hooks": { "PreToolUse": [ { "matcher": "Read", "hooks": [ { "type": "command", "command": "echo custom" } ] } ] }
}
'@ | Set-Content -LiteralPath $settingsPath -Encoding utf8 -NoNewline
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp } 'installer registers hooks while preserving settings'
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp } 'hook installer is idempotent'
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --check } 'check confirms the hooks are registered'
        $installedSettings = Get-Content -LiteralPath $settingsPath -Raw -Encoding utf8
        Check ([regex]::Matches($installedSettings, 'pelizzai-(?:guardrails|writegate|cadence|session-start)\.mjs').Count -eq 5) 'installer does not duplicate PelizzAI handlers'
        Check ($installedSettings -match '"matcher": "Bash\|PowerShell"' -and $installedSettings -notmatch '"matcher": "Bash"') 'installer registers the shell hooks for the Bash and PowerShell tools'
        Check ($installedSettings -match 'echo custom') 'installer preserves an existing hook'
        Check ($installedSettings -match 'Bash\(rm -rf:\*\)') 'installer preserves existing permissions'
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --remove } 'installer removes only PelizzAI hooks'
        $removedSettings = Get-Content -LiteralPath $settingsPath -Raw -Encoding utf8
        Check ($removedSettings -notmatch 'pelizzai-(?:guardrails|writegate|cadence|session-start)\.mjs') 'removal eliminates the PelizzAI handlers'
        Check ($removedSettings -match 'echo custom' -and $removedSettings -match 'Bash\(rm -rf:\*\)') 'removal preserves settings owned by others'

        # 2026-07-21 restoration: a hook is OPT-IN, one at a time and with confirmation - never
        # imposed as a block. `--only` makes the doctrine operable and `--check` becomes an
        # INVENTORY: a partial install is a legitimate user choice, not a defect. Without this net,
        # the installer goes back to treating "a hook is missing" as a failure and bootstrap goes
        # back to pushing all four at once.
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --only cadence } 'installer --only registers just the requested hook'
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --check } 'check tolerates a deliberate partial install (opt-in is not a failure)'
        $null = & node scripts/install-hooks.mjs --project $hooksTemp --check --only writegate 2>&1
        Check ($LASTEXITCODE -eq 1) 'check --only fails a hook explicitly requested and missing'
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --only guardrails,writegate } 'installer --only is additive (it does not drop an already accepted hook)'
        $partialSettings = Get-Content -LiteralPath $settingsPath -Raw -Encoding utf8
        Check ($partialSettings -match 'pelizzai-cadence\.mjs' -and $partialSettings -match 'pelizzai-guardrails\.mjs' -and [regex]::Matches($partialSettings, 'pelizzai-writegate\.mjs').Count -eq 2) 'installer --only preserves the previous hook and registers both writegate matchers'
        Check ($partialSettings -notmatch 'pelizzai-session-start\.mjs') 'installer --only does not install a hook outside the list'
        $null = & node scripts/install-hooks.mjs --project $hooksTemp --only nonexistent 2>&1
        Check ($LASTEXITCODE -eq 1) 'installer rejects an unknown id in --only'
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --remove } 'installer cleans up the partial state at the end'

        # PowerShell coverage (Claude Code): the shell hooks are registered for the Bash AND PowerShell
        # tools. An install written before that (matcher Bash only) must fail --check naming the missing
        # coverage and the fix; a reinstall must migrate in place, without duplicating a PelizzAI handler
        # and without moving a user handler out of the Bash group. Codex keeps its own matchers.
        $guardCommand = 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/pelizzai-guardrails.mjs"'
        $gateCommand = 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/pelizzai-writegate.mjs"'
        $oldInstall = [ordered]@{ hooks = [ordered]@{ PreToolUse = @(
            [ordered]@{ matcher = 'Bash'; hooks = @(
                [ordered]@{ type = 'command'; command = $guardCommand },
                [ordered]@{ type = 'command'; command = $gateCommand },
                [ordered]@{ type = 'command'; command = 'echo user-shell-audit' }) },
            [ordered]@{ matcher = 'Write|Edit|MultiEdit|NotebookEdit'; hooks = @([ordered]@{ type = 'command'; command = $gateCommand }) }) } }
        $oldInstall | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $settingsPath -Encoding utf8
        $oldCheck = (& node scripts/install-hooks.mjs --project $hooksTemp --check --only guardrails,writegate 2>&1) -join ' '
        Check ($LASTEXITCODE -eq 1 -and $oldCheck -match 'missing coverage for PreToolUse/Bash\|PowerShell' -and $oldCheck -match 'again with the same accepted hooks') 'check fails an old Bash-only install and names the missing coverage and the fix'
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --only guardrails,writegate } 'reinstall migrates a Bash-only registration'
        $migratedText = Get-Content -LiteralPath $settingsPath -Raw -Encoding utf8
        $migratedGroups = @((ConvertFrom-Json -InputObject $migratedText).hooks.PreToolUse)
        $migratedShell = @($migratedGroups | Where-Object { $_.matcher -ceq 'Bash|PowerShell' })
        $migratedBash = @($migratedGroups | Where-Object { $_.matcher -ceq 'Bash' })
        Check ($migratedShell.Count -eq 1 -and @($migratedShell[0].hooks).Count -eq 2) 'migration puts guardrails and writegate in one Bash|PowerShell group'
        Check ($migratedBash.Count -eq 1 -and @($migratedBash[0].hooks).Count -eq 1 -and $migratedBash[0].hooks[0].command -ceq 'echo user-shell-audit') 'migration leaves the user handler alone in the Bash group'
        Check ([regex]::Matches($migratedText, 'pelizzai-(?:guardrails|writegate)\.mjs').Count -eq 3) 'migration does not duplicate PelizzAI handlers'
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --check --only guardrails,writegate } 'check accepts the migrated registration'
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --remove } 'remove clears the PelizzAI handlers of both matcher forms'
        $afterRemove = Get-Content -LiteralPath $settingsPath -Raw -Encoding utf8
        Check ($afterRemove -notmatch 'pelizzai-' -and $afterRemove -match 'echo user-shell-audit') 'remove leaves the user handler in the Bash group'

        git -C $hooksTemp init -q
        Run-Native { node scripts/install-hooks.mjs --project $hooksTemp --platform codex } 'Codex install registers the hooks'
        $codexConfig = Get-Content -LiteralPath (Join-Path $hooksTemp '.codex/hooks.json') -Raw -Encoding utf8 | ConvertFrom-Json
        $codexMatchers = @($codexConfig.hooks.PreToolUse | ForEach-Object { $_.matcher })
        Check ($codexMatchers.Count -eq 2 -and $codexMatchers -ccontains 'Bash' -and $codexMatchers -ccontains 'apply_patch') 'Codex matchers stay exactly Bash and apply_patch'
    } finally {
        if (Test-Path -LiteralPath $hooksTemp) { Remove-Item -LiteralPath $hooksTemp -Recurse -Force }
    }

    # -- Handoff/review helpers, in an isolated temporary repo. --
    $temp = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-contract-{0}-{1}" -f $PID, [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $temp | Out-Null
    git -C $temp init -q
    git -C $temp config user.email 'contract@pelizzai.local'
    git -C $temp config user.name 'PelizzAI Contract'
    Set-Content -LiteralPath (Join-Path $temp 'seed.txt') -Value 'base' -Encoding utf8
    git -C $temp add seed.txt
    git -C $temp commit -q -m 'test: base'
    $baseSha = (git -C $temp rev-parse HEAD).Trim()

    Push-Location $temp
    try {
        New-Item -ItemType Directory -Path 'pelizzai/plans' -Force | Out-Null
        @'
# Fixture plan

**Global Constraints:**
- global-contract-sentinel
```text
### Task 99: header inside a fence
```

---

### Task 1: first

- task-one-sentinel
```text
### Task 2: also inside a fence
```

### Task 2: second

- task-two-sentinel
'@ | Set-Content -LiteralPath 'pelizzai/plans/fixture.md' -Encoding utf8

        $briefOut = @(& pwsh -NoProfile -File (Join-Path $root 'scripts/task-brief.ps1') 'pelizzai/plans/fixture.md' 1)
        $briefPath = $briefOut[-1]
        $handoffCleanup = Split-Path -Parent $briefPath
        $brief = Get-Content -LiteralPath $briefPath -Raw
        Check ($brief -match 'global-contract-sentinel' -and $brief -match 'task-one-sentinel' -and $brief -notmatch 'task-two-sentinel') `
            'task-brief preserves constraints and fence boundaries'
        Check (-not (Test-Path -LiteralPath 'pelizzai/data/handoffs')) 'helper without bootstrap uses temp, not the project runtime'

        Set-Content -LiteralPath 'seed.txt' -Value 'unstaged-review-sentinel' -Encoding utf8
        Set-Content -LiteralPath 'staged.txt' -Value 'staged-review-sentinel' -Encoding utf8
        git add staged.txt
        Set-Content -LiteralPath 'untracked.txt' -Value 'untracked-review-sentinel' -Encoding utf8
        Set-Content -LiteralPath 'credentials.json' -Value 'sensitive-review-sentinel' -Encoding utf8

        $workingOut1 = @(& pwsh -NoProfile -File (Join-Path $root 'scripts/review-package.ps1') '--working-tree')
        $workingPath1 = $workingOut1[-1]
        $working = Get-Content -LiteralPath $workingPath1 -Raw
        Check ($working -match 'unstaged-review-sentinel' -and $working -match 'staged-review-sentinel' -and $working -match 'untracked-review-sentinel') `
            'review working-tree includes unstaged, staged, and untracked'
        Check ($working -match 'credentials\.json' -and $working -match 'potentially sensitive' -and $working -notmatch 'sensitive-review-sentinel') `
            'review package does not read sensitive untracked files'

        $workingOut2 = @(& pwsh -NoProfile -File (Join-Path $root 'scripts/review-package.ps1') '--working-tree')
        Check ($workingOut2[-1] -ne $workingPath1) 'review packages have unique names'

        git add seed.txt staged.txt untracked.txt
        git commit -q -m 'feat: contract sentinels'
        $headSha = (git rev-parse HEAD).Trim()
        $rangeOut = @(& pwsh -NoProfile -File (Join-Path $root 'scripts/review-package.ps1') $baseSha $headSha)
        $range = Get-Content -LiteralPath $rangeOut[-1] -Raw
        Check ($range -match 'unstaged-review-sentinel' -and $range -match 'staged-review-sentinel' -and $range -match 'untracked-review-sentinel') `
            'final review covers base-sha..HEAD'

        New-Item -ItemType Directory -Path 'pelizzai' -Force | Out-Null
        Set-Content -LiteralPath 'pelizzai/.gitignore' -Value "data/handoffs/`n" -Encoding utf8
        $consumerOut = @(& pwsh -NoProfile -File (Join-Path $root 'scripts/review-package.ps1') '--working-tree')
        # macOS: Get-Location stays on the LOGICAL spelling (/var/...) while the helper's
        # git-derived path is PHYSICAL (/private/var/...). Compare both at the physical spelling.
        function Get-PhysicalDir([string]$p) {
            if ($env:OS -eq 'Windows_NT' -or $IsWindows -or -not (Test-Path -LiteralPath $p)) { return $p }
            $o = & sh -c 'cd "$0" && pwd -P' $p 2>$null
            if ($LASTEXITCODE -eq 0 -and $o) { return ([string]($o | Select-Object -Last 1)).Trim() }
            return $p
        }
        $actualHandoffDir = Get-PhysicalDir (Split-Path -Parent $consumerOut[-1])
        $expectedConsumer = Get-PhysicalDir (Join-Path (Get-Location).Path 'pelizzai/data/handoffs')
        Check ($actualHandoffDir -eq $expectedConsumer) 'consumer helper uses the gitignored handoff'
    } finally {
        Pop-Location
    }

    # -- review-package and task-brief, both legs, one set of fixtures. --
    # Sentinels are fabricated strings, never real secrets. The `sh` leg runs only where a usable
    # bash exists (the WSL launcher is not one), exactly like the parse checks above.
    $helperLegs = @('ps1')
    if ($bashUsable) { $helperLegs += 'sh' }
    $rootFwd = $root.Replace('\', '/')
    function Invoke-HelperLeg([string]$Leg, [string]$Script, [string[]]$HelperArgs) {
        if ($Leg -eq 'ps1') {
            $out = @(& pwsh -NoProfile -File (Join-Path $root "scripts/$Script.ps1") @HelperArgs 2>&1)
        } else {
            $out = @(& bash "$rootFwd/scripts/$Script.sh" @HelperArgs 2>&1)
        }
        $code = $LASTEXITCODE
        $path = [string](@($out | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] }) | Select-Object -Last 1)
        return @{ Exit = $code; Path = $path; Raw = (($out | ForEach-Object { [string]$_ }) -join "`n") }
    }

    $rpRepo = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-contract-rp-{0}-{1}" -f $PID, [guid]::NewGuid().ToString('N'))
    $rpHandoff = Join-Path ([IO.Path]::GetTempPath()) ("pelizzai-contract-rph-{0}-{1}" -f $PID, [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $rpRepo, $rpHandoff | Out-Null
    $envHandoffBefore = $env:PELIZZAI_HANDOFF_DIR
    $env:PELIZZAI_HANDOFF_DIR = $rpHandoff.Replace('\', '/')
    Push-Location $rpRepo
    try {
        git init -q
        git config user.email 'contract@pelizzai.local'
        git config user.name 'PelizzAI Contract'
        git config core.autocrlf false
        function Write-RpFile([string]$Path, [string[]]$Lines) {
            $dir = Split-Path -Parent $Path
            if ($dir) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            Set-Content -LiteralPath $Path -Value $Lines -Encoding utf8
        }
        Write-RpFile '.env' @('ENV_BASE=1')
        Write-RpFile 'credentials.json' @('deleted-credential-sentinel-1', 'deleted-credential-sentinel-2')
        Write-RpFile 'old.pem' @('renamed-pem-sentinel-1', 'renamed-pem-sentinel-2', 'renamed-pem-sentinel-3', 'renamed-pem-sentinel-4', 'renamed-pem-sentinel-5', 'tail-original')
        Write-RpFile 'notes.txt' @('renamed-notes-sentinel-1', 'renamed-notes-sentinel-2', 'renamed-notes-sentinel-3', 'renamed-notes-sentinel-4', 'renamed-notes-sentinel-5', 'tail-original')
        Write-RpFile 'a.txt' @('base')
        git add -A
        git commit -q -m 'test: base'
        $rpBase = (git rev-parse HEAD).Trim()

        # Unstaged: modify a sensitive file, delete one, edit a plain file. Staged: add a sensitive
        # file, rename a sensitive name away (old name sensitive) and a plain name into one (new name sensitive).
        Add-Content -LiteralPath '.env' -Value 'modified-env-sentinel' -Encoding utf8
        Remove-Item -LiteralPath 'credentials.json'
        Add-Content -LiteralPath 'a.txt' -Value 'visible-change-sentinel' -Encoding utf8
        Write-RpFile 'keys/id_rsa' @('added-key-sentinel')
        git add keys/id_rsa
        git mv old.pem harmless.txt
        Write-RpFile 'harmless.txt' @('renamed-pem-sentinel-1', 'renamed-pem-sentinel-2', 'renamed-pem-sentinel-3', 'renamed-pem-sentinel-4', 'renamed-pem-sentinel-5', 'tail-edited')
        git add harmless.txt
        git mv notes.txt .env.production
        Write-RpFile '.env.production' @('renamed-notes-sentinel-1', 'renamed-notes-sentinel-2', 'renamed-notes-sentinel-3', 'renamed-notes-sentinel-4', 'renamed-notes-sentinel-5', 'tail-edited')
        git add .env.production
        # Built from code points so the check does not depend on how this file is decoded.
        $accentName = "relat$([char]0xF3)rio-a$([char]0xE7)$([char]0xE3)o.md"
        Write-RpFile $accentName @('unicode-name-sentinel')

        $secretSentinels = @('modified-env-sentinel', 'added-key-sentinel', 'deleted-credential-sentinel', 'renamed-pem-sentinel', 'renamed-notes-sentinel')
        $omissions = @(
            'diff omitted \(M\): \.env_',
            'diff omitted \(A\): keys/id_rsa',
            'diff omitted \(D\): credentials\.json',
            'diff omitted \(R\d+\): old\.pem -> harmless\.txt',
            'diff omitted \(R\d+\): notes\.txt -> \.env\.production'
        )
        function Test-SensitiveOmitted([string]$Package) {
            $leaked = @($secretSentinels | Where-Object { $Package -match [regex]::Escape($_) })
            $missing = @($omissions | Where-Object { $Package -notmatch $_ })
            return @{ Ok = ($leaked.Count -eq 0 -and $missing.Count -eq 0 -and $Package -match 'visible-change-sentinel'); Detail = "leaked=[$($leaked -join ',')] missingOmission=[$($missing -join ' | ')]" }
        }

        foreach ($leg in $helperLegs) {
            $wt = Invoke-HelperLeg $leg 'review-package' @('--working-tree')
            $wtText = if ($wt.Exit -eq 0 -and (Test-Path -LiteralPath $wt.Path)) { Get-Content -LiteralPath $wt.Path -Raw -Encoding utf8 } else { '' }
            $wtVerdict = Test-SensitiveOmitted $wtText
            Check ($wt.Exit -eq 0 -and $wtVerdict.Ok) "review package ($leg) working-tree omits the diff of tracked sensitive paths (modified, added, deleted, renamed)" "exit=$($wt.Exit) $($wtVerdict.Detail)"
            Check ($wtText -match 'unicode-name-sentinel' -and $wtText -match [regex]::Escape($accentName) -and $wtText -notmatch '\\303') "review package ($leg) lists a non-ASCII untracked file by name with its content" "exit=$($wt.Exit)"
        }

        git add -A
        git commit -q -m 'test: sensitive changes'
        $rpHead = (git rev-parse HEAD).Trim()
        foreach ($leg in $helperLegs) {
            $rg = Invoke-HelperLeg $leg 'review-package' @($rpBase, $rpHead)
            $rgText = if ($rg.Exit -eq 0 -and (Test-Path -LiteralPath $rg.Path)) { Get-Content -LiteralPath $rg.Path -Raw -Encoding utf8 } else { '' }
            $rgVerdict = Test-SensitiveOmitted $rgText
            Check ($rg.Exit -eq 0 -and $rgVerdict.Ok) "review package ($leg) range omits the diff of tracked sensitive paths (modified, added, deleted, renamed)" "exit=$($rg.Exit) $($rgVerdict.Detail)"
        }

        # task-brief: a task runs from its `Task N` heading (any level) to the next `Task M` heading of the
        # same level or a heading of a higher level, outside code fences; same-level headings that are not
        # a task (e.g. "Acceptance criteria") and deeper headings stay inside it. The fixtures live
        # outside the repo under test.
        $planA = Join-Path $rpHandoff 'plan-a.md'
        @'
# Plan A

**Global Constraints:**
- global-brief-sentinel

---

### Task 1: first

- task-one-sentinel

### Acceptance criteria

- acceptance-sentinel

#### Deeper under one

- deeper-one-sentinel

### Task 2: second

- task-two-sentinel

```text
### Task 9: inside a fence
```

- after-fence-sentinel

### Task 3: third

- task-three-sentinel

### Task 10: tenth

- task-ten-sentinel

## Plan quality gates

- gates-sentinel
'@ | Set-Content -LiteralPath $planA -Encoding utf8
        $planB = Join-Path $rpHandoff 'plan-b.md'
        @'
# Plan B

## Task 10: tenth, listed first

- b-ten-sentinel

## Task 1: one

- b-one-sentinel

### Sub

- b-sub-sentinel

#### Deeper

- b-deeper-sentinel

## Task 2: two

- b-two-sentinel
'@ | Set-Content -LiteralPath $planB -Encoding utf8
        function Get-BriefText([string]$Leg, [string]$Plan, [string]$Number) {
            $r = Invoke-HelperLeg $Leg 'task-brief' @($Plan.Replace('\', '/'), $Number)
            if ($r.Exit -eq 0 -and (Test-Path -LiteralPath $r.Path)) { return (Get-Content -LiteralPath $r.Path -Raw -Encoding utf8) }
            return "[task-brief exit=$($r.Exit)] $($r.Raw)"
        }
        foreach ($leg in $helperLegs) {
            $t1 = Get-BriefText $leg $planA '1'
            Check ($t1 -match 'global-brief-sentinel' -and $t1 -match 'task-one-sentinel' -and $t1 -match 'Acceptance criteria' -and $t1 -match 'acceptance-sentinel' -and $t1 -match 'deeper-one-sentinel' -and $t1 -notmatch 'task-two-sentinel') `
                "task-brief ($leg) keeps a same-level non-task heading and its subtitles inside the task" $t1.Substring(0, [Math]::Min(160, $t1.Length))
            $t2 = Get-BriefText $leg $planA '2'
            Check ($t2 -match 'task-two-sentinel' -and $t2 -match 'after-fence-sentinel' -and $t2 -notmatch 'task-three-sentinel') `
                "task-brief ($leg) does not end a task at a Task heading inside a code fence" $t2.Substring(0, [Math]::Min(160, $t2.Length))
            $t3 = Get-BriefText $leg $planA '3'
            Check ($t3 -match 'task-three-sentinel' -and $t3 -notmatch 'task-ten-sentinel') `
                "task-brief ($leg) ends a task at the next Task heading even when its number has two digits" $t3.Substring(0, [Math]::Min(160, $t3.Length))
            $t10 = Get-BriefText $leg $planA '10'
            Check ($t10 -match 'task-ten-sentinel' -and $t10 -notmatch 'gates-sentinel') `
                "task-brief ($leg) ends the last task at a heading of a higher level" $t10.Substring(0, [Math]::Min(160, $t10.Length))
            $b1 = Get-BriefText $leg $planB '1'
            Check ($b1 -match 'b-one-sentinel' -and $b1 -match 'b-sub-sentinel' -and $b1 -match 'b-deeper-sentinel' -and $b1 -notmatch 'b-two-sentinel' -and $b1 -notmatch 'b-ten-sentinel') `
                "task-brief ($leg) runs a level-2 task through its deeper subtitles to the next level-2 task; Task 10 is not Task 1" $b1.Substring(0, [Math]::Min(160, $b1.Length))
        }

        # review-package hardening, one throwaway repo per scenario (inside the handoff dir, outside the repo above).
        function New-ScenarioRepo([string]$Name) {
            $dir = Join-Path $rpHandoff $Name
            New-Item -ItemType Directory -Path $dir | Out-Null
            git -C $dir init -q
            git -C $dir config user.email 'contract@pelizzai.local'
            git -C $dir config user.name 'PelizzAI Contract'
            git -C $dir config core.autocrlf false
            return $dir
        }
        function Get-PackageText([string]$Leg, [string[]]$PackageArgs) {
            $r = Invoke-HelperLeg $Leg 'review-package' $PackageArgs
            $text = if ($r.Exit -eq 0 -and (Test-Path -LiteralPath $r.Path)) { Get-Content -LiteralPath $r.Path -Raw -Encoding utf8 } else { '' }
            return @{ Exit = $r.Exit; Text = $text; Raw = $r.Raw }
        }

        # A sensitive file renamed in the index and then edited unstaged: the unstaged diff sees only the plain
        # new name, so the rename seen against HEAD must exclude it from that block too.
        $s1 = New-ScenarioRepo 's1'
        Push-Location $s1
        try {
            Write-RpFile '.env' @('staged-rename-sentinel-1', 'staged-rename-sentinel-2', 'staged-rename-sentinel-3', 'staged-rename-sentinel-4', 'staged-rename-sentinel-5', 'tail-original')
            git add -A
            git commit -q -m 'test: base'
            git mv .env plain.txt
            Write-RpFile 'plain.txt' @('staged-rename-sentinel-1', 'staged-rename-sentinel-2', 'staged-rename-sentinel-3', 'staged-rename-sentinel-4', 'staged-rename-sentinel-5', 'tail-edited')
            foreach ($leg in $helperLegs) {
                $p = Get-PackageText $leg @('--working-tree')
                Check ($p.Exit -eq 0 -and $p.Text -notmatch 'staged-rename-sentinel' -and $p.Text -match 'diff omitted \(R\d+\): \.env -> plain\.txt') `
                    "review package ($leg) working-tree omits a sensitive rename edited again unstaged" "exit=$($p.Exit) leaked=$($p.Text -match 'staged-rename-sentinel') omission=$($p.Text -match 'diff omitted \(R\d+\): \.env -> plain\.txt')"
                # The rename is announced under Staged; the Unstaged block has no change of a sensitive path behind it.
                $unstagedBlock = [regex]::Match($p.Text, '(?s)## Unstaged.*?## New files').Value
                Check ($unstagedBlock.Length -gt 0 -and $unstagedBlock -notmatch 'diff omitted') `
                    "review package ($leg) unstaged block has no omission line for a change that exists only in the index" "block=$($unstagedBlock.Length) omission=$($unstagedBlock -match 'diff omitted')"
            }
        } finally { Pop-Location }

        # The same rename, then the worktree rewrites the file completely: against HEAD the pair is lost (D .env,
        # A plain.txt), so only the index scan still links plain.txt to the sensitive name.
        $s1b = New-ScenarioRepo 's1b'
        Push-Location $s1b
        try {
            Write-RpFile '.env' @('rewritten-rename-sentinel-1', 'rewritten-rename-sentinel-2', 'rewritten-rename-sentinel-3')
            Write-RpFile 'a.txt' @('public')
            git add -A
            git commit -q -m 'test: base'
            git mv .env plain.txt
            Write-RpFile 'plain.txt' @('entirely', 'different', 'content', 'now')
            foreach ($leg in $helperLegs) {
                $p = Get-PackageText $leg @('--working-tree')
                Check ($p.Exit -eq 0 -and $p.Text -notmatch 'rewritten-rename-sentinel' -and $p.Text -match 'diff omitted \(R\d+\): \.env -> plain\.txt') `
                    "review package ($leg) working-tree omits a sensitive rename rewritten completely unstaged" "exit=$($p.Exit) leaked=$($p.Text -match 'rewritten-rename-sentinel')"
            }
        } finally { Pop-Location }

        # A changed path with a line break cannot be listed safely line by line: both legs must refuse, not guess.
        # The path exists only in the object database (a file system cannot hold it on every platform).
        $s2 = New-ScenarioRepo 's2'
        Push-Location $s2
        try {
            Write-RpFile 'a.txt' @('base')
            git add -A
            git commit -q -m 'test: base'
            $nlBase = (git rev-parse HEAD).Trim()
            $nlBlob = ('newline-path-sentinel' | git hash-object -w --stdin).Trim()
            # protectNTFS=false: on Windows git refuses to add that path to the index otherwise.
            git -c core.protectNTFS=false update-index --add --cacheinfo "100644,$nlBlob,x`ny/.env"
            $nlIndexOk = ($LASTEXITCODE -eq 0)
            $nlTree = (git write-tree).Trim()
            $nlHead = (git commit-tree $nlTree -p $nlBase -m 'test: path with a line break').Trim()
            Check ($nlIndexOk -and $nlHead.Length -ge 40) 'fixture: a commit holding a path with a line break' "index=$nlIndexOk"
            foreach ($leg in $helperLegs) {
                $p = Invoke-HelperLeg $leg 'review-package' @($nlBase, $nlHead)
                $leakFiles = @(Get-ChildItem -LiteralPath $rpHandoff -Filter 'review-*.md' -File | Select-String -SimpleMatch 'newline-path-sentinel' -List)
                Check ($p.Exit -ne 0 -and $p.Raw -match 'line break' -and $p.Raw -notmatch 'newline-path-sentinel' -and $leakFiles.Count -eq 0) `
                    "review package ($leg) refuses a diff holding a path with a line break" "exit=$($p.Exit) leakedFiles=$($leakFiles.Count) raw=$($p.Raw.Substring(0, [Math]::Min(120, $p.Raw.Length)))"
            }
        } finally { Pop-Location }

        # diff.relative=true and a subdirectory as cwd: names in the listing and in the diff must not be relative.
        $s3 = New-ScenarioRepo 's3'
        Push-Location $s3
        try {
            git config diff.relative true
            Write-RpFile '.env' @('rootenv-base')
            Write-RpFile 'sub/.env' @('subenv-base')
            Write-RpFile 'sub/a.txt' @('base')
            git add -A
            git commit -q -m 'test: base'
            $relBase = (git rev-parse HEAD).Trim()
            Add-Content -LiteralPath '.env' -Value 'rootenv-sentinel' -Encoding utf8
            Add-Content -LiteralPath 'sub/.env' -Value 'subenv-sentinel' -Encoding utf8
            Add-Content -LiteralPath 'sub/a.txt' -Value 'sub-visible-sentinel' -Encoding utf8
            Push-Location 'sub'
            try {
                foreach ($leg in $helperLegs) {
                    $p = Get-PackageText $leg @('--working-tree')
                    Check ($p.Exit -eq 0 -and $p.Text -notmatch 'rootenv-sentinel|subenv-sentinel' -and $p.Text -match 'sub-visible-sentinel' -and $p.Text -match 'diff omitted \(M\): sub/\.env_') `
                        "review package ($leg) working-tree ignores diff.relative from a subdirectory" "exit=$($p.Exit) leaked=$($p.Text -match 'rootenv-sentinel|subenv-sentinel') visible=$($p.Text -match 'sub-visible-sentinel')"
                }
            } finally { Pop-Location }
            git commit -q -a -m 'test: change'
            $relHead = (git rev-parse HEAD).Trim()
            Push-Location 'sub'
            try {
                foreach ($leg in $helperLegs) {
                    $p = Get-PackageText $leg @($relBase, $relHead)
                    Check ($p.Exit -eq 0 -and $p.Text -notmatch 'rootenv-sentinel|subenv-sentinel' -and $p.Text -match 'sub-visible-sentinel' -and $p.Text -match 'diff omitted \(M\): sub/\.env_') `
                        "review package ($leg) range ignores diff.relative from a subdirectory" "exit=$($p.Exit) leaked=$($p.Text -match 'rootenv-sentinel|subenv-sentinel') visible=$($p.Text -match 'sub-visible-sentinel')"
                }
            } finally { Pop-Location }
        } finally { Pop-Location }

        # GIT_LITERAL_PATHSPECS=1 in the environment turns the exclusion pathspecs into plain file names: the
        # package must still show the plain changes and still hide the secret.
        $s4 = New-ScenarioRepo 's4'
        Push-Location $s4
        $literalBefore = $env:GIT_LITERAL_PATHSPECS
        try {
            Write-RpFile '.env' @('literal-env-base')
            Write-RpFile 'a.txt' @('base')
            git add -A
            git commit -q -m 'test: base'
            Add-Content -LiteralPath '.env' -Value 'literal-env-sentinel' -Encoding utf8
            Add-Content -LiteralPath 'a.txt' -Value 'literal-visible-sentinel' -Encoding utf8
            $env:GIT_LITERAL_PATHSPECS = '1'
            foreach ($leg in $helperLegs) {
                $p = Get-PackageText $leg @('--working-tree')
                Check ($p.Exit -eq 0 -and $p.Text -notmatch 'literal-env-sentinel' -and $p.Text -match 'literal-visible-sentinel' -and $p.Text -match 'diff omitted \(M\): \.env_') `
                    "review package ($leg) is not fooled by GIT_LITERAL_PATHSPECS" "exit=$($p.Exit) leaked=$($p.Text -match 'literal-env-sentinel') visible=$($p.Text -match 'literal-visible-sentinel')"
            }
        } finally {
            $env:GIT_LITERAL_PATHSPECS = $literalBefore
            Pop-Location
        }

        # An untracked name with a line break must abort too: read line by line it would become fragments, and
        # a fragment such as ../outside-notes.txt would be read as a file outside the repository. A file system
        # cannot hold such a name on every platform, so a stand-in `git` (a script on PATH for the sh leg, a
        # function in the session for the ps1 leg) answers `ls-files` with it and forwards everything else.
        $s5 = New-ScenarioRepo 's5'
        Set-Content -LiteralPath (Join-Path $rpHandoff 'outside-notes.txt') -Value 'outside-file-sentinel' -Encoding utf8
        $fakeBin = Join-Path $rpHandoff 'fakebin'
        $realGit = (Get-Command git -CommandType Application | Select-Object -First 1).Source.Replace('\', '/')
        $pathBefore = $env:PATH
        Push-Location $s5
        try {
            Write-RpFile 'a.txt' @('base')
            git add -A
            git commit -q -m 'test: base'
            New-Item -ItemType Directory -Path $fakeBin | Out-Null
            $fakeLines = @('#!/bin/sh', 'for a in "$@"; do', '  if [ "$a" = ls-files ]; then printf ''a\n../outside-notes.txt\0''; exit 0; fi', 'done', 'exec "$FAKE_REAL_GIT" "$@"')
            [IO.File]::WriteAllText((Join-Path $fakeBin 'git'), (($fakeLines -join "`n") + "`n"))
            $env:FAKE_REAL_GIT = $realGit
            foreach ($leg in $helperLegs) {
                if ($leg -eq 'ps1') {
                    $fakeCmd = @(
                        ('$realGit = ''' + $realGit + ''''),
                        'function git { if ($args -contains ''ls-files'') { ''a''; "../outside-notes.txt`0"; return }; & $realGit @args }',
                        ('& ''' + $rootFwd + '/scripts/review-package.ps1'' --working-tree'),
                        'exit $LASTEXITCODE'
                    ) -join "`n"
                    $out = @(& pwsh -NoProfile -Command $fakeCmd 2>&1)
                } else {
                    # PATH is set inside bash: the Git for Windows launcher (bin/bash.exe) puts its own
                    # bin directories, git included, ahead of the inherited PATH; a file written by .NET
                    # is not executable on Linux/macOS until chmod.
                    $fakeShim = 'd=$(cygpath -u "$1" 2>/dev/null || printf ''%s'' "$1"); chmod +x "$d/git"; PATH="$d:$PATH"; export PATH; exec bash "$2" --working-tree'
                    $out = @(& bash -c $fakeShim 'shim' $fakeBin.Replace('\', '/') "$rootFwd/scripts/review-package.sh" 2>&1)
                }
                $code = $LASTEXITCODE
                $env:PATH = $pathBefore
                $raw = ($out | ForEach-Object { [string]$_ }) -join "`n"
                $leakFiles = @(Get-ChildItem -LiteralPath $rpHandoff -Filter 'review-*.md' -File | Select-String -SimpleMatch 'outside-file-sentinel' -List)
                Check ($code -ne 0 -and $raw -match 'line break' -and $raw -notmatch 'outside-file-sentinel' -and $leakFiles.Count -eq 0) `
                    "review package ($leg) refuses an untracked name with a line break" "exit=$code leakedFiles=$($leakFiles.Count) raw=$($raw.Substring(0, [Math]::Min(120, $raw.Length)))"
            }
        } finally {
            $env:PATH = $pathBefore
            Remove-Item Env:FAKE_REAL_GIT -ErrorAction SilentlyContinue
            Pop-Location
        }

        # A changed path that is not valid UTF-8 decodes with U+FFFD on the ps1 leg, and its pathspec would no
        # longer match the real bytes: the package must abort. A stand-in `git` function answers the name-status
        # listing with such a name (a file system cannot hold one on every platform).
        $s6 = New-ScenarioRepo 's6'
        Push-Location $s6
        try {
            Write-RpFile 'a.txt' @('base')
            git add -A
            git commit -q -m 'test: base'
            Write-RpFile 'a.txt' @('edited')
            $before = @(Get-ChildItem -LiteralPath $rpHandoff -Filter 'review-*.md' -File).Count
            $env:FAKE_REAL_GIT = $realGit
            $env:FAKE_PACKAGE = "$rootFwd/scripts/review-package.ps1"
            $fakeCmd = @(
                'function git { if ($args -contains ''--name-status'') { "M`0d$([char]0xFFFD)/.env`0"; return }; & $env:FAKE_REAL_GIT @args }',
                '& $env:FAKE_PACKAGE --working-tree',
                'exit $LASTEXITCODE'
            ) -join "`n"
            $fakeScript = Join-Path $rpHandoff 'fake-u8.ps1'
            Set-Content -LiteralPath $fakeScript -Value $fakeCmd -Encoding utf8
            $out = @(& pwsh -NoProfile -File $fakeScript 2>&1)
            $code = $LASTEXITCODE
            $raw = ($out | ForEach-Object { [string]$_ }) -join "`n"
            $after = @(Get-ChildItem -LiteralPath $rpHandoff -Filter 'review-*.md' -File).Count
            Check ($code -ne 0 -and $raw -match 'not valid UTF-8' -and $after -eq $before) `
                'review package (ps1) refuses a changed path that is not valid UTF-8' "exit=$code packages=$before->$after raw=$($raw.Substring(0, [Math]::Min(120, $raw.Length)))"
        } finally {
            Remove-Item Env:FAKE_REAL_GIT, Env:FAKE_PACKAGE -ErrorAction SilentlyContinue
            Pop-Location
        }

        # An OUT inherited from the environment is not the package: an early failure must not remove that file.
        if ($helperLegs -contains 'sh') {
            $outVictim = Join-Path $rpHandoff 'inherited-out.txt'
            Set-Content -LiteralPath $outVictim -Value 'inherited-out-sentinel' -Encoding utf8
            $env:OUT = $outVictim.Replace('\', '/')
            try {
                $out = @(& bash "$rootFwd/scripts/review-package.sh" 2>&1)
                $code = $LASTEXITCODE
            } finally { Remove-Item Env:OUT -ErrorAction SilentlyContinue }
            $usage = ($out | ForEach-Object { [string]$_ }) -join "`n"
            Check ($code -ne 0 -and $usage -match 'review-package: usage:' -and (Test-Path -LiteralPath $outVictim) -and ((Get-Content -LiteralPath $outVictim -Raw) -match 'inherited-out-sentinel')) `
                'review package (sh) never removes a file named by an inherited OUT' "exit=$code survived=$(Test-Path -LiteralPath $outVictim)"
        }
    } finally {
        Pop-Location
        $env:PELIZZAI_HANDOFF_DIR = $envHandoffBefore
        foreach ($d in @($rpRepo, $rpHandoff)) {
            if ((Test-Path -LiteralPath $d) -and (Split-Path -Leaf $d) -like 'pelizzai-contract-rp*') { Remove-Item -LiteralPath $d -Recurse -Force }
        }
    }
} catch {
    Check $false 'suite execution' $_.Exception.Message
} finally {
    Set-Location $previous
    if ($temp -and (Test-Path -LiteralPath $temp) -and (Split-Path -Leaf $temp) -like 'pelizzai-contract-*') {
        Remove-Item -LiteralPath $temp -Recurse -Force
    }
    if ($handoffCleanup -and (Test-Path -LiteralPath $handoffCleanup)) {
        $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\', '/')
        $resolvedHandoff = [IO.Path]::GetFullPath($handoffCleanup)
        $handoffLeaf = Split-Path -Leaf $resolvedHandoff
        $handoffParentLeaf = Split-Path -Leaf (Split-Path -Parent $resolvedHandoff)
        if ($resolvedHandoff.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and
            ($handoffLeaf -like 'pelizzai-continuitys*' -or $handoffParentLeaf -eq 'pelizzai-continuitys')) {
            Remove-Item -LiteralPath $resolvedHandoff -Recurse -Force
        }
    }
}

Write-Host "`nResult: $passes PASS; $($failures.Count) FAIL."
if ($failures.Count -gt 0) {
    foreach ($failure in $failures) { Write-Host " - $failure" }
    exit 1
}
exit 0
