/**
 * Compatibility v2 (pure). See docs/compatibility-v2-proposal.md.
 *
 * The real scores are computed in the database (compatibility_v2_scores(), which reads
 * compatibility_v2_settings), because they need both people's traits. This file is the
 * reference implementation with the same default settings (area = raw score, overall = weighted
 * average of the areas: no stretching since 20261209090000_compatibility_honest_scores.sql), checked against the shared
 * fixture (lib/__tests__/fixtures/compatibilityV2-fixture.json) in Jest and in SQL
 * (supabase/migrations/20261122100100_compatibility_v2_check.sql). It also picks the
 * "Better than most pairs" / "Below most pairs" areas for the UI.
 *
 * Keep in sync with scripts/compatibility-v2-simulation.js, which generates the fixture.
 */
import { QUIZ_V2_TRAITS, QuizV2Trait, TraitScores } from './quizV2Scoring';

export const COMPATIBILITY_AREAS = ['communication', 'energy', 'conflict', 'values'] as const;
export type CompatibilityArea = (typeof COMPATIBILITY_AREAS)[number];
export type AreaScores = Record<CompatibilityArea, number>;

export const RELATIONSHIP_TYPES = ['lover', 'business_partner', 'family'] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

type TermKind = 'sim' | 'both';
type AreaTerm = [TermKind, QuizV2Trait, number];

/** sim(t) = 100 - |a - b|; both(t) = 0.5 * mean + 0.5 * min. Weights per area sum to 1. */
const AREA_TERMS: Record<CompatibilityArea, AreaTerm[]> = {
  communication: [
    ['sim', 'social', 0.35],
    ['sim', 'curiosity', 0.25],
    ['both', 'kindness', 0.4],
  ],
  energy: [
    ['sim', 'social', 0.45],
    ['sim', 'curiosity', 0.35],
    ['sim', 'chill', 0.2],
  ],
  conflict: [
    ['both', 'chill', 0.4],
    ['both', 'kindness', 0.35],
    ['sim', 'organization', 0.25],
  ],
  values: [
    ['both', 'organization', 0.35],
    ['sim', 'organization', 0.2],
    ['sim', 'curiosity', 0.25],
    ['sim', 'kindness', 0.2],
  ],
};

export interface CompatibilityV2Settings {
  /** Area weights in the overall score (sum to 1). */
  weights: Record<CompatibilityArea, number>;
}

/** Same values as the rows of compatibility_v2_settings. */
export const DEFAULT_COMPATIBILITY_V2_SETTINGS: Record<RelationshipType, CompatibilityV2Settings> = {
  lover: { weights: { communication: 0.3, energy: 0.3, conflict: 0.25, values: 0.15 } },
  business_partner: { weights: { communication: 0.25, energy: 0.1, conflict: 0.2, values: 0.45 } },
  family: { weights: { communication: 0.2, energy: 0.05, conflict: 0.45, values: 0.3 } },
};

export interface CompatibilityV2Result {
  /** Unrounded, as computed. */
  areas: AreaScores;
  overall: number;
  /** What gets stored: whole numbers. */
  rounded: { areas: AreaScores; overall: number };
}

export function isRelationshipType(value: string | null | undefined): value is RelationshipType {
  return (RELATIONSHIP_TYPES as readonly (string | null | undefined)[]).includes(value);
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Stored scores are round(x::numeric) in SQL, and float8 -> numeric keeps 15 significant digits,
 * so 66.49999999999999 is stored as 67. Same here (scores are never negative).
 */
export function roundScore(value: number): number {
  return Math.round(Number(value.toPrecision(15)));
}

export function rawAreaScore(area: CompatibilityArea, a: TraitScores, b: TraitScores): number {
  let total = 0;
  for (const [kind, trait, weight] of AREA_TERMS[area]) {
    const x = a[trait];
    const y = b[trait];
    const value = kind === 'sim' ? 100 - Math.abs(x - y) : 0.5 * ((x + y) / 2) + 0.5 * Math.min(x, y);
    total += weight * value;
  }
  return total;
}

export function computeCompatibilityV2(
  a: TraitScores,
  b: TraitScores,
  relationshipType: RelationshipType,
  settings: CompatibilityV2Settings = DEFAULT_COMPATIBILITY_V2_SETTINGS[relationshipType]
): CompatibilityV2Result {
  for (const trait of QUIZ_V2_TRAITS) {
    if (!Number.isFinite(a[trait]) || !Number.isFinite(b[trait])) throw new Error(`Missing trait score: ${trait}`);
  }

  // Honest scores: each area is its raw score, the overall is the weighted average. No stretching.
  const areas = {} as AreaScores;
  for (const area of COMPATIBILITY_AREAS) areas[area] = clamp(rawAreaScore(area, a, b));
  const overall = COMPATIBILITY_AREAS.reduce((sum, area) => sum + settings.weights[area] * areas[area], 0);

  const roundedAreas = {} as AreaScores;
  for (const area of COMPATIBILITY_AREAS) roundedAreas[area] = roundScore(areas[area]);
  return { areas, overall, rounded: { areas: roundedAreas, overall: roundScore(overall) } };
}

// ---------------------------------------------------------------------------
// UI helpers: levels and the "Better than most pairs" / "Below most pairs" highlights
// ---------------------------------------------------------------------------

export type AreaLevel = 'high' | 'medium' | 'low';

/**
 * The areas don't sit at the same level by construction: energy is pure similarity (most pairs
 * score 70-85), handling conflict needs both people kind and calm, the lower one counting double
 * (most pairs score 48-60). So levels compare a score with what's typical for that area: the
 * median of simulated pairs (scripts/compatibility-v2-simulation.js), +-AREA_LEVEL_BAND.
 * The number shown is always the raw score.
 */
export const AREA_TYPICAL_SCORES: AreaScores = { communication: 65, energy: 78, conflict: 54, values: 66 };
export const AREA_LEVEL_BAND = 7;

/**
 * How far a score is above (or below) what's typical for its area, in tenths of a point
 * (an integer, so ties are exact and the SQL rules rank the same way). Used for levels,
 * the highlights ("Better than most pairs" / "Below most pairs") and the weakest area (coaching, personal insights).
 */
export function areaRankKey(area: CompatibilityArea, score: number): number {
  return Math.round(score * 10) - AREA_TYPICAL_SCORES[area] * 10;
}

/** high: at least typical + 7, low: under typical - 7, medium in between. */
export function getAreaLevel(area: CompatibilityArea, score: number): AreaLevel {
  const key = areaRankKey(area, score);
  if (key >= AREA_LEVEL_BAND * 10) return 'high';
  if (key >= -AREA_LEVEL_BAND * 10) return 'medium';
  return 'low';
}

export type AreaScoreWord = 'Excellent' | 'Strong' | 'Good' | 'Fair' | 'Needs care';

/** Display word for an area score, from whole points above / below that area's typical score. */
export function getAreaScoreWord(area: CompatibilityArea, score: number): AreaScoreWord {
  const diff = Math.round(score) - AREA_TYPICAL_SCORES[area];
  if (diff >= 16) return 'Excellent';
  if (diff >= 6) return 'Strong';
  if (diff >= -5) return 'Good';
  if (diff >= -15) return 'Fair';
  return 'Needs care';
}

/** The area furthest below its typical score. Ties: COMPATIBILITY_AREAS order. */
export function getWeakestArea(areas: AreaScores): CompatibilityArea {
  return COMPATIBILITY_AREAS.map((area, index) => ({ area, index, key: areaRankKey(area, areas[area]) })).sort(
    (x, y) => x.key - y.key || x.index - y.index
  )[0].area;
}

/** Areas from furthest above their typical score to furthest below. Ties: COMPATIBILITY_AREAS order. */
function rankAreas(areas: AreaScores): { area: CompatibilityArea; score: number }[] {
  return COMPATIBILITY_AREAS.map((area, index) => ({ area, index, score: areas[area], key: areaRankKey(area, areas[area]) }))
    .sort((x, y) => y.key - x.key || x.index - y.index)
    .map(({ area, score }) => ({ area, score }));
}

export interface AreaHighlight {
  area: CompatibilityArea;
  score: number;
  level: AreaLevel;
}

export interface ClickAndClash {
  click: AreaHighlight;
  /** Null when every area is high: nothing worth calling a clash. */
  clash: AreaHighlight | null;
}

/**
 * Click = the area furthest above its typical score, clash = the one furthest below, unless it's
 * high. Ties: COMPATIBILITY_AREAS order (the clash tie goes to the first area too).
 */
export function getClickAndClash(areas: AreaScores): ClickAndClash {
  const ranked = rankAreas(areas);
  const top = ranked[0];
  const weakest = getWeakestArea(areas);
  const click: AreaHighlight = { area: top.area, score: top.score, level: getAreaLevel(top.area, top.score) };
  const bottomLevel = getAreaLevel(weakest, areas[weakest]);
  const clash = bottomLevel === 'high' ? null : { area: weakest, score: areas[weakest], level: bottomLevel };
  return { click, clash };
}

/** Area scores from a compatibility_results row, or null for v1 rows / missing columns. */
export function getStoredAreaScores(row: {
  compatibility_version?: number | null;
  communication_score?: number | null;
  energy_score?: number | null;
  conflict_score?: number | null;
  values_score?: number | null;
}): AreaScores | null {
  if (row.compatibility_version !== 2) return null;
  const scores = [row.communication_score, row.energy_score, row.conflict_score, row.values_score];
  if (scores.some(score => score === null || score === undefined)) return null;
  return {
    communication: row.communication_score as number,
    energy: row.energy_score as number,
    conflict: row.conflict_score as number,
    values: row.values_score as number,
  };
}
