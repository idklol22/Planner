-- Two-person read-only sharing: tasks/goals/categories carry an owner profile,
-- and notes can be addressed to the other profile without editing their data.
alter table public.device add column if not exists profile text;

alter table public.task add column if not exists profile text not null default 'me';
alter table public.goal add column if not exists profile text not null default 'me';
alter table public.category add column if not exists profile text not null default 'me';
-- All categories are shared by default; a private category (0) hides its tasks
-- from the other person. Integer matches the hub's existing 0/1 boolean columns.
alter table public.category add column if not exists shared integer not null default 1;

create table if not exists public.shared_note (
  id text primary key,
  author text not null,
  target text not null,
  text text not null,
  created_at text not null,
  updated_at text not null,
  deleted_at text
);

create index if not exists shared_note_target_idx on public.shared_note (target, updated_at);

-- Notes are written by the service role in the hub Edge Function only.
alter table public.shared_note enable row level security;
