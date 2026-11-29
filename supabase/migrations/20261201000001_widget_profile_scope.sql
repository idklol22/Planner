-- Widget preferences are owner-scoped like sync rows. Keep the canonical
-- profile/privacy values enforced by the database as well as by the hub.
-- This migration is idempotent: re-running it changes nothing.

-- The live database stores category.shared as integer 0/1. If an environment
-- still has the older boolean column, convert it safely before adding the
-- integer CHECK below (the audit accepts either declaration).
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'category'
      and column_name = 'shared' and data_type = 'boolean'
  ) then
    alter table public.category alter column shared drop default;
    alter table public.category alter column shared type integer
      using case when shared then 1 else 0 end;
    alter table public.category alter column shared set default 1;
  end if;
end $$;

alter table public.category add column if not exists shared integer not null default 1;

-- One 'default' widget profile per person. Existing rows predate the column
-- and belong to 'me', matching ownerProfile()'s legacy default in the hub.
alter table public.widget_profile add column if not exists profile text;
update public.widget_profile set profile = 'me' where profile is null;
alter table public.widget_profile alter column profile set default 'me';
alter table public.widget_profile alter column profile set not null;

-- The old primary key on id alone allowed only one row; replace it with the
-- composite key so each owner can store their own preferences.
do $$
declare
  old_pk text;
begin
  select conname into old_pk from pg_constraint
  where conrelid = 'public.widget_profile'::regclass and contype = 'p' limit 1;
  if old_pk is not null then
    execute format('alter table public.widget_profile drop constraint %I', old_pk);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.widget_profile'::regclass and contype = 'p'
  ) then
    alter table public.widget_profile add primary key (profile, id);
  end if;
end $$;

-- Valid owners and privacy flags only. The hub still normalises with
-- ownerProfile() and keeps its strict code-side checks.
alter table public.device drop constraint if exists device_profile_check;
alter table public.device add constraint device_profile_check
  check (profile is null or profile in ('me', 'her'));

alter table public.task drop constraint if exists task_profile_check;
alter table public.task add constraint task_profile_check
  check (profile in ('me', 'her'));

alter table public.goal drop constraint if exists goal_profile_check;
alter table public.goal add constraint goal_profile_check
  check (profile in ('me', 'her'));

alter table public.category drop constraint if exists category_profile_check;
alter table public.category add constraint category_profile_check
  check (profile in ('me', 'her'));

alter table public.widget_profile drop constraint if exists widget_profile_profile_check;
alter table public.widget_profile add constraint widget_profile_profile_check
  check (profile in ('me', 'her'));

alter table public.category drop constraint if exists category_shared_check;
alter table public.category add constraint category_shared_check
  check (shared in (0, 1));
