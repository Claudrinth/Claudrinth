import assert from 'node:assert/strict';
import {parseRoute,projectHash,projectHref,categoryHash,readRoute,siteURL,validSlug} from '../assets/routes.js';

let checks = 0;
function check(name,run) {
  run();
  checks++;
  console.log('PASS '+name);
}

const uuid = '123e4567-e89b-12d3-a456-426614174000';
const id = 'community-'+uuid;
const short = '#m/~Ej5FZ-ibEtOkVkJmFBdAAA';
const repositoryBase = 'https://claudrinth.github.io/Claudrinth/';
const domainBase = 'https://example.test/';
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
check('unmigrated project links preserve the explicit GitHub Pages base',() => {
  for (const current of [repositoryBase,repositoryBase+'index.html',repositoryBase+'add-mod.html',repositoryBase+'project/fabric-api']) {
    assert.equal(new URL(projectHref(id,'description',repositoryBase),current).href,repositoryBase+short);
  }
});
check('fallback project links also work on a custom-domain root',() => assert.equal(projectHref('starter-mod','description',domainBase),domainBase+'#m/starter-mod'));
check('registered project slugs generate the requested clean address',() => {
  assert.equal(projectHref({id,slug:'fabric-api'},'description',repositoryBase),repositoryBase+'project/fabric-api');
  assert.equal(projectHref({id,slug:'fabric-api'},'description',domainBase),domainBase+'project/fabric-api');
});
check('clean project links include only the needed tab path',() => {
  for (const tab of ['gallery','changelog','versions']) {
    assert.equal(projectHref({id,slug:'fabric-api'},tab,repositoryBase),repositoryBase+'project/fabric-api/'+tab);
  }
  assert.equal(projectHref({id,slug:'fabric-api'},'invalid',repositoryBase),repositoryBase+'project/fabric-api');
});
check('an old row or invalid untrusted slug falls back to its stable ID',() => {
  for (const slug of [undefined,null,'x','A-B-C','bad/path','a'.repeat(41)]) {
    assert.equal(projectHref({id,slug},'versions',repositoryBase),repositoryBase+short+'/versions');
  }
});
check('site links resolve from the installed base rather than a current project path',() => {
  for (const base of [repositoryBase,domainBase,'https://example.test/community/']) {
    assert.equal(siteURL('',base),base);
    assert.equal(siteURL('add-mod.html',base),base+'add-mod.html');
    assert.equal(siteURL('assets/mod-icon.svg',base),base+'assets/mod-icon.svg');
    assert.equal(siteURL(categoryHash('utility'),base),base+'#c/utility');
  }
});
check('clean project paths parse on repository, root-domain and nested installs',() => {
  for (const base of [repositoryBase,domainBase,'https://example.test/community/']) {
    assert.deepEqual(readRoute(base+'project/fabric-api',base),{kind:'project',slug:'fabric-api',tab:'description',legacy:false});
    for (const tab of ['description','gallery','changelog','versions']) {
      for (const ending of ['','/']) {
        assert.deepEqual(readRoute(base+'project/fabric-api/'+tab+ending,base),{kind:'project',slug:'fabric-api',tab,legacy:false});
      }
    }
  }
});
check('the root and index always select home or an explicitly requested category',() => {
  for (const base of [repositoryBase,domainBase]) {
    for (const file of ['','index.html']) {
      assert.deepEqual(readRoute(base+file,base),{kind:'home'});
      assert.deepEqual(readRoute(base+file+'?unrelated=1',base),{kind:'home'});
      assert.deepEqual(readRoute(base+file+'#c/technology',base),{kind:'category',category:'technology'});
    }
  }
});
check('legacy and compact hashes stay readable under the installed base',() => {
  for (const base of [repositoryBase,domainBase]) {
    assert.deepEqual(readRoute(base+short,base),parseRoute(short));
    assert.deepEqual(readRoute(base+'index.html#project='+id+'&tab=gallery',base),{kind:'project',projectId:id,tab:'gallery',legacy:true});
  }
});
check('clean paths take precedence over unrelated fragments and query parameters',() => {
  assert.deepEqual(readRoute(repositoryBase+'project/fabric-api/versions?ref=link#c/utility',repositoryBase),{kind:'project',slug:'fabric-api',tab:'versions',legacy:false});
});
check('valid current and former address names use the same route shape',() => {
  for (const slug of ['fabric-api','previous-api-name']) {
    assert.deepEqual(readRoute(repositoryBase+'project/'+slug,repositoryBase),{kind:'project',slug,tab:'description',legacy:false});
  }
  // The database resolver maps an old name to a row with its current slug.
  assert.equal(projectHref({id,slug:'fabric-api'},'gallery',repositoryBase),repositoryBase+'project/fabric-api/gallery');
});
check('encoded ASCII characters decode without allowing encoded path separators',() => {
  assert.deepEqual(readRoute(repositoryBase+'project/fabric%2Dapi',repositoryBase),{kind:'project',slug:'fabric-api',tab:'description',legacy:false});
  for (const path of ['project/fabric%2Fapi','project/fabric%5Capi','project/%00abc','project/%ZZ','project/%E0%A4%A']) {
    assert.deepEqual(readRoute(repositoryBase+path,repositoryBase),{kind:'not-found'},path);
  }
});
check('unknown, outside-base, cross-origin and malformed paths stay not found',() => {
  for (const href of [
    repositoryBase+'project/',repositoryBase+'project/ab',repositoryBase+'project/'+'a'.repeat(41),
    repositoryBase+'project/Fabric-API',repositoryBase+'project/bad--slug',repositoryBase+'project/-bad',
    repositoryBase+'project/bad-',repositoryBase+'project/fabric-api/unknown',
    repositoryBase+'project/fabric-api/versions/extra',repositoryBase+'project/fabric-api//',
    repositoryBase+'project/fabric-api/project/other',repositoryBase+'missing',repositoryBase+'add-mod.html',
    'https://claudrinth.github.io/Claudrinth-other/project/fabric-api',
    'https://claudrinth.github.io/project/fabric-api','https://other.test/Claudrinth/project/fabric-api',
    'javascript:alert(1)','https://[invalid'
  ]) assert.deepEqual(readRoute(href,repositoryBase),{kind:'not-found'},href);
});
check('slug validation matches the backend address boundaries',() => {
  for (const slug of ['abc','123','fabric-api','a'.repeat(40)]) assert.equal(validSlug(slug),true,slug);
  for (const slug of [null,42,{},'', 'ab','a'.repeat(41),'Fabric-api','-abc','abc-','abc--def','abc def','mød']) assert.equal(validSlug(slug),false,String(slug));
});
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
