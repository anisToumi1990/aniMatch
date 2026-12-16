import {
  DELETED_NOTICE_MS,
  dismissAccountDeletedNotice,
  getDeleteAccountErrorMessage,
  hasAccountDeletedNotice,
  isDeleteConfirmed,
  setAccountDeletedNotice,
} from '../accountDeletion';
import {
  ACCOUNT_DELETED_SUBJECT,
  COME_BACK_URL,
  DELETE_CONFIRMATION,
  buildAccountDeletedEmail,
  subscriptionIdsToCancel,
} from '../../supabase/functions/_shared/accountDeletion';
import { getNotificationText, isNotificationType } from '../../constants/notificationCopy';

describe('isDeleteConfirmed', () => {
  it('needs the word DELETE (any case, spaces trimmed)', () => {
    expect(isDeleteConfirmed('DELETE')).toBe(true);
    expect(isDeleteConfirmed(' delete ')).toBe(true);
    expect(isDeleteConfirmed('')).toBe(false);
    expect(isDeleteConfirmed('DELET')).toBe(false);
    expect(isDeleteConfirmed('DELETE ME')).toBe(false);
  });

  it('matches what the server requires', () => {
    expect(isDeleteConfirmed(DELETE_CONFIRMATION)).toBe(true);
  });
});

describe('getDeleteAccountErrorMessage', () => {
  it('says nothing was deleted when that is true', () => {
    expect(getDeleteAccountErrorMessage('stripe_cancel_failed')).toMatch(/nothing was deleted/);
    expect(getDeleteAccountErrorMessage('delete_failed')).toMatch(/nothing was deleted/);
    expect(getDeleteAccountErrorMessage(undefined)).toMatch(/nothing was deleted/);
  });

  it('asks to retry when only the login is left', () => {
    expect(getDeleteAccountErrorMessage('auth_delete_failed')).toMatch(/try again/);
    expect(getDeleteAccountErrorMessage('auth_delete_failed')).not.toMatch(/nothing was deleted/);
  });
});

describe('account deleted notice', () => {
  afterEach(() => dismissAccountDeletedNotice());

  it('shows for a minute after a deletion, then not', () => {
    expect(hasAccountDeletedNotice(1_000)).toBe(false);
    setAccountDeletedNotice(1_000);
    expect(hasAccountDeletedNotice(1_000)).toBe(true);
    expect(hasAccountDeletedNotice(1_000 + DELETED_NOTICE_MS - 1)).toBe(true);
    expect(hasAccountDeletedNotice(1_000 + DELETED_NOTICE_MS)).toBe(false);
  });

  it('can be read twice (welcome may mount twice) and dismissed', () => {
    setAccountDeletedNotice(5_000);
    expect(hasAccountDeletedNotice(5_100)).toBe(true);
    expect(hasAccountDeletedNotice(5_200)).toBe(true);
    dismissAccountDeletedNotice();
    expect(hasAccountDeletedNotice(5_300)).toBe(false);
  });
});

describe('subscriptionIdsToCancel', () => {
  it('keeps subscriptions that can still charge, once each', () => {
    const list = {
      data: [
        { id: 'sub_active', status: 'active' },
        { id: 'sub_trial', status: 'trialing' },
        { id: 'sub_late', status: 'past_due' },
        { id: 'sub_unpaid', status: 'unpaid' },
        { id: 'sub_paused', status: 'paused' },
        { id: 'sub_incomplete', status: 'incomplete' },
        { id: 'sub_done', status: 'canceled' },
        { id: 'sub_expired', status: 'incomplete_expired' },
        { id: 'sub_active', status: 'active' },
      ],
    };
    expect(subscriptionIdsToCancel(list)).toEqual([
      'sub_active',
      'sub_trial',
      'sub_late',
      'sub_unpaid',
      'sub_paused',
      'sub_incomplete',
    ]);
  });

  it('ignores anything malformed', () => {
    expect(subscriptionIdsToCancel(null)).toEqual([]);
    expect(subscriptionIdsToCancel({})).toEqual([]);
    expect(subscriptionIdsToCancel({ data: [{ id: 'cus_x', status: 'active' }, { status: 'active' }, null] })).toEqual([]);
  });
});

describe('buildAccountDeletedEmail', () => {
  it('has the subject, the come-back button and a plain-text version', () => {
    const email = buildAccountDeletedEmail({ firstName: 'Lina', wasSubscriptionCancelled: false });
    expect(email.subject).toBe(ACCOUNT_DELETED_SUBJECT);
    expect(email.subject).toBe('Your AniMatch Aura account is deleted');
    expect(email.html).toContain(`href="${COME_BACK_URL}"`);
    expect(email.html).toContain('Come back anytime');
    expect(email.html).toContain('https://animatch-df5b1.web.app/apple-touch-icon.png');
    expect(email.html).toContain('Bye for now, Lina');
    expect(email.text).toContain(COME_BACK_URL);
    expect(email.html).not.toContain('<style');
  });

  it('mentions the subscription only when one was cancelled', () => {
    expect(buildAccountDeletedEmail({ firstName: null, wasSubscriptionCancelled: true }).text).toMatch(/subscription is cancelled/);
    expect(buildAccountDeletedEmail({ firstName: null, wasSubscriptionCancelled: false }).text).not.toMatch(/subscription/);
  });

  it('greets without a name for "Someone" or none', () => {
    expect(buildAccountDeletedEmail({ firstName: 'Someone', wasSubscriptionCancelled: false }).text).toMatch(/^Bye for now\./);
    expect(buildAccountDeletedEmail({ firstName: null, wasSubscriptionCancelled: false }).text).toMatch(/^Bye for now\./);
  });

  it('escapes the name', () => {
    const email = buildAccountDeletedEmail({ firstName: '<b>Eve</b>', wasSubscriptionCancelled: false });
    expect(email.html).toContain('&lt;b&gt;Eve&lt;/b&gt;');
    expect(email.html).not.toContain('<b>Eve</b>');
  });

  it('keeps the tone rules (no zodiac / fate words, no he/she)', () => {
    const { html, text } = buildAccountDeletedEmail({ firstName: 'Lina', wasSubscriptionCancelled: true });
    for (const content of [html, text]) {
      expect(content).not.toMatch(/\b(zodiac|horoscope|fate|destiny|stars|he|she|together)\b/i);
    }
  });
});

describe('account_deleted notification', () => {
  it('is a known type with the name from data', () => {
    expect(isNotificationType('account_deleted')).toBe(true);
    expect(getNotificationText('account_deleted', { actor_name: 'Sam' })).toEqual({
      title: 'Sam is no longer on AniMatch Aura',
      body: 'Their account was deleted, so your match with them is gone too.',
    });
  });

  it('falls back to "Someone"', () => {
    expect(getNotificationText('account_deleted', {}).title).toBe('Someone is no longer on AniMatch Aura');
  });
});
