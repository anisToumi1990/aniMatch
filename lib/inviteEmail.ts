/**
 * Invite by email: pure helpers for the app (no Supabase import, so Jest can test them).
 * Server side: supabase/functions/send-invite-email, invite-optout and the shared rules in
 * supabase/functions/_shared/inviteEmail.ts; database: 20270101090000_invite_emails.sql.
 */
import type { InviteRelationshipType } from './inviteLink';

/** What send-invite-email answers with (HTTP 200). Every one comes with the link token. */
export type InviteEmailStatus = 'sent' | 'email_failed' | 'daily_limit' | 'global_limit' | 'not_emailed';

const STATUSES: InviteEmailStatus[] = ['sent', 'email_failed', 'daily_limit', 'global_limit', 'not_emailed'];

export interface SendInviteEmailResult {
  status: InviteEmailStatus;
  token: string;
}

export type SendInviteEmailOutcome =
  | { kind: 'ok'; result: SendInviteEmailResult }
  | { kind: 'error'; error: string };

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/** Reads the function's response. Anything unexpected counts as a server error. */
export function parseSendInviteEmailResponse(httpStatus: number, body: unknown): SendInviteEmailOutcome {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  if (httpStatus === 200) {
    const status = STATUSES.find(value => value === record.status);
    if (status && typeof record.token === 'string' && TOKEN_PATTERN.test(record.token)) {
      return { kind: 'ok', result: { status, token: record.token } };
    }
    return { kind: 'error', error: 'server_error' };
  }
  return { kind: 'error', error: typeof record.error === 'string' ? record.error : 'server_error' };
}

export interface InviteEmailMessage {
  text: string;
  /** True when the email didn't go out: the inviter should send the link by hand. */
  isWarning: boolean;
}

const SEND_BY_HAND = 'Send them this link yourself instead.';

/** Shown above the link after a 200. The address is only named when the email really went out. */
export function getInviteEmailMessage(status: InviteEmailStatus, email: string): InviteEmailMessage {
  switch (status) {
    case 'sent':
      return { text: `We emailed your invite to ${email}. You can also send them this link yourself.`, isWarning: false };
    case 'email_failed':
      return { text: `We couldn't send the email. ${SEND_BY_HAND}`, isWarning: true };
    case 'daily_limit':
      return { text: `You've reached today's limit for invite emails. ${SEND_BY_HAND}`, isWarning: true };
    case 'global_limit':
      return { text: `Invite emails are paused for today. ${SEND_BY_HAND}`, isWarning: true };
    case 'not_emailed':
      return { text: `We didn't email this address. ${SEND_BY_HAND}`, isWarning: true };
  }
}

/** Messages for the function's error codes (no link was created). */
export function getSendInviteEmailErrorMessage(error: string | null | undefined): string {
  switch (error) {
    case 'invalid_email':
      return 'Please enter a valid email address.';
    case 'own_email':
      return 'You cannot send an invitation to your own email address.';
    case 'invalid_type':
      return 'Choose who they are to you first.';
    case 'has_account':
      return 'This person just got an account. Try the invite again.';
    case 'already_invited':
      return 'You have already sent an invitation to this email address.';
    case 'link_limit':
      return "You've created a lot of invite links today. Please try again tomorrow.";
    case 'email_not_confirmed':
      return 'Confirm your email address first, then you can send invites.';
    case 'not_signed_in':
      return 'Please sign in again.';
    default:
      return 'Failed to send invite.';
  }
}

export interface InviteEmailRequest {
  email: string;
  relationshipType: InviteRelationshipType;
}

/** The opt-out token in the email: "<64 hex>.<64 hex>". Null when malformed. */
export function parseOptOutToken(value: string | string[] | null | undefined): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first !== 'string') return null;
  const token = first.trim().toLowerCase();
  return /^[0-9a-f]{64}\.[0-9a-f]{64}$/.test(token) ? token : null;
}
