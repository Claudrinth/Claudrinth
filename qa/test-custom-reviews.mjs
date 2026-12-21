/**
 * Execute the real schema and custom-review migration in isolated PostgreSQL.
 * PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node qa/test-custom-reviews.mjs
 * All data is synthetic. No live Supabase service, credentials or uploads are used.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const dependency = process.env.PGLITE_MODULE || '@electric-sql/pglite';
const {PGlite} = await import(dependency.startsWith('/') ? pathToFileURL(dependency).href : dependency);
const db = new PGlite();
const read = name => readFile(new URL('../'+name,import.meta.url),'utf8');
const schema = await read('backend/schema.sql');
const community = await read('backend/migrations/005_creator_reviews_moderation.sql');
const migration = await read('backend/migrations/006_admin_custom_reviews.sql');
const ADMIN = '10000000-0000-4000-8000-000000000001';
const MEMBER = '20000000-0000-4000-8000-000000000002';
const OTHER = '30000000-0000-4000-8000-000000000003';
const PROJECT = '40000000-0000-4000-8000-000000000004';
const HIDDEN = '50000000-0000-4000-8000-000000000005';
const DRAFT = '60000000-0000-4000-8000-000000000006';
const ONLY_CUSTOM = '70000000-0000-4000-8000-000000000007';
const MISSING = '80000000-0000-4000-8000-000000000008';
const goodBody = 'This is a labelled administrator test review.';
let passed = 0;

await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create schema storage;
  create schema extensions;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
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
await db.exec(schema);
await db.exec(community);
for (const [id,name] of [[ADMIN,'Admin account'],[MEMBER,'Actual member'],[OTHER,'Other member']]) {
  await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3::jsonb)',[id,name.replaceAll(' ','')+'@example.test',JSON.stringify({user_name:name})]);
}
await db.query('insert into claudrinth_private.admins(user_id) values($1)',[ADMIN]);
for (const [id,status,name] of [[PROJECT,'published','Review test'],[HIDDEN,'hidden','Hidden test'],[DRAFT,'draft','Draft test'],[ONLY_CUSTOM,'published','Admin only test']]) {
  await db.query(`insert into public.claudrinth_projects(
    id,owner_id,status,published_at,name,summary,description,author,version,minecraft_versions,
    loaders,environment,license,file_name,file_size,file_mime,file_path
  ) values($1::uuid,$2::uuid,$3,case when $3='draft' then null else now() end,$4,'Test summary','Test description',
    'Test author','1.0.0',array['1.21.1'],array['Fabric'],'Client','MIT','test-mod.jar',1024,
    'application/java-archive',$1::uuid::text||'/test-mod.jar')`,[id,MEMBER,status,name]);
}

async function asUser(user,fn) {
  await db.exec(`begin; set local role ${user ? 'authenticated' : 'anon'};`);
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user || '']);
    await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify(user ? {sub:user,role:'authenticated',app_metadata:{provider:'github'}} : {role:'anon'})]);
    const result = await fn();
    await db.exec('commit');
    return result;
  } catch (error) {
    await db.exec('rollback');
    throw error;
  }
}
async function test(name,fn) {
  try {await fn(); passed++; console.log('PASS '+name);}
  catch(error) {console.error('FAIL '+name); throw error;}
}
async function rejects(fn,pattern) {
  let error;
  try {await fn();} catch(e) {error=e;}
  assert.ok(error,'The operation should be rejected');
  if(pattern) assert.match(error.message,pattern);
  return error;
}
const accountReview = (user,project,rating,body=goodBody) => asUser(user,async () =>
  (await db.query('select to_jsonb(public.save_claudrinth_review($1::uuid,$2::integer,$3)) as value',[project,rating,body])).rows[0].value);
const custom = (user,overrides={}) => {
  const p={project:PROJECT,name:'Custom name',rating:5,body:goodBody,id:null,note:'QA authored entry',...overrides};
  return asUser(user,async () => (await db.query(
    'select to_jsonb(public.admin_save_claudrinth_review($1::uuid,$2,$3::integer,$4,$5::uuid,$6)) as value',
    [p.project,p.name,p.rating,p.body,p.id,p.note])).rows[0].value);
};
const stats = project => asUser(null,async () => (await db.query('select public.get_claudrinth_project_stats($1::uuid) as value',[project])).rows[0].value);
const publicReviews = (project,user=null) => asUser(user,async () => (await db.query('select * from public.claudrinth_reviews where project_id=$1 order by id',[project])).rows);
const moderate = (id,hide) => asUser(ADMIN,() => db.query('select public.moderate_claudrinth_review($1::uuid,$2,$3)',[id,hide,'Review moderation test']));
const fullReview = async id => (await db.query('select to_jsonb(r) as value from public.claudrinth_reviews r where id=$1',[id])).rows[0]?.value;

try {
  const legacy = await accountReview(MEMBER,PROJECT,2,'An existing account review that must survive.');
  const oldStats = await stats(PROJECT);
  const oldProject = (await db.query('select to_jsonb(p) as value from public.claudrinth_projects p where id=$1',[PROJECT])).rows[0].value;
  await test('migration upgrades existing community schema and preserves legacy reviews',async () => {
    await db.exec(migration);
    const upgraded=await fullReview(legacy.id);
    assert.equal(upgraded.review_source,'account');
    const {review_source,...oldFields}=upgraded;
    assert.deepEqual(JSON.parse(JSON.stringify(oldFields)),legacy);
    const next=await stats(PROJECT);
    for(const key of Object.keys(oldStats)) assert.deepEqual(next[key],oldStats[key]);
    assert.equal(next.community_review_count,1);
    assert.equal(next.admin_review_count,0);
    assert.deepEqual((await db.query('select to_jsonb(p) as value from public.claudrinth_projects p where id=$1',[PROJECT])).rows[0].value,oldProject);
  });
  await test('anonymous callers have no custom-review RPC permission',async () => {
    await rejects(()=>custom(null),/permission denied/i);
  });
  await test('signed-in members and project owners cannot create custom reviews',async () => {
    await rejects(()=>custom(MEMBER),/Admin access required/);
    await rejects(()=>custom(OTHER),/Admin access required/);
  });
  await test('browsers cannot grant themselves administrator rights',async () => {
    await rejects(()=>asUser(MEMBER,()=>db.query('insert into claudrinth_private.admins(user_id) values($1)',[MEMBER])),/permission denied/i);
  });
  await test('anonymous, member and admin browser roles have no direct review write permission',async () => {
    for(const user of [null,MEMBER,ADMIN]) {
      await rejects(()=>asUser(user,()=>db.query("insert into public.claudrinth_reviews(project_id,reviewer_id,moderator_review,review_source,display_name,rating,body) values($1,null,true,'admin','Spoof',5,$2)",[PROJECT,goodBody])),/permission denied/i);
      await rejects(()=>asUser(user,()=>db.query("update public.claudrinth_reviews set display_name='Spoof' where id=$1",[legacy.id])),/permission denied/i);
      await rejects(()=>asUser(user,()=>db.query('delete from public.claudrinth_reviews where id=$1',[legacy.id])),/permission denied/i);
    }
  });

  let first,second;
  await test('admin can create a named review and its authorship is forced by the server',async () => {
    first=await custom(ADMIN,{name:'  Chosen display name  ',body:'  '+goodBody+'  '});
    assert.equal(first.display_name,'Chosen display name');
    assert.equal(first.body,goodBody);
    assert.equal(first.reviewer_id,null);
    assert.equal(first.moderator_review,true);
    assert.equal(first.review_source,'admin');
    assert.equal(first.status,'published');
    assert.notEqual(first.id,legacy.id);
  });
  await test('one admin can create several independent custom reviews on one project',async () => {
    second=await custom(ADMIN,{name:'Second custom name',rating:4});
    assert.notEqual(second.id,first.id);
    assert.equal((await publicReviews(PROJECT)).length,3);
  });
  await test('custom reviews contribute to review totals but not the community rating',async () => {
    const summary=await stats(PROJECT);
    assert.equal(summary.review_count,3);
    assert.equal(summary.community_review_count,1);
    assert.equal(summary.admin_review_count,2);
    assert.equal(summary.average_rating,2);
    assert.equal(summary.downloads,oldStats.downloads);
  });
  await test('public readers receive the explicit admin source and custom name',async () => {
    const found=(await publicReviews(PROJECT)).find(x=>x.id===first.id);
    assert.equal(found.review_source,'admin');
    assert.equal(found.display_name,'Chosen display name');
    assert.equal(found.reviewer_id,null);
  });
  await test('creation records the real administrator and submitted details in private audit history',async () => {
    const log=(await db.query("select * from claudrinth_private.moderation_log where review_id=$1 and action='create_custom_review'",[first.id])).rows[0];
    assert.equal(log.admin_id,ADMIN);
    assert.equal(log.project_id,PROJECT);
    assert.equal(log.details.display_name,first.display_name);
    assert.equal(log.details.body,goodBody);
    assert.equal(log.details.review_source,'admin');
    await rejects(()=>asUser(MEMBER,()=>db.query('select * from claudrinth_private.moderation_log')),/permission denied/i);
  });
  await test('admin can edit a custom review without changing identity, source or creation time',async () => {
    const edited=await custom(ADMIN,{id:first.id,name:'Updated custom name',rating:1,body:'Updated body for the custom review.',note:'Corrected custom text'});
    assert.equal(edited.id,first.id);
    assert.equal(edited.created_at,first.created_at);
    assert.equal(edited.review_source,'admin');
    assert.equal(edited.reviewer_id,null);
    assert.equal(edited.display_name,'Updated custom name');
    assert.equal(edited.rating,1);
    const log=(await db.query("select * from claudrinth_private.moderation_log where review_id=$1 and action='update_custom_review'",[first.id])).rows[0];
    assert.equal(log.details.previous.display_name,'Chosen display name');
    assert.equal(log.details.previous.rating,5);
    assert.equal(log.details.note,'Corrected custom text');
  });
  await test('custom editing cannot overwrite a real account review or another project review',async () => {
    await rejects(()=>custom(ADMIN,{id:legacy.id}),/Admin-created review not found/);
    await rejects(()=>custom(ADMIN,{id:first.id,project:ONLY_CUSTOM}),/Admin-created review not found/);
    await rejects(()=>custom(ADMIN,{id:MISSING}),/Admin-created review not found/);
    assert.equal((await fullReview(legacy.id)).body,legacy.body);
  });
  await test('members cannot edit or moderate a custom review through the admin functions',async () => {
    await rejects(()=>custom(MEMBER,{id:first.id}),/Admin access required/);
    await rejects(()=>asUser(MEMBER,()=>db.query('select public.moderate_claudrinth_review($1,true,$2)',[first.id,'Not an admin test'])),/Admin access required/);
  });
  await test('hiding custom reviews removes them from public reads and totals',async () => {
    await moderate(first.id,true);
    assert.ok(!(await publicReviews(PROJECT)).some(x=>x.id===first.id));
    const summary=await stats(PROJECT);
    assert.equal(summary.review_count,2);
    assert.equal(summary.admin_review_count,1);
    assert.equal(summary.average_rating,2);
  });
  await test('editing a hidden custom review does not accidentally republish it',async () => {
    const edited=await custom(ADMIN,{id:first.id,name:'Still hidden'});
    assert.equal(edited.status,'hidden');
    assert.ok(!(await publicReviews(PROJECT)).some(x=>x.id===first.id));
  });
  await test('restoring a custom review makes it public and restores its count',async () => {
    await moderate(first.id,false);
    assert.ok((await publicReviews(PROJECT)).some(x=>x.id===first.id));
    assert.equal((await stats(PROJECT)).review_count,3);
  });
  await test('account upsert remains one review per member and cannot claim custom entries',async () => {
    const updated=await accountReview(MEMBER,PROJECT,3,'A real account update with a different rating.');
    assert.equal(updated.id,legacy.id);
    assert.equal(updated.review_source,'account');
    assert.equal(updated.display_name,'Actual member');
    assert.equal((await stats(PROJECT)).review_count,3);
    assert.equal((await stats(PROJECT)).average_rating,3);
    assert.equal((await fullReview(first.id)).reviewer_id,null);
    const adminAccount=await accountReview(ADMIN,PROJECT,1);
    assert.equal(adminAccount.review_source,'account');
    assert.equal(adminAccount.reviewer_id,ADMIN);
    assert.equal(adminAccount.moderator_review,true);
    assert.equal((await stats(PROJECT)).average_rating,2);
    assert.equal((await stats(PROJECT)).community_review_count,2);
  });
  await test('admin-only reviews leave community average unrated',async () => {
    await custom(ADMIN,{project:ONLY_CUSTOM,rating:5});
    const summary=await stats(ONLY_CUSTOM);
    assert.equal(summary.review_count,1);
    assert.equal(summary.admin_review_count,1);
    assert.equal(summary.community_review_count,0);
    assert.equal(summary.average_rating,null);
  });
  await test('reviews may be prepared for hidden projects but cannot leak publicly',async () => {
    const hidden=await custom(ADMIN,{project:HIDDEN});
    assert.equal(hidden.status,'published');
    assert.deepEqual(await publicReviews(HIDDEN),[]);
    assert.deepEqual(await publicReviews(HIDDEN,MEMBER),[]);
    assert.equal(await stats(HIDDEN),null);
    const adminRows=await asUser(ADMIN,async ()=>(await db.query('select * from public.admin_claudrinth_reviews($1)',[HIDDEN])).rows);
    assert.equal(adminRows[0].id,hidden.id);
  });
  await test('missing, draft and NULL project IDs are rejected',async () => {
    for(const project of [MISSING,DRAFT,null]) await rejects(()=>custom(ADMIN,{project}),/Project unavailable/);
  });
  await test('blank, NULL and overlong names are rejected',async () => {
    for(const name of ['',null,'   ','n'.repeat(61)]) await rejects(()=>custom(ADMIN,{name}),/display name/);
  });
  await test('NULL and out-of-range star ratings are rejected',async () => {
    for(const rating of [null,0,6,-1]) await rejects(()=>custom(ADMIN,{rating}),/rating/);
  });
  await test('short, NULL, blank and overlong bodies are rejected',async () => {
    for(const body of ['',null,' '.repeat(20),'a'.repeat(14),'a'.repeat(2001)]) await rejects(()=>custom(ADMIN,{body}),/review of/);
  });
  await test('notes are optional and overlong notes are rejected',async () => {
    await rejects(()=>custom(ADMIN,{note:'n'.repeat(501)}),/moderation note/);
    const blank=await custom(ADMIN,{project:ONLY_CUSTOM,note:null});
    const log=(await db.query("select details from claudrinth_private.moderation_log where review_id=$1 and action='create_custom_review'",[blank.id])).rows[0];
    assert.equal(log.details.note,'');
  });
  await test('allowed boundary lengths and 1-star and 5-star ratings are accepted',async () => {
    const short=await custom(ADMIN,{project:ONLY_CUSTOM,name:'A',rating:1,body:'a'.repeat(15),note:''});
    assert.equal(short.body.length,15);
    const long=await custom(ADMIN,{project:ONLY_CUSTOM,name:'N'.repeat(60),rating:5,body:'b'.repeat(2000),note:'n'.repeat(500)});
    assert.equal(long.display_name.length,60);
    assert.equal(long.body.length,2000);
  });
  await test('the source/identity constraint rejects forged or inconsistent rows even for SQL writers',async () => {
    for(const [source,user,moderator] of [['account',null,false],['admin',MEMBER,true],['admin',null,false],['invented',null,true]]) {
      await rejects(()=>db.query('insert into public.claudrinth_reviews(project_id,reviewer_id,moderator_review,review_source,display_name,rating,body) values($1,$2,$3,$4,$5,5,$6)',[PROJECT,user,moderator,source,'Test',goodBody]),/claudrinth_review_source_identity/);
    }
  });
  await test('reapplying migration preserves all rows and audit entries',async () => {
    const before=(await db.query('select to_jsonb(r) as row from public.claudrinth_reviews r order by id')).rows;
    const history=(await db.query('select to_jsonb(m) as row from claudrinth_private.moderation_log m order by id')).rows;
    await db.exec(migration);
    assert.deepEqual((await db.query('select to_jsonb(r) as row from public.claudrinth_reviews r order by id')).rows,before);
    assert.deepEqual((await db.query('select to_jsonb(m) as row from claudrinth_private.moderation_log m order by id')).rows,history);
    assert.equal((await stats(PROJECT)).average_rating,2);
  });
  await test('download counting and correction semantics remain intact',async () => {
    await asUser(null,()=>db.query('select public.record_claudrinth_download($1::uuid,$2::uuid)',[PROJECT,MISSING]));
    await asUser(ADMIN,()=>db.query('select public.moderate_claudrinth_project($1,$2,$3,$4)',[PROJECT,'adjust_downloads','Documented test count correction','12']));
    const summary=await stats(PROJECT);
    assert.equal(summary.downloads,13);
    assert.equal(summary.download_adjustment,12);
    assert.equal(summary.review_count,4);
    assert.equal(summary.community_review_count,2);
    assert.equal(summary.admin_review_count,2);
  });
  console.log(`${passed} custom-review database checks passed.`);
} finally {
  await db.close();
}
