-- Claudrinth community features. Run AFTER 004_project_slugs.sql.
-- Does not erase projects, uploads, existing downloads or existing reviews.
begin;

alter table public.claudrinth_projects drop constraint if exists claudrinth_projects_status_check;
alter table public.claudrinth_projects add constraint claudrinth_projects_status_check check (status in ('draft','published','hidden'));
alter table public.claudrinth_projects drop constraint if exists claudrinth_publication_complete;
alter table public.claudrinth_projects add constraint claudrinth_publication_complete check ((status='draft' and published_at is null) or (status in ('published','hidden') and published_at is not null));
alter table public.claudrinth_projects add column if not exists made_with_ai boolean not null default false;
alter table public.claudrinth_projects add column if not exists security_checked_at timestamptz;
alter table public.claudrinth_projects add column if not exists security_evidence text;
alter table public.claudrinth_projects add column if not exists download_adjustment integer not null default 0;
alter table public.claudrinth_projects add column if not exists moderation_note text;

-- Roles are maintained by the database owner only, not by self-serve account profiles.
create table if not exists claudrinth_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);
revoke all on claudrinth_private.admins from public,anon,authenticated;

create or replace function public.is_claudrinth_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists(select 1 from claudrinth_private.admins where user_id = auth.uid());
$$;
revoke all on function public.is_claudrinth_admin() from public;
grant execute on function public.is_claudrinth_admin() to authenticated;

-- One review per real signed-in account per project. Anonymous visitors can read public reviews.
create table if not exists public.claudrinth_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.claudrinth_projects(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  moderator_review boolean not null default false,
  display_name text not null check (char_length(display_name) between 1 and 60),
  rating smallint not null check (rating between 1 and 5),
  body text not null check (char_length(body) between 15 and 2000),
  status text not null default 'published' check (status in ('published','hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(project_id,reviewer_id)
);
create index if not exists claudrinth_reviews_project_idx on public.claudrinth_reviews(project_id,created_at desc);
alter table public.claudrinth_reviews enable row level security;
revoke all on public.claudrinth_reviews from public,anon,authenticated;
grant select on public.claudrinth_reviews to anon,authenticated;
drop policy if exists claudrinth_read_reviews on public.claudrinth_reviews;
create policy claudrinth_read_reviews on public.claudrinth_reviews for select to anon,authenticated
using (status='published' and exists(select 1 from public.claudrinth_projects p where p.id=project_id and p.status='published'));

-- Count requests, not verified completed transfers. Tokens are generated locally by the browser.
-- Throttle obvious repeat clicks. An attacker can reset a browser token; serious fraud needs server-side bot protection.
create table if not exists claudrinth_private.download_events (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.claudrinth_projects(id) on delete cascade,
  client_token uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists claudrinth_downloads_project_idx on claudrinth_private.download_events(project_id);
create index if not exists claudrinth_downloads_client_idx on claudrinth_private.download_events(client_token,created_at desc);
revoke all on claudrinth_private.download_events from public,anon,authenticated;

create table if not exists claudrinth_private.moderation_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null references auth.users(id),
  project_id uuid references public.claudrinth_projects(id),
  review_id uuid references public.claudrinth_reviews(id),
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
revoke all on claudrinth_private.moderation_log from public,anon,authenticated;

-- Public aggregate read uses only published rows and excludes hidden reviews.
create or replace function public.get_claudrinth_project_stats(p_project_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
select case when exists(select 1 from public.claudrinth_projects p where p.id=p_project_id and p.status='published')
then jsonb_build_object(
  'downloads', greatest(0,(select count(*) from claudrinth_private.download_events where project_id=p_project_id)::integer + (select download_adjustment from public.claudrinth_projects where id=p_project_id)),
  'download_adjustment',(select download_adjustment from public.claudrinth_projects where id=p_project_id),
  'review_count',(select count(*) from public.claudrinth_reviews where project_id=p_project_id and status='published'),
  'average_rating',(select round(avg(rating)::numeric,1) from public.claudrinth_reviews where project_id=p_project_id and status='published'))
else null end;
$$;
revoke all on function public.get_claudrinth_project_stats(uuid) from public;
grant execute on function public.get_claudrinth_project_stats(uuid) to anon,authenticated;

create or replace function public.record_claudrinth_download(p_project_id uuid,p_client_token uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_recent integer; v_total integer;
begin
  if p_client_token is null or not exists(select 1 from public.claudrinth_projects where id=p_project_id and status='published') then
    raise exception 'Project unavailable.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_project_id::text||':'||p_client_token::text,0));
  select count(*) into v_recent from claudrinth_private.download_events
   where project_id=p_project_id and client_token=p_client_token and created_at>now()-interval '60 seconds';
  if v_recent=0 then
    select count(*) into v_total from claudrinth_private.download_events where client_token=p_client_token and created_at>now()-interval '1 day';
    if v_total<100 then
      insert into claudrinth_private.download_events(project_id,client_token) values(p_project_id,p_client_token);
    end if;
  end if;
  return public.get_claudrinth_project_stats(p_project_id);
end;
$$;
revoke all on function public.record_claudrinth_download(uuid,uuid) from public;
grant execute on function public.record_claudrinth_download(uuid,uuid) to anon,authenticated;

-- Review display names are taken from the authenticated account; admins are clearly marked in UI.
create or replace function public.save_claudrinth_review(p_project_id uuid,p_rating integer,p_body text)
returns public.claudrinth_reviews language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_name text; v_row public.claudrinth_reviews;
begin
 if v_user is null then raise exception 'Sign in with GitHub to review.' using errcode='42501'; end if;
 if not exists(select 1 from public.claudrinth_projects where id=p_project_id and status='published') then raise exception 'Project unavailable.'; end if;
 if p_rating not between 1 and 5 or char_length(btrim(coalesce(p_body,''))) not between 15 and 2000 then raise exception 'Choose 1–5 stars and write 15–2000 characters.'; end if;
 select left(coalesce(nullif(btrim(raw_user_meta_data->>'user_name'),''),nullif(btrim(raw_user_meta_data->>'preferred_username'),''),'GitHub user'),60)
 into v_name from auth.users where id=v_user;
 insert into public.claudrinth_reviews(project_id,reviewer_id,moderator_review,display_name,rating,body)
 values(p_project_id,v_user,public.is_claudrinth_admin(),v_name,p_rating,btrim(p_body))
 on conflict(project_id,reviewer_id) do update set rating=excluded.rating,body=excluded.body,moderator_review=excluded.moderator_review,updated_at=now(),status=case when claudrinth_reviews.status='hidden' and not public.is_claudrinth_admin() then 'hidden' else 'published' end
 returning * into v_row;
 return v_row;
end;
$$;
revoke all on function public.save_claudrinth_review(uuid,integer,text) from public;
grant execute on function public.save_claudrinth_review(uuid,integer,text) to authenticated;

-- Owners edit their own descriptive content; admins can edit any project. Files and ownership are immutable here.
create or replace function public.update_claudrinth_project(p_project_id uuid,p_changes jsonb)
returns public.claudrinth_projects language plpgsql security definer set search_path='' as $$
declare v_row public.claudrinth_projects; v_key text; v_is_admin boolean:=public.is_claudrinth_admin();
begin
 if auth.uid() is null then raise exception 'Sign in to edit.' using errcode='42501'; end if;
 select * into v_row from public.claudrinth_projects where id=p_project_id for update;
 if not found or (v_row.owner_id<>auth.uid() and not v_is_admin) or v_row.status='draft' then raise exception 'You cannot edit this project.' using errcode='42501'; end if;
 if jsonb_typeof(p_changes) <> 'object' or octet_length(p_changes::text)>24000 then raise exception 'Invalid update.'; end if;
 for v_key in select jsonb_object_keys(p_changes) loop
   if v_key not in ('name','summary','description','author','version','minecraft_versions','loaders','environment','license','tags','install','changelog','download_message','made_with_ai') then
     raise exception 'This field cannot be edited: %',v_key;
   end if;
 end loop;
 update public.claudrinth_projects set
 name=case when p_changes ? 'name' then claudrinth_private.checked_text(p_changes,'name',1,80) else name end,
 summary=case when p_changes ? 'summary' then claudrinth_private.checked_text(p_changes,'summary',1,280) else summary end,
 description=case when p_changes ? 'description' then claudrinth_private.checked_text(p_changes,'description',1,10000) else description end,
 author=case when p_changes ? 'author' then claudrinth_private.checked_text(p_changes,'author',1,60) else author end,
 version=case when p_changes ? 'version' then claudrinth_private.checked_text(p_changes,'version',1,40) else version end,
 minecraft_versions=case when p_changes ? 'minecraft_versions' then claudrinth_private.checked_array(p_changes,'minecraft_versions',1,24,32) else minecraft_versions end,
 loaders=case when p_changes ? 'loaders' then claudrinth_private.checked_array(p_changes,'loaders',1,8,32) else loaders end,
 environment=case when p_changes ? 'environment' then claudrinth_private.checked_text(p_changes,'environment',1,80) else environment end,
 license=case when p_changes ? 'license' then claudrinth_private.checked_text(p_changes,'license',1,120) else license end,
 tags=case when p_changes ? 'tags' then claudrinth_private.checked_array(p_changes,'tags',0,12,32) else tags end,
 install=case when p_changes ? 'install' then claudrinth_private.checked_array(p_changes,'install',0,12,500) else install end,
 changelog=case when p_changes ? 'changelog' then claudrinth_private.checked_array(p_changes,'changelog',0,20,500) else changelog end,
 download_message=case when p_changes ? 'download_message' then claudrinth_private.checked_text(p_changes,'download_message',0,2000,'') else download_message end,
 made_with_ai=case when p_changes ? 'made_with_ai' then (case when jsonb_typeof(p_changes->'made_with_ai')='boolean' then (p_changes->>'made_with_ai')::boolean else null end) else made_with_ai end
 where id=p_project_id returning * into v_row;
 if v_row.made_with_ai is null then raise exception 'Made with AI must be true or false.'; end if;
 if v_is_admin and v_row.owner_id<>auth.uid() then
   insert into claudrinth_private.moderation_log(admin_id,project_id,action,details) values(auth.uid(),p_project_id,'edit_project',p_changes);
 end if;
 return v_row;
end;
$$;
revoke all on function public.update_claudrinth_project(uuid,jsonb) from public;
grant execute on function public.update_claudrinth_project(uuid,jsonb) to authenticated;

-- Administrators cannot grant themselves rights via this RPC; only SQL owner can populate admins.
create or replace function public.moderate_claudrinth_project(p_project_id uuid,p_action text,p_reason text,p_value text default null)
returns public.claudrinth_projects language plpgsql security definer set search_path='' as $$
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
   if char_length(btrim(coalesce(p_value,''))) not between 12 and 500 then raise exception 'Record the actual scan/check evidence (12–500 characters).'; end if;
   update public.claudrinth_projects set security_checked_at=now(), security_evidence=btrim(p_value) where id=p_project_id;
 elsif p_action='clear_security_check' then
   update public.claudrinth_projects set security_checked_at=null,security_evidence=null where id=p_project_id;
 elsif p_action='adjust_downloads' then
   if coalesce(p_value,'') !~ '^-?[0-9]{1,6}$' then raise exception 'Use a whole-number correction between -100000 and 100000.'; end if;
   v_delta:=p_value::integer;
   if abs(v_delta)>100000 then raise exception 'Correction too large.'; end if;
   update public.claudrinth_projects set download_adjustment=download_adjustment+v_delta where id=p_project_id;
 else raise exception 'Unknown moderation action.';
 end if;
 insert into claudrinth_private.moderation_log(admin_id,project_id,action,details)
 values(auth.uid(),p_project_id,p_action,jsonb_build_object('reason',p_reason,'value',p_value));
 select * into v_row from public.claudrinth_projects where id=p_project_id;
 return v_row;
end;
$$;
revoke all on function public.moderate_claudrinth_project(uuid,text,text,text) from public;
grant execute on function public.moderate_claudrinth_project(uuid,text,text,text) to authenticated;

create or replace function public.moderate_claudrinth_review(p_review_id uuid,p_hide boolean,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_project_id uuid;
begin
 if not public.is_claudrinth_admin() then raise exception 'Admin access required.' using errcode='42501'; end if;
 if char_length(btrim(coalesce(p_reason,''))) not between 8 and 500 then raise exception 'Provide a reason of 8–500 characters.'; end if;
 update public.claudrinth_reviews set status=case when p_hide then 'hidden' else 'published' end, updated_at=now()
 where id=p_review_id returning project_id into v_project_id;
 if v_project_id is null then raise exception 'Review not found.'; end if;
 insert into claudrinth_private.moderation_log(admin_id,project_id,review_id,action,details)
 values(auth.uid(),v_project_id,p_review_id,case when p_hide then 'hide_review' else 'restore_review' end,jsonb_build_object('reason',p_reason));
 return true;
end;
$$;
revoke all on function public.moderate_claudrinth_review(uuid,boolean,text) from public;
grant execute on function public.moderate_claudrinth_review(uuid,boolean,text) to authenticated;

-- Admin listing via RPC, including taken-down projects and hidden reviews.
create or replace function public.admin_claudrinth_projects()
returns setof public.claudrinth_projects language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_claudrinth_admin() then raise exception 'Admin access required.' using errcode='42501'; end if;
 return query select * from public.claudrinth_projects where status in ('published','hidden') order by created_at desc limit 500;
end;
$$;
revoke all on function public.admin_claudrinth_projects() from public;
grant execute on function public.admin_claudrinth_projects() to authenticated;

create or replace function public.admin_claudrinth_reviews(p_project_id uuid)
returns setof public.claudrinth_reviews language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_claudrinth_admin() then raise exception 'Admin access required.' using errcode='42501'; end if;
 return query select * from public.claudrinth_reviews where project_id=p_project_id order by created_at desc limit 500;
end;
$$;
revoke all on function public.admin_claudrinth_reviews(uuid) from public;
grant execute on function public.admin_claudrinth_reviews(uuid) to authenticated;

create or replace function public.admin_claudrinth_log()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
 if not public.is_claudrinth_admin() then raise exception 'Admin access required.' using errcode='42501'; end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into v_result from
 (select created_at,action,project_id,review_id,details from claudrinth_private.moderation_log order by created_at desc limit 100) x;
 return v_result;
end;
$$;
revoke all on function public.admin_claudrinth_log() from public;
grant execute on function public.admin_claudrinth_log() to authenticated;

-- A published project can be browsed without a login, but hidden projects disappear from feeds.
-- Project owner can still view their own hidden entry in My mods to see moderation status.
-- Keep existing select policy and update it to include the owner's hidden row.
drop policy if exists claudrinth_catalog_read on public.claudrinth_projects;
create policy claudrinth_catalog_read on public.claudrinth_projects for select to anon,authenticated
using(status='published' or owner_id=(select auth.uid()));

notify pgrst,'reload schema';
commit;
