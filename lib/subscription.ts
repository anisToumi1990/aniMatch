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

export type SubscriptionCardKind = 'trial' | 'active' | 'ending' | 'past_due' | 'none';

export interface SubscriptionCard {
  kind: SubscriptionCardKind;
  /** Main line, e.g. "Free trial: 5 days left" or "Monthly plan · renews 6 Jan 2027". */
  title: string;
  /** Trial only: share of the trial already used, 0-1 (for the progress bar). */
  trialProgress: number | null;
  /** "Manage subscription" (Stripe portal): needs a billing account. */
  canManage: boolean;
  /** "Upgrade to Coaching" (opens the paywall). */
  canUpgrade: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function trialDaysLeft(trialEnd: Date, now: Date): number {
  return Math.max(0, Math.ceil((trialEnd.getTime() - now.getTime()) / DAY_MS));
}

function toDate(iso: string | null): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** What the Account menu's subscription card shows. */
export function getSubscriptionCard(sub: MySubscription, now: Date = new Date(), locale?: string): SubscriptionCard {
  const base = { trialProgress: null, canManage: sub.hasBillingAccount, canUpgrade: false };
  const isTrial = sub.status === 'trialing';
  const endIso = isTrial ? sub.trialEnd ?? sub.currentPeriodEnd : sub.currentPeriodEnd;

  if (sub.isActive && sub.cancelAtPeriodEnd) {
    const ends = formatDay(endIso, locale);
    return { ...base, kind: 'ending', title: ends ? `Ends ${ends}` : 'Cancelled' };
  }
  if (sub.isActive && isTrial) {
    const trialEnd = toDate(endIso);
    if (!trialEnd) return { ...base, kind: 'trial', title: 'Free trial' };
    const daysLeft = trialDaysLeft(trialEnd, now);
    const msLeft = Math.max(0, trialEnd.getTime() - now.getTime());
    const trialProgress = Math.min(1, Math.max(0, 1 - msLeft / (SUBSCRIPTION_TRIAL_DAYS * DAY_MS)));
    const title =
      daysLeft === 0 ? 'Free trial: ends today' : `Free trial: ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;
    return { ...base, kind: 'trial', title, trialProgress };
  }
  if (sub.isActive) {
    const plan = sub.interval === 'year' ? 'Yearly plan' : sub.interval === 'month' ? 'Monthly plan' : 'Coaching';
    const renews = formatDay(endIso, locale);
    return { ...base, kind: 'active', title: renews ? `${plan} · renews ${renews}` : plan };
  }
  if (sub.status === 'past_due' || sub.status === 'unpaid') {
    return { ...base, kind: 'past_due', title: 'Payment issue – update your card' };
  }
  return { ...base, kind: 'none', title: 'Every match unlocked, plus a 2-week plan for each one.', canManage: false, canUpgrade: true };
}

/** Return URL query: `?subscription=success|cancel`. */
export function parseSubscriptionReturn(value: string | string[] | null | undefined): 'success' | 'cancel' | null {
  const first = Array.isArray(value) ? value[0] : value;
  return first === 'success' || first === 'cancel' ? first : null;
}
