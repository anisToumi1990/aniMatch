// send-invite-email: emails an invite to someone without an account (Resend), server side only.
//
// POST { email, relationshipType: 'lover' | 'business_partner' | 'family' }
//      (Authorization: Bearer <user JWT>; signed in with a confirmed email)
// → 200 { status, token, inviteId }
//     status: 'sent'          email sent
//             'email_failed'  invite + link created, sending failed. The address is cleared from the
//                             invite and the log row is 'failed', so a retry is possible.
//             'daily_limit'   10 invite emails per user per 24 h reached: link only
//             'global_limit'  30 invite emails per 24 h in total reached: link only
//             'not_emailed'   opted out or emailed in the last 90 days: link only (no reason given)
//     Every 200 carries the link token, so the app can always show Share / Copy.
// → 400 invalid_email | invalid_type | own_email    401 not_signed_in    403 email_not_confirmed
// → 409 has_account | already_invited               429 link_limit       500 server_error
//
// The anti-spam rules live in the database (prepare_email_invite, one transaction).
// Secrets: RESEND_API_KEY, INVITE_OPTOUT_SECRET (keys the address hashes and signs the opt-out
// links), optional INVITE_EMAIL_FROM (default "AniMatch Aura <noreply@animatchaura.com>").
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

// Deno npm: specifier (the repo's ESLint runs with Node resolution).
// eslint-disable-next-line import/no-unresolved
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { corsHeaders, json, requireEnv } from '../_shared/http.ts';
import { getUserFromRequest } from '../_shared/stripeApi.ts';
import {
  INVITE_SITE_ORIGIN,
  buildInviteEmail,
  createOptOutToken,
  hashInviteEmail,
  inviterFirstName,
  isInviteEmailRelationshipType,
  isValidInviteEmail,
  normaliseEmail,
} from '../_shared/inviteEmail.ts';

const DEFAULT_FROM = 'AniMatch Aura <noreply@animatchaura.com>';

/** Sends through Resend. True only when Resend accepted it. */
async function sendWithResend(
  logId: number,
  to: string,
  email: { subject: string; html: string; text: string },
  oneClickUrl: string
): Promise<boolean> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) {
    console.error('send-invite-email: RESEND_API_KEY is not set, no invite email sent');
    return false;
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `invite-email-${logId}`,
      },
      body: JSON.stringify({
        from: Deno.env.get('INVITE_EMAIL_FROM') || Deno.env.get('ACCOUNT_EMAIL_FROM') || DEFAULT_FROM,
        to: [to],
        reply_to: 'support@animatchaura.com',
        subject: email.subject,
        html: email.html,
        text: email.text,
        // One-click opt-out for mail clients (RFC 8058). It is a POST, so scanners opening
        // links can't trigger it. The link in the email body goes to a page with a button.
        headers: {
          'List-Unsubscribe': `<${oneClickUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }),
    });
    if (!response.ok) {
      console.error('send-invite-email: Resend refused the email', response.status, await response.text().catch(() => ''));
      return false;
    }
    return true;
  } catch (error) {
    console.error('send-invite-email: sending failed', error);
    return false;
  }
}

/**
 * Records how the email attempt ended. A failed attempt must not block a retry and must not
 * leave an address we never emailed: the log row becomes 'failed' (it doesn't count for the
 * 90-day rule) and the address is cleared from the invite. The link stays valid, so the inviter
 * can still share it by hand. Errors here are only logged.
 */
// deno-lint-ignore no-explicit-any
async function finishEmailAttempt(admin: any, logId: number, inviteId: number, isSent: boolean): Promise<void> {
  try {
    const { error: logError } = await admin
      .from('invite_email_log')
      .update({ status: isSent ? 'sent' : 'failed' })
      .eq('id', logId);
    if (logError) console.error('send-invite-email: could not update the log row', logId, logError);
    if (!isSent) {
      const { error: inviteError } = await admin.from('invites').update({ recipient_email: null }).eq('id', inviteId);
      if (inviteError) console.error('send-invite-email: could not clear the address of invite', inviteId, inviteError);
    }
  } catch (error) {
    console.error('send-invite-email: could not record the attempt', logId, error);
  }
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, corsHeaders);

  let admin;
  let user;
  let secret: string;
  try {
    admin = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    secret = requireEnv('INVITE_OPTOUT_SECRET');
    user = await getUserFromRequest(admin, request);
  } catch (error) {
    console.error('send-invite-email: setup failed', error);
    return json({ error: 'server_error' }, 500, corsHeaders);
  }
  if (!user) return json({ error: 'not_signed_in' }, 401, corsHeaders);
  // deno-lint-ignore no-explicit-any
  if (!(user as any).email_confirmed_at) return json({ error: 'email_not_confirmed' }, 403, corsHeaders);

  const body = await request.json().catch(() => ({}));
  if (!isValidInviteEmail(body?.email)) return json({ error: 'invalid_email' }, 400, corsHeaders);
  if (!isInviteEmailRelationshipType(body?.relationshipType)) return json({ error: 'invalid_type' }, 400, corsHeaders);
  const email = normaliseEmail(body.email);
  const relationshipType = body.relationshipType;
  if (user.email && normaliseEmail(user.email) === email) return json({ error: 'own_email' }, 400, corsHeaders);

  try {
    const emailHash = await hashInviteEmail(secret, email);
    const { data: prepared, error } = await admin.rpc('prepare_email_invite', {
      p_inviter: user.id,
      p_email: email,
      p_email_hash: emailHash,
      p_relationship_type: relationshipType,
    });
    if (error) {
      if (error.hint === 'rate_limited') return json({ error: 'link_limit' }, 429, corsHeaders);
      throw error;
    }
    if (prepared?.status === 'has_account') return json({ error: 'has_account' }, 409, corsHeaders);
    if (prepared?.status === 'already_invited') return json({ error: 'already_invited' }, 409, corsHeaders);
    if (typeof prepared?.token !== 'string' || typeof prepared?.invite_id !== 'number') {
      throw new Error('Unexpected prepare_email_invite response');
    }

    let status: string = prepared.status;
    if (prepared.emailed === true) {
      // Any error while building or sending counts as a failed send (the link is still returned).
      let isSent = false;
      try {
        // The inviter's first name; an empty full_name falls back to the email name, then "Someone".
        const { data: profile } = await admin.from('profiles').select('full_name, email').eq('id', user.id).maybeSingle();
        const inviterName = inviterFirstName(
          profile?.full_name ?? user.user_metadata?.full_name,
          profile?.email ?? user.email
        );
        const optOutToken = await createOptOutToken(secret, email);
        const content = buildInviteEmail({
          inviterName,
          relationshipType,
          inviteUrl: `${INVITE_SITE_ORIGIN}/invite?t=${prepared.token}`,
          optOutUrl: `${INVITE_SITE_ORIGIN}/unsubscribe?t=${optOutToken}`,
        });
        const oneClickUrl = `${requireEnv('SUPABASE_URL')}/functions/v1/invite-optout?t=${optOutToken}`;
        isSent = await sendWithResend(prepared.log_id, email, content, oneClickUrl);
      } catch (error) {
        console.error('send-invite-email: could not prepare or send the email', error);
      }
      await finishEmailAttempt(admin, prepared.log_id, prepared.invite_id, isSent);
      status = isSent ? 'sent' : 'email_failed';
    }

    return json({ status, token: prepared.token, inviteId: prepared.invite_id }, 200, corsHeaders);
  } catch (error) {
    console.error('send-invite-email: failed for', user.id, error);
    return json({ error: 'server_error' }, 500, corsHeaders);
  }
});
