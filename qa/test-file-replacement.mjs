/**
 * Execute the real replacement migration and RLS in isolated PostgreSQL.
 * PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node qa/test-file-replacement.mjs
 * Synthetic auth/Storage fixtures only: no live service, credentials or file bytes.
 * Stale competing intents are exercised sequentially; this is not a network or
 * multi-connection concurrency test of the Supabase Storage HTTP service.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const dependency=process.env.PGLITE_MODULE || '@electric-sql/pglite';
const {PGlite}=await import(dependency.startsWith('/') ? pathToFileURL(dependency).href : dependency);
const db=new PGlite();
const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
const migration=await read('backend/migrations/007_replace_mod_file.sql');
const ADMIN='10000000-0000-4000-8000-000000000001';
const OWNER='20000000-0000-4000-8000-000000000002';
const OTHER='30000000-0000-4000-8000-000000000003';
const MISSING='90000000-0000-4000-8000-000000000009';
const BUCKET='claudrinth-mods';
const evidence='QA: inspected the exact current mod file.';
let passed=0;

await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create schema storage;
  create schema extensions;
  create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
  grant usage on schema public,auth,storage to anon,authenticated;
  grant execute on function auth.uid(),auth.jwt() to anon,authenticated;
  create table storage.buckets(
    id text primary key,name text not null,public boolean default false,
    file_size_limit bigint,allowed_mime_types text[],
    created_at timestamptz default now(),updated_at timestamptz default now()
  );
  create table storage.objects(
    id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),
    name text not null,owner_id text,owner uuid,metadata jsonb default '{}',
    created_at timestamptz default now(),updated_at timestamptz default now(),unique(bucket_id,name)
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
for (const path of ['backend/schema.sql','backend/migrations/005_creator_reviews_moderation.sql','backend/migrations/006_admin_custom_reviews.sql']) {
  await db.exec(await read(path));
}
for(const [id,name] of [[ADMIN,'Admin'],[OWNER,'Mod creator'],[OTHER,'Community reviewer']]) {
  await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3::jsonb)',
    [id,name.replaceAll(' ','')+'@example.test',JSON.stringify({user_name:name})]);
}
await db.query('insert into claudrinth_private.admins(user_id) values($1)',[ADMIN]);

async function asUser(user,fn,{readOnly=false}={}) {
  await db.exec(`begin${readOnly ? ' read only' : ''}; set local role ${user ? 'authenticated' : 'anon'};`);
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user || '']);
    await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify(user ? {sub:user,role:'authenticated'} : {role:'anon'})]);
    const result=await fn();
    await db.exec('commit');
    return result;
  } catch(error) {await db.exec('rollback'); throw error;}
}
async function test(name,fn) {
  try {await fn(); passed++; console.log('PASS '+name);}
  catch(error) {console.error('FAIL '+name); throw error;}
}
async function rejects(fn,pattern) {
  let error;
  try {await fn();} catch(e) {error=e;}
  assert.ok(error,'Expected this operation to be rejected');
  if(pattern) assert.match(error.message,pattern);
  return error;
}
const rpc=(user,query,args=[])=>asUser(user,async()=>(await db.query(query,args)).rows[0]?.value);
const full=async id=>(await db.query('select to_jsonb(p) as value from public.claudrinth_projects p where id=$1',[id])).rows[0]?.value;
const stats=id=>rpc(null,'select public.get_claudrinth_project_stats($1::uuid) as value',[id]);
const reviews=async id=>(await db.query('select to_jsonb(r) as value from public.claudrinth_reviews r where project_id=$1 order by id',[id])).rows.map(r=>r.value);
const rowCount=async(query,args=[])=>Number((await db.query(query,args)).rows[0].count);
const list=(user,id)=>rpc(user,'select public.list_claudrinth_file_replacements($1::uuid) as value',[id]);
const publish=(user,id)=>rpc(user,'select to_jsonb(public.publish_claudrinth_file_replacement($1::uuid)) as value',[id]);
const cancel=(user,id)=>rpc(user,'select public.cancel_claudrinth_file_replacement($1::uuid) as value',[id]);
const moderate=(user,id,action,value=null,path=null)=>rpc(user,
  'select to_jsonb(public.moderate_claudrinth_project($1::uuid,$2,$3,$4,$5)) as value',
  [id,action,'QA moderation reason',value,path]);
const check=async(id,user=ADMIN,path)=>(moderate(user,id,'security_checked',evidence,path??(await full(id)).file_path));
const edit=(user,id,changes)=>rpc(user,'select to_jsonb(public.update_claudrinth_project($1::uuid,$2::jsonb)) as value',[id,JSON.stringify(changes)]);
const begin=async(user,id,overrides={})=>rpc(user,
  'select public.begin_claudrinth_file_replacement($1::uuid,$2::jsonb) as value',
  [id,JSON.stringify({file_name:'replacement.jar',file_size:2048,file_mime:'application/java-archive',
    version:'2.0.0',expected_file_path:(await full(id))?.file_path || 'missing/current.jar',...overrides})]);
const upload=(user,intent,overrides={})=>{
  const p={bucket:BUCKET,path:intent.file_path,owner:user,size:intent.file_size??1024,mime:intent.file_mime??'application/java-archive',...overrides};
  return asUser(user,()=>db.query(`insert into storage.objects(bucket_id,name,owner_id,owner,metadata)
    values($1,$2,$3::text,$3::text::uuid,$4::jsonb) returning id`,
    [p.bucket,p.path,p.owner,JSON.stringify({size:p.size,mimetype:p.mime})]));
};
const objects=(user,path,readOnly=false)=>asUser(user,async()=>(await db.query('select * from storage.objects where bucket_id=$1 and name=$2',[BUCKET,path])).rows,{readOnly});
const remove=(user,path)=>asUser(user,async()=>(await db.query('delete from storage.objects where bucket_id=$1 and name=$2 returning id',[BUCKET,path])).rows.length);
const updateObject=(user,path)=>asUser(user,async()=>(await db.query("update storage.objects set metadata='{}' where bucket_id=$1 and name=$2 returning id",[BUCKET,path])).rows.length);
async function clearPending(user,intent) {
  if((await objects(user,intent.file_path)).length) assert.equal(await remove(user,intent.file_path),1);
  assert.equal(await cancel(user,intent.id),true);
}
async function seedProject(name,publishIt=true) {
  const draft=await rpc(OWNER,'select public.begin_claudrinth_upload($1::jsonb) as value',[JSON.stringify({
    name,summary:'Original mod summary',description:'Original mod description',author:'Mod creator',version:'1.0.0',
    minecraft_versions:['1.21.1'],loaders:['Fabric'],environment:'Client',license:'MIT',
    tags:['Utility'],install:['Install the original JAR.'],changelog:['Initial release'],download_message:'Thanks for downloading.',
    file_name:'original.jar',file_size:1024,file_mime:'application/java-archive'
  })]);
  if(publishIt) {
    await upload(OWNER,draft);
    await rpc(OWNER,'select public.publish_claudrinth_upload($1::uuid) as value',[draft.id]);
  }
  return full(draft.id);
}

try {
  const original=await seedProject('Replacement test');
  const hiddenOriginal=await seedProject('Hidden replacement test');
  const draft=await seedProject('Draft replacement test',false);
  const PROJECT=original.id, HIDDEN=hiddenOriginal.id;
  await rpc(ADMIN,'select to_jsonb(public.moderate_claudrinth_project($1::uuid,$2,$3,$4)) as value',[PROJECT,'security_checked','Legacy check before replacement migration',evidence]);
  await rpc(ADMIN,'select to_jsonb(public.moderate_claudrinth_project($1::uuid,$2,$3,$4)) as value',[HIDDEN,'hide','Hidden by the moderation team',null]);
  await rpc(ADMIN,'select to_jsonb(public.moderate_claudrinth_project($1::uuid,$2,$3,$4)) as value',[PROJECT,'adjust_downloads','Existing download correction','75']);
  await rpc(OTHER,'select to_jsonb(public.save_claudrinth_review($1::uuid,4,$2)) as value',[PROJECT,'A real account review before file replacement.']);
  await rpc(ADMIN,'select to_jsonb(public.admin_save_claudrinth_review($1::uuid,$2,5,$3)) as value',[PROJECT,'Custom display name','A labelled admin-created review before replacement.']);
  await rpc(null,'select public.record_claudrinth_download($1::uuid,$2::uuid) as value',[PROJECT,MISSING]);
  const beforeMigration=await full(PROJECT), originalReviews=await reviews(PROJECT), originalStats=await stats(PROJECT);
  let initial;

  await test('migration preserves the current file and binds an existing check without changing its date',async()=>{
    await db.exec(migration);
    initial=await full(PROJECT);
    const {file_updated_at,security_checked_file_path,...existing}=initial;
    assert.deepEqual(existing,beforeMigration);
    assert.equal(file_updated_at,beforeMigration.published_at);
    assert.equal(security_checked_file_path,beforeMigration.file_path);
    assert.deepEqual(await reviews(PROJECT),originalReviews);
    assert.deepEqual(await stats(PROJECT),originalStats);
  });
  await test('the migration is safely repeatable and leaves a single moderation RPC overload',async()=>{
    await db.exec(migration);
    assert.deepEqual(await full(PROJECT),initial);
    const signatures=(await db.query("select pronargs from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname='moderate_claudrinth_project'")).rows;
    assert.deepEqual(signatures,[{pronargs:5}]);
  });
  await test('anonymous callers cannot reserve, list, publish or cancel replacements',async()=>{
    for(const fn of [()=>begin(null,PROJECT),()=>list(null,PROJECT),()=>publish(null,MISSING),()=>cancel(null,MISSING)]) {
      await rejects(fn,/permission denied/i);
    }
  });
  await test('another member cannot replace or list someone else’s mod',async()=>{
    await rejects(()=>begin(OTHER,PROJECT),/unavailable for your account/);
    await rejects(()=>list(OTHER,PROJECT),/unavailable for your account/);
  });
  await test('draft and missing projects cannot be replaced even by administrators',async()=>{
    for(const user of [OWNER,ADMIN]) for(const id of [draft.id,MISSING]) {
      await rejects(()=>begin(user,id),/unavailable for your account/);
      await rejects(()=>list(user,id),/unavailable for your account/);
    }
  });
  await test('all browser roles lack direct intent/project writes and private audit access',async()=>{
    for(const user of [null,OWNER,OTHER,ADMIN]) {
      for(const sql of [
        'select * from claudrinth_private.file_replacements',
        "insert into claudrinth_private.file_replacements(id) values(gen_random_uuid())",
        "update claudrinth_private.file_replacements set status='published'",
        'delete from claudrinth_private.file_replacements',
        'select * from claudrinth_private.moderation_log',
        "update public.claudrinth_projects set security_checked_at=now() where id=$1",
        "update public.claudrinth_projects set file_path='injected.jar' where id=$1"
      ]) await rejects(()=>asUser(user,()=>db.query(sql,sql.includes('$1')?[PROJECT]:[])),/permission denied/i);
    }
  });
  await test('invalid filenames, sizes, types, versions and stale expected paths are rejected without changing the mod',async()=>{
    const cases=[
      {file_name:'../escape.jar'},{file_name:'folder/mod.jar'},{file_name:'folder\\mod.jar'},
      {file_name:'bad\nname.jar'},{file_name:'mod.exe'},{file_name:'a'.repeat(177)+'.jar'},
      {file_size:0},{file_size:26214401},{file_size:1.5},{file_size:'2048'},
      {file_mime:'text/html'},{file_name:'archive.zip',file_mime:'application/java-archive'},
      {version:''},{version:'v'.repeat(41)},{version:42},{version:null},
      {expected_file_path:'old/path.jar'},{expected_file_path:null}
    ];
    for(const data of cases) await rejects(()=>begin(OWNER,PROJECT,data));
    for(const data of [null,[],{},'text',{padding:'x'.repeat(17000)}]) {
      await rejects(()=>rpc(OWNER,'select public.begin_claudrinth_file_replacement($1::uuid,$2::jsonb) as value',[PROJECT,JSON.stringify(data)]));
    }
    assert.deepEqual(await full(PROJECT),initial);
    assert.deepEqual(await list(OWNER,PROJECT),[]);
  });

  let first;
  await test('an owner reserves a unique server path while the original file and badge stay active',async()=>{
    first=await begin(OWNER,PROJECT,{file_name:'  New-Mod.JAR  ',version:' 2.0.0 ',file_mime:'APPLICATION/JAVA-ARCHIVE',file_path:'attacker-choice.jar'});
    assert.deepEqual(Object.keys(first).sort(),['id','project_id','file_path','file_name','file_size','file_mime','version','status','created_at','expires_at'].sort());
    assert.equal(first.file_path,`${OWNER}/${PROJECT}/replacements/${first.id}/mod.jar`);
    assert.equal(first.file_name,'New-Mod.JAR');
    assert.equal(first.version,'2.0.0');
    assert.equal(first.status,'pending');
    assert.equal(Date.parse(first.expires_at)-Date.parse(first.created_at),86400000);
    assert.deepEqual(await full(PROJECT),initial);
    assert.deepEqual(await list(OWNER,PROJECT),[first]);
    assert.deepEqual(await list(ADMIN,PROJECT),[]);
  });
  await test('pending intents cannot be published or cancelled by another member or admin',async()=>{
    for(const user of [OTHER,ADMIN]) {
      await rejects(()=>publish(user,first.id),/not found for your account/);
      await rejects(()=>cancel(user,first.id),/not found for your account/);
    }
  });
  await test('missing uploads fail publication without clearing the old security check',async()=>{
    await rejects(()=>publish(OWNER,first.id),/Upload the replacement file/);
    assert.deepEqual(await full(PROJECT),initial);
  });
  await test('Storage accepts only the actor’s reserved path, correct owner and mod bucket',async()=>{
    await rejects(()=>upload(OWNER,first,{path:first.file_path+'x'}),/row-level security/i);
    await rejects(()=>upload(OWNER,first,{path:`${OWNER}/${PROJECT}/unreserved.jar`}),/row-level security/i);
    await rejects(()=>upload(OWNER,first,{owner:OTHER}),/row-level security/i);
    await rejects(()=>upload(OWNER,first,{bucket:'claudrinth-icons'}),/row-level security/i);
    await rejects(()=>upload(OTHER,first),/row-level security/i);
    await rejects(()=>upload(ADMIN,first),/row-level security/i);
    await rejects(()=>upload(null,first,{owner:OWNER}),/row-level security/i);
    await upload(OWNER,first);
    assert.deepEqual(await full(PROJECT),initial);
  });
  await test('pending object reads work in read-only transactions and stay private to the actor',async()=>{
    assert.equal((await objects(OWNER,first.file_path,true)).length,1);
    for(const user of [null,OTHER,ADMIN]) assert.equal((await objects(user,first.file_path,true)).length,0);
  });
  await test('pending objects cannot be overwritten or removed by another browser account',async()=>{
    for(const user of [OWNER,OTHER,ADMIN,null]) assert.equal(await updateObject(user,first.file_path),0);
    for(const user of [OTHER,ADMIN,null]) assert.equal(await remove(user,first.file_path),0);
    await rejects(()=>upload(OWNER,first),/duplicate key/i);
    await rejects(()=>asUser(OWNER,()=>db.query(`insert into storage.objects(bucket_id,name,owner_id,metadata)
      values($1,$2,$3,'{}') on conflict(bucket_id,name) do update set metadata=excluded.metadata`,[BUCKET,first.file_path,OWNER])),/row-level security/i);
  });
  await test('cancellation requires Storage cleanup and never changes the active file or badge',async()=>{
    await rejects(()=>cancel(OWNER,first.id),/Remove the unfinished file through Storage/);
    assert.equal((await objects(OWNER,first.file_path)).length,1);
    assert.equal(await remove(OWNER,first.file_path),1);
    assert.equal(await cancel(OWNER,first.id),true);
    assert.equal(await cancel(OWNER,first.id),true);
    await rejects(()=>publish(OWNER,first.id),/cancelled/);
    await rejects(()=>upload(OWNER,first),/row-level security/i);
    assert.deepEqual(await full(PROJECT),initial);
    assert.deepEqual(await list(OWNER,PROJECT),[]);
  });
  await test('actual uploaded size and MIME must match before the active file changes',async()=>{
    const intent=await begin(OWNER,PROJECT);
    for(const metadata of [{size:2047},{size:26214401},{size:'bad'},{mime:'application/zip'}]) {
      await upload(OWNER,intent,metadata);
      await rejects(()=>publish(OWNER,intent.id),/file size|content type/i);
      assert.deepEqual(await full(PROJECT),initial);
      assert.equal(await remove(OWNER,intent.file_path),1);
    }
    await clearPending(OWNER,intent);
  });
  await test('publication checks the Storage owner even if a service fixture has inconsistent ownership',async()=>{
    const intent=await begin(OWNER,PROJECT);
    await upload(OWNER,intent);
    // Model an inconsistent Storage service record; browsers cannot do this UPDATE.
    await db.query('update storage.objects set owner_id=$1 where name=$2',[OTHER,intent.file_path]);
    await rejects(()=>publish(OWNER,intent.id),/Upload the replacement file/);
    assert.deepEqual(await full(PROJECT),initial);
    await db.query('update storage.objects set owner_id=$1 where name=$2',[OWNER,intent.file_path]);
    await clearPending(OWNER,intent);
  });
  await test('expired intents remain visible and removable but cannot publish or upload',async()=>{
    const withObject=await begin(OWNER,PROJECT), empty=await begin(OWNER,PROJECT);
    await upload(OWNER,withObject);
    await db.query("update claudrinth_private.file_replacements set expires_at=now()-interval '1 second' where id in ($1,$2)",[withObject.id,empty.id]);
    const pending=await list(OWNER,PROJECT);
    assert.deepEqual(pending.map(x=>x.id).sort(),[withObject.id,empty.id].sort());
    for(const intent of [withObject,empty]) await rejects(()=>publish(OWNER,intent.id),/expired/);
    await rejects(()=>upload(OWNER,empty),/row-level security/i);
    assert.equal((await objects(OWNER,withObject.file_path,true)).length,1);
    await clearPending(OWNER,withObject);
    await clearPending(OWNER,empty);
    assert.deepEqual(await full(PROJECT),initial);
  });
  await test('five unfinished intents per actor are enforced until they are cancelled',async()=>{
    const pending=[];
    for(let i=0;i<5;i++) pending.push(await begin(OWNER,PROJECT));
    await db.query("update claudrinth_private.file_replacements set expires_at=now()-interval '1 second' where id=$1",[pending[0].id]);
    await rejects(()=>begin(OWNER,HIDDEN),/five unfinished replacements/);
    await cancel(OWNER,pending.shift().id);
    const next=await begin(OWNER,HIDDEN);
    for(const intent of [...pending,next]) await cancel(OWNER,intent.id);
    assert.deepEqual(await list(OWNER,PROJECT),[]);
  });

  let successful,stale,replaced;
  await test('successful publication changes only file metadata/version/date and clears every security-check field',async()=>{
    successful=await begin(OWNER,PROJECT);
    stale=await begin(OWNER,PROJECT,{version:'competing-release'});
    await upload(OWNER,successful);
    await upload(OWNER,stale);
    replaced=await publish(OWNER,successful.id);
    assert.equal(replaced.file_path,successful.file_path);
    assert.equal(replaced.file_name,successful.file_name);
    assert.equal(replaced.file_size,successful.file_size);
    assert.equal(replaced.file_mime,successful.file_mime);
    assert.equal(replaced.version,'2.0.0');
    assert.ok(Date.parse(replaced.file_updated_at)>=Date.parse(initial.file_updated_at));
    for(const key of ['security_checked_at','security_evidence','security_checked_file_path']) assert.equal(replaced[key],null);
    const changed=new Set(['file_path','file_name','file_size','file_mime','version','file_updated_at','security_checked_at','security_evidence','security_checked_file_path']);
    for(const [key,value] of Object.entries(initial)) if(!changed.has(key)) assert.deepEqual(replaced[key],value,key);
    assert.deepEqual((await list(OWNER,PROJECT)).map(x=>x.id),[stale.id]);
  });
  await test('a competing intent reserved for the older file cannot overwrite a newer release',async()=>{
    await rejects(()=>publish(OWNER,stale.id),/mod file has changed/);
    assert.deepEqual(await full(PROJECT),replaced);
    await clearPending(OWNER,stale);
  });
  await test('published replacements and original active objects cannot be deleted, updated or uploaded over',async()=>{
    await rejects(()=>cancel(OWNER,successful.id),/published replacement cannot be cancelled/);
    for(const path of [initial.file_path,successful.file_path]) {
      for(const user of [OWNER,OTHER,ADMIN,null]) {
        assert.equal(await updateObject(user,path),0);
        assert.equal(await remove(user,path),0);
      }
      await rejects(()=>upload(OWNER,{...successful,file_path:path}),/row-level security/i);
      assert.equal(await rowCount('select count(*) from storage.objects where name=$1',[path]),1);
    }
  });
  await test('only an administrator can record a check for the exact newly uploaded file',async()=>{
    await rejects(()=>check(PROJECT,OWNER),/Admin access required/);
    await rejects(()=>check(PROJECT,OTHER),/Admin access required/);
    await rejects(()=>check(PROJECT,null),/permission denied/i);
    await rejects(()=>check(PROJECT,ADMIN,initial.file_path),/mod file has changed/);
    await rejects(()=>moderate(ADMIN,PROJECT,'security_checked',evidence),/mod file has changed/);
    await rejects(()=>moderate(ADMIN,PROJECT,'security_checked','too short',successful.file_path),/actual scan\/check evidence/);
    const checked=await check(PROJECT);
    assert.ok(checked.security_checked_at);
    assert.equal(checked.security_checked_file_path,successful.file_path);
    assert.equal(checked.security_evidence,evidence);
  });
  await test('retrying a committed publication preserves a fresh check and creates no duplicate audit event',async()=>{
    const checked=await full(PROJECT);
    assert.deepEqual(await publish(OWNER,successful.id),checked);
    assert.deepEqual(await full(PROJECT),checked);
    assert.equal(await rowCount("select count(*) from claudrinth_private.moderation_log where action='replace_mod_file' and details->>'replacement_id'=$1",[successful.id]),1);
    const log=(await db.query("select * from claudrinth_private.moderation_log where action='replace_mod_file' and details->>'replacement_id'=$1",[successful.id])).rows[0];
    assert.equal(log.admin_id,OWNER);
    assert.equal(log.details.previous_file_path,initial.file_path);
    assert.equal(log.details.file_path,successful.file_path);
  });
  await test('a later ZIP replacement gets a new path and retrying an older committed intent never reattaches it',async()=>{
    const intent=await begin(OWNER,PROJECT,{file_name:'next-release.zip',file_mime:'application/zip',version:'3.0.0'});
    assert.equal(intent.file_path,`${OWNER}/${PROJECT}/replacements/${intent.id}/mod.zip`);
    await upload(OWNER,intent);
    const newer=await publish(OWNER,intent.id);
    assert.equal(newer.security_checked_at,null);
    const checked=await check(PROJECT);
    assert.deepEqual(await publish(OWNER,successful.id),checked);
    assert.equal((await full(PROJECT)).file_path,intent.file_path);
  });
  await test('file replacement preserves account/custom reviews, download events, adjustments, slug and project identity',async()=>{
    assert.deepEqual(await reviews(PROJECT),originalReviews);
    assert.deepEqual(await stats(PROJECT),originalStats);
    const current=await full(PROJECT);
    for(const key of ['id','slug','owner_id','created_at','published_at','download_adjustment']) assert.equal(current[key],initial[key]);
    const resolved=await rpc(null,'select public.resolve_claudrinth_project_slug($1) as value',[initial.slug]);
    assert.equal(resolved.id,PROJECT);
  });
  await test('descriptive edits and version-label edits retain the check for unchanged file bytes',async()=>{
    const checked=await full(PROJECT);
    const edited=await edit(OWNER,PROJECT,{summary:'Updated description without changing the mod file',version:'3.0.1-label',made_with_ai:true});
    for(const key of ['file_path','file_updated_at','security_checked_at','security_evidence','security_checked_file_path']) assert.equal(edited[key],checked[key]);
    await rejects(()=>edit(OWNER,PROJECT,{file_path:'bypass.jar'}),/field cannot be edited/);
    await rejects(()=>edit(OWNER,PROJECT,{security_checked_at:'2099-01-01'}),/field cannot be edited/);
  });
  await test('owners can replace their own hidden project while it stays hidden',async()=>{
    await check(HIDDEN);
    const previous=await full(HIDDEN), intent=await begin(OWNER,HIDDEN);
    await upload(OWNER,intent);
    const next=await publish(OWNER,intent.id);
    assert.equal(next.status,'hidden');
    assert.equal(next.moderation_note,previous.moderation_note);
    assert.equal(next.published_at,previous.published_at);
    assert.equal(next.security_checked_at,null);
    assert.equal(await stats(HIDDEN),null);
  });
  await test('administrators can replace another owner’s hidden mod using their own upload path',async()=>{
    const intent=await begin(ADMIN,HIDDEN,{version:'admin-fixed'});
    assert.ok(intent.file_path.startsWith(ADMIN+'/'+HIDDEN+'/'));
    assert.equal((await list(OWNER,HIDDEN)).length,0);
    assert.deepEqual(await list(ADMIN,HIDDEN),[intent]);
    await upload(ADMIN,intent);
    const next=await publish(ADMIN,intent.id);
    assert.equal(next.owner_id,OWNER);
    assert.equal(next.status,'hidden');
    assert.equal(next.version,'admin-fixed');
    const log=(await db.query("select * from claudrinth_private.moderation_log where action='replace_mod_file' and details->>'replacement_id'=$1",[intent.id])).rows[0];
    assert.equal(log.admin_id,ADMIN);
  });
  await test('an admin losing their allowlist entry cannot publish, but can clean up their pending upload',async()=>{
    const intent=await begin(ADMIN,PROJECT), empty=await begin(ADMIN,PROJECT);
    await upload(ADMIN,intent);
    const before=await full(PROJECT);
    await db.query('delete from claudrinth_private.admins where user_id=$1',[ADMIN]);
    try {
      await rejects(()=>publish(ADMIN,intent.id),/unavailable for your account/);
      await rejects(()=>list(ADMIN,PROJECT),/unavailable for your account/);
      await rejects(()=>upload(ADMIN,empty),/row-level security/i);
      await clearPending(ADMIN,intent);
      await clearPending(ADMIN,empty);
      assert.deepEqual(await full(PROJECT),before);
    } finally {await db.query('insert into claudrinth_private.admins(user_id) values($1)',[ADMIN]);}
  });
  await test('project ownership is rechecked at publication and a former owner can clean up',async()=>{
    const intent=await begin(OWNER,PROJECT);
    await upload(OWNER,intent);
    const before=await full(PROJECT);
    await db.query('update public.claudrinth_projects set owner_id=$1 where id=$2',[OTHER,PROJECT]);
    try {
      await rejects(()=>publish(OWNER,intent.id),/unavailable for your account/);
      await clearPending(OWNER,intent);
    } finally {await db.query('update public.claudrinth_projects set owner_id=$1 where id=$2',[OWNER,PROJECT]);}
    assert.deepEqual(await full(PROJECT),before);
  });
  await test('privileged changes to any file identity field invalidate timestamp, evidence and bound path',async()=>{
    for(const [field,value] of [['file_path',`${OWNER}/${PROJECT}/maintenance.jar`],['file_name','renamed.jar'],['file_size',4096],['file_mime','application/octet-stream']]) {
      await check(PROJECT);
      const before=await full(PROJECT);
      // Fixed identifiers above; this deliberately models maintenance SQL, not browser access.
      await db.query(`update public.claudrinth_projects set ${field}=$1 where id=$2`,[value,PROJECT]);
      const next=await full(PROJECT);
      for(const key of ['security_checked_at','security_evidence','security_checked_file_path']) assert.equal(next[key],null);
      assert.ok(Date.parse(next.file_updated_at)>=Date.parse(before.file_updated_at));
    }
  });
  await test('even a privileged update cannot carry an old check across a file change in the same statement',async()=>{
    const checked=await check(PROJECT);
    await db.query(`update public.claudrinth_projects set file_name='maintenance-replacement.jar',
      security_checked_at=$1,security_evidence=$2,security_checked_file_path=file_path where id=$3`,
      [checked.security_checked_at,evidence,PROJECT]);
    const current=await full(PROJECT);
    for(const key of ['security_checked_at','security_evidence','security_checked_file_path']) assert.equal(current[key],null);
  });
  await test('legacy four-argument check attempts fail, while other moderation actions keep working',async()=>{
    await rejects(()=>rpc(ADMIN,'select to_jsonb(public.moderate_claudrinth_project($1::uuid,$2,$3,$4)) as value',
      [HIDDEN,'security_checked','Legacy check action must fail',evidence]),/mod file has changed/);
    const call4=(action,value=null)=>rpc(ADMIN,'select to_jsonb(public.moderate_claudrinth_project($1::uuid,$2,$3,$4)) as value',
      [HIDDEN,action,'Existing moderation client action',value]);
    assert.equal((await call4('restore')).status,'published');
    assert.equal((await call4('adjust_downloads','9')).download_adjustment,9);
    assert.equal((await call4('hide')).status,'hidden');
    await check(HIDDEN);
    const cleared=await call4('clear_security_check');
    for(const key of ['security_checked_at','security_evidence','security_checked_file_path']) assert.equal(cleared[key],null);
  });
  await test('rerunning the migration preserves new checks, intents, reviews and anonymous download counting',async()=>{
    const checked=await check(PROJECT);
    const count=await rowCount('select count(*) from claudrinth_private.file_replacements');
    await db.exec(migration);
    assert.deepEqual(await full(PROJECT),checked);
    assert.equal(await rowCount('select count(*) from claudrinth_private.file_replacements'),count);
    assert.deepEqual(await reviews(PROJECT),originalReviews);
    assert.deepEqual(await stats(PROJECT),originalStats);
    const after=await rpc(null,'select public.record_claudrinth_download($1::uuid,$2::uuid) as value',[PROJECT,ADMIN]);
    assert.equal(after.downloads,originalStats.downloads+1);
    assert.equal(after.review_count,originalStats.review_count);
  });
  await test('new initial uploads still publish with the replacement trigger and existing Storage policies',async()=>{
    const project=await seedProject('New project after replacement upgrade');
    assert.equal(project.status,'published');
    assert.ok(project.file_updated_at);
    assert.equal(project.security_checked_at,null);
    assert.equal(project.security_evidence,null);
    assert.equal(project.security_checked_file_path,null);
  });
  console.log(`\n${passed} file-replacement SQL checks passed. Isolated PostgreSQL only; no live Storage/OAuth verification.`);
} finally {await db.close();}
