import { SUPABASE_ANON_KEY, SUPABASE_URL, supabase } from './index';

export type RelationshipType = 'lover' | 'business_partner' | 'family';

/**
 * One match as the Compatibility screen uses it. Scores are null unless `is_unlocked`
 * (the database never sends them for locked matches: get_my_matches()).
 */
export interface MatchResult {
  id: string;
  user_a_id: string;
  user_b_id: string;
  user_a_aura_id: number;
  user_b_aura_id: number;
  relationship_type: RelationshipType;
  created_at: string;
  is_unlocked: boolean;
  compatibility_score: number | null;
  compatibility_version: number | null;
  communication_score: number | null;
  energy_score: number | null;
  conflict_score: number | null;
  values_score: number | null;
  user_a: { full_name: string | null; email: string | null } | null;
  user_b: { full_name: string | null; email: string | null } | null;
}

interface MatchRow {
  id: number;
  user_a_id: string;
  user_b_id: string;
  user_a_aura_id: number;
  user_b_aura_id: number;
  relationship_type: RelationshipType;
  created_at: string;
  user_a_full_name: string | null;
  user_a_email: string | null;
  user_b_full_name: string | null;
  user_b_email: string | null;
  is_unlocked: boolean;
  compatibility_version: number | null;
  compatibility_score: number | string | null;
  communication_score: number | string | null;
  energy_score: number | string | null;
  conflict_score: number | string | null;
  values_score: number | string | null;
}

/** numeric comes back as a string from PostgREST when it's large/precise. */
function toNumber(value: number | string | null): number | null {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** The signed-in user's matches, newest first (RPC get_my_matches). */
export async function fetchMyMatches(): Promise<MatchResult[]> {
  const { data, error } = await supabase.rpc<MatchRow>('get_my_matches');
  if (error) throw error;
  return ((data ?? []) as MatchRow[]).map(row => {
    const isUnlocked = row.is_unlocked === true;
    return {
      id: String(row.id),
      user_a_id: row.user_a_id,
      user_b_id: row.user_b_id,
      user_a_aura_id: row.user_a_aura_id,
      user_b_aura_id: row.user_b_aura_id,
      relationship_type: row.relationship_type,
      created_at: row.created_at,
      is_unlocked: isUnlocked,
      compatibility_score: isUnlocked ? toNumber(row.compatibility_score) : null,
      compatibility_version: isUnlocked ? row.compatibility_version : null,
      communication_score: isUnlocked ? toNumber(row.communication_score) : null,
      energy_score: isUnlocked ? toNumber(row.energy_score) : null,
      conflict_score: isUnlocked ? toNumber(row.conflict_score) : null,
      values_score: isUnlocked ? toNumber(row.values_score) : null,
      user_a: { full_name: row.user_a_full_name, email: row.user_a_email },
      user_b: { full_name: row.user_b_full_name, email: row.user_b_email },
    };
  });
}

/** Whether the signed-in user has paid for this match (their own match_unlocks rows). */
export async function isMatchUnlocked(userId: string, resultId: number | string): Promise<boolean> {
  const { data, error } = await supabase
    .from('match_unlocks')
    .select('id')
    .eq('user_id', userId)
    .eq('compatibility_result_id', Number(resultId))
    .limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

export class AlreadyUnlockedError extends Error {
  constructor() {
    super('This match is already unlocked.');
    this.name = 'AlreadyUnlockedError';
  }
}

export class PaymentsPausedError extends Error {
  constructor() {
    super('Payments are paused, please try again later.');
    this.name = 'PaymentsPausedError';
  }
}

/**
 * Creates a Stripe Checkout Session for one match (Edge Function create-checkout-session)
 * and returns its URL. `returnOrigin` is where Checkout sends the user back (web: the
 * current origin; the function only accepts SITE_URL / ALLOWED_RETURN_ORIGINS).
 */
export async function createMatchCheckout(
  resultId: number | string,
  returnOrigin?: string,
  hasAcceptedWithdrawalWaiver = false
): Promise<string> {
  // The checkbox is required before payment; the function refuses without it too.
  if (!hasAcceptedWithdrawalWaiver) throw new Error('Please tick the box to continue.');
  const accessToken = supabase.auth.session()?.access_token;
  if (!accessToken) throw new Error('Please sign in again.');

  const response = await fetch(`${SUPABASE_URL}/functions/v1/create-checkout-session`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: SUPABASE_ANON_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ resultId: Number(resultId), returnOrigin, acceptedWithdrawalWaiver: true }),
  });
  const body = await response.json().catch(() => null);
  if (response.status === 409 && body?.error === 'already_unlocked') throw new AlreadyUnlockedError();
  if (response.status === 503 && body?.error === 'payments_paused') throw new PaymentsPausedError();
  if (!response.ok || typeof body?.url !== 'string') {
    throw new Error(`Checkout could not start (${body?.error ?? response.status}).`);
  }
  return body.url;
}
