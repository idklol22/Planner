-- Command queue rows belong to one device profile. A her token must not be
-- able to claim, read or complete a me harness.note (or vice versa).
-- This migration is idempotent: re-running it changes nothing.

alter table public.command add column if not exists profile text;
-- Commands predate profiles; like every other legacy owner, they belong to me.
update public.command set profile = 'me' where profile is null;
alter table public.command alter column profile set default 'me';
alter table public.command alter column profile set not null;

alter table public.command drop constraint if exists command_profile_check;
alter table public.command add constraint command_profile_check
  check (profile in ('me', 'her'));

create index if not exists command_profile_status_created_idx
  on public.command (profile, status, created_at);

-- Owned replacement for the original claim RPC. Keep the old two-argument
-- function as a me-only alias so legacy callers cannot claim her commands.
create or replace function claim_command_profile(
  p_device text,
  p_profile text,
  p_lease_seconds int
)
returns command
language plpgsql
as $$
declare
  v_now text := to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_lease_until text := to_char(
    (now() + make_interval(secs => p_lease_seconds)) AT TIME ZONE 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
  );
  v_command command;
begin
  if p_profile is null or p_profile not in ('me', 'her') then
    return null;
  end if;

  select * into v_command
  from command
  where profile = p_profile
    and (
      status = 'queued'
      or (status = 'claimed' and lease_until is not null and lease_until <= v_now)
    )
  order by created_at asc, id asc
  for update skip locked
  limit 1;

  if not found then
    return null;
  end if;

  update command
  set status = 'claimed',
      claimed_by = p_device,
      lease_until = v_lease_until,
      updated_at = v_now
  where id = v_command.id
    and profile = p_profile
  returning * into v_command;

  return v_command;
end;
$$;

create or replace function claim_command(p_device text, p_lease_seconds int)
returns command
language plpgsql
as $$
begin
  return claim_command_profile(p_device, 'me', p_lease_seconds);
end;
$$;
