/** Pure helpers for the sign-up screen (Supabase answers, resend, confirmation redirect). */

export type SignUpOutcome = 'error' | 'alreadyRegistered' | 'signedIn' | 'needsEmailConfirmation';

interface SignUpResponseLike {
  error: { message?: string } | null | undefined;
  user: { identities?: unknown[] | null } | null | undefined;
  session: unknown;
}

/**
 * With "Confirm email" on, signing up with an email that already has a confirmed account does not
 * fail: Supabase answers 200 with an obfuscated user whose `identities` array is empty (so it
 * doesn't reveal which emails exist) and sends no email. An unconfirmed account gets a normal user
 * with identities, and a fresh confirmation email.
 */
export function classifySignUp(response: SignUpResponseLike): SignUpOutcome {
  const message = response.error?.message ?? '';
  if (response.error) {
    return /already (been )?registered/i.test(message) ? 'alreadyRegistered' : 'error';
  }
  if (Array.isArray(response.user?.identities) && response.user.identities.length === 0) {
    return 'alreadyRegistered';
  }
  return response.session ? 'signedIn' : 'needsEmailConfirmation';
}

/** Where the confirmation link sends people: the sign-in screen with a notice. Must be in Supabase's Redirect URLs. */
export function getEmailConfirmationRedirect(origin: string): string {
  return `${origin.replace(/\/+$/, '')}/login?confirmed=1`;
}

export const RESEND_COOLDOWN_SECONDS = 60;

/** Seconds left before "Resend email" works again (Supabase limits it to one per minute). */
export function getResendCooldownRemaining(lastSentAt: number | null, now: number = Date.now()): number {
  if (lastSentAt === null) return 0;
  return Math.max(0, Math.ceil((lastSentAt + RESEND_COOLDOWN_SECONDS * 1000 - now) / 1000));
}

export function buildResendRequest(supabaseUrl: string, anonKey: string, email: string, redirectTo: string) {
  const url = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/resend?redirect_to=${encodeURIComponent(redirectTo)}`;
  return {
    url,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey },
      body: JSON.stringify({ type: 'signup', email: email.trim() }),
    },
  };
}

/** Prefills the sign-in screen: only plain strings, trimmed. */
export function readLoginParams(params: { email?: unknown; confirmed?: unknown }): { email: string; confirmed: boolean } {
  const email = typeof params.email === 'string' ? params.email.trim() : '';
  return { email, confirmed: params.confirmed === '1' };
}
