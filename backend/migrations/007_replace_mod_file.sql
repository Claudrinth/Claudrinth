-- Claudrinth 5.4: replace a published mod file without recreating its project.
-- Run after 005_creator_reviews_moderation.sql and 006_admin_custom_reviews.sql.
-- Storage bytes are uploaded/removed through Storage, never through SQL.
begin;

-- Earlier releases kept published file objects immutable. Bind their existing
-- manual check to that current path once, without refreshing its original date.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema='public'
      and table_name='claudrinth_projects' and column_name='security_checked_file_path') then
    alter table public.claudrinth_projects add column security_checked_file_path text;
    update public.claudrinth_projects set security_checked_file_path=file_path
      where security_checked_at is not null and nullif(btrim(security_evidence),'') is not null;
  end if;
end;
$$;
alter table public.claudrinth_projects add column if not exists file_updated_at timestamptz;
update public.claudrinth_projects set file_updated_at=coalesce(published_at,created_at)
  where file_updated_at is null;
alter table public.claudrinth_projects alter column file_updated_at set default now();
alter table public.claudrinth_projects alter column file_updated_at set not null;
update public.claudrinth_projects
  set security_checked_at=null,security_evidence=null,security_checked_file_path=null
  where security_checked_at is null
     or security_checked_file_path is distinct from file_path
     or nullif(btrim(security_evidence),'') is null;

create or replace function claudrinth_private.invalidate_changed_file_check()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if row(new.file_path,new.file_name,new.file_size,new.file_mime)
       is distinct from row(old.file_path,old.file_name,old.file_size,old.file_mime) then
      new.security_checked_at:=null;
      new.security_evidence:=null;
      new.security_checked_file_path:=null;
      new.file_updated_at:=pg_catalog.now();
    end if;
  end if;
  if new.security_checked_at is null
     or new.security_checked_file_path is distinct from new.file_path
     or nullif(pg_catalog.btrim(new.security_evidence),'') is null then
    new.security_checked_at:=null;
    new.security_evidence:=null;
    new.security_checked_file_path:=null;
  end if;
  return new;
end;
$$;
revoke all on function claudrinth_private.invalidate_changed_file_check() from public,anon,authenticated;
drop trigger if exists claudrinth_file_check_binding on public.claudrinth_projects;
create trigger claudrinth_file_check_binding before insert or update on public.claudrinth_projects
for each row execute function claudrinth_private.invalidate_changed_file_check();

create table if not exists claudrinth_private.file_replacements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.claudrinth_projects(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  previous_file_path text not null,
  file_path text not null unique,
  file_name text not null check (char_length(file_name) between 5 and 180),
  file_size bigint not null check (file_size between 1 and 26214400),
  file_mime text not null,
  version text not null check (char_length(version) between 1 and 40),
  status text not null default 'pending' check (status in ('pending','published','cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '24 hours',
  published_at timestamptz,
  cancelled_at timestamptz
);
create index if not exists claudrinth_replacement_pending_idx
  on claudrinth_private.file_replacements(actor_id,project_id,created_at) where status='pending';
alter table claudrinth_private.file_replacements enable row level security;
revoke all on claudrinth_private.file_replacements from public,anon,authenticated;

create or replace function claudrinth_private.replacement_summary(p_row claudrinth_private.file_replacements)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('id',p_row.id,'project_id',p_row.project_id,'file_path',p_row.file_path,
    'file_name',p_row.file_name,'file_size',p_row.file_size,'file_mime',p_row.file_mime,
    'version',p_row.version,'status',p_row.status,'created_at',p_row.created_at,'expires_at',p_row.expires_at);
$$;
revoke all on function claudrinth_private.replacement_summary(claudrinth_private.file_replacements) from public,anon,authenticated;

create or replace function public.begin_claudrinth_file_replacement(p_project_id uuid,p_file jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid:=auth.uid(); v_project public.claudrinth_projects;
  v_row claudrinth_private.file_replacements; v_id uuid:=pg_catalog.gen_random_uuid();
  v_name text; v_size bigint; v_mime text; v_ext text; v_version text; v_previous text;
begin
  if v_uid is null then raise exception 'Sign in before replacing a mod file.' using errcode='42501'; end if;
  if pg_catalog.jsonb_typeof(p_file) is distinct from 'object'
     or pg_catalog.octet_length(p_file::text)>16384 then
    raise exception 'File details must be a JSON object smaller than 16 KiB.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('claudrinth-replacements:'||v_uid::text,0));
  select * into v_project from public.claudrinth_projects where id=p_project_id for share;
  if not found or v_project.status not in ('published','hidden')
     or (v_project.owner_id<>v_uid and not public.is_claudrinth_admin()) then
    raise exception 'This project is unavailable for your account.' using errcode='42501';
  end if;
  v_previous:=claudrinth_private.checked_text(p_file,'expected_file_path',1,1024);
  if v_previous is distinct from v_project.file_path then
    raise exception 'The mod file has changed. Reload the project before replacing it.';
  end if;
  if (select pg_catalog.count(*) from claudrinth_private.file_replacements
      where actor_id=v_uid and status='pending')>=5 then
    raise exception 'You have five unfinished replacements. Finish or remove one before starting another.';
  end if;
  v_name:=claudrinth_private.checked_text(p_file,'file_name',5,180);
  v_size:=claudrinth_private.checked_size(p_file,'file_size',26214400);
  v_mime:=pg_catalog.lower(claudrinth_private.checked_text(p_file,'file_mime',1,100));
  v_version:=claudrinth_private.checked_text(p_file,'version',1,40);
  if v_name ~ '[/\\]' or v_name ~ '[[:cntrl:]]' or pg_catalog.strpos(v_name,'..')>0 then
    raise exception 'The mod filename must not contain folders, control characters or ..';
  end if;
  v_ext:=pg_catalog.lower(pg_catalog.substring(v_name,'\.([^.]+)$'));
  if v_ext is null or v_ext not in ('jar','zip') then raise exception 'Upload a .jar or .zip mod file.'; end if;
  if v_ext='jar' and v_mime not in ('application/java-archive','application/x-java-archive','application/zip','application/octet-stream') then
    raise exception 'Unsupported JAR content type.';
  elsif v_ext='zip' and v_mime not in ('application/zip','application/octet-stream') then
    raise exception 'Unsupported ZIP content type.';
  end if;
  insert into claudrinth_private.file_replacements(
    id,project_id,actor_id,previous_file_path,file_path,file_name,file_size,file_mime,version
  ) values(v_id,p_project_id,v_uid,v_previous,
    v_uid::text||'/'||p_project_id::text||'/replacements/'||v_id::text||'/mod.'||v_ext,
    v_name,v_size,v_mime,v_version) returning * into v_row;
  return claudrinth_private.replacement_summary(v_row);
end;
$$;

create or replace function public.list_claudrinth_file_replacements(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_project public.claudrinth_projects; v_result jsonb;
begin
  if v_uid is null then raise exception 'Sign in to view unfinished replacements.' using errcode='42501'; end if;
  select * into v_project from public.claudrinth_projects where id=p_project_id;
  if not found or v_project.status not in ('published','hidden')
     or (v_project.owner_id<>v_uid and not public.is_claudrinth_admin()) then
    raise exception 'This project is unavailable for your account.' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(claudrinth_private.replacement_summary(r) order by r.created_at,r.id),'[]'::jsonb)
    into v_result from claudrinth_private.file_replacements r
    where r.project_id=p_project_id and r.actor_id=v_uid and r.status='pending';
  return v_result;
end;
$$;

-- SELECT stays lock-free, including expired intents that still need cleanup.
create or replace function claudrinth_private.owns_pending_replacement_object(p_bucket text,p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select p_bucket='claudrinth-mods' and auth.uid() is not null and exists(
    select 1 from claudrinth_private.file_replacements r
    where r.file_path=p_path and r.actor_id=auth.uid() and r.status='pending');
$$;
-- A shared intent lock serializes Storage INSERT/DELETE with publish/cancel.
-- Cleanup remains possible after expiry or loss of project-edit permission.
create or replace function claudrinth_private.lock_owned_replacement_object(p_bucket text,p_path text,p_upload boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_row claudrinth_private.file_replacements; v_uid uuid:=auth.uid();
begin
  if v_uid is null or p_bucket is distinct from 'claudrinth-mods' then return false; end if;
  select * into v_row from claudrinth_private.file_replacements
    where file_path=p_path and actor_id=v_uid and status='pending' for share;
  if not found then return false; end if;
  if p_upload then
    if v_row.expires_at<=pg_catalog.clock_timestamp() then return false; end if;
    return exists(select 1 from public.claudrinth_projects p where p.id=v_row.project_id
      and p.status in ('published','hidden') and (p.owner_id=v_uid or public.is_claudrinth_admin()));
  end if;
  return true;
end;
$$;
revoke all on function claudrinth_private.owns_pending_replacement_object(text,text) from public,anon,authenticated;
revoke all on function claudrinth_private.lock_owned_replacement_object(text,text,boolean) from public,anon,authenticated;
grant execute on function claudrinth_private.owns_pending_replacement_object(text,text) to authenticated;
grant execute on function claudrinth_private.lock_owned_replacement_object(text,text,boolean) to authenticated;

drop policy if exists claudrinth_upload_replacement on storage.objects;
create policy claudrinth_upload_replacement on storage.objects for insert to authenticated
with check (bucket_id='claudrinth-mods' and owner_id=(select auth.uid()::text)
  and (storage.foldername(name))[1]=(select auth.uid()::text)
  and claudrinth_private.lock_owned_replacement_object(bucket_id,name,true));
drop policy if exists claudrinth_read_own_replacement on storage.objects;
create policy claudrinth_read_own_replacement on storage.objects for select to authenticated
using (bucket_id='claudrinth-mods' and owner_id=(select auth.uid()::text)
  and claudrinth_private.owns_pending_replacement_object(bucket_id,name));
drop policy if exists claudrinth_delete_own_replacement on storage.objects;
create policy claudrinth_delete_own_replacement on storage.objects for delete to authenticated
using (bucket_id='claudrinth-mods' and owner_id=(select auth.uid()::text)
  and claudrinth_private.lock_owned_replacement_object(bucket_id,name,false));
-- Deliberately no Storage UPDATE policy. Every uploaded path is immutable.

create or replace function public.publish_claudrinth_file_replacement(p_replacement_id uuid)
returns public.claudrinth_projects language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid:=auth.uid(); v_row claudrinth_private.file_replacements;
  v_project public.claudrinth_projects; v_meta jsonb; v_size bigint;
begin
  if v_uid is null then raise exception 'Sign in before publishing a replacement.' using errcode='42501'; end if;
  select * into v_row from claudrinth_private.file_replacements
    where id=p_replacement_id and actor_id=v_uid for update;
  if not found then raise exception 'Replacement not found for your account.' using errcode='42501'; end if;
  select * into v_project from public.claudrinth_projects where id=v_row.project_id for update;
  if not found or v_project.status not in ('published','hidden')
     or (v_project.owner_id<>v_uid and not public.is_claudrinth_admin()) then
    raise exception 'This project is unavailable for your account.' using errcode='42501';
  end if;
  -- A lost response may be retried after rechecking or another replacement.
  -- Return today's row, never reapply this older intent or clear a fresh badge.
  if v_row.status='published' then return v_project; end if;
  if v_row.status<>'pending' then raise exception 'This replacement was cancelled.'; end if;
  if v_row.expires_at<=pg_catalog.clock_timestamp() then
    raise exception 'This replacement expired. Remove its unfinished upload and choose the file again.';
  end if;
  if v_project.file_path is distinct from v_row.previous_file_path then
    raise exception 'The mod file has changed. Remove this unfinished replacement and reload the project.';
  end if;
  select metadata into v_meta from storage.objects where bucket_id='claudrinth-mods'
    and name=v_row.file_path and owner_id=v_uid::text;
  if not found then raise exception 'Upload the replacement file before publishing it.'; end if;
  if coalesce(v_meta->>'size','') !~ '^[0-9]{1,8}$' then raise exception 'Storage returned an invalid file size.'; end if;
  v_size:=(v_meta->>'size')::bigint;
  if v_size<>v_row.file_size or v_size not between 1 and 26214400 then
    raise exception 'The uploaded file size does not match the reserved replacement.';
  end if;
  if pg_catalog.lower(coalesce(v_meta->>'mimetype',''))<>v_row.file_mime then
    raise exception 'The uploaded file content type does not match the reserved replacement.';
  end if;
  update public.claudrinth_projects set file_path=v_row.file_path,file_name=v_row.file_name,
    file_size=v_size,file_mime=v_row.file_mime,version=v_row.version,file_updated_at=pg_catalog.now()
    where id=v_row.project_id returning * into v_project;
  update claudrinth_private.file_replacements set status='published',published_at=pg_catalog.now()
    where id=v_row.id;
  insert into claudrinth_private.moderation_log(admin_id,project_id,action,details)
    values(v_uid,v_row.project_id,'replace_mod_file',jsonb_build_object('replacement_id',v_row.id,
      'previous_file_path',v_row.previous_file_path,'file_path',v_row.file_path,
      'file_name',v_row.file_name,'file_size',v_size,'version',v_row.version,'security_check_cleared',true));
  return v_project;
end;
$$;

create or replace function public.cancel_claudrinth_file_replacement(p_replacement_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_row claudrinth_private.file_replacements;
begin
  if v_uid is null then raise exception 'Sign in before cancelling a replacement.' using errcode='42501'; end if;
  select * into v_row from claudrinth_private.file_replacements
    where id=p_replacement_id and actor_id=v_uid for update;
  if not found then raise exception 'Replacement not found for your account.' using errcode='42501'; end if;
  if v_row.status='cancelled' then return true; end if;
  if v_row.status<>'pending' then raise exception 'A published replacement cannot be cancelled.'; end if;
  if exists(select 1 from storage.objects where bucket_id='claudrinth-mods' and name=v_row.file_path) then
    raise exception 'Remove the unfinished file through Storage before cancelling this replacement.';
  end if;
  update claudrinth_private.file_replacements set status='cancelled',cancelled_at=pg_catalog.now() where id=v_row.id;
  return true;
end;
$$;

revoke all on function public.begin_claudrinth_file_replacement(uuid,jsonb) from public,anon,authenticated;
revoke all on function public.list_claudrinth_file_replacements(uuid) from public,anon,authenticated;
revoke all on function public.publish_claudrinth_file_replacement(uuid) from public,anon,authenticated;
revoke all on function public.cancel_claudrinth_file_replacement(uuid) from public,anon,authenticated;
grant execute on function public.begin_claudrinth_file_replacement(uuid,jsonb) to authenticated;
grant execute on function public.list_claudrinth_file_replacements(uuid) to authenticated;
grant execute on function public.publish_claudrinth_file_replacement(uuid) to authenticated;
grant execute on function public.cancel_claudrinth_file_replacement(uuid) to authenticated;

-- Remove the old overload so PostgREST selects one unambiguous function.
-- Existing hide/restore/count calls still use the trailing default. A check
-- requires the path of the exact file the moderator actually inspected.
drop function if exists public.moderate_claudrinth_project(uuid,text,text,text);
create or replace function public.moderate_claudrinth_project(
  p_project_id uuid,p_action text,p_reason text,p_value text default null,p_expected_file_path text default null
) returns public.claudrinth_projects language plpgsql security definer set search_path='' as $$
declare v_row public.claudrinth_projects; v_delta integer;
begin
  if not public.is_claudrinth_admin() then raise exception 'Admin access required.' using errcode='42501'; end if;
  if char_length(btrim(coalesce(p_reason,''))) not between 8 and 500 then raise exception 'Provide a reason of 8–500 characters.'; end if;
  select * into v_row from public.claudrinth_projects where id=p_project_id for update;
  if not found or v_row.status='draft' then raise exception 'Project unavailable.'; end if;
  if p_action='hide' then
    update public.claudrinth_projects set status='hidden',moderation_note=left(p_reason,500) where id=p_project_id;
  elsif p_action='restore' then
    update public.claudrinth_projects set status='published',moderation_note=null where id=p_project_id;
  elsif p_action='security_checked' then
    if p_expected_file_path is null or p_expected_file_path is distinct from v_row.file_path then
      raise exception 'The mod file has changed or was not identified. Reload, check the current file, then mark it checked.';
    end if;
    if char_length(btrim(coalesce(p_value,''))) not between 12 and 500 then
      raise exception 'Record the actual scan/check evidence (12–500 characters).';
    end if;
    update public.claudrinth_projects set security_checked_at=now(),security_evidence=btrim(p_value),
      security_checked_file_path=v_row.file_path where id=p_project_id;
  elsif p_action='clear_security_check' then
    update public.claudrinth_projects set security_checked_at=null,security_evidence=null,security_checked_file_path=null where id=p_project_id;
  elsif p_action='adjust_downloads' then
    if coalesce(p_value,'') !~ '^-?[0-9]{1,6}$' then raise exception 'Use a whole-number correction between -100000 and 100000.'; end if;
    v_delta:=p_value::integer;
    if abs(v_delta)>100000 then raise exception 'Correction too large.'; end if;
    update public.claudrinth_projects set download_adjustment=download_adjustment+v_delta where id=p_project_id;
  else raise exception 'Unknown moderation action.';
  end if;
  insert into claudrinth_private.moderation_log(admin_id,project_id,action,details)
    values(auth.uid(),p_project_id,p_action,jsonb_build_object('reason',p_reason,'value',p_value,
      'expected_file_path',p_expected_file_path,'file_path',v_row.file_path));
  select * into v_row from public.claudrinth_projects where id=p_project_id;
  return v_row;
end;
$$;
revoke all on function public.moderate_claudrinth_project(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.moderate_claudrinth_project(uuid,text,text,text,text) to authenticated;

notify pgrst,'reload schema';
commit;
