import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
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
