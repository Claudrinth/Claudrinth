-- Claudrinth v4: short, editable project addresses.
-- Run once in the SQL Editor of your EXISTING Supabase project.
-- Safe to rerun: existing projects, files, owners, custom slugs and aliases remain.
-- Requires the working Claudrinth upload schema (backend/schema.sql v1 or later).

begin;

alter table public.claudrinth_projects
  add column if not exists slug text collate "C";

-- A slug is reserved for one project even after its owner changes the address.
-- The deferred foreign key lets a BEFORE INSERT trigger reserve a new address
-- and create its project in the same transaction. Cancelling a draft releases it.
create table if not exists claudrinth_private.project_slugs (
  slug text collate "C" primary key,
  project_id uuid not null references public.claudrinth_projects(id)
    on delete cascade deferrable initially deferred,
  created_at timestamptz not null default now(),
  constraint claudrinth_slug_registry_format check (
    char_length(slug) between 3 and 40
    and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    and slug <> 'starter-mod'
  )
);
alter table claudrinth_private.project_slugs enable row level security;
revoke all on claudrinth_private.project_slugs from public, anon, authenticated;

create or replace function claudrinth_private.checked_slug(p_slug text)
returns text language plpgsql immutable set search_path = '' as $$
declare v_slug text := pg_catalog.lower(pg_catalog.btrim(p_slug));
begin
  if v_slug is null or pg_catalog.char_length(v_slug) not between 3 and 40
     or v_slug collate "C" !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Use 3–40 lowercase letters or numbers, with single hyphens between words.' using errcode = '22023';
  end if;
  if v_slug = 'starter-mod' then
    raise exception 'That project address is reserved. Choose another.' using errcode = '22023';
  end if;
  return v_slug;
end;
$$;

create or replace function claudrinth_private.slug_from_name(p_name text)
returns text language plpgsql immutable set search_path = '' as $$
declare v_slug text;
begin
  v_slug := pg_catalog.btrim(pg_catalog.regexp_replace(
    pg_catalog.lower(coalesce(p_name, '')) collate "C", '[^a-z0-9]+', '-', 'g'), '-');
  if v_slug = '' then v_slug := 'mod';
  elsif pg_catalog.char_length(v_slug) < 3 then v_slug := 'mod-' || v_slug;
  end if;
  return pg_catalog.rtrim(pg_catalog.left(v_slug, 40), '-');
end;
$$;

-- The PRIMARY KEY, rather than an earlier availability check, arbitrates
-- competing requests. RETURNING also observes the actual conflicting owner.
create or replace function claudrinth_private.claim_project_slug(p_slug text, p_project_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  if p_slug = 'starter-mod' then return false; end if;
  insert into claudrinth_private.project_slugs as aliases (slug, project_id)
    values (p_slug, p_project_id)
    on conflict (slug) do update set project_id = aliases.project_id
    returning project_id into v_owner;
  return v_owner = p_project_id;
end;
$$;

create or replace function claudrinth_private.assign_project_slug()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_base text;
  v_candidate text;
  v_suffix text;
  v_attempt integer := 0;
begin
  if new.slug is not null then
    new.slug := claudrinth_private.checked_slug(new.slug);
    if not claudrinth_private.claim_project_slug(new.slug, new.id) then
      raise exception 'That project address is already taken. Choose another.' using errcode = '23505';
    end if;
    return new;
  end if;

  v_base := claudrinth_private.slug_from_name(new.name);
  v_candidate := v_base;
  loop
    if claudrinth_private.claim_project_slug(v_candidate, new.id) then
      new.slug := v_candidate;
      return new;
    end if;
    v_attempt := v_attempt + 1;
    v_suffix := '-' || pg_catalog.left(pg_catalog.replace(new.id::text, '-', ''), 8)
      || case when v_attempt = 1 then '' else '-' || v_attempt::text end;
    v_candidate := pg_catalog.rtrim(pg_catalog.left(v_base, 40 - pg_catalog.char_length(v_suffix)), '-') || v_suffix;
  end loop;
end;
$$;

revoke all on function claudrinth_private.checked_slug(text) from public, anon, authenticated;
revoke all on function claudrinth_private.slug_from_name(text) from public, anon, authenticated;
revoke all on function claudrinth_private.claim_project_slug(text,uuid) from public, anon, authenticated;
revoke all on function claudrinth_private.assign_project_slug() from public, anon, authenticated;

drop trigger if exists claudrinth_assign_project_slug on public.claudrinth_projects;
create trigger claudrinth_assign_project_slug
  before insert or update of slug on public.claudrinth_projects
  for each row execute function claudrinth_private.assign_project_slug();

create unique index if not exists claudrinth_projects_slug_idx
  on public.claudrinth_projects(slug);

-- Deterministic ordering gives the earliest project its plain name. Collisions
-- get an ID suffix; no existing custom address changes when this runs again.
do $$
declare v_project record;
begin
  for v_project in
    select id from public.claudrinth_projects order by created_at, id for update
  loop
    update public.claudrinth_projects set slug = slug where id = v_project.id;
  end loop;
  if not exists (select 1 from pg_catalog.pg_constraint
    where conname = 'claudrinth_project_slug_format'
      and conrelid = 'public.claudrinth_projects'::regclass) then
    alter table public.claudrinth_projects add constraint claudrinth_project_slug_format
      check (char_length(slug) between 3 and 40
        and slug collate "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and slug <> 'starter-mod');
  end if;
end;
$$;
alter table public.claudrinth_projects alter column slug set not null;

create or replace function public.claudrinth_slug_available(p_slug text, p_project_id uuid default null)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_slug text; v_owner uuid;
begin
  if v_uid is null then raise exception 'Sign in before choosing a project address.' using errcode = '42501'; end if;
  if p_project_id is not null and not exists (
    select 1 from public.claudrinth_projects where id = p_project_id and owner_id = v_uid
  ) then
    raise exception 'You can only edit the address of your own project.' using errcode = '42501';
  end if;
  begin
    v_slug := claudrinth_private.checked_slug(p_slug);
  exception when invalid_parameter_value then return false;
  end;
  select project_id into v_owner from claudrinth_private.project_slugs where slug = v_slug;
  return v_owner is null or coalesce(v_owner = p_project_id, false);
end;
$$;

create or replace function public.set_claudrinth_project_slug(p_project_id uuid, p_slug text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_slug text; v_project public.claudrinth_projects;
begin
  if v_uid is null then raise exception 'Sign in before changing a project address.' using errcode = '42501'; end if;
  v_slug := claudrinth_private.checked_slug(p_slug);
  select * into v_project from public.claudrinth_projects
    where id = p_project_id and owner_id = v_uid for update;
  if not found then raise exception 'You can only edit the address of your own project.' using errcode = '42501'; end if;
  update public.claudrinth_projects set slug = v_slug where id = v_project.id
    returning * into v_project;
  return pg_catalog.to_jsonb(v_project);
end;
$$;

create or replace function public.resolve_claudrinth_project_slug(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_slug text; v_result jsonb;
begin
  begin
    v_slug := claudrinth_private.checked_slug(p_slug);
  exception when invalid_parameter_value then return null;
  end;
  select pg_catalog.to_jsonb(project) into v_result
    from claudrinth_private.project_slugs as aliases
    join public.claudrinth_projects as project on project.id = aliases.project_id
    where aliases.slug = v_slug and project.status = 'published';
  return v_result;
end;
$$;

-- Keep the existing upload signature and every file/publication check.
-- Optional slug reservation and draft creation either both succeed or both roll back.
create or replace function public.begin_claudrinth_upload(p_submission jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := pg_catalog.gen_random_uuid();
  v_prefix text; v_slug text;
  v_name text; v_summary text; v_description text; v_author text; v_version text;
  v_environment text; v_license text; v_message text;
  v_games text[]; v_loaders text[]; v_tags text[]; v_install text[]; v_changelog text[];
  v_file_name text; v_file_size bigint; v_file_mime text; v_file_ext text; v_file_path text;
  v_icon_name text; v_icon_size bigint; v_icon_mime text; v_icon_ext text; v_icon_path text;
begin
  if v_uid is null then raise exception 'Sign in before uploading a mod.' using errcode = '42501'; end if;
  if pg_catalog.jsonb_typeof(p_submission) is distinct from 'object'
     or pg_catalog.octet_length(p_submission::text) > 65536 then
    raise exception 'The submission must be a JSON object smaller than 64 KiB.';
  end if;

  -- Serialize reservations and publication quotas for this authenticated user.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('claudrinth:' || v_uid::text, 0));
  if (select pg_catalog.count(*) from public.claudrinth_projects where owner_id = v_uid and status = 'draft') >= 5 then
    raise exception 'You have five unfinished uploads. Finish or cancel one before starting another.';
  end if;
  if (select pg_catalog.count(*) from public.claudrinth_projects where owner_id = v_uid and published_at > pg_catalog.now() - interval '24 hours') >= 30 then
    raise exception 'You have reached the limit of 30 published mods in 24 hours.';
  end if;

  -- Old clients omit slug. Blank or null means generate it from the name.
  if p_submission ? 'slug' and p_submission -> 'slug' <> 'null'::jsonb then
    if pg_catalog.jsonb_typeof(p_submission -> 'slug') <> 'string' then
      raise exception 'The project address must be text.' using errcode = '22023';
    end if;
    if pg_catalog.btrim(p_submission ->> 'slug') <> '' then
      v_slug := claudrinth_private.checked_slug(p_submission ->> 'slug');
    end if;
  end if;

  v_name := claudrinth_private.checked_text(p_submission, 'name', 1, 80);
  v_summary := claudrinth_private.checked_text(p_submission, 'summary', 1, 280);
  v_description := claudrinth_private.checked_text(p_submission, 'description', 1, 10000);
  v_author := claudrinth_private.checked_text(p_submission, 'author', 1, 60);
  v_version := claudrinth_private.checked_text(p_submission, 'version', 1, 40);
  v_environment := claudrinth_private.checked_text(p_submission, 'environment', 1, 80);
  v_license := claudrinth_private.checked_text(p_submission, 'license', 1, 120);
  v_message := claudrinth_private.checked_text(p_submission, 'download_message', 0, 2000, '');
  v_games := claudrinth_private.checked_array(p_submission, 'minecraft_versions', 1, 24, 32);
  v_loaders := claudrinth_private.checked_array(p_submission, 'loaders', 1, 8, 32);
  v_tags := claudrinth_private.checked_array(p_submission, 'tags', 0, 12, 32);
  v_install := claudrinth_private.checked_array(p_submission, 'install', 0, 12, 500);
  v_changelog := claudrinth_private.checked_array(p_submission, 'changelog', 0, 20, 500);
  v_file_name := claudrinth_private.checked_text(p_submission, 'file_name', 5, 180);
  v_file_size := claudrinth_private.checked_size(p_submission, 'file_size', 26214400);
  v_file_mime := pg_catalog.lower(claudrinth_private.checked_text(p_submission, 'file_mime', 1, 100));

  if v_file_name ~ '[/\\]' or v_file_name ~ '[[:cntrl:]]' or pg_catalog.strpos(v_file_name, '..') > 0 then
    raise exception 'The mod filename must be a filename without folders, control characters or ..';
  end if;
  v_file_ext := pg_catalog.lower(pg_catalog.substring(v_file_name, '\.([^.]+)$'));
  if v_file_ext is null or v_file_ext not in ('jar', 'zip') then raise exception 'Upload a .jar or .zip mod file.'; end if;
  if v_file_ext = 'jar' and v_file_mime not in ('application/java-archive', 'application/x-java-archive', 'application/zip', 'application/octet-stream') then
    raise exception 'Unsupported JAR content type.';
  elsif v_file_ext = 'zip' and v_file_mime not in ('application/zip', 'application/octet-stream') then
    raise exception 'Unsupported ZIP content type.';
  end if;

  v_prefix := v_uid::text || '/' || v_id::text || '/';
  v_file_path := v_prefix || 'mod.' || v_file_ext;
  v_icon_name := claudrinth_private.checked_text(p_submission, 'icon_name', 0, 180, '');
  if v_icon_name <> '' then
    if v_icon_name ~ '[/\\]' or v_icon_name ~ '[[:cntrl:]]' or pg_catalog.strpos(v_icon_name, '..') > 0 then
      raise exception 'The icon filename must not contain folders, control characters or ..';
    end if;
    v_icon_ext := pg_catalog.lower(pg_catalog.substring(v_icon_name, '\.([^.]+)$'));
    if v_icon_ext = 'jpeg' then v_icon_ext := 'jpg'; end if;
    if v_icon_ext is null or v_icon_ext not in ('png', 'jpg', 'webp') then raise exception 'The icon must be PNG, JPEG or WebP.'; end if;
    v_icon_size := claudrinth_private.checked_size(p_submission, 'icon_size', 2097152);
    v_icon_mime := pg_catalog.lower(claudrinth_private.checked_text(p_submission, 'icon_mime', 1, 100));
    if v_icon_mime <> (case v_icon_ext when 'png' then 'image/png' when 'jpg' then 'image/jpeg' else 'image/webp' end) then
      raise exception 'The icon content type does not match its filename.';
    end if;
    v_icon_path := v_prefix || 'icon.' || v_icon_ext;
  else
    if (p_submission ->> 'icon_size') is not null or coalesce(p_submission ->> 'icon_mime', '') <> '' then
      raise exception 'An icon filename is required when icon metadata is supplied.';
    end if;
    v_icon_name := null;
  end if;

  insert into public.claudrinth_projects (
    id, owner_id, slug, name, summary, description, author, version, minecraft_versions, loaders,
    environment, license, tags, install, changelog, download_message,
    file_name, file_size, file_mime, file_path, icon_name, icon_size, icon_mime, icon_path
  ) values (
    v_id, v_uid, v_slug, v_name, v_summary, v_description, v_author, v_version, v_games, v_loaders,
    v_environment, v_license, v_tags, v_install, v_changelog, v_message,
    v_file_name, v_file_size, v_file_mime, v_file_path, v_icon_name, v_icon_size, v_icon_mime, v_icon_path
  ) returning slug into v_slug;
  return pg_catalog.jsonb_build_object('id', v_id, 'owner_id', v_uid, 'slug', v_slug, 'file_path', v_file_path, 'icon_path', v_icon_path, 'status', 'draft');
end;
$$;

revoke all on function public.begin_claudrinth_upload(jsonb) from public, anon, authenticated;
revoke all on function public.claudrinth_slug_available(text,uuid) from public, anon, authenticated;
revoke all on function public.set_claudrinth_project_slug(uuid,text) from public, anon, authenticated;
revoke all on function public.resolve_claudrinth_project_slug(text) from public, anon, authenticated;
grant execute on function public.begin_claudrinth_upload(jsonb) to authenticated;
grant execute on function public.claudrinth_slug_available(text,uuid) to authenticated;
grant execute on function public.set_claudrinth_project_slug(uuid,text) to authenticated;
grant execute on function public.resolve_claudrinth_project_slug(text) to anon, authenticated;

-- PostgREST learns the new RPC signatures after this transaction commits.
notify pgrst, 'reload schema';
commit;
