import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,existsSync,statSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const entry=join(root,'scripts/pelizzai.mjs');
const riskUrl=pathToFileURL(join(root,'scripts/pelizzai/risk.mjs')).href;
const globUrl=pathToFileURL(join(root,'scripts/pelizzai/glob.mjs')).href;

const git=(dir,...args)=>{
 const result=spawnSync('git',['-C',dir,'-c','user.email=test@example.test','-c','user.name=Test','-c','commit.gpgsign=false','-c','core.autocrlf=false',...args],{encoding:'utf8',windowsHide:true});
 assert.equal(result.status,0,`git ${args.join(' ')}: ${result.stderr}`);return result.stdout;
};
const put=(dir,path,content)=>{const file=join(dir,path);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,content);};
const lines=(count,prefix='line')=>Array.from({length:count},(_,index)=>`${prefix} ${index+1}\n`).join('');
const commitAll=(dir,message='change')=>{git(dir,'add','-A');git(dir,'commit','-q','-m',message);};
const BASE={'README.md':'# project\n','src/app.ts':lines(100)};
function repo(t,files=BASE,{commit=true}={}){
 const dir=mkdtempSync(join(tmpdir(),'pelizzai-risk-'));if(t)t.after(()=>rmSync(dir,{recursive:true,force:true}));
 git(dir,'init','-q');
 for(const [path,content] of Object.entries(files))put(dir,path,content);
 if(commit)commitAll(dir,'initial');
 return dir;
}
const cli=(dir,...args)=>spawnSync(process.execPath,[entry,'risk','--json','--project',dir,...args],{encoding:'utf8',cwd:dir,windowsHide:true});
const cliReport=(dir,...args)=>{const result=cli(dir,...args);assert.equal(result.status,0,result.stdout+result.stderr);return JSON.parse(result.stdout);};
// Most tests call the classifier in this process (the command line is a thin layer over it, and
// a process per Git call is slow on Windows); the ones about the command line itself spawn it.
const risk=await import(riskUrl);
const classify=async(dir,options)=>risk.classify({root:dir,...options});
function report(dir,...args){
 const options={files:null,diff:null,declared:[]};
 for(let index=0;index<args.length;index+=1){
  if(args[index]==='--files'){options.files=[];while(index+1<args.length&&!args[index+1].startsWith('-'))options.files.push(args[++index]);}
  else if(args[index]==='--diff')options.diff=args[++index];
  else if(args[index]==='--signal')options.declared.push(args[++index]);
 }
 return risk.classify({root:dir,...options});
}
// A repository nobody changes, shared by the tests that only read it.
let sharedDir;
const shared=()=>sharedDir??=repo(null);
test.after(()=>{if(sharedDir)rmSync(sharedDir,{recursive:true,force:true});});
const ids=result=>result.signals.map(signal=>signal.id);
const signalOf=(result,id)=>result.signals.find(signal=>signal.id===id);
// Replaces the first `count` lines of src/app.ts: `count` deleted plus `count` added.
const edit=(dir,count,extra='')=>put(dir,'src/app.ts',lines(count,'changed')+lines(100).split('\n').slice(count).join('\n')+extra);

// ---------------------------------------------------------------- glob

test('glob: ** crosses folders, **/ is zero or more folders, * and ? stay inside one folder',async()=>{
 const {matchGlob}=await import(globUrl);
 for(const path of ['x.sql','a/x.sql','a/b/c/x.sql'])assert.equal(matchGlob('**/*.sql',path),true,path);
 for(const path of ['x.sqlx','a/x.sql/y','xsql'])assert.equal(matchGlob('**/*.sql',path),false,path);
 assert.equal(matchGlob('.github/workflows/**','.github/workflows/ci.yml'),true);
 assert.equal(matchGlob('.github/workflows/**','.github/workflows/a/b.yml'),true);
 assert.equal(matchGlob('.github/workflows/**','.github/other/ci.yml'),false);
 assert.equal(matchGlob('.github/workflows/**','xgithub/workflows/ci.yml'),false,'the dot is literal');
 assert.equal(matchGlob('apps/billing/**','apps/billing/a/b.ts'),true);
 assert.equal(matchGlob('apps/billing/**','apps/billing-x/a.ts'),false);
 for(const path of ['a/b','a/x/b','a/x/y/b'])assert.equal(matchGlob('a/**/b',path),true,path);
 assert.equal(matchGlob('a/**/b','a/xb'),false);
 assert.equal(matchGlob('src/*.ts','src/a.ts'),true);assert.equal(matchGlob('src/*.ts','src/a/b.ts'),false);
 assert.equal(matchGlob('a?c','abc'),true);assert.equal(matchGlob('a?c','a/c'),false);assert.equal(matchGlob('a?c','ac'),false);
 assert.equal(matchGlob('a.b','axb'),false,'the dot is literal');
 assert.equal(matchGlob('a(1)+[b].ts','a(1)+[b].ts'),true,'regular expression characters are literal');
 assert.equal(matchGlob('**/Dockerfile*','docker/dockerfile.dev'),true,'case-insensitive');
 assert.equal(matchGlob('src/*.ts','src\\a.ts'),true,'a Windows separator is a separator');
 assert.equal(matchGlob('./src/*.ts','src/a.ts'),true);
  assert.equal(matchGlob('**','a/b/c'),true);
  assert.equal(matchGlob('**/*.sql','dir\nname/x.sql'),true,'a newline inside a folder name still crosses');
  assert.equal(matchGlob('**','a\nb'),true,'** matches a newline');
  assert.equal(matchGlob('.github/workflows/**','.github/workflows/a\nb.yml'),true);
  assert.equal(matchGlob('a/**/b','a/x\ny/b'),true);
  assert.equal(matchGlob('src/*.sql','src/a\nb.sql'),true,'* matches a newline inside one segment and still not a slash');
});

// ---------------------------------------------------------------- one test per signal

const SIGNAL_CASES={
 auth:{positive:['src/auth-service.ts','src/login/page.tsx','lib/JWTToken.ts','app/api/signin/route.ts'],negative:['src/author.ts','src/authority/list.ts']},
 authz:{positive:['src/policies/admin.ts','src/roles.ts','src/canActivate.guard.ts','src/rbac/matrix.ts'],negative:['src/rolex.ts','src/policyholder.ts']},
 money:{positive:['src/payments/charge.ts','web/checkout/page.tsx','src/billing.ts','lib/RefundService.ts'],negative:['src/subscribers.ts','src/paymentless.ts']},
 'personal-data':{positive:['src/lgpd/export.ts','src/consent-banner.tsx','lib/cpf.ts','docs/gdpr-notes.md'],negative:['src/consensus.ts','src/ssnake.ts']},
 'data-migration':{positive:['db/migrations/001_init.ts','schema.prisma','prisma/schema.prisma','seed/data.sql','x.sql'],negative:['src/immigration.ts','docs/sql-notes.md']},
 'public-contract':{positive:['api/openapi.yaml','proto/user.proto','schema/graph.graphql','swagger.json'],negative:['src/swaggerish.ts','docs/protocol.md']},
 concurrency:{positive:['src/workers/email.ts','jobs/Scheduler.ts','src/queue.ts','lib/mutex.ts','deploy/cron-jobs.yaml','src/JobQueue.ts'],negative:['docs/blockchain.md','src/unlocked.ts','src/queueing.ts']},
 infrastructure:{positive:['infra/main.tf','Dockerfile','docker/Dockerfile.prod','docker-compose.yml','.github/workflows/ci.yml','deploy/helm/values.yaml','k8s/deploy.yaml','terraform/vars.json'],negative:['src/helmet.ts','docs/docker-notes.md']},
 cryptography:{positive:['src/crypto/hash.ts','lib/encryption.ts','lib/Hmac.ts','kms/keys.ts'],negative:['src/cryptocurrency.ts','src/cipherless.ts']},
};
for(const [id,{positive,negative}] of Object.entries(SIGNAL_CASES)){
 test(`signal ${id}: fires on its words and paths, not on a near miss`,async()=>{
  const dir=shared();
  const hit=await classify(dir,{files:positive});
  assert.deepEqual(ids(hit),[id],JSON.stringify(hit.signals));
  assert.deepEqual(signalOf(hit,id).evidence,[...positive].sort());
  assert.equal(signalOf(hit,id).source,'path');
  assert.equal(hit.level,'N2');
  const miss=await classify(dir,{files:negative});
  assert.deepEqual(miss.signals,[],`${negative}: ${JSON.stringify(miss.signals)}`);
  assert.notEqual(miss.level,'N2');
 });
}

test('signal auth: the words are split at separators and at camelCase, and compared whole',async()=>{
 const dir=shared();
 for(const path of ['auth-service.ts','AuthGuard.tsx','auth_utils.py','src/auth/index.ts','AUTH.md','useAuth.ts','parseJWTHeader.ts'])
  assert.ok(ids(await classify(dir,{files:[path]})).includes('auth'),path);
 for(const path of ['author.ts','Authority.tsx','authentic.ts','unauthorized.ts','oauthless.ts'])
  assert.ok(!ids(await classify(dir,{files:[path]})).includes('auth'),path);
 assert.deepEqual(ids(await classify(dir,{files:['AuthGuard.tsx']})),['auth','authz'],'one path can fire two signals');
});

test('signal new-integration: only a dependency that is ADDED to a manifest counts',async t=>{
 const dir=repo(t,{...BASE,'package.json':JSON.stringify({name:'app',version:'1.0.0',scripts:{build:'tsc'},dependencies:{'left-pad':'^1.0.0'},devDependencies:{typescript:'^5.0.0'}},null,2)+'\n'});
 const original=JSON.stringify({name:'app',version:'1.0.0',scripts:{build:'tsc'},dependencies:{'left-pad':'^1.0.0'},devDependencies:{typescript:'^5.0.0'}},null,2)+'\n';
 const variant=change=>{const pkg=JSON.parse(original);change(pkg);put(dir,'package.json',JSON.stringify(pkg,null,2)+'\n');};
 variant(pkg=>{pkg.dependencies.dayjs='^1.0.0';});
 let result=await classify(dir,{});
 assert.deepEqual(signalOf(result,'new-integration'),{id:'new-integration',source:'manifest',evidence:['package.json']});
 assert.equal(result.level,'N2');
 variant(pkg=>{pkg.devDependencies.vitest='^1.0.0';});
 assert.ok(ids(await classify(dir,{})).includes('new-integration'),'a devDependency is a dependency');
 for(const [label,change] of [
  ['a version bump',pkg=>{pkg.dependencies['left-pad']='^1.3.0';}],
  ['a version bump of the package itself',pkg=>{pkg.version='1.1.0';}],
  ['a new script',pkg=>{pkg.scripts.test='node --test';}],
  ['a removed dependency',pkg=>{delete pkg.dependencies['left-pad'];}],
  ['a dependency moved between sections',pkg=>{delete pkg.dependencies['left-pad'];pkg.devDependencies['left-pad']='^1.0.0';}],
 ]){
  variant(change);
  result=await classify(dir,{});
  assert.deepEqual(ids(result),[],label);assert.equal(result.counts.files,1,label);assert.equal(result.level,'N0',label);
 }
 put(dir,'package.json','{ not json');
 assert.ok(ids(await classify(dir,{})).includes('new-integration'),'an unreadable manifest is not assumed harmless');
 const huge=repo(t);
 put(huge,'package.json',Buffer.concat([Buffer.from('{"dependencies":{"left-pad":"1.0.0"},"pad":"'),Buffer.alloc(16*1024*1024,'x'),Buffer.from('"}')]));
 const oversized=await classify(huge,{files:['package.json']});
 assert.equal(oversized.level,'N2');
 assert.deepEqual(signalOf(oversized,'new-integration').evidence,['package.json'],'a manifest over the read limit is not assumed harmless');
});

const MANIFESTS=[
 {file:'package.json',before:'{\n  "dependencies": {\n    "left-pad": "^1.0.0"\n  }\n}\n',add:'{\n  "dependencies": {\n    "left-pad": "^1.0.0",\n    "dayjs": "^1.0.0"\n  }\n}\n',bump:'{\n  "dependencies": {\n    "left-pad": "^1.3.0"\n  }\n}\n'},
 {file:'apps/web/package.json',before:'{"dependencies":{"a":"1.0.0"}}\n',add:'{"dependencies":{"a":"1.0.0","b":"1.0.0"}}\n',bump:'{"dependencies":{"a":"2.0.0"}}\n'},
 {file:'requirements.txt',before:'flask==2.0.0\nrequests>=2.0  # http\n-r base.txt\n',add:'flask==2.0.0\nrequests>=2.0  # http\n-r base.txt\nnumpy==1.26.0\n',bump:'Flask==2.3.0\nrequests>=2.31  # http\n-r base.txt\n',comment:'flask==2.0.0\nrequests>=2.0  # http\n-r base.txt\n# numpy==1.26.0\n'},
 {file:'requirements-dev.txt',before:'pytest==7.0.0\n',add:'pytest==7.0.0\nruff==0.1.0\n',bump:'pytest==8.0.0\n'},
 {file:'pyproject.toml',before:'[project]\nname = "app"\nversion = "1.0.0"\ndependencies = [\n  "flask>=2.0",\n  "requests",\n]\n\n[project.optional-dependencies]\ndev = ["pytest>=7"]\n\n[tool.poetry.dependencies]\npython = "^3.11"\nhttpx = "^0.27"\n',
  add:'[project]\nname = "app"\nversion = "1.0.0"\ndependencies = [\n  "flask>=2.0",\n  "requests",\n  "numpy>=1",\n]\n\n[project.optional-dependencies]\ndev = ["pytest>=7"]\n\n[tool.poetry.dependencies]\npython = "^3.11"\nhttpx = "^0.27"\n',
  add2:'[project]\nname = "app"\nversion = "1.0.0"\ndependencies = [\n  "flask>=2.0",\n  "requests",\n]\n\n[project.optional-dependencies]\ndev = ["pytest>=7"]\n\n[tool.poetry.dependencies]\npython = "^3.11"\nhttpx = "^0.27"\npydantic = "^2"\n',
  add3:'[project]\nname = "app"\nversion = "1.0.0"\ndependencies = [\n  "flask>=2.0",\n  "requests",\n]\n\n[project.optional-dependencies]\ndev = ["pytest>=7", "ruff"]\n\n[tool.poetry.dependencies]\npython = "^3.11"\nhttpx = "^0.27"\n',
  bump:'[project]\nname = "app"\nversion = "1.1.0"\ndependencies = [\n  "flask>=2.3",\n  "requests",\n]\n\n[project.optional-dependencies]\ndev = ["pytest>=8"]\n\n[tool.poetry.dependencies]\npython = "^3.12"\nhttpx = "^0.28"\n'},
 {file:'go.mod',before:'module example.test/app\n\ngo 1.21\n\nrequire (\n\tgithub.com/a/one v1.0.0\n\tgithub.com/b/two v1.2.0 // indirect\n)\n',add:'module example.test/app\n\ngo 1.21\n\nrequire (\n\tgithub.com/a/one v1.0.0\n\tgithub.com/b/two v1.2.0 // indirect\n\tgithub.com/c/three v0.1.0\n)\n',bump:'module example.test/app\n\ngo 1.22\n\nrequire (\n\tgithub.com/a/one v1.1.0\n\tgithub.com/b/two v1.2.0 // indirect\n)\n',indirect:'module example.test/app\n\ngo 1.21\n\nrequire (\n\tgithub.com/a/one v1.0.0\n\tgithub.com/b/two v1.2.0 // indirect\n\tgithub.com/d/four v0.1.0 // indirect\n)\n',replace:'module example.test/app\n\ngo 1.21\n\nrequire (\n\tgithub.com/a/one v1.0.0\n\tgithub.com/b/two v1.2.0 // indirect\n)\n\nreplace (\n\tgithub.com/a/one v1.0.0 => ../local\n)\n'},
 {file:'Cargo.toml',before:'[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nserde = "1.0"\n\n[dev-dependencies]\ncriterion = { version = "0.5" }\n',add:'[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nserde = "1.0"\ntokio = "1"\n\n[dev-dependencies]\ncriterion = { version = "0.5" }\n',add2:'[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\nserde = "1.0"\n\n[dependencies.rand]\nversion = "0.8"\n\n[dev-dependencies]\ncriterion = { version = "0.5" }\n',bump:'[package]\nname = "app"\nversion = "0.2.0"\n\n[dependencies]\nserde = "1.0.200"\n\n[dev-dependencies]\ncriterion = { version = "0.6" }\n'},
 {file:'pom.xml',before:'<project>\n  <dependencies>\n    <dependency>\n      <groupId>org.example</groupId>\n      <artifactId>one</artifactId>\n      <version>1.0</version>\n    </dependency>\n  </dependencies>\n</project>\n',add:'<project>\n  <dependencies>\n    <dependency>\n      <groupId>org.example</groupId>\n      <artifactId>one</artifactId>\n      <version>1.0</version>\n    </dependency>\n    <dependency>\n      <groupId>org.example</groupId>\n      <artifactId>two</artifactId>\n      <version>2.0</version>\n    </dependency>\n  </dependencies>\n</project>\n',bump:'<project>\n  <dependencies>\n    <dependency>\n      <groupId>org.example</groupId>\n      <artifactId>one</artifactId>\n      <version>1.1</version>\n    </dependency>\n  </dependencies>\n</project>\n',comment:'<project>\n  <dependencies>\n    <dependency>\n      <groupId>org.example</groupId>\n      <artifactId>one</artifactId>\n      <version>1.0</version>\n    </dependency>\n    <!-- <dependency><groupId>org.example</groupId><artifactId>sample</artifactId></dependency> -->\n  </dependencies>\n</project>\n'},
 {file:'src/App/App.csproj',before:'<Project>\n  <ItemGroup>\n    <PackageReference Include="Newtonsoft.Json" Version="13.0.1" />\n  </ItemGroup>\n</Project>\n',add:'<Project>\n  <ItemGroup>\n    <PackageReference Include="Newtonsoft.Json" Version="13.0.1" />\n    <PackageReference Include="Serilog" Version="3.0.0" />\n  </ItemGroup>\n</Project>\n',bump:'<Project>\n  <ItemGroup>\n    <PackageReference Include="Newtonsoft.Json" Version="13.0.3" />\n  </ItemGroup>\n</Project>\n'},
];
for(const manifest of MANIFESTS){
 test(`signal new-integration: ${manifest.file} adds a dependency, a bump or an indirect change does not`,async t=>{
  const dir=repo(t,{...BASE,[manifest.file]:manifest.before});
  for(const key of ['add','add2','add3']){
   if(!manifest[key])continue;
   put(dir,manifest.file,manifest[key]);
   const result=await classify(dir,{});
   assert.deepEqual(signalOf(result,'new-integration'),{id:'new-integration',source:'manifest',evidence:[manifest.file]},key);
   assert.equal(result.level,'N2',key);
  }
  for(const key of ['bump','indirect','comment','replace']){
   if(!manifest[key])continue;
   put(dir,manifest.file,manifest[key]);
   const result=await classify(dir,{});
   assert.deepEqual(ids(result),[],`${key}: ${JSON.stringify(result.signals)}`);
  }
  put(dir,manifest.file,manifest.before);
  assert.deepEqual(ids(await classify(dir,{files:[manifest.file]})),[],'untouched');
 });
}

test('signal new-integration: a manifest created from nothing adds its dependencies, a lookalike name is not a manifest',async t=>{
 const dir=repo(t);
 put(dir,'services/api/package.json','{"dependencies":{"express":"^4.0.0"}}\n');
 put(dir,'notes/package.json.bak','{"dependencies":{"express":"^4.0.0"}}\n');
 const result=await classify(dir,{});
 assert.deepEqual(signalOf(result,'new-integration').evidence,['services/api/package.json']);
 const lookalike=repo(t);
 put(lookalike,'notes/package.json.bak','{"dependencies":{"express":"^4.0.0"}}\n');
 put(lookalike,'my-requirements.txt','numpy\n');
 assert.deepEqual(ids(await classify(lookalike,{})),[]);
});

test('signal new-integration: with --diff the manifest is compared across the range, and a dependency added then removed leaves no signal',async t=>{
 const dir=repo(t,{...BASE,'package.json':'{"dependencies":{"a":"1.0.0"}}\n'});
 const first=git(dir,'rev-parse','HEAD').trim();
 put(dir,'package.json','{"dependencies":{"a":"1.0.0","b":"1.0.0"}}\n');commitAll(dir,'add b');
 const second=git(dir,'rev-parse','HEAD').trim();
 put(dir,'package.json','{"dependencies":{"a":"1.0.0"}}\n');commitAll(dir,'remove b');
 const third=git(dir,'rev-parse','HEAD').trim();
 assert.ok(ids(await classify(dir,{diff:`${first}..${second}`})).includes('new-integration'));
 assert.deepEqual(ids(await classify(dir,{diff:`${second}..${third}`})),[]);
 assert.deepEqual(ids(await classify(dir,{diff:`${first}..${third}`})),[]);
});

test('signal greenfield: a repository with no commit, or declared by the caller',async t=>{
 const empty=repo(t,{'src/index.ts':'export {};\n'},{commit:false});
 let result=await classify(empty,{});
 assert.deepEqual(signalOf(result,'greenfield'),{id:'greenfield',source:'manifest',evidence:['(no commit)']});assert.equal(result.level,'N2');
 const committed=repo(t);
 put(committed,'src/new.ts','x\n');
 assert.deepEqual(ids(await classify(committed,{})),[]);
 result=await classify(committed,{declared:['greenfield']});
 assert.deepEqual(signalOf(result,'greenfield'),{id:'greenfield',source:'declared',evidence:[]});
 const cliResult=cliReport(committed,'--signal','greenfield');
 assert.equal(cliResult.signals[0].source,'declared');
});

test('signal nontrivial-rollback: only declared, or by a path in config.yml',async t=>{
 const dir=repo(t,{...BASE,'pelizzai/config.yml':'risk:\n  signals:\n    nontrivial-rollback:\n      paths: ["ops/rollout/**"]\n'});
 put(dir,'src/app.ts',lines(3));
 assert.deepEqual(ids(await classify(dir,{})),[],'no built-in detector');
 let result=await classify(dir,{declared:['nontrivial-rollback']});
 assert.deepEqual(signalOf(result,'nontrivial-rollback'),{id:'nontrivial-rollback',source:'declared',evidence:[]});
 assert.equal(result.level,'N2');
 put(dir,'ops/rollout/plan.md','x\n');
 result=await classify(dir,{});
 assert.deepEqual(signalOf(result,'nontrivial-rollback'),{id:'nontrivial-rollback',source:'config',evidence:['ops/rollout/plan.md']});
});

// ---------------------------------------------------------------- levels

test('the output has exactly the contract fields',async t=>{
 const dir=repo(t);edit(dir,3);
 const result=cliReport(dir);
 assert.deepEqual(Object.keys(result),['level','signals','counts','thresholds','callerMustConfirm']);
 assert.deepEqual(result,{level:'N0',signals:[],counts:{files:1,lines:6},thresholds:{maxFiles:1,maxLines:50},callerMustConfirm:['declared verification','trivial rollback']});
 const flagged=cliReport(dir,'--signal','money');
 assert.deepEqual(Object.keys(flagged.signals[0]),['id','source','evidence']);
});

test('N0 at the limit: 1 file and 50 lines; N1 by 51 lines; N1 by two files',async t=>{
 const dir=repo(t);
 edit(dir,25);
 let result=report(dir);
 assert.equal(result.level,'N0');assert.deepEqual(result.counts,{files:1,lines:50});
 assert.deepEqual(result.callerMustConfirm,['declared verification','trivial rollback']);
 edit(dir,25,'extra\n');
 result=report(dir);assert.equal(result.level,'N1');assert.deepEqual(result.counts,{files:1,lines:51});assert.deepEqual(result.callerMustConfirm,[]);
 edit(dir,1);put(dir,'README.md','# project\nmore\n');
 result=report(dir);assert.equal(result.level,'N1');assert.deepEqual(result.counts,{files:2,lines:3});assert.deepEqual(result.signals,[]);
});

test('a signal makes N2 whatever the size: one line in auth.ts, and a huge change with no signal is only N1',async t=>{
 const dir=repo(t);
 put(dir,'src/auth.ts','x\n');
 let result=report(dir);assert.equal(result.level,'N2');assert.deepEqual(result.counts,{files:1,lines:1});assert.deepEqual(result.callerMustConfirm,[]);
 assert.deepEqual(result.signals,[{id:'auth',source:'path',evidence:['src/auth.ts']}]);
 rmSync(join(dir,'src/auth.ts'));
 put(dir,'src/big.ts',lines(5000));
 result=report(dir);assert.equal(result.level,'N1');assert.equal(result.counts.lines,5000);assert.deepEqual(result.signals,[]);
});

test('no change at all is N0 with zero counts',async t=>{
 const dir=repo(t);
 const result=report(dir);
 assert.equal(result.level,'N0');assert.deepEqual(result.counts,{files:0,lines:0});
 const text=spawnSync(process.execPath,[entry,'risk','--project',dir],{encoding:'utf8',cwd:dir,windowsHide:true});
 assert.equal(text.status,0,text.stderr);assert.match(text.stdout,/N0/);
});

test('text output names the level, the counts and each signal with its evidence',async t=>{
 const dir=repo(t);put(dir,'src/auth.ts','x\n');
 const text=spawnSync(process.execPath,[entry,'risk','--project',dir],{encoding:'utf8',cwd:dir,windowsHide:true});
 assert.equal(text.status,0,text.stderr);
 assert.match(text.stdout,/N2/);assert.match(text.stdout,/auth/);assert.match(text.stdout,/src\/auth\.ts/);assert.match(text.stdout,/1 file/);
});

// ---------------------------------------------------------------- change sets

test('default: the working tree against HEAD, staged and unstaged, with untracked files counted',async t=>{
 const dir=repo(t);
 edit(dir,2);                                   // unstaged: 4 lines
 put(dir,'src/staged.ts',lines(7));git(dir,'add','src/staged.ts'); // staged, new: 7 lines
 put(dir,'src/untracked.ts',lines(3));          // untracked: 3 lines
 put(dir,'src/no-newline.ts','a\nb');           // untracked, no final newline: 2 lines
 const result=report(dir);
 assert.deepEqual(result.counts,{files:4,lines:4+7+3+2});
 put(dir,'.gitignore','ignored/\n');commitAll(dir,'ignore');
 put(dir,'ignored/out.ts',lines(40));
 assert.deepEqual(report(dir).counts,{files:0,lines:0},'ignored files are not changes');
 put(dir,'src/auth/token.ts','x\n');
 assert.deepEqual(signalOf(report(dir),'auth').evidence,['src/auth/token.ts'],'an untracked file is seen by the detectors');
});

test('default: a binary change counts as a file with no lines, and an untracked directory is walked',async t=>{
 const dir=repo(t);
 writeFileSync(join(dir,'logo.png'),Buffer.from([0x89,0x50,0x4e,0x47,0,0,0,1,2,3]));
 put(dir,'docs/a/b.md','one\ntwo\n');
 assert.deepEqual(report(dir).counts,{files:2,lines:2});
});

test('--files: tracked files count their diff against HEAD, untracked their own lines, absent or unchanged ones none',async t=>{
 const dir=repo(t);
 edit(dir,2);
 put(dir,'src/new.ts',lines(5));
 assert.deepEqual(report(dir,'--files','src/planned.ts'),{level:'N0',signals:[],counts:{files:1,lines:0},thresholds:{maxFiles:1,maxLines:50},callerMustConfirm:['declared verification','trivial rollback']},'a path that does not exist yet is a file with no lines');
 const result=report(dir,'--files','src/app.ts','src/new.ts','README.md','src/ghost.ts');
 assert.deepEqual(result.counts,{files:4,lines:4+5});
 assert.deepEqual(report(dir,'--files','./src\\app.ts').counts,{files:1,lines:4},'a ./ prefix and Windows separators are normalized');
 assert.deepEqual(report(dir,'--files','src/app.ts','src/app.ts').counts,{files:1,lines:4},'a repeated path counts once');
 assert.deepEqual(report(dir,'--files',join(dir,'src/app.ts')).counts,{files:1,lines:4},'an absolute path inside the project is relative to it');
});

test('--files: a path is a literal name, never a pathspec, and nothing outside the root is read',async t=>{
 const dir=repo(t);
 edit(dir,2);
 assert.deepEqual(report(dir,'--files','src/*.ts').counts,{files:1,lines:0},'a glob is not expanded by git');
 assert.deepEqual(report(dir,'--files',':(top)src/app.ts').counts,{files:1,lines:0},'pathspec magic is not interpreted');
 for(const bad of ['../outside.ts','a/../../outside.ts',join(tmpdir(),'outside.ts')]){
  const result=cli(dir,'--files',bad);assert.equal(result.status,2,bad);assert.match(result.stderr,/outside|project root/i,bad);
 }
 const dirResult=cli(dir,'--files','src');assert.equal(dirResult.status,2);assert.match(dirResult.stderr,/director/i);
});

test('--diff <range>: the committed range only, with ranges as git writes them',async t=>{
 const dir=repo(t);
 const a=git(dir,'rev-parse','HEAD').trim();
 put(dir,'src/auth/login.ts','x\ny\n');commitAll(dir,'b');
 const b=git(dir,'rev-parse','HEAD').trim();
 edit(dir,2);commitAll(dir,'c');
 put(dir,'src/payments.ts','dirty\n');   // untracked: not part of a committed range
 edit(dir,5);                            // a dirty tracked edit: not part of a committed range either
 let result=report(dir,'--diff',`${a}..${b}`);
 assert.equal(result.level,'N2');assert.deepEqual(result.counts,{files:1,lines:2});assert.deepEqual(ids(result),['auth']);
 result=report(dir,'--diff',`${b}..HEAD`);
 assert.equal(result.level,'N0');assert.deepEqual(result.counts,{files:1,lines:4});assert.deepEqual(result.signals,[]);
 result=report(dir,'--diff',`${a}...HEAD`);assert.deepEqual(result.counts,{files:2,lines:6});assert.deepEqual(ids(result),['auth']);
 result=report(dir,'--diff','HEAD~1..HEAD');assert.deepEqual(result.counts,{files:1,lines:4});
});

test('--diff: a bad range is exit 2 with git\'s reason, and the range is an argument, never a shell command or an option',async t=>{
 const dir=repo(t);
 const bad=cli(dir,'--diff','no-such-revision..HEAD');
 assert.equal(bad.status,2);assert.match(bad.stderr,/no-such-revision/);
 const marker=join(dir,'pwned');
 for(const range of ['HEAD; touch pwned','HEAD && touch pwned','$(touch pwned)','`touch pwned`','HEAD|touch pwned']){
  const result=cli(dir,'--diff',range);assert.equal(result.status,2,range);
 }
 assert.equal(existsSync(marker),false,'no shell ran');
 const output=join(dir,'leak.txt');
 const option=cli(dir,'--diff',`--output=${output}`);
 assert.equal(option.status,2);assert.equal(existsSync(output),false,'a range that looks like an option is refused');
 assert.equal(cli(dir,'--diff').status,2);
});

test('outside a Git repository --files still classifies; the other modes are exit 2',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'pelizzai-risk-plain-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 put(dir,'src/auth.ts',lines(3));put(dir,'src/util.ts',lines(2));
 const result=report(dir,'--files','src/auth.ts');
 assert.equal(result.level,'N2');assert.deepEqual(result.counts,{files:1,lines:3});
 assert.deepEqual(ids(report(dir,'--files','src/util.ts')),[]);
 assert.equal(cli(dir).status,2);assert.match(cli(dir).stderr,/Git/);
 assert.equal(cli(dir,'--diff','HEAD~1..HEAD').status,2);
});

test('a project that is a subfolder of the repository sees only its own paths, relative to itself',async t=>{
 const dir=repo(t,{...BASE,'apps/web/src/a.ts':lines(3),'apps/api/src/b.ts':lines(3)});
 put(dir,'apps/web/src/a.ts',lines(4));put(dir,'apps/api/src/b.ts',lines(9));put(dir,'apps/web/src/auth.ts','x\n');
 const result=report(join(dir,'apps/web'));
 assert.deepEqual(result.counts,{files:2,lines:2});assert.deepEqual(signalOf(result,'auth').evidence,['src/auth.ts']);
});

// ---------------------------------------------------------------- declared signals and usage

test('--signal declares a signal, repeatably, whatever the files say',async t=>{
 const dir=repo(t);edit(dir,1);
 const result=report(dir,'--signal','money','--signal','nontrivial-rollback','--signal','money');
 assert.equal(result.level,'N2');
 assert.deepEqual(result.signals.map(s=>[s.id,s.source]),[['money','declared'],['nontrivial-rollback','declared']]);
 const both=report(dir,'--signal','auth','--files','src/auth.ts');
 assert.equal(signalOf(both,'auth').source,'declared');assert.deepEqual(signalOf(both,'auth').evidence,['src/auth.ts']);
 for(const bad of ['Not A Signal','-x','','a/b'])assert.equal(cli(dir,'--signal',bad).status,2,JSON.stringify(bad));
 assert.equal(cli(dir,'--signal').status,2);
});

test('usage errors are exit 2: --files with --diff, --files with nothing, an option of another command',async t=>{
 const dir=repo(t);
 assert.equal(cli(dir,'--files','a.ts','--diff','HEAD~1..HEAD').status,2);
 assert.equal(cli(dir,'--files').status,2);
 assert.equal(cli(dir,'--files','--signal','money').status,2);
 assert.equal(cli(dir,'--diff','a..b','--diff','c..d').status,2);
 const doctor=spawnSync(process.execPath,[entry,'doctor','--files','a.ts','--project',dir],{encoding:'utf8',cwd:dir,windowsHide:true});
 assert.equal(doctor.status,2);assert.match(doctor.stderr,/--files/);
 const help=spawnSync(process.execPath,[entry,'--help'],{encoding:'utf8'});
 assert.match(help.stdout,/risk/);assert.match(help.stdout,/--files/);assert.match(help.stdout,/--diff/);assert.match(help.stdout,/--signal/);
});

// ---------------------------------------------------------------- config.yml

const withConfig=(t,yaml,files=BASE)=>repo(t,{...files,'pelizzai/config.yml':yaml});

test('config: n0 thresholds replace the defaults and are reported',async t=>{
 const dir=withConfig(t,'risk:\n  n0: { maxFiles: 3, maxLines: 5 }\n');
 put(dir,'src/a.ts','1\n2\n');put(dir,'src/b.ts','1\n2\n');
 let result=report(dir);
 assert.equal(result.level,'N0');assert.deepEqual(result.thresholds,{maxFiles:3,maxLines:5});assert.deepEqual(result.counts,{files:2,lines:4});
 put(dir,'src/c.ts','1\n2\n');
 result=report(dir);assert.equal(result.level,'N1','six lines is over maxLines 5');
 const partial=withConfig(t,'risk:\n  n0:\n    maxLines: 2\n');
 put(partial,'src/a.ts','1\n2\n3\n');
 assert.deepEqual(report(partial).thresholds,{maxFiles:1,maxLines:2},'a missing field keeps its default');
 assert.equal(report(partial).level,'N1');
 const zero=withConfig(t,'risk:\n  n0: { maxFiles: 0, maxLines: 0 }\n');put(zero,'src/a.ts','1\n');
 assert.equal(report(zero).level,'N1');
});

test('config: a keyword and a path are added to the built-ins, not instead of them',async t=>{
 const dir=withConfig(t,'risk:\n  signals:\n    money:\n      keywords: [Ledger]\n      paths: ["apps/shop/**"]\n');
 put(dir,'src/ledger.ts','x\n');
 let result=report(dir);
 assert.deepEqual(result.signals,[{id:'money',source:'config',evidence:['src/ledger.ts']}]);assert.equal(result.level,'N2');
 rmSync(join(dir,'src/ledger.ts'));put(dir,'apps/shop/cart/item.ts','x\n');
 assert.deepEqual(report(dir).signals,[{id:'money',source:'config',evidence:['apps/shop/cart/item.ts']}]);
 rmSync(join(dir,'apps/shop'),{recursive:true});put(dir,'src/payment.ts','x\n');
 assert.deepEqual(report(dir).signals,[{id:'money',source:'path',evidence:['src/payment.ts']}],'the built-in keyword still fires');
 const without=repo(t);put(without,'src/ledger.ts','x\n');
 assert.deepEqual(report(without).signals,[],'the same path with no config is not a signal');
 const both=withConfig(t,'risk:\n  signals:\n    money:\n      keywords: [payment]\n');put(both,'src/payment.ts','x\n');
 assert.equal(report(both).signals[0].source,'path','a built-in match wins the source over a config one');
});

test('config: a new signal id of the project fires like any other',async t=>{
 const dir=withConfig(t,'risk:\n  signals:\n    compliance:\n      keywords: [audit]\n      paths: ["legal/**"]\n');
 put(dir,'src/audit-log.ts','x\n');put(dir,'legal/terms.md','x\n');
 const result=report(dir);
 assert.deepEqual(result.signals,[{id:'compliance',source:'config',evidence:['legal/terms.md','src/audit-log.ts']}]);
});

test('config: defaults false turns the built-ins of that signal off, and only that signal',async t=>{
 const dir=withConfig(t,'risk:\n  signals:\n    money:\n      defaults: false\n      paths: ["apps/billing/**"]\n');
 put(dir,'src/payment.ts','x\n');
 assert.deepEqual(report(dir).signals,[],'the built-in keyword is off');
 put(dir,'apps/billing/a.ts','x\n');
 assert.deepEqual(report(dir).signals,[{id:'money',source:'config',evidence:['apps/billing/a.ts']}]);
 put(dir,'src/auth.ts','x\n');
 assert.deepEqual(ids(report(dir)),['auth','money'],'the other signals keep their defaults');
 const off=withConfig(t,'risk:\n  signals:\n    auth:\n      defaults: false\n');put(off,'src/auth.ts','x\n');
 assert.deepEqual(report(off).signals,[]);assert.equal(report(off).level,'N0');
 const manifest=withConfig(t,'risk:\n  signals:\n    new-integration:\n      defaults: false\n',{...BASE,'package.json':'{"dependencies":{}}\n'});
 put(manifest,'package.json','{"dependencies":{"a":"1.0.0"}}\n');
 assert.deepEqual(report(manifest).signals,[],'the manifest detector is the built-in of new-integration');
 const greenDir=repo(t,{'pelizzai/config.yml':'risk:\n  signals:\n    greenfield:\n      defaults: false\n','src/a.ts':'x\n'},{commit:false});
 assert.deepEqual(report(greenDir).signals,[],'no commit is not greenfield when the project turns it off');
});

test('config: ignore removes paths from the signals and from the size',async t=>{
 const dir=withConfig(t,'risk:\n  ignore: ["docs/**", "**/*.snap", "package-lock.json"]\n');
 put(dir,'docs/auth/login.md',lines(80));put(dir,'src/__snapshots__/a.snap',lines(80));put(dir,'package-lock.json',lines(80));
 edit(dir,2);
 const result=report(dir);
 assert.deepEqual(result.signals,[]);assert.deepEqual(result.counts,{files:1,lines:4});assert.equal(result.level,'N0');
 assert.deepEqual(report(dir,'--files','docs/auth/login.md','src/app.ts').counts,{files:1,lines:4},'--files honors it too');
 const plain=repo(t);put(plain,'docs/auth/login.md',lines(80));
 assert.equal(report(plain).level,'N2','the same file with no ignore is a signal');
});

test('consequence: in a project whose domain is a signal almost everything is N2 by the built-ins, and config.yml adjusts it',async t=>{
 const files={...BASE,'apps/billing/src/utils/format.ts':'export {};\n','apps/billing/src/components/Button.tsx':'export {};\n'};
 const dir=repo(t,files);
 put(dir,'apps/billing/src/utils/format.ts','export const a = 1;\n');
 let result=report(dir);
 assert.equal(result.level,'N2');assert.deepEqual(signalOf(result,'money').evidence,['apps/billing/src/utils/format.ts']);
 put(dir,'pelizzai/config.yml','risk:\n  signals:\n    money:\n      defaults: false\n      keywords: [invoice]\n');commitAll(dir,'config');
 put(dir,'apps/billing/src/utils/format.ts','export const a = 2;\n');
 assert.equal(report(dir).level,'N0','the project turned the folder name off');
 put(dir,'apps/billing/src/invoice/total.ts','x\n');
 assert.equal(report(dir).level,'N2','and kept what really is money');
 const ignored=repo(t,files);
 put(ignored,'pelizzai/config.yml','risk:\n  ignore: ["apps/billing/src/utils/**"]\n');commitAll(ignored,'config');
 put(ignored,'apps/billing/src/utils/format.ts','export const a = 3;\n');
 assert.equal(report(ignored).level,'N0');
});

test('config: other keys of config.yml and a missing or empty risk section are fine',async t=>{
 const dir=repo(t);edit(dir,1);
 for(const yaml of ['version: 1\nlimits:\n  depth: 2\n','risk:\n','# risk:\n#   n0: { maxFiles: 9 }\n','risk: {}\n','risk:\n  signals:\n    money:\n','']){
  put(dir,'pelizzai/config.yml',yaml);
  assert.deepEqual(report(dir,'--files','src/app.ts'),{level:'N0',signals:[],counts:{files:1,lines:2},thresholds:{maxFiles:1,maxLines:50},callerMustConfirm:['declared verification','trivial rollback']},JSON.stringify(yaml));
 }
});

test('config: an invalid config.yml is exit 2 with a message naming the file and the problem',async t=>{
 const INVALID=[
  ['key: [unclosed\n',/config\.yml/],
  ['version: 1\nversion: 2\n',/config\.yml/],
  ['- a\n- list\n',/config\.yml/],
  ['null\n',/mapping/],
  ['~\n',/mapping/],
  ['risk: 5\n',/risk/],
  ['risk: [a]\n',/risk/],
  ['risk:\n  signal: {}\n',/risk\.signal/],
  ['risk:\n  n0: { maxFile: 2 }\n',/maxFile/],
  ['risk:\n  n0: { maxFiles: "two" }\n',/maxFiles/],
  ['risk:\n  n0: { maxFiles: -1 }\n',/maxFiles/],
  ['risk:\n  n0: { maxLines: 1.5 }\n',/maxLines/],
  ['risk:\n  n0: 3\n',/n0/],
  ['risk:\n  signals: [money]\n',/signals/],
  ['risk:\n  signals:\n    money: yes\n',/money/],
  ['risk:\n  signals:\n    money:\n      path: ["a/**"]\n',/money\.path/],
  ['risk:\n  signals:\n    money:\n      keywords: ledger\n',/keywords/],
  ['risk:\n  signals:\n    money:\n      keywords: [1.5, "two words"]\n',/keywords/],
  ['risk:\n  signals:\n    money:\n      keywords: [SignIn]\n',/keywords.*one word/],
  ['risk:\n  signals:\n    money:\n      keywords: ["sign in"]\n',/keywords/],
  ['risk:\n  signals:\n    money:\n      keywords: ["sub-ledger"]\n',/keywords/],
  ['risk:\n  signals:\n    money:\n      paths: [""]\n',/paths/],
  ['risk:\n  signals:\n    money:\n      paths: ["apps\\\\billing"]\n',/paths/],
  ['risk:\n  signals:\n    money:\n      defaults: "no"\n',/defaults/],
  ['risk:\n  signals:\n    "Bad Id":\n      defaults: false\n',/Bad Id/],
  ['risk:\n  ignore: "docs/**"\n',/ignore/],
  ['risk:\n  ignore: [1]\n',/ignore/],
 ];
 const dir=repo(t);
 for(const [yaml,pattern] of INVALID){
  put(dir,'pelizzai/config.yml',yaml);
  const result=cli(dir);
  assert.equal(result.status,2,`${JSON.stringify(yaml)}: ${result.stdout}${result.stderr}`);
  assert.equal(result.stdout,'',`${JSON.stringify(yaml)}: no report on stdout`);
  assert.match(result.stderr,/config\.yml/,JSON.stringify(yaml));assert.match(result.stderr,pattern,JSON.stringify(yaml));
  assert.ok(!/\bat .*\.mjs:\d+/.test(result.stderr),'a message, not a stack trace');
 }
});

// ---------------------------------------------------------------- calibration

test('real-world paths that are not risk are not N2',async()=>{
 const dir=shared();
 const result=await classify(dir,{files:['src/components/Button.tsx','docs/README.md','src/utils/format.ts','tests/unit/date.test.ts','src/hooks/useScroll.ts']});
 assert.deepEqual(result.signals,[]);assert.equal(result.level,'N1','five files: not N0, but no signal');
});

// ---------------------------------------------------------------- review round: fixes

test('--diff needs a range: a single revision would compare the working tree, so it is exit 2',async t=>{
 const dir=repo(t);
 edit(dir,2);put(dir,'src/auth.ts','x\n');
 git(dir,'commit','--allow-empty','-q','-m','release..notes');
 for(const single of ['HEAD','HEAD~0','main','HEAD^{/release..notes}']){
  const result=cli(dir,'--diff',single);
  assert.equal(result.status,2,`${single}: ${result.stdout}`);assert.equal(result.stdout,'');
  assert.match(result.stderr,/range/);assert.match(result.stderr,/\.\./);
 }
 assert.throws(()=>risk.classify({root:dir,diff:'HEAD'}),/range/);
 assert.equal(cli(dir,'--diff','HEAD..HEAD').status,0,'an empty range is still a range');
 assert.equal(cli(dir,'--diff','HEAD...HEAD').status,0);
});

test('a signal id inherited from Object.prototype is an ordinary signal, not a crash',async t=>{
 const dir=repo(t,{...BASE,'pelizzai/config.yml':'risk:\n  signals:\n    constructor:\n      keywords: [audit]\n','src/audit.ts':'x\n'});
 const result=await classify(dir,{files:['src/audit.ts']});
 assert.equal(result.level,'N2');
 assert.deepEqual(signalOf(result,'constructor'),{id:'constructor',source:'config',evidence:['src/audit.ts']});
 const declared=cliReport(dir,'--signal','constructor','--files','README.md');
 assert.equal(declared.level,'N2');
 assert.equal(declared.signals.some(signal=>signal.id==='constructor'&&signal.source==='declared'),true);
});

test('a big untracked file is counted by streaming, never as zero lines; a big binary one is a file with none',async t=>{
 const dir=repo(t);
 const size=17*1024*1024; // over the old 16 MiB read limit
 writeFileSync(join(dir,'src/huge.txt'),Buffer.alloc(size,'x\n'));
 let result=report(dir);
 assert.deepEqual(result.counts,{files:1,lines:size/2});assert.equal(result.level,'N1');
 assert.deepEqual(report(dir,'--files','src/huge.txt').counts,{files:1,lines:size/2});
 const binary=Buffer.alloc(size,'x\n');binary[10]=0;
 writeFileSync(join(dir,'src/huge.txt'),binary);
 assert.deepEqual(report(dir).counts,{files:1,lines:0});
 writeFileSync(join(dir,'src/huge.txt'),Buffer.concat([Buffer.alloc(size,'x\n'),Buffer.from('tail')]));
 assert.equal(report(dir).counts.lines,size/2+1,'a last line without a newline counts');
});

test('signal auth: authn, sign in and log in as two words, a trailing version number',async()=>{
 const dir=shared();
 for(const path of ['src/authn.ts','src/SignInForm.tsx','web/sign-in.tsx','web/sign_in/page.tsx','web/sign-up/page.tsx','web/SignUp.tsx','src/log-in.ts','src/LogOut.tsx','src/log.out.ts','src/oauth2.ts','src/auth0/client.ts','src/OAuth2Provider.ts'])
  assert.deepEqual(ids(await classify(dir,{files:[path]})),['auth'],path);
 for(const path of ['src/blog-index.ts','src/catalog-index.ts','src/design-system.ts','src/sign/in-memory.ts','src/log-input.ts','src/sign.ts','docs/sign-off.md','src/signature.ts'])
  assert.ok(!ids(await classify(dir,{files:[path]})).includes('auth'),path);
 assert.ok(ids(await classify(dir,{files:['src/login.ts']})).includes('auth'),'login as one word still fires');
 assert.deepEqual(ids(await classify(dir,{files:['src/authz.ts']})),['authz'],'authz is a keyword of authz');
 assert.deepEqual(ids(await classify(dir,{files:['src/blog-index.ts','src/k8s.yaml']})),['infrastructure'],'a trailing number is only an extra comparison: k8s still matches whole');
});

test('config: a keyword of the project also matches with its trailing digits removed, and a camelCase keyword is refused',async t=>{
 const dir=withConfig(t,'risk:\n  signals:\n    money:\n      keywords: [ledger]\n');
 put(dir,'src/ledger2.ts','x\n');
 assert.deepEqual(ids(report(dir)),['money']);
 const bad=withConfig(t,'risk:\n  signals:\n    money:\n      keywords: [SignIn]\n');
 const result=cli(bad);assert.equal(result.status,2);assert.match(result.stderr,/SignIn/);assert.match(result.stderr,/one word/);
});

test('a mis-cased --files path resolves to the tracked name on a case-insensitive filesystem',async t=>{
 const dir=repo(t);
 edit(dir,2);
 if(!existsSync(join(dir,'SRC','APP.TS'))){t.skip('this filesystem is case-sensitive');return;}
 const result=report(dir,'--files','SRC/APP.TS');
 assert.deepEqual(result.counts,{files:1,lines:4},'the diff of src/app.ts, not an untracked file');
 const named=report(dir,'--files','SRC/Auth.ts','SRC/APP.TS');
 assert.deepEqual(named.counts.files,2);
 put(dir,'src/Auth.ts','x\n');
 assert.deepEqual(report(dir,'--files','SRC/AUTH.TS').signals[0].evidence,['src/Auth.ts'],'the evidence uses the name on disk');
});

test('config: ignore takes a bare folder name as the folder and everything below it',async t=>{
 for(const entry of ['docs','docs/','"./docs"']){
  const dir=withConfig(t,`risk:\n  ignore: [${entry}]\n`);
  put(dir,'docs/auth/login.md',lines(80));put(dir,'docs/a.md',lines(3));
  edit(dir,1);
  const result=report(dir);
  assert.deepEqual(result.counts,{files:1,lines:2},entry);assert.deepEqual(result.signals,[],entry);
 }
 const sibling=withConfig(t,'risk:\n  ignore: [docs]\n');
 put(sibling,'docs-extra/auth/login.md','x\n');put(sibling,'src/docs','x\n');
 assert.deepEqual(report(sibling).counts.files,2,'only the folder itself, not names that merely start with it');
});

test('lockfiles are not read for keywords, still count for size, and the manifest is still read',async t=>{
 const LOCKFILES=['package-lock.json','npm-shrinkwrap.json','yarn.lock','pnpm-lock.yaml','Cargo.lock','poetry.lock','Gemfile.lock','composer.lock','go.sum','uv.lock','flake.lock'];
 const dir=repo(t,{...BASE,'package.json':'{"version":"1.0.0","dependencies":{"a":"1.0.0"}}\n'});
 put(dir,'package.json','{"version":"1.1.0","dependencies":{"a":"1.0.0"}}\n');
 for(const name of LOCKFILES)put(dir,name,lines(30));
 put(dir,'apps/web/yarn.lock',lines(30));
 const result=report(dir);
 assert.deepEqual(result.signals,[],JSON.stringify(result.signals));
 assert.equal(result.level,'N1');assert.deepEqual(result.counts,{files:1+LOCKFILES.length+1,lines:2+30*(LOCKFILES.length+1)},'they count for size');
 assert.deepEqual(ids(await classify(dir,{files:['package.json','package-lock.json']})),[]);
 put(dir,'package.json','{"version":"1.1.0","dependencies":{"a":"1.0.0","b":"1.0.0"}}\n');
 const added=report(dir);
 assert.deepEqual(added.signals,[{id:'new-integration',source:'manifest',evidence:['package.json']}],'the manifest is still read');
 const other=repo(t);
 put(other,'src/lock/file.ts','x\n');put(other,'package-lock.json.bak','x\n');
 assert.deepEqual(signalOf(report(other),'concurrency').evidence,['package-lock.json.bak','src/lock/file.ts'],'only a lockfile by its basename is excluded');
});
