/**
 * Coaching subscription: pure helpers shared by the Edge Functions (Deno) and Jest
 * (lib/__tests__/subscriptionSync-test.ts). No Deno or npm imports here.
 */

/** Stripe events the webhook syncs a subscription for. */
export const SUBSCRIPTION_EVENTS = new Set([
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'invoice.paid',
  'invoice.payment_succeeded',
  'invoice.payment_failed',
]);

export const SUBSCRIPTION_STATUSES = [
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
  'paused',
] as const;

export type SubscriptionPlan = 'monthly' | 'yearly';

/** Arguments of the SQL function record_subscription (without p_user_id). */
export interface SubscriptionRecord {
  p_customer_id: string;
  p_subscription_id: string;
  p_status: string;
  p_price_id: string | null;
  p_interval: 'month' | 'year' | null;
  p_current_period_end: string | null;
  p_cancel_at_period_end: boolean;
  p_trial_end: string | null;
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
}

function idOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  const object = asObject(value);
  return typeof object?.id === 'string' ? object.id : null;
}

function isoFromUnix(value: unknown): string | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? new Date(value * 1000).toISOString() : null;
}

/**
 * The subscription id an event is about: the subscription itself, an invoice's
 * subscription (older and newer API versions), or a subscription Checkout Session's.
 */
export function subscriptionIdFromEvent(event: unknown): string | null {
  const root = asObject(event);
  const type = typeof root?.type === 'string' ? root.type : '';
  const object = asObject(asObject(root?.data)?.object);
  if (!object) return null;
  if (type.startsWith('customer.subscription.')) return idOf(object.id);
  if (type.startsWith('invoice.')) {
    const details = asObject(asObject(object.parent)?.subscription_details);
    return idOf(object.subscription) ?? idOf(details?.subscription);
  }
  if (type === 'checkout.session.completed' && object.mode === 'subscription') return idOf(object.subscription);
  return null;
}

/**
 * Maps a Stripe subscription object to record_subscription's arguments, or null when
 * it isn't usable. current_period_end moved to the items in newer API versions.
 */
export function subscriptionRecordFromStripe(subscription: unknown): SubscriptionRecord | null {
  const sub = asObject(subscription);
  if (!sub) return null;
  const id = idOf(sub.id);
  const customer = idOf(sub.customer);
  const status = sub.status;
  if (!id?.startsWith('sub_') || !customer?.startsWith('cus_')) return null;
  if (typeof status !== 'string' || !(SUBSCRIPTION_STATUSES as readonly string[]).includes(status)) return null;
  const items = asObject(sub.items);
  const firstItem = Array.isArray(items?.data) ? asObject(items.data[0]) : null;
  const price = asObject(firstItem?.price);
  const interval = asObject(price?.recurring)?.interval;
  return {
    p_customer_id: customer,
    p_subscription_id: id,
    p_status: status,
    p_price_id: typeof price?.id === 'string' ? price.id : null,
    p_interval: interval === 'month' || interval === 'year' ? interval : null,
    p_current_period_end: isoFromUnix(sub.current_period_end) ?? isoFromUnix(firstItem?.current_period_end),
    p_cancel_at_period_end: sub.cancel_at_period_end === true || typeof sub.cancel_at === 'number',
    p_trial_end: isoFromUnix(sub.trial_end),
  };
}

/** The user a subscription belongs to, from the metadata the checkout function sets. */
export function userIdFromSubscription(subscription: unknown): string | null {
  const metadata = asObject(asObject(subscription)?.metadata);
  const userId = metadata?.user_id;
  return typeof userId === 'string' && /^[0-9a-f-]{36}$/i.test(userId) ? userId : null;
}

export function parseSubscriptionPlan(value: unknown): SubscriptionPlan | null {
  return value === 'monthly' || value === 'yearly' ? value : null;
}
