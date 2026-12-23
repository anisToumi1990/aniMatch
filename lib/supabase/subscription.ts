import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from './index';
import { SHOW_COACHING_SUBSCRIPTION } from '@/constants/Config';
import { MySubscription, SubscriptionPlan, parseSubscription } from '@/lib/subscription';

/** The signed-in user's subscription (RPC get_my_subscription). */
export async function fetchMySubscription(): Promise<MySubscription> {
  const { data, error } = await supabase.rpc('get_my_subscription');
  if (error) throw error;
  return parseSubscription(data);
}

export class AlreadySubscribedError extends Error {
  constructor() {
    super('You already have a subscription.');
    this.name = 'AlreadySubscribedError';
  }
}

export class SubscriptionsUnavailableError extends Error {
  constructor() {
    super('Coaching is not available yet.');
    this.name = 'SubscriptionsUnavailableError';
  }
}

/** POST to an Edge Function with the signed-in user's JWT. */
export async function callFunction(name: string, body: Record<string, unknown>): Promise<{ status: number; body: any }> {
  const accessToken = supabase.auth.session()?.access_token;
  if (!accessToken) throw new Error('Please sign in again.');
  const response = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

/**
 * Stripe Checkout for the subscription (Edge Function create-subscription-checkout).
 * Comes back to /compatibility?subscription=success|cancel (with resultId when given).
 */
export async function createSubscriptionCheckout(
  plan: SubscriptionPlan,
  returnOrigin?: string,
  resultId?: number | string | null,
  hasAcceptedWithdrawalWaiver = false
): Promise<string> {
  // Flag off: no subscription checkout can start from the app (the function refuses too).
  if (!SHOW_COACHING_SUBSCRIPTION) throw new SubscriptionsUnavailableError();
  // The checkbox is required before payment; the function refuses without it too.
  if (!hasAcceptedWithdrawalWaiver) throw new Error('Please tick the box to continue.');
  const { status, body } = await callFunction('create-subscription-checkout', {
    plan,
    returnOrigin,
    resultId: resultId ? Number(resultId) : undefined,
    acceptedWithdrawalWaiver: true,
  });
  if (status === 409 && body?.error === 'already_subscribed') throw new AlreadySubscribedError();
  if (status !== 200 || typeof body?.url !== 'string') throw new Error(`Checkout could not start (${body?.error ?? status}).`);
  return body.url;
}

/** Stripe Customer Portal ("Manage subscription", Edge Function create-portal-session). */
export async function createPortalSession(returnOrigin?: string): Promise<string> {
  if (!SHOW_COACHING_SUBSCRIPTION) throw new SubscriptionsUnavailableError();
  const { status, body } = await callFunction('create-portal-session', { returnOrigin });
  if (status !== 200 || typeof body?.url !== 'string') throw new Error(`Portal could not open (${body?.error ?? status}).`);
  return body.url;
}
