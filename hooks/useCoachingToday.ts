import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { SHOW_COACHING_SUBSCRIPTION } from '@/constants/Config';
import { useSubscription } from '@/context/SubscriptionContext';
import { ActionOutcome, CoachingPlanState } from '@/lib/coaching';
import { fetchCoachingToday, logCoachingAction } from '@/lib/supabase/coaching';

/** Home: today's coaching cards (one per active plan), refreshed on focus. */
export function useCoachingToday() {
  const { user } = useAuth();
  const { isSubscribed } = useSubscription();
  const [plans, setPlans] = useState<CoachingPlanState[]>([]);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const userId = user?.id ?? null;

  const reload = useCallback(async () => {
    if (!SHOW_COACHING_SUBSCRIPTION || !userId || !isSubscribed) {
      setPlans([]);
      return;
    }
    try {
      const today = await fetchCoachingToday();
      setPlans(today.plans);
    } catch (loadError) {
      // Before the migration (or offline): no cards, Home works as before.
      console.error('Error loading coaching plans:', loadError);
      setPlans([]);
    }
  }, [userId, isSubscribed]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload])
  );

  const replacePlan = useCallback((planId: number, next: CoachingPlanState | null) => {
    setPlans(current =>
      next ? current.map(plan => (plan.planId === planId ? next : plan)) : current.filter(plan => plan.planId !== planId)
    );
  }, []);

  const log = useCallback(
    async (plan: CoachingPlanState, outcome: ActionOutcome) => {
      setSavingId(plan.planId);
      setError(null);
      try {
        replacePlan(plan.planId, await logCoachingAction(plan.planId, outcome));
      } catch (logError) {
        console.error('Error saving coaching action:', logError);
        setError("Couldn't save that. Please try again.");
      } finally {
        setSavingId(null);
      }
    },
    [replacePlan]
  );

  return { plans, savingId, error, log, replacePlan, reload };
}
