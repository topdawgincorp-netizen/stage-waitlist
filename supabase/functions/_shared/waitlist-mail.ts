import nodemailer from "npm:nodemailer@9.0.3";

export type WaitlistEmailKind = "welcome" | "mid_reminder" | "launch_eve";

export type MailRecipient = {
  email: string;
  artistName?: string | null;
  unsubscribeToken?: string | null;
  referralCode?: string | null;
  claimToken?: string | null;
};

export type MailConfig = {
  releaseAt: Date;
  releaseTimezone: string;
  reminderSendHourLocal: number;
  siteUrl: string;
  fromEmail: string;
  founderNote: string;
  founderMidQuote: string;
  founderEveQuote: string;
  bannerUrl: string;
  giftImageUrl: string;
  unsubscribeBaseUrl: string;
};

/** Versioned filenames: bump versions to refresh CDN caches safely. */
const DEFAULT_BANNER_URL =
  "https://ktpyltvdxhnfquorrdsi.supabase.co/storage/v1/object/public/brand/stage-email-banner-v1.jpg";
const DEFAULT_GIFT_IMAGE_URL =
  "https://ktpyltvdxhnfquorrdsi.supabase.co/storage/v1/object/public/brand/stage-gift-pass-v2.png";

export type SmtpConfig = {
  hostname: string;
  port: number;
  username: string;
  password: string;
  from: string;
};

function displayName(r: MailRecipient): string {
  const n = r.artistName?.trim();
  return n || "there";
}

function formatReleaseDate(d: Date): string {
  return d.toLocaleString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short"
  });
}

function daysUntil(releaseAt: Date): number {
  const ms = releaseAt.getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/** Normalize template whitespace before MIME encoding. */
export function stripTrailingWhitespace(value: string): string {
  return value.replace(/[ \t]+(\r?\n)/g, "$1");
}

function unsubscribeUrl(cfg: MailConfig, recipient: MailRecipient): string | null {
  if (!recipient.unsubscribeToken) return null;
  const base = cfg.unsubscribeBaseUrl.replace(/\/+$/, "");
  return `${base}?token=${encodeURIComponent(recipient.unsubscribeToken)}`;
}

function infoCard(label: string, value: string, accent: string): string {
  return [
    '<div style="background:#151829;border:1px solid #2f3658;border-radius:12px;padding:14px 16px;margin:0 0 20px;">',
    `<p style="margin:0 0 4px;color:${accent};font-size:10px;letter-spacing:1.5px;text-transform:uppercase;">${escapeHtml(label)}</p>`,
    `<p style="margin:0;color:#ffffff;font-weight:700;">${escapeHtml(value)}</p>`,
    "</div>"
  ].join("");
}

function founderBlock(quote: string, accent: string): string {
  return [
    `<div style="border-left:3px solid ${accent};padding:12px 16px;margin:0 0 20px;background:#1f2140;border-radius:0 10px 10px 0;">`,
    '<p style="margin:0 0 8px;font-size:10px;letter-spacing:1.4px;text-transform:uppercase;color:#c4b5fd;">From the founder</p>',
    `<p style="margin:0;color:#eeeaff;font-style:italic;">${escapeHtml(quote)}</p>`,
    "</div>"
  ].join("");
}

function ctaButton(href: string, label: string, accent: string): string {
  return [
    `<a href="${escapeHtml(href)}" style="display:inline-block;background:${accent};color:#080810;text-decoration:none;font-weight:800;padding:12px 20px;border-radius:999px;">`,
    escapeHtml(label),
    "</a>"
  ].join("");
}

function emailShell(opts: {
  subject: string;
  preheader: string;
  eyebrow: string;
  title: string;
  accent: string;
  body: string;
  siteUrl: string;
  bannerUrl: string;
  unsubscribeUrl: string | null;
}): string {
  const siteUrl = escapeHtml(opts.siteUrl);
  const bannerUrl = escapeHtml(opts.bannerUrl);
  const unsubscribeLink = opts.unsubscribeUrl
    ? `<a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#8e89aa;text-decoration:underline;">Unsubscribe</a>`
    : "Reply with unsubscribe to stop waitlist updates.";

  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="dark only">',
    '<meta name="supported-color-schemes" content="dark">',
    '<style>html,body,.email-bg{background-color:#080810!important;color:#f4f3ff!important;}table,td{border-collapse:collapse;}img{border:0;line-height:100%;}a{color:inherit;}@media only screen and (max-width:600px){.email-wrap{width:100%!important;border-radius:0!important}.email-pad{padding:24px 20px!important}.email-outer{padding:0!important}}</style>',
    `<title>${escapeHtml(opts.subject)}</title>`,
    "</head>",
    '<body bgcolor="#080810" class="email-bg" style="margin:0!important;padding:0!important;background-color:#080810!important;color:#f4f3ff!important;">',
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(opts.preheader)}</div>`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#080810" class="email-bg" style="width:100%;background-color:#080810!important;">',
    "<tr>",
    '<td align="center" bgcolor="#080810" class="email-outer" style="padding:28px 12px;background-color:#080810!important;">',
    '<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" bgcolor="#15151f" class="email-wrap" style="width:100%;max-width:560px;background-color:#15151f!important;border:1px solid #302d47;border-radius:20px;overflow:hidden;">',
    "<tr>",
    '<td align="center" bgcolor="#05050d" style="padding:0;background-color:#05050d!important;font-size:0;line-height:0;">',
    `<a href="${siteUrl}" style="display:block;text-decoration:none;">`,
    `<img src="${bannerUrl}" width="560" alt="STĀGE" style="display:block;width:100%;max-width:560px;height:auto;margin:0 auto;border:0;outline:none;background-color:#05050d;color:#ffffff;text-align:center;text-decoration:none;">`,
    "</a>",
    "</td>",
    "</tr>",
    "<tr>",
    '<td style="height:3px;line-height:3px;font-size:0;background:#4dffb4;background-image:linear-gradient(90deg,#a78bfa 0%,#4dffb4 100%);">&nbsp;</td>',
    "</tr>",
    "<tr>",
    '<td align="center" bgcolor="#0d0d18" style="padding:16px 24px;background:#0d0d18;border-bottom:1px solid #302d47;">',
    '<div style="font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.4;font-weight:700;letter-spacing:2.6px;color:#b8b4d1;">YOUR SOUND. YOUR STĀGE.</div>',
    `<div style="margin-top:12px;font-family:Arial,Helvetica,sans-serif;font-size:10px;line-height:1.4;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:${opts.accent};">${escapeHtml(opts.eyebrow)}</div>`,
    "</td>",
    "</tr>",
    "<tr>",
    '<td bgcolor="#15151f" class="email-pad" style="padding:32px 28px;background-color:#15151f!important;font-family:Arial,Helvetica,sans-serif;line-height:1.6;color:#f4f3ff!important;">',
    `<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#ffffff;">${escapeHtml(opts.title)}</h1>`,
    opts.body,
    "</td>",
    "</tr>",
    "<tr>",
    '<td align="center" bgcolor="#0d0d18" style="padding:20px 24px 24px;background-color:#0d0d18!important;border-top:1px solid #302d47;font-family:Arial,Helvetica,sans-serif;color:#f4f3ff!important;">',
    `<div style="font-size:15px;font-weight:800;letter-spacing:3px;color:${opts.accent};">STĀGE</div>`,
    '<div style="margin-top:8px;font-size:12px;color:#8e89aa;">Built for the self-made.</div>',
    `<a href="${siteUrl}" style="display:inline-block;margin-top:12px;color:#4dffb4;font-size:12px;text-decoration:none;">Visit STĀGE -&gt;</a>`,
    '<div style="margin-top:16px;font-size:10px;line-height:1.5;color:#716d89;">You received this because you joined the STĀGE early-access waitlist.</div>',
    `<div style="margin-top:4px;font-size:10px;line-height:1.5;color:#716d89;">${unsubscribeLink}</div>`,
    "</td>",
    "</tr>",
    "</table>",
    "</td>",
    "</tr>",
    "</table>",
    "</body>",
    "</html>"
  ].join("\n");
}

function footerText(cfg: MailConfig, r: MailRecipient): string {
  const url = unsubscribeUrl(cfg, r);
  return [
    "",
    "You received this because you joined the STAGE early-access waitlist.",
    url ? `Unsubscribe: ${url}` : "Reply with unsubscribe to stop waitlist updates.",
    `- STAGE · ${cfg.siteUrl}`
  ].join("\n");
}

function claimLink(cfg: MailConfig, r: MailRecipient): string | null {
  return r.claimToken ? `${cfg.siteUrl}${cfg.siteUrl.includes("?") ? "&" : "?"}claim=${r.claimToken}` : null;
}
function shareLink(cfg: MailConfig, r: MailRecipient): string | null {
  return r.referralCode ? `${cfg.siteUrl}${cfg.siteUrl.includes("?") ? "&" : "?"}ref=${r.referralCode}` : null;
}
function inviteText(cfg: MailConfig, r: MailRecipient): string[] {
  const claim = claimLink(cfg, r);
  const share = shareLink(cfg, r);
  if (!claim && !share) return [];
  return [
    "YOUR PERSONAL LINKS",
    claim ? `- Your private claim link (keep it to yourself): ${claim}` : "",
    "- At launch we email you a one-tap magic link to create your account.",
    share ? `- Pass one on: ${share} (friends who join through it get the founders gift too; 3 friends = Wave 2 invites, 5 friends = Wave 1, first through the door)` : "",
    ""
  ].filter((x, i, a) => x !== "" || a[i - 1] !== "");
}
function inviteBlock(cfg: MailConfig, r: MailRecipient): string {
  const claim = claimLink(cfg, r);
  const share = shareLink(cfg, r);
  if (!claim && !share) return "";
  return [
    '<div style="margin:0 0 16px;background:#141a2e;border:1px solid #2e3b61;border-radius:12px;padding:14px;">',
    '<p style="margin:0 0 6px;color:#f4f3ff;"><strong>Your personal links</strong></p>',
    '<p style="margin:0 0 10px;color:#b8b4d1;font-size:13px;">At launch we email you a one-tap magic link to create your account. Your claim page keeps your spot:</p>',
    claim ? `<p style="margin:0 0 12px;"><a href="${escapeHtml(claim)}" style="color:#4dffb4;word-break:break-all;font-size:13px;">${escapeHtml(claim)}</a></p>` : "",
    share ? `<p style="margin:0 0 4px;color:#f4f3ff;font-size:13px;"><strong>Pass one on</strong> — friends who join through your link get the founders gift too. 3 friends = Wave 2 invites, 5 = Wave 1 (first through the door):</p><p style="margin:0;"><a href="${escapeHtml(share)}" style="color:#a78bfa;word-break:break-all;font-size:13px;">${escapeHtml(share)}</a></p>` : "",
    "</div>"
  ].join("");
}

function buildWelcome(cfg: MailConfig, r: MailRecipient) {
  const name = displayName(r);
  const when = formatReleaseDate(cfg.releaseAt);
  const accent = "#a78bfa";
  const subject = "You're on the STAGE list - doors open soon";
  const text = [
    `Hey ${name},`,
    "",
    "You're officially on the STAGE early access list.",
    "",
    `RELEASE DATE: ${when}`,
    "",
    "WHAT HAPPENS NEXT",
    "- Your spot is locked. Early access unlocks for this email when doors open.",
    "- Sign in with this same email - your account will be ready for you.",
    "- Your exclusive founders gift is reserved and waiting at launch.",
    "",
    ...inviteText(cfg, r),
    "A NOTE FROM THE FOUNDER",
    cfg.founderNote,
    footerText(cfg, r)
  ].join("\n");

  const html = emailShell({
    subject,
    preheader: "Your STAGE early-access spot and founders gift are reserved.",
    eyebrow: "Early access confirmed",
    title: "You're on the list",
    accent,
    siteUrl: cfg.siteUrl,
    bannerUrl: cfg.bannerUrl,
    unsubscribeUrl: unsubscribeUrl(cfg, r),
    body: [
      `<p style="margin:0 0 16px;color:#b8b4d1;">Hey ${escapeHtml(name)}, welcome to STĀGE. Your early-access lane is locked and your founders gift is reserved.</p>`,
      infoCard("Release date", when, accent),
      `<p style="margin:0 0 16px;color:#f4f3ff;"><strong>Access at launch</strong><br><span style="color:#b8b4d1;">Sign in with <strong style="color:#ffffff;">${escapeHtml(r.email)}</strong> when doors open. Early access is tied to this email.</span></p>`,
      '<div style="margin:0 0 16px;background:#141a2e;border:1px solid #2e3b61;border-radius:12px;padding:12px;">',
      '<p style="margin:0 0 8px;color:#f4f3ff;"><strong>Founders gift</strong></p>',
      `<img src="${escapeHtml(cfg.giftImageUrl)}" width="240" alt="STĀGE founders gift pass" style="display:block;width:100%;max-width:240px;height:auto;margin:0 auto;border-radius:10px;border:1px solid #374878;background:#0b1020;">`,
      '<p style="margin:8px 0 0;color:#b8b4d1;font-size:13px;">A welcome gift is waiting inside your account on launch day.</p>',
      "</div>",
      inviteBlock(cfg, r),
      founderBlock(cfg.founderNote, accent),
      '<p style="margin:0 0 20px;color:#9f9ab9;font-size:13px;">We\'ll send one midpoint reminder and one launch-eve reminder right on schedule.</p>',
      ctaButton(cfg.siteUrl, "Visit the waitlist page", accent)
    ].join("")
  });

  return { subject, text, html };
}

function buildMidReminder(cfg: MailConfig, r: MailRecipient) {
  const name = displayName(r);
  const left = daysUntil(cfg.releaseAt);
  const when = formatReleaseDate(cfg.releaseAt);
  const accent = "#4dffb4";
  const subject = "Halfway there - your STAGE spot is still locked in";
  const text = [
    `Hey ${name},`,
    "",
    "You're midway to launch and still fully locked in.",
    "",
    `Doors open: ${when}`,
    left > 0 ? `That's about ${left} day(s) from now.` : "Launch is almost here.",
    "",
    "You're waiting on STAGE because artists deserve one place to release, monetize, collaborate, and grow in front of real fans.",
    "Your early access and founders gift are still reserved for this email.",
    "",
    "FOUNDER NOTE",
    cfg.founderMidQuote,
    footerText(cfg, r)
  ].join("\n");

  const html = emailShell({
    subject,
    preheader: "Midway check-in: your STAGE access and gift remain reserved.",
    eyebrow: "Midway reminder",
    title: "You're still first in line",
    accent,
    siteUrl: cfg.siteUrl,
    bannerUrl: cfg.bannerUrl,
    unsubscribeUrl: unsubscribeUrl(cfg, r),
    body: [
      `<p style="margin:0 0 16px;color:#b8b4d1;">Hey ${escapeHtml(name)} - your place is still locked. You're waiting on a platform built for creators who move culture, not gatekeepers.</p>`,
      infoCard("Doors open", when, accent),
      '<p style="margin:0 0 8px;color:#f4f3ff;"><strong>What you\'re waiting for on STĀGE</strong></p>',
      '<ul style="margin:0 0 16px 18px;padding:0;color:#b8b4d1;">',
      "<li>Artist-first release tools</li>",
      "<li>Collaboration and fan momentum in one place</li>",
      `<li>Early access tied to <strong style="color:#ffffff;">${escapeHtml(r.email)}</strong></li>`,
      "<li>Your founders gift at launch</li>",
      "</ul>",
      `<p style="margin:0 0 12px;color:#9f9ab9;font-size:14px;">${left > 0 ? `About ${left} day(s) to go.` : "Launch is right around the corner."}</p>`,
      founderBlock(cfg.founderMidQuote, accent),
      ctaButton(cfg.siteUrl, "See what's coming", accent)
    ].join("")
  });

  return { subject, text, html };
}

function buildLaunchEve(cfg: MailConfig, r: MailRecipient) {
  const name = displayName(r);
  const when = formatReleaseDate(cfg.releaseAt);
  const accent = "#f5c842";
  const subject = "Tomorrow - STAGE doors open for you";
  const text = [
    `Hey ${name},`,
    "",
    "Tomorrow is the day.",
    "",
    `STAGE opens: ${when}`,
    `Use this email to sign in: ${r.email}`,
    "Early access and your founders gift unlock at launch.",
    "",
    cfg.founderEveQuote,
    footerText(cfg, r)
  ].join("\n");

  const html = emailShell({
    subject,
    preheader: "Tomorrow you step onto STAGE.",
    eyebrow: "Launch eve",
    title: "See you tomorrow",
    accent,
    siteUrl: cfg.siteUrl,
    bannerUrl: cfg.bannerUrl,
    unsubscribeUrl: unsubscribeUrl(cfg, r),
    body: [
      `<p style="margin:0 0 16px;color:#b8b4d1;">Hey ${escapeHtml(name)} - this is your short heads-up. We open tomorrow.</p>`,
      infoCard("STĀGE opens", when, accent),
      `<p style="margin:0 0 12px;color:#f4f3ff;">Sign in with <strong>${escapeHtml(r.email)}</strong> and walk straight into early access plus your founders gift.</p>`,
      '<p style="margin:0 0 16px;color:#9f9ab9;font-size:14px;">See you tomorrow. Bring your sound.</p>',
      founderBlock(cfg.founderEveQuote, accent),
      ctaButton(cfg.siteUrl, "Open STAGE at launch", accent)
    ].join("")
  });

  return { subject, text, html };
}

export function buildWaitlistEmail(
  kind: WaitlistEmailKind,
  cfg: MailConfig,
  recipient: MailRecipient
): { subject: string; text: string; html: string; unsubscribeUrl: string | null } {
  const built = kind === "welcome"
    ? buildWelcome(cfg, recipient)
    : kind === "mid_reminder"
    ? buildMidReminder(cfg, recipient)
    : buildLaunchEve(cfg, recipient);

  return {
    ...built,
    unsubscribeUrl: unsubscribeUrl(cfg, recipient)
  };
}

/** Free Gmail / Google Workspace SMTP - no custom domain required. */
export function loadSmtpConfig(): SmtpConfig | null {
  const username = Deno.env.get("SMTP_USER")?.trim();
  const rawPassword = Deno.env.get("SMTP_PASS")?.trim();
  if (!username || !rawPassword) return null;
  const password = rawPassword.replace(/[\s-]/g, "");

  const port = Number(Deno.env.get("SMTP_PORT") ?? "465");
  const fromName = Deno.env.get("SMTP_FROM_NAME")?.trim() || "STAGE";
  const fromAddress = Deno.env.get("SMTP_FROM_EMAIL")?.trim() || username;

  return {
    hostname: Deno.env.get("SMTP_HOST")?.trim() || "smtp.gmail.com",
    port: Number.isFinite(port) ? port : 465,
    username,
    password,
    from: `${fromName} <${fromAddress}>`
  };
}

/**
 * Build an RFC 5322 Message-ID anchored to the sending domain.
 * Without this, Nodemailer derives the domain from the runtime hostname, which in the
 * Edge sandbox is not a real mail domain — mailbox providers score that as suspicious
 * and may suppress messages whose IDs collide across sends.
 */
function buildMessageId(fromAddress: string): string {
  const domain = fromAddress.split("@")[1]?.replace(/[>\s]/g, "") || "gmail.com";
  return `<${crypto.randomUUID()}@${domain}>`;
}

export async function sendSmtpEmail(opts: {
  smtp: SmtpConfig;
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl?: string | null;
}): Promise<{
  ok: boolean;
  error?: string;
  messageId?: string;
  response?: string;
  accepted?: string[];
  rejected?: string[];
}> {
  const transporter = nodemailer.createTransport({
    host: opts.smtp.hostname,
    port: opts.smtp.port,
    secure: opts.smtp.port === 465,
    auth: {
      user: opts.smtp.username,
      pass: opts.smtp.password
    }
  });

  try {
    const headers: Record<string, string> = {};
    if (opts.unsubscribeUrl) {
      headers["List-Unsubscribe"] =
        `<${opts.unsubscribeUrl}>, <mailto:${opts.smtp.username}?subject=unsubscribe>`;
      headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    }

    const info = await transporter.sendMail({
      from: opts.smtp.from,
      to: opts.to,
      subject: opts.subject,
      text: stripTrailingWhitespace(opts.text),
      html: stripTrailingWhitespace(opts.html),
      replyTo: opts.smtp.username,
      textEncoding: "base64",
      messageId: buildMessageId(opts.smtp.username),
      date: new Date(),
      envelope: {
        from: opts.smtp.username,
        to: [opts.to]
      },
      headers
    });

    return {
      ok: true,
      messageId: info?.messageId,
      response: typeof info?.response === "string" ? info.response.slice(0, 160) : undefined,
      accepted: (info?.accepted ?? []).map(String),
      rejected: (info?.rejected ?? []).map(String)
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message.slice(0, 240) : "smtp_unknown"
    };
  }
}

export function loadMailConfig(): MailConfig {
  const releaseRaw =
    Deno.env.get("WAITLIST_RELEASE_AT") ?? "2026-09-18T19:00:00-04:00";
  const releaseAt = new Date(releaseRaw);
  if (Number.isNaN(releaseAt.getTime())) {
    throw new Error("invalid_WAITLIST_RELEASE_AT");
  }
  const smtp = loadSmtpConfig();
  const projectUrl = Deno.env.get("SUPABASE_URL")?.trim() ||
    "https://ktpyltvdxhnfquorrdsi.supabase.co";
  return {
    releaseAt,
    releaseTimezone: Deno.env.get("WAITLIST_RELEASE_TIMEZONE")?.trim() || "America/New_York",
    reminderSendHourLocal: Number(Deno.env.get("WAITLIST_REMINDER_HOUR_LOCAL") ?? "10"),
    siteUrl: Deno.env.get("WAITLIST_SITE_URL") ??
      "https://topdawgincorp-netizen.github.io/stage-waitlist/",
    fromEmail: smtp?.from ?? "STAGE <noreply@gmail.com>",
    bannerUrl: Deno.env.get("WAITLIST_EMAIL_BANNER_URL")?.trim() ||
      DEFAULT_BANNER_URL,
    giftImageUrl: Deno.env.get("WAITLIST_EMAIL_GIFT_IMAGE_URL")?.trim() ||
      DEFAULT_GIFT_IMAGE_URL,
    unsubscribeBaseUrl: Deno.env.get("WAITLIST_UNSUBSCRIBE_URL")?.trim() ||
      `${projectUrl}/functions/v1/waitlist-unsubscribe`,
    founderNote: Deno.env.get("WAITLIST_FOUNDER_NOTE") ??
      "We built STĀGE because the industry was never built for artists like us. You're not just on a list - you're in the room before the doors open. - The STĀGE Team",
    founderMidQuote: Deno.env.get("WAITLIST_FOUNDER_MID_QUOTE") ??
      "Your voice matters here. STĀGE exists so independent creators can build leverage, own momentum, and be rewarded for the culture they create.",
    founderEveQuote: Deno.env.get("WAITLIST_FOUNDER_EVE_QUOTE") ??
      "Tomorrow we open the room. We built STĀGE for builders like you - see you inside."
  };
}
