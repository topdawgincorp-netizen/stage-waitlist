-- Unsubscribe + suppression for waitlist marketing emails.

alter table public.waitlist
  add column if not exists unsubscribed_at timestamptz,
  add column if not exists unsubscribe_token uuid;

update public.waitlist
set unsubscribe_token = gen_random_uuid()
where unsubscribe_token is null;

alter table public.waitlist
  alter column unsubscribe_token set default gen_random_uuid();

alter table public.waitlist
  alter column unsubscribe_token set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'waitlist_unsubscribe_token_key'
  ) then
    alter table public.waitlist
      add constraint waitlist_unsubscribe_token_key unique (unsubscribe_token);
  end if;
end $$;

create index if not exists waitlist_unsubscribed_at_idx
  on public.waitlist (unsubscribed_at)
  where unsubscribed_at is not null;

create or replace function public.unsubscribe_waitlist_by_token(p_token uuid)
returns table (
  ok boolean,
  email text,
  already_unsubscribed boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.waitlist%rowtype;
begin
  if p_token is null then
    return query select false, null::text, false;
    return;
  end if;

  select * into w from public.waitlist where unsubscribe_token = p_token;
  if not found then
    return query select false, null::text, false;
    return;
  end if;

  if w.unsubscribed_at is null then
    update public.waitlist
    set unsubscribed_at = now()
    where id = w.id;

    update public.waitlist_email_deliveries d
    set
      status = 'cancelled',
      lease_token = null,
      leased_until = null,
      last_error = 'unsubscribed',
      updated_at = now()
    where d.waitlist_id = w.id
      and d.status in ('pending', 'failed', 'leased');
  end if;

  return query
  select
    true,
    w.email,
    (w.unsubscribed_at is not null);
end;
$$;

revoke all on function public.unsubscribe_waitlist_by_token(uuid) from anon, authenticated;
grant execute on function public.unsubscribe_waitlist_by_token(uuid) to service_role;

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

  if w.unsubscribed_at is not null then
    update public.waitlist_email_deliveries d
    set
      status = 'cancelled',
      lease_token = null,
      leased_until = null,
      last_error = 'unsubscribed',
      updated_at = now()
    where d.waitlist_id = w.id
      and d.status in ('pending', 'failed', 'leased');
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

drop function if exists public.claim_waitlist_email_deliveries(int, int);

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
  artist_name text,
  unsubscribe_token uuid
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
    join public.waitlist w on w.id = d.waitlist_id
    where d.status in ('pending', 'failed')
      and d.due_at is not null
      and d.due_at <= now()
      and (d.leased_until is null or d.leased_until <= now())
      and d.attempts < 12
      and w.unsubscribed_at is null
      and not exists (
        select 1
        from public.waitlist_email_deliveries sent_today
        where sent_today.recipient_email = d.recipient_email
          and sent_today.sent_at >= date_trunc('day', now())
          and sent_today.sent_at < date_trunc('day', now()) + interval '1 day'
      )
    order by d.due_at asc
    limit greatest(1, p_limit)
    for update of d skip locked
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
    w.artist_name,
    w.unsubscribe_token
  from claimed c
  join public.waitlist w on w.id = c.waitlist_id
  order by c.due_at asc;
end;
$$;

revoke all on function public.claim_waitlist_email_deliveries(int, int) from anon, authenticated;
