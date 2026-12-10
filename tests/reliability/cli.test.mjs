import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,existsSync,cpSync,symlinkSync,realpathSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const node=process.execPath;
const HOOKS=['guardrails','writegate','cadence','session-start'];

const run=(script,args,{cwd=root,env}={})=>spawnSync(node,[script,...args],{encoding:'utf8',cwd,env:env??process.env,windowsHide:true});
const sync=(...args)=>run(join(root,'scripts/sync-harness.mjs'),args);

// One pristine consumer per file (the export runs the whole sync); every test works on a copy.
const base=mkdtempSync(join(tmpdir(),'pelizzai-cli-base-'));
test.after(()=>rmSync(base,{recursive:true,force:true}));
const pristine=join(base,'consumer');mkdirSync(pristine);
const exported=sync('--export-consumer',pristine);
assert.equal(exported.status,0,exported.stderr);
const installerFor=project=>run(join(project,'scripts/install-hooks.mjs'),['--project',project]);
const registered=join(base,'registered');cpSync(pristine,registered,{recursive:true});
assert.equal(installerFor(registered).status,0);

function fixture(t,{install=true}={}){
 const dir=mkdtempSync(join(tmpdir(),'pelizzai-cli-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 cpSync(install?registered:pristine,dir,{recursive:true});return dir;
}
const doctor=(project,...extra)=>run(join(project,'scripts/pelizzai.mjs'),['doctor','--json','--project',project,...extra],{cwd:project});
const installerCheck=project=>run(join(project,'scripts/install-hooks.mjs'),['--check','--project',project]);

test('doctor passes on a healthy consumer with the hooks installed',t=>{
 const dir=fixture(t);
 const result=doctor(dir);assert.equal(result.status,0,result.stdout+result.stderr);
 const report=JSON.parse(result.stdout);
 assert.equal(report.ok,true);assert.equal(report.mode,'consumer');assert.deepEqual(report.problems,[]);
 assert.deepEqual(report.hooks.map(h=>h.id),HOOKS);
 for(const hook of report.hooks){
  assert.equal(hook.registered,true,hook.id);
  assert.deepEqual(hook.files,{mjs:{present:true,match:true},ps1:{present:true,match:true}},hook.id);
 }
 assert.equal(report.registration.ok,true);assert.match(report.registration.detail,/OK: PelizzAI hooks in .*settings.json/);assert.match(report.registration.detail,/cadence, guardrails, session-start, writegate/);
 assert.match(report.versions.node,/^\d+\.\d+\.\d+/);assert.match(report.versions.git,/^\d+\.\d+/);
 assert.ok(report.versions.claude===null||typeof report.versions.claude==='string');
});

test('doctor reads the files, not only the installer: a removed hook is a problem the installer check cannot see',t=>{
 const dir=fixture(t);
 rmSync(join(dir,'.claude/hooks/pelizzai-writegate.mjs'));
 assert.equal(installerCheck(dir).status,0,'precondition: the installer check does not look at the files');
 const result=doctor(dir);assert.equal(result.status,1,result.stdout+result.stderr);
 const report=JSON.parse(result.stdout);
 assert.equal(report.ok,false);
 const writegate=report.hooks.find(h=>h.id==='writegate');
 assert.equal(writegate.registered,true);assert.equal(writegate.files.mjs.present,false);
 const problem=report.problems.find(p=>p.code==='hook-file-missing');
 assert.ok(problem,JSON.stringify(report.problems));
 assert.match(problem.message,/writegate/);assert.ok(problem.fix&&!problem.fix.includes('\n'));
 assert.match(problem.fix,/git checkout/);assert.match(problem.fix,/--export-consumer/);
 assert.equal(report.registration.ok,true);
});

test('doctor reads the content, not only the installer: one changed byte is a problem the installer check cannot see',t=>{
 const dir=fixture(t);
 const file=join(dir,'.claude/hooks/pelizzai-cadence.mjs');
 writeFileSync(file,readFileSync(file,'utf8')+';');
 assert.equal(installerCheck(dir).status,0,'precondition: the installer check does not look at the content');
 const result=doctor(dir);assert.equal(result.status,1,result.stdout+result.stderr);
 const report=JSON.parse(result.stdout);
 const cadence=report.hooks.find(h=>h.id==='cadence');
 assert.deepEqual(cadence.files.mjs,{present:true,match:false});
 assert.equal(report.hooks.find(h=>h.id==='guardrails').files.mjs.match,true);
 const problem=report.problems.find(p=>p.code==='hook-modified');
 assert.ok(problem,JSON.stringify(report.problems));assert.match(problem.message,/cadence/);assert.ok(problem.fix);
});

test('a CRLF or BOM copy of a hook still matches the receipt, as it does for the sync',t=>{
 const dir=fixture(t);
 const file=join(dir,'.claude/hooks/pelizzai-guardrails.ps1');
 writeFileSync(file,'\uFEFF'+readFileSync(file,'utf8').replace(/\r?\n/g,'\r\n'));
 assert.equal(doctor(dir).status,0);
});

test('hooks that are not registered are optional: exit 0, listed as optional',t=>{
 const dir=fixture(t,{install:false});
 const result=doctor(dir);assert.equal(result.status,0,result.stdout+result.stderr);
 const report=JSON.parse(result.stdout);
 assert.equal(report.ok,true);assert.ok(report.hooks.every(h=>h.registered===false));
 assert.ok(report.hooks.every(h=>h.files.mjs.match===true));
 const text=run(join(dir,'scripts/pelizzai.mjs'),['doctor','--project',dir],{cwd:dir});
 assert.equal(text.status,0,text.stderr);assert.match(text.stdout,/optional/);
 for(const id of HOOKS) assert.match(text.stdout,new RegExp(id));
});

test('a hook that is not registered and was never delivered is optional, an altered one is not',t=>{
 const dir=fixture(t,{install:false});
 rmSync(join(dir,'.claude/hooks/pelizzai-session-start.ps1'));
 assert.equal(doctor(dir).status,0);
 const file=join(dir,'.claude/hooks/pelizzai-guardrails.mjs');writeFileSync(file,readFileSync(file,'utf8')+'\n// local');
 const result=doctor(dir);assert.equal(result.status,1);
 assert.equal(JSON.parse(result.stdout).problems[0].code,'hook-modified');
});

test('a failing installer check is a problem and carries the installer message',t=>{
 const dir=fixture(t);
 writeFileSync(join(dir,'.claude/settings.json'),'{not json');
 const result=doctor(dir);assert.equal(result.status,1,result.stdout);
 const report=JSON.parse(result.stdout);
 assert.equal(report.registration.ok,false);assert.match(report.registration.detail,/Could not read .*settings.json/);
 assert.match(report.registration.detail,/The file was not changed/,'whitespace folding must not eat letters');
 const failed=report.problems.find(p=>p.code==='registration-check-failed');assert.ok(failed);
 assert.match(failed.message,/The installer check failed: .*The file was not changed/);
});

test('an invalid pelizzai/config.yml is a problem; a valid one is not',t=>{
 const dir=fixture(t,{install:false});
 mkdirSync(join(dir,'pelizzai'));
 writeFileSync(join(dir,'pelizzai/config.yml'),'version: 1\nlimits:\n  depth: 2\n');
 assert.equal(doctor(dir).status,0);
 writeFileSync(join(dir,'pelizzai/config.yml'),'version: 1\nversion: 2\n');
 let result=doctor(dir);assert.equal(result.status,1);
 assert.ok(JSON.parse(result.stdout).problems.some(p=>p.code==='config-invalid'));
 writeFileSync(join(dir,'pelizzai/config.yml'),'- just\n- a list\n');
 result=doctor(dir);assert.equal(result.status,1);
 writeFileSync(join(dir,'pelizzai/config.yml'),'# only a comment\n');
 assert.equal(doctor(dir).status,0);
 writeFileSync(join(dir,'pelizzai/config.yml'),'--- # note\n');
 assert.equal(doctor(dir).status,0);
 for(const text of ['null\n','~\n']){
  writeFileSync(join(dir,'pelizzai/config.yml'),text);
  result=doctor(dir);assert.equal(result.status,1,text);
  assert.ok(JSON.parse(result.stdout).problems.some(p=>p.code==='config-invalid'&&/mapping/.test(p.message)));
 }
 writeFileSync(join(dir,'pelizzai/config.yml'),'key: [unclosed\n');
 result=doctor(dir);assert.equal(result.status,1);
 assert.ok(JSON.parse(result.stdout).problems.every(p=>p.fix&&!p.fix.includes('\n')));
});

test('a missing receipt is reported, not guessed',t=>{
 const dir=fixture(t,{install:false});
 rmSync(join(dir,'scripts/pelizzai-installation.json'));
 const result=doctor(dir);assert.equal(result.status,1);
 const report=JSON.parse(result.stdout);
 assert.ok(report.problems.some(p=>p.code==='receipt-missing'));
 assert.ok(report.hooks.every(h=>h.files.mjs.present===true&&h.files.mjs.match===null));
});

test('in the source repo doctor passes and compares the hooks with dist/',()=>{
 const result=run(join(root,'scripts/pelizzai.mjs'),['doctor','--json']);
 assert.equal(result.status,0,result.stdout+result.stderr);
 const report=JSON.parse(result.stdout);
 assert.equal(report.mode,'source');assert.equal(report.ok,true);
 assert.ok(report.hooks.every(h=>h.files.mjs.match===true&&h.files.ps1.match===true));
});

test('in the source repo a hook that differs from dist/ says dist/ is stale and to run the sync',t=>{
 const dir=mkdtempSync(join(tmpdir(),'pelizzai-cli-source-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 for(const path of ['scripts','dist','.claude/hooks'])cpSync(join(root,path),join(dir,path),{recursive:true});
 const file=join(dir,'.claude/hooks/pelizzai-writegate.mjs');writeFileSync(file,readFileSync(file,'utf8')+'\n// drift');
 const result=run(join(dir,'scripts/pelizzai.mjs'),['doctor','--json','--project',dir],{cwd:dir});
 assert.equal(result.status,1,result.stdout+result.stderr);
 const report=JSON.parse(result.stdout);assert.equal(report.mode,'source');
 const problem=report.problems.find(p=>p.code==='hook-modified');
 assert.match(problem.message,/dist\/ is stale/);assert.match(problem.fix,/sync-harness\.mjs/);
 rmSync(join(dir,'dist'),{recursive:true});
 assert.ok(JSON.parse(run(join(dir,'scripts/pelizzai.mjs'),['doctor','--json','--project',dir],{cwd:dir}).stdout).problems.some(p=>p.code==='receipt-missing'));
});

test('a hook path that leaves the project root through a link is not followed',t=>{
 const dir=fixture(t,{install:false});
 const outside=mkdtempSync(join(tmpdir(),'pelizzai-cli-outside-'));t.after(()=>rmSync(outside,{recursive:true,force:true}));
 const target=join(outside,'secret.mjs');writeFileSync(target,'outside');
 const link=join(dir,'.claude/hooks/pelizzai-cadence.mjs');rmSync(link);
 try{symlinkSync(target,link,'file');}catch(error){t.skip(`links unavailable here: ${error.code}`);return;}
 const result=doctor(dir);assert.equal(result.status,1,result.stdout);
 const report=JSON.parse(result.stdout);
 assert.ok(report.problems.some(p=>p.code==='hook-path-outside-root'&&/cadence/.test(p.message)));
 assert.notEqual(report.hooks.find(h=>h.id==='cadence').files.mjs.match,true);
});

test('the CLI still runs when started through a link to its folder (the entry guard compares real paths)',t=>{
 const dir=mkdtempSync(join(tmpdir(),'pelizzai-cli-link-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const link=join(dir,'scripts-link');
 try{symlinkSync(join(root,'scripts'),link,'junction');}catch(error){t.skip(`links unavailable here: ${error.code}`);return;}
 const unknown=run(join(link,'pelizzai.mjs'),['frobnicate']);
 assert.equal(unknown.status,2,unknown.stdout+unknown.stderr);assert.match(unknown.stderr,/frobnicate/);
 const help=run(join(link,'pelizzai.mjs'),['--help']);assert.equal(help.status,0);assert.match(help.stdout,/doctor/);
 const healthy=run(join(link,'pelizzai.mjs'),['doctor','--json','--project',root]);
 assert.equal(healthy.status,0,healthy.stderr);assert.equal(JSON.parse(healthy.stdout).mode,'source');
});

test('settings that leave the project root through a link are reported, never read, and the installer is not run on them',t=>{
 const dir=fixture(t);
 const outside=mkdtempSync(join(tmpdir(),'pelizzai-cli-outside-'));t.after(()=>rmSync(outside,{recursive:true,force:true}));
 const settings=join(dir,'.claude/settings.json');const target=join(outside,'settings.json');
 writeFileSync(target,readFileSync(settings));rmSync(settings);
 try{symlinkSync(target,settings,'file');}catch(error){t.skip(`links unavailable here: ${error.code}`);return;}
 rmSync(join(dir,'.claude/hooks/pelizzai-writegate.mjs'));
 const result=doctor(dir);assert.equal(result.status,1,result.stdout+result.stderr);
 const report=JSON.parse(result.stdout);
 const problem=report.problems.find(p=>p.code==='settings-outside-root');
 assert.ok(problem,JSON.stringify(report.problems));assert.ok(problem.fix&&!problem.fix.includes('\n'));
 assert.ok(report.hooks.every(h=>h.registered===false));
 assert.equal(report.registration.ok,false);assert.match(report.registration.detail,/outside the project root/);
 assert.doesNotMatch(report.registration.detail,/PelizzAI hooks in/);
});

test('an unreadable hook path (a directory) is a problem with a report, not a crash',t=>{
 const dir=fixture(t);
 const file=join(dir,'.claude/hooks/pelizzai-cadence.mjs');rmSync(file);mkdirSync(file);
 const result=doctor(dir);assert.equal(result.status,1,result.stdout+result.stderr);
 const report=JSON.parse(result.stdout);
 const problem=report.problems.find(p=>p.code==='hook-unreadable');
 assert.ok(problem,JSON.stringify(report.problems));assert.match(problem.message,/cadence/);assert.ok(problem.fix&&!problem.fix.includes('\n'));
 assert.notEqual(report.hooks.find(h=>h.id==='cadence').files.mjs.match,true);
});

test('a command that only resembles a hook file name is not a registration',t=>{
 const dir=fixture(t,{install:false});
 mkdirSync(join(dir,'.claude'),{recursive:true});
 writeFileSync(join(dir,'.claude/settings.json'),JSON.stringify({hooks:{SessionStart:[{hooks:[{type:'command',command:'node .claude/hooks/pelizzai-cadenceXmjs'}]}]}}));
 const result=doctor(dir);assert.equal(result.status,0,result.stdout+result.stderr);
 assert.ok(JSON.parse(result.stdout).hooks.every(h=>h.registered===false));
});

test('a registered .ps1 hook whose file is missing is a problem too',t=>{
 const dir=fixture(t,{install:false});
 mkdirSync(join(dir,'.claude'),{recursive:true});
 writeFileSync(join(dir,'.claude/settings.json'),JSON.stringify({hooks:{SessionStart:[{matcher:'startup',hooks:[{type:'command',command:'pwsh -NoProfile -File .claude/hooks/pelizzai-session-start.ps1'}]}]}}));
 const before=doctor(dir);assert.equal(before.status,0,before.stdout+before.stderr);
 assert.equal(JSON.parse(before.stdout).hooks.find(h=>h.id==='session-start').registered,true);
 rmSync(join(dir,'.claude/hooks/pelizzai-session-start.ps1'));
 const result=doctor(dir);assert.equal(result.status,1,result.stdout+result.stderr);
 const problem=JSON.parse(result.stdout).problems.find(p=>p.code==='hook-file-missing');
 assert.ok(problem);assert.match(problem.message,/session-start\.ps1/);
});

test('the environment is checked before the command, so an unusable one is named first',()=>{
 const entry=join(root,'scripts/pelizzai.mjs');
 const empty=mkdtempSync(join(tmpdir(),'pelizzai-cli-nopath-'));
 try{
  const env={...process.env};for(const key of Object.keys(env))if(/^path$/i.test(key))delete env[key];
  env.PATH=empty;
  const result=run(entry,['frobnicate'],{env});
  assert.equal(result.status,2);assert.match(result.stderr,/unusable environment: .*Git is not installed/);assert.doesNotMatch(result.stderr,/unknown command/);
 }finally{rmSync(empty,{recursive:true,force:true});}
});

test('usage: --help is 0; no command and an unknown command are 2',()=>{
 const entry=join(root,'scripts/pelizzai.mjs');
 const help=run(entry,['--help']);assert.equal(help.status,0,help.stderr);
 assert.match(help.stdout,/doctor/);assert.match(help.stdout,/--json/);assert.match(help.stdout,/--project/);
 const none=run(entry,[]);assert.equal(none.status,2);assert.match(none.stderr,/doctor/);
 const unknown=run(entry,['frobnicate']);assert.equal(unknown.status,2);assert.match(unknown.stderr,/frobnicate/);
 const bad=run(entry,['doctor','--bogus']);assert.equal(bad.status,2);
 const noValue=run(entry,['doctor','--project']);assert.equal(noValue.status,2);
 const missing=run(entry,['doctor','--project',join(tmpdir(),'pelizzai-does-not-exist-'+process.pid)]);assert.equal(missing.status,2);
});

test('an unusable environment is exit 2 and names what is missing',()=>{
 const entry=join(root,'scripts/pelizzai.mjs');
 const empty=mkdtempSync(join(tmpdir(),'pelizzai-cli-nopath-'));
 try{
  const env={...process.env};for(const key of Object.keys(env))if(/^path$/i.test(key))delete env[key];
  env.PATH=empty;
  const result=run(entry,['doctor','--project',root],{env});
  assert.equal(result.status,2,result.stdout+result.stderr);assert.match(result.stderr,/git/i);
 }finally{rmSync(empty,{recursive:true,force:true});}
});

test('lib: environment problems name the missing version',async()=>{
 const {environmentProblems}=await import(pathToFileURL(join(root,'scripts/pelizzai/lib.mjs')).href);
 assert.deepEqual(environmentProblems({node:'18.0.0',git:'2.40.0'}),[]);
 assert.deepEqual(environmentProblems({node:'22.1.0',git:'2.40.0'}),[]);
 const old=environmentProblems({node:'16.20.2',git:'2.40.0'});assert.equal(old.length,1);assert.match(old[0],/Node 16\.20\.2.*18/);
 const noGit=environmentProblems({node:'20.0.0',git:null});assert.equal(noGit.length,1);assert.match(noGit[0],/Git/);
 assert.equal(environmentProblems({node:'16.0.0',git:null}).length,2);
});

test('lib: the hash is the sync hash, byte for byte, on every file of the dist receipt',async()=>{
 const {fileHash,readText}=await import(pathToFileURL(join(root,'scripts/pelizzai/lib.mjs')).href);
 const receipt=JSON.parse(readFileSync(join(root,'dist/scripts/pelizzai-installation.json'),'utf8'));
 const entries=Object.entries(receipt.files);assert.ok(entries.length>100);
 for(const [path,hash] of entries)assert.equal(fileHash(join(root,'dist',path)),hash,path);
 const dir=mkdtempSync(join(tmpdir(),'pelizzai-cli-hash-'));
 try{
  const file=join(dir,'a.txt');writeFileSync(file,'\uFEFFone\r\ntwo\r\n');
  assert.equal(readText(file),'one\ntwo\n');
  assert.equal(fileHash(file),createHash('sha256').update('one\ntwo\n').digest('hex'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('lib: git root and git common dir are absolute and survive a subdirectory',async()=>{
 const {gitRoot,gitCommonDir}=await import(pathToFileURL(join(root,'scripts/pelizzai/lib.mjs')).href);
 const dir=mkdtempSync(join(tmpdir(),'pelizzai-cli-git-'));
 try{
  const real=realpathSync.native(dir);
  assert.equal(gitRoot(dir),null);assert.equal(gitCommonDir(dir),null);
  assert.equal(spawnSync('git',['init','-q',dir]).status,0);
  mkdirSync(join(dir,'a/b'),{recursive:true});
  assert.equal(realpathSync.native(gitRoot(join(dir,'a/b'))),real);
  const common=gitCommonDir(join(dir,'a/b'));
  assert.equal(resolve(common),common);assert.equal(realpathSync.native(common),join(real,'.git'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('lib: resolveInside refuses paths that leave the root and reads config with the core schema',async()=>{
 const {resolveInside,readConfig}=await import(pathToFileURL(join(root,'scripts/pelizzai/lib.mjs')).href);
 const dir=mkdtempSync(join(tmpdir(),'pelizzai-cli-lib-'));
 try{
  assert.equal(resolveInside(dir,'..','x'),null);
  assert.equal(resolveInside(dir,'a/../../x'),null);
  assert.equal(resolveInside(dir,join(tmpdir(),'elsewhere')),null);
  assert.equal(resolveInside(dir,'a/b.txt'),join(dir,'a','b.txt'));
  assert.deepEqual(readConfig(dir),{present:false});
  mkdirSync(join(dir,'pelizzai'));
  writeFileSync(join(dir,'pelizzai/config.yml'),'a: 1\nwhen: 2026-01-01\n');
  const config=readConfig(dir);assert.equal(config.ok,true);assert.equal(config.config.a,1);
  assert.equal(typeof config.config.when,'string','CORE_SCHEMA keeps dates as strings');
  writeFileSync(join(dir,'pelizzai/config.yml'),'');
  assert.deepEqual(readConfig(dir).config,{});
  writeFileSync(join(dir,'pelizzai/config.yml'),'# only a comment\n');
  assert.deepEqual(readConfig(dir).config,{});
  writeFileSync(join(dir,'pelizzai/config.yml'),'---\n');
  assert.deepEqual(readConfig(dir).config,{});
  writeFileSync(join(dir,'pelizzai/config.yml'),'--- # note\n');
  assert.deepEqual(readConfig(dir).config,{});
  writeFileSync(join(dir,'pelizzai/config.yml'),'--- null\n');
  assert.equal(readConfig(dir).ok,false);
  for(const text of ['null\n','~\n']){
   writeFileSync(join(dir,'pelizzai/config.yml'),text);
   const rejected=readConfig(dir);assert.equal(rejected.ok,false,text);assert.match(rejected.error,/mapping/);
  }
  writeFileSync(join(dir,'pelizzai/config.yml'),'a: 1\na: 2\n');
  assert.equal(readConfig(dir).ok,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('distribution: the pelizzai folder reaches the consumer and dist/, file by file, in the receipt',()=>{
 const entry=readdirSync(join(root,'scripts/pelizzai')).sort();
 assert.ok(entry.includes('lib.mjs')&&entry.includes('doctor.mjs'));
 for(const where of [pristine,join(root,'dist')]){
  assert.equal(existsSync(join(where,'scripts/pelizzai.mjs')),true,where);
  assert.deepEqual(readdirSync(join(where,'scripts/pelizzai')).sort(),entry,where);
  const receipt=JSON.parse(readFileSync(join(where,'scripts/pelizzai-installation.json'),'utf8')).files;
  assert.ok(receipt['scripts/pelizzai.mjs'],where);
  for(const name of entry)assert.ok(receipt[`scripts/pelizzai/${name}`],`${where}: ${name}`);
  assert.equal(Object.keys(receipt).some(path=>path==='scripts/pelizzai'||path==='scripts/pelizzai/'),false);
  const keys=Object.keys(receipt);assert.deepEqual(keys,[...keys].sort());
 }
});

test('distribution: exporting over a consumer with an altered pelizzai file is still refused',t=>{
 const dir=fixture(t,{install:false});
 const file=join(dir,'scripts/pelizzai/doctor.mjs');const original=readFileSync(file,'utf8');
 writeFileSync(file,original+'\n// local edit');
 const refused=sync('--export-consumer',dir);
 assert.equal(refused.status,1);assert.match(refused.stderr,/scripts\/pelizzai\/doctor\.mjs/);
 assert.match(readFileSync(file,'utf8'),/local edit/);
 writeFileSync(file,original);
 assert.equal(sync('--export-consumer',dir).status,0);
});
