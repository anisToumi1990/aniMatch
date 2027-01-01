/** Invite by email: the send-invite-email / invite-optout Edge Functions (lib/inviteEmail.ts has the rules). */
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './index';
import { callFunction } from './subscription';
import {
  InviteEmailRequest,
  SendInviteEmailResult,
  getSendInviteEmailErrorMessage,
  parseSendInviteEmailResponse,
} from '../inviteEmail';

/**
 * Emails an invite to someone without an account and returns the link token (always, so the
 * app can show Share / Copy even when the email wasn't sent). Throws an Error with a
 * user-facing message.
 */
export async function sendInviteEmail({ email, relationshipType }: InviteEmailRequest): Promise<SendInviteEmailResult> {
  let response: { status: number; body: unknown };
  try {
    response = await callFunction('send-invite-email', { email, relationshipType });
  } catch (error) {
    console.error('send-invite-email request failed:', error);
    throw new Error("We couldn't reach the server. Check your connection and try again.");
  }
  const outcome = parseSendInviteEmailResponse(response.status, response.body);
  if (outcome.kind === 'error') {
    console.error('send-invite-email failed:', response.status, outcome.error);
    throw new Error(getSendInviteEmailErrorMessage(outcome.error));
  }
  return outcome.result;
}

/** The /unsubscribe page's confirm button. Works signed out. True when the opt-out was saved. */
export async function confirmInviteEmailOptOut(token: string): Promise<boolean> {
  try {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/invite-optout`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const body = await response.json().catch(() => null);
    return response.status === 200 && body?.optedOut === true;
  } catch (error) {
    console.error('invite-optout request failed:', error);
    return false;
  }
}
