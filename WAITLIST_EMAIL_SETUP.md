# Waitlist automated emails (free Gmail SMTP — no Resend, no paid domain)

Three automated emails:

| Email | When |
|-------|------|
| **Welcome** | Right after signup (inline SMTP; cron recovers if SMTP fails) |
| **Mid reminder** | Halfway between signup and release (with safety spacing) |
| **Launch eve** | Day before release at 10:00 AM Eastern |

Powered by **Supabase Edge Functions** + **Supabase Cron** + **Gmail SMTP** (free).

---

## Why Gmail (not Resend)

Without a domain you own, Resend can only email *your* inbox.
Gmail SMTP can email **any waitlist signup** for free using an App Password.

Limits (free Gmail): roughly **~100–500 emails/day**. Fine for an early waitlist.

---

## One-time Gmail setup (you do this once)

1. Use a Gmail you control (personal or a dedicated `stage.waitlist@gmail.com`).
2. Turn on **2-Step Verification**:
   https://myaccount.google.com/signinoptions/two-step-verification
3. Create an **App Password**:
   https://myaccount.google.com/apppasswords
   - App: Mail
   - Device: Other → `STAGE waitlist`
   - Copy the 16-character password (spaces don’t matter)

---

## Supabase secrets

In waitlist project → **Edge Functions → Secrets**, set:

| Secret | Value |
|--------|--------|
| `SMTP_USER` | `yourname@gmail.com` |
| `SMTP_PASS` | the 16-char App Password |
| `SMTP_HOST` | `smtp.gmail.com` (optional, default) |
| `SMTP_PORT` | `465` (optional, default) |
| `SMTP_FROM_NAME` | `STAGE` (ASCII only — avoid macron in From/Subject) |
| `SMTP_FROM_EMAIL` | same as `SMTP_USER` (optional) |
| `WAITLIST_RELEASE_AT` | e.g. `2026-09-18T19:00:00-04:00` |
| `WAITLIST_RELEASE_TIMEZONE` | `America/New_York` |
| `WAITLIST_REMINDER_HOUR_LOCAL` | `10` |
| `WAITLIST_SITE_URL` | your waitlist page URL |
| `WAITLIST_FOUNDER_NOTE` | optional founder message |
| `WAITLIST_FOUNDER_MID_QUOTE` | optional midpoint founder quote |
| `WAITLIST_FOUNDER_EVE_QUOTE` | optional launch-eve founder quote |
| `WAITLIST_CRON_SECRET` | long random string used by schedulers |
| `WAITLIST_EMAIL_BANNER_URL` | optional override for the email banner |
| `WAITLIST_EMAIL_GIFT_IMAGE_URL` | optional override for welcome gift image |
| `WAITLIST_UNSUBSCRIBE_URL` | optional override for unsubscribe endpoint |

The obsolete `RESEND_*` secrets have been removed.

CLI example:

```bash
supabase secrets set SMTP_USER="yourname@gmail.com" SMTP_PASS="xxxx xxxx xxxx xxxx" SMTP_FROM_NAME="STAGE" --project-ref ktpyltvdxhnfquorrdsi
```

---

## Deploy

```bash
cd stage-waitlist
supabase functions deploy waitlist-signup --project-ref ktpyltvdxhnfquorrdsi
supabase functions deploy waitlist-email-cron --project-ref ktpyltvdxhnfquorrdsi --no-verify-jwt
supabase functions deploy waitlist-unsubscribe --project-ref ktpyltvdxhnfquorrdsi --no-verify-jwt
supabase db query --linked --file supabase/migrations/20260730090027_waitlist_email_outbox_reliability.sql
supabase db query --linked --file supabase/migrations/20260730120000_waitlist_unsubscribe.sql
supabase db query --linked --file supabase/migrations/20260731130000_waitlist_harden_grants.sql
```

Rebuild the matching gift-pass asset (optional):

```bash
python scripts/build-email-logo.py
supabase storage cp --experimental --linked assets/stage-gift-pass-v2.png ss:///brand/stage-gift-pass-v2.png
supabase storage cp --experimental --linked assets/stage-email-banner-v1.jpg ss:///brand/stage-email-banner-v1.jpg
```

Mail RPCs (`sync` / `claim` / `complete` / `unsubscribe`) are revoked from `PUBLIC`, `anon`,
and `authenticated`, and granted only to `service_role`.

---

## Scheduler setup (Supabase Cron + Vault)

The live reminder scheduler runs every 15 minutes from Postgres Cron and calls
`waitlist-email-cron` through `pg_net` (180s timeout to match worker pacing).

Required Vault secrets:

- `project_url` -> `https://ktpyltvdxhnfquorrdsi.supabase.co`
- `waitlist_cron_secret` -> same value as `WAITLIST_CRON_SECRET`

Manual fallback remains available via GitHub Action `waitlist-email-cron.yml`
(`workflow_dispatch` only, no automatic schedule).

---

## Unsubscribe + deliverability

Every waitlist row has a unique `unsubscribe_token`. Reminder claims skip anyone
with `unsubscribed_at` set, and sync cancels their pending outbox rows.

- Endpoint: `https://ktpyltvdxhnfquorrdsi.supabase.co/functions/v1/waitlist-unsubscribe?token=...`
- `GET` → branded confirmation page
- `POST` → RFC 8058 one-click unsubscribe (`List-Unsubscribe-Post`)
- Every email includes `List-Unsubscribe`, `List-Unsubscribe-Post`, `Reply-To`, and a visible footer link

### Why mail still lands in spam (and what helps)

Personal Gmail SMTP sending identical HTML to many recipients will always carry
elevated spam risk. Mitigations already in place:

1. Nodemailer Base64 transfer encoding so quoted-printable `=20` cannot appear
2. Explicit `Message-ID` anchored to the sending domain (the Edge runtime hostname is not a
   real mail domain, and repeated/foreign IDs get scored down or silently suppressed)
3. ASCII subjects / From display name
4. One-click unsubscribe headers + footer
5. Shared branded banner + consistent shell
6. 1.5s send pacing

Durable next step when you own a domain: move to Resend (or similar) with SPF,
DKIM, and DMARC. Until then, ask early recipients to mark **Not spam** and move
the message to **Primary** — that trains Gmail per recipient.

---

## Test

Submit the waitlist form with a real email you can open, or:

```bash
curl -X POST "https://ktpyltvdxhnfquorrdsi.supabase.co/functions/v1/waitlist-signup" \
  -H "apikey: <ANON_KEY>" \
  -H "Authorization: Bearer <ANON_KEY>" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"you@example.com\",\"role\":\"artist\"}"
```

Expect: `{ "ok": true, "email_sent": true }` and a welcome email in the inbox (check spam once).

Signup stamps `welcome_sent_at` before scheduling the outbox, so cron cannot claim a
due-now welcome while the inline send is in flight.

In Gmail → open message → **Show original** and confirm:

- no visible `=20` / `=3D20` in the body
- ASCII subject (`STAGE`, not macron)
- `List-Unsubscribe` + `List-Unsubscribe-Post` present
- centered banner URL ends with `stage-email-banner-v1.jpg`
- `Message-ID` ends with `@gmail.com` (never the runtime hostname)

If a message is missing from the inbox but the send returned `250 ... OK`, Gmail accepted it —
check **Spam** and **All Mail**. Gmail keeps new messages in a conversation wherever that
conversation already lives, so one spam-foldered thread keeps re-filtering. Mark **Not spam**
once per thread.

Cron worker health checks:

```bash
supabase db query "select jobid, jobname, schedule, active from cron.job order by jobid;" --linked
supabase db query "select kind, status, count(*) from public.waitlist_email_deliveries group by kind, status order by kind, status;" --linked
```

The worker claims only due outbox rows and sends at most one campaign email per recipient per day, so users never get all reminders at once.

Encoding regression (when Deno is installed):

```bash
deno test --allow-env supabase/functions/_shared/waitlist-mail.qp_test.ts
```

---

## Email branding

All three templates use the exact same STĀGE visual shell (centered banner, gradient
rule, container, typography, footer, CTA, unsubscribe) so branding is consistent
across welcome, midpoint, and launch-eve notifications. Each kind uses a distinct accent
(welcome violet, mid mint, launch-eve gold).

The artwork is hosted on Supabase Storage, so no domain or paid host is needed:

- Bucket: `brand` (public, CDN-cached)
- Banner: `https://ktpyltvdxhnfquorrdsi.supabase.co/storage/v1/object/public/brand/stage-email-banner-v1.jpg`
- Banner source: `assets/stage-email-banner-v1.jpg`
- Gift pass: `https://ktpyltvdxhnfquorrdsi.supabase.co/storage/v1/object/public/brand/stage-gift-pass-v2.png`
- Gift pass source: `assets/stage-gift-pass-v2.png`

If images are blocked, the alt text renders as a styled `STĀGE` wordmark and the
tagline, accent rule, and footer still carry the brand.

To change the gift pass, regenerate with `python scripts/build-email-logo.py`, upload
a **new versioned filename**, and point `WAITLIST_EMAIL_GIFT_IMAGE_URL` at it.
Banner artwork is the separate `stage-email-banner-v1.jpg` file.

---

## View signups

Supabase → Table Editor → `waitlist`
https://supabase.com/dashboard/project/ktpyltvdxhnfquorrdsi/editor
