import { readFileSync } from 'fs';
import { join } from 'path';
import { isSwitchOn } from '../../supabase/functions/_shared/featureFlags';
import {
  COACHING_SOON_BADGE,
  COACHING_SOON_BUTTON,
  COACHING_SOON_CARD_TEXT,
  COACHING_SOON_INTRO,
  COACHING_SOON_LINK,
  COACHING_SOON_POINTS,
  COACHING_SOON_TITLE,
} from '@/constants/coachingComingSoon';
import { TERMS } from '@/constants/legal/terms';
import { DEFAULT_INVITE_ORIGIN } from '../inviteLink';

const FUNCTIONS = join(__dirname, '../../supabase/functions');
const source = (name: string) => readFileSync(join(FUNCTIONS, name, 'index.ts'), 'utf8');

describe('isSwitchOn (PAYMENTS_ENABLED / SUBSCRIPTIONS_ENABLED)', () => {
  it('is on only for the exact value "true"', () => {
    expect(isSwitchOn('true')).toBe(true);
    for (const value of [undefined, null, '', 'false', 'TRUE', 'True', '1', 'yes', ' true', 'true ']) {
      expect(isSwitchOn(value as string | null | undefined)).toBe(false);
    }
  });
});

describe('Edge Function switches are enforced before any Stripe call', () => {
  it('create-checkout-session: PAYMENTS_ENABLED → 503 payments_paused, before the key is read', () => {
    const code = source('create-checkout-session');
    const guard = code.indexOf("isSwitchOn(Deno.env.get('PAYMENTS_ENABLED'))");
    expect(guard).toBeGreaterThan(-1);
    expect(code).toContain("'payments_paused' }, 503");
    expect(guard).toBeLessThan(code.indexOf("requireEnv('STRIPE_SECRET_KEY')"));
    expect(guard).toBeLessThan(code.indexOf('api.stripe.com'));
  });

  it.each(['create-subscription-checkout', 'create-portal-session'])(
    '%s: SUBSCRIPTIONS_ENABLED → 403 subscriptions_disabled, before auth and Stripe',
    name => {
      const code = source(name);
      const guard = code.indexOf("isSwitchOn(Deno.env.get('SUBSCRIPTIONS_ENABLED'))");
      expect(guard).toBeGreaterThan(-1);
      expect(code).toContain("'subscriptions_disabled' }, 403");
      expect(guard).toBeLessThan(code.indexOf('assertStripeTestMode('));
      expect(guard).toBeLessThan(code.indexOf('getUserFromRequest('));
    }
  );

  it('the webhook and account deletion never depend on either switch', () => {
    for (const name of ['stripe-webhook', 'delete-account']) {
      const code = source(name);
      expect(code).not.toContain('PAYMENTS_ENABLED');
      expect(code).not.toContain('SUBSCRIPTIONS_ENABLED');
      expect(code).not.toContain('isSwitchOn');
    }
  });
});

describe('no subscription checkout while SHOW_COACHING_SUBSCRIPTION is false', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.resetModules();
    fetchMock.mockReset();
    (global as unknown as { fetch: unknown }).fetch = fetchMock;
    jest.doMock('../supabase/index', () => ({
      SUPABASE_URL: 'https://x.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      supabase: { auth: { session: () => ({ access_token: 'jwt' }) } },
    }));
  });

  it('the flag is off in the repo', () => {
    expect(jest.requireActual('@/constants/Config').SHOW_COACHING_SUBSCRIPTION).toBe(false);
  });

  it('refuses to open a subscription checkout or the portal, without any request', async () => {
    const { createSubscriptionCheckout, createPortalSession, SubscriptionsUnavailableError } = require('../supabase/subscription');
    await expect(createSubscriptionCheckout('monthly', 'https://a.com', 1, true)).rejects.toBeInstanceOf(
      SubscriptionsUnavailableError
    );
    await expect(createSubscriptionCheckout('yearly', undefined, null, true)).rejects.toBeInstanceOf(
      SubscriptionsUnavailableError
    );
    await expect(createPortalSession('https://a.com')).rejects.toBeInstanceOf(SubscriptionsUnavailableError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with the flag on, the same call goes through to the function', async () => {
    jest.doMock('@/constants/Config', () => ({ SHOW_SOCIAL_LOGIN: false, SHOW_COACHING_SUBSCRIPTION: true }));
    fetchMock.mockResolvedValue({ status: 200, json: async () => ({ url: 'https://checkout.example/x' }) });
    const { createSubscriptionCheckout } = require('../supabase/subscription');
    await expect(createSubscriptionCheckout('monthly', undefined, null, true)).resolves.toBe('https://checkout.example/x');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('"Coaching is coming soon" copy', () => {
  const copy = [
    COACHING_SOON_TITLE,
    COACHING_SOON_INTRO,
    ...COACHING_SOON_POINTS,
    COACHING_SOON_BUTTON,
    COACHING_SOON_BADGE,
    COACHING_SOON_LINK,
    COACHING_SOON_CARD_TEXT,
  ].join(' | ');

  it('matches the agreed texts', () => {
    expect(COACHING_SOON_TITLE).toBe('Coaching is coming soon');
    expect(COACHING_SOON_INTRO).toBe('Go further than your match report, with one small step a day.');
    expect(COACHING_SOON_POINTS).toEqual([
      'A 14-day plan built around one focus for your relationship',
      'One doable action every day',
      "A weekly check-in to see how it's going",
      'Full reports for all your matches',
    ]);
    expect(COACHING_SOON_BUTTON).toBe('Got it');
  });

  it('has no price, trial, date, checkout or upgrade wording', () => {
    expect(copy).not.toMatch(/[€$£]|\d+\s?(eur|usd)|price|per month|per year|monthly|yearly|trial|free\b|checkout|upgrade|subscribe|subscription|pay|buy|unlock|\b20\d\d\b|january|february|march|april|\bmay\b|june|july|august|september|october|november|december/i);
  });

  it('the Terms say coaching is not available yet, with no prices', () => {
    const text = JSON.stringify(TERMS);
    expect(text).toContain('Coaching: not available yet.');
    expect(text).not.toContain('€6.99');
    expect(text).not.toContain('€69.99');
    expect(text).not.toMatch(/free trial|auto-renewal|Manage subscription/i);
    // The €1.99 match unlock stays described.
    expect(text).toContain('€1.99');
  });
});

describe('invite origin', () => {
  it('points native links at the production site', () => {
    expect(DEFAULT_INVITE_ORIGIN).toBe('https://animatchaura.com');
  });
});
