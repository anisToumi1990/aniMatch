// Withdrawal-waiver consent shared by the two checkout functions.
//
// The app shows a required checkbox before payment ("I want access right away and I understand
// I lose my 14-day right of withdrawal once access starts."). The client sends
// `acceptedWithdrawalWaiver: true`; the function refuses without it and, once the Stripe
// Checkout Session exists, stores the agreement in purchase_consents (timestamp, session id,
// wording version) before returning the URL. Bump CONSENT_VERSION when the wording changes
// (constants/legal/index.ts has the same number).

export const CONSENT_VERSION = 'v1';

/** True only for an explicit `true` (not "true", 1, …). */
export function hasAcceptedWaiver(body: unknown): boolean {
  return typeof body === 'object' && body !== null && (body as Record<string, unknown>).acceptedWithdrawalWaiver === true;
}

interface ConsentRow {
  user_id: string;
  kind: 'match_unlock' | 'subscription';
  compatibility_result_id: number | null;
  stripe_checkout_session_id: string;
  consent_version: string;
  accepted_at: string;
}

/** Minimal shape of the supabase-js client used here (the Deno npm import has no shared type). */
interface ConsentStore {
  from(table: 'purchase_consents'): {
    upsert(
      row: ConsentRow,
      options: { onConflict: string; ignoreDuplicates: boolean }
    ): PromiseLike<{ error: unknown }>;
  };
}

/** Throws when the row can't be stored: the caller must then not hand out the Checkout URL. */
export async function storePurchaseConsent(
  admin: ConsentStore,
  row: Omit<ConsentRow, 'consent_version'>
): Promise<void> {
  const { error } = await admin
    .from('purchase_consents')
    .upsert({ ...row, consent_version: CONSENT_VERSION }, { onConflict: 'stripe_checkout_session_id', ignoreDuplicates: true });
  if (error) throw error;
}
