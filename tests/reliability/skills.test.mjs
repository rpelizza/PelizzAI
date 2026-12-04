import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const validator=fileURLToPath(new URL('../../scripts/validate-skills.mjs',import.meta.url));
const run=dir=>spawnSync(process.execPath,[validator,'--skills-root',dir,'--json'],{encoding:'utf8'});
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'pelizzai-skills-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('an invalid description does not hide an invalid core H1',t=>{
 const dir=fixture(t);mkdirSync(join(dir,'pelizzai-core'));
 for(const description of ['true','""','[]']) {
  writeFileSync(join(dir,'pelizzai-core/SKILL.md'),`---\nname: pelizzai-core\ndescription: ${description}\n---\n# Wrong title\n`);
  const result=run(dir);assert.equal(result.status,1,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).violations.map(x=>x.rule),['description','h1-matches-name']);
 }
});
test('empty skills root reports the skills-root rule',t=>{
  const result=run(fixture(t));assert.equal(result.status,1);
  assert.deepEqual(JSON.parse(result.stdout).violations.map(x=>x.rule),['skills-root']);
});
test('missing and non-directory roots identify the selected CLI option',t=>{
  const dir=fixture(t),file=join(dir,'file');writeFileSync(file,'not a directory');
  for(const path of [join(dir,'missing'),file]) {
    const result=run(path);assert.equal(result.status,2);
    assert.match(result.stderr,/--skills-root.*not an existing directory/);
    assert.doesNotMatch(result.stderr,/at .*\.mjs/);
  }
});
for(const [label,fields,rule] of [
  ['unquoted colon','description: Use for login. Near miss: public pages.','frontmatter'],
  ['duplicate key','name: app-auth\ndescription: Login','frontmatter'],
  ['invalid inner quotes','description: "Use "auth": valid"','frontmatter'],
  ['sequence description','description: [login, session]','description'],
  ['numeric description','description: 123','description'],
  ['boolean description','description: true','description'],
  ['quoted description','description: "Use for login. Near miss: public pages."',null],
  ['folded description','description: >\n  Use for login.\n  Near miss: public pages.',null],
]) test('domain YAML: '+label,t=>{
  const dir=fixture(t);mkdirSync(join(dir,'app-auth'));
  writeFileSync(join(dir,'app-auth/SKILL.md'),'---\nname: app-auth\n'+fields+'\n---\n# Authentication\n');
  const result=run(dir);assert.equal(result.status,rule?1:0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).violations.map(x=>x.rule),rule?[rule]:[]);
});

function linkFixture(t, files) {
  const dir=fixture(t);
  for(const name of ['app-auth','other-skill']) {
    mkdirSync(join(dir,name),{recursive:true});
    writeFileSync(join(dir,name,'SKILL.md'),`---\nname: ${name}\ndescription: Use for ${name}.\n---\n# ${name}\n`);
  }
  for(const [path,text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir,path)),{recursive:true});
    writeFileSync(join(dir,path),text);
  }
  return dir;
}
const brokenLinks=dir=>{
  const result=run(dir);
  return {status:result.status,found:JSON.parse(result.stdout).violations.filter(x=>x.rule==='broken-link')};
};
test('broken-link: a missing target in a reference is a violation with its line',t=>{
  const dir=linkFixture(t,{'app-auth/references/a.md':'# A\n\nSee [the page](missing.md) for more.\n'});
  const {status,found}=brokenLinks(dir);
  assert.equal(status,1);
  assert.equal(found.length,1);
  assert.match(found[0].file,/app-auth\/references\/a\.md$/);
  assert.equal(found[0].detail,'missing.md (line 3)');
});
test('broken-link: SKILL.md itself is scanned too',t=>{
  const dir=linkFixture(t,{});
  writeFileSync(join(dir,'app-auth/SKILL.md'),'---\nname: app-auth\ndescription: Use for login.\n---\n# app-auth\n[gone](references/gone.md)\n');
  const {found}=brokenLinks(dir);
  assert.deepEqual(found.map(x=>x.detail),['references/gone.md (line 6)']);
});
test('broken-link: valid targets resolve from the file folder, including other skills and fragments',t=>{
  const dir=linkFixture(t,{
    'app-auth/references/a.md':'[same](b.md) [up](../SKILL.md) [other](../../other-skill/references/c.md#part) [q](b.md?x=1) [enc](d%20e.md)\n',
    'app-auth/references/b.md':'# B\n',
    'app-auth/references/d e.md':'# D\n',
    'other-skill/references/c.md':'# C\n',
  });
  const {status,found}=brokenLinks(dir);
  assert.deepEqual(found,[]);
  assert.equal(status,0);
});
test('broken-link: a target relative to the skills root instead of the file folder is a violation',t=>{
  const dir=linkFixture(t,{
    'app-auth/references/a.md':'[wrong](other-skill/references/c.md)\n',
    'other-skill/references/c.md':'# C\n',
  });
  assert.deepEqual(brokenLinks(dir).found.map(x=>x.detail),['other-skill/references/c.md (line 1)']);
});
test('broken-link: fenced blocks, inline code, anchors, externals, absolute and template targets are ignored',t=>{
  const dir=linkFixture(t,{'app-auth/references/a.md':[
    '```md','[fenced](nope.md)','```',
    '~~~','[tilde](nope.md)','~~~',
    'Inline `[code](nope.md)` and ``[double](nope.md)`` here.',
    '[anchor](#section) [web](https://example.com/x.md) [mail](mailto:a@b.c) [abs](/etc/x.md)',
    '[tpl](<name>.md) [tpl2](references/{name}.md) [spaced](two words.md)',
    ''].join('\n')});
  const {status,found}=brokenLinks(dir);
  assert.deepEqual(found,[]);
  assert.equal(status,0);
});
test('broken-link: the line after a closed fence is scanned again',t=>{
  const dir=linkFixture(t,{'app-auth/references/a.md':'```\n[in](nope.md)\n```\n[out](nope2.md)\n'});
  assert.deepEqual(brokenLinks(dir).found.map(x=>x.detail),['nope2.md (line 4)']);
});

// Skill size advisory in the hot-path report: reported, never enforced.
const meter=fileURLToPath(new URL('../../scripts/measure-hotpath.mjs',import.meta.url));
const repoRoot=fileURLToPath(new URL('../..',import.meta.url));
// A disposable root holding a copy of the meter, a minimal budget and one SKILL.md per entry of
// `sizes` (name -> exact bytes). The meter resolves its budget beside itself, so the sandbox is how
// a test supplies a different advisory without adding a CLI option.
function meterFixture(t,sizes,budgetPatch={}) {
  const dir=fixture(t);mkdirSync(join(dir,'scripts'));
  copyFileSync(meter,join(dir,'scripts/measure-hotpath.mjs'));
  writeFileSync(join(dir,'scripts/harness-budget.json'),JSON.stringify({
    metadataFrom:'.claude/skills',fragments:{},
    routes:[{id:'conceptual',label:'x',fragments:[],metadata:true,head:[],targetBytes:1}],
    skillSizeAdvisoryBytes:20000,...budgetPatch,
  }));
  for(const [name,bytes] of Object.entries(sizes)) {
    mkdirSync(join(dir,'.claude/skills',name),{recursive:true});
    const head=`---\nname: ${name}\ndescription: Use for ${name}.\n---\n`;
    writeFileSync(join(dir,'.claude/skills',name,'SKILL.md'),head+'x'.repeat(bytes-head.length));
  }
  return dir;
}
const meterRun=(dir,...flags)=>spawnSync(process.execPath,[join(dir,'scripts/measure-hotpath.mjs'),...flags],{encoding:'utf8',cwd:dir});
const SIZES={'sk-small':5000,'sk-below':19999,'sk-at':20000,'sk-above':20001};

// kills: the `skills` list or `skillSizeAdvisoryBytes` missing from --json; the advisory not read from the budget.
test('hot-path --json lists every skill by size, descending, flagging those at or above the advisory',t=>{
  const dir=meterFixture(t,SIZES);
  const result=meterRun(dir,'--json');assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(result.stdout);
  assert.equal(report.skillSizeAdvisoryBytes,20000);
  assert.deepEqual(report.skills,[
    {path:'.claude/skills/sk-above/SKILL.md',bytes:20001,overAdvisory:true},
    {path:'.claude/skills/sk-at/SKILL.md',bytes:20000,overAdvisory:true},
    {path:'.claude/skills/sk-below/SKILL.md',bytes:19999,overAdvisory:false},
    {path:'.claude/skills/sk-small/SKILL.md',bytes:5000,overAdvisory:false},
  ]);
});
// kills: the section missing from the text report; the threshold marked with > instead of >=; bytes not listed.
test('hot-path text report has a skill-size section that marks skills at or above the advisory',t=>{
  const dir=meterFixture(t,SIZES);
  const result=meterRun(dir);assert.equal(result.status,0,result.stderr);
  const lines=result.stdout.split('\n');
  const start=lines.findIndex(l=>/skill size/i.test(l));
  assert.notEqual(start,-1,result.stdout);
  const rows=lines.slice(start+1).filter(l=>l.includes('SKILL.md'));
  assert.deepEqual(rows.map(l=>/sk-[a-z]+/.exec(l)[0]),['sk-above','sk-at','sk-below','sk-small']);
  assert.deepEqual(rows.map(l=>/advisory/.test(l.replace(/^.*SKILL\.md/,''))),[true,true,false,false]);
  assert.match(rows[0],/20,001/);assert.match(rows[3],/5,000/);
});
// kills: size influencing `ok` or the exit code (an advisory low enough that every skill is over it).
test('hot-path exit code and ok do not depend on skill size',t=>{
  const dir=meterFixture(t,SIZES,{skillSizeAdvisoryBytes:1});
  for(const flags of [[],['--json']]) {
    const result=meterRun(dir,...flags);assert.equal(result.status,0,result.stderr);
  }
  const report=JSON.parse(meterRun(dir,'--json').stdout);
  assert.equal(report.ok,true);
  assert.equal(report.skills.every(s=>s.overAdvisory),true);
});
// kills: a missing or non-numeric advisory silently becoming NaN/undefined and flagging nothing.
test('hot-path treats an unusable skillSizeAdvisoryBytes as an unusable budget (exit 2)',t=>{
  for(const bad of [undefined,0,-1,'20000',null]) {
    const dir=meterFixture(t,SIZES,{skillSizeAdvisoryBytes:bad});
    const result=meterRun(dir,'--json');assert.equal(result.status,2,String(bad));
    assert.match(result.stderr,/skillSizeAdvisoryBytes/);
  }
});
// kills: a skill missing from the list; a marked set that differs from the real file sizes.
test('hot-path on the real repo lists every SKILL.md and marks exactly the ones at or above the advisory',()=>{
  const result=spawnSync(process.execPath,[meter,'--json'],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const report=JSON.parse(result.stdout);
  const advisory=JSON.parse(readFileSync(join(repoRoot,'scripts/harness-budget.json'),'utf8')).skillSizeAdvisoryBytes;
  assert.equal(report.skillSizeAdvisoryBytes,advisory);
  const expected=readdirSync(join(repoRoot,'.claude/skills'))
    .map(name=>join(repoRoot,'.claude/skills',name,'SKILL.md'))
    .filter(file=>{try{return statSync(file).isFile();}catch{return false;}})
    .map(file=>({path:file.slice(repoRoot.length).replaceAll('\\','/').replace(/^\//,''),bytes:statSync(file).size}));
  assert.ok(expected.length>0);
  assert.deepEqual(report.skills.map(s=>s.path).sort(),expected.map(s=>s.path).sort());
  const over=report.skills.filter(s=>s.overAdvisory).map(s=>s.path).sort();
  assert.deepEqual(over,expected.filter(s=>s.bytes>=advisory).map(s=>s.path).sort());
  for(const s of report.skills) assert.equal(s.bytes,expected.find(e=>e.path===s.path).bytes);
});
