// Funnel events from the waitlist page. Accepts a small batch, keeps only known event names, stores no personal data.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://deno.land/x/zod/mod.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json"
};
const EventName = z.enum([
  "page_view", "film_play", "film_sound", "film_progress", "view", "demo_open",
  "play_tap", "role_tap", "email_submit", "signup_ok", "signup_error", "share"
]);
// meta: at most 4 short scalar values, e.g. {id: "collab"} or {q: 50}
const Meta = z.record(z.string().max(12), z.union([z.string().max(40), z.number(), z.boolean()]))
  .refine((m) => Object.keys(m).length <= 4).optional();
const Batch = z.object({
  s: z.string().regex(/^[a-z0-9]{4,16}$/),
  src: z.string().max(40).optional(),
  events: z.array(z.object({ e: EventName, m: Meta })).min(1).max(20)
});

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { ok: false });
  const raw = await req.text();
  if (raw.length > 6000) return json(413, { ok: false });
  let body;
  try { body = Batch.parse(JSON.parse(raw)); } catch { return json(400, { ok: false, error: "bad_batch" }); }
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json(500, { ok: false, error: "missing_env" });
  const admin = createClient(url, key, { auth: { persistSession: false } });
  const src = body.src ? body.src.toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 40) || null : null;
  const rows = body.events.map(({ e, m }) => ({ sid: body.s, src, event: e, meta: m ?? null }));
  const { error } = await admin.from("waitlist_events").insert(rows);
  if (error) return json(500, { ok: false, error: "insert_failed" });
  return json(200, { ok: true, n: rows.length });
});
