/**
 * Claudrinth v4 slug migration/RPC tests using ephemeral PostgreSQL (PGlite).
 * Run: PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node qa/test-slugs.mjs
 * No live Supabase credentials or remote writes. The test starts with the real
 * pre-v4 schema, seeds published projects/files, then upgrades that database.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const dependency = process.env.PGLITE_MODULE || '@electric-sql/pglite';
const {PGlite} = await import(dependency.startsWith('/') ? pathToFileURL(dependency).href : dependency);
const db = new PGlite();
const schema = await readFile(new URL('../backend/schema.sql',import.meta.url),'utf8');
const migration = await readFile(new URL('../backend/migrations/004_project_slugs.sql',import.meta.url),'utf8');
const legacySchema = schema.split('-- BEGIN CLAUDRINTH V4 PROJECT SLUG MIGRATION')[0];
const A = '10000000-0000-4000-8000-000000000001';
const B = '20000000-0000-4000-8000-000000000002';
const C = '30000000-0000-4000-8000-000000000003';
let passed = 0;

await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create schema storage;
  create schema extensions;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[],
    created_at timestamptz default now(), updated_at timestamptz default now()
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
    name text not null, owner_id text, owner uuid, metadata jsonb default '{}',
    created_at timestamptz default now(), updated_at timestamptz default now(),
    unique(bucket_id,name)
  );
  alter table storage.objects enable row level security;
  grant select,insert,update,delete on storage.objects to anon,authenticated;
  grant select on storage.buckets to anon,authenticated;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name,'/'))[1:cardinality(string_to_array(name,'/'))-1] $$;
  create function storage.filename(name text) returns text language sql immutable as
    $$ select (string_to_array(name,'/'))[cardinality(string_to_array(name,'/'))] $$;
  create function storage.extension(name text) returns text language sql immutable as
    $$ select reverse(split_part(reverse(name),'.',1)) $$;
`);
await db.query('insert into auth.users(id,email) values($1,$4),($2,$5),($3,$6)',[A,B,C,'a@example.test','b@example.test','c@example.test']);
try {
  await db.exec(legacySchema);
} catch (error) {
  console.error('SCHEMA FAILED',JSON.stringify({message:error.message,code:error.code,position:error.position,where:error.where}));
  await db.close();
  process.exit(1);
}

async function asUser(user, action, {readOnly = false} = {}) {
  await db.exec(`begin${readOnly ? ' read only' : ''}; set local role ${user ? 'authenticated' : 'anon'};`);
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user || '']);
    await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify(user ? {sub:user,role:'authenticated',app_metadata:{provider:'github'}} : {role:'anon'})]);
    const result = await action();
    await db.exec('commit');
    return result;
  } catch (error) {
    await db.exec('rollback');
    throw error;
  }
}
async function test(name, action) {
  try { await action(); }
  catch (error) { console.error(`FAIL ${name}`); throw error; }
  passed++;
  console.log(`PASS ${name}`);
}
async function rejects(action, messagePattern) {
  let rejection;
  try { await action(); } catch (error) { rejection = error; }
  assert.ok(rejection,'The operation was unexpectedly accepted');
  if (messagePattern) assert.match(rejection.message,messagePattern);
  return rejection;
}
async function begin(user, payload) {
  return asUser(user,async () => (await db.query('select public.begin_claudrinth_upload($1::jsonb) as result',[JSON.stringify(payload)])).rows[0].result);
}
async function publish(user,id) {
  return asUser(user,async () => (await db.query('select public.publish_claudrinth_upload($1::uuid) as result',[id])).rows[0].result);
}
async function cancel(user,id) {
  return asUser(user,async () => (await db.query('select public.cancel_claudrinth_upload($1::uuid) as result',[id])).rows[0].result);
}
async function catalog(user) {
  return asUser(user,async () => (await db.query('select id,status,name from public.claudrinth_projects order by id')).rows);
}
const metadata = (overrides = {}) => ({
  name:'Example Mod', summary:'A test project for the upload database policies.',
  description:'This test description contains plain text and no application code.',
  author:'Example Creator', version:'1.0.0', minecraft_versions:['1.21.1'],
  loaders:['Fabric'], environment:'Client and server', license:'MIT', tags:['Utility'],
  install:['Place the mod in the mods folder.'], changelog:['Initial test release.'],
  download_message:'Thank you for trying this mod.', file_name:'example-mod.jar',
  file_size:1024, file_mime:'application/java-archive', ...overrides
});
async function storeObject(user,bucket,path,{owner = user,size = 1024,mime = 'application/java-archive'} = {}) {
  return asUser(user,() => db.query('insert into storage.objects(bucket_id,name,owner_id,owner,metadata) values($1,$2,$3::text,$3::text::uuid,$4::jsonb) returning id',[bucket,path,owner,JSON.stringify({size,mimetype:mime})]));
}
async function removeObject(user,bucket,path) {
  return asUser(user,() => db.query('delete from storage.objects where bucket_id=$1 and name=$2 returning id',[bucket,path]));
}

async function available(user,slug,id = null) {
  return asUser(user,async () => (await db.query('select public.claudrinth_slug_available($1,$2::uuid) as result',[slug,id])).rows[0].result,{readOnly:true});
}
async function setSlug(user,id,slug) {
  return asUser(user,async () => (await db.query('select public.set_claudrinth_project_slug($1::uuid,$2) as result',[id,slug])).rows[0].result);
}
async function resolve(user,slug) {
  return asUser(user,async () => (await db.query('select public.resolve_claudrinth_project_slug($1) as result',[slug])).rows[0].result,{readOnly:true});
}
async function allProjects() {
  return (await db.query('select to_jsonb(p) as row from public.claudrinth_projects p order by id')).rows.map(({row}) => row);
}
async function allAliases() {
  return (await db.query('select slug,project_id,created_at::text from claudrinth_private.project_slugs order by slug')).rows;
}
async function seedLegacy(user,name,date) {
  const draft = await begin(user,metadata({name}));
  await storeObject(user,'claudrinth-mods',draft.file_path);
  await publish(user,draft.id);
  await db.query('update public.claudrinth_projects set created_at=$2::timestamptz where id=$1',[draft.id,date]);
  return draft;
}

try {
  const first = await seedLegacy(A,'Orange Donutations','2020-01-01T00:00:00Z');
  const second = await seedLegacy(B,'Orange Donutations','2020-02-01T00:00:00Z');
  const reserved = await seedLegacy(C,'Starter Mod','2020-03-01T00:00:00Z');
  const long = await seedLegacy(C,'A'.repeat(79) + '!','2020-04-01T00:00:00Z');
  const unicode = await seedLegacy(C,'✨','2020-05-01T00:00:00Z');
  const before = await allProjects();
  const storedBefore = (await db.query('select to_jsonb(o) as row from storage.objects o order by id')).rows;

  await test('migration upgrades the original working upload schema',async () => {
    await db.exec(migration);
    assert.equal((await allProjects()).length,before.length);
  });
  await test('existing project metadata and stored files are unchanged',async () => {
    const after = (await allProjects()).map(({slug,...row}) => row);
    assert.deepEqual(after,before);
    assert.deepEqual((await db.query('select to_jsonb(o) as row from storage.objects o order by id')).rows,storedBefore);
  });
  await test('legacy names get short addresses and duplicate names get deterministic suffixes',async () => {
    assert.equal((await resolve(null,'orange-donutations')).id,first.id);
    const suffix = second.id.replaceAll('-','').slice(0,8);
    assert.equal((await resolve(null,`orange-donutations-${suffix}`)).id,second.id);
  });
  await test('automatic names respect reserved slugs, length and unsupported characters',async () => {
    const rows = await allProjects();
    const slugs = new Map(rows.map(row => [row.id,row.slug]));
    assert.equal(slugs.get(reserved.id),`starter-mod-${reserved.id.replaceAll('-','').slice(0,8)}`);
    assert.equal(slugs.get(long.id),'a'.repeat(40));
    assert.equal(slugs.get(unicode.id),'mod');
    for (const {slug} of rows) assert.match(slug,/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });
  await test('database uniqueness and not-null constraints exist independently of the UI',async () => {
    const result = await db.query("select indexdef from pg_indexes where schemaname='public' and indexname='claudrinth_projects_slug_idx'");
    assert.match(result.rows[0].indexdef,/UNIQUE INDEX/);
    assert.equal((await db.query("select is_nullable from information_schema.columns where table_schema='public' and table_name='claudrinth_projects' and column_name='slug'")).rows[0].is_nullable,'NO');
  });
  await test('anonymous visitors cannot check or edit reservations',async () => {
    await rejects(() => available(null,'unused-name'),/permission denied|sign in/i);
    await rejects(() => setSlug(null,first.id,'renamed-project'),/permission denied|sign in/i);
  });
  await test('availability reports free, invalid, reserved, taken and own addresses',async () => {
    assert.equal(await available(A,'brand-new-mod'),true);
    assert.equal(await available(A,'ab'),false);
    assert.equal(await available(A,'has--two'),false);
    assert.equal(await available(A,'starter-mod'),false);
    assert.equal(await available(A,'orange-donutations'),false);
    assert.equal(await available(A,'orange-donutations',first.id),true);
    await rejects(() => available(B,'orange-donutations',first.id),/own project/i);
  });
  await test('an old upload client still receives an automatic slug',async () => {
    const old = await begin(A,metadata({name:'Old Client Mod'}));
    assert.equal(old.slug,'old-client-mod');
    await cancel(A,old.id);
  });
  let draft;
  await test('custom upload slugs normalize case and outside whitespace',async () => {
    draft = await begin(A,metadata({name:'Readable API',slug:' Fabric-API '}));
    assert.equal(draft.slug,'fabric-api');
  });
  await test('a conflicting upload fails atomically with no orphan project or reservation',async () => {
    const projects = await allProjects();
    const aliases = await allAliases();
    const error = await rejects(() => begin(B,metadata({name:'Another API',slug:'fabric-api'})),/already taken/i);
    assert.equal(error.code,'23505');
    assert.deepEqual(await allProjects(),projects);
    assert.deepEqual(await allAliases(),aliases);
  });
  await test('invalid and reserved custom slugs fail before a draft persists',async () => {
    const projects = await allProjects();
    const aliases = await allAliases();
    for (const slug of ['ab','a'.repeat(41),'bad--name','-bad','bad-','bad/name','bad name','mød','starter-mod',42]) {
      await rejects(() => begin(B,metadata({slug})),/3–40|reserved|must be text/i);
    }
    assert.deepEqual(await allProjects(),projects);
    assert.deepEqual(await allAliases(),aliases);
  });
  await test('both three- and forty-character custom names are accepted',async () => {
    for (const slug of ['abc','b'.repeat(40)]) {
      const result = await begin(B,metadata({slug}));
      assert.equal(result.slug,slug);
      await cancel(B,result.id);
    }
  });
  await test('blank and null upload slug fields keep automatic generation',async () => {
    for (const slug of ['',null,'   ']) {
      const result = await begin(B,metadata({name:'Automatic Address',slug}));
      assert.equal(result.slug,'automatic-address');
      await cancel(B,result.id);
    }
  });
  await test('resolving a draft does not reveal it even to its owner',async () => {
    assert.equal(await resolve(null,'fabric-api'),null);
    assert.equal(await resolve(A,'fabric-api'),null);
    assert.equal(await available(B,'fabric-api'),false);
  });
  await test('only the project owner can rename a draft or published project',async () => {
    await rejects(() => setSlug(B,draft.id,'stolen-address'),/own project/i);
    await rejects(() => setSlug(B,first.id,'stolen-existing'),/own project/i);
    const changed = await setSlug(A,draft.id,'readable-api');
    assert.equal(changed.id,draft.id);
    assert.equal(changed.slug,'readable-api');
    assert.equal(changed.status,'draft');
  });
  let published;
  await test('publication preserves the selected slug and keeps existing file validation',async () => {
    await rejects(() => publish(A,draft.id));
    await storeObject(A,'claudrinth-mods',draft.file_path);
    published = await publish(A,draft.id);
    assert.equal(published.slug,'readable-api');
  });
  await test('public resolution follows both the current address and retained alias',async () => {
    for (const slug of ['readable-api','fabric-api',' FABRIC-API ']) {
      const row = await resolve(null,slug);
      assert.equal(row.id,draft.id);
      assert.equal(row.slug,'readable-api');
      assert.equal(row.file_path,draft.file_path);
    }
  });
  await test('changing a published address modifies only its slug',async () => {
    const changed = await setSlug(A,draft.id,'fabric-utility');
    const {slug:oldSlug,...oldFields} = published;
    const {slug:newSlug,...newFields} = changed;
    assert.equal(newSlug,'fabric-utility');
    assert.deepEqual(newFields,oldFields);
  });
  await test('old aliases remain unavailable to other projects but reusable by the owner',async () => {
    assert.equal(await available(B,'fabric-api'),false);
    assert.equal(await available(A,'fabric-api'),false);
    assert.equal(await available(A,'fabric-api',draft.id),true);
    const changed = await setSlug(A,draft.id,'fabric-api');
    assert.equal(changed.slug,'fabric-api');
    assert.equal((await resolve(null,'fabric-utility')).slug,'fabric-api');
    assert.equal((await resolve(null,'readable-api')).slug,'fabric-api');
  });
  await test('a conflicting edit preserves the previous canonical address and aliases',async () => {
    const rows = await allProjects();
    const aliases = await allAliases();
    const error = await rejects(() => setSlug(B,second.id,'fabric-api'),/already taken/i);
    assert.equal(error.code,'23505');
    assert.deepEqual(await allProjects(),rows);
    assert.deepEqual(await allAliases(),aliases);
  });
  await test('direct table writes and private registry access remain forbidden',async () => {
    await rejects(() => asUser(A,() => db.query("update public.claudrinth_projects set slug='bypassed' where id=$1",[draft.id])),/permission denied/i);
    await rejects(() => asUser(A,() => db.query('select * from claudrinth_private.project_slugs')),/permission denied/i);
    await rejects(() => asUser(A,() => db.query("select claudrinth_private.claim_project_slug('bypassed',$1::uuid)",[draft.id])),/permission denied/i);
  });
  await test('renaming does not make a published mod file mutable',async () => {
    assert.equal((await removeObject(A,'claudrinth-mods',draft.file_path)).rows.length,0);
    assert.equal((await asUser(A,() => db.query("update storage.objects set metadata='{}' where bucket_id='claudrinth-mods' and name=$1 returning id",[draft.file_path]))).rows.length,0);
  });
  await test('cancelling an empty draft releases its current and old reserved slugs',async () => {
    const temporary = await begin(B,metadata({slug:'temporary-original'}));
    await setSlug(B,temporary.id,'temporary-changed');
    await cancel(B,temporary.id);
    assert.equal(await available(A,'temporary-original'),true);
    assert.equal(await available(A,'temporary-changed'),true);
    const reused = await begin(A,metadata({slug:'temporary-original'}));
    await cancel(A,reused.id);
  });
  await test('invalid and missing public addresses return null in read-only transactions',async () => {
    for (const slug of ['no-such-address','x','x/y','starter-mod',null]) assert.equal(await resolve(null,slug),null);
  });
  await test('migration reruns preserve custom addresses and every retained alias',async () => {
    const rows = await allProjects();
    const aliases = await allAliases();
    await db.exec(migration);
    assert.deepEqual(await allProjects(),rows);
    assert.deepEqual(await allAliases(),aliases);
  });
  await test('full schema reruns preserve all data and restore the upgraded upload function',async () => {
    const rows = await allProjects();
    const aliases = await allAliases();
    await db.exec(schema);
    assert.deepEqual(await allProjects(),rows);
    assert.deepEqual(await allAliases(),aliases);
    const after = await begin(B,metadata({slug:'explicit-after-reapply'}));
    assert.equal(after.slug,'explicit-after-reapply');
    await cancel(B,after.id);
  });
  console.log(`\n${passed} slug migration, ownership, alias, and rollback checks passed.`);
  console.log('The unique constraints arbitrate concurrent claims; this single-connection suite does not simulate network concurrency or live PostgREST.');
} catch (error) {
  console.error('TEST FAILED',JSON.stringify({message:error.message,code:error.code,position:error.position,where:error.where}));
  process.exitCode = 1;
} finally {
  await db.close();
}

