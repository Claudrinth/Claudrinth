/**
 * Claudrinth database policy tests, running PostgreSQL through PGlite.
 *
 * Optional local setup: npm install --no-save @electric-sql/pglite@0.6.3
 * Run: node qa/test-backend.mjs
 * Or point PGLITE_MODULE to an already-installed PGlite dist/index.js.
 *
 * This creates an ephemeral database. It never connects to a live Supabase
 * project, uploads a real mod, or tests OAuth or the Storage HTTP service.
 * Minimal auth/storage fixtures represent the tables/policies used by the SQL.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const dependency = process.env.PGLITE_MODULE || '@electric-sql/pglite';
const {PGlite} = await import(dependency.startsWith('/') ? pathToFileURL(dependency).href : dependency);
const db = new PGlite();
const schema = await readFile(new URL('../backend/schema.sql',import.meta.url),'utf8');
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
  await db.exec(schema);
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

try {
  await test('schema loads in PostgreSQL',async () => {
    const tables = await db.query("select tablename from pg_tables where schemaname='public' and tablename='claudrinth_projects'");
    assert.equal(tables.rows.length,1);
  });
  await test('anonymous users cannot reserve uploads',async () => {
    await rejects(() => begin(null,metadata()),/permission denied|sign.?in|authenticated/i);
  });
  await test('invalid missing metadata is rejected',async () => {
    await rejects(() => begin(A,{}));
  });
  await test('oversized mod metadata is rejected before reservation',async () => {
    await rejects(() => begin(A,metadata({file_size:25*1024*1024+1})));
  });
  await test('path traversal in the submitted filename is rejected',async () => {
    await rejects(() => begin(A,metadata({file_name:'../../other-user/evil.jar'})));
  });
  await test('HTML files cannot be submitted as mod downloads',async () => {
    await rejects(() => begin(A,metadata({file_name:'example.html',file_mime:'text/html'})));
  });
  const draft = await begin(A,metadata({owner_id:B,status:'published'}));
  assert.ok(draft.id);
  assert.ok(draft.file_path.startsWith(`${A}/${draft.id}/`));
  await test('client metadata cannot choose a different owner or publication state',async () => {
    assert.equal(draft.owner_id,A);
    assert.equal(draft.status,'draft');
  });
  await test('draft is visible to its owner and hidden from other users and visitors',async () => {
    assert.equal((await catalog(A)).some(row => row.id === draft.id),true);
    assert.equal((await catalog(B)).some(row => row.id === draft.id),false);
    assert.equal((await catalog(null)).some(row => row.id === draft.id),false);
  });
  await test('another user cannot upload into the draft',async () => {
    await rejects(() => storeObject(B,'claudrinth-mods',draft.file_path),/row.level security|permission denied/i);
  });
  await test('anonymous users cannot upload into the draft',async () => {
    await rejects(() => storeObject(null,'claudrinth-mods',draft.file_path,{owner:A}),/row.level security|permission denied/i);
  });
  await test('owner cannot upload to an unreserved file path',async () => {
    await rejects(() => storeObject(A,'claudrinth-mods',`${A}/${draft.id}/different-file.jar`),/row.level security|permission denied/i);
  });
  await test('owner cannot publish before the uploaded object exists',async () => {
    await rejects(() => publish(A,draft.id));
  });
  await test('another user cannot publish someone else’s draft',async () => {
    await rejects(() => publish(B,draft.id));
  });
  await test('owner can insert exactly the reserved upload object',async () => {
    const object = await storeObject(A,'claudrinth-mods',draft.file_path);
    assert.equal(object.rows.length,1);
  });
  await test('own draft objects can be listed in a read-only transaction',async () => {
    const result = await asUser(A,() => db.query('select name from storage.objects where bucket_id=$1 and name=$2',['claudrinth-mods',draft.file_path]),{readOnly:true});
    assert.equal(result.rows.length,1);
  });
  await test('owner cannot cancel a draft while uploaded files still exist',async () => {
    await rejects(() => cancel(A,draft.id));
  });
  await test('direct table updates cannot bypass publication checks',async () => {
    await rejects(() => asUser(A,() => db.query("update public.claudrinth_projects set status='published' where id=$1",[draft.id])),/permission denied/i);
  });
  let published;
  await test('owned matching file publishes the mod',async () => {
    published = await publish(A,draft.id);
    assert.equal(published.id,draft.id);
    assert.equal(published.status,'published');
  });
  await test('successful publication is idempotent',async () => {
    const again = await publish(A,draft.id);
    assert.equal(again.id,published.id);
    assert.equal(again.published_at,published.published_at);
  });
  await test('published projects appear in the anonymous catalog',async () => {
    assert.equal((await catalog(null)).some(row => row.id === draft.id && row.status === 'published'),true);
  });
  await test('published storage objects cannot be overwritten through update',async () => {
    const result = await asUser(A,() => db.query("update storage.objects set metadata='{}' where bucket_id='claudrinth-mods' and name=$1 returning id",[draft.file_path]));
    assert.equal(result.rows.length,0);
  });
  await test('published storage objects cannot be deleted by a submitter',async () => {
    const result = await removeObject(A,'claudrinth-mods',draft.file_path);
    assert.equal(result.rows.length,0);
  });
  await test('published projects cannot be cancelled as drafts',async () => {
    await rejects(() => cancel(A,draft.id));
  });
  const wrongSize = await begin(A,metadata({name:'Wrong size'}));
  await storeObject(A,'claudrinth-mods',wrongSize.file_path,{size:1025});
  await test('publication rejects a storage object with a mismatched size',async () => {
    await rejects(() => publish(A,wrongSize.id));
  });
  await test('another user cannot remove a failed upload',async () => {
    assert.equal((await removeObject(B,'claudrinth-mods',wrongSize.file_path)).rows.length,0);
    assert.equal(await cancel(B,wrongSize.id),false);
    assert.equal((await catalog(A)).some(row => row.id === wrongSize.id),true);
  });
  await test('owner can clean up files and cancel an unpublished draft',async () => {
    assert.equal((await removeObject(A,'claudrinth-mods',wrongSize.file_path)).rows.length,1);
    await cancel(A,wrongSize.id);
    assert.equal((await catalog(A)).some(row => row.id === wrongSize.id),false);
  });
  const wrongMime = await begin(A,metadata({name:'Wrong MIME'}));
  await storeObject(A,'claudrinth-mods',wrongMime.file_path,{mime:'text/html'});
  await test('publication rejects a storage object with an unexpected MIME type',async () => {
    await rejects(() => publish(A,wrongMime.id));
  });
  await removeObject(A,'claudrinth-mods',wrongMime.file_path);
  await cancel(A,wrongMime.id);
  const iconDraft = await begin(A,metadata({name:'Icon test',icon_name:'icon.png',icon_size:512,icon_mime:'image/png'}));
  await storeObject(A,'claudrinth-mods',iconDraft.file_path);
  await test('a project expecting an icon cannot publish before that icon exists',async () => {
    await rejects(() => publish(A,iconDraft.id));
  });
  await storeObject(A,'claudrinth-icons',iconDraft.icon_path,{size:512,mime:'image/png'});
  await test('a project with both matching objects can publish',async () => {
    assert.equal((await publish(A,iconDraft.id)).status,'published');
  });
  const drafts = [];
  for (let i=0;i<5;i++) drafts.push(await begin(C,metadata({name:`Reserved ${i+1}`})));
  await test('reservation capacity guard rejects a sixth unfinished draft',async () => {
    await rejects(() => begin(C,metadata({name:'One draft too many'})));
  });
  await test('empty owned drafts can be cancelled to release capacity',async () => {
    await cancel(C,drafts[0].id);
    assert.ok((await begin(C,metadata({name:'Released capacity'}))).id);
  });
  await test('reapplying the schema preserves already published projects',async () => {
    await db.exec(schema);
    assert.equal((await catalog(null)).some(row => row.id === published.id),true);
  });
  console.log(`\n${passed} database and RLS checks passed. OAuth and Storage HTTP uploads still require live service verification.`);
} catch (error) {
  console.error('TEST FAILED',JSON.stringify({message:error.message,code:error.code,position:error.position,where:error.where}));
  process.exitCode = 1;
} finally {
  await db.close();
}
