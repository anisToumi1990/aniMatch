import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ThemedText } from '@/components/ThemedText';
import { AuraButton } from '@/components/AuraButton';
import { FocusPicker } from '@/components/coaching/FocusPicker';
import { CoachingTodayCard } from '@/components/coaching/CoachingTodayCard';
import { CheckinCard } from '@/components/coaching/CheckinCard';
import { RatingsChart } from '@/components/coaching/RatingsChart';
import { Colors } from '@/constants/Colors';
import { useAuth } from '@/context/AuthContext';
import { useSubscription } from '@/context/SubscriptionContext';
import { ActionOutcome, CoachingFocus, CoachingOverview, CoachingPlanState, COACHING_PLAN_DAYS } from '@/lib/coaching';
import {
  SubscriptionRequiredError,
  fetchCoachingOverview,
  logCoachingAction,
  startCoachingPlan,
  stopCoachingPlan,
} from '@/lib/supabase/coaching';
import { clearPendingCoachingStart, loadPendingCoachingStart, matchPendingCoachingStart } from '@/lib/coachingPendingStart';
import { COACHING_NAME } from '@/constants/Brand';

interface CoachingSectionProps {
  /** compatibility_results.id of the open (unlocked) match. */
  resultId: string;
  /** Their first name. */
  name: string;
  color: string;
}

type LoadState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; overview: CoachingOverview };

/**
 * Match detail: "Work on it with {name}" (3 suggested focuses + other, "Start 2-week
 * plan", paywall for non-subscribers), or the running plan: today's action, the weekly
 * check-in when due, progress and "Stop plan".
 * "Start 2-week plan" without a subscription opens the paywall and remembers the focus;
 * once the subscription is active (back from Checkout) that plan starts by itself.
 */
export function CoachingSection({ resultId, name, color }: CoachingSectionProps) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const { isSubscribed, openPaywall } = useSubscription();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [reloadCount, setReloadCount] = useState(0);
  const [selected, setSelected] = useState<CoachingFocus | null>(null);
  const [isShowingAll, setIsShowingAll] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isConfirmingStop, setIsConfirmingStop] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const hasAutoStartedRef = useRef(false);

  // Loads again when the subscription changes (e.g. back from Checkout) and on retry.
  useEffect(() => {
    let isCancelled = false;
    fetchCoachingOverview(resultId)
      .then(overview => {
        if (isCancelled) return;
        setState({ status: 'ready', overview });
        setSelected(current => current ?? overview.suggestions[0]?.focus ?? null);
      })
      .catch(error => {
        console.error('Error loading coaching:', error);
        if (!isCancelled) setState({ status: 'error' });
      });
    return () => {
      isCancelled = true;
    };
  }, [resultId, isSubscribed, reloadCount]);

  function setPlan(plan: CoachingPlanState | null) {
    setState(current => (current.status === 'ready' ? { status: 'ready', overview: { ...current.overview, plan } } : current));
  }

  function handleStart() {
    if (!selected || isBusy) return;
    if (!isSubscribed) {
      openPaywall(resultId, { coachingFocus: selected });
      return;
    }
    startPlan(selected);
  }

  async function startPlan(focus: CoachingFocus) {
    setIsBusy(true);
    setMessage(null);
    try {
      setPlan(await startCoachingPlan(resultId, focus));
    } catch (error) {
      if (error instanceof SubscriptionRequiredError) openPaywall(resultId, { coachingFocus: focus });
      else {
        console.error('Error starting plan:', error);
        setMessage("Couldn't start the plan. Please try again.");
      }
    } finally {
      setIsBusy(false);
    }
  }

  // Back from the subscription Checkout: start the plan picked before it, once.
  useEffect(() => {
    if (state.status !== 'ready' || hasAutoStartedRef.current) return;
    const { overview } = state;
    if (!overview.isUnlocked || !overview.isSubscribed || overview.plan) return;
    let isCancelled = false;
    loadPendingCoachingStart().then(stored => {
      const pending = matchPendingCoachingStart(stored, userId, resultId);
      if (!pending || isCancelled || hasAutoStartedRef.current) return;
      hasAutoStartedRef.current = true;
      clearPendingCoachingStart();
      setSelected(pending.focus);
      startPlan(pending.focus);
    });
    return () => {
      isCancelled = true;
    };
    // startPlan only uses setters and props already listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, userId, resultId]);

  async function handleLog(plan: CoachingPlanState, outcome: ActionOutcome) {
    setIsBusy(true);
    setMessage(null);
    try {
      setPlan(await logCoachingAction(plan.planId, outcome));
    } catch (error) {
      console.error('Error saving action:', error);
      setMessage("Couldn't save that. Please try again.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleStop(plan: CoachingPlanState) {
    setIsBusy(true);
    setMessage(null);
    try {
      await stopCoachingPlan(plan.planId);
      setIsConfirmingStop(false);
      setPlan(null);
    } catch (error) {
      console.error('Error stopping plan:', error);
      setMessage("Couldn't stop the plan. Please try again.");
    } finally {
      setIsBusy(false);
    }
  }

  if (state.status === 'loading') {
    return (
      <View style={styles.placeholder}>
        <ActivityIndicator size="small" color={Colors.textSecondary} />
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={styles.placeholder}>
        <ThemedText type="secondary" style={styles.center}>Couldn&apos;t load your coaching plan.</ThemedText>
        <Pressable
          onPress={() => {
            setState({ status: 'loading' });
            setReloadCount(count => count + 1);
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.retry, pressed && { opacity: 0.7 }]}
        >
          <Ionicons name="refresh" size={14} color={Colors.text} />
          <ThemedText style={styles.retryText}>Try again</ThemedText>
        </Pressable>
      </View>
    );
  }

  const { overview } = state;
  if (!overview.isUnlocked) return null;
  const plan = overview.plan;

  if (plan) {
    return (
      <View style={styles.container}>
        <ThemedText style={styles.sectionTitle}>Your plan with {name}</ThemedText>
        <CoachingTodayCard plan={plan} color={color} onLog={outcome => handleLog(plan, outcome)} isSaving={isBusy}>
          {plan.checkin ? <CheckinCard key={`${plan.planId}-${plan.checkin.week}`} plan={plan} color={color} onDone={setPlan} /> : null}
        </CoachingTodayCard>

        <View style={styles.progress}>
          <ThemedText style={styles.progressTitle}>Progress</ThemedText>
          <ThemedText type="secondary" style={styles.progressLine}>
            Focus: {plan.focusLabel}
            {plan.cycle > 1 ? ` · Weeks ${(plan.cycle - 1) * 2 + 1}-${plan.cycle * 2}` : ''}
          </ThemedText>
          <ThemedText type="secondary" style={styles.progressLine}>
            Actions done: {plan.doneInCycle}/{COACHING_PLAN_DAYS}
          </ThemedText>
          <ThemedText type="muted" style={styles.chartLabel}>Weekly check-ins</ThemedText>
          {plan.ratings.length > 0 ? (
            <RatingsChart ratings={plan.ratings} weeks={plan.cycle * 2} color={color} />
          ) : (
            <ThemedText type="secondary" style={styles.progressLine}>Your first check-in is on day 7</ThemedText>
          )}
          {isConfirmingStop ? (
            <View style={styles.stopConfirm}>
              <ThemedText type="secondary" style={styles.progressLine}>Stop this plan? Your progress stays saved.</ThemedText>
              <View style={styles.row}>
                <AuraButton label="Stop plan" variant="danger" onPress={() => handleStop(plan)} isLoading={isBusy} style={styles.flex} />
                <AuraButton label="Keep it" variant="secondary" onPress={() => setIsConfirmingStop(false)} style={styles.flex} />
              </View>
            </View>
          ) : (
            <Pressable
              onPress={() => setIsConfirmingStop(true)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.stopLink, pressed && { opacity: 0.7 }]}
            >
              <ThemedText style={styles.stopText}>Stop plan</ThemedText>
            </Pressable>
          )}
        </View>
        {message ? <ThemedText style={styles.error} accessibilityLiveRegion="polite">{message}</ThemedText> : null}
      </View>
    );
  }

  const others = overview.focuses.filter(focus => !overview.suggestions.some(item => item.focus === focus.focus));
  return (
    <View style={styles.container}>
      <ThemedText style={styles.sectionTitle}>Work on it with {name}</ThemedText>
      <ThemedText type="secondary" style={styles.intro}>
        Pick one focus for 2 weeks. You get one small action a day, and a check-in each week.
      </ThemedText>
      <FocusPicker options={overview.suggestions} selected={selected} onSelect={setSelected} color={color} />
      {isShowingAll ? (
        <View style={styles.others}>
          <ThemedText type="muted" style={styles.chartLabel}>Other focuses</ThemedText>
          <FocusPicker options={others} selected={selected} onSelect={setSelected} color={color} />
        </View>
      ) : (
        <Pressable
          onPress={() => setIsShowingAll(true)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.otherLink, pressed && { opacity: 0.7 }]}
        >
          <ThemedText style={styles.otherText}>Other focus</ThemedText>
        </Pressable>
      )}
      <AuraButton
        label="Start 2-week plan"
        icon={overview.isSubscribed ? 'play' : 'lock-closed'}
        onPress={handleStart}
        disabled={!selected}
        isLoading={isBusy}
        size="large"
        style={styles.start}
      />
      {!overview.isSubscribed ? (
        <ThemedText type="muted" style={styles.note}>Part of {COACHING_NAME}. 7 days free.</ThemedText>
      ) : null}
      {message ? <ThemedText style={styles.error} accessibilityLiveRegion="polite">{message}</ThemedText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'stretch',
    marginTop: 24,
    paddingTop: 24,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  placeholder: {
    alignSelf: 'stretch',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 24,
  },
  center: {
    textAlign: 'center',
  },
  retry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  retryText: {
    fontSize: 14,
    fontWeight: '500',
  },
  sectionTitle: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '500',
    marginBottom: 6,
  },
  intro: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 14,
  },
  others: {
    marginTop: 14,
    gap: 6,
  },
  otherLink: {
    alignSelf: 'flex-start',
    paddingVertical: 10,
  },
  otherText: {
    fontSize: 14,
    textDecorationLine: 'underline',
  },
  start: {
    alignSelf: 'stretch',
    marginTop: 16,
  },
  note: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 8,
  },
  progress: {
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.card,
    gap: 4,
  },
  progressTitle: {
    fontSize: 16,
    fontWeight: '500',
    marginBottom: 2,
  },
  progressLine: {
    fontSize: 14,
    lineHeight: 20,
  },
  chartLabel: {
    fontSize: 12,
    marginTop: 10,
    marginBottom: 6,
  },
  stopConfirm: {
    marginTop: 14,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  stopLink: {
    alignSelf: 'flex-start',
    paddingVertical: 10,
    marginTop: 8,
  },
  stopText: {
    fontSize: 14,
    color: Colors.danger,
  },
  error: {
    color: Colors.danger,
    fontSize: 14,
    marginTop: 8,
  },
});
