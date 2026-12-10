import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,readdirSync,existsSync,statSync,symlinkSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync,spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const entry=join(root,'scripts/pelizzai.mjs');

const git=(dir,...args)=>{
 const result=spawnSync('git',['-C',dir,'-c','user.email=test@example.test','-c','user.name=Test','-c','commit.gpgsign=false','-c','core.autocrlf=false',...args],{encoding:'utf8',windowsHide:true});
 assert.equal(result.status,0,`git ${args.join(' ')}: ${result.stderr}`);return result.stdout.trim();
};
const scratch=[];
test.after(()=>{for(const dir of scratch)rmSync(dir,{recursive:true,force:true});});
const temp=()=>{const dir=mkdtempSync(join(tmpdir(),'pelizzai-task-'));scratch.push(dir);return dir;};
function repo(){
 const dir=temp();git(dir,'init','-q','-b','main');
 writeFileSync(join(dir,'README.md'),'# project\n');git(dir,'add','-A');git(dir,'commit','-q','-m','initial');
 return dir;
}
const task=(cwd,...args)=>spawnSync(process.execPath,[entry,'task',...args],{encoding:'utf8',cwd,windowsHide:true});
const ok=(cwd,...args)=>{const result=task(cwd,...args);assert.equal(result.status,0,`task ${args.join(' ')}\n${result.stdout}${result.stderr}`);return result;};
const json=(cwd,...args)=>JSON.parse(ok(cwd,...args,'--json').stdout);
const usage=(cwd,...args)=>{const result=task(cwd,...args);assert.equal(result.status,2,`task ${args.join(' ')}\n${result.stdout}${result.stderr}`);return result;};
const common=dir=>resolve(git(dir,'rev-parse','--path-format=absolute','--git-common-dir'));
const tasksDir=dir=>join(common(dir),'pelizzai','tasks');
const recordPath=(dir,slug)=>join(tasksDir(dir),`${slug}.json`);
const readRecord=(dir,slug)=>JSON.parse(readFileSync(recordPath(dir,slug),'utf8'));
const clean=dir=>assert.equal(git(dir,'status','--porcelain','--untracked-files=all'),'','the working tree must stay untouched');
const ISO=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const lib=await import(pathToFileURL(join(root,'scripts/pelizzai/lib.mjs')).href);
const taskAsync=(cwd,...args)=>new Promise(done=>{
 const child=spawn(process.execPath,[entry,'task',...args],{cwd,windowsHide:true});let stdout='',stderr='';
 child.stdout.on('data',d=>{stdout+=d;});child.stderr.on('data',d=>{stderr+=d;});
 child.on('close',status=>done({status,stdout,stderr}));
});
const SHA1='a'.repeat(40);
const SHA256='b'.repeat(64);

test('init creates the record in the Git common dir and show reads it back, with the working tree untouched',()=>{
 const dir=repo();
 const created=json(dir,'init','--slug','alpha');
 assert.deepEqual(Object.keys(created),['schema','slug','branch','createdAt','updatedAt','level','approvals','reviewRounds','seal']);
 assert.equal(created.schema,1);assert.equal(created.slug,'alpha');assert.equal(created.branch,'main');
 assert.match(created.createdAt,ISO);assert.equal(created.updatedAt,created.createdAt);
 assert.deepEqual(created.level,{value:null,signals:[],downgrade:null});
 assert.deepEqual(created.approvals,[]);assert.deepEqual(created.reviewRounds,{});assert.equal(created.seal,null);
 assert.ok(existsSync(recordPath(dir,'alpha')),'the record is under <git common dir>/pelizzai/tasks');
 assert.deepEqual(readRecord(dir,'alpha'),created);
 assert.deepEqual(json(dir,'show','--slug','alpha'),created);
 clean(dir);assert.equal(existsSync(join(dir,'pelizzai')),false,'no pelizzai/ folder is created in the working tree');
});

test('a branch that is given is recorded, and the slug is found again after switching branches',()=>{
 const dir=repo();
 json(dir,'init','--slug','alpha');
 git(dir,'checkout','-q','-b','feature/x');
 assert.equal(json(dir,'init','--slug','beta').branch,'feature/x');
 assert.equal(json(dir,'init','--slug','gamma','--branch','release/1').branch,'release/1');
 assert.equal(json(dir,'show').slug,'beta','without --slug: the task of the current branch');
 assert.equal(json(dir,'show','--slug','alpha').branch,'main','by slug, whatever the branch is');
 git(dir,'checkout','-q','main');
 assert.equal(json(dir,'show').slug,'alpha');
 assert.equal(json(dir,'show','--slug','beta').slug,'beta');
 clean(dir);
});

test('a second worktree sees the same record, and show without a slug follows that worktree\'s branch',()=>{
 const dir=repo();
 json(dir,'init','--slug','alpha');
 const holder=temp();const wt=join(holder,'wt');
 git(dir,'worktree','add','-q','-b','wt-branch',wt);
 assert.ok(statSync(join(wt,'.git')).isFile(),'precondition: .git is a file in the worktree');
 assert.equal(json(wt,'show','--slug','alpha').branch,'main','the record written from the main checkout is visible');
 const second=json(wt,'init','--slug','gamma');
 assert.equal(second.branch,'wt-branch');
 assert.equal(json(wt,'show').slug,'gamma','the worktree\'s own branch');
 assert.equal(json(dir,'show').slug,'alpha','the main checkout\'s own branch');
 assert.deepEqual(json(dir,'show','--slug','gamma'),second,'written from the worktree, read from the main checkout');
 assert.equal(existsSync(join(common(dir),'pelizzai','tasks','gamma.json')),true);
 assert.equal(existsSync(join(wt,'pelizzai')),false);
 clean(dir);clean(wt);
 assert.equal(json(wt,'list').tasks.length,2);
});

test('no command leaves anything in the working tree',()=>{
 const dir=repo();
 const steps=[
  ['init','--slug','alpha'],
  ['set-level','--level','N1','--signals','money,auth'],
  ['add-approval','--what','spec','--hash',SHA256,'--source','chat'],
  ['bump-round','--task','T1'],
  ['set-seal','--head',SHA1,'--tree',SHA256],
  ['show'],['list'],
 ];
 for(const step of steps){ok(dir,...step);clean(dir);}
 assert.equal(existsSync(join(dir,'pelizzai')),false);
 assert.equal(existsSync(join(dir,'.git','pelizzai','tasks','alpha.json')),true);
});

test('writes in a row keep the record valid JSON and leave no temporary file behind',()=>{
 const dir=repo();
 json(dir,'init','--slug','alpha');
 for(let index=0;index<6;index+=1)ok(dir,'bump-round','--task','T1');
 ok(dir,'bump-round','--task','T2');
 ok(dir,'set-level','--level','N0');
 const record=readRecord(dir,'alpha');
 assert.deepEqual(record.reviewRounds,{T1:6,T2:1});assert.equal(record.level.value,'N0');
 assert.deepEqual(readdirSync(tasksDir(dir)),['alpha.json']);
 assert.ok(record.updatedAt>=record.createdAt);
});

test('lowering the level needs the justification and the level it comes from',()=>{
 const dir=repo();
 json(dir,'init','--slug','alpha');
 const raised=json(dir,'set-level','--level','N2','--signals','auth');
 assert.deepEqual(raised.level,{value:'N2',signals:['auth'],downgrade:null});
 const before=readFileSync(recordPath(dir,'alpha'),'utf8');
 for(const args of [
  ['--level','N1'],
  ['--level','N0','--signals','auth'],
  ['--level','N1','--downgrade-from','N2'],
  ['--level','N1','--justification','looks fine to me'],
  ['--level','N1','--downgrade-from','N1','--justification','looks fine to me'],
  ['--level','N1','--downgrade-from','N2','--justification','first line\nsecond line'],
 ]){
  const result=usage(dir,'set-level',...args);
  assert.ok(result.stderr.trim().length>0,'a message says why');
  assert.equal(readFileSync(recordPath(dir,'alpha'),'utf8'),before,`the record is untouched after: ${args.join(' ')}`);
 }
 const lowered=json(dir,'set-level','--level','N1','--downgrade-from','N2','--justification','user accepted it in chat','--signals','auth');
 assert.equal(lowered.level.value,'N1');
 assert.deepEqual(Object.keys(lowered.level.downgrade),['from','justification','at']);
 assert.equal(lowered.level.downgrade.from,'N2');assert.equal(lowered.level.downgrade.justification,'user accepted it in chat');assert.match(lowered.level.downgrade.at,ISO);
 assert.deepEqual(readRecord(dir,'alpha'),lowered);
 // the same level again is not a downgrade, and does not need one; a stray justification is refused
 assert.equal(json(dir,'set-level','--level','N1','--signals','money').level.downgrade.from,'N2');
 usage(dir,'set-level','--level','N1','--justification','not a downgrade');
 // raising again: the downgrade no longer describes the level
 assert.equal(json(dir,'set-level','--level','N2').level.downgrade,null);
 // the first level of a task is never a downgrade
 json(dir,'init','--slug','beta','--branch','other');
 usage(dir,'set-level','--slug','beta','--level','N1','--downgrade-from','N2','--justification','x');
 assert.equal(json(dir,'set-level','--slug','beta','--level','N0').level.value,'N0');
});

test('set-level validates the level and the signals',()=>{
 const dir=repo();json(dir,'init','--slug','alpha');
 for(const args of [['--level','N3'],['--level','n1'],['--level','1'],[],['--level','N1','--signals','Auth'],['--level','N1','--signals','a,,b'],['--level','N1','--signals','a b']])usage(dir,'set-level',...args);
 assert.equal(readRecord(dir,'alpha').level.value,null);
 assert.deepEqual(json(dir,'set-level','--level','N2','--signals','money,new-integration').level.signals,['money','new-integration']);
});

test('slugs are limited to lower-case letters, digits and dashes',()=>{
 const dir=repo();
 for(const slug of ['Alpha','-alpha','a_b','a/b','..','../x','a\\b','a.b','a b','con','nul','com1','','é']){
  usage(dir,'init','--slug',slug);
 }
 usage(dir,'init');
 for(const command of [['show','--slug','../x'],['set-level','--level','N1','--slug','A'],['bump-round','--task','T1','--slug','a/b']])usage(dir,...command);
 assert.equal(existsSync(tasksDir(dir))&&readdirSync(tasksDir(dir)).length>0,false,'nothing was written');
 for(const slug of ['a','a-b','2026-12-task','0']){ok(dir,'init','--slug',slug,'--branch',`b-${slug}`);}
 assert.equal(json(dir,'list').tasks.length,4);
});

test('init on an existing slug is refused and the record is kept',()=>{
 const dir=repo();
 const first=json(dir,'init','--slug','alpha');
 ok(dir,'bump-round','--task','T1');
 const before=readFileSync(recordPath(dir,'alpha'),'utf8');
 const result=usage(dir,'init','--slug','alpha');assert.match(result.stderr,/alpha/);
 usage(dir,'init','--slug','alpha','--branch','other');
 assert.equal(readFileSync(recordPath(dir,'alpha'),'utf8'),before);
 assert.equal(JSON.parse(before).createdAt,first.createdAt);
});

test('init needs a branch: a detached HEAD must name one, and a branch name must be valid',()=>{
 const dir=repo();
 git(dir,'checkout','-q','--detach');
 usage(dir,'init','--slug','alpha');
 assert.equal(json(dir,'init','--slug','alpha','--branch','feature/x').branch,'feature/x');
 usage(dir,'show');
 for(const branch of ['has space','-x','a..b','x~1'])usage(dir,'init','--slug','beta','--branch',branch);
 assert.equal(existsSync(recordPath(dir,'beta')),false);
});

test('add-approval, bump-round and set-seal record what they are given, with their shape',()=>{
 const dir=repo();json(dir,'init','--slug','alpha');
 const approved=json(dir,'add-approval','--what','spec','--hash',SHA256.toUpperCase(),'--source','chat 2026-12-10');
 assert.equal(approved.approvals.length,1);
 assert.deepEqual(Object.keys(approved.approvals[0]),['what','hash','at','source']);
 assert.equal(approved.approvals[0].what,'spec');assert.equal(approved.approvals[0].hash,SHA256,'the hash is kept in lower case');
 assert.match(approved.approvals[0].at,ISO);assert.equal(approved.approvals[0].source,'chat 2026-12-10');
 const again=json(dir,'add-approval','--what','spec','--hash','c'.repeat(64),'--source','chat');
 assert.deepEqual(again.approvals.map(a=>a.hash),[SHA256,'c'.repeat(64)],'a new approval is appended, never replaces');
 assert.deepEqual(json(dir,'add-approval','--what','plan','--hash',SHA256,'--source','chat').approvals.map(a=>a.what),['spec','spec','plan']);
 assert.deepEqual(json(dir,'bump-round','--task','T1').reviewRounds,{T1:1});
 assert.deepEqual(json(dir,'bump-round','--task','T1').reviewRounds,{T1:2});
 assert.deepEqual(json(dir,'bump-round','--task','final').reviewRounds,{T1:2,final:1});
 const sealed=json(dir,'set-seal','--head',SHA1,'--tree',SHA256);
 assert.deepEqual(Object.keys(sealed.seal),['head','tree','at']);
 assert.equal(sealed.seal.head,SHA1);assert.equal(sealed.seal.tree,SHA256);assert.match(sealed.seal.at,ISO);
 const resealed=json(dir,'set-seal','--head',SHA256,'--tree',SHA1);
 assert.equal(resealed.seal.head,SHA256,'a new seal replaces the old one');
 assert.deepEqual(readRecord(dir,'alpha'),resealed);
 assert.equal(resealed.schema,1);
});

test('hashes, SHAs, approval names and round ids are validated',()=>{
 const dir=repo();json(dir,'init','--slug','alpha');
 const before=readFileSync(recordPath(dir,'alpha'),'utf8');
 const base=['add-approval','--what','spec','--source','chat'];
 for(const hash of ['b'.repeat(63),'b'.repeat(65),'g'.repeat(64),'0x'+'b'.repeat(62),SHA1])usage(dir,...base,'--hash',hash);
 usage(dir,'add-approval','--what','Spec','--hash',SHA256,'--source','chat');
 usage(dir,'add-approval','--what','a b','--hash',SHA256,'--source','chat');
 usage(dir,'add-approval','--hash',SHA256,'--source','chat');
 usage(dir,'add-approval','--what','spec','--hash',SHA256);
 usage(dir,'add-approval','--what','spec','--hash',SHA256,'--source','two\nlines');
 for(const head of ['a'.repeat(39),'a'.repeat(41),'a'.repeat(63),'z'.repeat(40),'HEAD','main'])usage(dir,'set-seal','--head',head,'--tree',SHA256);
 usage(dir,'set-seal','--head',SHA1,'--tree','c'.repeat(10));
 usage(dir,'set-seal','--head',SHA1);
 usage(dir,'set-seal','--tree',SHA256);
 for(const id of ['','__proto__','a b','-x'])usage(dir,'bump-round','--task',id);
 usage(dir,'bump-round');
 assert.equal(readFileSync(recordPath(dir,'alpha'),'utf8'),before);
});

test('show and the mutations act on the slug given, or on the task of the current branch',()=>{
 const dir=repo();
 json(dir,'init','--slug','alpha');
 git(dir,'checkout','-q','-b','other');
 // on a branch with no task, a mutation without --slug is refused
 usage(dir,'bump-round','--task','T1');usage(dir,'set-level','--level','N1');
 assert.equal(json(dir,'bump-round','--task','T1','--slug','alpha').reviewRounds.T1,1);
 json(dir,'init','--slug','two','--branch','other');
 assert.equal(json(dir,'bump-round','--task','T9').slug,'two');
 assert.deepEqual(readRecord(dir,'alpha').reviewRounds,{T1:1});
 // two tasks on one branch: without --slug it is ambiguous
 json(dir,'init','--slug','three','--branch','other');
 const ambiguous=usage(dir,'bump-round','--task','T9');assert.match(ambiguous.stderr,/two/);assert.match(ambiguous.stderr,/three/);
 assert.equal(task(dir,'show').status,2);
});

test('a task that does not exist: show exits 1, the other commands exit 2',()=>{
 const dir=repo();
 const shown=task(dir,'show','--slug','ghost');
 assert.equal(shown.status,1);assert.match(shown.stderr,/no task record for/);assert.match(shown.stderr,/ghost/);
 assert.equal(task(dir,'show').status,1,'no task for the current branch');
 usage(dir,'set-level','--slug','ghost','--level','N1');
 usage(dir,'add-approval','--slug','ghost','--what','spec','--hash',SHA256,'--source','chat');
 usage(dir,'bump-round','--slug','ghost','--task','T1');
 usage(dir,'set-seal','--slug','ghost','--head',SHA1,'--tree',SHA256);
 assert.equal(existsSync(recordPath(dir,'ghost')),false,'a mutation never creates a record');
});

test('list shows every task, and an empty repository has none',()=>{
 const dir=repo();
 assert.deepEqual(json(dir,'list'),{tasks:[]});
 assert.match(ok(dir,'list').stdout,/no task/i);
 json(dir,'init','--slug','beta');json(dir,'init','--slug','alpha','--branch','other');
 json(dir,'set-level','--slug','alpha','--level','N2');
 const listed=json(dir,'list');
 assert.deepEqual(Object.keys(listed),['tasks']);
 assert.deepEqual(listed.tasks.map(t=>t.slug),['alpha','beta'],'sorted by slug');
 assert.deepEqual(Object.keys(listed.tasks[0]),['slug','branch','level','updatedAt']);
 assert.equal(listed.tasks[0].level,'N2');assert.equal(listed.tasks[1].level,null);assert.equal(listed.tasks[0].branch,'other');
 writeFileSync(join(tasksDir(dir),'stray.txt'),'not a record');
 assert.equal(json(dir,'list').tasks.length,2,'only .json records are read');
 clean(dir);
});

test('text output names the task and where it is, and json is clean on stdout',()=>{
 const dir=repo();
 const created=ok(dir,'init','--slug','alpha');
 assert.match(created.stdout,/alpha/);assert.match(created.stdout,/main/);
 assert.match(created.stdout,/alpha\.json/);
 const shown=ok(dir,'show','--slug','alpha');
 assert.match(shown.stdout,/alpha/);assert.match(shown.stdout,/level/i);
 assert.equal(task(dir,'show','--slug','alpha','--json').stderr,'');
});

test('a malformed or foreign record is a problem (exit 1) that names the file and is never overwritten',()=>{
 const dir=repo();json(dir,'init','--slug','alpha');
 const file=recordPath(dir,'alpha');
 const rec=(patch={})=>JSON.stringify({schema:1,slug:'alpha',branch:'main',createdAt:'2026-12-10T10:00:00.000Z',updatedAt:'2026-12-10T10:00:00.000Z',level:{value:null,signals:[],downgrade:null},approvals:[],reviewRounds:{},seal:null,...patch});
 for(const content of ['{ not json','','[]','{"schema":2,"slug":"alpha"}',rec({slug:'other'}),rec({level:{value:'N9',signals:[],downgrade:null}}),rec({approvals:{}}),rec({reviewRounds:{T1:-1}}),rec({seal:{head:'x'}}),rec({createdAt:'yesterday'})]){
  writeFileSync(file,content);
  for(const args of [['show','--slug','alpha'],['set-level','--slug','alpha','--level','N1'],['bump-round','--slug','alpha','--task','T1'],['add-approval','--slug','alpha','--what','spec','--hash',SHA256,'--source','x'],['set-seal','--slug','alpha','--head',SHA1,'--tree',SHA256],['list']]){
   const result=task(dir,...args);
   assert.equal(result.status,1,`${args[0]} on ${JSON.stringify(content).slice(0,30)}\n${result.stdout}${result.stderr}`);
   assert.match(result.stderr,/alpha\.json/);
   assert.equal(readFileSync(file,'utf8'),content,'the file is left exactly as it was');
  }
  usage(dir,'init','--slug','alpha');
 }
 assert.deepEqual(readdirSync(tasksDir(dir)),['alpha.json']);
});

test('outside a Git repository every command exits 2 and writes nothing',()=>{
 const dir=temp();
 for(const args of [['init','--slug','alpha'],['show','--slug','alpha'],['show'],['list'],['set-level','--slug','alpha','--level','N1'],['bump-round','--slug','alpha','--task','T1']]){
  const result=usage(dir,...args);assert.match(result.stderr,/Git repository/i);
 }
 assert.deepEqual(readdirSync(dir),[]);
});

test('--project selects the repository, and a subfolder of it works',()=>{
 const dir=repo();
 mkdirSync(join(dir,'sub'));
 const elsewhere=temp();
 const result=spawnSync(process.execPath,[entry,'task','init','--slug','alpha','--project',join(dir,'sub'),'--json'],{encoding:'utf8',cwd:elsewhere,windowsHide:true});
 assert.equal(result.status,0,result.stdout+result.stderr);
 assert.equal(JSON.parse(result.stdout).branch,'main');
 assert.equal(existsSync(recordPath(dir,'alpha')),true);
 clean(dir);
});

test('the subcommand and the options are checked',()=>{
 const dir=repo();
 usage(dir);
 usage(dir,'frobnicate');
 usage(dir,'init','extra','--slug','alpha');
 usage(dir,'init','--slug','alpha','--slug','beta');
 usage(dir,'init','--slug');
 usage(dir,'init','--slug','alpha','--level','N1');
 usage(dir,'show','--slug','alpha','--branch','main');
 usage(dir,'bump-round','--task','T1','--hash',SHA256);
 assert.equal(existsSync(tasksDir(dir))&&readdirSync(tasksDir(dir)).length>0,false);
 const help=spawnSync(process.execPath,[entry,'--help'],{encoding:'utf8',windowsHide:true});
 assert.match(help.stdout,/task/);assert.match(help.stdout,/set-level/);assert.match(help.stdout,/--slug/);
});

test('an old Git is an unusable environment',()=>{
 assert.deepEqual(lib.environmentProblems({node:'20.1.0',git:'2.31.0'}),[]);
 assert.deepEqual(lib.environmentProblems({node:'20.1.0',git:'2.31'}),[]);
 assert.deepEqual(lib.environmentProblems({node:'20.1.0',git:'2.100.0'}),[]);
 assert.deepEqual(lib.environmentProblems({node:'20.1.0',git:'3.0.1'}),[]);
 for(const git of ['2.30.2','2.9.5','1.9.0']){
  const problems=lib.environmentProblems({node:'20.1.0',git});
  assert.equal(problems.length,1,git);assert.match(problems[0],/Git/);assert.match(problems[0],/2\.31/);
 }
 assert.equal(lib.environmentProblems({node:'20.1.0',git:null}).length,1);
});

test('a Git directory is only believed when Git printed one absolute line',()=>{
 const absolute=process.platform==='win32'?'C:/work/repo/.git':'/work/repo/.git';
 assert.equal(lib.absoluteGitPath(absolute),resolve(absolute));
 assert.equal(lib.absoluteGitPath(absolute+'\n'),resolve(absolute));
 assert.equal(lib.absoluteGitPath(absolute+'\r\n'),resolve(absolute));
 // an old Git does not know --path-format: it echoes the option, then prints a relative path
 for(const output of ['.git','.git\n','--path-format=absolute\n.git\n','--path-format=absolute\n'+absolute+'\n',absolute+'\n'+absolute,'','\n',null,undefined])assert.equal(lib.absoluteGitPath(output),null,JSON.stringify(output));
});

test('the downgrade trail stays until the level is back to where it started',()=>{
 const dir=repo();json(dir,'init','--slug','alpha');
 json(dir,'set-level','--level','N2');
 const first=json(dir,'set-level','--level','N0','--downgrade-from','N2','--justification','first');
 assert.equal(first.level.downgrade.from,'N2');
 const raised=json(dir,'set-level','--level','N1');
 assert.equal(raised.level.value,'N1');
 assert.deepEqual(raised.level.downgrade,first.level.downgrade,'N2 to N0 to N1 keeps the trail as it was');
 assert.equal(json(dir,'set-level','--level','N1','--signals','money').level.downgrade.from,'N2');
 assert.equal(json(dir,'set-level','--level','N2').level.downgrade,null,'back to N2: cleared');
 // two lowerings in a row: from stays the highest, the justification and the date are the last one's
 const one=json(dir,'set-level','--level','N1','--downgrade-from','N2','--justification','one');
 assert.equal(one.level.downgrade.from,'N2');
 usage(dir,'set-level','--level','N0','--downgrade-from','N2','--justification','two');
 const two=json(dir,'set-level','--level','N0','--downgrade-from','N1','--justification','two');
 assert.equal(two.level.value,'N0');
 assert.equal(two.level.downgrade.from,'N2');assert.equal(two.level.downgrade.justification,'two');assert.match(two.level.downgrade.at,ISO);
 assert.deepEqual(readRecord(dir,'alpha'),two);
 assert.equal(json(dir,'set-level','--level','N2').level.downgrade,null);
 assert.equal(json(dir,'set-level','--level','N0','--downgrade-from','N2','--justification','again').level.downgrade.from,'N2');
 assert.equal(json(dir,'set-level','--level','N1').level.downgrade.from,'N2');
 assert.equal(json(dir,'set-level','--level','N2').level.downgrade,null,'back to the origin: cleared');
 // above the origin, not equal to it: a task that starts at N1, goes to N0, then to N2
 json(dir,'init','--slug','beta');
 json(dir,'set-level','--slug','beta','--level','N1');
 json(dir,'set-level','--slug','beta','--level','N0','--downgrade-from','N1','--justification','below N1');
 assert.equal(json(dir,'set-level','--slug','beta','--level','N2').level.downgrade,null,'N1 to N0 to N2 is above the origin, so the trail is cleared');
});

test('signals can be cleared with none, which is not a signal id',()=>{
 const dir=repo();json(dir,'init','--slug','alpha');
 assert.deepEqual(json(dir,'set-level','--level','N2','--signals','auth,money').level.signals,['auth','money']);
 assert.deepEqual(json(dir,'set-level','--level','N2','--signals','none').level.signals,[]);
 assert.deepEqual(json(dir,'set-level','--level','N2','--signals','auth').level.signals,['auth']);
 assert.deepEqual(json(dir,'set-level','--level','N2').level.signals,['auth'],'omitted: left alone');
 usage(dir,'set-level','--level','N2','--signals','none,auth');
 usage(dir,'set-level','--level','N2','--signals','auth,none');
 assert.deepEqual(readRecord(dir,'alpha').level.signals,['auth']);
});

test('an option can be given as --option=value, so that a value may start with a dash',()=>{
 const dir=repo();
 assert.equal(json(dir,'init','--slug=alpha','--branch=feature/x').branch,'feature/x');
 json(dir,'set-level','--slug=alpha','--level=N2');
 const lowered=json(dir,'set-level','--slug=alpha','--level=N1','--downgrade-from=N2','--justification=-ok, as decided in chat');
 assert.equal(lowered.level.downgrade.justification,'-ok, as decided in chat');
 assert.equal(json(dir,'add-approval','--slug=alpha','--what=spec','--hash='+SHA256,'--source=--chat').approvals[0].source,'--chat');
 usage(dir,'set-level','--slug','alpha','--level','N1','--justification','-ok','--downgrade-from','N2'); // the two-word form still refuses a value that looks like an option
 usage(dir,'show','--slug=');
 usage(dir,'show','--slug=alpha=beta');
 usage(dir,'show','--nope=alpha');
 usage(dir,'show','--slug=alpha','--slug=alpha');
 assert.equal(json(dir,'show','--slug=alpha').slug,'alpha');
 // the other commands keep their parsing: a --option=value is still an unknown option there
 const risk=spawnSync(process.execPath,[entry,'risk','--diff=main..HEAD'],{encoding:'utf8',cwd:dir,windowsHide:true});
 assert.equal(risk.status,2);assert.match(risk.stderr,/Unknown option/);
});

test('a line break of any kind is refused in a one-line value',()=>{
 const dir=repo();json(dir,'init','--slug','alpha');json(dir,'set-level','--level','N2');
 for(const separator of ['\n','\r','\u0085','\u2028','\u2029','\u0001','\u007f']){
  usage(dir,'set-level','--level','N1','--downgrade-from','N2','--justification','a'+separator+'b');
  usage(dir,'add-approval','--what','spec','--hash',SHA256,'--source','a'+separator+'b');
 }
 assert.deepEqual(readRecord(dir,'alpha').approvals,[]);
 assert.equal(readRecord(dir,'alpha').level.value,'N2');
});

test('a record that cannot be read is reported as unreadable, not as invalid JSON',()=>{
 const dir=repo();json(dir,'init','--slug','other','--branch','x');
 mkdirSync(recordPath(dir,'alpha')); // a folder where the file should be: reading it fails with EISDIR
 const result=task(dir,'show','--slug','alpha');
 assert.equal(result.status,1,result.stdout+result.stderr);
 assert.match(result.stderr,/alpha\.json/);assert.match(result.stderr,/not a regular file/);assert.doesNotMatch(result.stderr,/not valid JSON/);
 assert.equal(task(dir,'list').status,1);
});

test('mutations running at the same time never leave a half-written record or a temporary file',async()=>{
 const dir=repo();json(dir,'init','--slug','alpha');
 // a record of some 10 MB, so that a write that is not atomic stays half-done long enough to be seen
 const record=readRecord(dir,'alpha');
 record.approvals=Array.from({length:40000},(_,index)=>({what:'spec',hash:SHA256,at:record.createdAt,source:`chat ${index} ${'x'.repeat(80)}`}));
 writeFileSync(recordPath(dir,'alpha'),`${JSON.stringify(record,null,2)}\n`);
 const torn=[];let reading=true;
 const watcher=(async()=>{
  while(reading){
   let text=null;
   try{text=readFileSync(recordPath(dir,'alpha'),'utf8');}catch{/* the file is being replaced: not a torn read */}
   if(text!==null){try{JSON.parse(text);}catch(error){torn.push(error.message);}}
   await new Promise(next=>setImmediate(next));
  }
 })();
 const commands=[];
 for(let index=0;index<14;index+=1){
  commands.push(index%7===6?['show','--slug','alpha']:index%7===3?['set-level','--slug','alpha','--level','N1','--signals','money']:index%7===5?['add-approval','--slug','alpha','--what','plan','--hash',SHA256,'--source','chat']:['bump-round','--slug','alpha','--task','T'+(index%3)]);
 }
 const results=await Promise.all(commands.map(args=>taskAsync(dir,...args)));
 reading=false;await watcher;
 for(const [index,result] of results.entries())assert.equal(result.status,0,`${commands[index].join(' ')}\n${result.stdout.slice(0,200)}${result.stderr}`);
 assert.deepEqual(torn,[],'a reader saw a half-written record');
 assert.deepEqual(readdirSync(tasksDir(dir)),['alpha.json'],'no temporary file is left');
 // the record is ~10 MB: past the default output buffer of spawnSync
 const shown=spawnSync(process.execPath,[entry,'task','show','--slug','alpha','--json'],{encoding:'utf8',cwd:dir,windowsHide:true,maxBuffer:1<<28});
 assert.equal(shown.status,0,shown.stderr);
 const final=JSON.parse(shown.stdout);
 assert.equal(final.schema,1);assert.ok(final.approvals.length>=40000);
});

test('inits of one slug at the same time: one wins and the others are refused',async()=>{
 const dir=repo();
 for(const slug of ['alpha','beta','gamma']){
  const results=await Promise.all(Array.from({length:6},()=>taskAsync(dir,'init','--slug',slug)));
  const statuses=results.map(result=>result.status).sort();
  assert.deepEqual(statuses,[0,2,2,2,2,2],`${slug}: ${results.map(r=>r.stderr).join('|')}`);
  assert.equal(readRecord(dir,slug).slug,slug);
 }
 assert.deepEqual(readdirSync(tasksDir(dir)),['alpha.json','beta.json','gamma.json'],'no temporary file is left');
});

test('a short write is retried until every byte is stored, and a stalled write publishes nothing',async()=>{
 const {writeAll}=await import(pathToFileURL(join(root,'scripts/pelizzai/task.mjs')).href);
 const parts=[];
 writeAll((buffer,offset,length)=>{const n=Math.min(1,length);parts.push(buffer.subarray(offset,offset+n).toString());return n;},Buffer.from('abc'));
 assert.deepEqual(parts,['a','b','c']);
 assert.throws(()=>writeAll(()=>0,Buffer.from('abc')),/not written completely/);
});

test('show without a slug still finds the branch when a tag has the same name',()=>{
 const dir=repo();
 git(dir,'checkout','-q','-b','release');
 json(dir,'init','--slug','alpha');
 git(dir,'tag','release');
 assert.equal(json(dir,'show').slug,'alpha');
 assert.equal(json(dir,'show').branch,'release');
});

test('a task directory that is a link out of the Git directory is not used',t=>{
 const dir=repo();
 const leak=temp();
 const link=tasksDir(dir);mkdirSync(dirname(link));
 try{symlinkSync(leak,link,process.platform==='win32'?'junction':'dir');}
 catch(error){if(['EPERM','EACCES'].includes(error.code)){t.skip(`links unavailable here: ${error.code}`);return;}throw error;}
 const result=task(dir,'init','--slug','alpha');
 assert.equal(result.status,1,result.stdout+result.stderr);
 assert.match(result.stderr,/leaves the Git directory/);
 assert.deepEqual(readdirSync(leak),[],'the record was not written through the link');
 clean(dir);
 assert.equal(task(dir,'list').status,1);
});

test('a task record that is a link is not read',t=>{
 const dir=repo();
 json(dir,'init','--slug','alpha');
 const outside=temp();
 const record=recordPath(dir,'alpha');
 const planted=JSON.parse(readFileSync(record,'utf8'));
 planted.branch='outside-marker';
 writeFileSync(join(outside,'valid.json'),JSON.stringify(planted));
 writeFileSync(join(outside,'secret.txt'),'not-json-SECRET-VALUE\n');
 rmSync(record);
 try{symlinkSync(join(outside,'valid.json'),record);}
 catch(error){if(['EPERM','EACCES'].includes(error.code)){t.skip(`links unavailable here: ${error.code}`);return;}throw error;}
 const shown=task(dir,'show','--slug','alpha','--json');
 assert.equal(shown.status,1,shown.stdout+shown.stderr);
 assert.match(shown.stderr,/link or not a regular file/);
 assert.equal(shown.stdout.includes('outside-marker'),false);
 const listed=task(dir,'list','--json');
 assert.equal(listed.status,1,listed.stdout+listed.stderr);
 assert.equal(listed.stdout.includes('outside-marker'),false);
 rmSync(record);
 symlinkSync(join(outside,'secret.txt'),record);
 const leaked=task(dir,'show','--slug','alpha');
 assert.equal(leaked.status,1);
 assert.equal(`${leaked.stdout}${leaked.stderr}`.includes('SECRET'),false);
 clean(dir);
});

test('a dangling link is still a record, not a missing task',t=>{
 const dir=repo();
 json(dir,'init','--slug','alpha');
 const record=recordPath(dir,'alpha');
 rmSync(record);
 try{symlinkSync(join(temp(),'missing.json'),record);}
 catch(error){if(['EPERM','EACCES'].includes(error.code)){t.skip(`links unavailable here: ${error.code}`);return;}throw error;}
 const shown=task(dir,'show','--slug','alpha');
 assert.equal(shown.status,1,shown.stdout+shown.stderr);
 assert.match(shown.stderr,/link or not a regular file/);
 assert.doesNotMatch(shown.stderr,/no task record/);
 const changed=task(dir,'set-level','--slug','alpha','--level','N1');
 assert.equal(changed.status,1,changed.stdout+changed.stderr);
 assert.match(changed.stderr,/link or not a regular file/);
 assert.equal(task(dir,'init','--slug','alpha').status,2);
 clean(dir);
});

test('a dangling link in place of the task directory is not an empty list',t=>{
 const dir=repo();
 const link=tasksDir(dir);mkdirSync(dirname(link));
 try{symlinkSync(join(temp(),'missing-tasks'),link,process.platform==='win32'?'junction':'dir');}
 catch(error){if(['EPERM','EACCES'].includes(error.code)){t.skip(`links unavailable here: ${error.code}`);return;}throw error;}
 const listed=task(dir,'list');
 assert.equal(listed.status,1,listed.stdout+listed.stderr);
 assert.match(listed.stderr,/could not be resolved|leaves the Git directory/);
 assert.doesNotMatch(listed.stdout,/no task records/);
 const created=task(dir,'init','--slug','alpha');
 assert.equal(created.status,1,created.stdout+created.stderr);
 assert.match(created.stderr,/could not be resolved|leaves the Git directory/);
 clean(dir);
});

test('an exclusive write creates the file whole or refuses, and never leaves a temporary file',async()=>{
 const {writeAtomic,FileExistsError}=await import(pathToFileURL(join(root,'scripts/pelizzai/task.mjs')).href);
 const dir=temp();const file=join(dir,'x.json');
 writeAtomic(file,'one\n',{exclusive:true});
 assert.equal(readFileSync(file,'utf8'),'one\n');
 assert.throws(()=>writeAtomic(file,'two\n',{exclusive:true}),FileExistsError);
 assert.equal(readFileSync(file,'utf8'),'one\n','the existing file is untouched');
 writeAtomic(file,'three\n');
 assert.equal(readFileSync(file,'utf8'),'three\n','a plain write replaces');
 assert.deepEqual(readdirSync(dir),['x.json']);
});
