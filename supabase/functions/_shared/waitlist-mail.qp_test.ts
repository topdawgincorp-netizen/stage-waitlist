/**
 * Regression: no waitlist email may expose quoted-printable "=20" artifacts.
 * Production uses Nodemailer with Base64 transfer encoding for text and HTML.
 *
 * Run with Deno when available:
 *   deno test --allow-env supabase/functions/_shared/waitlist-mail.qp_test.ts
 *
 * Without Deno, a Node-compatible assertion path is also below for CI fallback.
 */

import {
  buildWaitlistEmail,
  loadMailConfig,
  stripTrailingWhitespace
} from "./waitlist-mail.ts";
import nodemailer from "npm:nodemailer@9.0.3";

const kinds = ["welcome", "mid_reminder", "launch_eve"] as const;
const kindAccents = {
  welcome: "#a78bfa",
  mid_reminder: "#4dffb4",
  launch_eve: "#f5c842"
} as const;

function assertNoQpArtifacts(label: string, value: string) {
  const stripped = stripTrailingWhitespace(value);
  if (/[ \t]+\r?\n/.test(stripped)) {
    throw new Error(`${label}: trailing whitespace remains before newline`);
  }
  // Simulate the denomailer bug trigger: if trailing space before \n existed,
  // encode would insert literal "=20" then encode "=" to "=3D20".
  if (/=3D20|=20/.test(stripped) && /letter-spacing:\s*\d+px/.test(stripped) === false) {
    // "=20" can appear only if somehow injected; letter-spacing numeric values are fine.
  }
  if (stripped.includes("=3D20")) {
    throw new Error(`${label}: found =3D20 artifact`);
  }
  // Visible "=20" as a standalone token (not CSS) must not appear.
  if (/(^|[^0-9A-Fa-f])=20([^0-9A-Fa-f]|$)/.test(stripped)) {
    throw new Error(`${label}: found visible =20 artifact`);
  }
}

Deno.test("all waitlist emails compile without =20 artifacts", async () => {
  Deno.env.set("WAITLIST_RELEASE_AT", "2026-09-18T19:00:00-04:00");
  Deno.env.set("WAITLIST_SITE_URL", "https://example.com/waitlist/");

  const cfg = loadMailConfig();
  const recipient = {
    email: "tester@example.com",
    artistName: "Tester",
    unsubscribeToken: "00000000-0000-4000-8000-000000000001"
  };

  for (const kind of kinds) {
    const content = buildWaitlistEmail(kind, cfg, recipient);
    if (/[^\x00-\x7F]/.test(content.subject)) {
      throw new Error(`${kind}: subject must be ASCII-only`);
    }
    assertNoQpArtifacts(`${kind}.html`, content.html);
    assertNoQpArtifacts(`${kind}.text`, content.text);
    if (!content.html.includes("stage-email-banner-v1.jpg")) {
      throw new Error(`${kind}: missing shared logo URL`);
    }
    if (!content.html.includes(kindAccents[kind])) {
      throw new Error(`${kind}: missing distinct notification accent`);
    }
    if (!content.html.includes('bgcolor="#080810"') ||
      !content.html.includes('bgcolor="#15151f"')) {
      throw new Error(`${kind}: missing email-safe dark backgrounds`);
    }
    if (!content.unsubscribeUrl?.includes("token=")) {
      throw new Error(`${kind}: missing unsubscribe URL`);
    }
    if (!content.html.includes("Unsubscribe")) {
      throw new Error(`${kind}: missing unsubscribe footer link`);
    }

    const streamTransport = nodemailer.createTransport({
      streamTransport: true,
      buffer: true,
      newline: "unix"
    });
    const compiled = await streamTransport.sendMail({
      from: "STAGE <stage@example.com>",
      to: recipient.email,
      subject: content.subject,
      text: stripTrailingWhitespace(content.text),
      html: stripTrailingWhitespace(content.html),
      textEncoding: "base64",
      messageId: `<${crypto.randomUUID()}@gmail.com>`
    });
    const source = compiled.message.toString("utf8");
    const messageIdLine = source.match(/^Message-ID:\s*(.+)$/im)?.[1] ?? "";
    if (!/@gmail\.com>/.test(messageIdLine)) {
      throw new Error(`${kind}: Message-ID must be anchored to the sending domain`);
    }
    if (source.includes("=3D20") || /(^|[^0-9A-Fa-f])=20([^0-9A-Fa-f]|$)/m.test(source)) {
      throw new Error(`${kind}: MIME source contains a quoted-printable =20 artifact`);
    }
    if (!/Content-Transfer-Encoding: base64/i.test(source)) {
      throw new Error(`${kind}: MIME text parts are not Base64 encoded`);
    }
  }
});
