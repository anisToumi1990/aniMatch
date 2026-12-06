import { NO_SUBSCRIPTION, describeSubscription, parseSubscription, parseSubscriptionReturn } from '../subscription';
import {
  subscriptionIdFromEvent,
  subscriptionRecordFromStripe,
  userIdFromSubscription,
} from '../../supabase/functions/_shared/subscriptionSync';

describe('parseSubscription', () => {
  it('reads get_my_subscription()', () => {
    expect(
      parseSubscription({
        is_active: true,
        status: 'trialing',
        interval: 'year',
        current_period_end: '2026-12-13T10:00:00Z',
        cancel_at_period_end: false,
        trial_end: '2026-12-13T10:00:00Z',
        has_billing_account: true,
        trial_used: true,
      })
    ).toEqual({
      isActive: true,
      status: 'trialing',
      interval: 'year',
      currentPeriodEnd: '2026-12-13T10:00:00Z',
      cancelAtPeriodEnd: false,
      trialEnd: '2026-12-13T10:00:00Z',
      hasBillingAccount: true,
      trialUsed: true,
    });
  });

  it('treats anything unexpected as not subscribed', () => {
    expect(parseSubscription(null)).toEqual(NO_SUBSCRIPTION);
    expect(parseSubscription([1])).toEqual(NO_SUBSCRIPTION);
  });
});

describe('describeSubscription', () => {
  const base = { ...NO_SUBSCRIPTION, isActive: true, currentPeriodEnd: '2027-01-06T12:00:00Z' };
  it('describes each state', () => {
    expect(describeSubscription(NO_SUBSCRIPTION)).toBe('Not subscribed');
    expect(describeSubscription({ ...base, status: 'active', interval: 'month' })).toBe('Monthly, renews 6 Jan 2027');
    expect(describeSubscription({ ...base, status: 'active', interval: 'year', cancelAtPeriodEnd: true })).toBe('Yearly, ends 6 Jan 2027');
    expect(describeSubscription({ ...base, status: 'trialing', trialEnd: '2026-12-13T12:00:00Z' })).toBe('Free trial until 13 Dec 2026');
    expect(describeSubscription({ ...NO_SUBSCRIPTION, status: 'past_due' })).toBe('Payment problem: update your card');
    expect(describeSubscription({ ...NO_SUBSCRIPTION, status: 'canceled' })).toBe('Ended');
  });
});

describe('parseSubscriptionReturn', () => {
  it('reads success / cancel only', () => {
    expect(parseSubscriptionReturn('success')).toBe('success');
    expect(parseSubscriptionReturn(['cancel'])).toBe('cancel');
    expect(parseSubscriptionReturn('nope')).toBeNull();
  });
});

const SUBSCRIPTION = {
  id: 'sub_123',
  object: 'subscription',
  customer: 'cus_456',
  status: 'trialing',
  cancel_at_period_end: false,
  cancel_at: null,
  trial_end: 1_765_600_000,
  metadata: { user_id: '0b6f8e0e-7c55-4f6e-9a0f-2c1d3e4f5a6b' },
  items: { data: [{ current_period_end: 1_765_600_000, price: { id: 'price_y', recurring: { interval: 'year' } } }] },
};

describe('subscriptionRecordFromStripe', () => {
  it('maps a subscription (period end from the item, newer API versions)', () => {
    expect(subscriptionRecordFromStripe(SUBSCRIPTION)).toEqual({
      p_customer_id: 'cus_456',
      p_subscription_id: 'sub_123',
      p_status: 'trialing',
      p_price_id: 'price_y',
      p_interval: 'year',
      p_current_period_end: new Date(1_765_600_000 * 1000).toISOString(),
      p_cancel_at_period_end: false,
      p_trial_end: new Date(1_765_600_000 * 1000).toISOString(),
    });
  });

  it('prefers the top-level period end and counts cancel_at as cancelling', () => {
    const record = subscriptionRecordFromStripe({ ...SUBSCRIPTION, current_period_end: 1_700_000_000, cancel_at: 1_700_000_000, trial_end: null });
    expect(record?.p_current_period_end).toBe(new Date(1_700_000_000 * 1000).toISOString());
    expect(record?.p_cancel_at_period_end).toBe(true);
    expect(record?.p_trial_end).toBeNull();
  });

  it('rejects unknown statuses and ids', () => {
    expect(subscriptionRecordFromStripe({ ...SUBSCRIPTION, status: 'weird' })).toBeNull();
    expect(subscriptionRecordFromStripe({ ...SUBSCRIPTION, id: 'pi_1' })).toBeNull();
    expect(subscriptionRecordFromStripe({ ...SUBSCRIPTION, customer: { id: 'cus_9' } })?.p_customer_id).toBe('cus_9');
  });
});

describe('subscriptionIdFromEvent', () => {
  it('finds the subscription in each event type', () => {
    expect(subscriptionIdFromEvent({ type: 'customer.subscription.updated', data: { object: SUBSCRIPTION } })).toBe('sub_123');
    expect(subscriptionIdFromEvent({ type: 'invoice.paid', data: { object: { subscription: 'sub_1' } } })).toBe('sub_1');
    expect(
      subscriptionIdFromEvent({
        type: 'invoice.payment_failed',
        data: { object: { parent: { subscription_details: { subscription: 'sub_2' } } } },
      })
    ).toBe('sub_2');
    expect(
      subscriptionIdFromEvent({ type: 'checkout.session.completed', data: { object: { mode: 'subscription', subscription: 'sub_3' } } })
    ).toBe('sub_3');
    expect(subscriptionIdFromEvent({ type: 'checkout.session.completed', data: { object: { mode: 'payment' } } })).toBeNull();
  });
});

describe('userIdFromSubscription', () => {
  it('reads a uuid from the metadata only', () => {
    expect(userIdFromSubscription(SUBSCRIPTION)).toBe('0b6f8e0e-7c55-4f6e-9a0f-2c1d3e4f5a6b');
    expect(userIdFromSubscription({ metadata: { user_id: 'x' } })).toBeNull();
    expect(userIdFromSubscription({})).toBeNull();
  });
});
