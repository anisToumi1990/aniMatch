/**
 * Delete my account: pure helpers shared by the delete-account Edge Function (Deno) and
 * Jest (lib/__tests__/accountDeletion-test.ts). No Deno or npm imports here.
 */

/** What the client must send, so a stray call can't delete an account. */
export const DELETE_CONFIRMATION = 'DELETE';

/**
 * Stripe subscription statuses that can still charge or come back: cancelled immediately
 * on deletion. canceled / incomplete_expired are already over.
 */
export const CANCELLABLE_SUBSCRIPTION_STATUSES = new Set([
  'active',
  'trialing',
  'past_due',
  'unpaid',
  'paused',
  'incomplete',
]);

/** Ids of the subscriptions to cancel, from a Stripe list (`GET /v1/subscriptions`). */
export function subscriptionIdsToCancel(list: unknown): string[] {
  const data = (list as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const ids = data
    .filter(
      (sub): sub is { id: string; status: string } =>
        typeof sub?.id === 'string' &&
        sub.id.startsWith('sub_') &&
        typeof sub?.status === 'string' &&
        CANCELLABLE_SUBSCRIPTION_STATUSES.has(sub.status)
    )
    .map(sub => sub.id);
  return [...new Set(ids)];
}

const LOGO_URL = 'https://animatch-df5b1.web.app/apple-touch-icon.png';
export const COME_BACK_URL = 'https://animatchaura.com/welcome';
export const ACCOUNT_DELETED_SUBJECT = 'Your AniMatch Aura account is deleted';
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export interface AccountDeletedEmailInput {
  /** First name (or email name); "Someone" or null gives a greeting without a name. HTML-escaped here. */
  firstName: string | null;
  wasSubscriptionCancelled: boolean;
}

export interface EmailContent {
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

/**
 * Confirmation email after a deletion. Same look as supabase/templates/*.html: fox logo,
 * dark card, one light pill button. Inline CSS only.
 */
export function buildAccountDeletedEmail({ firstName, wasSubscriptionCancelled }: AccountDeletedEmailInput): EmailContent {
  const name = firstName && firstName !== 'Someone' ? firstName.trim() : '';
  const greeting = name ? `Bye for now, ${name}` : 'Bye for now';
  const deleted =
    'Your AniMatch Aura account is deleted: your profile, quiz results, matches, coaching plans, invites and notifications are gone.';
  const subscription = wasSubscriptionCancelled
    ? 'Your Coaching subscription is cancelled, so you won’t be charged again.'
    : null;
  const warm = 'We’d love to see you back. Your aura will still be out there, doing its thing.';
  const footer =
    'You got this because the AniMatch Aura account for this email was deleted.';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${ACCOUNT_DELETED_SUBJECT}</title>
</head>
<body style="margin:0; padding:0; background-color:#0E0F13;">
<div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:#0E0F13; opacity:0;">Your account and its data are deleted.</div>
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
            <h1 style="margin:0 0 12px 0; font-size:24px; line-height:32px; font-weight:600; color:#F2F2F5;">${escapeHtml(greeting)}</h1>
            ${paragraph(escapeHtml(deleted))}
            ${subscription ? paragraph(escapeHtml(subscription)) : ''}
            ${paragraph(escapeHtml(warm))}
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px 0;">
              <tr>
                <td align="center" bgcolor="#F2F2F5" style="background-color:#F2F2F5; border-radius:999px;">
                  <a href="${COME_BACK_URL}" target="_blank" style="display:inline-block; padding:14px 28px; font-family:${FONT}; font-size:16px; line-height:20px; font-weight:600; color:#0E0F13; text-decoration:none; border-radius:999px;">Come back anytime</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:20px 12px 0 12px; font-family:${FONT}; font-size:12px; line-height:18px; color:#6B6E7A;">${escapeHtml(footer)}</td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>
`;

  const text = [
    `${greeting}.`,
    '',
    deleted,
    ...(subscription ? ['', subscription] : []),
    '',
    warm,
    `Come back anytime: ${COME_BACK_URL}`,
    '',
    footer,
  ].join('\n');

  return { subject: ACCOUNT_DELETED_SUBJECT, html, text };
}
