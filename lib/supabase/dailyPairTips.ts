import { supabase } from '@/lib/supabase';
import { toLocalDateString } from '@/lib/dailyAuraSchedule';
import { getDisplayName, getFirstName } from '@/lib/names';
import { fetchHiddenMatchIds } from '@/lib/supabase/hiddenMatches';

/** One person the user has a compatibility result with (newest result per person). */
export interface PairMatch {
  /** compatibility_results.id, used to open the detail. */
  resultId: number;
  otherUserId: string;
  /** "Lina Ben Salah", else the email name, else "Someone". */
  displayName: string;
  /** "Lina", same fallbacks. */
  firstName: string;
  /** The other person's aura (animal_auras.id), or null if unknown. */
  auraId: number | null;
  animalName: string | null;
  relationshipType: string;
}

interface ProfileJoin {
  full_name: string | null;
  email: string | null;
}

interface CompatibilityRow {
  id: number;
  user_a_id: string;
  user_b_id: string;
  user_a_aura_id: number | null;
  user_b_aura_id: number | null;
  relationship_type: string;
  created_at: string;
  user_a: ProfileJoin | null;
  user_b: ProfileJoin | null;
}

let auraNamesPromise: Promise<Record<number, string>> | null = null;

/** animal_auras id -> name (15 rows, loaded once per session). */
function fetchAuraNames(): Promise<Record<number, string>> {
  if (!auraNamesPromise) {
    auraNamesPromise = (async () => {
      const { data, error } = await supabase.from('animal_auras').select('id, name');
      if (error) throw error;
      const names: Record<number, string> = {};
      (data ?? []).forEach((aura: { id: number; name: string }) => {
        names[aura.id] = aura.name;
      });
      return names;
    })();
    auraNamesPromise.catch(() => {
      auraNamesPromise = null;
    });
  }
  return auraNamesPromise;
}

/** The user's matches, one per person (their newest result that isn't hidden), newest first. */
export async function fetchPairMatches(userId: string): Promise<PairMatch[]> {
  const [{ data, error }, auraNames, hiddenIds] = await Promise.all([
    supabase
      .from('compatibility_results')
      .select(`
        id, user_a_id, user_b_id, user_a_aura_id, user_b_aura_id, relationship_type, created_at,
        user_a:user_a_id(full_name, email),
        user_b:user_b_id(full_name, email)
      `)
      .or(`user_a_id.eq.${userId},user_b_id.eq.${userId}`)
      .order('created_at', { ascending: false }),
    fetchAuraNames(),
    // Without hidden_matches (e.g. before its migration), show everything.
    fetchHiddenMatchIds(userId).catch(hiddenError => {
      console.error('Error loading hidden matches:', hiddenError);
      return new Set<number>();
    }),
  ]);
  if (error) throw error;

  const seen = new Set<string>();
  const matches: PairMatch[] = [];
  ((data ?? []) as CompatibilityRow[]).forEach(row => {
    if (hiddenIds.has(Number(row.id))) return;
    const isUserA = row.user_a_id === userId;
    const otherUserId = isUserA ? row.user_b_id : row.user_a_id;
    if (!otherUserId || seen.has(otherUserId)) return;
    seen.add(otherUserId);
    const other = isUserA ? row.user_b : row.user_a;
    const auraId = isUserA ? row.user_b_aura_id : row.user_a_aura_id;
    matches.push({
      resultId: row.id,
      otherUserId,
      displayName: getDisplayName(other?.full_name, other?.email),
      firstName: getFirstName(other?.full_name, other?.email),
      auraId: auraId ?? null,
      animalName: auraId != null ? auraNames[auraId] ?? null : null,
      relationshipType: row.relationship_type,
    });
  });
  return matches;
}

interface DailyPairTipRow {
  other_user_id: string;
  compatibility_result_id: number;
  tip: string | null;
}

/**
 * Today's pair tip per match (keyed by the other user's id), finished text with the name
 * filled in, or null. From the RPC get_daily_pair_tips (pair tips v2,
 * 20261208100000_pair_tips_v2.sql): the tip depends on the other person's traits, which
 * the app can't read, so it's picked server-side. Free (no unlock needed). The old
 * per-animal daily_pair_tips table is no longer read.
 */
export async function fetchDailyPairTips(now: Date = new Date()): Promise<Map<string, string | null>> {
  const { data, error } = await supabase.rpc('get_daily_pair_tips', { p_local_date: toLocalDateString(now) });
  if (error) throw error;
  const rows = (Array.isArray(data) ? data : []) as unknown as DailyPairTipRow[];
  const tips = new Map<string, string | null>();
  rows.forEach(row => {
    if (typeof row?.other_user_id !== 'string') return;
    tips.set(row.other_user_id, typeof row.tip === 'string' && row.tip.trim() ? row.tip : null);
  });
  return tips;
}
