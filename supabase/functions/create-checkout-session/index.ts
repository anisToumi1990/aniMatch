// create-checkout-session: Stripe Checkout for unlocking one match (€1.99, one-time).
//
// POST { resultId: number, acceptedWithdrawalWaiver: true, returnOrigin?: string }
//   (Authorization: Bearer <user JWT>)
// → 200 { url }            open it (web: same tab; native: in-app browser)
// → 409 { error: 'already_unlocked' }
// → 400 { error: 'consent_required' } without the withdrawal-waiver checkbox (stored in purchase_consents)
// → 401 / 403 / 404 / 400 / 500 { error }
//
// → 503 { error: 'payments_paused' } unless the secret PAYMENTS_ENABLED is exactly "true"
//
// Secrets (supabase secrets set …): PAYMENTS_ENABLED, STRIPE_SECRET_KEY, SITE_URL, and optionally
// STRIPE_PRICE_ID (else MATCH_UNLOCK_AMOUNT_CENTS, default 199, in EUR) and
// ALLOWED_RETURN_ORIGINS (comma-separated, e.g. http://localhost:8081).
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

// Deno npm: specifier (the repo's ESLint runs with Node resolution).
// eslint-disable-next-line import/no-unresolved
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { assertStripeTestMode, corsHeaders, json, requireEnv } from '../_shared/http.ts';
import { isSwitchOn } from '../_shared/featureFlags.ts';
import { CONSENT_VERSION, hasAcceptedWaiver, storePurchaseConsent } from '../_shared/consent.ts';

const DEFAULT_AMOUNT_CENTS = 199;
const CURRENCY = 'eur';

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** The web app origin to come back to: the caller's, if allowed, else SITE_URL. */
function pickReturnOrigin(requested: unknown): string {
  const siteUrl = trimSlash(requireEnv('SITE_URL'));
  const allowed = new Set(
    [siteUrl, ...(Deno.env.get('ALLOWED_RETURN_ORIGINS') ?? '').split(',')]
      .map(origin => trimSlash(origin.trim()))
      .filter(Boolean)
  );
  if (typeof requested === 'string' && allowed.has(trimSlash(requested))) return trimSlash(requested);
  return siteUrl;
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, corsHeaders);

  // Kill switch: only the exact value "true" allows payments. Checked before any Stripe call.
  // (The stripe-webhook is never blocked, so payments already in flight still unlock.)
  if (!isSwitchOn(Deno.env.get('PAYMENTS_ENABLED'))) return json({ error: 'payments_paused' }, 503, corsHeaders);

  try {
    const stripeKey = requireEnv('STRIPE_SECRET_KEY');
    assertStripeTestMode(stripeKey);

    const admin = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. The signed-in user.
    const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'not_signed_in' }, 401, corsHeaders);
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    const user = userData?.user;
    if (userError || !user) return json({ error: 'not_signed_in' }, 401, corsHeaders);

    // 2. The match: must exist and include the user.
    const body = await request.json().catch(() => ({}));
    if (!hasAcceptedWaiver(body)) return json({ error: 'consent_required' }, 400, corsHeaders);
    const acceptedAt = new Date().toISOString();
    const resultId = Number(body?.resultId);
    if (!Number.isSafeInteger(resultId) || resultId <= 0) return json({ error: 'invalid_result_id' }, 400, corsHeaders);

    const { data: match, error: matchError } = await admin
      .from('compatibility_results')
      .select('id, user_a_id, user_b_id')
      .eq('id', resultId)
      .maybeSingle();
    if (matchError) throw matchError;
    if (!match) return json({ error: 'not_found' }, 404, corsHeaders);
    if (match.user_a_id !== user.id && match.user_b_id !== user.id) return json({ error: 'forbidden' }, 403, corsHeaders);

    // 3. Not unlocked yet.
    const { count, error: unlockError } = await admin
      .from('match_unlocks')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('compatibility_result_id', resultId);
    if (unlockError) throw unlockError;
    if ((count ?? 0) > 0) return json({ error: 'already_unlocked' }, 409, corsHeaders);
    // Subscribers have every match unlocked: nothing to buy.
    const { data: isSubscribed, error: subError } = await admin.rpc('has_coaching_subscription', { p_user_id: user.id });
    if (subError) throw subError;
    if (isSubscribed === true) return json({ error: 'already_unlocked' }, 409, corsHeaders);

    // 4. The Checkout Session.
    const origin = pickReturnOrigin(body?.returnOrigin);
    const matchUrl = `${origin}/compatibility?resultId=${resultId}`;
    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('success_url', `${matchUrl}&checkout=success&session_id={CHECKOUT_SESSION_ID}`);
    form.set('cancel_url', `${matchUrl}&checkout=cancel`);
    form.set('client_reference_id', user.id);
    if (user.email) form.set('customer_email', user.email);
    form.set('line_items[0][quantity]', '1');
    const priceId = Deno.env.get('STRIPE_PRICE_ID');
    if (priceId) {
      form.set('line_items[0][price]', priceId);
    } else {
      const amount = Number(Deno.env.get('MATCH_UNLOCK_AMOUNT_CENTS') ?? DEFAULT_AMOUNT_CENTS);
      form.set('line_items[0][price_data][currency]', CURRENCY);
      form.set('line_items[0][price_data][unit_amount]', String(amount));
      form.set('line_items[0][price_data][product_data][name]', 'AniMatch Aura match details');
    }
    form.set('metadata[user_id]', user.id);
    form.set('metadata[compatibility_result_id]', String(resultId));
    form.set('metadata[withdrawal_waiver_accepted_at]', acceptedAt);
    form.set('metadata[withdrawal_waiver_version]', CONSENT_VERSION);
    form.set('payment_intent_data[metadata][user_id]', user.id);
    form.set('payment_intent_data[metadata][compatibility_result_id]', String(resultId));

    const stripeResponse = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        // One session per user + match per minute if the button is tapped twice.
        'Idempotency-Key': `unlock-${user.id}-${resultId}-${Math.floor(Date.now() / 60000)}`,
      },
      body: form,
    });
    const session = await stripeResponse.json();
    if (!stripeResponse.ok || typeof session?.url !== 'string') {
      console.error('Stripe error creating checkout session:', session?.error ?? session);
      return json({ error: 'stripe_error' }, 502, corsHeaders);
    }

    // Keep the agreement with the purchase; without it the user doesn't get the URL.
    await storePurchaseConsent(admin, {
      user_id: user.id,
      kind: 'match_unlock',
      compatibility_result_id: resultId,
      stripe_checkout_session_id: String(session.id),
      accepted_at: acceptedAt,
    });

    return json({ url: session.url }, 200, corsHeaders);
  } catch (error) {
    console.error('create-checkout-session failed:', error);
    return json({ error: 'server_error' }, 500, corsHeaders);
  }
});
