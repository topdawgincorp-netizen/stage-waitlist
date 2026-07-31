import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

function requireEnv(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing_env_${name}`);
  return v;
}

function extractToken(req: Request): string | null {
  const url = new URL(req.url);
  const fromQuery = url.searchParams.get("token")?.trim();
  if (fromQuery) return fromQuery;
  return null;
}

async function extractTokenFromBody(req: Request): Promise<string | null> {
  const contentType = req.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("application/json")) {
      const body = await req.json();
      if (body && typeof body.token === "string") return body.token.trim();
      return null;
    }
    if (
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data") ||
      contentType.includes("text/plain")
    ) {
      const text = await req.text();
      const params = new URLSearchParams(text);
      return params.get("token")?.trim() || null;
    }
  } catch {
    return null;
  }
  return null;
}

function htmlPage(title: string, body: string, status = 200): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#080810;color:#f4f3ff;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background:#080810;">
    <tr>
      <td align="center" style="padding:48px 16px;">
        <div style="max-width:440px;background:#15151f;border:1px solid #302d47;border-radius:20px;padding:32px 28px;text-align:center;">
          <div style="font-size:22px;font-weight:800;letter-spacing:4px;color:#4dffb4;">STĀGE</div>
          <div style="height:3px;margin:16px auto;width:120px;background:linear-gradient(90deg,#a78bfa,#4dffb4);"></div>
          ${body}
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      ...cors,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" }
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }

  try {
    let token = extractToken(req);
    if (!token && req.method === "POST") {
      token = await extractTokenFromBody(req);
    }

    if (!token) {
      if (req.method === "GET") {
        return htmlPage(
          "Unsubscribe",
          `<h1 style="margin:0 0 12px;font-size:22px;color:#ffffff;">Missing link</h1>
           <p style="margin:0;color:#b8b4d1;line-height:1.5;">This unsubscribe link is incomplete. Open the link from your STĀGE waitlist email.</p>`,
          400
        );
      }
      return json(400, { ok: false, error: "missing_token" });
    }

    const admin = createClient(
      requireEnv("SUPABASE_URL"),
      requireEnv("SUPABASE_SERVICE_ROLE_KEY")
    );

    const { data, error } = await admin.rpc("unsubscribe_waitlist_by_token", {
      p_token: token
    });

    if (error) {
      return json(500, { ok: false, error: "unsubscribe_failed" });
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.ok) {
      if (req.method === "GET") {
        return htmlPage(
          "Unsubscribe",
          `<h1 style="margin:0 0 12px;font-size:22px;color:#ffffff;">Link not found</h1>
           <p style="margin:0;color:#b8b4d1;line-height:1.5;">We could not find that waitlist subscription. It may already be removed.</p>`,
          404
        );
      }
      return json(404, { ok: false, error: "not_found" });
    }

    // One-click unsubscribe (RFC 8058) must return 200 immediately on POST.
    if (req.method === "POST") {
      return json(200, {
        ok: true,
        already_unsubscribed: Boolean(row.already_unsubscribed)
      });
    }

    const already = Boolean(row.already_unsubscribed);
    return htmlPage(
      "Unsubscribed",
      `<h1 style="margin:0 0 12px;font-size:22px;color:#ffffff;">${already ? "Already unsubscribed" : "You're unsubscribed"}</h1>
       <p style="margin:0;color:#b8b4d1;line-height:1.5;">You will no longer receive STĀGE waitlist reminder emails. Welcome and account messages you already received are unaffected.</p>`
    );
  } catch {
    return json(500, { ok: false, error: "server_error" });
  }
});
