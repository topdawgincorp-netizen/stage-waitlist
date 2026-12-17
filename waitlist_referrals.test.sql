-- Dry run: run (migration + this) inside one transaction and ROLLBACK. Expect NOTICE 'referral self-test passed'.
do $$
declare a uuid; b uuid; c uuid; d uuid; ca text; s jsonb;
begin
  insert into public.waitlist(email, role) values ('zz.a@selftest.invalid','artist') returning id, referral_code into a, ca;
  insert into public.waitlist(email, role) values ('zz-b@selftest.invalid','dj') returning id into b;
  insert into public.waitlist(email, role) values ('zz-b+2@selftest.invalid','dj') returning id into c;
  insert into public.waitlist(email, role) values ('zza+alias@selftest.invalid','fan') returning id into d;
  assert ca ~ '^[a-f0-9]{8}$', 'code format';
  assert public.waitlist_email_key('A.B+x@Gmail.com') = 'ab@gmail.com', 'gmail key';
  assert public.waitlist_credit_referral(a, ca) = false, 'self-referral must fail';
  assert public.waitlist_credit_referral(b, ca) = true, 'b credits a';
  assert public.waitlist_credit_referral(b, ca) = false, 'second credit for same person must fail';
  assert public.waitlist_credit_referral(c, ca) = true, 'alias row links';
  s := public.waitlist_status(ca);
  assert (s->>'referrals')::int = 1, 'alias of b must not count twice';
  assert (s->>'wave')::int = 3, 'wave 3 at 1 referral';
  assert public.waitlist_credit_referral(d, 'nope0000') = false, 'unknown code must fail';
  assert public.waitlist_status('nope0000') is null, 'unknown code is null';
  assert (select claim_token from public.waitlist where id = a) is not null, 'claim token exists';
  raise notice 'referral self-test passed';
end $$;
