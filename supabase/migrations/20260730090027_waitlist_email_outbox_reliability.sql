create extension if not exists pgcrypto;
create extension if not exists pg_net;
create extension if not exists pg_cron;

alter table public.waitlist_email_config
  add column if not exists release_timezone text not null default 'America/New_York',
  add column if not exists reminder_send_hour_local smallint not null default 10;

alter table public.waitlist_email_config
  drop constraint if exists waitlist_email_config_send_hour_range;

alter table public.waitlist_email_config
  add constraint waitlist_email_config_send_hour_range
  check (reminder_send_hour_local between 0 and 23);

create table if not exists public.waitlist_email_deliveries (
  id uuid primary key default gen_random_uuid(),
  waitlist_id uuid not null references public.waitlist(id) on delete cascade,
  recipient_email text not null,
  kind text not null check (kind in ('welcome', 'mid_reminder', 'launch_eve')),
  due_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending', 'leased', 'sent', 'failed', 'skipped', 'cancelled')),
  attempts int not null default 0 check (attempts >= 0),
  last_error text,
  lease_token uuid,
  leased_until timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (waitlist_id, kind)
);

create index if not exists waitlist_email_deliveries_due_idx
  on public.waitlist_email_deliveries (status, due_at)
  where status in ('pending', 'failed');

create index if not exists waitlist_email_deliveries_lease_idx
  on public.waitlist_email_deliveries (status, leased_until)
  where status = 'leased';

create index if not exists waitlist_email_deliveries_recipient_idx
  on public.waitlist_email_deliveries (recipient_email, kind);

create or replace function public.tg_set_updated_at_waitlist_email_deliveries()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_waitlist_email_deliveries_updated_at on public.waitlist_email_deliveries;
create trigger trg_waitlist_email_deliveries_updated_at
before update on public.waitlist_email_deliveries
for each row execute function public.tg_set_updated_at_waitlist_email_deliveries();

alter table public.waitlist_email_deliveries enable row level security;
revoke all on table public.waitlist_email_deliveries from anon, authenticated;

create or replace function public.sync_waitlist_email_deliveries(p_waitlist_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.waitlist%rowtype;
  c public.waitlist_email_config%rowtype;
  midpoint_due_at timestamptz;
  launch_eve_due_at timestamptz;
  latest_midpoint_due_at timestamptz;
  final_mid_due_at timestamptz;
begin
  select * into w from public.waitlist where id = p_waitlist_id;
  if not found then
    return;
  end if;

  select * into c from public.waitlist_email_config where id = 1;
  if not found then
    return;
  end if;

  midpoint_due_at := w.created_at + ((c.release_at - w.created_at) / 2);
  latest_midpoint_due_at := c.release_at - interval '72 hours';
  final_mid_due_at := case
    when midpoint_due_at >= latest_midpoint_due_at then null
    when midpoint_due_at < (w.created_at + interval '24 hours') then (w.created_at + interval '24 hours')
    else midpoint_due_at
  end;
  launch_eve_due_at := (
    (date_trunc('day', c.release_at at time zone c.release_timezone) - interval '1 day')
    + make_interval(hours => c.reminder_send_hour_local)
  ) at time zone c.release_timezone;

  insert into public.waitlist_email_deliveries (waitlist_id, recipient_email, kind, due_at, status, sent_at, attempts)
  values (
    w.id,
    w.email,
    'welcome',
    w.created_at,
    case when w.welcome_sent_at is not null then 'sent' else 'pending' end,
    w.welcome_sent_at,
    0
  )
  on conflict (waitlist_id, kind) do update
  set
    recipient_email = excluded.recipient_email,
    due_at = excluded.due_at,
    status = case
      when public.waitlist_email_deliveries.status = 'sent' then 'sent'
      else excluded.status
    end,
    sent_at = coalesce(public.waitlist_email_deliveries.sent_at, excluded.sent_at),
    last_error = case
      when excluded.status = 'sent' then null
      else public.waitlist_email_deliveries.last_error
    end;

  insert into public.waitlist_email_deliveries (waitlist_id, recipient_email, kind, due_at, status, sent_at, attempts)
  values (
    w.id,
    w.email,
    'mid_reminder',
    final_mid_due_at,
    case
      when w.mid_reminder_sent_at is not null then 'sent'
      when final_mid_due_at is null then 'skipped'
      else 'pending'
    end,
    w.mid_reminder_sent_at,
    0
  )
  on conflict (waitlist_id, kind) do update
  set
    recipient_email = excluded.recipient_email,
    due_at = excluded.due_at,
    status = case
      when public.waitlist_email_deliveries.status = 'sent' then 'sent'
      else excluded.status
    end,
    sent_at = coalesce(public.waitlist_email_deliveries.sent_at, excluded.sent_at),
    last_error = case
      when excluded.status in ('sent', 'skipped') then null
      else public.waitlist_email_deliveries.last_error
    end;

  insert into public.waitlist_email_deliveries (waitlist_id, recipient_email, kind, due_at, status, sent_at, attempts)
  values (
    w.id,
    w.email,
    'launch_eve',
    launch_eve_due_at,
    case when w.launch_eve_sent_at is not null then 'sent' else 'pending' end,
    w.launch_eve_sent_at,
    0
  )
  on conflict (waitlist_id, kind) do update
  set
    recipient_email = excluded.recipient_email,
    due_at = excluded.due_at,
    status = case
      when public.waitlist_email_deliveries.status = 'sent' then 'sent'
      else excluded.status
    end,
    sent_at = coalesce(public.waitlist_email_deliveries.sent_at, excluded.sent_at),
    last_error = case
      when excluded.status = 'sent' then null
      else public.waitlist_email_deliveries.last_error
    end;
end;
$$;

revoke all on function public.sync_waitlist_email_deliveries(uuid) from anon, authenticated;

with cfg as (
  select
    release_at,
    release_timezone,
    reminder_send_hour_local
  from public.waitlist_email_config
  where id = 1
),
norm as (
  select
    w.id as waitlist_id,
    w.email,
    w.created_at,
    w.welcome_sent_at,
    w.mid_reminder_sent_at,
    w.launch_eve_sent_at,
    c.release_at,
    c.release_timezone,
    c.reminder_send_hour_local,
    (w.created_at + ((c.release_at - w.created_at) / 2)) as midpoint_due_at,
    (
      (
        date_trunc('day', c.release_at at time zone c.release_timezone) - interval '1 day'
      ) + make_interval(hours => c.reminder_send_hour_local)
    ) at time zone c.release_timezone as launch_eve_due_at,
    (c.release_at - interval '72 hours') as latest_midpoint_due_at
  from public.waitlist w
  cross join cfg c
)
insert into public.waitlist_email_deliveries (
  waitlist_id, recipient_email, kind, due_at, status, attempts, sent_at, leased_until, lease_token, last_error
)
select
  n.waitlist_id,
  n.email,
  x.kind,
  x.due_at,
  x.status,
  0,
  x.sent_at,
  null,
  null,
  null
from norm n
cross join lateral (
  values
    (
      'welcome'::text,
      n.created_at,
      case
        when n.welcome_sent_at is not null then 'sent'
        else 'pending'
      end::text,
      n.welcome_sent_at
    ),
    (
      'mid_reminder'::text,
      case
        when n.midpoint_due_at >= n.latest_midpoint_due_at then null
        when n.midpoint_due_at < (n.created_at + interval '24 hours') then (n.created_at + interval '24 hours')
        else n.midpoint_due_at
      end,
      case
        when n.mid_reminder_sent_at is not null then 'sent'
        when n.midpoint_due_at >= n.latest_midpoint_due_at then 'skipped'
        else 'pending'
      end::text,
      n.mid_reminder_sent_at
    ),
    (
      'launch_eve'::text,
      n.launch_eve_due_at,
      case
        when n.launch_eve_sent_at is not null then 'sent'
        else 'pending'
      end::text,
      n.launch_eve_sent_at
    )
) as x(kind, due_at, status, sent_at)
on conflict (waitlist_id, kind) do update
set
  recipient_email = excluded.recipient_email,
  due_at = excluded.due_at,
  status = case
    when public.waitlist_email_deliveries.status = 'sent' then 'sent'
    else excluded.status
  end,
  sent_at = case
    when public.waitlist_email_deliveries.sent_at is not null
      then public.waitlist_email_deliveries.sent_at
    else excluded.sent_at
  end,
  last_error = null,
  lease_token = null,
  leased_until = null;

do $$
declare
  rec record;
begin
  for rec in select id from public.waitlist loop
    perform public.sync_waitlist_email_deliveries(rec.id);
  end loop;
end $$;

create or replace function public.claim_waitlist_email_deliveries(
  p_limit int default 20,
  p_lease_seconds int default 180
)
returns table (
  id uuid,
  waitlist_id uuid,
  recipient_email text,
  kind text,
  due_at timestamptz,
  attempts int,
  lease_token uuid,
  artist_name text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  with claimable as (
    select d.id
    from public.waitlist_email_deliveries d
    where d.status in ('pending', 'failed')
      and d.due_at is not null
      and d.due_at <= now()
      and (d.leased_until is null or d.leased_until <= now())
      and d.attempts < 12
      and not exists (
        select 1
        from public.waitlist_email_deliveries sent_today
        where sent_today.recipient_email = d.recipient_email
          and sent_today.sent_at >= date_trunc('day', now())
          and sent_today.sent_at < date_trunc('day', now()) + interval '1 day'
      )
    order by d.due_at asc
    limit greatest(1, p_limit)
    for update skip locked
  ),
  claimed as (
    update public.waitlist_email_deliveries d
    set
      status = 'leased',
      attempts = d.attempts + 1,
      lease_token = gen_random_uuid(),
      leased_until = now() + make_interval(secs => greatest(60, p_lease_seconds)),
      updated_at = now()
    where d.id in (select claimable.id from claimable)
    returning d.id, d.waitlist_id, d.recipient_email, d.kind, d.due_at, d.attempts, d.lease_token
  )
  select
    c.id,
    c.waitlist_id,
    c.recipient_email,
    c.kind,
    c.due_at,
    c.attempts,
    c.lease_token,
    w.artist_name
  from claimed c
  join public.waitlist w on w.id = c.waitlist_id
  order by c.due_at asc;
end;
$$;

revoke all on function public.claim_waitlist_email_deliveries(int, int) from anon, authenticated;

create or replace function public.complete_waitlist_email_delivery(
  p_delivery_id uuid,
  p_lease_token uuid,
  p_success boolean,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_rows int;
  retry_minutes int;
begin
  retry_minutes := least(180, 5 * greatest(1, (
    select attempts from public.waitlist_email_deliveries where id = p_delivery_id
  )));

  update public.waitlist_email_deliveries d
  set
    status = case when p_success then 'sent' else 'failed' end,
    sent_at = case when p_success then now() else d.sent_at end,
    due_at = case when p_success then d.due_at else now() + make_interval(mins => retry_minutes) end,
    last_error = case when p_success then null else left(coalesce(p_error, 'smtp_failed'), 280) end,
    lease_token = null,
    leased_until = null,
    updated_at = now()
  where d.id = p_delivery_id
    and d.status = 'leased'
    and d.lease_token = p_lease_token;

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;

revoke all on function public.complete_waitlist_email_delivery(uuid, uuid, boolean, text) from anon, authenticated;

-- Database-native scheduling for reminder automation.
select cron.schedule(
  'waitlist-email-reminders',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
      || '/functions/v1/waitlist-email-cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'waitlist_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
  $$
);
