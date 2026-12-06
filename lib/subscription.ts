/**
 * Coaching subscription (pure). Data access: lib/supabase/subscription.ts.
 * Enforcement: supabase/migrations/20261206100000_subscriptions.sql (entitled = status
 * active or trialing). Prices here are labels only: Stripe prices decide what is charged.
 */

export type SubscriptionPlan = 'monthly' | 'yearly';

/** Change the prices here only (and the Stripe prices, see docs/payments-setup.md). */
const SUBSCRIPTION_AMOUNTS: Record<SubscriptionPlan, string> = {
  monthly: '€6.99',
  yearly: '€69.99',
};

function priceLabels(plan: SubscriptionPlan, period: string): { label: string; perLabel: string } {
  const label = SUBSCRIPTION_AMOUNTS[plan];
  return { label, perLabel: `${label} / ${period}` };
}

export const SUBSCRIPTION_PRICES: Record<SubscriptionPlan, { label: string; perLabel: string }> = {
  monthly: priceLabels('monthly', 'month'),
  yearly: priceLabels('yearly', 'year'),
};
export const SUBSCRIPTION_TRIAL_DAYS = 7;

export interface MySubscription {
  isActive: boolean;
  status: string | null;
  interval: 'month' | 'year' | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  trialEnd: string | null;
  hasBillingAccount: boolean;
  trialUsed: boolean;
}

export const NO_SUBSCRIPTION: MySubscription = {
  isActive: false,
  status: null,
  interval: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  trialEnd: null,
  hasBillingAccount: false,
  trialUsed: false,
};

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** get_my_subscription() → MySubscription (anything unexpected reads as "not subscribed"). */
export function parseSubscription(data: unknown): MySubscription {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return NO_SUBSCRIPTION;
  const value = data as Record<string, unknown>;
  const interval = value.interval === 'month' || value.interval === 'year' ? value.interval : null;
  return {
    isActive: value.is_active === true,
    status: asText(value.status),
    interval,
    currentPeriodEnd: asText(value.current_period_end),
    cancelAtPeriodEnd: value.cancel_at_period_end === true,
    trialEnd: asText(value.trial_end),
    hasBillingAccount: value.has_billing_account === true,
    trialUsed: value.trial_used === true,
  };
}

function formatDay(iso: string | null, locale?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(locale ?? 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** One line for the Account menu. */
export function describeSubscription(sub: MySubscription, locale?: string): string {
  const periodEnd = formatDay(sub.currentPeriodEnd, locale);
  if (sub.isActive && sub.status === 'trialing') {
    const trialEnd = formatDay(sub.trialEnd ?? sub.currentPeriodEnd, locale);
    if (sub.cancelAtPeriodEnd) return trialEnd ? `Free trial, ends ${trialEnd}` : 'Free trial, cancelled';
    return trialEnd ? `Free trial until ${trialEnd}` : 'Free trial';
  }
  if (sub.isActive) {
    const plan = sub.interval === 'year' ? 'Yearly' : sub.interval === 'month' ? 'Monthly' : 'Active';
    if (sub.cancelAtPeriodEnd) return periodEnd ? `${plan}, ends ${periodEnd}` : `${plan}, cancelled`;
    return periodEnd ? `${plan}, renews ${periodEnd}` : plan;
  }
  if (sub.status === 'past_due' || sub.status === 'unpaid') return 'Payment problem: update your card';
  if (sub.status === 'canceled' || sub.status === 'incomplete_expired') return 'Ended';
  return 'Not subscribed';
}

/** Return URL query: `?subscription=success|cancel`. */
export function parseSubscriptionReturn(value: string | string[] | null | undefined): 'success' | 'cancel' | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first === 'success' || first === 'cancel' ? first : null;
}
