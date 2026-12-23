// create-subscription-checkout: Stripe Checkout for the coaching subscription.
//
// POST { plan: 'monthly' | 'yearly', acceptedWithdrawalWaiver: true, returnOrigin?: string, resultId?: number }
//   (Authorization: Bearer <user JWT>)
// → 200 { url }            open it (web: same tab; native: in-app browser)
// → 409 { error: 'already_subscribed' }
// → 400 { error: 'consent_required' } without the withdrawal-waiver checkbox (stored in purchase_consents)
// → 401 / 400 / 502 / 500 { error }
//
// One subscription per user, one 7-day free trial per user (billing_customers.trial_used,
// or any earlier subscription with a trial). Checkout returns to
// <origin>/compatibility?subscription=success|cancel[&resultId=…].
//
// → 403 { error: 'subscriptions_disabled' } unless the secret SUBSCRIPTIONS_ENABLED is exactly "true".
//
// Secrets: SUBSCRIPTIONS_ENABLED, STRIPE_SECRET_KEY, STRIPE_SUB_MONTHLY_PRICE_ID, STRIPE_SUB_YEARLY_PRICE_ID,
// SITE_URL, optionally ALLOWED_RETURN_ORIGINS. SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
// are provided by Supabase.

// Deno npm: specifier (the repo's ESLint runs with Node resolution).
// eslint-disable-next-line import/no-unresolved
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { assertStripeTestMode, corsHeaders, json, requireEnv } from '../_shared/http.ts';
import { isSwitchOn } from '../_shared/featureFlags.ts';
import { getUserFromRequest, pickReturnOrigin, stripeRequest } from '../_shared/stripeApi.ts';
import { parseSubscriptionPlan } from '../_shared/subscriptionSync.ts';
import { CONSENT_VERSION, hasAcceptedWaiver, storePurchaseConsent } from '../_shared/consent.ts';

const TRIAL_DAYS = 7;

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, corsHeaders);

  // The coaching subscription is off unless the secret SUBSCRIPTIONS_ENABLED is exactly "true".
  // Checked before auth and before any Stripe call.
  if (!isSwitchOn(Deno.env.get('SUBSCRIPTIONS_ENABLED'))) return json({ error: 'subscriptions_disabled' }, 403, corsHeaders);

  try {
    assertStripeTestMode(requireEnv('STRIPE_SECRET_KEY'));
    const admin = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. The signed-in user and the plan.
    const user = await getUserFromRequest(admin, request);
    if (!user) return json({ error: 'not_signed_in' }, 401, corsHeaders);
    const body = await request.json().catch(() => ({}));
    if (!hasAcceptedWaiver(body)) return json({ error: 'consent_required' }, 400, corsHeaders);
    const acceptedAt = new Date().toISOString();
    const plan = parseSubscriptionPlan(body?.plan);
    if (!plan) return json({ error: 'invalid_plan' }, 400, corsHeaders);
    const priceId = requireEnv(plan === 'yearly' ? 'STRIPE_SUB_YEARLY_PRICE_ID' : 'STRIPE_SUB_MONTHLY_PRICE_ID');
    const resultId = Number(body?.resultId);
    const hasResult = Number.isSafeInteger(resultId) && resultId > 0;

    // 2. Not subscribed yet (one subscription per user).
    const { data: isSubscribed, error: subError } = await admin.rpc('has_coaching_subscription', { p_user_id: user.id });
    if (subError) throw subError;
    if (isSubscribed === true) return json({ error: 'already_subscribed' }, 409, corsHeaders);

    // 3. The user's Stripe customer (created once), and whether the trial is still free.
    const { data: existing, error: customerError } = await admin
      .from('billing_customers')
      .select('stripe_customer_id, trial_used')
      .eq('user_id', user.id)
      .maybeSingle();
    if (customerError) throw customerError;

    let customerId: string | null = existing?.stripe_customer_id ?? null;
    if (!customerId) {
      const form = new URLSearchParams();
      if (user.email) form.set('email', user.email);
      form.set('metadata[user_id]', user.id);
      const customer = await stripeRequest('POST', 'customers', form, `customer-${user.id}`);
      const { data: stored, error: storeError } = await admin.rpc('record_billing_customer', {
        p_user_id: user.id,
        p_customer_id: customer.id,
      });
      if (storeError) throw storeError;
      customerId = String(stored);
    }

    const { count: trialSubs, error: trialError } = await admin
      .from('subscriptions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .not('trial_end', 'is', null);
    if (trialError) throw trialError;
    const canTrial = existing?.trial_used !== true && (trialSubs ?? 0) === 0;

    // 4. The Checkout Session.
    const origin = pickReturnOrigin(body?.returnOrigin);
    const back = `${origin}/compatibility?${hasResult ? `resultId=${resultId}&` : ''}subscription=`;
    const form = new URLSearchParams();
    form.set('mode', 'subscription');
    form.set('customer', customerId);
    form.set('client_reference_id', user.id);
    form.set('success_url', `${back}success`);
    form.set('cancel_url', `${back}cancel`);
    form.set('line_items[0][price]', priceId);
    form.set('line_items[0][quantity]', '1');
    form.set('metadata[user_id]', user.id);
    form.set('metadata[withdrawal_waiver_accepted_at]', acceptedAt);
    form.set('metadata[withdrawal_waiver_version]', CONSENT_VERSION);
    form.set('subscription_data[metadata][user_id]', user.id);
    if (canTrial) form.set('subscription_data[trial_period_days]', String(TRIAL_DAYS));

    const session = await stripeRequest(
      'POST',
      'checkout/sessions',
      form,
      // One session per user + plan per minute if the button is tapped twice.
      `subscribe-${user.id}-${plan}-${Math.floor(Date.now() / 60000)}`
    );
    if (typeof session.url !== 'string' || typeof session.id !== 'string') return json({ error: 'stripe_error' }, 502, corsHeaders);

    // Keep the agreement with the purchase; without it the user doesn't get the URL.
    await storePurchaseConsent(admin, {
      user_id: user.id,
      kind: 'subscription',
      compatibility_result_id: hasResult ? resultId : null,
      stripe_checkout_session_id: session.id,
      accepted_at: acceptedAt,
    });

    return json({ url: session.url }, 200, corsHeaders);
  } catch (error) {
    console.error('create-subscription-checkout failed:', error);
    return json({ error: 'server_error' }, 500, corsHeaders);
  }
});
