// delete-account: deletes the caller's account (required by Apple).
//
// POST { confirm: 'DELETE' }  (Authorization: Bearer <user JWT>)
// → 200 { deleted: true, subscriptionCancelled, partnersNotified, emailSent }
// → 400 { error: 'confirmation_required' }
// → 401 { error: 'not_signed_in' }        (also once the account is already deleted)
// → 502 { error: 'stripe_cancel_failed' } nothing was deleted, safe to retry
// → 500 { error: 'delete_failed' }        nothing was deleted (one transaction), safe to retry
// → 500 { error: 'auth_delete_failed' }   data deleted, login not yet: a retry finishes it
//
// Order, so a failure never leaves a half-deleted account:
//   1. cancel open Stripe subscriptions immediately (no proration, no refund). Stripe keeps
//      its own records. If this fails, stop before deleting anything.
//   2. public.delete_account_data(user): all app data + account_deleted notifications to
//      the people they matched with, in one transaction (all or nothing).
//   3. auth.admin.deleteUser(user). On a retry step 2 finds nothing left, notifies nobody.
//   4. confirmation email via Resend. A failure is only logged; the deletion stands.
//
// Secrets: STRIPE_SECRET_KEY (only used when the user has a Stripe customer), RESEND_API_KEY,
// optionally ACCOUNT_EMAIL_FROM (default "AniMatch Aura <noreply@animatchaura.com>").
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

// Deno npm: specifier (the repo's ESLint runs with Node resolution).
// eslint-disable-next-line import/no-unresolved
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { assertStripeTestMode, corsHeaders, json, requireEnv } from '../_shared/http.ts';
import { getUserFromRequest, stripeRequest } from '../_shared/stripeApi.ts';
import { DELETE_CONFIRMATION, buildAccountDeletedEmail, subscriptionIdsToCancel } from '../_shared/accountDeletion.ts';

const DEFAULT_FROM = 'AniMatch Aura <noreply@animatchaura.com>';

/** Stripe customers we know for the user (billing_customers + any subscription row). */
// deno-lint-ignore no-explicit-any
async function stripeCustomerIds(admin: any, userId: string): Promise<string[]> {
  const [customers, subscriptions] = await Promise.all([
    admin.from('billing_customers').select('stripe_customer_id').eq('user_id', userId),
    admin.from('subscriptions').select('stripe_customer_id').eq('user_id', userId),
  ]);
  if (customers.error) throw customers.error;
  if (subscriptions.error) throw subscriptions.error;
  const ids = [...(customers.data ?? []), ...(subscriptions.data ?? [])]
    .map((row: { stripe_customer_id?: string | null }) => row.stripe_customer_id)
    .filter((id: unknown): id is string => typeof id === 'string' && id.startsWith('cus_'));
  return [...new Set(ids)];
}

/**
 * Cancels every open subscription of these customers, asking Stripe (not our table, which
 * a late webhook could have left stale). Returns how many were cancelled.
 */
async function cancelSubscriptions(customerIds: string[]): Promise<number> {
  if (customerIds.length === 0) return 0;
  assertStripeTestMode(requireEnv('STRIPE_SECRET_KEY'));
  let cancelled = 0;
  for (const customerId of customerIds) {
    const list = await stripeRequest(
      'GET',
      `subscriptions?customer=${encodeURIComponent(customerId)}&status=all&limit=100`
    );
    for (const subscriptionId of subscriptionIdsToCancel(list)) {
      // DELETE = cancel now. invoice_now / prorate default to false: no refund, no final invoice.
      await stripeRequest(
        'DELETE',
        `subscriptions/${encodeURIComponent(subscriptionId)}`,
        undefined,
        `delete-account-cancel-${subscriptionId}`
      );
      cancelled += 1;
    }
  }
  return cancelled;
}

async function sendConfirmationEmail(to: string, firstName: string | null, wasSubscriptionCancelled: boolean): Promise<boolean> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) {
    console.error('delete-account: RESEND_API_KEY is not set, no confirmation email sent');
    return false;
  }
  const email = buildAccountDeletedEmail({ firstName, wasSubscriptionCancelled });
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: Deno.env.get('ACCOUNT_EMAIL_FROM') || DEFAULT_FROM,
        to: [to],
        subject: email.subject,
        html: email.html,
        text: email.text,
      }),
    });
    if (!response.ok) {
      console.error('delete-account: Resend refused the email', response.status, await response.text().catch(() => ''));
      return false;
    }
    return true;
  } catch (error) {
    console.error('delete-account: confirmation email failed', error);
    return false;
  }
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, corsHeaders);

  let admin;
  let user;
  try {
    admin = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    user = await getUserFromRequest(admin, request);
  } catch (error) {
    console.error('delete-account: setup failed', error);
    return json({ error: 'server_error' }, 500, corsHeaders);
  }
  if (!user) return json({ error: 'not_signed_in' }, 401, corsHeaders);

  const body = await request.json().catch(() => ({}));
  if (body?.confirm !== DELETE_CONFIRMATION) return json({ error: 'confirmation_required' }, 400, corsHeaders);

  // 1. Stripe first: if it fails, nothing is deleted and the user can retry.
  let cancelledCount: number;
  try {
    cancelledCount = await cancelSubscriptions(await stripeCustomerIds(admin, user.id));
  } catch (error) {
    console.error('delete-account: could not cancel subscriptions for', user.id, error);
    return json({ error: 'stripe_cancel_failed' }, 502, corsHeaders);
  }

  // 2. All app data, in one transaction.
  const { data: deletion, error: deleteError } = await admin.rpc('delete_account_data', { p_user_id: user.id });
  if (deleteError) {
    console.error('delete-account: delete_account_data failed for', user.id, deleteError);
    return json({ error: 'delete_failed' }, 500, corsHeaders);
  }

  // 3. The login itself. "Not found" means a parallel call already did it.
  const { error: authError } = await admin.auth.admin.deleteUser(user.id);
  if (authError && authError.status !== 404) {
    console.error('delete-account: auth deleteUser failed for', user.id, authError);
    return json({ error: 'auth_delete_failed' }, 500, corsHeaders);
  }

  // 4. Confirmation email: never undoes the deletion.
  const email = user.email ?? deletion?.email ?? null;
  const emailSent = email
    ? await sendConfirmationEmail(email, deletion?.first_name ?? null, cancelledCount > 0)
    : false;

  console.log('delete-account: deleted', user.id, { cancelledCount, partnersNotified: deletion?.partners_notified, emailSent });
  return json(
    {
      deleted: true,
      subscriptionCancelled: cancelledCount > 0,
      partnersNotified: deletion?.partners_notified ?? 0,
      emailSent,
    },
    200,
    corsHeaders
  );
});
