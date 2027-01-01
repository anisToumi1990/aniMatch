/**
 * Invite emails: pure helpers shared by the send-invite-email / invite-optout Edge Functions
 * (Deno) and Jest (lib/__tests__/inviteEmail-test.ts). WebCrypto only, no Deno or npm imports.
 *
 * What is stored about an address: never the address, only a keyed hash
 * HMAC-SHA256(INVITE_OPTOUT_SECRET, "email:" + lowercased address). It is used for the
 * "one email per address per 90 days" rule, the opt-out list and the daily limits
 * (supabase/migrations/20270101090000_invite_emails.sql).
 *
 * Opt-out token (in the email): "<email hash>.<signature>", the signature being
 * HMAC-SHA256(secret, "optout:" + hash). It holds no address, cannot be forged without the
 * secret and never expires (the opt-out is permanent).
 */

/** Keep these numbers equal to prepare_email_invite() in the migration. */
export const INVITE_EMAIL_LIMITS = {
  perUserPerDay: 10,
  globalPerDay: 30,
  repeatDays: 90,
} as const;

export const INVITE_EMAIL_SUBJECT_SUFFIX = 'wants to see how you two match on AniMatch Aura';
export const INVITE_SITE_ORIGIN = 'https://animatchaura.com';
export const INVITE_SUPPORT_EMAIL = 'support@animatchaura.com';
const LOGO_URL = 'https://animatch-df5b1.web.app/apple-touch-icon.png';
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export const INVITE_RELATIONSHIP_TYPES = ['lover', 'business_partner', 'family'] as const;
export type InviteEmailRelationshipType = (typeof INVITE_RELATIONSHIP_TYPES)[number];

const RELATIONSHIP_PHRASES: Record<InviteEmailRelationshipType, string> = {
  lover: 'lovers',
  business_partner: 'business partners',
  family: 'family',
};

export function isInviteEmailRelationshipType(value: unknown): value is InviteEmailRelationshipType {
  return typeof value === 'string' && (INVITE_RELATIONSHIP_TYPES as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Deliberately simple (one @, no spaces, a dot in the domain) and length-capped. */
export function isValidInviteEmail(email: unknown): email is string {
  if (typeof email !== 'string') return false;
  const value = normaliseEmail(email);
  return value.length <= 254 && /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]+$/.test(value);
}

// ---------------------------------------------------------------------------
// Hashes and the opt-out token
// ---------------------------------------------------------------------------

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 64 hex characters, the same for every spelling of the same address. */
export async function hashInviteEmail(secret: string, email: string): Promise<string> {
  return hmacHex(secret, `email:${normaliseEmail(email)}`);
}

export async function createOptOutToken(secret: string, email: string): Promise<string> {
  const hash = await hashInviteEmail(secret, email);
  return `${hash}.${await hmacHex(secret, `optout:${hash}`)}`;
}

const OPT_OUT_TOKEN_PATTERN = /^[0-9a-f]{64}\.[0-9a-f]{64}$/;

/** Cheap shape check, also used by the app before it shows the confirm button. */
export function looksLikeOptOutToken(value: unknown): value is string {
  return typeof value === 'string' && OPT_OUT_TOKEN_PATTERN.test(value);
}

/** The email hash when the signature is valid, else null. */
export async function verifyOptOutToken(secret: string, token: unknown): Promise<string | null> {
  if (!looksLikeOptOutToken(token)) return null;
  const [hash, signature] = token.split('.');
  const expected = await hmacHex(secret, `optout:${hash}`);
  return constantTimeEqual(expected, signature) ? hash : null;
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/**
 * The inviter's first name, as lib/names.ts getFirstName: first word of the full name, else the
 * part of the email before "@", else "Someone". Control characters are removed (the name goes into
 * a subject line) and it is cut to 40 characters.
 */
export function inviterFirstName(fullName: string | null | undefined, email: string | null | undefined): string {
  const clean = (value: string | null | undefined) =>
    (value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  const fromName = clean(fullName).split(/\s+/)[0];
  const fromEmail = clean(email?.split('@')[0]);
  return (fromName || fromEmail || 'Someone').slice(0, 40);
}

// ---------------------------------------------------------------------------
// The email
// ---------------------------------------------------------------------------

export interface InviteEmailInput {
  inviterName: string;
  relationshipType: InviteEmailRelationshipType;
  /** https://animatchaura.com/invite?t=<token> */
  inviteUrl: string;
  /** Page with the confirm button: https://animatchaura.com/unsubscribe?t=<opt-out token> */
  optOutUrl: string;
}

export interface InviteEmailContent {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function paragraph(html: string): string {
  return `<p style="margin:0 0 12px 0; font-size:16px; line-height:24px; color:#F2F2F5;">${html}</p>`;
}

export function buildInviteEmail({ inviterName, relationshipType, inviteUrl, optOutUrl }: InviteEmailInput): InviteEmailContent {
  const name = inviterName.trim() || 'Someone';
  const subject = `${name} ${INVITE_EMAIL_SUBJECT_SUFFIX}`;
  const heading = `${name} invited you`;
  const intro = `${name} would like to see how you two match as ${RELATIONSHIP_PHRASES[relationshipType]} on AniMatch Aura.`;
  const how = 'Answer a 15-question quiz to find your Animal Aura, and you’ll both see how well you click.';
  const expiry = 'The link works once and stays valid for 14 days.';
  const why = `${name} typed in your email address to send you this invite. This is the only email we’ll send about it.`;
  const optOutLine = 'Don’t want invites like this from AniMatch Aura?';
  const optOutLabel = 'Stop these emails';
  const help = `Questions? Write to ${INVITE_SUPPORT_EMAIL}.`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0; padding:0; background-color:#0E0F13;">
<div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:#0E0F13; opacity:0;">${escapeHtml(intro)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0E0F13" style="background-color:#0E0F13;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">
        <tr>
          <td align="center" style="padding:0 0 20px 0;">
            <img src="${LOGO_URL}" width="64" height="64" alt="AniMatch Aura" style="display:block; width:64px; height:64px; border:0; border-radius:16px;">
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:0 0 20px 0; font-family:${FONT}; font-size:12px; line-height:16px; font-weight:600; letter-spacing:4px; color:#A6A8B3;">ANIMATCH AURA</td>
        </tr>
        <tr>
          <td bgcolor="#17181F" style="background-color:#17181F; border:1px solid #2A2C36; border-radius:16px; padding:32px 28px; font-family:${FONT};">
            <h1 style="margin:0 0 12px 0; font-size:24px; line-height:32px; font-weight:600; color:#F2F2F5;">${escapeHtml(heading)}</h1>
            ${paragraph(escapeHtml(intro))}
            ${paragraph(escapeHtml(how))}
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 16px 0;">
              <tr>
                <td align="center" bgcolor="#F2F2F5" style="background-color:#F2F2F5; border-radius:999px;">
                  <a href="${escapeHtml(inviteUrl)}" target="_blank" style="display:inline-block; padding:14px 28px; font-family:${FONT}; font-size:16px; line-height:20px; font-weight:600; color:#0E0F13; text-decoration:none; border-radius:999px;">See how we match</a>
                </td>
              </tr>
            </table>
            <p style="margin:0 0 4px 0; font-size:13px; line-height:20px; color:#A6A8B3;">${escapeHtml(expiry)} If the button doesn’t work, paste this link into your browser:</p>
            <p style="margin:0; font-size:13px; line-height:20px; color:#A6A8B3; word-break:break-all;">${escapeHtml(inviteUrl)}</p>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:20px 12px 0 12px; font-family:${FONT}; font-size:12px; line-height:18px; color:#6B6E7A;">
            ${escapeHtml(why)}<br>
            ${escapeHtml(optOutLine)} <a href="${escapeHtml(optOutUrl)}" target="_blank" style="color:#A6A8B3; text-decoration:underline;">${escapeHtml(optOutLabel)}</a>.<br>
            ${escapeHtml(help)}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>
`;

  const text = [
    `${heading}.`,
    '',
    intro,
    how,
    '',
    `See how we match: ${inviteUrl}`,
    expiry,
    '',
    why,
    `${optOutLine} ${optOutLabel}: ${optOutUrl}`,
    help,
  ].join('\n');

  return { subject, html, text };
}
