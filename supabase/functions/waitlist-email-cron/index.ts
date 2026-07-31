import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildWaitlistEmail,
  loadMailConfig,
  loadSmtpConfig,
  sendSmtpEmail,
  type WaitlistEmailKind
} from "../_shared/waitlist-mail.ts";

const cors = { "Content-Type": "application/json" };

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

function requireEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing_env_${name}`);
  return v;
}

type ClaimedDelivery = {
  id: string;
  waitlist_id: string;
  recipient_email: string;
  kind: WaitlistEmailKind;
  due_at: string | null;
  attempts: number;
  lease_token: string;
  artist_name: string | null;
  unsubscribe_token: string | null;
};

const KIND_TO_WAITLIST_COLUMN: Record<
  WaitlistEmailKind,
  "welcome_sent_at" | "mid_reminder_sent_at" | "launch_eve_sent_at"
> = {
  welcome: "welcome_sent_at",
  mid_reminder: "mid_reminder_sent_at",
  launch_eve: "launch_eve_sent_at"
};

async function claimDeliveries(admin: ReturnType<typeof createClient>, limit = 10) {
  const { data, error } = await admin.rpc("claim_waitlist_email_deliveries", {
    p_limit: limit,
    p_lease_seconds: 240
  });
  if (error) {
    throw new Error(`claim_failed:${error.code ?? "unknown"}`);
  }
  return (data ?? []) as ClaimedDelivery[];
}

async function completeDelivery(
  admin: ReturnType<typeof createClient>,
  delivery: ClaimedDelivery,
  success: boolean,
  errorMessage?: string
) {
  const { data, error } = await admin.rpc("complete_waitlist_email_delivery", {
    p_delivery_id: delivery.id,
    p_lease_token: delivery.lease_token,
    p_success: success,
    p_error: errorMessage ?? null
  });
  if (error) {
    throw new Error(`complete_failed:${error.code ?? "unknown"}`);
  }
  return Boolean(data);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });

  const cronSecret = Deno.env.get("WAITLIST_CRON_SECRET");
  const auth = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!cronSecret || auth !== cronSecret) {
    return json(401, { ok: false, error: "unauthorized" });
  }

  try {
    const smtp = loadSmtpConfig();
    if (!smtp) {
      return json(503, { ok: false, error: "smtp_not_configured" });
    }

    const admin = createClient(
      requireEnv("SUPABASE_URL"),
      requireEnv("SUPABASE_SERVICE_ROLE_KEY")
    );
    const mailCfg = loadMailConfig();

    const metrics = {
      claimed: 0,
      sent: 0,
      failed: 0,
      lease_conflicts: 0,
      welcome_sent: 0,
      mid_sent: 0,
      launch_eve_sent: 0
    };

    for (let cycle = 0; cycle < 6; cycle += 1) {
      const claimed = await claimDeliveries(admin, 8);
      if (!claimed.length) break;
      metrics.claimed += claimed.length;

      for (const delivery of claimed) {
        const content = buildWaitlistEmail(delivery.kind, mailCfg, {
          email: delivery.recipient_email,
          artistName: delivery.artist_name,
          unsubscribeToken: delivery.unsubscribe_token
        });

        const sendResult = await sendSmtpEmail({
          smtp,
          to: delivery.recipient_email,
          ...content
        });

        const completed = await completeDelivery(
          admin,
          delivery,
          sendResult.ok,
          sendResult.error
        );

        if (!completed) {
          metrics.lease_conflicts += 1;
          continue;
        }

        if (!sendResult.ok) {
          metrics.failed += 1;
          continue;
        }

        metrics.sent += 1;
        if (delivery.kind === "welcome") metrics.welcome_sent += 1;
        if (delivery.kind === "mid_reminder") metrics.mid_sent += 1;
        if (delivery.kind === "launch_eve") metrics.launch_eve_sent += 1;

        const column = KIND_TO_WAITLIST_COLUMN[delivery.kind];
        await admin
          .from("waitlist")
          .update({ [column]: new Date().toISOString() })
          .eq("id", delivery.waitlist_id)
          .is(column, null);

        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }

    return json(200, {
      ok: true,
      ...metrics
    });
  } catch (e) {
    return json(500, {
      ok: false,
      error: "server_error",
      detail: e instanceof Error ? e.message.slice(0, 220) : "unknown"
    });
  }
});
