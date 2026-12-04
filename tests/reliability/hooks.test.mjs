import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync, existsSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join, delimiter } from 'node:path';
import { spawnSync } from 'node:child_process';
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
