-- STAGE waitlist: invite waves (referrals) + private claim token. Additive; safe to re-run.
-- Waves decide invite ORDER only: 0-2 friends = Wave 3, 3-4 = Wave 2, 5+ = Wave 1.
-- No money, prizes or features depend on it. Referrals are counted per distinct real inbox
-- (gmail dots and +tags collapsed) so alias farming does not move anyone up.

create extension if not exists pgcrypto;

alter table public.waitlist
  add column if not exists referral_code text,
  add column if not exists referred_by uuid references public.waitlist(id) on delete set null,
  add column if not exists referral_count int not null default 0,
  add column if not exists claim_token uuid not null default gen_random_uuid();

update public.waitlist
   set referral_code = lower(substr(encode(gen_random_bytes(6), 'hex'), 1, 8))
 where referral_code is null;

alter table public.waitlist
  alter column referral_code set default lower(substr(encode(gen_random_bytes(6), 'hex'), 1, 8));

create unique index if not exists waitlist_referral_code_uq on public.waitlist (referral_code);
create unique index if not exists waitlist_claim_token_uq on public.waitlist (claim_token);
create index if not exists waitlist_referred_by_idx on public.waitlist (referred_by);

-- One real inbox = one key: lowercase, drop +tag, collapse gmail dots, googlemail -> gmail.
create or replace function public.waitlist_email_key(p_email text)
returns text language sql immutable as $$
  select case when d in ('gmail.com','googlemail.com')
           then replace(split_part(l, '+', 1), '.', '') || '@gmail.com'
           else split_part(l, '+', 1) || '@' || d end
  from (select split_part(lower(trim(p_email)), '@', 1) as l, split_part(lower(trim(p_email)), '@', 2) as d) t;
$$;

-- Credit a referral once, only for a different real person. Service role only.
create or replace function public.waitlist_credit_referral(p_new_id uuid, p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  ref_id uuid; ref_email text; new_email text;
begin
  select id, email into ref_id, ref_email from public.waitlist where referral_code = lower(p_code);
  select email into new_email from public.waitlist where id = p_new_id;
  if ref_id is null or new_email is null or ref_id = p_new_id
     or public.waitlist_email_key(ref_email) = public.waitlist_email_key(new_email) then
    return false;
  end if;
  update public.waitlist set referred_by = ref_id where id = p_new_id and referred_by is null;
  if not found then return false; end if;
  update public.waitlist
     set referral_count = (select count(distinct public.waitlist_email_key(email))
                             from public.waitlist where referred_by = ref_id)
   where id = ref_id;
  return true;
end;
$$;
revoke all on function public.waitlist_credit_referral(uuid, text) from public, anon, authenticated;
grant execute on function public.waitlist_credit_referral(uuid, text) to service_role;

-- A person reads only their own wave, by their private referral code.
create or replace function public.waitlist_status(p_code text)
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select case when w.id is null then null else jsonb_build_object(
    'referrals', w.referral_count,
    'wave', case when w.referral_count >= 5 then 1 when w.referral_count >= 3 then 2 else 3 end,
    'next_at', case when w.referral_count >= 5 then null when w.referral_count >= 3 then 5 else 3 end
  ) end
  from (select 1) one left join public.waitlist w on w.referral_code = lower(p_code);
$$;
revoke all on function public.waitlist_status(text) from public;
grant execute on function public.waitlist_status(text) to anon, authenticated, service_role;
