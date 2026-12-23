// create-portal-session: Stripe Customer Portal for "Manage subscription".
//
// POST { returnOrigin?: string }  (Authorization: Bearer <user JWT>)
// → 200 { url }
// → 404 { error: 'no_billing_account' }   the user never started a subscription
// → 401 / 500 { error }
//
// The portal itself (cancel, switch plan, payment method, invoices) is configured in
// Stripe: docs/payments-setup.md. Secrets: STRIPE_SECRET_KEY, SITE_URL, optionally
// ALLOWED_RETURN_ORIGINS.

// Deno npm: specifier (the repo's ESLint runs with Node resolution).
// eslint-disable-next-line import/no-unresolved
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { assertStripeTestMode, corsHeaders, json, requireEnv } from '../_shared/http.ts';
import { isSwitchOn } from '../_shared/featureFlags.ts';
import { getUserFromRequest, pickReturnOrigin, stripeRequest } from '../_shared/stripeApi.ts';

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

    const user = await getUserFromRequest(admin, request);
    if (!user) return json({ error: 'not_signed_in' }, 401, corsHeaders);

    const { data: customer, error } = await admin
      .from('billing_customers')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    if (!customer?.stripe_customer_id) return json({ error: 'no_billing_account' }, 404, corsHeaders);

    const body = await request.json().catch(() => ({}));
    const form = new URLSearchParams();
    form.set('customer', customer.stripe_customer_id);
    form.set('return_url', `${pickReturnOrigin(body?.returnOrigin)}/`);
    const session = await stripeRequest('POST', 'billing_portal/sessions', form);
    if (typeof session.url !== 'string') return json({ error: 'stripe_error' }, 502, corsHeaders);
    return json({ url: session.url }, 200, corsHeaders);
  } catch (error) {
    console.error('create-portal-session failed:', error);
    return json({ error: 'server_error' }, 500, corsHeaders);
  }
});
