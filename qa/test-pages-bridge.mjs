/**
 * Execute the actual GitHub Pages 404 redirect and early boot script in Node VM.
 * This checks navigation/base-URL behavior, not a browser rendering engine or
 * GitHub's deployment configuration. Run: node qa/test-pages-bridge.mjs
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {readRoute} from '../assets/routes.js';

const html = await readFile(new URL('../404.html',import.meta.url),'utf8');
const boot = await readFile(new URL('../assets/boot.js',import.meta.url),'utf8');
const index = await readFile(new URL('../index.html',import.meta.url),'utf8');
const scripts = [...html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
assert.equal(scripts.length,1,'The test expects the single self-contained 404 bridge script.');
let checks = 0;
function check(name,run) { run(); checks++; console.log('PASS '+name); }

function run404(href) {
  const url = new URL(href);
  const redirects = [];
  const elements = new Map(['home','title','message'].map(id => [id,{href:'/Claudrinth/',textContent:''}]));
  const location = {href:url.href,origin:url.origin,pathname:url.pathname,search:url.search,hash:url.hash,replace:value => redirects.push(String(value))};
  const document = {getElementById:id => elements.get(id)};
  vm.runInNewContext(scripts[0],{URL,location,document},{filename:'404.html',timeout:1000});
  return {redirects,elements};
}

function runBoot(href,root) {
  const location = {href};
  const bases = [];
  const replacements = [];
  const document = {
    currentScript:{src:new URL('assets/boot.js?v=4.0.0',root).href},
    createElement:tag => ({tagName:tag.toUpperCase(),href:''}),
    head:{prepend:node => bases.unshift(node)}
  };
  const history = {replaceState:(_state,_unused,destination) => {
    const url = new URL(String(destination),location.href);
    assert.equal(url.origin,new URL(location.href).origin,'History must remain on the current origin.');
    replacements.push(url.href);
    location.href = url.href;
  }};
  vm.runInNewContext(boot,{URL,location,document,history},{filename:'assets/boot.js',timeout:1000});
  return {bases,replacements,location};
}

const bases = ['https://claudrinth.github.io/Claudrinth/','https://example.test/','https://example.test/community/'];
check('the boot script executes synchronously before styles and application modules',() => {
  const bootTag = index.match(/<script\b[^>]*src="assets\/boot\.js(?:\?[^\"]*)?"[^>]*><\/script>/i)?.[0];
  assert.ok(bootTag,'index.html must include assets/boot.js.');
  assert.doesNotMatch(bootTag,/\b(?:async|defer)\b|type="module"/i);
  assert.ok(index.indexOf(bootTag) < index.indexOf('rel="stylesheet"'));
  assert.ok(index.indexOf(bootTag) < index.indexOf('type="module"'));
});
check('direct clean links forward to the correct installed index and restore their path',() => {
  for (const root of bases) {
    const original = root+'project/fabric-api';
    const redirected = run404(original);
    assert.equal(redirected.redirects.length,1,original);
    const landing = new URL(redirected.redirects[0]);
    assert.equal(landing.origin+landing.pathname,root);
    assert.equal(landing.searchParams.get('__claudrinth_route'),'project/fabric-api');
    const restored = runBoot(landing.href,root);
    assert.deepEqual(restored.replacements,[original]);
    assert.equal(restored.bases[0].href,root);
    assert.equal(restored.bases[0].tagName,'BASE');
    assert.deepEqual(readRoute(restored.location.href,root),{kind:'project',slug:'fabric-api',tab:'description',legacy:false});
  }
});
check('all project tabs survive direct opening and optional trailing slashes',() => {
  for (const root of bases) {
    for (const tab of ['description','gallery','changelog','versions']) {
      for (const trailing of ['','/']) {
        const original = root+'project/fabric-api/'+tab+trailing;
        const {redirects} = run404(original);
        assert.equal(redirects.length,1,original);
        const restored = runBoot(redirects[0],root);
        assert.equal(restored.location.href,root+'project/fabric-api/'+tab);
        assert.equal(readRoute(restored.location.href,root).tab,tab);
      }
    }
  }
});
check('styles, images, forms and relative links stay at the installed base after restoration',() => {
  for (const root of bases) {
    const {redirects} = run404(root+'project/fabric-api/versions');
    const {bases:inserted,location} = runBoot(redirects[0],root);
    assert.equal(location.href,root+'project/fabric-api/versions');
    for (const path of ['assets/styles.css?v=4.0.0','assets/favicon.svg','content.json','add-mod.html','projects.html','privacy.html','./']) {
      assert.equal(new URL(path,inserted[0].href).href,new URL(path,root).href);
    }
  }
});
check('the bridge preserves query values and fragments but removes its own parameter',() => {
  const root = bases[0];
  const original = root+'project/fabric-api?ref=a%20b&other=%2Fvalue&__claudrinth_route=project%2Fignored#details';
  const {redirects} = run404(original);
  const restored = new URL(runBoot(redirects[0],root).location.href);
  assert.equal(restored.pathname,'/Claudrinth/project/fabric-api');
  assert.equal(restored.searchParams.get('ref'),'a b');
  assert.equal(restored.searchParams.get('other'),'/value');
  assert.equal(restored.searchParams.has('__claudrinth_route'),false);
  assert.equal(restored.hash,'#details');
});
check('a normal root visit pins the asset base without selecting a project',() => {
  for (const root of bases) {
    const result = runBoot(root,root);
    assert.equal(result.bases.length,1);
    assert.equal(result.bases[0].href,root);
    assert.deepEqual(result.replacements,[]);
    assert.deepEqual(readRoute(result.location.href,root),{kind:'home'});
  }
});
check('boot refuses malformed, external and oversized route restoration values',() => {
  const root = bases[0];
  for (const route of ['https://other.test/project/evil','//other.test','../project/escape','project/ab','project/'+'a'.repeat(41),'project/Bad-Name','project/a--bad','project/abc/unknown','project/abc/versions/extra','project/abc//','project/abc?other=1']) {
    const landing = new URL(root);
    landing.searchParams.set('__claudrinth_route',route);
    const result = runBoot(landing.href,root);
    assert.deepEqual(result.replacements,[],route);
    assert.equal(result.bases[0].href,root);
  }
});
check('the 404 bridge leaves unrecognized or malformed addresses on its not-found page',() => {
  const root = bases[0];
  for (const path of ['missing','project/','project/ab','project/'+'a'.repeat(41),'project/Fabric-API','project/bad--slug','project/-bad','project/bad-','project/abc/unknown','project/abc/versions/extra','project/abc//','project/abc/project/def']) {
    const result = run404(root+path);
    assert.deepEqual(result.redirects,[],path);
  }
});
check('the 404 bridge never forwards a protocol-relative path to another origin',() => {
  const result = run404('https://claudrinth.github.io//other.test/project/fabric-api');
  assert.deepEqual(result.redirects,[]);
});
check('a former alias survives the bridge unchanged so the database can resolve it',() => {
  const root = bases[0];
  const {redirects} = run404(root+'project/previous-api-name/gallery');
  const restored = runBoot(redirects[0],root);
  assert.equal(restored.location.href,root+'project/previous-api-name/gallery');
  assert.equal(readRoute(restored.location.href,root).slug,'previous-api-name');
});
console.log(`${checks} GitHub Pages bridge checks passed.`);
