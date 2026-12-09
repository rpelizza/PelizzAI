import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync, existsSync, chmodSync } from 'node:fs';
import { tmpdir, availableParallelism } from 'node:os';
import { resolve, join, delimiter } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
function fixture(t, name = '') {
  const temporary = mkdtempSync(join(tmpdir(), 'pelizzai-reliability-'));
  const dir = name ? join(temporary, name) : temporary;
  if (name) mkdirSync(dir);
  t.after(() => rmSync(temporary, { recursive: true, force: true }));
  for (const args of [['init', '-b', 'main'], ['config', 'user.email', 'fixture@example.invalid'], ['config', 'user.name', 'Fixture'], ['commit', '--allow-empty', '-m', 'fixture']]) {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
  return dir;
}
function hook(dir, tool_name, tool_input) {
  return spawnSync(process.execPath, [join(root, '.claude/hooks/pelizzai-writegate.mjs')], {
    cwd: dir, input: JSON.stringify({ cwd: dir, tool_name, tool_input }), encoding: 'utf8',
  });
}
test('Codex patch checks add, update, delete and BOTH sides of move', t => {
  const dir = fixture(t);
  for (const header of ['*** Add File: src/new.ts', '*** Update File: src/old.ts', '*** Delete File: src/old.ts', '*** Update File: pelizzai/note.md\n*** Move to: src/moved.ts', '*** Update File: src/old.ts\n*** Move to: pelizzai/note.md']) {
    const r = hook(dir, 'apply_patch', { command: `*** Begin Patch\n${header}\n+hello\n*** End Patch` });
    assert.equal(r.status, 2, `${header}: ${r.stderr}`);
  }
  assert.equal(hook(dir, 'apply_patch', { command: '*** Begin Patch\n*** Add File: pelizzai/note.md\n+hello\n*** End Patch' }).status, 0);
  assert.equal(hook(dir, 'Bash', { command: 'git status --short' }).status, 0);
});
test('patch paths are literals; consumer kickoff still gates task branches', t => {
  const dir = fixture(t);
  assert.equal(hook(dir, 'apply_patch', { command: '*** Begin Patch\n*** Add File: $HOME.ts\n+hello\n*** End Patch' }).status, 2);
  spawnSync('git', ['switch', '-c', 'task'], { cwd: dir });
  mkdirSync(join(dir, 'pelizzai/data'), { recursive: true });
  const input = { command: '*** Begin Patch\n*** Add File: src/a.ts\n+hello\n*** End Patch' };
  assert.equal(hook(dir, 'apply_patch', input).status, 2);
  writeFileSync(join(dir, 'pelizzai/data/state.md'), 'kickoff: ratified\n');
  assert.equal(hook(dir, 'apply_patch', input).status, 0);
});
test('unified exec cmd and workdir are understood', t => {
  const dir = fixture(t);
  assert.equal(hook(dir, 'exec_command', { cmd: 'Set-Content -LiteralPath src/a.ts -Value x', workdir: dir }).status, 2);
});

const POWERSHELL_CASES = [
  // [command, expected exit on the protected branch]: 2 = the elected target is product.
  // kills: a lone & after a word read as part of the statement, so the write after it hid behind Get-Date.
  ['Get-Date & Set-Content -Path src/a.txt -Value x', 2], ['& Set-Content -Path src/a.txt -Value x', 2], ['Get-Date & Get-Date', 0],
  ['Set-Content src/a.txt -Value x', 2], ['sc src/a.txt x', 2], ['ac src/a.txt x', 2], ['ni src/a.txt', 2],
  ['New-Item -Path src -Name a.txt -ItemType File', 2], ['New-Item -Path pelizzai/data -Name x.md', 0],
  ['Copy-Item pelizzai/data/x src/a.txt', 2], ['Copy-Item src/a.txt pelizzai/data/x', 0],
  ['Move-Item src/a.txt pelizzai/data/x', 2], ['Move-Item pelizzai/data/x pelizzai/data/y', 0],
  ['Rename-Item src/a.txt b.txt', 2], ['Rename-Item pelizzai/data/x.md y.md', 0],
  ['Remove-Item src/a.txt', 2], ['rm -Recurse -Force src', 2], ['rm pelizzai/data/x', 0],
  ['Invoke-WebRequest -Uri https://example.invalid/f -OutFile src/f.bin', 2], ['iwr https://example.invalid/f -OutFile pelizzai/data/f', 0],
  ['Get-Date > src/a.txt', 2], ['Get-Date *> src/a.log', 2], ['Get-Date 2>&1', 0], ['Get-Date > $null', 0],
  // The target is elected, not guessed: value parameters never yield their value.
  ['Out-File -Encoding utf8 src/a.txt', 2], ['Out-File -Encoding pelizzai/x src/a.txt', 2], ['Out-File -Encoding src/a.txt pelizzai/data/x', 0],
  ['Set-Content -Value "a" src/a.txt', 2], ['Set-Content -Value "src/a.txt" pelizzai/data/x', 0],
  ['Set-Content -Path:src/a.txt -Value x', 2], ['Set-Content pelizzai/data/x,src/a.txt v', 2],
  // Not writes.
  ['Get-Content src/a.txt', 0], ['Write-Output "Set-Content x.txt"', 0], ['git rm src/a.txt', 0],
  ['Write-Output "run `"Set-Content src/a.txt`" now"', 0], ['Write-Output a`;Set-Content src/a.txt', 0],
  ["$t = @'\nit's Set-Content src/a.txt and Remove-Item src/b.txt\n'@\nWrite-Output $t", 0],
  ["$t = @'\nit's text\n'@\nSet-Content src/z.txt $t", 2], ["$t = @'\nit's text\n'@\nSet-Content pelizzai/data/x $t", 0],
  // Reading rules: backslash is ordinary, quotes double up, comments do not desynchronize.
  ['Write-Output "C:\\x\\"; Set-Content src/a.txt -Value x', 2], ['Write-Output "C:\\x\\"; Set-Content pelizzai/data/x -Value x', 0],
  ["Write-Output 'it''s'; Set-Content src/a.txt x", 2], ["# it's\nSet-Content src/a.txt x", 2],
  // Smart quotes and en/em dashes are quotes and parameter dashes to PowerShell.
  ['Set-Content \u2018src/a.txt\u2019 x', 2], ['Set-Content \u2013Path src/a.txt \u2013Value x', 2], ['Set-Content \u2013Value src/a.txt pelizzai/data/x', 0],
  // Nested code and command position.
  ['1..2 | ForEach-Object { Set-Content src/a.txt $_ }', 2], ['$null = New-Item src/d', 2], ['& Set-Content src/a.txt x', 2],
  ['Set-Content (Join-Path src a.txt) x', 0], ['Remove-Item Env:\\X', 0],
  // Review round 1: detached -Name: value, command position after return/throw/assignment forms,
  // literal %VAR%, a here-string nested in an expandable one, `--`, common-parameter aliases.
  ['Set-Content -Path: src/a.txt -Value y', 2], ['Remove-Item -LiteralPath: src', 2], ['Set-Content -Path: pelizzai/data/x -Value src/a.txt', 0],
  ['& { return Set-Content src/a.txt y }', 2], ['throw Remove-Item src/a.txt', 2], ['return Get-Content src/a.txt', 0],
  ['$a, $b = Set-Content src/a.txt y', 2], ["$h['k'] = New-Item src/x5.txt", 2], ['$h["k"] = New-Item src/x5.txt', 2], ['Write-Output = Set-Content src/a.txt y', 0],
  ['Set-Content %TEMP%.txt y', 2], ['New-Item -Force %TEMP%/x.txt', 2],
  ['Write-Output @"\n$(@"\nx\n"@)\n"@\nSet-Content src/a.txt x', 2], ['Write-Output @"\n$(@"\nx\n"@)\n"@\nSet-Content pelizzai/data/x v', 0],
  ['Remove-Item -- pelizzai/data/x', 0], ['Remove-Item -- src/a.txt', 2], ['Set-Content -ea v pelizzai/data/x src/a.txt', 0], ['Set-Content -pv v pelizzai/data/x src/a.txt', 0],
  // Accented targets and smart double quotes.
  ['Set-Content src/ação.txt x', 2], ['Set-Content pelizzai/data/ação.txt x', 0], ['Set-Content “src/a.txt” x', 2],
  // Commands added with the second round: one pair per command (product against carve-out).
  ['mkdir src/newdir', 2], ['mkdir pelizzai/data/d', 0], ['md src/newdir', 2], ['mkdir -Path src -Name d', 2], ['mkdir -Path pelizzai/data -Name src', 0],
  ['Clear-Content src/a.txt', 2], ['clc pelizzai/data/x', 0], ['Clear-Content -Stream src/a.txt pelizzai/data/x', 0], ['Clear-Content -Stream pelizzai/data/x src/a.txt', 2],
  ['Set-Item src/a.txt x', 2], ['si pelizzai/data/x src/a.txt', 0], ['Set-Item Env:PELIZZAI_X value', 0], ['Set-Item Variable:x 1', 0],
  ['Get-Process | Export-Csv src/a.csv', 2], ['Get-Process | epcsv pelizzai/data/a.csv', 0], ['Export-Csv -Delimiter pelizzai/data/x src/a.csv', 2], ['Export-Csv -UseCulture src/a.csv', 2],
  ['Export-Clixml src/a.xml', 2], ['Export-Clixml pelizzai/data/a.xml', 0], ['Export-Clixml -Depth pelizzai/data/x src/a.xml', 2],
  ['Compress-Archive src/a pelizzai/data/o.zip', 0], ['Compress-Archive pelizzai/data/a src/o.zip', 2],
  ['Compress-Archive -Path src/a -DestinationPath pelizzai/data/o.zip', 0], ['Compress-Archive -Path pelizzai/data/a -DestinationPath src/o.zip', 2],
  ['Compress-Archive -CompressionLevel pelizzai/data/x pelizzai/data/a src/o.zip', 2],
  // Review round 2: a quoted `=` in a key is not the assignment operator; a lone CR is a line break.
  ['$h = @{}; $h["a=b"] = Set-Content src/a.txt x', 2], ['$h = @{}; $h["a=b"] = Set-Content pelizzai/data/x v', 0],
  ["$h = @{}; $h['=x'] = Remove-Item src/a.txt", 2], ["$h = @{}; $h['=x'] = Remove-Item pelizzai/data/x", 0],
  ['$o = @{}; $o."a=b" = New-Item src/q.txt', 2], ['$o = @{}; $o."a=b" = New-Item pelizzai/data/q.txt', 0],
  ['$h = @{}; $h["a b"] = Set-Content src/a.txt x', 2],
  ['Set-Content src/a.txt -Value a=b', 2], ['Set-Content -Value a=b pelizzai/data/x', 0], ['Write-Output = ;', 0], ['Write-Output = ; Set-Content src/a.txt x', 2],
  ['Write-Output @"\rx\r"@\rSet-Content src/a.txt x', 2], ['Write-Output @"\rx\r"@\rSet-Content pelizzai/data/x v', 0],
  ["Write-Output @'\rx\r'@\rSet-Content src/a.txt x", 2], ['Write-Output @"\rSet-Content src/a.txt x\r"@', 0],
];
test('PowerShell mode scales linearly on a large input full of here-string openers', t => {
  const dir = fixture(t);
  // A ratio, not a wall-clock limit: the same leg is timed on N and on 4N openers (median of three,
  // minus the cost of a trivial command), so the result does not depend on the speed of the machine.
  // Linear work gives a small ratio (measured 3.1 to 3.6 on the .ps1 leg); the limit is 5.5.
  // kills: the original bug, one `$Cmd.Substring($I + 2)` copy per opener on the .ps1 leg (ratio 10.1 to 10.3).
  // On THIS leg (.mjs) the 0.5 s floor of the denominator makes the ratio only a guard against a hang,
  // together with the 60 s ceiling; the .ps1 leg, run by the contracts suite, is where it discriminates.
  const seconds = command => {
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const started = process.hrtime.bigint();
      const r = hook(dir, 'PowerShell', { command });
      assert.equal(r.status, 0, r.stderr);
      runs.push(Number(process.hrtime.bigint() - started) / 1e9);
    }
    return runs.sort((a, b) => a - b)[1]; // the median sheds noise in both directions
  };
  const base = seconds('x'), small = seconds('"@\'x\' '.repeat(10000)), large = seconds('"@\'x\' '.repeat(40000));
  const ratio = (large - base) / Math.max(small - base, 0.5);
  assert.ok(ratio < 5.5 && large < 60, `t0=${base.toFixed(2)}s t(N)=${small.toFixed(2)}s t(4N)=${large.toFixed(2)}s ratio=${ratio.toFixed(2)}`);
});
test('PowerShell mode elects the real write targets (tool_name "PowerShell")', t => {
  const dir = fixture(t);
  for (const [command, status] of POWERSHELL_CASES) {
    const r = hook(dir, 'PowerShell', { command });
    assert.equal(r.status, status, `${JSON.stringify(command)}: ${r.stderr}`);
  }
});
test('PowerShell mode is gated by tool_name; every other payload keeps the POSIX reading', t => {
  const dir = fixture(t);
  for (const tool_name of [undefined, 'Bash', 'exec_command']) {
    assert.equal(hook(dir, tool_name, { command: 'Remove-Item src/a.txt' }).status, 0, `${tool_name}: Remove-Item is not recognized`);
    assert.equal(hook(dir, tool_name, { command: 'Move-Item src/a.txt src/b.txt' }).status, 0, `${tool_name}: Move-Item is not recognized`);
    assert.equal(hook(dir, tool_name, { command: 'echo `printf x > produto.txt`' }).status, 2, `${tool_name}: backtick stays a substitution`);
    assert.equal(hook(dir, tool_name, { command: 'Set-Content src/a.txt -Value x' }).status, 2, `${tool_name}: Set-Content still blocks`);
  }
});
test('PowerShell mode: both legs decide alike and print the same text', t => {
  const dir = fixture(t);
  const ps1 = command => spawnSync('pwsh', ['-NoProfile', '-File', join(root, '.claude/hooks/pelizzai-writegate.ps1')], {
    cwd: dir, input: JSON.stringify({ cwd: dir, tool_name: 'PowerShell', tool_input: { command } }), encoding: 'utf8',
  });
  // Non-ASCII rows included: the .ps1 leg reads stdin (and git's output) as UTF-8, like the .mjs leg.
  for (const [command, status] of POWERSHELL_CASES.filter(([c], i) => i % 4 === 0 || /[^\x00-\x7f]/.test(c))) {
    const a = hook(dir, 'PowerShell', { command }), b = ps1(command);
    assert.equal(a.status, status, `mjs ${JSON.stringify(command)}: ${a.stderr}`);
    assert.equal(b.status, status, `ps1 ${JSON.stringify(command)}: ${b.stderr}`);
    // The .ps1 leg keeps its messages ASCII on purpose (an em dash is a dash there): normalize only that.
    assert.equal(b.stderr.replace(/\r\n/g, '\n'), a.stderr.replace(/—/g, '-'), `stderr parity for ${JSON.stringify(command)}`);
  }
});
test('both legs decide alike in a repository whose own path has accents (Bash and PowerShell payloads)', t => {
  const dir = fixture(t, 'ação');
  const legs = [
    (tool_name, tool_input) => hook(dir, tool_name, tool_input),
    (tool_name, tool_input) => spawnSync('pwsh', ['-NoProfile', '-File', join(root, '.claude/hooks/pelizzai-writegate.ps1')], {
      cwd: dir, input: JSON.stringify({ cwd: dir, tool_name, tool_input }), encoding: 'utf8',
    }),
  ];
  for (const [i, run] of legs.entries()) {
    assert.equal(run('PowerShell', { command: 'Set-Content src/ação.txt x' }).status, 2, `leg ${i}: PowerShell product`);
    assert.equal(run('PowerShell', { command: 'Set-Content pelizzai/data/ação.txt x' }).status, 0, `leg ${i}: PowerShell carve-out`);
    assert.equal(run('Bash', { command: 'echo x > src/ação.txt' }).status, 2, `leg ${i}: Bash product`);
    assert.equal(run('Bash', { command: 'echo x > pelizzai/data/ação.txt' }).status, 0, `leg ${i}: Bash carve-out`);
  }
});

test('Windows short paths remain inside the physical Git root', {skip:process.platform!=='win32'}, t => {
  const dir=fixture(t);
  const alias=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $p=[Console]::In.ReadToEnd(); (New-Object -ComObject Scripting.FileSystemObject).GetFolder($p).ShortPath'],
    {input:dir,encoding:'utf8',windowsHide:true});
  assert.equal(alias.status,0,alias.stderr);
  const short=alias.stdout.trim();
  if (!short.includes('~')) {t.skip('This filesystem has no 8.3 aliases');return;}
  for(const path of ['src/a.ts','$HOME.ts']) {
    const result=hook(short,'apply_patch',{command:`*** Begin Patch\n*** Add File: ${path}\n+x\n*** End Patch`});
    assert.equal(result.status,2,result.stderr);
  }
  assert.equal(hook(short,'exec_command',{cmd:'Set-Content -LiteralPath src/a.ts -Value x',workdir:short}).status,2);
  assert.equal(hook(short,'apply_patch',{command:'*** Begin Patch\n*** Add File: pelizzai/a.md\n+x\n*** End Patch'}).status,0);
});

test('git guard understands unified exec without treating patch contents as commands', () => {
  for (const [executable,args] of [[process.execPath,[join(root, '.claude/hooks/pelizzai-guardrails.mjs')]],
    ['pwsh',['-NoProfile','-File',join(root,'.claude/hooks/pelizzai-guardrails.ps1')]]]) {
  const run = (tool_name, tool_input) => spawnSync(executable, args, {
    input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8',
  });
  assert.equal(run('exec_command', { cmd: 'git reset --hard' }).status, 2);
  assert.equal(run('apply_patch', { command: '*** Begin Patch\n*** Add File: guide.md\n+git reset --hard\n*** End Patch' }).status, 0);
  }
});

// ── Git guard in PowerShell mode (tool_name "PowerShell") ───────────────────────────────────────
// The guard reads a PowerShell command with PowerShell's rules (quotes, backtick escape and
// continuation, here-strings, comments) before the SAME rules run; every other payload keeps the
// text split. Both legs must decide alike, on UTF-8 input too.
const GUARD_LEGS = [
  ['mjs', payload => spawnSync(process.execPath, [join(root, '.claude/hooks/pelizzai-guardrails.mjs')], { input: JSON.stringify(payload), encoding: 'utf8' })],
  ['ps1', payload => spawnSync('pwsh', ['-NoProfile', '-File', join(root, '.claude/hooks/pelizzai-guardrails.ps1')], { input: JSON.stringify(payload), encoding: 'utf8' })],
];
const GUARD_PS_BLOCKED = [
  // kills: a lone & after a word read as part of the statement, so the next statement's --staged
  // suppressed the block of `git restore .`.
  "git restore . & Write-Output '--staged'", 'Write-Output x & git reset --hard',
  // kills: the naive text split, where the newline after a backtick ends the "statement" and the flag loses its git.
  'git push `\n--force origin main', 'git push `\r\n--force origin main', 'git push `\r--force origin main',
  // kills: the naive text read, where a quoted flag keeps its quote and escapes `(^|\s)--hard`.
  "git reset '--hard'", 'git push "--force" origin main', "git clean '-fd'", 'git checkout "."', "git restore '.'",
  "git branch '-D' topic", 'git switch "-C" topic', "git worktree remove '--force' ../topic", "git checkout '-B' topic main",
  // kills: reading smart quotes as ordinary text (and, on the .ps1 leg, decoding stdin with the OEM code page).
  'git reset \u2018--hard\u2019', 'git push \u201C--force\u201D origin main',
  // Backtick escapes and quote fragments inside one word resolve as PowerShell does.
  'git reset --ha`rd', 'git reset --har`d', "git reset --ha'rd'", 'git reset --ha""rd', 'git push --f`orce origin main',
  // Command position: call operator, quoted or escaped command names (also when the raw text never spells "git").
  "& git reset '--hard'", "& 'git' reset --hard", '& "C:\\Program Files\\Git\\cmd\\git.exe" reset --hard', 'g`it reset --hard', "g'i't reset --hard", 'GIT RESET "--hard"',
  // Statements, nesting and the reading rules that must not desynchronize.
  "git status; git reset '--hard'", "git status && git reset '--hard'", "git status | git reset '--hard'", "git status\r\ngit reset '--hard'",
  "if ($true) { git reset '--hard' }", "$(git reset '--hard')", '1..2 | ForEach-Object { git reset --hard }', 'Write-Output "x $(git reset --hard) y"',
  "git commit -m \"it's\"; git reset --hard", "Write-Output 'it''s'; git reset --hard", 'Write-Output "C:\\x\\"; git reset --hard',
  "git commit -m @'\nx\n'@; git reset --hard", "Write-Output @'\n'@\ngit reset --hard", 'git reset <# c #> --hard', "# it's\ngit reset --hard",
  // Interpreters that run an argument as a script: the SAME rules run over its de-quoted text, with the text
  // split (block on doubt). kills: reading the quoted script as one inert value.
  'pwsh -Command "git reset --hard"', "powershell -c 'git push --force origin main'", 'cmd /c "git clean -fd"', "bash -c 'git reset --hard'",
  'Invoke-Expression "git reset --hard"', "iex 'git checkout .'",
  'pwsh -NoProfile -com "git reset --hard"', 'PWSH.EXE -COMMAND "git reset --hard"', '& "C:\\Program Files\\PowerShell\\7\\pwsh.exe" -c "git reset --hard"',
  'pwsh -Command git reset --hard', 'pwsh -NoProfile -Command "git status; git push --force"', "pwsh -c \"pwsh -c 'git push --force origin main'\"",
  'cmd /k "git clean -fd"', 'cmd /c"git clean -fd"', 'CMD.EXE /C "git reset --hard"', "bash -lc 'git reset --hard'", "/usr/bin/sh -c 'git push -f origin main'",
  'iex "git status; git reset --hard"', 'Invoke-Expression -Command "git reset --hard"', "echo hi | bash -c 'git reset --hard'",
  // Round 1, item 1. kills: a command word whose blanks were made inert before the edge blanks were trimmed
  // (Windows drops the space and runs the program: `& "git " reset --hard` is git).
  '& "git " reset --hard', '& " git" reset --hard', '& "pwsh " -c "git reset --hard"', '& "cmd " /c "git reset --hard"', '& "C:\\Program Files\\Git\\cmd\\git.exe " reset --hard',
  // Item 2. kills: an iex that reads only its own arguments (a pipe feeds it, or a parenthesis holds the string),
  // and a pwsh/powershell whose script switch is not in the -Command list.
  '"git reset --hard" | iex', '"git reset --hard" | Invoke-Expression', '"git reset --hard" | Out-String | iex', 'iex("git reset --hard")', 'iex ("git reset --hard")',
  'iex (("git reset --hard"))', 'Invoke-Expression ("git reset --hard")', 'echo "git reset --hard" | bash', 'pwsh -cwa "git reset --hard"', 'pwsh -CommandWithArgs "git reset --hard"',
  'powershell "git reset --hard"', 'powershell -NoProfile "git reset --hard"', 'powershell -NoProfile -ExecutionPolicy Bypass "git reset --hard"', 'POWERSHELL.EXE /cwa "git reset --hard"',
  // Item 3 (user decision 16): the git executors, Start-Process, the sibling shells, wsl, cmd /r and `-c --`.
  'git submodule foreach "git reset --hard"', "git submodule foreach --recursive 'git clean -fd'", 'git rebase -x "git reset --hard" main',
  'git rebase --exec "git push --force" main', 'git rebase --exec="git reset --hard" main', 'git rebase -ix "git clean -fd" main', 'git rebase -x"git reset --hard" main',
  'git bisect run git clean -fd', 'git bisect run sh -c "git reset --hard"',
  'git -c alias.x="!git reset --hard" x', 'git -c alias.nuke="reset --hard" nuke', 'git -C repo -c alias.nuke="!git clean -fd" nuke',
  'git config alias.nuke "!git clean -fd"', 'git config --global alias.nuke "reset --hard"', 'git config --add alias.nuke "!git reset --hard"',
  'Start-Process git -ArgumentList "reset --hard"', 'saps git -ArgumentList "reset","--hard"', "start git -ArgumentList 'push','--force'",
  'Start-Process -FilePath git -ArgumentList "clean -fd" -Wait', 'Start-Process git "reset --hard"', 'Start-Process git -Args "reset --hard"', 'Start-Process git -ArgumentList:"reset --hard"',
  'zsh -c "git reset --hard"', "dash -c 'git clean -fd'", "ksh -c 'git reset --hard'", 'wsl bash -c "git reset --hard"', 'wsl -d Ubuntu sh -c "git clean -fd"',
  'wsl -e git reset --hard', 'wsl --exec git push --force', 'wsl.exe git clean -fd',
  'cmd /r "git clean -fd"', 'bash -c -- "git reset --hard"', "sh -c -- 'git push -f origin main'", 'bash -c -x "git reset --hard"',
  // Round 2, item 1. kills: Start-Process arguments read in order of appearance (the rules need `git` before `reset`, and
  // PowerShell named parameters take any order): the program is -FilePath, or the first positional that is no parameter value.
  'Start-Process -ArgumentList "reset --hard" -FilePath git', 'Start-Process -ArgumentList "reset --hard" git', 'Start-Process -Args "reset --hard" -FilePath git',
  'Start-Process -ArgumentList "push --force origin main" -FilePath "C:\\Program Files\\Git\\cmd\\git.exe"',
  'saps -ArgumentList "reset","--hard" -FilePath git', 'Start-Process -ArgumentList "clean -fd" -Wait git', 'Start-Process -ArgumentList:"reset --hard" -FilePath git',
  'Start-Process -ArgumentList "reset", "--hard" -FilePath git', 'Start-Process -a "reset --hard" -f git', 'start -ArgumentList "push -f" -NoNewWindow -FilePath git',
  'Start-Process -WorkingDirectory C:\\repo -ArgumentList "reset --hard" -FilePath git', 'Start-Process -ArgumentList @("reset","--hard") -FilePath git',
  // Round 2, item 2 (decision 17). kills: an interpreter inside the { } of a pipeline element that reads only its own statement:
  // the scriptblock inherits the text piped into the element ($_).
  '"git reset --hard" | ForEach-Object { iex $_ }', '"git reset --hard" | % { Invoke-Expression $_ }', '"git reset --hard" | ForEach-Object -Process { iex $_ }',
  '"git reset --hard" | ForEach-Object { bash -c $_ }', '"git reset --hard" | % { pwsh -c $_ }', '"git reset --hard" | % { if ($true) { iex $_ } }',
  '"git reset --hard" | % { Write-Output x; iex $_ }', '"git reset --hard" | % { $_ | iex }', '"git push --force" | % { $(iex $_) }',
  '"git status" | % { "git clean -fd" | iex }', 'Write-Output "git clean -fd" | Out-String | % { iex $_ }',
  // Round 3 (decision 16, mechanical). kills: a Start-Process switch missing from the list (it would swallow the next word as its value,
  // and the program, taken as the first positional, would be lost): Verbose (prefix verbo..), Debug (any prefix) and the exact aliases
  // vb, db, nnw, lup, cf, wi. Verified against (Get-Command Start-Process).Parameters on pwsh 7.7.0.
  'Start-Process -Debug -ArgumentList "reset --hard" git', 'Start-Process -d -ArgumentList "reset --hard" git', 'Start-Process -Verbose -ArgumentList "reset --hard" git',
  'Start-Process -Verbo -ArgumentList "reset --hard" git', 'Start-Process -vb -ArgumentList "reset --hard" git', 'Start-Process -db -ArgumentList "reset --hard" git',
  'Start-Process -nnw -ArgumentList "reset --hard" git', 'Start-Process -Lup -ArgumentList "reset --hard" git', 'Start-Process -cf -ArgumentList "reset --hard" git',
  'Start-Process -wi -ArgumentList "reset --hard" git',
  // Round 4 (decision 18). kills: a list of the known Start-Process switches (the reviewer found three more with the real binder:
  // PowerShell accepts prefixes of ALIASES, so -nn and -lu are switches; -wa is the exact alias of the VALUE parameter WarningAction,
  // not a prefix of Wait; and a switch added by a future PowerShell would fail the same way). Start-Process is read WITHOUT a list: every
  // word that is no parameter name and no part of -ArgumentList is a candidate program.
  'Start-Process -nn -ArgumentList "reset --hard" git', 'Start-Process -lu -ArgumentList "reset --hard" git', 'Start-Process -wa SilentlyContinue -ArgumentList "reset --hard" git',
  'Start-Process -FutureSwitch -ArgumentList "reset --hard" git', 'Start-Process -FutureSwitch -ArgumentList "clean -fd" -AnotherOne -FilePath git',
  'Start-Process "reset --hard" -FilePath git', 'Start-Process -FilePath:git -ArgumentList "reset --hard" -FutureSwitch', 'Start-Process -ErrorAction Stop -ArgumentList "push -f" git',
  // Round 5. kills: ONE grouped text polluted by the value of another parameter: the restore rule's exception (`--staged\b`, `-S`) has no
  // left anchor, so a value like --staged or x--staged.txt, or one that holds git (git--staged), turned a destructive `restore .` into a
  // non-match. The canonical script "git <ArgumentList>" (and "<interpreter> <ArgumentList>") has no other word in it.
  'Start-Process git -ArgumentList "restore ." -RedirectStandardOutput:--staged -NoNewWindow -Wait', 'Start-Process git -ArgumentList "restore ." -RedirectStandardOutput x--staged.txt -NoNewWindow -Wait',
  'Start-Process git -ArgumentList "restore ." -RedirectStandardOutput:git--staged',
  'Start-Process bash -ArgumentList "-c","git restore ." -RedirectStandardOutput:--staged', 'Start-Process cmd -ArgumentList "/c git restore ." -RedirectStandardOutput:--staged',
  'Start-Process pwsh -ArgumentList "-c","git restore ." -RedirectStandardOutput:--staged', 'Start-Process wsl -ArgumentList "git restore ." -RedirectStandardOutput:--staged',
  'Start-Process -FilePath C:\\Windows\\System32\\cmd.exe -ArgumentList "/c git restore ." -RedirectStandardOutput:--staged', 'saps zsh -ArgumentList "-c","git restore ." -RedirectStandardError x--staged',
];
const GUARD_PS_ALLOWED = [
  // A lone & after a word ends the statement: the words after it are not flags of the git before it.
  "git status & Write-Host reset '--hard'", "& 'git.exe' status",
  // The contract: a quoted argument WITH whitespace is one value, never a flag or a subcommand.
  'git commit -m "docs: git reset --hard"', 'git log --grep "reset --hard"', "git log --grep 'push --force'", 'git reset "--hard x"',
  'git commit -m "a; git reset --hard"', 'git commit -m "a && git push --force"', "git branch 'my -D branch'", "git commit -m @'\ngit reset --hard\n'@",
  // Not code: comments, and a non-git command that only mentions the text (the POSIX false positive does not exist here).
  'git status # git reset --hard', '<# git reset --hard #> git status', 'Write-Output "git reset --hard"', "Write-Output 'git push --force'",
  // Unchanged rule scope.
  'git push --force-with-lease origin main', 'git push "--force-with-lease" origin main', 'git branch -d merged', "git checkout -- file.txt", 'git status',
  // Interpreters whose script holds no dangerous command.
  'pwsh -Command "git status"', "bash -c 'echo hi'", 'cmd /c echo hi', 'pwsh -NoProfile -File build.ps1', 'bash build.sh', 'iex "Get-Date"', "sh -c 'git log --oneline'",
  // pwsh 7 reads its first positional as a script FILE (checked: "not recognized as the name of a script file"), and
  // -File on powershell 5.1 does the same: neither is a script text.
  'pwsh -NoProfile "git reset --hard"', 'powershell -NoProfile -File build.ps1 "git reset --hard"', 'powershell -f build.ps1', '"Get-Date" | iex',
  // Controls for the git executors, Start-Process and the sibling shells (and a message that only mentions them).
  'git submodule foreach "git status"', 'git submodule update --init', 'git config alias.st status', 'git -c alias.st="status -sb" st', 'git -c core.autocrlf=false status',
  'git rebase -i main', 'git rebase main', 'git bisect start', 'git commit -m "rebase -x \'git reset --hard\'"',
  'Start-Process notepad -ArgumentList "a.txt"', 'saps notepad', 'Start-Process git -ArgumentList "status"', 'zsh -c "echo hi"', 'wsl ls -la', 'cmd /r echo hi', 'bash -c -- "echo hi"',
  // Round 2: the named-parameter forms in any order, and a scriptblock that holds no interpreter.
  'Start-Process -FilePath code -ArgumentList "--wait","README.md"', 'Start-Process git -ArgumentList "status" -NoNewWindow -Wait', 'Start-Process -ArgumentList "a.txt" -FilePath notepad',
  'Start-Process -ArgumentList "status" -Wait git', 'Start-Process -ArgumentList "--hard" -FilePath notepad', 'Start-Process -Verb RunAs -FilePath notepad -ArgumentList "reset --hard"',
  'Get-ChildItem | ForEach-Object { $_.Name }', '"a","b" | % { Write-Output $_ }', '"git status" | % { Write-Output $_ }', 'Get-Content a.txt | % { iex $_ }',
  // Round 3: -Verbose is a switch, -Verb is a value parameter; -Wait ahead of -FilePath.
  'Start-Process -Verbose notepad a.txt', 'Start-Process -Verb RunAs pwsh', 'Start-Process -Wait -FilePath msiexec -ArgumentList "/i","x.msi"',
  // Round 4: no git word among the candidates, or no destructive text among the arguments.
  'start https://example.com', 'start github.com', 'Start-Process -FutureSwitch notepad -ArgumentList "reset --hard"', 'Start-Process -WorkingDirectory C:\\repo -ArgumentList "status" git',
  // Round 5: --staged in the ArgumentList itself keeps the restore allowed, whatever else is on the line.
  'Start-Process git -ArgumentList "restore --staged ." -NoNewWindow', 'Start-Process git -ArgumentList "restore --staged ." -RedirectStandardOutput x.txt',
  'Start-Process bash -ArgumentList "-c","git restore --staged ." -RedirectStandardOutput x.txt',
];
// Known gaps, accepted: PowerShell resolves the command or its flags at run time (a variable), or the
// arguments are splatted; the guard reads neither. Quotes nested more than one level deep inside an
// interpreter's script are not removed again (the script text keeps the inner quote next to the flag).
// Programs that run text the guard has no reading for (ssh, node -e, python -c) are not analysed.
// Flip a row to blocked only if a rule for it is ratified.
const GUARD_PS_GAPS = [
  '$g = "git"; & $g reset --hard', '$f = "--hard"; git reset $f', '$a = @("reset", "--hard"); git @a',
  "pwsh -c \"git reset '--hard'\"", 'iex "git reset `"--hard`""', 'bash -c "git reset \\"--hard\\""',
  'ssh host "git reset --hard"', 'node -e "require(\'child_process\').execSync(\'git reset --hard\')"', 'python -c "import os; os.system(\'git reset --hard\')"',
  // Round 2: the text comes from a variable (the same family as the variable gap above), or from an environment variable that
  // git reads as an alias (`--config-env=alias.<x>=<ENV>`): the value is not in the command.
  '$c = "git reset --hard"; $c | iex', '$c = "git reset --hard"; $c | ForEach-Object { iex $_ }',
  'git --config-env=alias.nuke=NUKE_CMD nuke', 'git --config-env alias.nuke=NUKE_CMD nuke',
  // Round 3: the script arrives through a variable ($_ or $x), not through the text of the pipeline element that feeds it: a method
  // call (not a pipeline element), a foreach statement, and an argument list built from $_.
  '("git reset --hard").ForEach({ iex $_ })', 'foreach ($x in "git reset --hard") { iex $x }',
  '"git reset --hard" | % { Start-Process pwsh -ArgumentList "-c", $_ }',
  // Decision of 2026-12-04 (fix-round limit): one-level quoting inside a Start-Process -ArgumentList string. The canonical
  // "<interpreter> <ArgumentList>" is raw text, so the interpreter's positional word ($0) stays beside the script and turns
  // off the restore rule's --staged exception.
  'Start-Process -FilePath bash -ArgumentList "-c \'git restore . \' --staged" -NoNewWindow -Wait',
];
// A DOCUMENTED FALSE POSITIVE of the pipe extension (fail-closed by design, do NOT narrow it): the text piped into an
// interpreter is read raw, so a pipeline that only MENTIONS a dangerous command is blocked when it feeds one.
const GUARD_PS_FALSE_POSITIVES = [
  'git log --grep "reset --hard" | bash -c "wc -l"', 'Write-Output "git reset --hard" | pwsh -File x.ps1',
  // Decision 18: Start-Process is read without a switch list, so a word that is literally `git` and is not the program (the value of
  // another parameter) still pairs with a destructive -ArgumentList.
  'Start-Process notepad -WorkingDirectory git -ArgumentList "reset --hard"',
  // The value of another parameter can satisfy a rule's target (`.` for restore): the text in order of appearance reads it.
  'Start-Process git -ArgumentList "restore file.txt" -WorkingDirectory .',
];
test('git guard in PowerShell mode: both legs read quoting, continuation and here-strings alike', () => {
  for (const [leg, run] of GUARD_LEGS) {
    for (const [commands, status] of [[GUARD_PS_BLOCKED, 2], [GUARD_PS_ALLOWED, 0], [GUARD_PS_GAPS, 0]]) {
      for (const command of commands) {
        const r = run({ tool_name: 'PowerShell', tool_input: { command } });
        assert.equal(r.status, status, `${leg} ${JSON.stringify(command)}: ${r.stderr}`);
      }
    }
  }
});
test('git guard in PowerShell mode: the documented false positive of the pipe extension stays blocked', () => {
  // Not a bug: the upstream text is read raw (fail-closed). Asserting 2 pins the documented behavior; narrowing it
  // would be a decision for the user, and would also reopen `"git reset --hard" | bash -c ...`-style bypasses.
  for (const [leg, run] of GUARD_LEGS) {
    for (const command of GUARD_PS_FALSE_POSITIVES) {
      const r = run({ tool_name: 'PowerShell', tool_input: { command } });
      assert.equal(r.status, 2, `${leg} ${JSON.stringify(command)} (documented false positive): ${r.stderr}`);
    }
  }
});
test('git guard: payloads without tool_name "PowerShell" keep the text split on both legs', () => {
  // kills: a PowerShell reading leaking into the other payloads (a quoted flag, a backtick continuation).
  for (const [leg, run] of GUARD_LEGS) {
    for (const tool_name of [undefined, 'Bash', 'exec_command']) {
      for (const [command, status] of [
        ['git reset --hard', 2], ['git push -f origin main', 2], ["git reset '--hard'", 0], ['git push `\n--force origin main', 0],
        ['git commit -m "docs: git reset --hard"', 2], ['git status && git reset --hard', 2], ["git status # git reset --hard", 2],
        ['git commit -m "é"; git reset --hard', 2], ['git status', 0],
      ]) {
        const r = run({ tool_name, tool_input: tool_name === 'exec_command' ? { cmd: command } : { command } });
        assert.equal(r.status, status, `${leg} ${tool_name} ${JSON.stringify(command)}: ${r.stderr}`);
      }
    }
  }
});
// ── Git global options are not the subcommand's flags ───────────────────────────────────────────
// What stands between `git` and the subcommand (-C <path>, -c <k=v>, --git-dir ..., --no-pager) belongs to git itself:
// the flags a rule evaluates are the ones AFTER the subcommand. kills: a flag search over the whole segment, which read
// git's own -C as `switch -C` and refused `git -C ../other switch -c new`.
const GUARD_GLOBALS_ALLOWED = [
  'git -C ../other switch -c new', 'git -C ../other status', 'git -c core.quotepath=off switch -c new',
  'git --no-pager -C ../other switch -c new', 'git -C ../a -C b switch -c new', 'git -c core.x=1 -C .. switch -c new',
  'git --git-dir=.git --work-tree=. switch -c new', 'git --git-dir .git --work-tree . switch -c new', 'git --namespace=n --bare status',
  'git -p branch -d merged', 'git -P -C .. checkout -b feature', 'git --no-optional-locks --no-advice --literal-pathspecs status',
  // a value that LOOKS like a subcommand is the value of -C, and the real subcommand is the next word
  'git -C reset status', 'git -C switch status',
  // the "." that is the value of -C is not the target of restore
  'git -C . restore file.txt', 'git -C ../other restore --staged .',
  '/usr/bin/git -C ../other switch -c new',
];
const GUARD_GLOBALS_BLOCKED = [
  'git -C ../other switch -C existing', 'git -C ../other reset --hard', 'git -C ../other push --force origin main', 'git -c x=y clean -fd',
  'git --git-dir=.git --work-tree=. reset --hard', 'git --git-dir .git --work-tree . reset --hard', 'git -C "dir with space" push --force origin main',
  "git -C 'dir with space' reset --hard", 'git -c core.x=1 -C .. push -f', 'git --no-pager branch -D topic', 'git -P branch --delete --force topic',
  'git -C ../other restore .', 'git -C . checkout -f topic', 'git -C ../other worktree remove --force ../topic',
  // the real subcommand sits behind a value that looks harmless, or behind several options
  'git -C status reset --hard', 'git -C a -c b=c --no-pager -C d switch -C x', 'git --bare --no-pager -p reset --hard',
  // fail-closed: an option that is not git's, or a value the guard cannot read as one word, leaves the segment as it was
  'git -C ../x --some-future-option switch -C x', 'git -C ../x --some-future-option reset --hard', 'git -C $d switch -C x', 'git -C $e -C switch -C y z',
  'git -C ../x -- reset --hard',
  // an alias defined by -c keeps being read as before (the PowerShell mode reads its body): dropping the option would hide `reset`
  'git -c alias.nuke=reset nuke --hard', 'git -c alias.nuke=clean nuke -fd', 'git -C ../x -c ALIAS.nuke=reset nuke --hard',
  'git --config-env alias.nuke=reset nuke --hard',
  // only the first git word is read: a later one never hides what the first one runs
  'git switch git -C x HEAD', 'echo git -C a switch -C y',
];
// Only in POSIX mode (no tool_name): the text split reads the words, so a command prefix is fine and a backslash or an open quote is not.
const GUARD_GLOBALS_POSIX_ALLOWED = [
  'sudo git -C ../other switch -c new', 'GIT_TERMINAL_PROMPT=0 git -C ../other switch -c new', 'env A=b git -c core.x=1 switch -c new',
];
const GUARD_GLOBALS_POSIX_BLOCKED = [
  // a backslash can escape a blank, so the words may shift: nothing is dropped
  'git -C a\\ -C switch -C x y', 'git -C C:\\repo\\ reset status --hard', 'git -C "unterminated switch -C x',
  // the first word that holds `git` is read (here the user name); the second git is not normalized
  'sudo -u git git -C a -C switch -C x y',
  // decision 20: documented fail-closed false positive. In POSIX mode and in script text the value of a global option is dropped only
  // when it is a simple word (plain characters, no quote at all): a quoted value is not removable.
  'git -C "dir with space" switch -c new', "git -C 'dir with space' switch -c new",
  // kills: a global-option value read with quote semantics by a prefix that parses the text AGAIN (eval, watch, ssh, wsl, parallel):
  // the quoted value ". reset --hard" is the path for the first reading and three words for the second.
  'eval git -C ". reset --hard" HEAD', 'eval git --namespace "x clean -fd -e" .', "eval git -C '.${IFS}reset' HEAD --hard",
  'time eval git -C ". reset --hard" HEAD', 'builtin eval git -C ". reset --hard" HEAD', 'watch git -C ". reset --hard" HEAD',
  'ssh host git -C ". reset --hard" HEAD', "wsl git -C '. reset --hard' HEAD", "parallel git -C '. reset --hard' HEAD ::: 1",
];
// Only in PowerShell mode: the lexer has already removed quotes and continuations, a word keeps its blanks or becomes one value.
const GUARD_GLOBALS_PS_ALLOWED = [
  'git -C C:\\repo\\ switch -c new', "git -C 'C:\\Users\\Foo Bar\\repo' switch -c new", 'git -C "C:\\Users\\Foo Bar\\repo" status', "git '-C' ../x switch -c new",
  'git -C ../x `\n  -c core.x=1 `\n  switch -c new', '& git -C ../x switch -c new', '& "C:\\Program Files\\Git\\cmd\\git.exe" -C ../x switch -c new', 'git.exe -C ../x switch -c new',
  'git -c "core.x=a b" switch -c new', 'git -C ../x status; git -C ../y switch -c new', 'git -C a\\ -C switch -C x y',
  // the MAIN command is lexed: a quoted value is one argument that PowerShell hands to git as it is (decision 20 keeps this)
  'git -C "dir with space" switch -c new', "git -C 'dir with space' switch -c new",
  'pwsh -c "git -C ../x switch -c new"', "bash -c 'git -C ../x switch -c new'",
];
const GUARD_GLOBALS_PS_BLOCKED = [
  'git -C C:\\repo\\ switch -C topic', 'git -C C:\\repo\\ reset status --hard', "git -C 'C:\\Users\\Foo Bar\\repo' reset --hard", 'git -C "C:\\Users\\Foo Bar\\repo" push --force origin main',
  "git '-C' ../x switch '-C' topic", 'git -C ../x `\n  switch -C topic', 'git -C ../x `\n  reset --hard', '& git -C ../x reset --hard', '& "C:\\Program Files\\Git\\cmd\\git.exe" -C ../x reset --hard',
  'git -c "core.x=a b" -C ../x push --force', 'git -C ../x status; git -C ../y switch -C topic',
  'pwsh -c "git -C ../x switch -C topic"', "bash -c 'git -C ../x reset --hard'", 'pwsh -c "git -C C:\\repo\\ reset status --hard"',
  'bash -c "git -C a\\ -C switch -C x y"',
  // kills: script text (cmd, Start-Process, bash -c) read with POSIX quote semantics: the quoted value holds the real subcommand
  // for the interpreter that parses the text again.
  `cmd /c "git --namespace 'x clean -fd -e' ."`, `Start-Process cmd -ArgumentList "/c git --namespace 'x clean -fd -e' ."`,
  `bash -c "eval git -C '. reset --hard' HEAD"`, `cmd /c "git -C '. reset --hard' HEAD"`, `wsl git -C '. reset --hard' HEAD`,
  // the value is a variable, an escaped blank, an empty word or a subexpression: the words can shift at run time, so nothing is dropped
  'git -C $env:X -C switch -C y z', 'git -C (Get-Location) switch -C x', 'git -C a` -C switch -C x y', "git -C '' -C switch -C x y",
  'git -c alias.nuke=reset nuke --hard', 'git -c alias.x="!git reset --hard" x',
];
// pwsh costs a process start per payload, so these ~300 payloads run through a small pool instead of one after the other.
function runGuardAsync(leg, payload) {
  const [executable, args] = leg === 'mjs'
    ? [process.execPath, [join(root, '.claude/hooks/pelizzai-guardrails.mjs')]]
    : ['pwsh', ['-NoProfile', '-File', join(root, '.claude/hooks/pelizzai-guardrails.ps1')]];
  return new Promise((done) => {
    const child = spawn(executable, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    // A hung process must fail the test (status null), not hang it.
    const timer = setTimeout(() => { stderr += 'timeout after 60 s'; child.kill('SIGKILL'); }, 60000);
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { clearTimeout(timer); done({ status: null, stderr: String(error) }); });
    child.on('close', (status) => { clearTimeout(timer); done({ status, stderr }); });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}
test('git guard: git global options are not the subcommand flags, on both legs and both modes', async () => {
  const jobs = [];
  for (const [leg] of GUARD_LEGS) {
    for (const [tool_names, lists] of [
      [[undefined, 'PowerShell'], [[GUARD_GLOBALS_ALLOWED, 0], [GUARD_GLOBALS_BLOCKED, 2]]],
      [[undefined], [[GUARD_GLOBALS_POSIX_ALLOWED, 0], [GUARD_GLOBALS_POSIX_BLOCKED, 2]]],
      [['PowerShell'], [[GUARD_GLOBALS_PS_ALLOWED, 0], [GUARD_GLOBALS_PS_BLOCKED, 2]]],
    ]) {
      for (const tool_name of tool_names) {
        for (const [commands, status] of lists) {
          for (const command of commands) jobs.push({ leg, tool_name, command, status });
        }
      }
    }
  }
  const failures = [];
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const r = await runGuardAsync(job.leg, { tool_name: job.tool_name, tool_input: { command: job.command } });
      if (r.status !== job.status) failures.push(`${job.leg} ${job.tool_name} ${JSON.stringify(job.command)}: expected ${job.status}, got ${r.status} ${r.stderr}`);
    }
  };
  // One pwsh per core at most: on a small runner (macOS has 3 cores) eight cold pwsh starts in parallel can pass the 60 s timeout.
  await Promise.all(Array.from({ length: Math.max(2, Math.min(8, availableParallelism())) }, worker));
  assert.deepEqual(failures, []);
});
test('git guard: a denial behind git global options prints the same text on both legs', () => {
  for (const tool_name of [undefined, 'PowerShell']) {
    for (const command of ['git -C ../other reset --hard', 'git -c x=y clean -fd', 'git -C ../other switch -C existing']) {
      const [a, b] = GUARD_LEGS.map(([, run]) => run({ tool_name, tool_input: { command } }));
      assert.equal(a.status, 2, a.stderr);
      assert.equal(b.status, 2, b.stderr);
      assert.equal(b.stderr.replace(/\r\n/g, '\n'), a.stderr.replace(/\u2019/g, "'").replace(/\u2014/g, '-'), `stderr parity for ${JSON.stringify(command)}`);
    }
  }
});
test('git guard in PowerShell mode: both legs print the same denial', () => {
  // Compared as printed; the only normalization is the typographic apostrophe and em dash the .mjs rule
  // text carries (the .ps1 keeps its messages ASCII on purpose).
  for (const command of ["git reset '--hard'", 'git push `\n--force origin main', 'git branch "-D" topic']) {
    const [a, b] = GUARD_LEGS.map(([, run]) => run({ tool_name: 'PowerShell', tool_input: { command } }));
    assert.equal(a.status, 2, a.stderr);
    assert.equal(b.status, 2, b.stderr);
    assert.ok(a.stderr.length > 0);
    assert.equal(b.stderr.replace(/\r\n/g, '\n'), a.stderr.replace(/\u2019/g, "'").replace(/\u2014/g, '-'), `stderr parity for ${JSON.stringify(command)}`);
  }
});

test('git guard in PowerShell mode: both legs decide alike on zero-width characters and on a BOM-prefixed payload', () => {
  // kills: the .ps1 comparing command names with -ceq (culture-aware: U+FEFF is ignorable, so "iex﻿" -ceq "iex"
  // is True and the .ps1 leg blocks what the .mjs leg allows); and a StreamReader that strips a UTF-8 BOM the
  // .mjs leg keeps (JSON.parse then fails and the payload is allowed), which made the legs disagree.
  const spell = ['﻿iex \'git reset --hard\'', 'iex﻿ \'git reset --hard\'', "pwsh﻿ -c 'git reset --hard'", "bash﻿ -c 'git reset --hard'", "git﻿ reset --hard", 'git push ​--force'];
  for (const command of spell) {
    const [a, b] = GUARD_LEGS.map(([, run]) => run({ tool_name: 'PowerShell', tool_input: { command } }));
    assert.equal(b.status, a.status, `${JSON.stringify(command)}: mjs=${a.status} ps1=${b.status}`);
  }
  for (const tool_name of ['PowerShell', 'Bash']) {
    const raw = '﻿' + JSON.stringify({ tool_name, tool_input: { command: 'git reset --hard' } });
    const legs = [
      spawnSync(process.execPath, [join(root, '.claude/hooks/pelizzai-guardrails.mjs')], { input: raw, encoding: 'utf8' }),
      spawnSync('pwsh', ['-NoProfile', '-File', join(root, '.claude/hooks/pelizzai-guardrails.ps1')], { input: raw, encoding: 'utf8' }),
    ];
    assert.equal(legs[0].status, 0, `mjs ${tool_name}: ${legs[0].stderr}`);
    assert.equal(legs[1].status, legs[0].status, `ps1 ${tool_name} decides as the .mjs leg on a BOM payload: ${legs[1].stderr}`);
  }
});

test('PowerShell writegate reads native Codex patch and exec payloads', t => {
  const dir=fixture(t);
  const run=(tool_name,tool_input)=>spawnSync('pwsh',['-NoProfile','-File',join(root,'.claude/hooks/pelizzai-writegate.ps1')],{
    cwd:dir,input:JSON.stringify({cwd:dir,tool_name,tool_input}),encoding:'utf8',
  });
  for (const header of ['*** Add File: $HOME.ts','*** Update File: pelizzai/note.md\n*** Move to: src/note.md','*** Delete File: src/note.md']) {
    const result=run('apply_patch',{command:`*** Begin Patch\n${header}\n*** End Patch`});
    assert.equal(result.status,2,result.stderr);
    assert.match(result.stderr,/review this hook in your platform's hook settings/);
    assert.doesNotMatch(result.stderr,/\.claude\/settings\.json/);
  }
  assert.equal(run('exec_command',{cmd:'Set-Content -LiteralPath src/a.ts -Value x',workdir:dir}).status,2);
});
test('Codex registration is idempotent, preserves other hooks, checks event and matcher', t => {
  const dir = fixture(t);
  cpSync(join(root, '.claude/hooks'), join(dir, '.claude/hooks'), { recursive: true });
  mkdirSync(join(dir, '.codex'), { recursive: true });
  const manifest = join(dir, '.codex/hooks.json');
  const other = { matcher: 'Bash', hooks: [{ type: 'command', command: 'echo unrelated' }] };
  writeFileSync(manifest, JSON.stringify({ hooks: { PreToolUse: [other] } }));
  const run = (...args) => spawnSync(process.execPath, [join(root, 'scripts/install-hooks.mjs'), '--project', dir, '--platform', 'codex', ...args], { encoding: 'utf8' });
  assert.equal(run('--only', 'writegate').status, 0);
  const installed = readFileSync(manifest, 'utf8');
  assert.equal(run('--only', 'writegate').status, 0);
  assert.equal(readFileSync(manifest, 'utf8'), installed);
  assert.equal(run('--check', '--only', 'writegate').status, 0);
  const config = JSON.parse(installed);
  assert.deepEqual(config.hooks.PreToolUse[0].hooks[0], other.hooks[0]);
  const legacy=JSON.parse(installed);
  for(const group of legacy.hooks.PreToolUse) for(const handler of group.hooks) {
    if(handler.command.includes('pelizzai-writegate.mjs')) handler.command=`node "${dir.replace(/\\/g,'/')}/.claude/hooks/pelizzai-writegate.mjs"`;
  }
  writeFileSync(manifest,JSON.stringify(legacy));
  assert.equal(run('--check','--only','writegate').status,1);
  assert.equal(run('--only','writegate').status,0);
  assert.equal(readFileSync(manifest,'utf8'),installed);
  config.hooks.PreToolUse.find(x => x.matcher === 'apply_patch').matcher = 'NeverRuns';
  writeFileSync(manifest, JSON.stringify(config));
  assert.equal(run('--check').status, 1);
  assert.equal(run('--check', '--only', 'writegate').status, 1);
  assert.equal(run('--remove', '--only', 'writegate').status, 0);
  assert.deepEqual(JSON.parse(readFileSync(manifest)).hooks.PreToolUse, [other]);
});

test('Codex commands survive another checkout and a nested session cwd',t=>{
  const dir=fixture(t), other=join(fixture(t),`checkout é $x %PATH%${process.platform==='win32'?'':' '}`);mkdirSync(other);
  assert.equal(spawnSync('git',['init','-b','main'],{cwd:other}).status,0);
  cpSync(join(root,'.claude/hooks'),join(dir,'.claude/hooks'),{recursive:true});
  const result=spawnSync(process.execPath,[join(root,'scripts/install-hooks.mjs'),'--project',dir,'--platform','codex','--only','guardrails'],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const command=JSON.parse(readFileSync(join(dir,'.codex/hooks.json'),'utf8')).hooks.PreToolUse[0].hooks[0].command;
  assert.ok(!command.includes(dir.replace(/\\/g,'/')),'registration must not embed its original checkout');
  const nested=join(other,'sub pasta é $x %PATH%');mkdirSync(nested);
  mkdirSync(join(other,'.claude/hooks'),{recursive:true});
  writeFileSync(join(other,'.claude/hooks/pelizzai-guardrails.mjs'),"import {readFileSync} from 'node:fs'; console.log('RELOCATED:'+JSON.parse(readFileSync(0,'utf8')).marker); process.exitCode=2;\n");
  const run=process.platform==='win32'
    ? spawnSync('pwsh',['-NoProfile','-NonInteractive','-Command',command+'; exit $LASTEXITCODE'],{cwd:nested,input:'{"marker":"stdin-preserved"}',encoding:'utf8'})
    : spawnSync('sh',['-c',command],{cwd:nested,input:'{"marker":"stdin-preserved"}',encoding:'utf8'});
  assert.equal(run.status,2,run.stderr);
  assert.match(run.stdout,/RELOCATED:stdin-preserved/);
});

test('Codex installation needs the Git root; check/remove remain available without Git',t=>{
  const dir=fixture(t), nested=join(dir,'nested');mkdirSync(nested);
  cpSync(join(root,'.claude/hooks'),join(nested,'.claude/hooks'),{recursive:true});
  const run=(...args)=>spawnSync(process.execPath,[join(root,'scripts/install-hooks.mjs'),'--project',nested,'--platform','codex',...args],{encoding:'utf8'});
  assert.equal(run().status,1);
  assert.match(run().stderr,/Git root/);
  assert.equal(existsSync(join(nested,'.codex/hooks.json')),false);
  assert.equal(run('--check').status,0);
  assert.equal(run('--remove').status,0);
});

test('real advisory hooks find the root memory from a nested session',t=>{
  const dir=fixture(t,process.platform==='win32'?'':'checkout '), nested=join(dir,'src/nested');mkdirSync(nested,{recursive:true});
  mkdirSync(join(dir,'pelizzai/data'),{recursive:true});
  writeFileSync(join(dir,'pelizzai/domain-skills.md'),'# Catalog\n');
  writeFileSync(join(dir,'pelizzai/data/state.md'),'- slug: active-fixture\n- phase: exec\n');
  writeFileSync(join(dir,'pelizzai/data/review-domain-skills.md'),'last-review: 2000-01-01\nlast-full-scan: 2000-01-01\n');
  const state=join(dir,'pelizzai/data/.cadence-state.json');
  const input=JSON.stringify({cwd:nested});
  cpSync(join(root,'.claude/hooks'),join(dir,'.claude/hooks'),{recursive:true});
  const install=spawnSync(process.execPath,[join(root,'scripts/install-hooks.mjs'),'--project',dir,'--platform','codex','--only','session-start,cadence'],{encoding:'utf8'});
  assert.equal(install.status,0,install.stderr);
  const settings=JSON.parse(readFileSync(join(dir,'.codex/hooks.json'),'utf8'));
  for(const [name,event] of [['session-start','SessionStart'],['cadence','UserPromptSubmit']]) {
    const command=settings.hooks[event][0].hooks[0].command;
    const variants=[process.platform==='win32'?['pwsh',['-NoProfile','-Command',command+'; exit $LASTEXITCODE']]:['sh',['-c',command]],
      ['pwsh',['-NoProfile','-File',join(dir,`.claude/hooks/pelizzai-${name}.ps1`)]]];
    for(const [executable,args] of variants) {
      writeFileSync(state,'{"count":9,"snoozeUntil":0}');
      const result=spawnSync(executable,args,{cwd:nested,input,encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);
      if(name==='session-start') {
        assert.match(result.stdout,/ACTIVE task.*active-fixture/);
        assert.doesNotMatch(result.stdout,/no domain-skill catalog/);
      } else {
        assert.match(result.stdout,/PelizzAI \(cadence\)/);
        assert.equal(JSON.parse(readFileSync(state,'utf8').replace(/^\uFEFF/,'')).count,10);
      }
      assert.equal(existsSync(join(nested,'pelizzai')),false);
    }
  }
});

test('PowerShell advisory root discovery times out and preserves the original memory directory',t=>{
  const dir=fixture(t), bin=join(dir,'fake-bin'), pidFile=join(dir,'fake-git.pid');
  mkdirSync(bin);mkdirSync(join(dir,'pelizzai/data'),{recursive:true});
  writeFileSync(join(dir,'pelizzai/domain-skills.md'),'# Catalog\n');
  writeFileSync(join(dir,'pelizzai/data/state.md'),'- slug: timeout-fixture\n- phase: exec\n');
  writeFileSync(join(dir,'pelizzai/data/review-domain-skills.md'),'last-review: 2000-01-01\n');
  if(process.platform==='win32') {
    const source=join(bin,'SlowGit.cs'), executable=join(bin,'git.exe');
    writeFileSync(source,'public class SlowGit { public static void Main() { System.IO.File.WriteAllText(System.Environment.GetEnvironmentVariable("PELIZZAI_TEST_PID"), System.Diagnostics.Process.GetCurrentProcess().Id.ToString()); System.Threading.Thread.Sleep(30000); } }');
    const build=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "Add-Type -TypeDefinition ([IO.File]::ReadAllText($env:PELIZZAI_TEST_SOURCE)) -OutputAssembly $env:PELIZZAI_TEST_BINARY -OutputType ConsoleApplication"],
      {encoding:'utf8',env:{...process.env,PELIZZAI_TEST_SOURCE:source,PELIZZAI_TEST_BINARY:executable}});
    assert.equal(build.status,0,build.stderr);assert.ok(existsSync(executable));
  } else {
    const executable=join(bin,'git');
    writeFileSync(executable,'#!/bin/sh\necho "$$" > "$PELIZZAI_TEST_PID"\nexec sleep 30\n');
    chmodSync(executable,0o755);
  }
  const env={...process.env,PELIZZAI_TEST_PID:pidFile};
  const pathKey=Object.keys(env).find(key=>key.toLowerCase()==='path');
  env[pathKey]=`${bin}${delimiter}${env[pathKey]}`;
  for(const name of ['session-start','cadence']) {
    if(existsSync(pidFile))rmSync(pidFile);
    const state=join(dir,'pelizzai/data/.cadence-state.json');
    writeFileSync(state,'{"count":0,"snoozeUntil":0}');
    const result=spawnSync('pwsh',['-NoProfile','-File',join(root,`.claude/hooks/pelizzai-${name}.ps1`)],
      {cwd:dir,input:JSON.stringify({cwd:dir}),encoding:'utf8',env,timeout:12000});
    const pid=existsSync(pidFile)?Number(readFileSync(pidFile,'utf8').trim()):null;
    try {
      assert.ok(pid>0,'The slow Git fixture must actually run');
      assert.equal(result.error,undefined,`${name} exceeded the outer timeout`);
      assert.equal(result.status,0,result.stderr);
      assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH','The timed-out Git process must be terminated');
      if(name==='session-start')assert.match(result.stdout,/ACTIVE task.*timeout-fixture/);
      else assert.equal(JSON.parse(readFileSync(state,'utf8')).count,1);
    } finally {
      if(pid)try{process.kill(pid);}catch(error){if(error.code!=='ESRCH')throw error;}
    }
  }
});

test('cadence reads each ledger date from the label own line, using the real ledger template',t=>{
  const dir=fixture(t);mkdirSync(join(dir,'pelizzai/data'),{recursive:true});
  const local=offset=>{const d=new Date();d.setDate(d.getDate()+offset);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
  // The model header cites both labels (without a date) above the real fields. A review dated today
  // plus a full scan dated 30 days ago must report ONLY the stale scan; reading the scan date from
  // the review line (or from any later line) would stay silent.
  const template=readFileSync(join(root,'.claude/skills/pelizzai-skill-lab/templates/review-domain-skills.md'),'utf8');
  const dates=[local(0),local(-30)];
  const ledger=template.replace('- **last-review:** <YYYY-MM-DD>',`- **last-review:** ${dates[0]}`).replace('- **last-full-scan:** <YYYY-MM-DD>',`- **last-full-scan:** ${dates[1]}`);
  assert.ok(ledger.includes(`last-review:** ${dates[0]}`)&&ledger.includes(`last-full-scan:** ${dates[1]}`),'the template fields were not replaced');
  const ledgerPath=join(dir,'pelizzai/data/review-domain-skills.md'), state=join(dir,'pelizzai/data/.cadence-state.json');
  for(const [eol,content] of [['LF',ledger],['CRLF',ledger.replace(/\n/g,'\r\n')]]) {
    writeFileSync(ledgerPath,content);
    for(const [executable,args] of [[process.execPath,[join(root,'.claude/hooks/pelizzai-cadence.mjs')]],['pwsh',['-NoProfile','-File',join(root,'.claude/hooks/pelizzai-cadence.ps1')]]]) {
      writeFileSync(state,'{"count":9,"snoozeUntil":0}');
      const result=spawnSync(executable,args,{cwd:dir,input:JSON.stringify({cwd:dir}),encoding:'utf8'});
      const label=`${eol} ${args[args.length-1]}`;
      assert.equal(result.status,0,`${label}: ${result.stderr}`);
      const context=JSON.parse(result.stdout||'{}').hookSpecificOutput?.additionalContext||'';
      assert.match(context,/^PelizzAI \(cadence\): (29|30|31) day\(s\) since the last full repo-scan\. /,`${label}: ${result.stdout}`);
    }
  }
});

// -- Claude Code installer: the shell hooks cover BOTH the Bash and the PowerShell tools. --
const SHELL_MATCHER = 'Bash|PowerShell';
const WRITE_MATCHER = 'Write|Edit|MultiEdit|NotebookEdit';
const hookName = command => /pelizzai-([\w-]+)\.mjs/.exec(command ?? '')?.[1] ?? null;
function installerProject(t) {
  const dir = fixture(t);
  cpSync(join(root, '.claude/hooks'), join(dir, '.claude/hooks'), { recursive: true });
  const settingsPath = join(dir, '.claude/settings.json');
  const installer = (...args) => spawnSync(process.execPath, [join(root, 'scripts/install-hooks.mjs'), '--project', dir, ...args], { encoding: 'utf8' });
  const readSettings = () => JSON.parse(readFileSync(settingsPath, 'utf8'));
  const pelizzaiIds = group => (group.hooks ?? []).map(handler => hookName(handler.command)).filter(Boolean).sort();
  return { dir, settingsPath, installer, readSettings, pelizzaiIds };
}
// An install as written before PowerShell coverage: the shell group had matcher `Bash` only.
function oldStyleSettings(userHooks = []) {
  const command = name => `node "$CLAUDE_PROJECT_DIR/.claude/hooks/pelizzai-${name}.mjs"`;
  return {
    permissions: { deny: ['Bash(rm -rf:*)'] },
    hooks: {
      PreToolUse: [
        { matcher: 'Bash', hooks: [{ type: 'command', command: command('guardrails') }, { type: 'command', command: command('writegate') }, ...userHooks] },
        { matcher: WRITE_MATCHER, hooks: [{ type: 'command', command: command('writegate') }] },
      ],
      UserPromptSubmit: [{ hooks: [{ type: 'command', command: command('cadence') }] }],
      SessionStart: [{ matcher: 'startup|resume|clear|compact', hooks: [{ type: 'command', command: command('session-start') }] }],
    },
  };
}

test('Claude install registers the shell hooks for Bash and PowerShell; the write group is unchanged', t => {
  // kills: a shell matcher that does not cover PowerShell (the PowerShell modes would never run)
  const { installer, readSettings, pelizzaiIds, settingsPath } = installerProject(t);
  const result = installer();
  assert.equal(result.status, 0, result.stderr);
  const groups = readSettings().hooks.PreToolUse;
  const shell = groups.filter(group => group.matcher === SHELL_MATCHER);
  assert.equal(shell.length, 1);
  assert.deepEqual(pelizzaiIds(shell[0]), ['guardrails', 'writegate']);
  assert.equal(groups.some(group => group.matcher === 'Bash'), false, 'no PelizzAI group is left on the bare Bash matcher');
  const write = groups.filter(group => group.matcher === WRITE_MATCHER);
  assert.equal(write.length, 1);
  assert.deepEqual(pelizzaiIds(write[0]), ['writegate']);
  assert.equal((readFileSync(settingsPath, 'utf8').match(/pelizzai-(?:guardrails|writegate|cadence|session-start)\.mjs/g) ?? []).length, 5);
  assert.equal(installer('--check').status, 0);
});

test('Claude --check on an old install (matcher Bash) fails and names the missing coverage and the fix', t => {
  // kills: --check that accepts a Bash-only registration, or fails without saying how to fix it
  const { dir, installer, settingsPath } = installerProject(t);
  mkdirSync(join(settingsPath, '..'), { recursive: true });
  writeFileSync(settingsPath, JSON.stringify(oldStyleSettings()));
  const result = installer('--check');
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /guardrails: missing coverage for PreToolUse\/Bash\|PowerShell/);
  assert.match(result.stderr, /writegate: missing coverage for PreToolUse\/Bash\|PowerShell/);
  assert.match(result.stderr, /again with the same accepted hooks, including guardrails, writegate/);
  // The fix names the project that was checked, so running it from elsewhere still reaches that project.
  assert.ok(result.stderr.includes(`--project set to the path ${resolve(dir)}, quoted when it has spaces`), result.stderr);
  // The fix keeps the accepted set: --only with the ids already installed, never a bare reinstall that adds the rest.
  assert.match(result.stderr, /pass --only [a-z,-]*guardrails[a-z,-]*writegate/);
  // After migrating only the guardrails, the hint names the one still uncovered: the writegate.
  assert.equal(installer('--only', 'guardrails').status, 0);
  const partial = installer('--check');
  assert.equal(partial.status, 1, partial.stdout);
  assert.doesNotMatch(partial.stderr, /guardrails: missing coverage/);
  assert.match(partial.stderr, /writegate: missing coverage/);
  assert.match(partial.stderr, /again with the same accepted hooks, including writegate: pass --only /);
});

test('Claude reinstall migrates in place: no duplicate PelizzAI handler, the user handler stays in the Bash group', t => {
  // kills: a migration that duplicates a handler, or that carries the user's handler along
  const { installer, readSettings, pelizzaiIds, settingsPath } = installerProject(t);
  const user = { type: 'command', command: 'echo user-shell-audit' };
  mkdirSync(join(settingsPath, '..'), { recursive: true });
  writeFileSync(settingsPath, JSON.stringify(oldStyleSettings([user])));
  assert.equal(installer('--check').status, 1);
  const result = installer();
  assert.equal(result.status, 0, result.stderr);
  const settings = readSettings();
  const groups = settings.hooks.PreToolUse;
  const bash = groups.filter(group => group.matcher === 'Bash');
  assert.equal(bash.length, 1);
  assert.deepEqual(bash[0].hooks, [user], 'the Bash group survives with only the user handler');
  const shell = groups.filter(group => group.matcher === SHELL_MATCHER);
  assert.equal(shell.length, 1);
  assert.deepEqual(pelizzaiIds(shell[0]), ['guardrails', 'writegate']);
  assert.equal(shell[0].hooks.some(handler => handler.command === user.command), false, 'the user handler is not carried to the new group');
  assert.equal((readFileSync(settingsPath, 'utf8').match(/pelizzai-(?:guardrails|writegate|cadence|session-start)\.mjs/g) ?? []).length, 5);
  assert.deepEqual(settings.permissions, { deny: ['Bash(rm -rf:*)'] });
  assert.equal(installer('--check').status, 0);
  const again = readFileSync(settingsPath, 'utf8');
  assert.equal(installer().status, 0);
  assert.equal(readFileSync(settingsPath, 'utf8'), again, 'a second reinstall changes nothing');
});

test('Claude reinstall removes the Bash group that only PelizzAI handlers occupied', t => {
  // kills: an empty leftover Bash group after the migration
  const { installer, readSettings, settingsPath } = installerProject(t);
  mkdirSync(join(settingsPath, '..'), { recursive: true });
  writeFileSync(settingsPath, JSON.stringify(oldStyleSettings()));
  assert.equal(installer().status, 0);
  assert.equal(readSettings().hooks.PreToolUse.some(group => group.matcher === 'Bash'), false);
});

test('Claude --remove clears the PelizzAI registration in both matcher forms and leaves user handlers alone', t => {
  // kills: a removal that leaves the old or the new form behind, or that touches a user handler
  const { installer, readSettings, settingsPath } = installerProject(t);
  const user = { type: 'command', command: 'echo user-shell-audit' };
  mkdirSync(join(settingsPath, '..'), { recursive: true });
  writeFileSync(settingsPath, JSON.stringify(oldStyleSettings([user])));
  assert.equal(installer('--remove').status, 0);
  assert.deepEqual(readSettings().hooks, { PreToolUse: [{ matcher: 'Bash', hooks: [user] }] });
  writeFileSync(settingsPath, JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [user] }] } }));
  assert.equal(installer().status, 0);
  assert.equal(installer('--remove').status, 0);
  assert.deepEqual(readSettings().hooks, { PreToolUse: [{ matcher: 'Bash', hooks: [user] }] });
});

test('Codex matchers stay exactly Bash and apply_patch', t => {
  // kills: the PowerShell widening leaking into the Codex registration
  const dir = fixture(t);
  cpSync(join(root, '.claude/hooks'), join(dir, '.claude/hooks'), { recursive: true });
  const result = spawnSync(process.execPath, [join(root, 'scripts/install-hooks.mjs'), '--project', dir, '--platform', 'codex'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const matchers = JSON.parse(readFileSync(join(dir, '.codex/hooks.json'), 'utf8')).hooks.PreToolUse.map(group => group.matcher).sort();
  assert.deepEqual(matchers, ['Bash', 'apply_patch']);
});
