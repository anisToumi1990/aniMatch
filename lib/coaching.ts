/**
 * Coaching plans ("daily plan", subscription). Pure: no Supabase import.
 *
 * The app never picks focuses or actions itself: the database does it (the RPCs in
 * supabase/migrations/20261206100100_coaching.sql), because focus suggestions need both
 * people's traits and the action texts are paid content. This file is the reference
 * implementation of the same rules, checked against the shared fixture
 * (lib/__tests__/fixtures/coaching-fixture.json) in Jest and in SQL
 * (supabase/migrations/20261206100300_coaching_check.sql). It also parses the RPC
 * responses for the UI.
 *
 * Keep in sync with scripts/coaching-build.js (which generates the fixture) and the SQL
 * functions coaching_suggest_focuses(), coaching_action_position(),
 * coaching_streak_from(), coaching_checkin_week(), coaching_possessive() and coaching_fill().
 *
 * Scores are compared in tenths of a point (integers), like lib/personalInsights.ts.
 */
import { QUIZ_V2_TRAITS, QuizV2Trait, TraitScores } from './quizV2Scoring';
import { AreaScores, CompatibilityArea, RelationshipType, getWeakestArea } from './compatibilityV2';

export const COACHING_FOCUSES = [
  'conflict',
  'communication',
  'appreciation',
  'routine_change',
  'planning',
  'quality_time',
  'giving_space',
  'decisions',
] as const;
export type CoachingFocus = (typeof COACHING_FOCUSES)[number];

/** Days in one plan cycle ("Day x/14"). After it: keep (another cycle), switch or stop. */
export const COACHING_PLAN_DAYS = 14;
/** A check-in every 7 days; every 2nd one ends a cycle. */
export const COACHING_WEEK_DAYS = 7;

export const COACHING_RULES = {
  /** |gap| (points) for a trait to count as a pair challenge. */
  bigGap: 20,
  /** Both below this (points) = shared low, a challenge on the overlap-risk traits. */
  low: 40,
} as const;

/** Shared lows that lean challenge (same 3 traits as personal insights). */
const OVERLAP_RISKS: readonly QuizV2Trait[] = ['organization', 'kindness', 'chill'];

/** The focus a trait challenge points to. Social depends on who is more social. */
function focusForTrait(trait: QuizV2Trait, gap: number): CoachingFocus {
  switch (trait) {
    case 'social':
      // They want more people / time than you: quality time. Less: giving space.
      return gap > 0 ? 'quality_time' : 'giving_space';
    case 'curiosity':
      return 'routine_change';
    case 'organization':
      return 'planning';
    case 'kindness':
      return 'appreciation';
    case 'chill':
      return 'conflict';
  }
}

export const AREA_FOCUS: Record<CompatibilityArea, CoachingFocus> = {
  communication: 'communication',
  energy: 'quality_time',
  conflict: 'conflict',
  values: 'decisions',
};

/** Fill-up order when the pair has fewer than 3 challenge / area focuses. */
export const DEFAULT_FOCUS_ORDER: Record<RelationshipType, readonly CoachingFocus[]> = {
  lover: ['communication', 'appreciation', 'quality_time', 'conflict', 'planning', 'decisions', 'routine_change', 'giving_space'],
  business_partner: ['communication', 'decisions', 'planning', 'conflict', 'appreciation', 'routine_change', 'giving_space', 'quality_time'],
  family: ['appreciation', 'communication', 'quality_time', 'conflict', 'planning', 'decisions', 'giving_space', 'routine_change'],
};

export type SuggestionReason = 'challenge' | 'area' | 'default';

export interface FocusSuggestion {
  focus: CoachingFocus;
  reason: SuggestionReason;
}

const tenths = (value: number) => Math.round(value * 10);

/**
 * The 3 suggested focuses for the viewer (`me`) and the other person (`them`):
 * the strongest pair challenge, then the weakest area, then the other challenges,
 * then the relationship type's default order. No duplicates.
 */
export function suggestCoachingFocuses(
  me: TraitScores,
  them: TraitScores,
  areas: AreaScores | null,
  relationshipType: RelationshipType
): FocusSuggestion[] {
  const candidates: { focus: CoachingFocus; weight: number; index: number }[] = [];
  QUIZ_V2_TRAITS.forEach((trait, index) => {
    const M = tenths(me[trait]);
    const T = tenths(them[trait]);
    if (!Number.isFinite(M) || !Number.isFinite(T)) throw new Error(`Missing trait score: ${trait}`);
    const gap = T - M;
    if (Math.abs(gap) >= COACHING_RULES.bigGap * 10) {
      candidates.push({ focus: focusForTrait(trait, gap), weight: Math.abs(gap), index });
    } else if (OVERLAP_RISKS.includes(trait) && M < COACHING_RULES.low * 10 && T < COACHING_RULES.low * 10) {
      candidates.push({ focus: focusForTrait(trait, gap), weight: 1000 - (M + T), index });
    }
  });
  const challenges = candidates.sort((a, b) => b.weight - a.weight || a.index - b.index).map(item => item.focus);

  const result: FocusSuggestion[] = [];
  const add = (focus: CoachingFocus | undefined, reason: SuggestionReason) => {
    if (focus && result.length < 3 && !result.some(item => item.focus === focus)) result.push({ focus, reason });
  };
  add(challenges[0], 'challenge');
  if (areas) {
    // Weakest = furthest below the area's typical score (raw areas don't sit at the same level).
    add(AREA_FOCUS[getWeakestArea(areas)], 'area');
  }
  challenges.slice(1).forEach(focus => add(focus, 'challenge'));
  DEFAULT_FOCUS_ORDER[relationshipType].forEach(focus => add(focus, 'default'));
  return result;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * Which action (1-based position in the focus's pool of `poolSize`) a plan shows on
 * day `dayIndex` (0 = the start day). Each block of `poolSize` days is a permutation of
 * the pool (an affine map r -> a*r + b mod n with a coprime to n), so nothing repeats
 * before the whole pool was used; `seed` (per plan) and the block number pick a and b.
 */
export function coachingActionPosition(seed: number, dayIndex: number, poolSize: number): number {
  if (!Number.isSafeInteger(seed) || seed < 0) throw new Error('Invalid seed');
  if (!Number.isSafeInteger(dayIndex) || dayIndex < 0) throw new Error('Invalid day');
  if (!Number.isSafeInteger(poolSize) || poolSize < 1) throw new Error('Invalid pool size');
  const multipliers: number[] = [];
  for (let a = 1; a <= Math.max(poolSize - 1, 1); a += 1) {
    if (gcd(a, poolSize) === 1) multipliers.push(a);
  }
  const block = Math.floor(dayIndex / poolSize);
  const r = dayIndex % poolSize;
  const a = multipliers[(seed + block) % multipliers.length];
  const b = (seed + 7 * block) % poolSize;
  return ((a * r + b) % poolSize) + 1;
}

/** "Day x/14" and the cycle (1 = first two weeks, 2 = after one "keep", ...). */
export function coachingDayInfo(dayIndex: number): { day: number; cycle: number } {
  return { day: (dayIndex % COACHING_PLAN_DAYS) + 1, cycle: Math.floor(dayIndex / COACHING_PLAN_DAYS) + 1 };
}

/**
 * The check-in due on `dayIndex`, if any: the latest finished week that has no answer.
 * Every 2nd week ends a cycle (keep / switch / stop instead of keep / switch).
 */
export function coachingCheckinWeek(
  dayIndex: number,
  answeredWeeks: readonly number[]
): { week: number; isEndOfCycle: boolean } | null {
  const week = Math.floor(dayIndex / COACHING_WEEK_DAYS);
  if (week < 1 || answeredWeeks.includes(week)) return null;
  return { week, isEndOfCycle: week % (COACHING_PLAN_DAYS / COACHING_WEEK_DAYS) === 0 };
}

/** Consecutive days with "Done", ending today (or yesterday while today is still open). */
export function coachingStreak(doneDays: readonly number[], dayIndex: number): number {
  const done = new Set(doneDays);
  let day = done.has(dayIndex) ? dayIndex : dayIndex - 1;
  let streak = 0;
  while (day >= 0 && done.has(day)) {
    streak += 1;
    day -= 1;
  }
  return streak;
}

// ---------------------------------------------------------------------------
// RPC responses (texts are filled by the database)
// ---------------------------------------------------------------------------

export type ActionOutcome = 'done' | 'skipped';
export type CheckinDecision = 'keep' | 'switch' | 'stop';

export interface CoachingFocusOption {
  focus: CoachingFocus;
  label: string;
  blurb: string;
}

export interface CoachingSuggestion extends CoachingFocusOption {
  reason: string;
}

export interface CoachingCheckin {
  week: number;
  isEndOfCycle: boolean;
  question: string;
  scale: string[];
  keep: string;
  switch: string;
  feedback: { low: string; mid: string; high: string };
  /** End of a cycle only. */
  end: {
    title: string;
    body: string;
    keep: string;
    keepHint: string;
    switch: string;
    switchHint: string;
    stop: string;
    stopHint: string;
  } | null;
}

export interface CoachingPlanState {
  planId: number;
  resultId: number;
  name: string;
  relationshipType: RelationshipType;
  focus: CoachingFocus;
  focusLabel: string;
  startedOn: string;
  /** 1..14 */
  day: number;
  cycle: number;
  planDays: number;
  action: { id: string; text: string; why: string };
  todayOutcome: ActionOutcome | null;
  streak: number;
  /** "Done" days in the current cycle. */
  doneInCycle: number;
  ratings: { week: number; rating: number }[];
  checkin: CoachingCheckin | null;
}

export interface CoachingOverview {
  isSubscribed: boolean;
  isUnlocked: boolean;
  suggestions: CoachingSuggestion[];
  focuses: CoachingFocusOption[];
  plan: CoachingPlanState | null;
}

export interface CoachingToday {
  isSubscribed: boolean;
  plans: CoachingPlanState[];
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

export function isCoachingFocus(value: unknown): value is CoachingFocus {
  return typeof value === 'string' && (COACHING_FOCUSES as readonly string[]).includes(value);
}

function toInt(value: unknown): number | null {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) ? number : null;
}

function parseFocusOption(value: unknown): CoachingFocusOption | null {
  const item = asObject(value);
  if (!item || !isCoachingFocus(item.focus) || !isText(item.label) || !isText(item.blurb)) return null;
  return { focus: item.focus, label: item.label, blurb: item.blurb };
}

function parseCheckin(value: unknown): CoachingCheckin | null {
  const item = asObject(value);
  const week = toInt(item?.week);
  const feedback = asObject(item?.feedback);
  if (!item || week === null || !isText(item.question) || !isText(item.keep) || !isText(item.switch) || !feedback) return null;
  if (!Array.isArray(item.scale) || item.scale.length !== 5 || !item.scale.every(isText)) return null;
  if (!isText(feedback.low) || !isText(feedback.mid) || !isText(feedback.high)) return null;
  const end = asObject(item.end);
  const isEndOfCycle = item.is_end_of_cycle === true;
  let parsedEnd: CoachingCheckin['end'] = null;
  if (isEndOfCycle) {
    if (!end) return null;
    const keys = ['title', 'body', 'keep', 'keep_hint', 'switch', 'switch_hint', 'stop', 'stop_hint'];
    if (!keys.every(key => isText(end[key]))) return null;
    parsedEnd = {
      title: end.title as string,
      body: end.body as string,
      keep: end.keep as string,
      keepHint: end.keep_hint as string,
      switch: end.switch as string,
      switchHint: end.switch_hint as string,
      stop: end.stop as string,
      stopHint: end.stop_hint as string,
    };
  }
  return {
    week,
    isEndOfCycle,
    question: item.question,
    scale: item.scale as string[],
    keep: item.keep,
    switch: item.switch,
    feedback: { low: feedback.low, mid: feedback.mid, high: feedback.high },
    end: parsedEnd,
  };
}

/** One plan as the RPCs return it, or null when the shape is unexpected. */
export function parseCoachingPlanState(value: unknown): CoachingPlanState | null {
  const item = asObject(value);
  const action = asObject(item?.action);
  if (!item || !action) return null;
  const planId = toInt(item.plan_id);
  const resultId = toInt(item.result_id);
  const day = toInt(item.day);
  const cycle = toInt(item.cycle);
  const planDays = toInt(item.plan_days);
  const streak = toInt(item.streak);
  const doneInCycle = toInt(item.done_in_cycle);
  if (planId === null || resultId === null || day === null || cycle === null || planDays === null) return null;
  if (streak === null || doneInCycle === null) return null;
  if (!isText(item.name) || !isCoachingFocus(item.focus) || !isText(item.focus_label) || !isText(item.started_on)) return null;
  const relationshipType = item.relationship_type;
  if (relationshipType !== 'lover' && relationshipType !== 'business_partner' && relationshipType !== 'family') return null;
  if (!isText(action.id) || !isText(action.text) || !isText(action.why)) return null;
  const outcome = item.today_outcome;
  if (outcome !== null && outcome !== undefined && outcome !== 'done' && outcome !== 'skipped') return null;
  const ratings = Array.isArray(item.ratings)
    ? item.ratings
        .map(entry => {
          const rating = asObject(entry);
          const week = toInt(rating?.week);
          const score = toInt(rating?.rating);
          return week !== null && score !== null ? { week, rating: score } : null;
        })
        .filter((entry): entry is { week: number; rating: number } => entry !== null)
    : [];
  const checkin = item.checkin ? parseCheckin(item.checkin) : null;
  return {
    planId,
    resultId,
    name: item.name,
    relationshipType,
    focus: item.focus,
    focusLabel: item.focus_label,
    startedOn: item.started_on,
    day,
    cycle,
    planDays,
    action: { id: action.id, text: action.text, why: action.why },
    todayOutcome: outcome ?? null,
    streak,
    doneInCycle,
    ratings,
    checkin,
  };
}

export function parseCoachingOverview(value: unknown): CoachingOverview | null {
  const item = asObject(value);
  if (!item) return null;
  const suggestions = Array.isArray(item.suggestions)
    ? item.suggestions
        .map(entry => {
          const option = parseFocusOption(entry);
          const reason = asObject(entry)?.reason;
          return option && isText(reason) ? { ...option, reason } : null;
        })
        .filter((entry): entry is CoachingSuggestion => entry !== null)
    : [];
  const focuses = Array.isArray(item.focuses)
    ? item.focuses.map(parseFocusOption).filter((entry): entry is CoachingFocusOption => entry !== null)
    : [];
  return {
    isSubscribed: item.is_subscribed === true,
    isUnlocked: item.is_unlocked === true,
    suggestions,
    focuses,
    plan: item.plan ? parseCoachingPlanState(item.plan) : null,
  };
}

export function parseCoachingToday(value: unknown): CoachingToday {
  const item = asObject(value);
  const plans = Array.isArray(item?.plans)
    ? item.plans.map(parseCoachingPlanState).filter((plan): plan is CoachingPlanState => plan !== null)
    : [];
  return { isSubscribed: item?.is_subscribed === true, plans };
}

/**
 * "Bibo" → "Bibo's", "James" → "James'" (a name ending in s takes only the apostrophe).
 * Same rule as the SQL function coaching_possessive() and scripts/coaching-build.js.
 */
export function possessiveName(name: string): string {
  if (!name) return '';
  return /[sS]$/.test(name) ? `${name}'` : `${name}'s`;
}

/**
 * Fills {focus}, {name_possessive} and {name} and capitalizes the first letter. The name goes
 * in last (through sentinels), so a name like "{focus}" can't inject a placeholder. The
 * database does this for the texts the app shows (coaching_fill()); this is the reference.
 */
export function fillCoachingText(text: string, name: string, focus: string): string {
  const cleanName = name.replace(/[\u0001\u0002]/g, '');
  const filled = text
    .split('{focus}').join(focus)
    .split('{name_possessive}').join('\u0001')
    .split('{name}').join('\u0002')
    .split('\u0001').join(possessiveName(cleanName))
    .split('\u0002').join(cleanName);
  return filled.charAt(0).toUpperCase() + filled.slice(1);
}

/** Which feedback text a 1-5 rating gets. */
export function feedbackLevel(rating: number): 'low' | 'mid' | 'high' {
  if (rating <= 2) return 'low';
  if (rating === 3) return 'mid';
  return 'high';
}
