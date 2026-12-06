// stripe-webhook: records paid match unlocks and syncs coaching subscriptions.
//
// Stripe → POST with the Stripe-Signature header. Deploy with --no-verify-jwt (Stripe
// sends no Supabase JWT); the Stripe signature is the authentication.
// Handles checkout.session.completed (and async_payment_succeeded) for paid sessions:
// record_match_unlock() inserts into match_unlocks, idempotent on the session id.
// Subscriptions: customer.subscription.created/updated/deleted/paused/resumed, invoice.paid /
// payment_succeeded / payment_failed and subscription Checkout → the subscription is fetched
// from Stripe and stored with record_subscription() (needs STRIPE_SECRET_KEY too).
//
// Secrets: STRIPE_WEBHOOK_SECRET (whsec_…). SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are
// provided by Supabase.

// Deno npm: specifier (the repo's ESLint runs with Node resolution).
// eslint-disable-next-line import/no-unresolved
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { json, requireEnv } from '../_shared/http.ts';
import { verifyStripeSignature } from '../_shared/stripeSignature.ts';
import { stripeRequest } from '../_shared/stripeApi.ts';
import {
  SUBSCRIPTION_EVENTS,
  subscriptionIdFromEvent,
  subscriptionRecordFromStripe,
  userIdFromSubscription,
} from '../_shared/subscriptionSync.ts';

const HANDLED_EVENTS = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);

function adminClient() {
  return createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Stores a subscription's current state. It's re-fetched from Stripe rather than read
 * from the event, so events arriving out of order can't store an older state.
 */
async function syncSubscription(subscriptionId: string, eventId: string): Promise<Response> {
  let subscription;
  try {
    subscription = await stripeRequest('GET', `subscriptions/${encodeURIComponent(subscriptionId)}`);
  } catch (error) {
    console.error('Could not fetch subscription', subscriptionId, 'for event', eventId, error);
    return json({ error: 'fetch_failed' }, 500);
  }
  const record = subscriptionRecordFromStripe(subscription);
  if (!record) {
    console.warn('Unusable subscription object', subscriptionId);
    return json({ received: true, ignored: 'invalid_subscription' });
  }

  const admin = adminClient();
  let userId = userIdFromSubscription(subscription);
  if (!userId) {
    // Created outside our Checkout: find the user by their Stripe customer.
    const { data, error } = await admin
      .from('billing_customers')
      .select('user_id')
      .eq('stripe_customer_id', record.p_customer_id)
      .maybeSingle();
    if (error) {
      console.error('Customer lookup failed', record.p_customer_id, error);
      return json({ error: 'lookup_failed' }, 500);
    }
    userId = data?.user_id ?? null;
  }
  if (!userId) {
    console.warn('Subscription without a known user', subscriptionId);
    return json({ received: true, ignored: 'unknown_user' });
  }

  const { error } = await admin.rpc('record_subscription', { p_user_id: userId, ...record });
  if (error) {
    if (error.code === '42501' || error.code === '22023') {
      console.error('Subscription refused', subscriptionId, error.message);
      return json({ received: true, ignored: 'refused' });
    }
    console.error('Could not record subscription', subscriptionId, error);
    return json({ error: 'record_failed' }, 500);
  }
  return json({ received: true, subscription: subscriptionId, status: record.p_status });
}

Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  // The raw body, exactly as sent: the signature is over these bytes.
  const payload = await request.text();
  const check = await verifyStripeSignature(
    payload,
    request.headers.get('Stripe-Signature'),
    requireEnv('STRIPE_WEBHOOK_SECRET')
  );
  if (check !== 'valid') {
    console.warn('Rejected webhook, signature:', check);
    return json({ error: 'invalid_signature' }, 400);
  }

  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }

  if (event?.livemode && Deno.env.get('STRIPE_ALLOW_LIVE') !== 'true') {
    console.warn('Ignoring a live-mode event: test mode only.', event.id);
    return json({ received: true, ignored: 'livemode' });
  }

  // Coaching subscription: subscription / invoice events and subscription Checkout.
  const subscriptionId = SUBSCRIPTION_EVENTS.has(event?.type) || event?.data?.object?.mode === 'subscription'
    ? subscriptionIdFromEvent(event)
    : null;
  if (subscriptionId) return syncSubscription(subscriptionId, event.id);
  if (SUBSCRIPTION_EVENTS.has(event?.type)) return json({ received: true, ignored: 'no_subscription' });

  if (!HANDLED_EVENTS.has(event?.type)) return json({ received: true, ignored: event?.type ?? null });

  const session = event.data?.object ?? {};
  // completed with an async method (e.g. SEPA) isn't paid yet: async_payment_succeeded follows.
  if (session.mode !== 'payment' || session.payment_status !== 'paid') {
    return json({ received: true, ignored: `payment_status:${session.payment_status}` });
  }

  const userId = session.metadata?.user_id;
  const resultId = Number(session.metadata?.compatibility_result_id);
  if (typeof userId !== 'string' || !Number.isSafeInteger(resultId) || typeof session.id !== 'string') {
    // Not one of ours (or tampered): nothing to retry.
    console.warn('Checkout session without match metadata:', session.id);
    return json({ received: true, ignored: 'no_metadata' });
  }

  const admin = adminClient();
  const { data: inserted, error } = await admin.rpc('record_match_unlock', {
    p_user_id: userId,
    p_result_id: resultId,
    p_session_id: session.id,
    p_amount: session.amount_total,
    p_currency: session.currency,
  });

  if (error) {
    // 42501 = the user isn't in that match: retrying won't help.
    if (error.code === '42501') {
      console.error('Unlock refused for session', session.id, error.message);
      return json({ received: true, ignored: 'not_in_match' });
    }
    // Anything else (database down…): 500 so Stripe retries.
    console.error('Could not record unlock for session', session.id, error);
    return json({ error: 'record_failed' }, 500);
  }

  return json({ received: true, inserted: inserted === true });
});
