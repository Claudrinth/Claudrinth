import assert from 'node:assert/strict';
import {parseRoute,projectHash,projectHref,categoryHash} from '../assets/routes.js';

let checks = 0;
function check(name,run) {
  run();
  checks++;
  console.log('PASS '+name);
}

const uuid = '123e4567-e89b-12d3-a456-426614174000';
const id = 'community-'+uuid;
const short = '#m/~Ej5FZ-ibEtOkVkJmFBdAAA';
check('known UUID uses exact 22-character Base64URL encoding',() => assert.equal(projectHash(id),short));
check('compact community link restores the complete ID',() => assert.deepEqual(parseRoute(short),{kind:'project',projectId:id,tab:'description',legacy:false}));
check('UUID casing is normalized',() => assert.equal(projectHash('community-'+uuid.toUpperCase()),short));
check('static project IDs stay readable',() => assert.equal(projectHash('starter-mod'),'#m/starter-mod'));
check('description tab has no redundant URL suffix',() => assert.equal(projectHash('starter-mod','description'),'#m/starter-mod'));
check('other tabs have compact suffixes',() => {
  for (const tab of ['gallery','changelog','versions']) {
    const hash = projectHash(id,tab);
    assert.equal(hash,short+'/'+tab);
    assert.equal(parseRoute(hash).tab,tab);
    assert.equal(parseRoute(hash).projectId,id);
  }
});
check('legacy long community URLs still restore IDs and tabs',() => assert.deepEqual(parseRoute('#project='+id+'&tab=versions'),{kind:'project',projectId:id,tab:'versions',legacy:true}));
check('legacy static and reversed-parameter URLs remain supported',() => {
  assert.equal(parseRoute('#project=starter-mod').projectId,'starter-mod');
  assert.equal(parseRoute('#tab=gallery&project=starter-mod').tab,'gallery');
});
check('legacy unknown tabs fall back to description',() => assert.equal(parseRoute('#project=starter-mod&tab=other').tab,'description'));
check('empty root routes open the category homepage',() => {
  for (const hash of ['', '#', '#/', '#home', '#app']) assert.deepEqual(parseRoute(hash),{kind:'home'});
});
check('category routes are readable and stable',() => {
  assert.equal(categoryHash('world-generation'),'#c/world-generation');
  assert.deepEqual(parseRoute(categoryHash('world-generation')),{kind:'category',category:'world-generation'});
});
check('optional leading slash is accepted',() => assert.equal(parseRoute('#/m/starter-mod/versions').tab,'versions'));
check('invalid/malformed hashes never throw or select a project',() => {
  for (const hash of [null,42,{},'#wat','#m/','#m/../versions','#m/%zz','#m/%2fadmin','#m/a/other','#m/a/versions/extra','#m/~bad','#m/~AAAAAAAAAAAAAAAAAAAAAB','#m/~AAAAAAAAAAAAAAAAAAAAA=','#c/','#c/a/b','#project=%00','#tab=versions']) {
    assert.deepEqual(parseRoute(hash),{kind:'not-found'},String(hash));
  }
});
check('invalid producer input is rejected',() => {
  for (const id of ['', '../bad','with space','A','hello/world']) assert.throws(() => projectHash(id));
  assert.throws(() => categoryHash('../bad'));
});
check('project links preserve the GitHub Pages subdirectory',() => {
  for (const base of ['https://claudrinth.github.io/Claudrinth/','https://claudrinth.github.io/Claudrinth/index.html','https://claudrinth.github.io/Claudrinth/add-mod.html']) {
    assert.equal(new URL(projectHref(id),base).href,'https://claudrinth.github.io/Claudrinth/'+short);
  }
});
check('project links also work on a custom-domain root',() => assert.equal(new URL(projectHref('starter-mod'),'https://example.test/add-mod.html').href,'https://example.test/#m/starter-mod'));
check('all byte values round-trip without collisions or unsafe URL characters',() => {
  const hashes = new Set();
  for (let n=0;n<256;n++) {
    const bytes = Buffer.from(Array.from({length:16},(_,i) => (n+i*17)%256));
    const hex = bytes.toString('hex');
    const value = `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
    const hash = projectHash('community-'+value);
    assert.equal(hash,'#m/~'+bytes.toString('base64url'));
    assert.equal(parseRoute(hash).projectId,'community-'+value);
    assert.match(hash,/^#m\/~[A-Za-z0-9_-]{22}$/);
    hashes.add(hash);
  }
  assert.equal(hashes.size,256);
});
console.log(`${checks} route checks passed.`);
