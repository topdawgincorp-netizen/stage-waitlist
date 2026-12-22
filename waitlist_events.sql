-- First-party funnel analytics for the waitlist page (additive; safe to re-run).
-- Stores no email, no IP and no cookie: a random id per visit, the traffic source and the step reached.
-- Written only by the edge function `waitlist-event` (service role). Read it in the SQL editor:
--   select * from public.waitlist_funnel_daily limit 14;

create table if not exists public.waitlist_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  sid text not null check (char_length(sid) between 4 and 16),
  src text check (char_length(src) <= 40),
  event text not null check (event in (
    'page_view','film_play','film_sound','film_progress','view','demo_open',
    'play_tap','role_tap','email_submit','signup_ok','signup_error','share')),
  meta jsonb check (meta is null or pg_column_size(meta) < 600)
);

-- RLS on with no policies: the anon and signed-in roles can neither read nor write.
alter table public.waitlist_events enable row level security;
create index if not exists waitlist_events_created_idx on public.waitlist_events (created_at);
create index if not exists waitlist_events_event_idx on public.waitlist_events (event, created_at);

create or replace view public.waitlist_funnel_daily with (security_invoker = true) as
select
  (created_at at time zone 'utc')::date as day,
  count(distinct sid) filter (where event = 'page_view') as visitors,
  count(distinct sid) filter (where event = 'film_play') as watched_film,
  count(distinct sid) filter (where event = 'film_progress' and meta->>'q' = '100') as finished_film,
  count(distinct sid) filter (where event in ('play_tap', 'demo_open')) as tried_a_demo,
  count(distinct sid) filter (where event = 'email_submit') as typed_email,
  count(distinct sid) filter (where event = 'signup_ok') as signed_up,
  round(100.0 * count(distinct sid) filter (where event = 'signup_ok')
        / nullif(count(distinct sid) filter (where event = 'page_view'), 0), 1) as conversion_pct
from public.waitlist_events
where src is distinct from 'selftest'
group by 1
order by 1 desc;

create or replace view public.waitlist_sources_30d with (security_invoker = true) as
select coalesce(src, 'direct') as source,
  count(distinct sid) filter (where event = 'page_view') as visitors,
  count(distinct sid) filter (where event = 'signup_ok') as signed_up
from public.waitlist_events
where created_at > now() - interval '30 days' and src is distinct from 'selftest'
group by 1
order by 2 desc;

-- Past sign-ups (recorded before analytics existed): counts only, no emails.
create or replace view public.waitlist_signups_daily with (security_invoker = true) as
select (created_at at time zone 'utc')::date as day, count(*) as signups,
  count(*) filter (where role = 'artist') as artists,
  count(*) filter (where role = 'producer') as producers,
  count(*) filter (where role = 'fan') as fans,
  count(*) filter (where referred_by is not null) as came_from_invite
from public.waitlist group by 1 order by 1 desc;

create or replace view public.waitlist_signups_by with (security_invoker = true) as
select 'role' as dimension, coalesce(role, 'unknown') as value, count(*) as signups from public.waitlist group by 2
union all select 'source', coalesce(referral_source, 'direct'), count(*) from public.waitlist group by 2
union all select 'heard_from', coalesce(heard_from, 'not said'), count(*) from public.waitlist group by 2
order by 1, 3 desc;

revoke all on public.waitlist_events, public.waitlist_funnel_daily, public.waitlist_sources_30d,
  public.waitlist_signups_daily, public.waitlist_signups_by from anon, authenticated;
