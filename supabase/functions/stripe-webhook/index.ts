// stripe-webhook: records paid match unlocks.
//
// Stripe → POST with the Stripe-Signature header. Deploy with --no-verify-jwt (Stripe
// sends no Supabase JWT); the Stripe signature is the authentication.
// Handles checkout.session.completed (and async_payment_succeeded) for paid sessions:
// record_match_unlock() inserts into match_unlocks, idempotent on the session id.
//
// Secrets: STRIPE_WEBHOOK_SECRET (whsec_…). SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are
// provided by Supabase.

// Deno npm: specifier (the repo's ESLint runs with Node resolution).
// eslint-disable-next-line import/no-unresolved
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { json, requireEnv } from '../_shared/http.ts';
import { verifyStripeSignature } from '../_shared/stripeSignature.ts';

const HANDLED_EVENTS = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);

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

  if (!HANDLED_EVENTS.has(event?.type)) return json({ received: true, ignored: event?.type ?? null });

  const session = event.data?.object ?? {};
  if (event.livemode && Deno.env.get('STRIPE_ALLOW_LIVE') !== 'true') {
    console.warn('Ignoring a live-mode event: test mode only.', event.id);
    return json({ received: true, ignored: 'livemode' });
  }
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

  const admin = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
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
