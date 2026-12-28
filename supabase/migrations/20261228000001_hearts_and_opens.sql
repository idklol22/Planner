-- Shared reactions never modify a task or its sync timestamp.
create table public.task_heart (
  task_id text primary key references public.task(id) on delete cascade,
  profile text not null check (profile in ('me','her')),
  author text not null check (author in ('me','her') and author <> profile),
  created_at timestamptz not null default now()
);
alter table public.task_heart enable row level security;
revoke all on public.task_heart from public, anon, authenticated;
grant select, insert, delete on public.task_heart to service_role;

-- Use the same visibility rules as the hub's shared snapshot. Lock the task
-- so a racing reopen cannot leave a stale reaction on the next completion.
create function public.set_task_heart(p_task text, p_author text, p_active boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare owner_id text;
begin
  select t.profile into owner_id from public.task t
  where t.id = p_task and t.done = 1 and t.profile <> p_author
    and t.archived_at is null and t.deleted_at is null
    and (
      exists (select 1 from public.category c where c.id = t.category_id
          and c.profile = t.profile and c.shared = 1 and c.archived = 0 and c.deleted_at is null)
      or (t.category_id is null and not exists (
        select 1 from public.category c where c.profile = t.profile
          and c.shared = 0 and c.archived = 0 and c.deleted_at is null
      ))
    ) for update;
  if not found then return false; end if;
  if p_active then
    insert into public.task_heart(task_id,profile,author) values(p_task,owner_id,p_author)
    on conflict(task_id) do nothing;
  else
    delete from public.task_heart where task_id = p_task and author = p_author;
  end if;
  return true;
end;
$$;
revoke execute on function public.set_task_heart(text,text,boolean) from public, anon, authenticated;
grant execute on function public.set_task_heart(text,text,boolean) to service_role;

create function public.clear_task_heart() returns trigger language plpgsql
security invoker set search_path = '' as $$
begin
  delete from public.task_heart where task_id = old.id;
  return new;
end;
$$;
revoke execute on function public.clear_task_heart() from public, anon, authenticated;
create trigger clear_task_heart after update on public.task
for each row when (old.done = 1 and (new.done = 0 or new.deleted_at is not null
  or new.completed_at is distinct from old.completed_at))
execute function public.clear_task_heart();

-- Connected foreground sessions. No location, device identifiers or task content.
create table public.app_open (
  id uuid primary key,
  profile text not null check (profile in ('me','her')),
  platform text not null check (platform in ('android','ios','web')),
  opened_at timestamptz not null default now()
);
create index app_open_recent on public.app_open(profile, opened_at desc);
alter table public.app_open enable row level security;
revoke all on public.app_open from public, anon, authenticated;
grant select, insert on public.app_open to service_role;
