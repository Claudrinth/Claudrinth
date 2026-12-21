// Pure storage-behaviour checks. UI focus and layout are checked in the browser.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const base = '/Claudrinth/';
const consentKey = `claudrinth.consent.v1:${base}`;
const themeKey = `claudrinth.theme.v2:${base}`;
const savedKey = `claudrinth.saved.v1:${base}`;
const authKey = `claudrinth.auth:https://claudrinth.github.io${base}`;
const now = Date.now();
const source = readFileSync(new URL('../assets/privacy.js',import.meta.url),'utf8')
  .replace(/import \{notify\} from ['"]\.\/shared\.js(?:\?[^'"]*)?['"];?/u,'const notify = () => {};')
  .replaceAll('import.meta.url',JSON.stringify('https://claudrinth.github.io/Claudrinth/assets/privacy.js'))
  .replaceAll('export function','function');

function setup(seed = {}, unavailable = false) {
  const values = new Map(Object.entries(seed));
  const reads = [];
  const events = [];
  const context = vm.createContext({URL,Map,JSON,Date,Number,String,
    localStorage:{
      getItem(key) { if (unavailable) throw new Error('Blocked'); reads.push(key); return values.get(key) ?? null; },
      setItem(key,value) { if (unavailable) throw new Error('Blocked'); values.set(key,String(value)); },
      removeItem(key) { if (unavailable) throw new Error('Blocked'); values.delete(key); }
    },
    document:{readyState:'loading',addEventListener(){},documentElement:{dataset:{},style:{}}},
    window:{dispatchEvent(event){events.push(event);}},
    CustomEvent:class {constructor(type,{detail}){this.type=type;this.detail=detail;}}
  });
  vm.runInContext(source,context);
  return {values,reads,events,run:script=>vm.runInContext(script,context)};
}

let checks = 0;
function test(name,fn) { fn(); checks++; console.log(`PASS ${name}`); }

test('no optional storage is read before a choice',() => {
  const t=setup({[savedKey]:'["old-mod"]',[themeKey]:'light'});
  assert.equal(t.run(`getPreference(${JSON.stringify(savedKey)},'[]')`),'[]');
  assert.equal(t.run("getPreference('claudrinth.theme','dark')"),'dark');
  assert.deepEqual(t.reads,[consentKey]);
});
test('preference changes stay in memory before consent',() => {
  const t=setup();
  assert.equal(t.run("setPreference('claudrinth.theme','light')"),false);
  assert.equal(t.run("getPreference('claudrinth.theme','dark')"),'light');
  assert.equal(t.values.size,0);
});
test('accepting persists current choices and the consent expiry',() => {
  const t=setup();
  t.run("setPreference('claudrinth.theme','light'); saveChoice(true)");
  assert.equal(t.values.get(themeKey),'light');
  const choice=JSON.parse(t.values.get(consentKey));
  assert.equal(choice.preferences,true);
  assert.ok(choice.expiresAt > now+179*86400000 && choice.expiresAt <= Date.now()+180*86400000);
  assert.equal(t.events.at(-1).detail.preferences,true);
});
test('essential-only clears this site preferences, never auth or another site',() => {
  const other='claudrinth.saved.v1:/AnotherSite/';
  const t=setup({[themeKey]:'light',[savedKey]:'["one"]',[authKey]:'private-session',[other]:'["two"]','claudrinth.theme':'light'});
  t.run('saveChoice(false)');
  assert.equal(t.values.has(themeKey),false);
  assert.equal(t.values.has(savedKey),false);
  assert.equal(t.values.get(authKey),'private-session');
  assert.equal(t.values.get(other),'["two"]');
  assert.equal(t.values.get('claudrinth.theme'),'light');
  assert.equal(JSON.parse(t.values.get(consentKey)).preferences,false);
});
test('existing saved mods are available after opting in',() => {
  const t=setup({[savedKey]:'["old-mod"]'});
  t.run('saveChoice(true)');
  assert.equal(t.run(`getPreference(${JSON.stringify(savedKey)},'[]')`),'["old-mod"]');
});
test('turning preferences off retains the current view but removes persistence',() => {
  const t=setup({[consentKey]:JSON.stringify({version:1,preferences:true,expiresAt:now+86400000}),[themeKey]:'light'});
  assert.equal(t.run("getPreference('claudrinth.theme','dark')"),'light');
  t.run('saveChoice(false)');
  assert.equal(t.values.has(themeKey),false);
  assert.equal(t.run("getPreference('claudrinth.theme','dark')"),'light');
});
test('legacy theme migrates into a site-specific key only after opt-in',() => {
  const t=setup({'claudrinth.theme':'light'});
  assert.equal(t.run("getPreference('claudrinth.theme','dark')"),'dark');
  assert.equal(t.values.has(themeKey),false);
  t.run('saveChoice(true)');
  assert.equal(t.values.get(themeKey),'light');
});
test('expired and malformed choices do not permit optional reads',() => {
  for(const choice of ['not JSON',JSON.stringify({version:1,preferences:true,expiresAt:now-1000})]) {
    const t=setup({[consentKey]:choice,[themeKey]:'light'});
    assert.equal(t.run('preferencesAllowed()'),false);
    assert.equal(t.run("getPreference('claudrinth.theme','dark')"),'dark');
    assert.deepEqual(t.reads,[consentKey]);
  }
});
test('a valid earlier acceptance or refusal remains a choice until expiry',() => {
  for(const preferences of [true,false]) {
    const t=setup({[consentKey]:JSON.stringify({version:1,preferences,expiresAt:now+86400000})});
    assert.equal(t.run('consent !== null'),true);
    assert.equal(t.run('preferencesAllowed()'),preferences);
    assert.equal(t.values.size,1);
  }
});
test('unsupported or implausibly long-lived records ask for a new choice',() => {
  for(const choice of [
    {version:2,preferences:true,expiresAt:now+86400000},
    {version:1,preferences:'yes',expiresAt:now+86400000},
    {version:1,preferences:true,expiresAt:now+181*86400000}
  ]) {
    const t=setup({[consentKey]:JSON.stringify(choice),[themeKey]:'light'});
    assert.equal(t.run('consent'),null);
    assert.equal(t.run("getPreference('claudrinth.theme','dark')"),'dark');
    assert.deepEqual(t.reads,[consentKey]);
  }
});
test('the optional API cannot read or overwrite a sign-in key',() => {
  const t=setup({[consentKey]:JSON.stringify({version:1,preferences:true,expiresAt:now+86400000}),[authKey]:'private-session'});
  assert.equal(t.run(`getPreference(${JSON.stringify(authKey)},'blocked')`),'blocked');
  assert.equal(t.run(`setPreference(${JSON.stringify(authKey)},'changed')`),false);
  assert.equal(t.values.get(authKey),'private-session');
});
test('blocked browser storage still allows page-memory choices',() => {
  const t=setup({},true);
  assert.equal(t.run("setPreference('claudrinth.theme','light')"),false);
  assert.equal(t.run("getPreference('claudrinth.theme','dark')"),'light');
  t.run('saveChoice(true)');
  assert.equal(t.run('preferencesAllowed()'),true);
  assert.equal(t.values.size,0);
});
console.log(`${checks} privacy storage checks passed.`);
