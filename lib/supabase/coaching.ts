import { supabase } from './index';
import {
  ActionOutcome,
  CheckinDecision,
  CoachingFocus,
  CoachingOverview,
  CoachingPlanState,
  CoachingToday,
  parseCoachingOverview,
  parseCoachingPlanState,
  parseCoachingToday,
} from '@/lib/coaching';
import { toLocalDateString } from '@/lib/dailyAuraSchedule';

/**
 * Coaching plans, via the RPCs in supabase/migrations/20261206100100_coaching.sql.
 * The database picks focuses and actions and fills the texts; `today` is the local date.
 */

export class SubscriptionRequiredError extends Error {
  constructor() {
    super('A subscription is needed for coaching plans.');
    this.name = 'SubscriptionRequiredError';
  }
}

function rethrow(error: { message?: string } | null): void {
  if (!error) return;
  if (error.message?.includes('subscription_required')) throw new SubscriptionRequiredError();
  throw error;
}

function requirePlan(data: unknown): CoachingPlanState {
  const plan = parseCoachingPlanState(data);
  if (!plan) throw new Error('Unexpected coaching plan response.');
  return plan;
}

export async function fetchCoachingOverview(resultId: number | string, today = toLocalDateString()): Promise<CoachingOverview> {
  const { data, error } = await supabase.rpc('get_coaching_overview', { p_result_id: Number(resultId), p_today: today });
  rethrow(error);
  const overview = parseCoachingOverview(data);
  if (!overview) throw new Error('Unexpected coaching response.');
  return overview;
}

export async function fetchCoachingToday(today = toLocalDateString()): Promise<CoachingToday> {
  const { data, error } = await supabase.rpc('get_coaching_today', { p_today: today });
  rethrow(error);
  return parseCoachingToday(data);
}

export async function startCoachingPlan(
  resultId: number | string,
  focus: CoachingFocus,
  today = toLocalDateString()
): Promise<CoachingPlanState> {
  const { data, error } = await supabase.rpc('start_coaching_plan', {
    p_result_id: Number(resultId),
    p_focus: focus,
    p_today: today,
  });
  rethrow(error);
  return requirePlan(data);
}

export async function logCoachingAction(planId: number, outcome: ActionOutcome, today = toLocalDateString()): Promise<CoachingPlanState> {
  const { data, error } = await supabase.rpc('log_coaching_action', { p_plan_id: planId, p_today: today, p_outcome: outcome });
  rethrow(error);
  return requirePlan(data);
}

/** Resolves to the plan after the check-in: the same, a new one (switch) or null (stop). */
export async function submitCoachingCheckin(
  planId: number,
  rating: number,
  decision: CheckinDecision,
  newFocus: CoachingFocus | null = null,
  today = toLocalDateString()
): Promise<CoachingPlanState | null> {
  const { data, error } = await supabase.rpc('submit_coaching_checkin', {
    p_plan_id: planId,
    p_today: today,
    p_rating: rating,
    p_decision: decision,
    p_new_focus: newFocus,
  });
  rethrow(error);
  const plan = (data as { plan?: unknown } | null)?.plan;
  return plan ? requirePlan(plan) : null;
}

export async function stopCoachingPlan(planId: number): Promise<void> {
  const { error } = await supabase.rpc('stop_coaching_plan', { p_plan_id: planId });
  rethrow(error);
}
