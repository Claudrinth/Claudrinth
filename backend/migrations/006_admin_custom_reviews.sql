-- Claudrinth v5.3: labelled reviews created by an administrator.
-- Run after 005_creator_reviews_moderation.sql. Existing reviews and counts are preserved.
begin;

-- Account reviews retain their identity and one-review-per-account constraint.
-- NULL reviewer IDs are reserved for explicitly labelled admin-created entries.
alter table public.claudrinth_reviews
  add column if not exists review_source text not null default 'account';
alter table public.claudrinth_reviews alter column reviewer_id drop not null;
alter table public.claudrinth_reviews drop constraint if exists claudrinth_review_source_identity;
alter table public.claudrinth_reviews add constraint claudrinth_review_source_identity check (
  (review_source = 'account' and reviewer_id is not null)
  or (review_source = 'admin' and reviewer_id is null and moderator_review = true)
);

-- Keep the existing table read policy and prevent all direct browser writes.
revoke insert, update, delete, truncate, references, trigger
  on public.claudrinth_reviews from public, anon, authenticated;

create or replace function public.admin_save_claudrinth_review(
  p_project_id uuid,
  p_display_name text,
  p_rating integer,
  p_body text,
  p_review_id uuid default null,
  p_note text default ''
) returns public.claudrinth_reviews
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.claudrinth_reviews;
  v_previous jsonb;
  v_name text := pg_catalog.btrim(coalesce(p_display_name, ''));
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
  v_note text := pg_catalog.btrim(coalesce(p_note, ''));
  v_action text;
begin
  if not public.is_claudrinth_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  if pg_catalog.char_length(v_name) not between 1 and 60 then
    raise exception 'Enter a display name of 1–60 characters.' using errcode = '22023';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'Choose a rating from 1 to 5.' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_body) not between 15 and 2000 then
    raise exception 'Write a review of 15–2000 characters.' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_note) > 500 then
    raise exception 'Keep the moderation note within 500 characters.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.claudrinth_projects
    where id = p_project_id and status in ('published', 'hidden')
  ) then
    raise exception 'Project unavailable.' using errcode = '22023';
  end if;

  if p_review_id is null then
    insert into public.claudrinth_reviews(
      project_id, reviewer_id, moderator_review, review_source,
      display_name, rating, body, status
    ) values (
      p_project_id, null, true, 'admin', v_name, p_rating, v_body, 'published'
    ) returning * into v_row;
    v_action := 'create_custom_review';
  else
    select * into v_row from public.claudrinth_reviews
    where id = p_review_id and project_id = p_project_id and review_source = 'admin'
    for update;
    if not found then
      raise exception 'Admin-created review not found for this project.' using errcode = '22023';
    end if;
    v_previous := pg_catalog.jsonb_build_object(
      'display_name', v_row.display_name, 'rating', v_row.rating, 'body', v_row.body
    );
    -- Editing a hidden entry does not publish it. Use the existing restore action.
    update public.claudrinth_reviews
    set display_name = v_name, rating = p_rating, body = v_body, updated_at = now()
    where id = v_row.id
    returning * into v_row;
    v_action := 'update_custom_review';
  end if;

  insert into claudrinth_private.moderation_log(admin_id, project_id, review_id, action, details)
  values (
    auth.uid(), p_project_id, v_row.id, v_action,
    pg_catalog.jsonb_build_object(
      'note', v_note, 'display_name', v_name, 'rating', p_rating, 'body', v_body,
      'review_source', 'admin', 'previous', v_previous
    )
  );
  return v_row;
end;
$$;
revoke all on function public.admin_save_claudrinth_review(uuid,text,integer,text,uuid,text)
  from public, anon, authenticated;
grant execute on function public.admin_save_claudrinth_review(uuid,text,integer,text,uuid,text)
  to authenticated;

-- Admin-created entries are visible and counted, with a separate source count.
-- The community average remains based on reviews tied to signed-in accounts.
create or replace function public.get_claudrinth_project_stats(p_project_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
select case when exists (
  select 1 from public.claudrinth_projects p where p.id = p_project_id and p.status = 'published'
) then pg_catalog.jsonb_build_object(
  'downloads', greatest(0,
    (select count(*) from claudrinth_private.download_events where project_id = p_project_id)::integer
    + (select download_adjustment from public.claudrinth_projects where id = p_project_id)),
  'download_adjustment', (select download_adjustment from public.claudrinth_projects where id = p_project_id),
  'review_count', (select count(*) from public.claudrinth_reviews where project_id = p_project_id and status = 'published'),
  'community_review_count', (select count(*) from public.claudrinth_reviews where project_id = p_project_id and status = 'published' and review_source = 'account'),
  'admin_review_count', (select count(*) from public.claudrinth_reviews where project_id = p_project_id and status = 'published' and review_source = 'admin'),
  'average_rating', (select round(avg(rating)::numeric,1) from public.claudrinth_reviews where project_id = p_project_id and status = 'published' and review_source = 'account')
) else null end;
$$;
revoke all on function public.get_claudrinth_project_stats(uuid) from public;
grant execute on function public.get_claudrinth_project_stats(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
