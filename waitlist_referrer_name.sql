-- Lets an invited visitor see WHO invited them (first word of the display name the sharer typed, max 24 chars).
-- Returns null when unknown or no name given. Takes a code, returns only that one name.
create or replace function public.waitlist_referrer_name(p_code text)
returns text
language sql
security definer
set search_path = public
stable
as $$
  select nullif(left(split_part(btrim(artist_name), ' ', 1), 24), '')
    from public.waitlist where referral_code = lower(p_code);
$$;
revoke all on function public.waitlist_referrer_name(text) from public;
grant execute on function public.waitlist_referrer_name(text) to anon, authenticated, service_role;
