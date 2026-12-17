import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://deno.land/x/zod/mod.ts";
import {
  buildWaitlistEmail,
  loadMailConfig,
  loadSmtpConfig,
  sendSmtpEmail
} from "../_shared/waitlist-mail.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json"
};

const RoleSchema = z.enum([
  "artist",
  "producer",
  "dj",
  "engineer",
  "creator",
  "fan",
  "industry"
]);

const SignupSchema = z.object({
  email: z.string().email().max(320).transform((v) => v.trim().toLowerCase()),
  role: RoleSchema,
  phone: z.string().max(40).optional().nullable(),
  artist_name: z.string().max(120).optional().nullable(),
  goals: z.array(z.string().max(80)).max(12).optional().nullable(),
  feature_suggestion: z.string().max(2000).optional().nullable(),
  heard_from: z.string().max(80).optional().nullable(),
  location: z.string().max(120).optional().nullable(),
  referral_source: z.string().max(80).optional().nullable()
});

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

function requireEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing_env_${name}`);
  return v;
}

type WaitlistRow = {
  id: string;
  email: string;
  artist_name: string | null;
  created_at: string;
  welcome_sent_at: string | null;
  unsubscribe_token: string | null;
  unsubscribed_at: string | null;
};

async function syncSchedule(admin: ReturnType<typeof createClient>, waitlistId: string) {
  const { error } = await admin.rpc("sync_waitlist_email_deliveries", {
    p_waitlist_id: waitlistId
  });
  if (error) {
    throw new Error(`schedule_sync_failed:${error.code ?? "unknown"}`);
  }
}

const SELECT_COLS =
  "id, email, artist_name, created_at, welcome_sent_at, unsubscribe_token, unsubscribed_at";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });

  try {
    const supabaseUrl = requireEnv("SUPABASE_URL");
    const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
    const smtp = loadSmtpConfig();
    const admin = createClient(supabaseUrl, serviceKey);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json(400, {
        ok: false,
        error: "invalid_json",
        message: "Send the signup as valid JSON."
      });
    }

    const parsed = SignupSchema.safeParse(body);
    if (!parsed.success) {
      const fields = [...new Set(
        parsed.error.issues
          .map((issue) => String(issue.path[0] ?? "form"))
          .filter((field) => field === "email" || field === "role")
      )];
      return json(400, {
        ok: false,
        error: "validation_failed",
        fields,
        message: "A valid email and STĀGE role are required."
      });
    }
    const payload = parsed.data;

    const { data: existing, error: findErr } = await admin
      .from("waitlist")
      .select(SELECT_COLS)
      .eq("email", payload.email)
      .maybeSingle();

    if (findErr) {
      return json(500, { ok: false, error: "lookup_failed" });
    }

    let row = existing as WaitlistRow | null;
    let rowId = row?.id as string | undefined;
    let duplicate = false;

    if (row) {
      duplicate = true;
    } else {
      const { data: inserted, error: insertErr } = await admin
        .from("waitlist")
        .insert({
          email: payload.email,
          phone: payload.phone ?? null,
          artist_name: payload.artist_name ?? null,
          role: payload.role,
          goals: payload.goals ?? null,
          feature_suggestion: payload.feature_suggestion ?? null,
          heard_from: payload.heard_from ?? null,
          location: payload.location ?? null,
          referral_source: payload.referral_source ?? "direct",
          account_status: "preregistered"
        })
        .select("id")
        .single();

      if (insertErr) {
        if (insertErr.code === "23505") {
          duplicate = true;
          const { data: again } = await admin
            .from("waitlist")
            .select(SELECT_COLS)
            .eq("email", payload.email)
            .maybeSingle();
          row = (again as WaitlistRow | null) ?? row;
          rowId = row?.id;
        } else {
          return json(500, { ok: false, error: "insert_failed" });
        }
      } else {
        rowId = inserted.id;
        const { data: insertedRow } = await admin
          .from("waitlist")
          .select(SELECT_COLS)
          .eq("id", rowId)
          .single();
        row = insertedRow as WaitlistRow;
      }
    }

    if (!rowId) {
      return json(500, { ok: false, error: "row_not_found" });
    }

    // Referral: credit the friend who shared their link (once, real different person).
    const refCode = (payload.referral_source ?? "").toLowerCase();
    if (!duplicate && /^[a-f0-9]{8}$/.test(refCode)) {
      await admin.rpc("waitlist_credit_referral", { p_new_id: rowId, p_code: refCode });
    }
    const { data: mine } = await admin.from("waitlist").select("referral_code, claim_token").eq("id", rowId).single();
    const myCode = (mine as { referral_code: string | null } | null)?.referral_code ?? null;
    const myClaim = (mine as { claim_token: string | null } | null)?.claim_token ?? null;
    const { data: status } = myCode ? await admin.rpc("waitlist_status", { p_code: myCode }) : { data: null };

    // Send welcome before sync so cron cannot claim a due-now pending welcome
    // in the same window as the inline SMTP send (double-send race).
    let emailSent = false;
    const shouldSendWelcome = !row?.welcome_sent_at && !row?.unsubscribed_at;

    if (smtp && shouldSendWelcome) {
      const mailCfg = loadMailConfig();
      const content = buildWaitlistEmail("welcome", mailCfg, {
        email: payload.email,
        artistName: payload.artist_name ?? row?.artist_name,
        unsubscribeToken: row?.unsubscribe_token,
        referralCode: myCode,
        claimToken: myClaim
      });
      const sent = await sendSmtpEmail({
        smtp,
        to: payload.email,
        ...content
      });
      if (sent.ok) {
        const stampedAt = new Date().toISOString();
        const { error: stampErr } = await admin
          .from("waitlist")
          .update({ welcome_sent_at: stampedAt })
          .eq("id", rowId);
        if (stampErr) {
          return json(500, { ok: false, error: "welcome_stamp_failed" });
        }
        row = { ...row!, welcome_sent_at: stampedAt };
        emailSent = true;
      }
    }

    // Single sync: welcome is sent or pending for cron; mid/launch_eve scheduled.
    await syncSchedule(admin, rowId);

    return json(200, {
      ok: true,
      duplicate,
      email_sent: emailSent,
      referral_code: myCode,
      status
    });
  } catch {
    return json(500, { ok: false, error: "server_error" });
  }
});
