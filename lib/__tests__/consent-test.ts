import { CONSENT_VERSION, hasAcceptedWaiver, storePurchaseConsent } from '../../supabase/functions/_shared/consent';
import { WITHDRAWAL_CONSENT_TEXT, WITHDRAWAL_CONSENT_VERSION } from '@/constants/legal';

describe('hasAcceptedWaiver', () => {
  it('needs an explicit true', () => {
    expect(hasAcceptedWaiver({ acceptedWithdrawalWaiver: true })).toBe(true);
    expect(hasAcceptedWaiver({ acceptedWithdrawalWaiver: 'true' })).toBe(false);
    expect(hasAcceptedWaiver({ acceptedWithdrawalWaiver: 1 })).toBe(false);
    expect(hasAcceptedWaiver({ acceptedWithdrawalWaiver: false })).toBe(false);
    expect(hasAcceptedWaiver({ resultId: 5 })).toBe(false);
    expect(hasAcceptedWaiver(null)).toBe(false);
    expect(hasAcceptedWaiver(undefined)).toBe(false);
  });
});

describe('consent wording', () => {
  it('has the same version in the app and in the Edge Functions', () => {
    expect(WITHDRAWAL_CONSENT_VERSION).toBe(CONSENT_VERSION);
  });

  it('says what the user agrees to', () => {
    expect(WITHDRAWAL_CONSENT_TEXT).toBe(
      'I want access right away and I understand I lose my 14-day right of withdrawal once access starts.'
    );
  });
});

describe('storePurchaseConsent', () => {
  const row = {
    user_id: 'u1',
    kind: 'match_unlock' as const,
    compatibility_result_id: 7,
    stripe_checkout_session_id: 'cs_test_1',
    accepted_at: '2026-12-19T10:00:00.000Z',
  };

  it('upserts the row once per session with the wording version', async () => {
    const upsert = jest.fn().mockResolvedValue({ error: null });
    const from = jest.fn().mockReturnValue({ upsert });
    await storePurchaseConsent({ from }, row);
    expect(from).toHaveBeenCalledWith('purchase_consents');
    expect(upsert).toHaveBeenCalledWith(
      { ...row, consent_version: CONSENT_VERSION },
      { onConflict: 'stripe_checkout_session_id', ignoreDuplicates: true }
    );
  });

  it('throws when it cannot be stored, so no checkout URL is handed out', async () => {
    const upsert = jest.fn().mockResolvedValue({ error: new Error('db down') });
    await expect(storePurchaseConsent({ from: () => ({ upsert }) }, row)).rejects.toThrow('db down');
  });
});
