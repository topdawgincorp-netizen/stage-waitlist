-- Harden waitlist RPC grants, display-state RLS, and cron HTTP timeout.

-- ---------------------------------------------------------------------------
-- Mail / unsubscribe RPCs: revoke PUBLIC, grant service_role only
-- ---------------------------------------------------------------------------
revoke all on function public.sync_waitlist_email_deliveries(uuid)
  from public, anon, authenticated;
grant execute on function public.sync_waitlist_email_deliveries(uuid)
  to service_role;

revoke all on function public.claim_waitlist_email_deliveries(int, int)
  from public, anon, authenticated;
grant execute on function public.claim_waitlist_email_deliveries(int, int)
  to service_role;

revoke all on function public.complete_waitlist_email_delivery(uuid, uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function public.complete_waitlist_email_delivery(uuid, uuid, boolean, text)
  to service_role;

revoke all on function public.unsubscribe_waitlist_by_token(uuid)
  from public, anon, authenticated;
grant execute on function public.unsubscribe_waitlist_by_token(uuid)
  to service_role;

-- Defense in depth on waitlist table (RLS already deny-by-default with no policies)
revoke all on table public.waitlist from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Display counter state: RLS + revoke if table exists
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.waitlist_display_state') is not null then
    execute 'alter table public.waitlist_display_state enable row level security';
    execute 'revoke all on table public.waitlist_display_state from anon, authenticated';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Cron: raise pg_net timeout to 180s to match worker runtime
-- ---------------------------------------------------------------------------
do $$
begin
  perform cron.unschedule('waitlist-email-reminders');
exception
  when others then
    null;
end $$;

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
    timeout_milliseconds := 180000
  );
  $$
);
