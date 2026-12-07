/**
 * Daily pair tips v2: the selection rule, pure. The app never runs it (it can't see the
 * other person's traits); get_daily_pair_tips() in
 * supabase/migrations/20261208100000_pair_tips_v2.sql does, with the same rule. This file is
 * the reference implementation, checked by Jest against the fixture that
 * `node scripts/pair-tips-build.js` generates (the SQL check uses the same fixture).
 *
 * Keep lib/pairTipsV2.ts, scripts/pair-tips-build.js and the SQL functions in sync.
 */
import { getPairTipOffsets, stableHash } from './dailyAuraSchedule';

export const PAIR_TIP_TRAITS = ['social', 'curiosity', 'organization', 'kindness', 'chill'] as const;
export type PairTipTrait = (typeof PAIR_TIP_TRAITS)[number];
export type PairTipTraits = Record<PairTipTrait, number>;

export const BALANCED_POOL = 'balanced';

/** A trait stands out when |score - 50| >= 10 (compared in tenths, like the SQL). */
export const STANDOUT_MIN_TENTHS = 100;

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days from 1970-01-01 to a "YYYY-MM-DD" local date (SQL: p_local_date - date '1970-01-01'). */
export function getPairTipDay(localDate: string): number {
  const match = DATE_PATTERN.exec(localDate);
  if (!match) throw new Error(`Invalid date "${localDate}", expected YYYY-MM-DD.`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY;
}

/**
 * The pools to rotate through: the 2 most standout traits ("social.high", "chill.low"…),
 * most standout first, ties in trait order. One standout: it + "balanced". None: "balanced".
 */
export function getPairTipSlots(traits: Partial<Record<PairTipTrait, number | null>>): string[] {
  const standouts = PAIR_TIP_TRAITS.flatMap((trait, index) => {
    const score = traits[trait];
    if (typeof score !== 'number' || !Number.isFinite(score)) return [];
    const tenths = Math.round(score * 10);
    const deviation = Math.abs(tenths - 500);
    if (deviation < STANDOUT_MIN_TENTHS) return [];
    return [{ pool: `${trait}.${tenths > 500 ? 'high' : 'low'}`, deviation, index }];
  })
    .sort((a, b) => b.deviation - a.deviation || a.index - b.index)
    .slice(0, 2)
    .map(item => item.pool);
  if (standouts.length === 0) return [BALANCED_POOL];
  if (standouts.length === 1) return [standouts[0], BALANCED_POOL];
  return standouts;
}

/** [slot, position]: today's slot (0-based) and the tip's position in that pool (0-based). */
export function getPairTipChoice(day: number, slotCount: number, offset: number, poolSize: number): [number, number] | null {
  if (slotCount <= 0 || poolSize <= 0) return null;
  return [day % slotCount, (Math.floor(day / slotCount) + offset) % poolSize];
}

/** FNV-1a of the key (SQL: pair_tip_hash). */
export function getPairTipHash(key: string): number {
  return stableHash(key);
}

export interface PairTipOffsetItem {
  key: string;
  group: string;
  count: number;
}

/** Offsets per match (SQL: pair_tip_offsets): hash % count, moved to the next free one per group. */
export function getPairTipOffsetMap(items: PairTipOffsetItem[]): Record<string, number> {
  const counts = new Map(items.map(item => [item.group, item.count]));
  const offsets = getPairTipOffsets(
    items.map(item => ({ key: item.key, group: item.group })),
    group => counts.get(String(group)) ?? 0,
  );
  return Object.fromEntries(offsets);
}

export interface PairTipMatchInput {
  key: string;
  relationshipType: string;
  traits: PairTipTraits | null;
}

/** Pool -> number of tips, for one relationship type. */
export type PoolSizes = (pool: string, relationshipType: string) => number;

export interface PairTipPick {
  pool: string;
  /** 0-based position among the pool's tips, by position. */
  position: number;
}

/** Today's pick for each match (null: no traits or no content), like get_daily_pair_tips. */
export function pickDailyPairTips(matches: PairTipMatchInput[], day: number, poolSizes: PoolSizes): Record<string, PairTipPick | null> {
  const prepared = matches.map(match => {
    const slots = match.traits ? getPairTipSlots(match.traits).filter(pool => poolSizes(pool, match.relationshipType) > 0) : [];
    const sizes = slots.map(pool => poolSizes(pool, match.relationshipType));
    return { match, slots, sizes };
  });
  const offsets = getPairTipOffsetMap(
    prepared
      .filter(item => item.slots.length > 0)
      .map(item => ({
        key: item.match.key,
        group: `${item.match.relationshipType}|${item.slots.join(',')}`,
        count: Math.min(...item.sizes),
      })),
  );
  const picks: Record<string, PairTipPick | null> = {};
  prepared.forEach(({ match, slots, sizes }) => {
    if (slots.length === 0) {
      picks[match.key] = null;
      return;
    }
    const slotIndex = day % slots.length;
    const choice = getPairTipChoice(day, slots.length, offsets[match.key] ?? 0, sizes[slotIndex]);
    picks[match.key] = choice ? { pool: slots[slotIndex], position: choice[1] } : null;
  });
  return picks;
}
